import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { additiveMaterialParameters, createAdditiveBasicMaterial } from '../../../engine/visual-kit';

// Hostile craft and emplacements. Every model is built nose-toward-+Z (so
// `lookAt` points it at its target) from a dark fill, a set of hot edge
// lines, and a few emissive cores; the spine recolours those three part
// kinds for lock, damage, and denial. Geometry is shared across instances —
// only materials are per-enemy.

export type TintPart = {
  material: MeshBasicMaterial | LineBasicMaterial;
  base: Color;
  kind: 'fill' | 'edge' | 'core';
};

export type EnemyColors = {
  fill: Color;
  edge: Color;
  core: Color;
  engine: Color;
  hot: Color;
  shield: Color;
};

type Parts = TintPart[];

function fill(group: Group, parts: Parts, geometry: BufferGeometry, color: Color) {
  const material = new MeshBasicMaterial({ color: color.clone(), side: DoubleSide });
  const mesh = new Mesh(geometry, material);
  group.add(mesh);
  parts.push({ material, base: color.clone(), kind: 'fill' });
  return mesh;
}

function edges(group: Group, parts: Parts, geometry: BufferGeometry, color: Color) {
  const material = new LineBasicMaterial(additiveMaterialParameters({ color: color.clone() }));
  const lines = new LineSegments(geometry, material);
  group.add(lines);
  parts.push({ material, base: color.clone(), kind: 'edge' });
  return lines;
}

function core(group: Group, parts: Parts, geometry: BufferGeometry, color: Color, additive = false) {
  const material = additive ? createAdditiveBasicMaterial({ color: color.clone(), side: DoubleSide }) : new MeshBasicMaterial({ color: color.clone() });
  const mesh = new Mesh(geometry, material);
  group.add(mesh);
  parts.push({ material, base: color.clone(), kind: 'core' });
  return mesh;
}

