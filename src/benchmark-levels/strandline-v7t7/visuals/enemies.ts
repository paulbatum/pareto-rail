import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { BufferGeometry, Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Leaf: the parasites. Five bodies with five silhouettes —
//   mite    a ticked disc with six hooked legs
//   leech   a long segmented ribbon with a ring mouth
//   sac     a swollen bulb on a stalk with a puckered orifice
//   spore   a small spiked star
//   brood   a one-eyed tadpole
// — plus the parent's exposed core. Bodies are flat-shaded and lit from above
// so they read as solid, dark things in bright water; everything that glows
// is unlit and keeps its colour with bloom off. Each body is a handful of
// merged, vertex-coloured meshes (one per moving part), built once per kind
// and shared, so a screenful of them stays cheap. Construction only: colours
// come in through the palette argument, motion through `animate*`.

export type ParasitePalette = {
  body: Color;
  bodyLight: Color;
  bodyDark: Color;
  glow: Color;
  hot: Color;
  flash: Color;
};

export type GlowPart = { material: MeshBasicMaterial; base: Color };

export type ParasiteRig = {
  kind: string;
  /** Everything that glows, for flashes and lock tints. */
  glow: GlowPart[];
  /** Lit body materials, for the hit flash. */
  bodies: MeshLambertMaterial[];
  /** Named moving parts. */
  parts: Record<string, Object3D>;
  segments: Object3D[];
  /** Radius the lock marker should hug. */
  radius: number;
};

const SPHERE = new SphereGeometry(1, 12, 9);
const SPHERE_LOW = new SphereGeometry(1, 8, 6);
const CONE = new ConeGeometry(1, 1, 6);
const TORUS_THIN = new TorusGeometry(1, 0.06, 6, 24);
const TORUS_MID = new TorusGeometry(1, 0.13, 6, 20);
const ICO = new IcosahedronGeometry(1, 0);
const ICO_FINE = new IcosahedronGeometry(1, 1);
const DISC = new CircleGeometry(1, 20);
const WHITE = new Color(1, 1, 1);

export type Piece = {
  geometry: BufferGeometry;
  color: Color;
  scale?: [number, number, number];
  position?: [number, number, number];
  rotation?: [number, number, number];
  /** Applied after the piece's own transform (e.g. to place a whole leg). */
  then?: Matrix4;
};

const pieceMatrix = new Matrix4();
const piecePosition = new Vector3();
const pieceQuaternion = new Quaternion();
const pieceScale = new Vector3();
const pieceEuler = new Euler();

/** Bake a list of coloured primitives into one vertex-coloured geometry. */
export function bake(pieces: Piece[]) {
  const baked = pieces.map((piece) => {
    const geometry = piece.geometry.index ? piece.geometry.toNonIndexed() : piece.geometry.clone();
    piecePosition.set(...(piece.position ?? [0, 0, 0]));
    pieceQuaternion.setFromEuler(pieceEuler.set(...(piece.rotation ?? [0, 0, 0])));
    pieceScale.set(...(piece.scale ?? [1, 1, 1]));
    pieceMatrix.compose(piecePosition, pieceQuaternion, pieceScale);
    if (piece.then) pieceMatrix.premultiply(piece.then);
    geometry.applyMatrix4(pieceMatrix);
    const count = geometry.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      colors[i * 3] = piece.color.r;
      colors[i * 3 + 1] = piece.color.g;
      colors[i * 3 + 2] = piece.color.b;
    }
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    geometry.deleteAttribute('uv');
    return geometry;
  });
  const merged = mergeGeometries(baked);
  for (const geometry of baked) geometry.dispose();
  merged.computeVertexNormals();
  return merged;
}

const geometryCache = new Map<string, BufferGeometry>();
function cached(key: string, build: () => Piece[]) {
  let geometry = geometryCache.get(key);
  if (!geometry) {
    geometry = bake(build());
    geometryCache.set(key, geometry);
  }
  return geometry;
}

const gained = (color: Color, gain: number) => color.clone().multiplyScalar(gain);

function rigOf(kind: string, radius: number): ParasiteRig {
  return { kind, glow: [], bodies: [], parts: {}, segments: [], radius };
}

function litMesh(rig: ParasiteRig, geometry: BufferGeometry) {
  const material = new MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true });
  rig.bodies.push(material);
  return new Mesh(geometry, material);
}

function glowMesh(rig: ParasiteRig, geometry: BufferGeometry) {
  const material = new MeshBasicMaterial({ color: 0xffffff, vertexColors: true, fog: false });
  rig.glow.push({ material, base: WHITE.clone() });
  return new Mesh(geometry, material);
}

