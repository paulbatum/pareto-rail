import {
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { additiveMaterialParameters } from '../../../engine/visual-kit';
import {
  CRIMSON,
  CYAN,
  CYAN_BRIGHT,
  ENEMY_ARMOR,
  ENEMY_EDGE,
  ENEMY_OBSIDIAN,
  FRIENDLY_HULL,
  FRIENDLY_KEEL,
  FRIENDLY_TRIM,
  hdr,
  ICE_WHITE,
  MOLTEN_GOLD,
  MOLTEN_ORANGE,
} from './palette';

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

function mat4(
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
  const rot = new Matrix4()
    .makeRotationZ(rz)
    .multiply(new Matrix4().makeRotationY(ry))
    .multiply(new Matrix4().makeRotationX(rx));
  m.multiplyMatrices(rot, new Matrix4().makeScale(sx, sy, sz));
  m.setPosition(x, y, z);
  return m;
}

function addBox(
  bucket: BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
) {
  const g = new BoxGeometry(w, h, d);
  bucket.push(normalizeGeo(g, mat4(x, y, z, rx, ry, rz)));
  g.dispose();
}

function addCyl(
  bucket: BufferGeometry[],
  rt: number,
  rb: number,
  h: number,
  seg: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
) {
  const g = new CylinderGeometry(rt, rb, h, seg);
  bucket.push(normalizeGeo(g, mat4(x, y, z, rx, ry, rz)));
  g.dispose();
}

// ---- Shared capital-ship materials (reused across fleet for minimal shader/draw overhead) ----

const friendlyHullMat = new MeshStandardMaterial({
  color: FRIENDLY_HULL,
  roughness: 0.72,
  metalness: 0.24,
  emissive: FRIENDLY_TRIM.clone().multiplyScalar(0.08),
  flatShading: true,
});

const friendlyKeelMat = new MeshStandardMaterial({
  color: FRIENDLY_KEEL,
  roughness: 0.78,
  metalness: 0.32,
  flatShading: true,
});

const friendlyGlowMat = new MeshBasicMaterial({
  color: hdr(CYAN, 1.5),
});

const friendlyAccentMat = new MeshBasicMaterial({
  color: hdr(ICE_WHITE, 1.25),
});

const enemyHullMat = new MeshStandardMaterial({
  color: ENEMY_OBSIDIAN,
  roughness: 0.58,
  metalness: 0.52,
  emissive: ENEMY_EDGE.clone().multiplyScalar(0.1),
  flatShading: true,
});

const enemyArmorMat = new MeshStandardMaterial({
  color: ENEMY_ARMOR,
  roughness: 0.64,
  metalness: 0.44,
  emissive: MOLTEN_ORANGE.clone().multiplyScalar(0.05),
  flatShading: true,
});

const enemyMoltenMat = new MeshBasicMaterial({
  color: hdr(MOLTEN_ORANGE, 1.75),
});

const enemyCrimsonMat = new MeshBasicMaterial({
  color: hdr(CRIMSON, 1.65),
});

const friendlyRimLineMat = new LineBasicMaterial(
  additiveMaterialParameters({ color: hdr(CYAN_BRIGHT, 0.85), opacity: 0.45 }),
);

const enemyRimLineMat = new LineBasicMaterial(
  additiveMaterialParameters({ color: hdr(MOLTEN_ORANGE, 0.9), opacity: 0.42 }),
);

// ---- 1. Your Own Flagship Flight Deck (UNS Aegis, z = +30 .. -130) ----

export function buildFriendlyLaunchDeck(): Group {
  const group = new Group();
  const hull: BufferGeometry[] = [];
  const keel: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];
  const white: BufferGeometry[] = [];

  // Main flight deck runway surface (below y = -5.5 so flight lane y = 0..4 is wide open)
  addBox(keel, 32, 3.5, 175, 0, -7.2, -48);
  addBox(hull, 14, 1.2, 165, -20, -4.8, -50);
  addBox(hull, 14, 1.2, 165, 20, -4.8, -50);

  // Armored lower hull wedge below the deck
  addBox(hull, 46, 14, 155, 0, -16, -42);
  addBox(keel, 34, 9, 130, 0, -25, -38);

  // Catapult side blast walls & guide ribs lining the launch runway (at x = +-12)
  for (let i = 0; i < 10; i += 1) {
    const z = 14 - i * 15;
    addBox(hull, 1.8, 3.6, 5.5, -13.5, -4.4, z, 0, 0, -0.18);
    addBox(hull, 1.8, 3.6, 5.5, 13.5, -4.4, z, 0, 0, 0.18);
    // Glowing cyan catapult runway chevrons & guide beacons
    addBox(glow, 0.55, 0.25, 6.2, -7.2, -5.2, z);
    addBox(glow, 0.55, 0.25, 6.2, 7.2, -5.2, z);
    addBox(white, 3.4, 0.16, 0.65, 0, -5.3, z);
    addBox(glow, 0.45, 1.2, 0.45, -12.6, -2.5, z);
    addBox(glow, 0.45, 1.2, 0.45, 12.6, -2.5, z);
  }

  // Forward launch prow fangs extending out past the deck lip
  addBox(hull, 9, 5.5, 42, -16, -6.5, -142, 0.06, 0.12, 0);
  addBox(hull, 9, 5.5, 42, 16, -6.5, -142, 0.06, -0.12, 0);
  addBox(glow, 1.2, 0.6, 36, -11.8, -4.5, -140, 0.06, 0.12, 0);
  addBox(glow, 1.2, 0.6, 36, 11.8, -4.5, -140, 0.06, -0.12, 0);

  // Starboard command island / bridge tower rising dramatically on the right side
  addBox(hull, 14, 24, 42, 31, 6, -46);
  addBox(keel, 16, 6, 34, 30, 18, -44);
  addBox(hull, 11, 8, 22, 31, 24, -42);
  addBox(glow, 0.8, 1.4, 26, 23.2, 18.2, -44); // glowing cyan bridge viewport strip
  addBox(keel, 1.2, 18, 1.2, 32, 34, -40);     // comms mast
  addBox(glow, 0.9, 0.9, 0.9, 32, 43, -40);    // mast beacon

  // Port flank heavy turret sponsons
  for (let i = 0; i < 3; i += 1) {
    const z = -22 - i * 38;
    addBox(hull, 10, 6, 14, -29, -3, z);
    addCyl(keel, 0.55, 0.7, 11, 6, -29, 1.2, z - 6, Math.PI / 2 - 0.15);
  }

  const hullGeo = mergeBucket(hull);
  const keelGeo = mergeBucket(keel);
  const glowGeo = mergeBucket(glow);
  const whiteGeo = mergeBucket(white);

  group.add(
    new Mesh(hullGeo, friendlyHullMat),
    new Mesh(keelGeo, friendlyKeelMat),
    new Mesh(glowGeo, friendlyGlowMat),
    new Mesh(whiteGeo, friendlyAccentMat),
    new LineSegments(new EdgesGeometry(hullGeo, 32), friendlyRimLineMat),
  );
  return group;
}

