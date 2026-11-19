import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  EdgesGeometry,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { additiveMaterialParameters } from '../../../engine/visual-kit';
import {
  CRIMSON,
  CRIMSON_HOT,
  CYAN,
  DENY_CRIMSON,
  ENEMY_ARMOR,
  ENEMY_EDGE,
  ENEMY_OBSIDIAN,
  hdr,
  ICE_WHITE,
  MOLTEN_GOLD,
  MOLTEN_ORANGE,
} from './palette';

export type EnemyMaterials = {
  hullMat: MeshStandardMaterial;
  glowMat: MeshBasicMaterial;
  edgeMat: LineBasicMaterial;
  baseGlow: Color;
  baseEdge: Color;
  accent: Color;
  baseScale: number;
  deniedTimer: number;
};

function normalizeGeo(raw: BufferGeometry, matrix?: Matrix4): BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (matrix) g.applyMatrix4(matrix);
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

function mergeBucket(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

function makeMatrix(
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): Matrix4 {
  const m = new Matrix4();
  const rot = new Matrix4();
  const rotX = new Matrix4().makeRotationX(rx);
  const rotY = new Matrix4().makeRotationY(ry);
  const rotZ = new Matrix4().makeRotationZ(rz);
  rot.multiplyMatrices(rotZ, rotY).multiply(rotX);
  const scl = new Matrix4().makeScale(sx, sy, sz);
  m.multiplyMatrices(rot, scl);
  m.setPosition(x, y, z);
  return m;
}

// ---- Prebuilt shared geometries for every enemy kind (zero per-spawn geo cost!) ----

type SharedEnemyGeos = {
  hull: BufferGeometry;
  glow: BufferGeometry;
  edges: BufferGeometry;
};

function buildDartGeos(): SharedEnemyGeos {
  // Needle-thin swept-forward obsidian interceptor with crescent blades & twin orange tail thrusters
  const hullParts: BufferGeometry[] = [];
  const glowParts: BufferGeometry[] = [];

  const fuselage = new ConeGeometry(0.42, 3.2, 4);
  hullParts.push(normalizeGeo(fuselage, makeMatrix(0, 0, 0, Math.PI / 2, Math.PI / 4, 0, 1.0, 1.0, 0.72)));
  fuselage.dispose();

  const wing = new BoxGeometry(2.6, 0.14, 0.95);
  hullParts.push(normalizeGeo(wing, makeMatrix(-1.15, 0, 0.35, 0, 0.42, 0.18)));
  hullParts.push(normalizeGeo(wing, makeMatrix(1.15, 0, 0.35, 0, -0.42, -0.18)));
  wing.dispose();

  const prong = new BoxGeometry(0.18, 0.18, 1.45);
  hullParts.push(normalizeGeo(prong, makeMatrix(-1.75, 0.12, -0.35, 0, 0.1, 0)));
  hullParts.push(normalizeGeo(prong, makeMatrix(1.75, 0.12, -0.35, 0, -0.1, 0)));
  prong.dispose();

  // Molten orange cockpit slit + twin engine bells + wingtip slashes (bright even at bloom=0)
  const core = new BoxGeometry(0.36, 0.24, 1.15);
  glowParts.push(normalizeGeo(core, makeMatrix(0, 0.22, -0.15)));
  core.dispose();

  const engine = new CylinderGeometry(0.18, 0.24, 0.5, 6);
  glowParts.push(normalizeGeo(engine, makeMatrix(-0.34, 0, 1.45, Math.PI / 2)));
  glowParts.push(normalizeGeo(engine, makeMatrix(0.34, 0, 1.45, Math.PI / 2)));
  engine.dispose();

  const tip = new BoxGeometry(0.12, 0.12, 0.9);
  glowParts.push(normalizeGeo(tip, makeMatrix(-1.78, 0.12, -0.45)));
  glowParts.push(normalizeGeo(tip, makeMatrix(1.78, 0.12, -0.45)));
  tip.dispose();

  const hull = mergeBucket(hullParts);
  const glow = mergeBucket(glowParts);
  const edges = new EdgesGeometry(hull, 24);
  return { hull, glow, edges };
}

function buildWeaverGeos(): SharedEnemyGeos {
  // Asymmetric tri-vane obsidian corkscrew raider with luminous crimson-orange gyro ring
  const hullParts: BufferGeometry[] = [];
  const glowParts: BufferGeometry[] = [];

  const body = new OctahedronGeometry(0.85, 0);
  hullParts.push(normalizeGeo(body, makeMatrix(0, 0, 0, 0, 0, 0, 1.0, 0.85, 1.55)));
  body.dispose();

  const vane = new BoxGeometry(0.22, 2.35, 0.85);
  for (let i = 0; i < 3; i += 1) {
    const angle = (i * Math.PI * 2) / 3;
    hullParts.push(
      normalizeGeo(
        vane,
        makeMatrix(Math.cos(angle) * 1.15, Math.sin(angle) * 1.15, 0.15, 0, 0, angle + Math.PI / 2),
      ),
    );
  }
  vane.dispose();

  const ring = new TorusGeometry(1.05, 0.12, 6, 12);
  glowParts.push(normalizeGeo(ring, makeMatrix(0, 0, 0.1)));
  ring.dispose();

  const eye = new OctahedronGeometry(0.44, 0);
  glowParts.push(normalizeGeo(eye, makeMatrix(0, 0, -0.82)));
  eye.dispose();

  const hull = mergeBucket(hullParts);
  const glow = mergeBucket(glowParts);
  const edges = new EdgesGeometry(hull, 24);
  return { hull, glow, edges };
}

function buildBomberGeos(): SharedEnemyGeos {
  // Heavy twin-hull catamaran torpedo craft with dorsal armor carapace & twin magma pods
  const hullParts: BufferGeometry[] = [];
  const glowParts: BufferGeometry[] = [];

  const pontoon = new BoxGeometry(1.1, 0.85, 3.6);
  hullParts.push(normalizeGeo(pontoon, makeMatrix(-1.45, -0.1, 0)));
  hullParts.push(normalizeGeo(pontoon, makeMatrix(1.45, -0.1, 0)));
  pontoon.dispose();

  const bridge = new BoxGeometry(3.5, 0.55, 1.8);
  hullParts.push(normalizeGeo(bridge, makeMatrix(0, 0.45, 0.15)));
  bridge.dispose();

  const prow = new ConeGeometry(0.7, 1.4, 4);
  hullParts.push(normalizeGeo(prow, makeMatrix(-1.45, -0.1, -2.3, -Math.PI / 2, Math.PI / 4, 0)));
  hullParts.push(normalizeGeo(prow, makeMatrix(1.45, -0.1, -2.3, -Math.PI / 2, Math.PI / 4, 0)));
  prow.dispose();

  const pod = new CylinderGeometry(0.36, 0.36, 1.9, 8);
  glowParts.push(normalizeGeo(pod, makeMatrix(-1.45, -0.45, -0.35, Math.PI / 2)));
  glowParts.push(normalizeGeo(pod, makeMatrix(1.45, -0.45, -0.35, Math.PI / 2)));
  pod.dispose();

  const core = new BoxGeometry(1.1, 0.32, 0.9);
  glowParts.push(normalizeGeo(core, makeMatrix(0, 0.78, -0.25)));
  core.dispose();

  const hull = mergeBucket(hullParts);
  const glow = mergeBucket(glowParts);
  const edges = new EdgesGeometry(hull, 24);
  return { hull, glow, edges };
}

function buildTurretGeos(): SharedEnemyGeos {
  // Armored octagonal warship belly turret blister with twin elevated crimson-tipped cannons
  const hullParts: BufferGeometry[] = [];
  const glowParts: BufferGeometry[] = [];

  const base = new CylinderGeometry(2.1, 2.55, 1.35, 8);
  hullParts.push(normalizeGeo(base, makeMatrix(0, 0, -0.4, Math.PI / 2)));
  base.dispose();

  const dome = new BoxGeometry(2.2, 1.5, 1.9);
  hullParts.push(normalizeGeo(dome, makeMatrix(0, 0, 0.55)));
  dome.dispose();

  const barrel = new CylinderGeometry(0.22, 0.28, 3.2, 6);
  hullParts.push(normalizeGeo(barrel, makeMatrix(-0.62, 0.15, 2.35, Math.PI / 2)));
  hullParts.push(normalizeGeo(barrel, makeMatrix(0.62, 0.15, 2.35, Math.PI / 2)));
  barrel.dispose();

  const muzzle = new CylinderGeometry(0.32, 0.24, 0.65, 6);
  glowParts.push(normalizeGeo(muzzle, makeMatrix(-0.62, 0.15, 3.8, Math.PI / 2)));
  glowParts.push(normalizeGeo(muzzle, makeMatrix(0.62, 0.15, 3.8, Math.PI / 2)));
  muzzle.dispose();

  const lens = new OctahedronGeometry(0.62, 0);
  glowParts.push(normalizeGeo(lens, makeMatrix(0, -0.22, 1.65)));
  lens.dispose();

  const ring = new TorusGeometry(1.85, 0.16, 6, 8);
  glowParts.push(normalizeGeo(ring, makeMatrix(0, 0, 0.15)));
  ring.dispose();

  const hull = mergeBucket(hullParts);
  const glow = mergeBucket(glowParts);
  const edges = new EdgesGeometry(hull, 24);
  return { hull, glow, edges };
}

function buildPdBoltGeos(): SharedEnemyGeos {
  // Interceptable point-defense crimson plasma bolt framed in rotating diamond brackets
  const hullParts: BufferGeometry[] = [];
  const glowParts: BufferGeometry[] = [];

  const bracket = new TorusGeometry(1.1, 0.11, 4, 4);
  hullParts.push(normalizeGeo(bracket, makeMatrix(0, 0, 0, 0, 0, Math.PI / 4)));
  bracket.dispose();

  const core = new OctahedronGeometry(0.66, 0);
  glowParts.push(normalizeGeo(core));
  core.dispose();

  const spine = new BoxGeometry(0.18, 1.85, 0.18);
  glowParts.push(normalizeGeo(spine));
  glowParts.push(normalizeGeo(spine, makeMatrix(0, 0, 0, 0, 0, Math.PI / 2)));
  spine.dispose();

  const hull = mergeBucket(hullParts);
  const glow = mergeBucket(glowParts);
  const edges = new EdgesGeometry(hull, 18);
  return { hull, glow, edges };
}

function buildShieldGenGeos(): SharedEnemyGeos {
  // Towering faceted flagship shield generator projector on armored pylon
  const hullParts: BufferGeometry[] = [];
  const glowParts: BufferGeometry[] = [];

  const pylon = new CylinderGeometry(2.6, 3.3, 2.2, 6);
  hullParts.push(normalizeGeo(pylon, makeMatrix(0, 0, -1.6, Math.PI / 2)));
  pylon.dispose();

  const strut = new BoxGeometry(0.65, 5.2, 1.4);
  hullParts.push(normalizeGeo(strut, makeMatrix(0, 0, 0.4)));
  hullParts.push(normalizeGeo(strut, makeMatrix(0, 0, 0.4, 0, 0, Math.PI / 3)));
  hullParts.push(normalizeGeo(strut, makeMatrix(0, 0, 0.4, 0, 0, -Math.PI / 3)));
  strut.dispose();

  const emitterRing = new TorusGeometry(2.65, 0.28, 6, 12);
  glowParts.push(normalizeGeo(emitterRing, makeMatrix(0, 0, 1.15)));
  emitterRing.dispose();

  const innerRing = new TorusGeometry(1.55, 0.22, 6, 12);
  glowParts.push(normalizeGeo(innerRing, makeMatrix(0, 0, 1.95)));
  innerRing.dispose();

  const dome = new IcosahedronGeometry(1.45, 0);
  glowParts.push(normalizeGeo(dome, makeMatrix(0, 0, 1.4)));
  dome.dispose();

  const hull = mergeBucket(hullParts);
  const glow = mergeBucket(glowParts);
  const edges = new EdgesGeometry(hull, 24);
  return { hull, glow, edges };
}

function buildPowerCoreGeos(): SharedEnemyGeos {
  // Colossal exposed trench power system: fractured obsidian containment ribs around incandescent molten core
  const hullParts: BufferGeometry[] = [];
  const glowParts: BufferGeometry[] = [];

  const cage = new TorusGeometry(3.4, 0.42, 6, 10);
  hullParts.push(normalizeGeo(cage, makeMatrix(0, 0, 0, Math.PI / 4, 0, 0)));
  hullParts.push(normalizeGeo(cage, makeMatrix(0, 0, 0, -Math.PI / 4, Math.PI / 2, 0)));
  cage.dispose();

  const rib = new BoxGeometry(0.72, 6.2, 0.9);
  hullParts.push(normalizeGeo(rib, makeMatrix(-2.6, 0, 0)));
  hullParts.push(normalizeGeo(rib, makeMatrix(2.6, 0, 0)));
  rib.dispose();

  const heart = new DodecahedronGeometry(2.05, 0);
  glowParts.push(normalizeGeo(heart));
  heart.dispose();

  const coil = new TorusGeometry(2.75, 0.22, 6, 14);
  glowParts.push(normalizeGeo(coil, makeMatrix(0, 0, 0, Math.PI / 2, 0, 0)));
  coil.dispose();

  const hull = mergeBucket(hullParts);
  const glow = mergeBucket(glowParts);
  const edges = new EdgesGeometry(hull, 24);
  return { hull, glow, edges };
}

let cachedGeos: Record<string, SharedEnemyGeos> | null = null;
function getEnemyGeos(kind: string): SharedEnemyGeos {
  if (!cachedGeos) {
    cachedGeos = {
      dart: buildDartGeos(),
      weaver: buildWeaverGeos(),
      bomber: buildBomberGeos(),
      turret: buildTurretGeos(),
      pdBolt: buildPdBoltGeos(),
      shieldGen: buildShieldGenGeos(),
      powerCore: buildPowerCoreGeos(),
    };
  }
  return cachedGeos[kind] ?? cachedGeos.dart;
}

type KindStyle = {
  hullColor: Color;
  glowColor: Color;
  edgeColor: Color;
  accent: Color;
  baseScale: number;
};

const KIND_STYLES: Record<string, KindStyle> = {
  dart: {
    hullColor: ENEMY_ARMOR,
    glowColor: hdr(MOLTEN_ORANGE, 1.55),
    edgeColor: hdr(CRIMSON_HOT, 1.15),
    accent: MOLTEN_ORANGE,
    baseScale: 0.92,
  },
  weaver: {
    hullColor: ENEMY_OBSIDIAN,
    glowColor: hdr(CRIMSON, 1.6),
    edgeColor: hdr(MOLTEN_ORANGE, 1.2),
    accent: CRIMSON,
    baseScale: 1.0,
  },
  bomber: {
    hullColor: ENEMY_ARMOR,
    glowColor: hdr(MOLTEN_GOLD, 1.55),
    edgeColor: hdr(MOLTEN_ORANGE, 1.15),
    accent: MOLTEN_GOLD,
    baseScale: 1.05,
  },
  turret: {
    hullColor: ENEMY_ARMOR,
    glowColor: hdr(CRIMSON, 1.75),
    edgeColor: hdr(MOLTEN_ORANGE, 1.25),
    accent: CRIMSON,
    baseScale: 1.0,
  },
  pdBolt: {
    hullColor: ENEMY_EDGE,
    glowColor: hdr(CRIMSON_HOT, 2.0),
    edgeColor: hdr(MOLTEN_GOLD, 1.5),
    accent: CRIMSON_HOT,
    baseScale: 0.85,
  },
  shieldGen: {
    hullColor: ENEMY_ARMOR,
    glowColor: hdr(CRIMSON_HOT, 1.85),
    edgeColor: hdr(MOLTEN_GOLD, 1.4),
    accent: CRIMSON_HOT,
    baseScale: 1.05,
  },
  powerCore: {
    hullColor: ENEMY_OBSIDIAN,
    glowColor: hdr(MOLTEN_GOLD, 2.0),
    edgeColor: hdr(MOLTEN_ORANGE, 1.55),
    accent: MOLTEN_GOLD,
    baseScale: 1.0,
  },
};

export function createHostileMesh(kind: string): Group {
  const geos = getEnemyGeos(kind);
  const style = KIND_STYLES[kind] ?? KIND_STYLES.dart;
  const group = new Group();

  const hullMat = new MeshStandardMaterial({
    color: style.hullColor.clone(),
    roughness: 0.42,
    metalness: 0.65,
    emissive: style.accent.clone().multiplyScalar(0.14),
    flatShading: true,
  });

  const glowMat = new MeshBasicMaterial({
    color: style.glowColor.clone(),
  });

  const edgeMat = new LineBasicMaterial(
    additiveMaterialParameters({
      color: style.edgeColor.clone(),
      opacity: 0.9,
    }),
  );

  const hullMesh = new Mesh(geos.hull, hullMat);
  const glowMesh = new Mesh(geos.glow, glowMat);
  const edgeLines = new LineSegments(geos.edges, edgeMat);
  group.add(hullMesh, glowMesh, edgeLines);

  const materials: EnemyMaterials = {
    hullMat,
    glowMat,
    edgeMat,
    baseGlow: style.glowColor.clone(),
    baseEdge: style.edgeColor.clone(),
    accent: style.accent.clone(),
    baseScale: style.baseScale,
    deniedTimer: 0,
  };

  group.userData.enemyMaterials = materials;
  group.userData.accent = style.accent.clone();
  group.userData.kind = kind;
  return group;
}

export function setHostileLocked(group: Group, locked: boolean) {
  const mats = group.userData.enemyMaterials as EnemyMaterials | undefined;
  if (!mats) return;
  if (locked) {
    mats.glowMat.color.copy(hdr(ICE_WHITE, 1.9));
    mats.edgeMat.color.copy(hdr(CYAN, 1.8));
    mats.hullMat.emissive.copy(CYAN).multiplyScalar(0.45);
  } else {
    mats.glowMat.color.copy(mats.baseGlow);
    mats.edgeMat.color.copy(mats.baseEdge);
    mats.hullMat.emissive.copy(mats.accent).multiplyScalar(0.14);
  }
}

export function setHostileDenied(group: Group) {
  const mats = group.userData.enemyMaterials as EnemyMaterials | undefined;
  if (!mats) return;
  mats.glowMat.color.copy(hdr(DENY_CRIMSON, 1.9));
  mats.edgeMat.color.copy(hdr(DENY_CRIMSON, 1.8));
  mats.hullMat.emissive.copy(DENY_CRIMSON).multiplyScalar(0.5);
  mats.deniedTimer = 0.35;
}

export function pulseHostileDamaged(group: Group) {
  const mats = group.userData.enemyMaterials as EnemyMaterials | undefined;
  if (!mats) return;
  mats.glowMat.color.copy(hdr(MOLTEN_GOLD, 2.3));
  mats.hullMat.emissive.copy(MOLTEN_ORANGE).multiplyScalar(0.8);
}
