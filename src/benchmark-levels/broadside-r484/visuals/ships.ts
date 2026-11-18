import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  float,
  mix,
  mx_noise_float,
  normalWorld,
  positionWorld,
  smoothstep,
  step,
  time,
  uniform,
  vec3,
} from 'three/tsl';
import { additiveMaterialParameters } from '../../../engine/visual-kit';
import type { Rng } from '../../../engine/rng';

// Capital-ship construction kit. A hull is a pile of boxes, tapered wedges,
// and prisms accumulated in ship space (bow toward −Z, +Y up), merged into
// one geometry, and shaded by one of two node materials. Leaves only: every
// colour and proportion is passed in by the environment spine.

export type PieceOptions = {
  tint?: Color;
  /** Emissive amount; the material decides the colour. */
  glow?: number;
  rx?: number;
  ry?: number;
  rz?: number;
};

export type Taper = {
  /** [x scale, y scale] of the cross-section at the −Z (forward) end. */
  front?: readonly [number, number];
  /** [x scale, y scale] of the cross-section at the +Z (aft) end. */
  back?: readonly [number, number];
  /** Which edge the y taper holds fixed. */
  anchor?: 'top' | 'center' | 'bottom';
};

export type Rect = readonly [xMin: number, xMax: number, yMin: number, yMax: number];

const scratchMatrix = new Matrix4();
const scratchEuler = new Euler();

export class HullBuilder {
  private readonly pieces: BufferGeometry[] = [];

  constructor(private readonly baseTint: Color) {}

  get pieceCount() {
    return this.pieces.length;
  }

  box(x: number, y: number, z: number, width: number, height: number, depth: number, options: PieceOptions = {}) {
    this.push(new BoxGeometry(width, height, depth), x, y, z, options);
    return this;
  }

  /** A box whose cross-section scales along its length: bows, prongs, fins, blades. */
  wedge(x: number, y: number, z: number, width: number, height: number, depth: number, taper: Taper, options: PieceOptions = {}) {
    const geometry = new BoxGeometry(width, height, depth).toNonIndexed();
    const position = geometry.getAttribute('position');
    const front = taper.front ?? [1, 1];
    const back = taper.back ?? [1, 1];
    const anchor = taper.anchor ?? 'center';
    for (let i = 0; i < position.count; i += 1) {
      const t = position.getZ(i) / depth + 0.5;
      const sx = front[0] + (back[0] - front[0]) * t;
      const sy = front[1] + (back[1] - front[1]) * t;
      let py = position.getY(i) * sy;
      if (anchor === 'top') py += (height / 2) * (1 - sy);
      else if (anchor === 'bottom') py -= (height / 2) * (1 - sy);
      position.setXYZ(i, position.getX(i) * sx, py, position.getZ(i));
    }
    this.push(geometry, x, y, z, options);
    return this;
  }

