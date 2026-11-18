import {
  AddEquation,
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Color,
  CustomBlending,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  FogExp2,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  OctahedronGeometry,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  Quaternion,
  Scene,
  SphereGeometry,
  TetrahedronGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  cos,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  mix,
  mx_noise_float,
  normalLocal,
  normalWorld,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  time,
  uniform,
  atan,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { mulberry32 } from '../../../engine/rng';
import {
  BELL_BASE_D,
  BELL_HEIGHT,
  BELL_RADIUS,
  LIFT,
  SIDE,
  STRANDS,
  STRAND_STEP,
  SWIM,
  TRAIL,
  TRUNK_RADIUS,
  axisPoint,
  createStrandlineRail,
  strandRadiusAt,
} from '../world';

// Leaf: geometry and shaders for the water and the animal. Every colour and
// every per-frame number is handed in by the visuals spine; this file decides
// nothing about when or how much.

export type EnvironmentPalette = {
  waterTop: Color;
  waterMid: Color;
  waterDeep: Color;
  waterAbyss: Color;
  sun: Color;
  green: Color;
  gold: Color;
  core: Color;
  sick: Color;
  sickHot: Color;
};

export type EnvironmentFrame = {
  cameraPosition: Vector3;
  /** Sway clock (seconds, never resets). */
  clock: number;
  /** Musical clock in beats. */
  beatClock: number;
  /** 0..1 how alive the animal is. */
  vitality: number;
  /** 0..1 how visibly infested it is. */
  infection: number;
  /** Trail distance the cleansing light has reached (strands behind it are clean). */
  cleanseFront: number;
  /** Brightness of the cleansing front itself. */
  frontGain: number;
  /** Brightness of the pulses travelling down the strands. */
  pulseGain: number;
  /** Distance haze on the strands (1/units). */
  strandHaze: number;
  /** Distance haze on the bell (1/units). */
  bellHaze: number;
  /** 0..1 contraction of the bell. */
  bellPulse: number;
  /** 0..1 how far the infestation still reaches up the bell's canals. */
  bellInfection: number;
  /** Extra strand thickness per unit of distance: keeps the strands readable in the long shots. */
  thicken: number;
  /** Brightness of the water itself. */
  waterGain: number;
  /** How far the animal has drifted on (units along its swim axis). */
  drift: number;
};

export type Environment = {
  root: Group;
  /** Everything that is the animal: moves when it drifts on. */
  animal: Group;
  update(frame: EnvironmentFrame): void;
};

const LIGHT_DIRECTION = new Vector3(-0.3, 1, 0.22).normalize();

const c3 = (color: Color) => vec3(color.r, color.g, color.b);
const v3 = (vector: Vector3) => vec3(vector.x, vector.y, vector.z);

// Shared shader knobs, written once per frame.
const clockU = uniform(0);
const beatClockU = uniform(0);
const vitalityU = uniform(0.14);
const infectionU = uniform(1);
const cleanseFrontU = uniform(-100);
const frontGainU = uniform(0);
const pulseGainU = uniform(0.6);
const strandHazeU = uniform(0.012);
const bellHazeU = uniform(0.0022);
const bellPulseU = uniform(0);
const bellInfectionU = uniform(1);
const thickenU = uniform(0);
const waterGainU = uniform(1);
const camU = uniform(new Vector3());

export function createEnvironmentInternal(scene: Scene, palette: EnvironmentPalette): Environment {
  scene.background = palette.waterDeep.clone();
  scene.fog = new FogExp2(palette.waterDeep.clone().lerp(palette.waterMid, 0.45), 0.0125);

  const root = new Group();
  root.userData.raildIgnoreOcclusion = true; // translucent water and jelly; nothing here hides a target
  const animal = new Group();
  root.add(animal);

  // Light from above for the solid things (the parasites).
  const hemisphere = new HemisphereLight(palette.waterTop.clone().lerp(new Color(1, 1, 1), 0.35), palette.waterAbyss, 2.4);
  const sun = new DirectionalLight(palette.sun.clone().lerp(new Color(1, 1, 1), 0.4), 2.6);
  sun.position.copy(LIGHT_DIRECTION).multiplyScalar(100);
  root.add(hemisphere, sun, sun.target);

  const dome = createWaterDome(palette);
  root.add(dome);
  root.add(createLightShafts(palette));
  root.add(createMarineSnow(palette));

  animal.add(createStrandMesh(palette));
  animal.add(createTrunk(palette));
  animal.add(createBell(palette));
  animal.add(createNodules(palette));

  scene.add(root);

  return {
    root,
    animal,
    update(frame) {
      clockU.value = frame.clock;
      beatClockU.value = frame.beatClock;
      vitalityU.value = frame.vitality;
      infectionU.value = frame.infection;
      cleanseFrontU.value = frame.cleanseFront;
      frontGainU.value = frame.frontGain;
      pulseGainU.value = frame.pulseGain;
      strandHazeU.value = frame.strandHaze;
      bellHazeU.value = frame.bellHaze;
      bellPulseU.value = frame.bellPulse;
      bellInfectionU.value = frame.bellInfection;
      thickenU.value = frame.thicken;
      waterGainU.value = frame.waterGain;
      camU.value.copy(frame.cameraPosition);
      dome.position.copy(frame.cameraPosition);
      animal.position.copy(SWIM).multiplyScalar(frame.drift);
    },
  };
}

// ---- the water ------------------------------------------------------------------

function createWaterDome(palette: EnvironmentPalette) {
  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  const direction = positionLocal.normalize();
  const h = direction.y;

  // Clear blue-green overhead, deep blue below and away.
  let color = mix(c3(palette.waterMid), c3(palette.waterTop), smoothstep(0.25, 0.98, h).pow(1.3));
  color = mix(color, c3(palette.waterDeep), float(1).sub(smoothstep(-0.5, 0.4, h)));
  color = mix(color, c3(palette.waterAbyss), float(1).sub(smoothstep(-1.0, -0.4, h)));

  // The light: a soft bright patch where the surface is, and shafts fanning from it.
  const toward = max(direction.dot(v3(LIGHT_DIRECTION)), 0);
  const e1 = new Vector3().crossVectors(LIGHT_DIRECTION, new Vector3(1, 0, 0)).normalize();
  const e2 = new Vector3().crossVectors(LIGHT_DIRECTION, e1).normalize();
  const around = vec2(direction.dot(v3(e1)), direction.dot(v3(e2)));
  const ring = around.div(max(length(around), 0.0001));
  const rays = mx_noise_float(vec3(ring.x.mul(5.5), ring.y.mul(5.5), time.mul(0.06))).mul(0.5).add(0.5);
  const fine = mx_noise_float(vec3(ring.x.mul(17), ring.y.mul(17), time.mul(0.11).add(4))).mul(0.5).add(0.5);
  const shafts = smoothstep(0.42, 0.9, rays.mul(0.7).add(fine.mul(0.3)))
    .mul(smoothstep(-0.15, 0.75, toward))
    .mul(float(1).sub(smoothstep(0.93, 1.0, toward)).mul(0.6).add(0.4));
  color = color.add(c3(palette.sun).mul(toward.pow(6).mul(0.13).add(toward.pow(44).mul(0.42))));
  color = color.add(c3(palette.sun).mul(shafts).mul(0.085));

  // Slow caustic breathing so the water is never a flat card.
  const caustic = mx_noise_float(direction.mul(3.2).add(vec3(0, time.mul(0.05), 0))).mul(0.06).add(1);
  material.colorNode = color.mul(caustic).mul(waterGainU);

  const dome = new Mesh(new SphereGeometry(900, 40, 24), material);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  return dome;
}

function createLightShafts(palette: EnvironmentPalette) {
  // A handful of real shafts standing in the water along the route, for
  // parallax against the painted ones.
  const rng = mulberry32(0x5eaf00d);
  const rail = createStrandlineRail();
  const geometries: BufferGeometry[] = [];
  const tilt = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), LIGHT_DIRECTION);
  const COUNT = 22;
  for (let i = 0; i < COUNT; i += 1) {
    const u = (i + rng()) / COUNT;
    const base = rail.getPointAt(Math.min(0.94, u * 0.94));
    const angle = rng() * Math.PI * 2;
    const reach = 16 + rng() * 34;
    const width = 3 + rng() * 6;
    const height = 150 + rng() * 80;
    for (const turn of [0, Math.PI / 2]) {
      const plane = new PlaneGeometry(width, height, 1, 1);
      plane.applyMatrix4(new Matrix4().makeRotationY(turn + angle));
      plane.applyMatrix4(new Matrix4().makeTranslation(0, height * 0.32, 0));
      plane.applyMatrix4(new Matrix4().makeRotationFromQuaternion(tilt));
      plane.applyMatrix4(new Matrix4().makeTranslation(base.x + Math.cos(angle) * reach, base.y, base.z + Math.sin(angle) * reach));
      geometries.push(plane);
    }
  }
  const geometry = mergeGeometries(geometries);
  for (const item of geometries) item.dispose();

  const material = new MeshBasicNodeMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide });
  const across = float(1).sub(abs(uv().x.sub(0.5)).mul(2));
  const along = smoothstep(0.0, 0.3, uv().y).mul(float(1).sub(smoothstep(0.55, 1.0, uv().y)).mul(0.5).add(0.5));
  const distance = cameraPosition.distance(positionWorld);
  const shimmer = mx_noise_float(vec3(positionWorld.x.mul(0.05), positionWorld.y.mul(0.012).add(time.mul(0.08)), positionWorld.z.mul(0.05))).mul(0.4).add(0.6);
  material.colorNode = c3(palette.sun)
    .mul(across.pow(2.2))
    .mul(along)
    .mul(shimmer)
    .mul(smoothstep(6, 26, distance))
    .mul(exp(distance.mul(-0.011)))
    .mul(waterGainU)
    .mul(0.06);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