function haloMesh(rig: ParasiteRig, color: Color, gain: number, radius: number) {
  const base = gained(color, gain);
  const material = new MeshBasicMaterial({ color: base.clone(), transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, side: DoubleSide });
  rig.glow.push({ material, base });
  const mesh = new Mesh(DISC, material);
  mesh.scale.set(radius, radius, 1);
  return mesh;
}

function finish(group: Group, rig: ParasiteRig) {
  group.userData.rig = rig;
  return group;
}

// ---- mite -------------------------------------------------------------------------

export function createMiteMesh(palette: ParasitePalette) {
  const rig = rigOf('mite', 1.75);
  const group = new Group();

  // Carapace: a domed shell with three segment ridges across the back.
  const shell = litMesh(rig, cached('mite-shell', () => [
    { geometry: SPHERE, color: palette.body, scale: [1.05, 0.96, 0.6] },
    ...[-0.42, 0, 0.42].map((y): Piece => ({
      geometry: TORUS_MID,
      color: palette.bodyDark,
      scale: [0.92 * Math.sqrt(1 - y * y * 0.9), 0.3, 0.5],
      position: [0, y, 0.2],
      rotation: [Math.PI / 2, 0, 0],
    })),
  ]));
  group.add(shell);
  rig.parts.shell = shell;

  // Six hooked legs: dark thighs, sick-lit hooks.
  const legPlacement = (i: number) => {
    const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
    return new Matrix4().compose(
      new Vector3(Math.cos(angle) * 0.8, Math.sin(angle) * 0.8, 0),
      new Quaternion().setFromEuler(new Euler(0, 0, angle - Math.PI / 2)),
      new Vector3(1, 1, 1),
    );
  };
  const legs = new Group();
  legs.add(litMesh(rig, cached('mite-thighs', () => [0, 1, 2, 3, 4, 5].map((i): Piece => ({
    geometry: CONE,
    color: palette.bodyDark,
    scale: [0.16, 0.9, 0.16],
    position: [0, 0.45, 0],
    then: legPlacement(i),
  })))));
  legs.add(glowMesh(rig, cached('mite-hooks', () => [0, 1, 2, 3, 4, 5].map((i): Piece => ({
    geometry: CONE,
    color: gained(palette.glow, 0.9),
    scale: [0.09, 0.62, 0.09],
    position: [0, 1.0, 0.24],
    rotation: [1.15, 0, 0],
    then: legPlacement(i),
  })))));
  group.add(legs);
  rig.parts.legs = legs;

  // The rim it clamps with, and three eyes.
  const face = glowMesh(rig, cached('mite-face', () => [
    { geometry: TORUS_THIN, color: gained(palette.glow, 1.25), scale: [1.08, 1.0, 1.4] },
    ...([[-0.36, 0.2], [0.36, 0.2], [0, -0.3]] as const).map(([x, y]): Piece => ({
      geometry: SPHERE_LOW,
      color: gained(palette.hot, 2.3),
      scale: [0.2, 0.2, 0.16],
      position: [x, y, 0.52],
    })),
  ]));
  group.add(face);

  group.scale.setScalar(1.22);
  return finish(group, rig);
}

export function animateMite(group: Object3D, time: number) {
  const rig = group.userData.rig as ParasiteRig;
  const kick = (group.userData.kick as number | undefined) ?? 0;
  const latched = (group.userData.latched as number | undefined) ?? 0;
  // Legs fold against the strand while clamped on, and flare with every hop.
  const spread = latched ? 0.74 : 1 + kick * 0.42;
  rig.parts.legs.scale.set(spread, spread, 1);
  rig.parts.legs.rotation.z = Math.sin(time * 2.3 + group.id) * 0.08 - kick * 0.5;
  rig.parts.shell.scale.set(1 - kick * 0.1, 1 - kick * 0.1, 1 + kick * 0.36);
}

// ---- leech ------------------------------------------------------------------------

const LEECH_SEGMENTS = 7;