  /**
   * A hull section lofted between two cross-sections, each [xMin, xMax, yMin, yMax],
   * at zFront and zBack. The workhorse: decks, walls, trenches, tapering prows.
   */
  loft(zFront: number, zBack: number, front: Rect, back: Rect, options: PieceOptions = {}): this {
    if (zFront > zBack) return this.loft(zBack, zFront, back, front, options);
    const a = [front[0], front[2], zFront];
    const b = [front[1], front[2], zFront];
    const c = [front[1], front[3], zFront];
    const d = [front[0], front[3], zFront];
    const e = [back[0], back[2], zBack];
    const f = [back[1], back[2], zBack];
    const g = [back[1], back[3], zBack];
    const h = [back[0], back[3], zBack];
    const triangles = [
      a, d, c, a, c, b,
      e, f, g, e, g, h,
      a, b, f, a, f, e,
      d, h, g, d, g, c,
      a, e, h, a, h, d,
      b, c, g, b, g, f,
    ];
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(triangles.flat(), 3));
    this.push(geometry, 0, 0, 0, options);
    return this;
  }

  /** A faceted cylinder along the chosen axis: engine bells, masts, pylons, barrels. */
  prism(
    x: number,
    y: number,
    z: number,
    radiusNear: number,
    radiusFar: number,
    length: number,
    sides: number,
    axis: 'x' | 'y' | 'z',
    options: PieceOptions = {},
  ) {
    const geometry = new CylinderGeometry(radiusFar, radiusNear, length, sides, 1, false);
    if (axis === 'z') geometry.rotateX(Math.PI / 2);
    else if (axis === 'x') geometry.rotateZ(-Math.PI / 2);
    this.push(geometry, x, y, z, options);
    return this;
  }

  private push(source: BufferGeometry, x: number, y: number, z: number, options: PieceOptions) {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (source !== geometry) source.dispose();
    geometry.deleteAttribute('uv');
    if (options.rx || options.ry || options.rz) {
      scratchMatrix.makeRotationFromEuler(scratchEuler.set(options.rx ?? 0, options.ry ?? 0, options.rz ?? 0));
      geometry.applyMatrix4(scratchMatrix);
    }
    geometry.translate(x, y, z);
    geometry.computeVertexNormals();
    const count = geometry.getAttribute('position').count;
    const tint = options.tint ?? this.baseTint;
    const tints = new Float32Array(count * 3);
    const glows = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      tints[i * 3] = tint.r;
      tints[i * 3 + 1] = tint.g;
      tints[i * 3 + 2] = tint.b;
      glows[i] = options.glow ?? 0;
    }
    geometry.setAttribute('tint', new Float32BufferAttribute(tints, 3));
    geometry.setAttribute('glow', new Float32BufferAttribute(glows, 1));
    this.pieces.push(geometry);
  }

  /** Merge everything; `hp` keeps the ship-space position so shader detail follows the hull, not the world. */
  build(matrix?: Matrix4): BufferGeometry {
    if (this.pieces.length === 0) throw new Error('HullBuilder.build called with no pieces');
    const merged = mergeGeometries(this.pieces, false);
    for (const piece of this.pieces) piece.dispose();
    this.pieces.length = 0;
    merged.setAttribute('hp', new Float32BufferAttribute(new Float32Array(merged.getAttribute('position').array), 3));
    if (matrix) merged.applyMatrix4(matrix);
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    return merged;
  }
}

// ---- additive glow geometry (engine flames, nozzle discs, lamp halos) -------------

export class GlowBuilder {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];

  private vertex(point: Vector3, color: Color, intensity: number) {
    this.positions.push(point.x, point.y, point.z);
    this.colors.push(color.r * intensity, color.g * intensity, color.b * intensity);
  }

  /** Two crossed blades that are hot at the base and fade to nothing at the tip. */
  flame(base: Vector3, direction: Vector3, length: number, width: number, color: Color, intensity = 1) {
    const dir = direction.clone().normalize();
    const sideA = new Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).normalize();
    const sideB = new Vector3().crossVectors(dir, sideA).normalize();
    const tip = base.clone().addScaledVector(dir, length);
    for (const side of [sideA, sideB]) {
      const a = base.clone().addScaledVector(side, width);
      const b = base.clone().addScaledVector(side, -width);
      const c = tip.clone().addScaledVector(side, width * 0.25);
      const d = tip.clone().addScaledVector(side, -width * 0.25);
      this.vertex(a, color, intensity);
      this.vertex(b, color, intensity);
      this.vertex(c, color, 0);
      this.vertex(b, color, intensity);
      this.vertex(d, color, 0);
      this.vertex(c, color, 0);
    }
    return this;
  }

  /** A fan that is bright at the centre and black at the rim: a soft disc under additive blending. */
  disc(center: Vector3, normal: Vector3, radius: number, color: Color, intensity = 1, segments = 10) {
    const n = normal.clone().normalize();
    const u = new Vector3().crossVectors(n, Math.abs(n.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).normalize();
    const v = new Vector3().crossVectors(n, u).normalize();
    for (let i = 0; i < segments; i += 1) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      this.vertex(center, color, intensity);
      this.vertex(center.clone().addScaledVector(u, Math.cos(a0) * radius).addScaledVector(v, Math.sin(a0) * radius), color, 0);
      this.vertex(center.clone().addScaledVector(u, Math.cos(a1) * radius).addScaledVector(v, Math.sin(a1) * radius), color, 0);
    }
    return this;
  }

  get isEmpty() {
    return this.positions.length === 0;
  }

  build(): Mesh {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    const material = new MeshBasicMaterial(additiveMaterialParameters({ vertexColors: true, side: 2 as const }));
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    return mesh;
  }
}

