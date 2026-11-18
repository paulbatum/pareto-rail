import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { Camera } from 'three';
import { bake, type Piece } from './enemies';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CROWN, PARENT_POSITION, SWIM, TRUNK_RADIUS } from '../world';

// Leaf: the parent organism's body and the lattice it hides behind. The body
// is scenery — a bloated, banded grub clamped round the trunk with a ring
// mouth facing the approach — and the lattice is three concentric rings of
// truss-like webbing, one segment per hatchling of the brood that feeds it,
// each segment tied back to its hatchling by a feeding filament. Construction
// and animation only; the spine says which segment withers and when.

export type BossPalette = {
  body: Color;
  bodyLight: Color;
  bodyDark: Color;
  glow: Color;
  hot: Color;
  flash: Color;
};

export type BossMode = 'dug-in' | 'tearing' | 'gone' | 'holding';

export type BossFrame = {
  time: number;
  dt: number;
  camera: Camera;
  mode: BossMode;
  /** 0..1 through the tear-loose animation. */
  tear: number;
  /** 0..1 convulsion before a brood is pumped. */
  convulse: number;
  /** 0..1 thrash after losing part of its grip. */
  flinch: number;
  bare: boolean;
  /** 0..1 pulse on the beat. */
  beat: number;
  /** Live hatchlings, each feeding one web segment. */
  tethers: Array<{ ring: number; index: number; position: Vector3 }>;
};

type WebSegment = {
  group: Group;
  material: MeshBasicMaterial;
  anchor: Vector3; // local midpoint
  alive: boolean;
  wither: number; // 0..1 once dying; -1 while alive
  grow: number; // 0..1 regrowth
  fed: number;
};

const RING_RADII = [11.2, 8.1, 5.2];
const RING_DEPTH = [7.6, 6.5, 5.4];
const MAX_TETHERS = 18;