export function createLeechMesh(palette: ParasitePalette) {
  const rig = rigOf('leech', 1.7);
  const group = new Group();
  const dark = new MeshLambertMaterial({ color: palette.body.clone(), flatShading: true });
  const light = new MeshLambertMaterial({ color: palette.bodyLight.clone(), flatShading: true });
  rig.bodies.push(dark, light);
  for (let i = 0; i < LEECH_SEGMENTS; i += 1) {
    const t = i / (LEECH_SEGMENTS - 1);
    const radius = 0.58 * (1 - t * 0.72);
    const segment = new Mesh(SPHERE_LOW, i % 2 === 0 ? dark : light);
    segment.scale.set(radius * 1.35, radius * 0.66, radius * 1.3);
    segment.position.z = 1.7 - i * 0.7;
    group.add(segment);
    rig.segments.push(segment);
  }

  // The head: a ring mouth, two eyes, and side fins that make it a ribbon.
  const head = new Group();
  head.position.z = 1.7;
  const mouth = glowMesh(rig, cached('leech-mouth', () => [
    { geometry: TORUS_MID, color: gained(palette.hot, 1.9), scale: [0.44, 0.44, 0.5], position: [0, 0, 0.55] },
    { geometry: SPHERE_LOW, color: gained(palette.hot, 2.2), scale: [0.13, 0.13, 0.13], position: [-0.44, 0.26, 0.3] },
    { geometry: SPHERE_LOW, color: gained(palette.hot, 2.2), scale: [0.13, 0.13, 0.13], position: [0.44, 0.26, 0.3] },
  ]));
  head.add(mouth);
  rig.parts.mouth = mouth;
  head.add(litMesh(rig, cached('leech-fins', () => [-1, 1].map((side): Piece => ({
    geometry: CONE,
    color: palette.bodyDark,
    scale: [0.12, 2.6, 0.5],
    position: [side * 0.64, 0, -1.3],
    rotation: [-Math.PI / 2, 0, side * 0.12],
  })))));
  group.add(head);
  rig.parts.head = head;

  // A row of lights down its back.
  const lights = glowMesh(rig, cached('leech-lights', () => [1, 3, 5].map((i): Piece => {
    const radius = 0.58 * (1 - (i / (LEECH_SEGMENTS - 1)) * 0.72);
    return { geometry: SPHERE_LOW, color: gained(palette.glow, 1.6), scale: [radius * 0.36, radius * 0.26, radius * 0.36], position: [0, radius * 0.6, 1.7 - i * 0.7] };
  })));
  group.add(lights);
  rig.parts.lights = lights;

  group.scale.setScalar(1.4);
  return finish(group, rig);
}

export function animateLeech(group: Object3D) {
  const rig = group.userData.rig as ParasiteRig;
  const swim = (group.userData.swim as number | undefined) ?? 0;
  const coiled = (group.userData.coiled as number | undefined) ?? 0;
  const lunge = (group.userData.lunge as number | undefined) ?? 0;
  for (let i = 0; i < LEECH_SEGMENTS; i += 1) {
    const segment = rig.segments[i];
    const t = i / (LEECH_SEGMENTS - 1);
    if (coiled) {
      // Wound tight: the body corkscrews.
      const turn = swim * 0.9 - i * 0.95;
      segment.position.x = Math.cos(turn) * 0.55 * (0.3 + t);
      segment.position.y = Math.sin(turn) * 0.55 * (0.3 + t);
    } else {
      segment.position.x = Math.sin(swim - i * 0.85) * 0.5 * (0.2 + t) * (1 - lunge * 0.85);
      segment.position.y = Math.cos(swim * 0.5 - i * 0.45) * 0.08;
    }
  }
  const head = rig.segments[0];
  rig.parts.head.position.x = head.position.x;
  rig.parts.head.position.y = head.position.y;
  rig.parts.lights.position.x = rig.segments[3].position.x * 0.7;
  rig.parts.lights.position.y = rig.segments[3].position.y * 0.7;
  rig.parts.mouth.scale.setScalar(1 + lunge * 0.9 + (coiled ? 0 : Math.sin(swim * 0.6) * 0.08));
}

// ---- sac --------------------------------------------------------------------------