// ---- 2. Friendly Broadside Cruiser (UNS Horizon & fleet cruisers) ----

export function buildFriendlyCruiser(length = 260, hasBroadsideDecks = false): Group {
  const group = new Group();
  const s = length / 260;
  const hull: BufferGeometry[] = [];
  const keel: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];

  // Long armored ice-white wedge hull (centered at origin, facing -Z)
  addBox(hull, 34 * s, 20 * s, 195 * s, 0, 0, 0);
  // Tapered armored prow
  const prow = new ConeGeometry(22 * s, 72 * s, 4);
  hull.push(normalizeGeo(prow, mat4(0, 0, -132 * s, -Math.PI / 2, Math.PI / 4, 0, 1.15, 0.7, 1)));
  prow.dispose();

  // Upper & lower armored carapace spines
  addBox(keel, 22 * s, 8 * s, 160 * s, 0, 12 * s, 8 * s);
  addBox(keel, 24 * s, 10 * s, 150 * s, 0, -13 * s, 6 * s);

  // Dorsal twin bridge citadel
  addBox(hull, 18 * s, 18 * s, 44 * s, 0, 22 * s, 32 * s);
  addBox(hull, 26 * s, 6 * s, 16 * s, 0, 31 * s, 26 * s);
  addBox(glow, 22 * s, 1.8 * s, 1.6 * s, 0, 31 * s, 17.5 * s); // bridge window strip
  addBox(keel, 1.5 * s, 16 * s, 1.5 * s, -7 * s, 41 * s, 34 * s);
  addBox(keel, 1.5 * s, 16 * s, 1.5 * s, 7 * s, 41 * s, 34 * s);

  // Flank armor ribs + cyan running lights + broadside gun embrasures
  const ribs = hasBroadsideDecks ? 8 : 6;
  for (let i = 0; i < ribs; i += 1) {
    const z = -78 * s + i * ((156 * s) / Math.max(1, ribs - 1));
    addBox(hull, 42 * s, 5 * s, 8 * s, 0, 3 * s, z);
    addBox(keel, 40 * s, 4 * s, 10 * s, 0, -5 * s, z);
    // Cyan flank light strips & broadside gun barrels on both sides
    addBox(glow, 1.2 * s, 1.6 * s, 12 * s, -19.5 * s, 1 * s, z);
    addBox(glow, 1.2 * s, 1.6 * s, 12 * s, 19.5 * s, 1 * s, z);
    if (hasBroadsideDecks) {
      addCyl(keel, 1.1 * s, 1.4 * s, 14 * s, 6, 23 * s, -4 * s, z, 0, 0, -Math.PI / 2 - 0.15);
      addCyl(glow, 0.9 * s, 0.9 * s, 2.2 * s, 6, 30 * s, -5 * s, z, 0, 0, -Math.PI / 2 - 0.15);
    }
  }

  // Massive stern cyan thruster bank (4 engine bells)
  const bellOffsets = [
    [-11, 4],
    [11, 4],
    [-11, -5],
    [11, -5],
  ];
  for (const [bx, by] of bellOffsets) {
    addCyl(keel, 5.2 * s, 6.4 * s, 16 * s, 8, bx * s, by * s, 102 * s, Math.PI / 2);
    addCyl(glow, 4.4 * s, 4.4 * s, 3.2 * s, 8, bx * s, by * s, 110 * s, Math.PI / 2);
  }

  const hullGeo = mergeBucket(hull);
  const keelGeo = mergeBucket(keel);
  const glowGeo = mergeBucket(glow);

  group.add(
    new Mesh(hullGeo, friendlyHullMat),
    new Mesh(keelGeo, friendlyKeelMat),
    new Mesh(glowGeo, friendlyGlowMat),
    new LineSegments(new EdgesGeometry(hullGeo, 34), friendlyRimLineMat),
  );
  return group;
}