// ---- hull materials -----------------------------------------------------------------

export type HullLook = {
  nebulaDirection: { x: number; y: number; z: number };
  rimHigh: Color;
  rimLow: Color;
  /** Emissive colour for `glow` pieces and procedural lights. */
  emissive: Color;
  emissiveHot: Color;
};

const floatUniform = (value: number) => uniform(value);
export type FloatUniform = ReturnType<typeof floatUniform>;

export type FriendlyHullUniforms = {
  /** 0..1 cyan muzzle light washing the plating when a battery fires. */
  flash: FloatUniform;
  /** Lamp brightness multiplier (deck chase lights ride the beat). */
  lamps: FloatUniform;
};

export type EnemyHullUniforms = {
  /** Vein brightness: 1 nominal, >1 as the ship takes damage, 0 when dead. */
  heat: FloatUniform;
  /** 0..1 gold-white flash across the plating (detonations). */
  flash: FloatUniform;
};

function colorVec(color: Color) {
  return vec3(color.r, color.g, color.b);
}

function hashCell(cell: Node<'vec3'>) {
  return cell.dot(vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453).fract();
}

function sharedLighting(look: HullLook) {
  const normal = normalWorld;
  const viewDirection = cameraPosition.sub(positionWorld).normalize();
  const nebula = vec3(look.nebulaDirection.x, look.nebulaDirection.y, look.nebulaDirection.z).normalize();
  // The nebula is behind the battle, so faces turned toward it are the lit
  // ones and everything facing the camera falls to silhouette with a rim.
  const facing = normal.dot(nebula).clamp(0, 1);
  // Flat plating seen at a grazing angle would light up whole decks, so the
  // rim is tight and mostly earned by faces that are turned toward the nebula.
  const rim = float(1).sub(normal.dot(viewDirection).abs()).pow(3.2).mul(facing.mul(facing).mul(0.96).add(0.04));
  const rimColor = mix(colorVec(look.rimLow), colorVec(look.rimHigh), normal.y.mul(0.5).add(0.5));
  const side = float(1).sub(smoothstep(float(0.3), float(0.62), normal.y.abs()));
  return { normal, facing, rim, rimColor, side };
}

/** Ice-white plating: panel variation, a cool fill so the white reads, window strips, cyan lamps. */
export function createFriendlyHullMaterial(look: HullLook) {
  const uniforms: FriendlyHullUniforms = { flash: floatUniform(0), lamps: floatUniform(1) };
  const material = new MeshBasicNodeMaterial();
  const tint = attribute<'vec3'>('tint', 'vec3');
  const glow = attribute<'float'>('glow', 'float');
  const hp = attribute<'vec3'>('hp', 'vec3');
  const { normal, facing, rim, rimColor, side } = sharedLighting(look);

  const panel = hashCell(hp.mul(vec3(0.19, 0.31, 0.11)).add(0.37).floor());
  const base = tint.mul(panel.mul(0.3).add(0.76)).mul(vec3(0.86, 0.95, 1.12));
  // A cool fill from the home side of the battle keeps friendly hulls pale
  // even with the nebula behind them.
  const fill = normal.dot(vec3(0.18, 0.5, 0.85).normalize()).clamp(0, 1);
  const lit = base
    .mul(float(0.11).add(facing.mul(0.44)).add(fill.mul(0.24)))
    .add(rimColor.mul(rim.mul(0.7).add(facing.mul(0.05))));

  // Window strips: thin, sparse, and only on the sides of the hull.
  const cells = hp.mul(vec3(1.7, 0.9, 2.1));
  const cellId = cells.floor();
  const cellUv = cells.fract();
  const lit0 = step(float(0.86), hashCell(cellId));
  const windowMask = step(float(0.8), cellUv.y).mul(step(cellUv.z, float(0.45))).mul(lit0).mul(side);
  const windows = mix(colorVec(look.emissive), colorVec(look.emissiveHot), hashCell(cellId.add(3.1))).mul(windowMask).mul(0.5);

  const lamp = colorVec(look.emissive).mul(glow).mul(uniforms.lamps).mul(1.35);
  const flash = colorVec(look.emissive).mul(uniforms.flash).mul(float(0.03).add(base.mul(0.2)));
  material.colorNode = lit.add(windows).add(lamp).add(flash);
  return { material, uniforms };
}