export function createSacMesh(palette: ParasitePalette) {
  const rig = rigOf('sac', 2.1);
  const group = new Group();

  const bulb = new Group();
  bulb.add(litMesh(rig, cached('sac-bulb', () => [
    { geometry: SPHERE, color: palette.bodyLight, scale: [1.2, 1.45, 1.2] },
    ...([[0.5, 1.2, 0.2], [-0.45, 1.15, 0.3], [0.05, 1.42, -0.1]] as const).map(([x, y, z]): Piece => ({
      geometry: SPHERE_LOW,
      color: palette.bodyDark,
      scale: [0.34, 0.3, 0.34],
      position: [x, y, z],
    })),
  ])));
  const veins = glowMesh(rig, cached('sac-veins', () => ([[0.4, 0.2, 1.0], [-0.5, 0.9, 0.96], [1.3, -0.4, 0.9]] as const).map(([tiltX, tiltZ, scale]): Piece => ({
    geometry: TORUS_THIN,
    color: gained(palette.glow, 1.3),
    scale: [1.23 * scale, 1.23 * scale, 1.4],
    rotation: [tiltX, 0, tiltZ],
  }))));
  bulb.add(veins);
  rig.parts.veins = veins;
  group.add(bulb);
  rig.parts.bulb = bulb;

  // The orifice it spits from, puckered toward the viewer.
  const orifice = glowMesh(rig, cached('sac-orifice', () => [
    { geometry: TORUS_MID, color: gained(palette.hot, 1.7), scale: [0.5, 0.5, 0.8] },
    { geometry: DISC, color: gained(palette.hot, 0.9), scale: [0.44, 0.44, 1], position: [0, 0, -0.02] },
  ]));
  orifice.position.set(0, -0.1, 1.16);
  group.add(orifice);
  rig.parts.orifice = orifice;

  // The stalk and the roots it grips the strand with.
  group.add(litMesh(rig, cached('sac-roots', () => ([[0, -1.3, 0], [-0.7, -0.9, 0.6], [0.7, -0.9, -0.6]] as const).map(([x, y, lean]): Piece => ({
    geometry: CONE,
    color: palette.bodyDark,
    scale: [0.26, 2.0, 0.26],
    position: [x, y, -1.2],
    rotation: [-Math.PI / 2 - 0.45, 0, lean],
  })))));

  group.scale.setScalar(1.12);
  return finish(group, rig);
}

export function animateSac(group: Object3D, time: number) {
  const rig = group.userData.rig as ParasiteRig;
  const charge = (group.userData.charge as number | undefined) ?? 0;
  const cracked = group.userData.cracked === true;
  const breathe = 1 + Math.sin(time * 2.2 + group.id) * 0.04;
  const swell = breathe * (1 + charge * 0.2) * (cracked ? 0.86 : 1);
  rig.parts.bulb.scale.set(swell, swell * (1 - charge * 0.06), swell);
  if (cracked) rig.parts.bulb.rotation.z = Math.sin(time * 37) * 0.05;
  rig.parts.orifice.scale.setScalar(1 + charge * 0.75 + Math.sin(time * 4.4) * 0.05);
  rig.parts.veins.rotation.y = time * 0.3;
}

// ---- spore ------------------------------------------------------------------------

export function createSporeMesh(palette: ParasitePalette) {
  const rig = rigOf('spore', 1.25);
  const group = new Group();
  group.add(glowMesh(rig, cached('spore-core', () => [{ geometry: ICO, color: gained(palette.hot, 2.4), scale: [0.46, 0.46, 0.46] }])));
  const spikes = litMesh(rig, cached('spore-spikes', () => [0, 1, 2, 3, 4, 5].map((i): Piece => {
    const angle = (i / 6) * Math.PI * 2;
    return {
      geometry: CONE,
      color: palette.bodyLight,
      scale: [0.13, 0.75, 0.13],
      position: [Math.cos(angle) * 0.72, Math.sin(angle) * 0.72, 0],
      rotation: [0, 0, angle - Math.PI / 2],
    };
  })));
  group.add(spikes);
  rig.parts.spikes = spikes;
  const glowDisc = haloMesh(rig, palette.glow, 0.32, 0.95);
  glowDisc.position.z = -0.1;
  group.add(glowDisc);
  rig.parts.halo = glowDisc;
  group.scale.setScalar(1.15);
  return finish(group, rig);
}

export function animateSpore(group: Object3D, time: number) {
  const rig = group.userData.rig as ParasiteRig;
  const braking = (group.userData.braking as number | undefined) ?? 0;
  const throb = 1 + Math.sin(time * (braking ? 26 : 9) + group.id) * 0.14;
  rig.parts.halo.scale.setScalar(0.95 * throb);
  rig.parts.spikes.scale.setScalar(0.9 + (throb - 1) * 1.2);
}

// ---- brood ------------------------------------------------------------------------