// ---- 3. Enemy Obsidian Cruiser / Carrier / Belly Warship ----

export function buildEnemyCruiser(length = 270, variant: 'cruiser' | 'carrier' | 'belly' = 'cruiser'): Group {
  const group = new Group();
  const s = length / 270;
  const hull: BufferGeometry[] = [];
  const armor: BufferGeometry[] = [];
  const molten: BufferGeometry[] = [];
  const crimson: BufferGeometry[] = [];

  // Brutal jagged obsidian twin-hull / cathedral-spine silhouette
  if (variant === 'carrier') {
    // Split-bow hangar carrier with glowing molten launch bay
    addBox(hull, 16 * s, 22 * s, 215 * s, -17 * s, 0, 0);
    addBox(hull, 16 * s, 22 * s, 215 * s, 17 * s, 0, 0);
    addBox(armor, 46 * s, 10 * s, 120 * s, 0, 12 * s, 35 * s);
    addBox(armor, 46 * s, 8 * s, 120 * s, 0, -12 * s, 35 * s);
    // Glowing molten launch bay inside the split bow
    addBox(molten, 14 * s, 3.5 * s, 145 * s, 0, -6 * s, -22 * s);
    addBox(crimson, 14 * s, 2.2 * s, 145 * s, 0, 6 * s, -22 * s);
  } else {
    // Dreadnought / Belly Warship: wide menacing obsidian dagger hull
    addBox(hull, 42 * s, 20 * s, 210 * s, 0, 2 * s, 0);
    const prow = new ConeGeometry(28 * s, 80 * s, 4);
    hull.push(normalizeGeo(prow, mat4(0, 2 * s, -142 * s, -Math.PI / 2, Math.PI / 4, 0, 1.1, 0.58, 1)));
    prow.dispose();
    // Side mandible prows
    addBox(armor, 11 * s, 12 * s, 90 * s, -24 * s, -1 * s, -72 * s, 0, 0.14, 0);
    addBox(armor, 11 * s, 12 * s, 90 * s, 24 * s, -1 * s, -72 * s, 0, -0.14, 0);
  }

  // Spiky gothic/industrial dorsal superstructure
  addBox(armor, 16 * s, 24 * s, 54 * s, 0, 20 * s, 28 * s);
  addBox(hull, 10 * s, 14 * s, 24 * s, 0, 36 * s, 36 * s);
  addBox(crimson, 12 * s, 2.0 * s, 2.0 * s, 0, 38 * s, 23 * s);
  // Jagged dorsal fins
  for (let i = 0; i < 5; i += 1) {
    const z = -75 * s + i * 32 * s;
    addBox(armor, 4 * s, 14 * s, 14 * s, 0, 18 * s, z, -0.25, 0, 0);
  }

  // Molten orange hull streaks, rib vents, & crimson weapon blisters
  for (let i = 0; i < 7; i += 1) {
    const z = -84 * s + i * 28 * s;
    addBox(armor, 48 * s, 4.5 * s, 9 * s, 0, 0, z);
    addBox(molten, 1.6 * s, 2.4 * s, 16 * s, -22.5 * s, 2 * s, z);
    addBox(molten, 1.6 * s, 2.4 * s, 16 * s, 22.5 * s, 2 * s, z);
    // Ventral molten cooling strips (especially striking during the Belly Run!)
    addBox(molten, 14 * s, 1.2 * s, 12 * s, 0, -8.5 * s, z);
    if (variant === 'belly') {
      addBox(armor, 38 * s, 4.5 * s, 8 * s, 0, -10.5 * s, z);
      addBox(crimson, 2.0 * s, 1.5 * s, 14 * s, -16 * s, -9.8 * s, z);
      addBox(crimson, 2.0 * s, 1.5 * s, 14 * s, 16 * s, -9.8 * s, z);
    }
  }

  // Molten orange stern engines
  for (const [bx, by] of [[-12, 3], [12, 3], [0, -4]]) {
    addCyl(armor, 6.2 * s, 7.6 * s, 18 * s, 6, bx * s, by * s, 112 * s, Math.PI / 2);
    addCyl(molten, 5.2 * s, 5.2 * s, 3.5 * s, 6, bx * s, by * s, 121 * s, Math.PI / 2);
  }

  const hullGeo = mergeBucket(hull);
  const armorGeo = mergeBucket(armor);
  const moltenGeo = mergeBucket(molten);
  const crimsonGeo = mergeBucket(crimson);

  group.add(
    new Mesh(hullGeo, enemyHullMat),
    new Mesh(armorGeo, enemyArmorMat),
    new Mesh(moltenGeo, enemyMoltenMat),
    new Mesh(crimsonGeo, enemyCrimsonMat),
    new LineSegments(new EdgesGeometry(hullGeo, 34), enemyRimLineMat),
  );
  return group;
}