function ribbon(points: Vector3[], width: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const length = Math.hypot(tx, ty) || 1;
    const px = (-ty / length) * width * 0.5;
    const py = (tx / length) * width * 0.5;
    positions.push(points[i].x + px, points[i].y + py, points[i].z, points[i].x - px, points[i].y - py, points[i].z);
    if (i < points.length - 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

function polar(radius: number, angle: number, z: number) {
  return new Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, z);
}

export function createBossRig(palette: BossPalette, ringSegments: readonly number[]) {
  const group = new Group();
  group.position.copy(PARENT_POSITION);
  const body = new Group();
  group.add(body);

  const litMaterial = () => new MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true });
  const glowMaterial = () => new MeshBasicMaterial({ color: 0xffffff, vertexColors: true, fog: false });
  const gained = (color: Color, gain: number) => color.clone().multiplyScalar(gain);
  const placed = (build: (object: Object3D) => void) => {
    const object = new Object3D();
    build(object);
    object.updateMatrix();
    return object.matrix.clone();
  };

  // ---- the body ----
  const mass = new IcosahedronGeometry(1, 3);
  const massPositions = mass.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < massPositions.count; i += 1) {
    v.fromBufferAttribute(massPositions, i);
    const lump = 1 + 0.13 * Math.sin(v.x * 5.3 + 1.1) * Math.sin(v.y * 4.1 + 0.4) + 0.09 * Math.sin(v.z * 7.7 + v.x * 3.1);
    v.multiplyScalar(lump);
    massPositions.setXYZ(i, v.x, v.y, v.z);
  }
  const bandGeometry = new TorusGeometry(1, 0.11, 6, 28);
  const trunkCentre = new Vector3().copy(CROWN).sub(PARENT_POSITION);
  const clampGeometry = new TorusGeometry(TRUNK_RADIUS + 1.1, 0.62, 6, 22, Math.PI * 1.72);
  const spineGeometry = new ConeGeometry(0.34, 2.2, 5);

  // Everything that does not move on its own: the bloated mass, the bands
  // that segment it like a grub, the three clamps it has round the trunk
  // behind it, and the spines down its back.
  const hull: Piece[] = [{ geometry: mass, color: palette.body, scale: [4.5, 5.2, 3.5] }];
  for (const [y, scale] of [[-3.2, 0.66], [-1.5, 0.93], [0.4, 1.0], [2.3, 0.86], [3.8, 0.55]] as const) {
    hull.push({ geometry: bandGeometry, color: palette.bodyDark, scale: [4.55 * scale, 3.55 * scale, 3.4], position: [0, y, 0], rotation: [Math.PI / 2, 0, 0] });
  }
  for (const along of [-3.4, 0.2, 3.6]) {
    hull.push({
      geometry: clampGeometry,
      color: palette.bodyDark,
      then: placed((clamp) => {
        clamp.position.copy(trunkCentre).addScaledVector(SWIM, along + 2.5);
        // Torus axis along the trunk, opening toward the body.
        clamp.lookAt(clamp.position.clone().add(SWIM));
        clamp.rotateZ(Math.PI * 0.64);
      }),
    });
  }
  for (let i = 0; i < 7; i += 1) {
    const angle = -0.9 + (i / 6) * 1.8;
    hull.push({ geometry: spineGeometry, color: palette.bodyDark, position: [Math.sin(angle) * 4.2, 3.6 * Math.cos(angle) + 1.2, -0.6], rotation: [0, 0, -angle] });
  }
  body.add(new Mesh(bake(hull), litMaterial()));
  mass.dispose();
  clampGeometry.dispose();
  spineGeometry.dispose();

  // Sick light in the creases between the bands.
  const creaseGeometry = new TorusGeometry(1, 0.03, 5, 28);
  const creaseMaterial = glowMaterial();
  body.add(new Mesh(bake(([[-2.35, 0.82], [-0.55, 0.99], [1.35, 0.95], [3.05, 0.72]] as const).map(([y, scale]): Piece => ({
    geometry: creaseGeometry,
    color: palette.glow,
    scale: [4.6 * scale, 3.6 * scale, 3],
    position: [0, y, 0],
    rotation: [Math.PI / 2, 0, 0],
  }))), creaseMaterial));
  creaseGeometry.dispose();
  bandGeometry.dispose();

  // The face: a ring mouth with teeth, facing the approach.
  const face = new Group();
  face.position.z = 3.15;
  const lip = new Mesh(new TorusGeometry(2.25, 0.55, 7, 20), new MeshLambertMaterial({ color: palette.bodyLight.clone(), flatShading: true }));
  face.add(lip);
  const toothGeometry = new ConeGeometry(0.2, 1.1, 5);
  const teeth = new Mesh(bake(Array.from({ length: 14 }, (_unused, i): Piece => {
    const angle = (i / 14) * Math.PI * 2;
    return { geometry: toothGeometry, color: gained(palette.flash, 0.55), position: [Math.cos(angle) * 1.75, Math.sin(angle) * 1.75, 0.25], rotation: [0, 0, angle + Math.PI / 2] };
  })), glowMaterial());
  toothGeometry.dispose();
  face.add(teeth);
  const maw = new Mesh(new CircleGeometry(1.95, 20), new MeshBasicMaterial({ color: palette.bodyDark.clone().multiplyScalar(0.5), fog: false }));
  maw.position.z = 0.05;
  face.add(maw);
  const gulletMaterial = new MeshBasicMaterial({ color: palette.hot.clone().multiplyScalar(0.35), fog: false });
  const gullet = new Mesh(new CircleGeometry(1.1, 20), gulletMaterial);
  gullet.position.z = 0.1;
  face.add(gullet);
  body.add(face);

  // A cluster of eyes over the mouth.
  const ballGeometry = new SphereGeometry(1, 8, 6);
  const eyesMaterial = glowMaterial();
  body.add(new Mesh(bake(([[-1.5, 3.1, 0.34], [-0.5, 3.6, 0.42], [0.6, 3.5, 0.36], [1.6, 3.0, 0.3], [0.1, 2.75, 0.24]] as const).map(([x, y, size]): Piece => ({
    geometry: ballGeometry,
    color: gained(palette.hot, 2.0),
    scale: [size, size, size],
    position: [x, y, 2.55 - Math.abs(x) * 0.25],
  }))), eyesMaterial));

  // Brood pores: swell before each pump.
  const poreSites = [[-3.1, 1.2], [3.1, 1.2], [0, -3.7]] as const;
  const pores = new Mesh(bake(poreSites.map(([x, y]): Piece => ({ geometry: ballGeometry, color: palette.bodyLight, scale: [0.95, 0.95, 0.95], position: [x, y, 2.3] }))), litMaterial());
  const poreTipMaterial = glowMaterial();
  const poreTips = new Mesh(bake(poreSites.map(([x, y]): Piece => ({ geometry: ballGeometry, color: gained(palette.glow, 1.4), scale: [0.45, 0.45, 0.45], position: [x * 1.05, y * 1.05, 3.0] }))), poreTipMaterial);
  body.add(pores, poreTips);
  ballGeometry.dispose();

  // ---- the lattice ----
  const web = new Group();
  group.add(web);
  const segments: WebSegment[][] = [];
  const webBase = palette.glow.clone().multiplyScalar(0.95);

  ringSegments.forEach((count, ring) => {
    const radius = RING_RADII[ring];
    const z = RING_DEPTH[ring];
    const inner = RING_RADII[ring + 1] ?? 2.7;
    const innerZ = RING_DEPTH[ring + 1] ?? 3.5;
    const list: WebSegment[] = [];
    for (let index = 0; index < count; index += 1) {
      const a0 = (index / count) * Math.PI * 2 + ring * 0.4;
      const a1 = ((index + 1) / count) * Math.PI * 2 + ring * 0.4;
      const gap = 0.035;
      const parts: BufferGeometry[] = [];
      // A truss: two arcs, cross-braced.
      const STEPS = 10;
      const outerArc: Vector3[] = [];
      const innerArc: Vector3[] = [];
      for (let s = 0; s <= STEPS; s += 1) {
        const a = a0 + gap + ((a1 - a0 - gap * 2) * s) / STEPS;
        const sag = Math.sin((s / STEPS) * Math.PI) * 0.35;
        outerArc.push(polar(radius + 0.55 - sag, a, z));
        innerArc.push(polar(radius - 0.55 - sag, a, z));
      }
      parts.push(ribbon(outerArc, 0.16), ribbon(innerArc, 0.12));
      for (let s = 0; s < STEPS; s += 1) {
        parts.push(ribbon(s % 2 === 0 ? [innerArc[s], outerArc[s + 1]] : [outerArc[s], innerArc[s + 1]], 0.07));
      }
      // A spoke in toward the next ring (or the mouth), and one out into the water.
      const mid = (a0 + a1) / 2;
      parts.push(ribbon([polar(radius - 0.55, mid, z), polar(inner + 0.55, mid + 0.12, innerZ)], 0.09));
      if (ring === 0) {
        const far = polar(radius + 13 + (index % 2) * 5, mid + (index % 2 === 0 ? 0.1 : -0.12), z - 5 - index);
        parts.push(ribbon([polar(radius + 0.55, mid, z), far], 0.08));
      }
      const geometry = mergeGeometries(parts);
      for (const item of parts) item.dispose();
      const material = new MeshBasicMaterial({ color: webBase.clone(), transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide });
      const segmentGroup = new Group();
      const anchor = polar(radius, mid, z);
      // Pivot at the segment's midpoint so it can curl up as it dies.
      const mesh = new Mesh(geometry, material);
      mesh.position.copy(anchor).negate();
      segmentGroup.position.copy(anchor);
      segmentGroup.add(mesh);
      web.add(segmentGroup);
      list.push({ group: segmentGroup, material, anchor, alive: true, wither: -1, grow: 1, fed: 0 });
    }
    segments.push(list);
  });

  // ---- feeding filaments ----
  const tetherPositions = new Float32Array(MAX_TETHERS * 4 * 3);
  const tetherIndices: number[] = [];
  for (let i = 0; i < MAX_TETHERS; i += 1) {
    const a = i * 4;
    tetherIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const tetherGeometry = new BufferGeometry();
  const tetherAttribute = new BufferAttribute(tetherPositions, 3); // shares the array: written every frame
  tetherAttribute.setUsage(DynamicDrawUsage);
  tetherGeometry.setAttribute('position', tetherAttribute);
  tetherGeometry.setIndex(tetherIndices);
  const tetherMaterial = new MeshBasicMaterial({ color: palette.glow.clone().multiplyScalar(0.7), transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide });
  const tethers = new Mesh(tetherGeometry, tetherMaterial);
  tethers.frustumCulled = false;
  group.add(tethers);

  const scratchA = new Vector3();
  const scratchB = new Vector3();
  const scratchDir = new Vector3();
  const scratchPerp = new Vector3();
  const scratchView = new Vector3();
  const colorScratch = new Color();

  function segmentAnchor(ring: number, index: number, out: Vector3) {
    return out.copy(segments[ring][index].anchor).add(group.position);
  }

  function witherSegment(ring: number, index: number) {
    const segment = segments[ring]?.[index];
    if (!segment || !segment.alive) return;
    segment.alive = false;
    segment.wither = 0;
  }

  function setRing(ring: number, alive: number) {
    segments[ring].forEach((segment, index) => {
      const shouldLive = index < alive;
      if (!shouldLive && segment.alive) {
        segment.alive = false;
        segment.wither = 1;
      }
    });
  }

  function regrow() {
    for (const list of segments) {
      for (const segment of list) {
        segment.alive = true;
        segment.wither = -1;
        segment.grow = 0;
      }
    }
  }

  function reset() {
    for (const list of segments) {
      for (const segment of list) {
        segment.alive = true;
        segment.wither = -1;
        segment.grow = 1;
        segment.fed = 0;
      }
    }
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    body.scale.setScalar(1);
    body.visible = true;
    web.visible = true;
  }

  function update(frame: BossFrame) {
    const { time, dt } = frame;

    // -- body --
    if (frame.mode === 'gone') {
      body.visible = false;
    } else if (frame.mode === 'tearing') {
      body.visible = true;
      // Shudder, lose its grip, and fall away turning.
      const shudder = Math.max(0, 1 - frame.tear * 5);
      const fall = Math.max(0, frame.tear - 0.14) / 0.86;
      body.position.set(
        Math.sin(time * 63) * 0.5 * shudder + fall * 5,
        Math.cos(time * 51) * 0.4 * shudder - fall * fall * 30,
        fall * 12,
      );
      body.rotation.set(fall * 2.4, fall * 1.3, fall * 3.1);
      body.scale.setScalar(Math.max(0.05, 1 - fall * 0.72));
    } else {
      body.visible = true;
      const breathe = 1 + Math.sin(time * 2.93) * 0.022 + frame.beat * 0.02;
      const heave = frame.convulse;
      body.scale.set(breathe * (1 + heave * 0.12), breathe * (1 - heave * 0.1), breathe * (1 + heave * 0.2));
      const thrash = frame.flinch;
      body.position.set(Math.sin(time * 37) * 0.45 * thrash, Math.cos(time * 29) * 0.35 * thrash, Math.abs(Math.sin(time * 22)) * 0.6 * thrash);
      body.rotation.set(0, Math.sin(time * 0.83) * 0.05 + Math.sin(time * 33) * 0.1 * thrash, Math.sin(time * 0.61) * 0.04 + Math.sin(time * 27) * 0.13 * thrash);
    }

    // Open the mouth once the lattice is gone; the core is what is inside.
    const open = frame.bare ? 1 : 0;
    lip.scale.setScalar(1 + open * 0.22 + frame.convulse * 0.08);
    teeth.scale.setScalar(1 + open * 0.3);
    teeth.rotation.z = time * (0.25 + open * 0.9);
    gulletMaterial.color.copy(palette.hot).multiplyScalar(0.3 + open * 0.5 + frame.convulse * 0.9 + frame.beat * 0.15);
    const glare = Math.sin(time * 1.7) > 0.93 ? 0.35 : 1;
    eyesMaterial.color.setScalar(glare * (1 + frame.convulse * 0.6));
    // The pores bulge outward as a brood gathers behind them.
    pores.scale.setScalar(1 + frame.convulse * 0.16 + Math.sin(time * 3) * 0.008);
    poreTips.scale.setScalar(1 + frame.convulse * 0.2);
    poreTipMaterial.color.setScalar(1 + frame.convulse * 1.8);
    creaseMaterial.color.setScalar(0.7 + 0.6 * Math.max(0, Math.sin(time * 2.93)) + frame.convulse * 1.2);

    // -- lattice --
    web.visible = frame.mode === 'dug-in' || frame.mode === 'holding';
    for (let ring = 0; ring < segments.length; ring += 1) {
      const list = segments[ring];
      for (let index = 0; index < list.length; index += 1) {
        const segment = list[index];
        segment.fed = Math.max(0, segment.fed - dt * 3);
        if (segment.alive) {
          segment.grow = Math.min(1, segment.grow + dt * 1.6);
          segment.group.visible = true;
          segment.group.scale.setScalar(0.2 + 0.8 * segment.grow);
          segment.group.rotation.z = Math.sin(time * 1.1 + ring * 2 + index) * 0.012;
          const shimmer = 0.62 + 0.3 * Math.sin(time * 3.1 + ring * 1.7 + index * 0.9) + frame.beat * 0.35 + segment.fed * 0.9;
          segment.material.color.copy(webBase).multiplyScalar(shimmer * segment.grow);
        } else if (segment.wither >= 0 && segment.wither < 1) {
          // Dying back: a white snap, then it curls toward its anchor and goes dark.
          segment.wither = Math.min(1, segment.wither + dt / 0.75);
          const k = segment.wither;
          segment.group.visible = true;
          segment.group.scale.set(1 - k * 0.55, 1 - k * 0.8, 1);
          segment.group.rotation.z = k * 0.9 * (index % 2 === 0 ? 1 : -1);
          segment.group.position.copy(segment.anchor);
          segment.group.position.y -= k * k * 2.2;
          colorScratch.copy(palette.flash).multiplyScalar(Math.max(0, 1 - k * 3.2) * 2.2);
          segment.material.color.copy(webBase).multiplyScalar((1 - k) ** 2).add(colorScratch);
        } else {
          segment.group.visible = false;
          segment.group.position.copy(segment.anchor);
          segment.group.scale.setScalar(1);
        }
      }
    }

    // -- feeding filaments: hatchling to the segment it feeds --
    frame.camera.getWorldDirection(scratchView);
    let used = 0;
    if (frame.mode === 'dug-in') {
      for (const tether of frame.tethers) {
        if (used >= MAX_TETHERS) break;
        const segment = segments[tether.ring]?.[tether.index];
        if (!segment || !segment.alive) continue;
        segment.fed = 1;
        scratchA.copy(segment.anchor);
        scratchB.copy(tether.position).sub(group.position);
        scratchDir.copy(scratchB).sub(scratchA);
        scratchPerp.crossVectors(scratchDir, scratchView).normalize().multiplyScalar(0.11 + 0.04 * Math.sin(time * 11 + used));
        const o = used * 12;
        tetherPositions[o] = scratchA.x + scratchPerp.x * 1.7;
        tetherPositions[o + 1] = scratchA.y + scratchPerp.y * 1.7;
        tetherPositions[o + 2] = scratchA.z + scratchPerp.z * 1.7;
        tetherPositions[o + 3] = scratchA.x - scratchPerp.x * 1.7;
        tetherPositions[o + 4] = scratchA.y - scratchPerp.y * 1.7;
        tetherPositions[o + 5] = scratchA.z - scratchPerp.z * 1.7;
        tetherPositions[o + 6] = scratchB.x + scratchPerp.x;
        tetherPositions[o + 7] = scratchB.y + scratchPerp.y;
        tetherPositions[o + 8] = scratchB.z + scratchPerp.z;
        tetherPositions[o + 9] = scratchB.x - scratchPerp.x;
        tetherPositions[o + 10] = scratchB.y - scratchPerp.y;
        tetherPositions[o + 11] = scratchB.z - scratchPerp.z;
        used += 1;
      }
    }
    for (let i = used * 12; i < tetherPositions.length; i += 1) tetherPositions[i] = 0;
    tetherAttribute.needsUpdate = true;
    tetherMaterial.color.copy(palette.glow).multiplyScalar(0.95 + frame.beat * 0.6);
  }

  return { group, update, witherSegment, setRing, regrow, reset, segmentAnchor };
}

export type BossRig = ReturnType<typeof createBossRig>;