/** Obsidian plating: near-black, rimmed by the nebula, split by long molten veins that run the hull's length. */
export function createEnemyHullMaterial(look: HullLook) {
  const uniforms: EnemyHullUniforms = { heat: floatUniform(1), flash: floatUniform(0) };
  const material = new MeshBasicNodeMaterial();
  const tint = attribute<'vec3'>('tint', 'vec3');
  const glow = attribute<'float'>('glow', 'float');
  const hp = attribute<'vec3'>('hp', 'vec3');
  const { facing, rim, rimColor } = sharedLighting(look);

  const panel = hashCell(hp.mul(vec3(0.16, 0.27, 0.09)).add(0.37).floor());
  const base = tint.mul(panel.mul(0.7).add(0.65));
  const lit = base.mul(float(0.6).add(facing.mul(2.2))).add(rimColor.mul(rim.mul(0.5).add(facing.mul(0.02))));

  // Veins: the zero contour of noise stretched along the keel, so the
  // streaks are long and follow the ship rather than the world.
  // Only some regions of the hull are cracked at all (the low-frequency mask),
  // so the plating stays mostly black and the streaks read as streaks.
  const field = mx_noise_float(hp.mul(vec3(0.3, 0.3, 0.024))).add(mx_noise_float(hp.mul(vec3(0.8, 0.8, 0.07)).add(7.3)).mul(0.3));
  const cracked = smoothstep(float(0.05), float(0.45), mx_noise_float(hp.mul(vec3(0.045, 0.06, 0.012)).add(19.7)));
  const vein = float(1).sub(smoothstep(float(0), float(0.028), field.abs())).mul(cracked);
  const pulse = time.mul(1.6).add(hp.z.mul(0.05)).sin().mul(0.22).add(0.78);
  const molten = mix(colorVec(look.emissiveHot), colorVec(look.emissive), vein).mul(vein).mul(pulse).mul(uniforms.heat).mul(1.5);

  const lamp = colorVec(look.emissive).mul(glow).mul(uniforms.heat.min(1.6)).mul(1.5);
  const flash = vec3(1.0, 0.82, 0.55).mul(uniforms.flash).mul(float(0.1).add(rim.mul(0.5)));
  material.colorNode = lit.add(molten).add(lamp).add(flash);
  return { material, uniforms };
}

// ---- generic line ships ---------------------------------------------------------------

export type ShipSpec = { length: number; beam: number; height: number };

/**
 * Friendly cruiser: one long blade with stacked tiers and broadside sponsons.
 * Bow at −Z. Returns the engine nozzle positions (ship space) for the glow pass.
 */