export function createBroodMesh(palette: ParasitePalette) {
  const rig = rigOf('brood', 1.45);
  const group = new Group();
  group.add(litMesh(rig, cached('brood-body', () => [{ geometry: SPHERE_LOW, color: palette.bodyLight, scale: [0.66, 0.66, 0.9] }])));
  // One great eye, lidded, and two lit fins.
  const eye = glowMesh(rig, cached('brood-eye', () => [
    { geometry: SPHERE_LOW, color: gained(palette.flash, 2.0), scale: [0.34, 0.34, 0.26], position: [0, 0, 0.7] },
    { geometry: TORUS_MID, color: gained(palette.hot, 1.5), scale: [0.42, 0.42, 0.6], position: [0, 0, 0.62] },
    ...[-1, 1].map((side): Piece => ({
      geometry: CONE,
      color: gained(palette.glow, 1.0),
      scale: [0.1, 0.8, 0.3],
      position: [side * 0.72, 0, -0.1],
      rotation: [0, 0, side * -1.2],
    })),
  ]));
  group.add(eye);
  // The tail it thrashes with.
  const tail = litMesh(rig, cached('brood-tail', () => [0, 1, 2, 3].map((i): Piece => {
    const radius = 0.42 - i * 0.085;
    return { geometry: SPHERE_LOW, color: i % 2 === 0 ? palette.body : palette.bodyLight, scale: [radius, radius, radius * 1.3], position: [0, 0, -0.15 - i * 0.5] };
  })));
  tail.position.z = -0.6;
  group.add(tail);
  rig.parts.tail = tail;
  group.scale.setScalar(1.3);
  return finish(group, rig);
}

export function animateBrood(group: Object3D, time: number) {
  const rig = group.userData.rig as ParasiteRig;
  const emerge = (group.userData.emerge as number | undefined) ?? 1;
  rig.parts.tail.rotation.y = Math.sin(time * 13 + group.id) * 0.55 * (1.6 - emerge * 0.6);
}

// ---- the parent's exposed core --------------------------------------------------------

export function createParentCoreMesh(palette: ParasitePalette) {
  const rig = rigOf('parent', 3.1);
  const group = new Group();
  const heart = glowMesh(rig, cached('core-heart', () => [
    { geometry: ICO_FINE, color: gained(palette.hot, 2.1), scale: [1.55, 1.55, 1.2] },
    { geometry: ICO, color: gained(palette.flash, 2.6), scale: [0.75, 0.75, 0.75], position: [0, 0, 0.9] },
  ]));
  group.add(heart);
  rig.parts.heart = heart;
  const glowDisc = haloMesh(rig, palette.hot, 0.4, 3.3);
  glowDisc.position.z = -0.5;
  group.add(glowDisc);
  rig.parts.halo = glowDisc;

  // The grip: six hooked ribs closed round the heart, in two interleaved
  // sets of three. One set tears away at half health.
  const ribPlacement = (i: number) => {
    const angle = (i / 6) * Math.PI * 2;
    return new Matrix4().compose(
      new Vector3(Math.cos(angle) * 0.9, Math.sin(angle) * 0.9, 0.3),
      new Quaternion().setFromEuler(new Euler(0.35, 0, angle - Math.PI / 2)),
      new Vector3(1, 1, 1),
    );
  };
  for (const [name, indices] of [['ribsA', [0, 2, 4]], ['ribsB', [1, 3, 5]]] as const) {
    const set = new Group();
    set.add(litMesh(rig, cached(`core-${name}-blades`, () => indices.map((i): Piece => ({
      geometry: CONE,
      color: palette.bodyDark,
      scale: [0.3, 2.3, 0.2],
      position: [0, 1.5, 0],
      then: ribPlacement(i),
    })))));
    set.add(glowMesh(rig, cached(`core-${name}-tips`, () => indices.map((i): Piece => ({
      geometry: CONE,
      color: gained(palette.glow, 1.1),
      scale: [0.14, 0.9, 0.14],
      position: [0, 2.5, 0.42],
      rotation: [1.3, 0, 0],
      then: ribPlacement(i),
    })))));
    group.add(set);
    rig.parts[name] = set;
  }
  return finish(group, rig);
}

export function animateParentCore(group: Object3D, time: number) {
  const rig = group.userData.rig as ParasiteRig;
  const flinching = group.userData.flinching === true;
  const stage = (group.userData.stage as number | undefined) ?? 0;
  const beat = 1 + Math.sin(time * 9.5) * 0.07 + Math.max(0, Math.sin(time * 4.75)) ** 6 * 0.2;
  rig.parts.heart.scale.setScalar(flinching ? 0.55 : beat);
  rig.parts.heart.rotation.z = time * 0.7;
  rig.parts.halo.scale.setScalar(3.3 * (flinching ? 0.5 : beat));
  const grip = flinching ? 0.82 : 1 + Math.sin(time * 3) * 0.03;
  rig.parts.ribsA.scale.setScalar(grip);
  rig.parts.ribsA.rotation.z = Math.sin(time * 1.3) * 0.12;
  rig.parts.ribsB.visible = stage === 0;
  rig.parts.ribsB.scale.setScalar(grip);
  rig.parts.ribsB.rotation.z = -Math.sin(time * 1.1) * 0.1;
}