function createMarineSnow(palette: EnvironmentPalette) {
  // Drifting motes, wrapped around the camera in the shader: the speed cue.
  const COUNT = 900;
  const BOX = 72;
  const rng = mulberry32(0x5a0e1);
  const base = new TetrahedronGeometry(1, 0);
  const basePositions = base.getAttribute('position');
  const vertexCount = basePositions.count;
  const positions = new Float32Array(COUNT * vertexCount * 3);
  const centers = new Float32Array(COUNT * vertexCount * 3);
  const seeds = new Float32Array(COUNT * vertexCount);
  for (let i = 0; i < COUNT; i += 1) {
    const cx = rng() * BOX;
    const cy = rng() * BOX;
    const cz = rng() * BOX;
    const size = rng() < 0.1 ? 0.1 + rng() * 0.07 : 0.035 + rng() * 0.05;
    const seed = rng();
    for (let v = 0; v < vertexCount; v += 1) {
      const o = (i * vertexCount + v) * 3;
      positions[o] = basePositions.getX(v) * size;
      positions[o + 1] = basePositions.getY(v) * size;
      positions[o + 2] = basePositions.getZ(v) * size;
      centers[o] = cx;
      centers[o + 1] = cy;
      centers[o + 2] = cz;
      seeds[i * vertexCount + v] = seed;
    }
  }
  base.dispose();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aCenter', new Float32BufferAttribute(centers, 3));
  geometry.setAttribute('aSeed', new Float32BufferAttribute(seeds, 1));

  const material = new MeshBasicNodeMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide });
  const center = attribute<'vec3'>('aCenter', 'vec3');
  const seed = attribute<'float'>('aSeed', 'float');
  const wander = vec3(
    sin(time.mul(0.31).add(seed.mul(40))).mul(0.8),
    time.mul(-0.22).add(sin(time.mul(0.2).add(seed.mul(17))).mul(0.5)),
    sin(time.mul(0.27).add(seed.mul(71))).mul(0.8),
  );
  const offset = center.add(wander).sub(camU).add(BOX / 2);
  const wrapped = offset.sub(floor(offset.div(BOX)).mul(BOX)).sub(BOX / 2);
  material.positionNode = camU.add(wrapped).add(positionLocal);
  const range = length(wrapped);
  const twinkle = sin(time.mul(1.7).add(seed.mul(90))).mul(0.3).add(0.7);
  material.colorNode = mix(c3(palette.waterTop), c3(palette.core), seed)
    .mul(smoothstep(3, 10, range))
    .mul(float(1).sub(smoothstep(22, 36, range)))
    .mul(twinkle)
    .mul(waterGainU)
    .mul(0.85);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