// ---- 4. Enemy Flagship Boss: IRON SOVEREIGN (340u long, separable halves + open dorsal trench + energy shield) ----

export type EnemyFlagshipRig = {
  root: Group;
  portHalf: Group;
  starboardHalf: Group;
  shieldShell: Mesh;
  shieldWire: LineSegments;
  shieldMat: MeshBasicMaterial;
  shieldWireMat: LineBasicMaterial;
  coreGlowMat: MeshBasicMaterial;
};

export function buildEnemyFlagship(): EnemyFlagshipRig {
  const root = new Group();
  const portHalf = new Group();
  const starboardHalf = new Group();

  // Build symmetric Port (x < 0) and Starboard (x > 0) hull wings flanking the open dorsal trench (x = -14..+14, y > 14)!
  // Remember: Flagship local center is at (0, 14, -1520) in world space.
  // So in local coords:
  //   - Trench floor sits at local y = 0 (world y = 14)
  //   - Open dorsal trench spans x = -14..+14, y = 0..+16 (world y = 14..30)
  //   - Side walls rise along x = -15..-26 (port) and x = +15..+26 (starboard), local y = -12..+16
  //   - Total length: z = -170 (stern, world -1690) to z = +170 (bow, world -1350)
  function buildHalf(side: -1 | 1): Group {
    const half = new Group();
    const hull: BufferGeometry[] = [];
    const armor: BufferGeometry[] = [];
    const molten: BufferGeometry[] = [];
    const crimson: BufferGeometry[] = [];

    // Main deep armored flank monolith
    addBox(hull, 14, 24, 310, side * 20, 2, 0);
    // Lower keel half underneath the trench floor
    addBox(hull, 16, 10, 320, side * 8, -7, 0);
    // Forward protruding split-bow blade (facing +Z toward the battle / friendly fleet!)
    addBox(armor, 13, 16, 66, side * 19, 1, 178, 0, -side * 0.1, 0);
    addBox(molten, 2.2, 3.0, 56, side * 25.5, 2, 174, 0, -side * 0.1, 0);

    // Tall outer armored battlement wall flanking the dorsal trench
    addBox(armor, 9, 16, 300, side * 20.5, 11, -4);

    // Trenchwork structural ribs, glowing molten floor conduits & radiator vents!
    for (let i = 0; i < 14; i += 1) {
      const z = -145 + i * 22;
      // Inner trench wall ribs (x = +-14.5, clear of x = +-11 flight corridor!)
      addBox(armor, 3.0, 15, 5.5, side * 15.2, 9.5, z);
      // Glowing molten inner trench strips
      addBox(molten, 0.9, 1.8, 14, side * 13.8, 6.0, z);
      addBox(molten, 2.2, 0.8, 16, side * 7.2, -1.6, z);
      // Outer hull molten veins & crimson port/starboard gun emplacements
      addBox(molten, 1.4, 3.2, 14, side * 27.2, 2.0, z);
      if (i % 2 === 0) {
        addBox(armor, 6.5, 6.5, 9, side * 27.5, -2.5, z);
        addBox(crimson, 1.8, 1.8, 4.5, side * 30.8, -2.5, z);
      }
    }

    // Towering asymmetric twin-spired command citadel flanking the stern entrance
    addBox(hull, 12, 26, 46, side * 23, 25, -108);
    addBox(armor, 14, 8, 30, side * 23, 39, -106);
    addBox(crimson, 1.5, 2.2, 24, side * 16.5, 39, -106);
    addBox(armor, 2.2, 20, 2.2, side * 25, 50, -112);
    addBox(molten, 1.8, 1.8, 1.8, side * 25, 60, -112);

    // Colossal stern engine bells (at z = -168, lighting up the turnaround loop!)
    addCyl(armor, 8.5, 10.5, 22, 8, side * 18, 2, -166, Math.PI / 2);
    addCyl(molten, 7.4, 7.4, 4.0, 8, side * 18, 2, -177, Math.PI / 2);
    addCyl(armor, 6.2, 7.6, 18, 8, side * 18, -11, -162, Math.PI / 2);
    addCyl(molten, 5.2, 5.2, 3.5, 8, side * 18, -11, -171, Math.PI / 2);

    const hullGeo = mergeBucket(hull);
    const armorGeo = mergeBucket(armor);
    const moltenGeo = mergeBucket(molten);
    const crimsonGeo = mergeBucket(crimson);

    half.add(
      new Mesh(hullGeo, enemyHullMat),
      new Mesh(armorGeo, enemyArmorMat),
      new Mesh(moltenGeo, enemyMoltenMat),
      new Mesh(crimsonGeo, enemyCrimsonMat),
      new LineSegments(new EdgesGeometry(hullGeo, 34), enemyRimLineMat),
    );
    return half;
  }

  portHalf.add(buildHalf(-1));
  starboardHalf.add(buildHalf(1));

  // Glowing molten reactor spine along the center trench floor (world y = 13.2)
  const coreGlowMat = new MeshBasicMaterial({
    color: hdr(MOLTEN_GOLD, 1.65),
  });
  const spineBar = new Mesh(new BoxGeometry(4.2, 1.2, 290), coreGlowMat);
  spineBar.position.set(0, -1.6, 0);
  portHalf.add(spineBar);

  // Translucent faceted crimson-orange Energy Shield wrapping the flagship during Phase 1
  // Uses depthWrite: false + raildIgnoreOcclusion so it never occludes lockable targets
  const shieldGeo = new IcosahedronGeometry(1, 2);
  shieldGeo.scale(44, 34, 198);
  const shieldMat = new MeshBasicMaterial(
    additiveMaterialParameters({
      color: CRIMSON.clone().multiplyScalar(0.32),
      opacity: 0.22,
      side: DoubleSide,
    }),
  );
  const shieldShell = new Mesh(shieldGeo, shieldMat);
  shieldShell.position.set(0, 6, 0);
  shieldShell.userData.raildIgnoreOcclusion = true;

  const shieldWireMat = new LineBasicMaterial(
    additiveMaterialParameters({
      color: hdr(MOLTEN_ORANGE, 1.15),
      opacity: 0.36,
    }),
  );
  const shieldWire = new LineSegments(new EdgesGeometry(shieldGeo, 8), shieldWireMat);
  shieldWire.position.copy(shieldShell.position);
  shieldWire.userData.raildIgnoreOcclusion = true;

  root.add(portHalf, starboardHalf, shieldShell, shieldWire);
  return {
    root,
    portHalf,
    starboardHalf,
    shieldShell,
    shieldWire,
    shieldMat,
    shieldWireMat,
    coreGlowMat,
  };
}