function softDisc(segments = 12) {
  const positions: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < segments; i += 1) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    positions.push(0, 0, 0, Math.cos(a0), Math.sin(a0), 0, Math.cos(a1), Math.sin(a1), 0);
    colors.push(1, 1, 1, 0, 0, 0, 0, 0, 0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

const DISC = softDisc();

/** An additive soft glow disc: engine flares, charge halos. Returned so the spine can scale it. */
function halo(group: Group, color: Color, radius: number) {
  const material = new MeshBasicMaterial(additiveMaterialParameters({ color: color.clone(), vertexColors: true, side: DoubleSide }));
  const mesh = new Mesh(DISC, material);
  mesh.scale.setScalar(radius);
  group.add(mesh);
  return mesh;
}

function triangles(points: number[]) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// ---- shared geometry ---------------------------------------------------------------------

function flat(geometry: BufferGeometry) {
  const result = geometry.index ? geometry.toNonIndexed() : geometry;
  result.deleteAttribute('uv');
  return result;
}

const dartBody = (() => {
  const body = new ConeGeometry(0.5, 3.0, 4).rotateX(Math.PI / 2).scale(1, 0.5, 1);
  // Swept wings and a pair of canted tail fins: an arrowhead from any angle.
  const wings = triangles([
    0.2, 0, 0.7, 2.0, -0.1, -1.4, 0.2, 0, -1.0,
    -0.2, 0, 0.7, -0.2, 0, -1.0, -2.0, -0.1, -1.4,
    0.25, 0.05, -0.5, 0.75, 0.95, -1.5, 0.25, 0.05, -1.3,
    -0.25, 0.05, -0.5, -0.25, 0.05, -1.3, -0.75, 0.95, -1.5,
  ]);
  const merged = mergeGeometries([flat(body), wings], false);
  return { fill: merged, edges: new EdgesGeometry(merged, 20) };
})();

const weaverBody = (() => {
  const boomL = new BoxGeometry(0.36, 0.36, 3.2).translate(-1.0, 0, 0);
  const boomR = new BoxGeometry(0.36, 0.36, 3.2).translate(1.0, 0, 0);
  const span = new BoxGeometry(2.4, 0.1, 0.9).translate(0, 0, -0.2);
  const pod = new OctahedronGeometry(0.5, 0).scale(1, 0.8, 1.5);
  const noseL = new ConeGeometry(0.26, 0.9, 4).rotateX(Math.PI / 2).translate(-1.0, 0, 2.0);
  const noseR = new ConeGeometry(0.26, 0.9, 4).rotateX(Math.PI / 2).translate(1.0, 0, 2.0);
  const merged = mergeGeometries([boomL, boomR, span, pod, noseL, noseR].map(flat), false);
  return { fill: merged, edges: new EdgesGeometry(merged, 25) };
})();

const gunshipBody = (() => {
  const slab = new CylinderGeometry(2.3, 2.3, 0.5, 6).scale(1, 1, 0.5);
  const hornL = new BoxGeometry(0.5, 0.36, 2.2).translate(-1.9, 0, 1.0);
  const hornR = new BoxGeometry(0.5, 0.36, 2.2).translate(1.9, 0, 1.0);
  const barrel = new CylinderGeometry(0.34, 0.42, 2.4, 8).rotateX(Math.PI / 2).translate(0, -0.1, 1.0);
  const fin = new BoxGeometry(0.12, 1.3, 1.3).translate(0, 0.7, -0.7);
  const merged = mergeGeometries([slab, hornL, hornR, barrel, fin].map(flat), false);
  return { fill: merged, edges: new EdgesGeometry(merged, 25) };
})();

const turretBody = (() => {
  const ball = new IcosahedronGeometry(1.0, 1);
  const barrelL = new CylinderGeometry(0.16, 0.2, 1.7, 6).rotateX(Math.PI / 2).translate(-0.36, 0, 1.3);
  const barrelR = new CylinderGeometry(0.16, 0.2, 1.7, 6).rotateX(Math.PI / 2).translate(0.36, 0, 1.3);
  const cowl = new BoxGeometry(1.3, 0.5, 0.8).translate(0, 0, 0.7);
  const merged = mergeGeometries([ball, barrelL, barrelR, cowl].map(flat), false);
  return { fill: merged, edges: new EdgesGeometry(merged, 30) };
})();

const TURRET_RING = new TorusGeometry(1.22, 0.07, 6, 28);
const SMALL_ORB = new SphereGeometry(1, 10, 8);
const GENERATOR_CORE = new OctahedronGeometry(1.25, 0);
const GENERATOR_CORE_EDGES = new EdgesGeometry(GENERATOR_CORE);
const GENERATOR_RING_A = new TorusGeometry(2.0, 0.13, 6, 6);
const GENERATOR_RING_A_EDGES = new EdgesGeometry(GENERATOR_RING_A, 30);
const GENERATOR_RING_B = new TorusGeometry(2.55, 0.1, 6, 28);
const GENERATOR_PRONG = new BoxGeometry(0.24, 1.5, 0.24);
const GENERATOR_BEAM = new CylinderGeometry(0.2, 0.34, 1, 6, 1, true);

const CORE_PETAL = (() => {
  const plate = new BoxGeometry(1.7, 1.25, 0.5);
  return { fill: plate, edges: new EdgesGeometry(plate) };
})();
const CORE_HEART = new IcosahedronGeometry(1.45, 1);
const CORE_HEART_EDGES = new EdgesGeometry(new IcosahedronGeometry(1.5, 0));
const CORE_SHIELD = new IcosahedronGeometry(3.3, 1);
const CORE_SHIELD_EDGES = new EdgesGeometry(CORE_SHIELD);

const BOLT_CORE = new OctahedronGeometry(0.4, 0).scale(1, 1, 1.9);
const BOLT_BLADE = new PlaneGeometry(2.6, 0.12);

// ---- factories -------------------------------------------------------------------------------

function finish(group: Group, parts: Parts, accent: Color, lockRingScale: number) {
  group.userData.parts = parts;
  group.userData.accent = accent.clone();
  group.userData.lockRingScale = lockRingScale;
  return group;
}

/** Dart: the swarm's interceptor. Arrowhead, twin sensor eyes on the nose, one engine. */
export function createDartMesh(colors: EnemyColors) {
  const group = new Group();
  const parts: Parts = [];
  fill(group, parts, dartBody.fill, colors.fill);
  edges(group, parts, dartBody.edges, colors.edge);
  for (const side of [-1, 1]) {
    const eye = core(group, parts, SMALL_ORB, colors.core);
    eye.scale.setScalar(0.17);
    eye.position.set(side * 0.24, 0.12, 0.75);
  }
  const engine = halo(group, colors.engine, 0.9);
  engine.position.set(0, 0, -1.56);
  group.userData.engines = [engine];
  group.scale.setScalar(1.4);
  return finish(group, parts, colors.edge, 1.15);
}

/** Weaver: a twin-boom corkscrew fighter, seen tail-on — two engines either side of a pod. */
export function createWeaverMesh(colors: EnemyColors) {
  const group = new Group();
  const parts: Parts = [];
  fill(group, parts, weaverBody.fill, colors.fill);
  edges(group, parts, weaverBody.edges, colors.edge);
  const pod = core(group, parts, SMALL_ORB, colors.core);
  pod.scale.set(0.2, 0.2, 0.2);
  pod.position.set(0, 0.34, -0.3);
  const engines = [-1, 1].map((side) => {
    const engine = halo(group, colors.engine, 0.8);
    engine.position.set(side * 1.0, 0, -1.66);
    return engine;
  });
  group.userData.engines = engines;
  group.scale.setScalar(1.2);
  return finish(group, parts, colors.edge, 1.2);
}

/** Gunship: a broad hexagonal slab with horns and a cannon that visibly charges before it fires. */
export function createGunshipMesh(colors: EnemyColors) {
  const group = new Group();
  const parts: Parts = [];
  fill(group, parts, gunshipBody.fill, colors.fill);
  edges(group, parts, gunshipBody.edges, colors.edge);
  for (const side of [-1, 1]) {
    const lamp = core(group, parts, SMALL_ORB, colors.core);
    lamp.scale.setScalar(0.2);
    lamp.position.set(side * 1.1, 0.12, 0.62);
  }
  const charge = halo(group, colors.hot, 1);
  charge.position.set(0, -0.1, 2.3);
  group.userData.charge = 0;
  group.userData.chargeHalo = charge;
  const engines = [-1, 1].map((side) => {
    const engine = halo(group, colors.engine, 0.8);
    engine.position.set(side * 1.2, 0, -0.75);
    return engine;
  });
  group.userData.engines = engines;
  group.scale.setScalar(1.25);
  return finish(group, parts, colors.edge, 1.75);
}

/** Turret: a ball mount with twin barrels and a hot bearing ring; it tracks the canopy. */
export function createTurretMesh(colors: EnemyColors) {
  const group = new Group();
  const parts: Parts = [];
  fill(group, parts, turretBody.fill, colors.fill);
  edges(group, parts, turretBody.edges, colors.edge);
  const ring = core(group, parts, TURRET_RING, colors.edge);
  ring.position.z = 0.1;
  const eye = core(group, parts, SMALL_ORB, colors.core);
  eye.scale.setScalar(0.26);
  eye.position.set(0, 0, 0.98);
  const charge = halo(group, colors.hot, 1);
  charge.position.set(0, 0, 2.2);
  group.userData.charge = 0;
  group.userData.chargeHalo = charge;
  return finish(group, parts, colors.edge, 1.25);
}

/** Shield generator head: a bright core in counter-rotating rings, feeding a beam up into the shield. */
export function createGeneratorMesh(colors: EnemyColors) {
  const group = new Group();
  const parts: Parts = [];
  const heart = core(group, parts, GENERATOR_CORE, colors.hot);
  edges(group, parts, GENERATOR_CORE_EDGES, colors.edge);
  const ringA = fill(group, parts, GENERATOR_RING_A, colors.fill.clone().multiplyScalar(1.6));
  const ringALines = edges(group, parts, GENERATOR_RING_A_EDGES, colors.edge);
  const ringB = core(group, parts, GENERATOR_RING_B, colors.shield);
  ringB.rotation.x = Math.PI / 2;
  ringA.userData.spinSpeed = 1.9;
  ringALines.userData.spinSpeed = 1.9;
  ringB.userData.spinSpeed = -1.3;
  for (let i = 0; i < 4; i += 1) {
    const prong = new Mesh(GENERATOR_PRONG, (ringA.material as MeshBasicMaterial));
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    prong.position.set(Math.cos(angle) * 1.5, -1.2, Math.sin(angle) * 1.5);
    group.add(prong);
  }
  // The feed beam: straight up, into the shield film.
  const beamMaterial = createAdditiveBasicMaterial({ color: colors.shield.clone().multiplyScalar(0.9), side: DoubleSide });
  const beam = new Mesh(GENERATOR_BEAM, beamMaterial);
  beam.scale.set(1, 72, 1);
  beam.position.y = 37;
  group.add(beam);
  const glow = halo(group, colors.hot.clone().multiplyScalar(0.45), 2.0);
  group.userData.spinParts = [ringA, ringALines, ringB];
  group.userData.heart = heart;
  group.userData.beam = beam;
  group.userData.billboards = [glow];
  return finish(group, parts, colors.hot, 2.1);
}

/**
 * Power core: six armour petals over a white-hot heart, optionally under a
 * shield film. `setStage(remaining)` strips layers: 3 = film + shell + heart,
 * 2 = shell + heart, 1 = heart alone.
 */
export function createCoreMesh(colors: EnemyColors) {
  const group = new Group();
  const parts: Parts = [];
  const heart = core(group, parts, CORE_HEART, colors.hot);
  const heartLines = edges(group, parts, CORE_HEART_EDGES, colors.core);
  const glow = halo(group, colors.hot.clone().multiplyScalar(0.5), 3.4);
  glow.position.z = 0.4;
  const petals: Array<Mesh | LineSegments> = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    const holder = new Group();
    holder.rotation.z = angle;
    const material = new MeshBasicMaterial({ color: colors.fill.clone().multiplyScalar(1.5) });
    const plate = new Mesh(CORE_PETAL.fill, material);
    plate.position.set(0, 1.25, 0.95);
    plate.rotation.x = -0.32;
    const lineMaterial = new LineBasicMaterial(additiveMaterialParameters({ color: colors.edge.clone() }));
    const lines = new LineSegments(CORE_PETAL.edges, lineMaterial);
    lines.position.copy(plate.position);
    lines.rotation.copy(plate.rotation);
    holder.add(plate, lines);
    group.add(holder);
    parts.push({ material, base: material.color.clone(), kind: 'fill' }, { material: lineMaterial, base: colors.edge.clone(), kind: 'edge' });
    petals.push(plate, lines);
  }
  const film = new Mesh(CORE_SHIELD, createAdditiveBasicMaterial({ color: colors.shield.clone().multiplyScalar(0.16), side: DoubleSide }));
  const filmLines = new LineSegments(CORE_SHIELD_EDGES, new LineBasicMaterial(additiveMaterialParameters({ color: colors.shield.clone().multiplyScalar(1.2) })));
  group.add(film, filmLines);
  group.userData.spinParts = [heartLines];
  heartLines.userData.spinSpeed = 0.9;
  group.userData.billboards = [glow];
  group.userData.remaining = -1;
  group.userData.setStage = (remaining: number) => {
    if (group.userData.remaining === remaining) return;
    group.userData.remaining = remaining;
    const shielded = remaining >= 3;
    const shelled = remaining >= 2;
    film.visible = shielded;
    filmLines.visible = shielded;
    for (const petal of petals) petal.visible = shelled;
    heart.scale.setScalar(shelled ? 0.7 : 1);
    glow.scale.setScalar(shelled ? 1.6 : 3.4);
  };
  group.userData.setStage(2);
  return finish(group, parts, colors.hot, 2.3);
}

/** Point-defense bolt: a crimson slug with crossed flare blades. Nothing friendly is this colour. */
export function createBoltMesh(colors: EnemyColors) {
  const group = new Group();
  const parts: Parts = [];
  core(group, parts, BOLT_CORE, colors.hot);
  for (const rotation of [0, Math.PI / 2]) {
    const blade = core(group, parts, BOLT_BLADE, colors.core, true);
    blade.rotation.z = rotation;
  }
  const glow = halo(group, colors.core, 1.5);
  group.userData.isHostileShot = true;
  group.userData.trailColor = colors.core.clone().multiplyScalar(0.8);
  group.userData.pulse = glow;
  return finish(group, parts, colors.core, 1.0);
}