// ---- the strands ----------------------------------------------------------------

type TubeSource = {
  points: Vector3[];
  ds: number[];
  phase: number;
  length: number;
  radiusAt(d: number): number;
};

function buildTubes(sources: TubeSource[], radial: number) {
  const positions: number[] = [];
  const normals: number[] = [];
  const along: number[] = [];
  const phases: number[] = [];
  const lengths: number[] = [];
  const indices: number[] = [];
  const tangent = new Vector3();
  const n1 = new Vector3();
  const n2 = new Vector3();
  const normal = new Vector3();
  let base = 0;
  for (const source of sources) {
    const count = source.points.length;
    if (count < 2) continue;
    for (let k = 0; k < count; k += 1) {
      const point = source.points[k];
      tangent.copy(source.points[Math.min(count - 1, k + 1)]).sub(source.points[Math.max(0, k - 1)]).normalize();
      n1.copy(SIDE).addScaledVector(tangent, -SIDE.dot(tangent));
      if (n1.lengthSq() < 1e-5) n1.copy(LIFT);
      n1.normalize();
      n2.crossVectors(tangent, n1).normalize();
      const radius = source.radiusAt(source.ds[k]);
      for (let j = 0; j < radial; j += 1) {
        const angle = (j / radial) * Math.PI * 2;
        normal.copy(n1).multiplyScalar(Math.cos(angle)).addScaledVector(n2, Math.sin(angle));
        positions.push(point.x + normal.x * radius, point.y + normal.y * radius, point.z + normal.z * radius);
        normals.push(normal.x, normal.y, normal.z);
        along.push(source.ds[k]);
        phases.push(source.phase);
        lengths.push(source.length);
      }
      if (k < count - 1) {
        for (let j = 0; j < radial; j += 1) {
          const a = base + k * radial + j;
          const b = base + k * radial + ((j + 1) % radial);
          const c = a + radial;
          const d = b + radial;
          indices.push(a, c, b, b, c, d);
        }
      }
    }
    base += count * radial;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aAlong', new Float32BufferAttribute(along, 1));
  geometry.setAttribute('aPhase', new Float32BufferAttribute(phases, 1));
  geometry.setAttribute('aLength', new Float32BufferAttribute(lengths, 1));
  geometry.setIndex(indices);
  return geometry;
}

/** Vertex sway shared by everything that rides a strand. Mirrors world.strandSway. */
function swayNode() {
  const d = max(attribute<'float'>('aAlong', 'float'), 0);
  const phase = attribute<'float'>('aPhase', 'float');
  const amp = d.mul(0.0042).add(0.16);
  const a = sin(clockU.mul(0.62).add(d.mul(0.045)).add(phase)).mul(amp);
  const b = sin(clockU.mul(0.47).add(d.mul(0.036)).add(phase.mul(1.7))).mul(amp).mul(0.7);
  return v3(SIDE).mul(a).add(v3(LIFT).mul(b));
}

/** 1 where the cleansing light has already passed, 0 ahead of it. */
function cleanNode() {
  const d = attribute<'float'>('aAlong', 'float');
  return float(1).sub(smoothstep(cleanseFrontU.sub(34), cleanseFrontU, d));
}

function jellyGlow(palette: EnvironmentPalette, options: { body: number; pulse: number }) {
  const d = attribute<'float'>('aAlong', 'float');
  const phase = attribute<'float'>('aPhase', 'float');
  const strandLength = attribute<'float'>('aLength', 'float');
  const view = cameraPosition.sub(positionWorld).normalize();
  const rim = float(1).sub(abs(normalWorld.dot(view))).pow(1.5);
  const body = rim.mul(0.9).add(options.body);
  const distance = cameraPosition.distance(positionWorld);

  // Green into gold, patchily, along each strand.
  const hue = mx_noise_float(vec3(d.mul(0.03), phase.mul(3.1), 0.5)).mul(0.5).add(0.5);
  const glow = mix(c3(palette.green), c3(palette.gold), hue.mul(0.8));

  const clean = cleanNode();
  const infected = smoothstep(0.08, 0.42, mx_noise_float(vec3(d.mul(0.055), phase.mul(7.3), 3.1)))
    .mul(infectionU)
    .mul(float(1).sub(clean));

  // Pulses of light running root to tip, two beats apart.
  const p = fract(d.div(58).sub(beatClockU.mul(0.5)).add(phase.mul(0.16)));
  const packet = smoothstep(0.0, 0.035, p).mul(float(1).sub(smoothstep(0.035, 0.26, p)));

  let color = glow.mul(body).mul(vitalityU.mul(0.85).add(0.42).add(clean.mul(0.4)));
  color = mix(color, c3(palette.sick).mul(body).mul(0.5), infected.mul(0.8));
  color = color.add(
    c3(palette.core)
      .mul(packet)
      .mul(pulseGainU)
      .mul(options.pulse)
      .mul(rim.mul(0.6).add(0.45))
      .mul(float(1).sub(infected.mul(0.75))),
  );
  // Sunlit from above.
  color = color.add(c3(palette.waterTop).mul(max(normalWorld.y, 0)).mul(body).mul(0.14));
  // The cleansing front itself.
  const q = d.sub(cleanseFrontU).div(15);
  color = color.add(c3(palette.core).mul(exp(q.mul(q).negate())).mul(frontGainU).mul(rim.add(0.5)).mul(1.6));

  const tipFade = float(1).sub(smoothstep(strandLength.sub(34), strandLength, d));
  return color.mul(tipFade).mul(smoothstep(3.0, 20, distance)).mul(exp(distance.mul(strandHazeU).negate()));
}

/**
 * Soft-additive: light is added, but each layer also holds back a share of
 * what is behind it, so sixty strands seen end-on settle at a saturated
 * green-gold instead of stacking up to white.
 */
function softGlowMaterial() {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  material.blending = CustomBlending;
  material.blendEquation = AddEquation;
  material.blendSrc = OneFactor;
  material.blendDst = OneMinusSrcAlphaFactor;
  return material;
}

function applySoftGlow(material: MeshBasicNodeMaterial, glow: ReturnType<typeof jellyGlow>) {
  material.colorNode = glow;
  material.opacityNode = glow.dot(vec3(0.35, 0.5, 0.25)).mul(1.15).clamp(0, 0.92);
}

function createStrandMesh(palette: EnvironmentPalette) {
  const sources: TubeSource[] = STRANDS.map((strand) => ({
    points: strand.points,
    ds: strand.ds,
    phase: strand.phase,
    length: strand.length,
    radiusAt: (d: number) => strandRadiusAt(strand, d),
  }));

  // The bell's margin carries its own curtain of fine tentacles.
  const rng = mulberry32(0xbe11);
  const rimCentre = axisPoint(BELL_BASE_D);
  const MARGINAL = 40;
  for (let i = 0; i < MARGINAL; i += 1) {
    const phi = (i / MARGINAL) * Math.PI * 2 + rng() * 0.08;
    const radial = new Vector3().addScaledVector(SIDE, Math.cos(phi)).addScaledVector(LIFT, Math.sin(phi));
    const rootPoint = rimCentre.clone().addScaledVector(radial, BELL_RADIUS * 0.985);
    const reach = 46 + rng() * 74;
    const curl = 0.1 + rng() * 0.16;
    const wobble = rng() * Math.PI * 2;
    const points: Vector3[] = [];
    const ds: number[] = [];
    for (let s = 0; s <= reach; s += STRAND_STEP) {
      const point = rootPoint
        .clone()
        .addScaledVector(TRAIL, s)
        .addScaledVector(radial, -s * curl + Math.sin(s * 0.11 + wobble) * 1.6);
      point.y -= 0.0026 * s * s;
      points.push(point);
      ds.push(BELL_BASE_D + s);
    }
    const length = BELL_BASE_D + reach;
    sources.push({ points, ds, phase: rng() * Math.PI * 2, length, radiusAt: (d) => 0.34 * (1 - 0.8 * ((d - BELL_BASE_D) / reach)) });
  }

  const geometry = buildTubes(sources, 8);
  const material = softGlowMaterial();
  // Far strands are fattened a little so the long shots still show them.
  const swayed = positionLocal.add(swayNode());
  const reach = cameraPosition.distance(swayed);
  material.positionNode = swayed.add(normalLocal.mul(reach.mul(thickenU)));
  applySoftGlow(material, jellyGlow(palette, { body: 0.07, pulse: 1 }));
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

function createTrunk(palette: EnvironmentPalette) {
  // The crown: the thick root column the strands gather into under the bell.
  const points: Vector3[] = [];
  const ds: number[] = [];
  for (let d = BELL_BASE_D - 6; d <= 9; d += 1.5) {
    points.push(axisPoint(d));
    ds.push(d);
  }
  const flare = (d: number) => TRUNK_RADIUS * (1 + 0.5 * Math.max(0, (d - 1) / 8) ** 2 + 0.35 * Math.max(0, (BELL_BASE_D + 4 - d) / 8) ** 2);
  const geometry = buildTubes([{ points, ds, phase: 0.7, length: 200, radiusAt: flare }], 18);
  const material = softGlowMaterial();
  material.side = DoubleSide;
  // Fluted like a column: bright ribs running its length.
  const ribs = abs(sin(uvAngle().mul(9))).pow(6).mul(0.55).add(0.6);
  applySoftGlow(material, jellyGlow(palette, { body: 0.2, pulse: 0.6 }).mul(ribs).mul(0.8));
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

/** Angle of a vertex around the animal's axis, from its local position. */
function uvAngle() {
  const fromAxis = positionLocal.sub(v3(axisPoint(0)));
  const x = fromAxis.dot(v3(SIDE));
  const y = fromAxis.dot(v3(LIFT));
  return atan(y, x);
}

// ---- the bell -------------------------------------------------------------------

function createBell(palette: EnvironmentPalette) {
  const RINGS = 44;
  const SEGMENTS = 112;
  const LIP = 1.14;
  const positions: number[] = [];
  const aA: number[] = [];
  const aPhi: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= RINGS; i += 1) {
    const a = (i / RINGS) * LIP;
    for (let j = 0; j <= SEGMENTS; j += 1) {
      const phi = (j / SEGMENTS) * Math.PI * 2;
      let r: number;
      let h: number;
      if (a <= 1) {
        const theta = (a * Math.PI) / 2;
        r = BELL_RADIUS * Math.sin(theta) ** 0.9;
        h = BELL_HEIGHT * Math.cos(theta) ** 1.15;
      } else {
        // The margin curls back under itself.
        const over = a - 1;
        r = BELL_RADIUS * (1 - over * 0.95);
        h = -over * BELL_HEIGHT * 0.6;
      }
      const scallop = 1 + 0.03 * Math.cos(16 * phi) * Math.max(0, (a - 0.72) / 0.28) ** 2 * (a <= 1 ? 1 : 0.4);
      positions.push(Math.cos(phi) * r * scallop, h, Math.sin(phi) * r * scallop);
      aA.push(a);
      aPhi.push(phi);
    }
  }
  for (let i = 0; i < RINGS; i += 1) {
    for (let j = 0; j < SEGMENTS; j += 1) {
      const a = i * (SEGMENTS + 1) + j;
      const b = a + 1;
      const c = a + SEGMENTS + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aA', new Float32BufferAttribute(aA, 1));
  geometry.setAttribute('aPhi', new Float32BufferAttribute(aPhi, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const material = new MeshBasicNodeMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide });
  const a = attribute<'float'>('aA', 'float');
  const phi = attribute<'float'>('aPhi', 'float');

  // The contraction: the margin draws in, the dome rides up.
  const squeeze = float(1).sub(bellPulseU.mul(0.085).mul(a.mul(a)));
  material.positionNode = vec3(
    positionLocal.x.mul(squeeze),
    positionLocal.y.mul(bellPulseU.mul(0.055).add(1)),
    positionLocal.z.mul(squeeze),
  );

  const view = cameraPosition.sub(positionWorld).normalize();
  const rim = float(1).sub(abs(normalWorld.dot(view))).pow(2.0);
  const distance = cameraPosition.distance(positionWorld);
  const life = vitalityU.mul(0.9).add(0.3);

  // Sixteen radial canals from the crown of the dome to the margin.
  const canals = abs(cos(phi.mul(8))).pow(26).mul(smoothstep(0.1, 0.3, a));
  // Fine ring canals and a bright margin.
  const rings = abs(sin(a.mul(38))).pow(14).mul(0.25).mul(smoothstep(0.35, 0.9, a));
  const margin = smoothstep(0.93, 0.99, a).mul(float(1).sub(smoothstep(1.03, 1.1, a)));
  // Four horseshoe rings round the crown: the classic moon-jelly mark, in gold.
  const gx = abs(a.mul(cos(phi))).sub(0.2);
  const gz = abs(a.mul(sin(phi))).sub(0.2);
  const horseshoe = length(vec2(gx, gz)).sub(0.09).div(0.017);
  const gonads = exp(horseshoe.mul(horseshoe).negate());
  // A ring of light crossing the dome with every contraction.
  const wave = a.sub(fract(beatClockU.mul(0.25)).mul(1.5)).div(0.07);
  const ripple = exp(wave.mul(wave).negate()).mul(float(1).sub(fract(beatClockU.mul(0.25))));
  const shimmer = mx_noise_float(vec3(positionLocal.x.mul(0.045), positionLocal.z.mul(0.045), time.mul(0.12))).mul(0.5).add(0.5);

  // The infestation creeps up the canals from the crown.
  const veins = canals.mul(bellInfectionU).mul(float(1).sub(smoothstep(0.2, 0.85, a.add(shimmer.mul(0.25)))));

  let color = c3(palette.green).mul(rim.mul(0.75).add(0.05).add(shimmer.mul(0.05))).mul(life);
  color = color.add(c3(palette.green).mul(canals.add(rings)).mul(0.5).mul(life).mul(float(1).sub(veins)));
  color = color.add(c3(palette.sick).mul(veins).mul(0.55));
  color = color.add(c3(palette.gold).mul(gonads).mul(vitalityU.mul(0.8).add(0.25)).mul(bellPulseU.mul(0.6).add(0.8)));
  color = color.add(c3(palette.core).mul(margin).mul(0.5).mul(life));
  color = color.add(c3(palette.core).mul(ripple).mul(0.4).mul(vitalityU.add(0.15)));
  color = color.add(c3(palette.waterTop).mul(max(normalWorld.y, 0)).mul(0.07));
  material.colorNode = color.mul(smoothstep(4, 22, distance)).mul(exp(distance.mul(bellHazeU).negate()));

  const mesh = new Mesh(geometry, material);
  mesh.position.copy(axisPoint(BELL_BASE_D));
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), SWIM);
  mesh.frustumCulled = false;
  return mesh;
}

// ---- the infestation crust -------------------------------------------------------

function createNodules(palette: EnvironmentPalette) {
  // Small violet growths clamped all along the strands: the look of the
  // infestation everywhere you are not currently shooting at it.
  const rng = mulberry32(0x90d01e);
  const base = new OctahedronGeometry(1, 1);
  const basePositions = base.getAttribute('position');
  const baseNormals = base.getAttribute('normal');
  const vertexCount = basePositions.count;
  const positions: number[] = [];
  const normals: number[] = [];
  const centers: number[] = [];
  const along: number[] = [];
  const phases: number[] = [];
  const seeds: number[] = [];
  const offset = new Vector3();
  for (const strand of STRANDS) {
    const count = Math.round(strand.length / 46);
    for (let n = 0; n < count; n += 1) {
      const k = 2 + Math.floor(rng() * (strand.points.length - 4));
      const point = strand.points[k];
      const d = strand.ds[k];
      const radius = strandRadiusAt(strand, d);
      const angle = rng() * Math.PI * 2;
      offset.set(0, 0, 0).addScaledVector(SIDE, Math.cos(angle) * radius).addScaledVector(LIFT, Math.sin(angle) * radius);
      const size = 0.22 + rng() * 0.26;
      const squash = 0.6 + rng() * 0.5;
      const seed = rng();
      for (let v = 0; v < vertexCount; v += 1) {
        positions.push(basePositions.getX(v) * size, basePositions.getY(v) * size * squash, basePositions.getZ(v) * size);
        normals.push(baseNormals.getX(v), baseNormals.getY(v), baseNormals.getZ(v));
        centers.push(point.x + offset.x, point.y + offset.y, point.z + offset.z);
        along.push(d);
        phases.push(strand.phase);
        seeds.push(seed);
      }
    }
  }
  base.dispose();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aCenter', new Float32BufferAttribute(centers, 3));
  geometry.setAttribute('aAlong', new Float32BufferAttribute(along, 1));
  geometry.setAttribute('aPhase', new Float32BufferAttribute(phases, 1));
  geometry.setAttribute('aSeed', new Float32BufferAttribute(seeds, 1));

  const material = new MeshBasicNodeMaterial({ fog: false });
  const seed = attribute<'float'>('aSeed', 'float');
  // They shrivel and drop away as the cleansing light passes.
  // …and are too small to matter far away: fold them up rather than leave dark specks.
  const near = exp(cameraPosition.distance(attribute<'vec3'>('aCenter', 'vec3')).mul(strandHazeU).mul(1.6).negate());
  const beside = smoothstep(5, 14, cameraPosition.distance(attribute<'vec3'>('aCenter', 'vec3')));
  const alive = float(1).sub(cleanNode()).mul(infectionU.mul(0.5).add(0.5)).mul(smoothstep(0.12, 0.4, near)).mul(beside);
  const throb = sin(time.mul(2.1).add(seed.mul(60))).mul(0.12).add(1);
  material.positionNode = attribute<'vec3'>('aCenter', 'vec3').add(swayNode()).add(positionLocal.mul(alive).mul(throb));
  const distance = cameraPosition.distance(positionWorld);
  const haze = exp(distance.mul(strandHazeU).mul(1.2).negate());
  const glint = sin(time.mul(1.3).add(seed.mul(31))).mul(0.5).add(0.5).pow(3);
  // Lit from above like every other solid thing; a slow glint so the crust glimmers.
  const lit = normalWorld.y.mul(0.5).add(0.5);
  material.colorNode = mix(
    c3(palette.waterDeep),
    c3(palette.sick).mul(lit.mul(0.55).add(0.22).add(glint.mul(0.45))).add(c3(palette.sickHot).mul(glint.mul(0.2))),
    haze,
  );
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}