export function buildFriendlyCruiser(builder: HullBuilder, spec: ShipSpec, rng: Rng, shade: Color) {
  const { length: L, beam: W, height: H } = spec;
  builder.wedge(0, 0, 0, W, H, L, { front: [0.14, 0.3], back: [0.8, 0.86] });
  builder.wedge(0, -H * 0.62, L * 0.06, W * 0.2, H * 0.5, L * 0.7, { front: [0.3, 0.12], back: [0.7, 0.7], anchor: 'top' }, { tint: shade });
  builder.wedge(0, H * 0.62, L * 0.09, W * 0.6, H * 0.26, L * 0.64, { front: [0.22, 0.5], back: [0.9, 1], anchor: 'bottom' });
  builder.box(0, H * 0.9, L * 0.2, W * 0.3, H * 0.34, L * 0.15, { tint: shade });
  builder.box(0, H * 1.22, L * 0.23, W * 0.11, H * 0.34, L * 0.05);
  builder.box(0, H * 1.42, L * 0.235, W * 0.34, H * 0.05, L * 0.022, { tint: shade });
  for (const side of [-1, 1]) {
    builder.wedge(side * W * 0.5, -H * 0.04, L * 0.07, W * 0.15, H * 0.3, L * 0.58, { front: [0.35, 0.6], back: [1, 1] }, { tint: shade });
    // Broadside barrels and a running-light strake.
    const guns = Math.max(3, Math.round(L / 46));
    for (let i = 0; i < guns; i += 1) {
      const z = -L * 0.18 + (i / (guns - 1)) * L * 0.5;
      builder.box(side * W * 0.62, H * 0.02, z, W * 0.16, H * 0.07, L * 0.012);
    }
    builder.box(side * W * 0.578, -H * 0.2, L * 0.08, W * 0.008, H * 0.025, L * 0.5, { glow: 0.5 });
  }
  const greebles = Math.round(L / 14);
  for (let i = 0; i < greebles; i += 1) {
    const z = -L * 0.3 + rng() * L * 0.7;
    const x = (rng() - 0.5) * W * 0.5;
    builder.box(x, H * 0.5 + 0.2, z, 1.5 + rng() * W * 0.07, 0.8 + rng() * H * 0.1, 2 + rng() * L * 0.04, { tint: rng() < 0.5 ? shade : undefined });
  }
  const nozzles: Vector3[] = [];
  const count = W > 60 ? 4 : 3;
  for (let i = 0; i < count; i += 1) {
    const x = (i - (count - 1) / 2) * W * 0.2;
    builder.prism(x, -H * 0.02, L * 0.5 + L * 0.02, H * 0.24, H * 0.3, L * 0.05, 8, 'z', { tint: shade });
    builder.prism(x, -H * 0.02, L * 0.5 + L * 0.043, H * 0.2, H * 0.2, L * 0.008, 8, 'z', { glow: 1 });
    nozzles.push(new Vector3(x, -H * 0.02, L * 0.5 + L * 0.048));
  }
  return { nozzles, nozzleRadius: H * 0.26 };
}

/**
 * Enemy cruiser: a forked prow, a slab core, and a row of dorsal spines —
 * nothing on it is symmetric front to back. Bow at −Z.
 */
export function buildEnemyCruiser(builder: HullBuilder, spec: ShipSpec, rng: Rng, shade: Color) {
  const { length: L, beam: W, height: H } = spec;
  for (const side of [-1, 1]) {
    builder.wedge(side * W * 0.3, -H * 0.05, -L * 0.2, W * 0.3, H * 0.62, L * 0.6, { front: [0.06, 0.16], back: [1, 1] }, { rz: side * 0.14 });
    builder.wedge(side * W * 0.62, -H * 0.12, L * 0.24, W * 0.5, H * 0.1, L * 0.36, { front: [0.2, 1], back: [1, 1] }, { rz: side * -0.2, tint: shade });
  }
  builder.wedge(0, 0, L * 0.2, W * 0.86, H, L * 0.6, { front: [0.62, 0.7], back: [0.5, 0.62] });
  builder.wedge(0, -H * 0.66, L * 0.12, W * 0.12, H * 0.7, L * 0.5, { front: [1, 0.1], back: [1, 0.8], anchor: 'top' }, { tint: shade });
  const spines = 5;
  for (let i = 0; i < spines; i += 1) {
    const z = -L * 0.04 + (i / (spines - 1)) * L * 0.46;
    const tall = H * (0.5 + 0.5 * Math.sin((i / (spines - 1)) * Math.PI)) + rng() * H * 0.2;
    builder.wedge(0, H * 0.5, z, W * 0.035, tall, L * 0.07, { front: [1, 0.1], back: [1, 1], anchor: 'bottom' }, { tint: shade });
  }
  const greebles = Math.round(L / 16);
  for (let i = 0; i < greebles; i += 1) {
    const z = L * 0.02 + rng() * L * 0.4;
    const x = (rng() - 0.5) * W * 0.6;
    builder.box(x, H * 0.48 + 0.3, z, 1.5 + rng() * W * 0.08, 1 + rng() * H * 0.12, 2 + rng() * L * 0.04, { rz: (rng() - 0.5) * 0.3, tint: shade });
  }
  // One wide exhaust slit instead of round bells.
  builder.box(0, -H * 0.02, L * 0.5 + L * 0.012, W * 0.5, H * 0.3, L * 0.03, { tint: shade });
  builder.box(0, -H * 0.02, L * 0.5 + L * 0.029, W * 0.44, H * 0.16, L * 0.004, { glow: 1 });
  return { slit: new Vector3(0, -H * 0.02, L * 0.5 + L * 0.033), slitHalfWidth: W * 0.22, slitHalfHeight: H * 0.09 };
}
