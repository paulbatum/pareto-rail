import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Leaf: the elevator's own hardware — tether, collars, service rings, the
// climber car, and the station dock. Built in rig axes: x right, +y toward the
// camera side of the tether, -z up the line. Colours are parameters.

export type HardwareColors = {
  white: Color;
  grey: Color;
  carbon: Color;
  hazard: Color;
  radiator: Color;
  lamp: Color;
  beacon: Color;
};

const DEG = Math.PI / 180;

function box(w: number, h: number, d: number, x = 0, y = 0, z = 0, rz = 0): BufferGeometry {
  const geometry = new BoxGeometry(w, h, d);
  if (rz !== 0) geometry.rotateZ(rz);
  geometry.translate(x, y, z);
  return geometry;
}

/** Cylinder with its axis along the given rig axis. */
function cylinder(radius: number, length: number, axis: 'x' | 'y' | 'z', x = 0, y = 0, z = 0, segments = 14, radiusTop = radius): BufferGeometry {
  const geometry = new CylinderGeometry(radiusTop, radius, length, segments);
  if (axis === 'x') geometry.rotateZ(Math.PI / 2);
  if (axis === 'z') geometry.rotateX(Math.PI / 2);
  geometry.translate(x, y, z);
  return geometry;
}

function merged(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)), false);
  for (const part of parts) part.dispose();
  return geometry;
}

const lambert = (color: Color, emissive = 0) => new MeshLambertMaterial({ color, emissive: color.clone().multiplyScalar(emissive) });

// ---- tether ---------------------------------------------------------------------

export type Tether = {
  group: Group;
  /**
   * Places collars and service rings from the climb distance; `stretch` smears
   * them along the fall. Anything higher than `clipAbove` (metres above the
   * rig origin) is not drawn.
   */
  update(climbed: number, stretch: number, clipAbove: number): void;
};

export function createTether(colors: HardwareColors, options: { collarSpacing: number; collarCount: number; ringSpacing: number; ringCount: number }): Tether {
  const group = new Group();
  group.name = 'tether';
  // A sub-metre ribbon that targets crawl on and orbit: never a meaningful occluder.
  group.userData.raildIgnoreOcclusion = true;

  // The ribbon runs far past anything the camera can see in both directions.
  const ribbon = new Mesh(box(0.9, 0.16, 3000, 0, 0, -1150), lambert(colors.carbon.clone().multiplyScalar(1.6), 0.25));
  const rails = new Mesh(
    merged([box(0.07, 0.22, 3000, -0.5, 0, -1150), box(0.07, 0.22, 3000, 0.5, 0, -1150)]),
    lambert(colors.white, 0.3),
  );
  group.add(ribbon, rails);

  // Hazard collars: an orange clamp block with two carbon bands.
  const collarOrange = merged([box(1.5, 0.74, 0.55), box(0.3, 0.3, 0.9, -0.95, 0, 0), box(0.3, 0.3, 0.9, 0.95, 0, 0)]);
  const collarBands = merged([box(1.54, 0.78, 0.09, 0, 0, -0.15), box(1.54, 0.78, 0.09, 0, 0, 0.15)]);
  const collars = new InstancedMesh(collarOrange, lambert(colors.hazard, 0.18), options.collarCount);
  const bands = new InstancedMesh(collarBands, lambert(colors.carbon), options.collarCount);
  collars.frustumCulled = false;
  bands.frustumCulled = false;
  group.add(collars, bands);

  // Service rings: a white hoop on three spokes, with warm work lamps.
  const ringFrame = merged([
    new TorusGeometry(3.4, 0.1, 6, 28),
    ...[0, 1, 2].map((i) => box(3.3, 0.12, 0.12, Math.cos(i * 120 * DEG + 0.5) * 1.75, Math.sin(i * 120 * DEG + 0.5) * 1.75, 0, i * 120 * DEG + 0.5)),
  ]);
  const ringLamps = merged([0, 1, 2].map((i) => {
    const lamp = new SphereGeometry(0.2, 8, 6);
    lamp.translate(Math.cos(i * 120 * DEG + 0.5) * 3.4, Math.sin(i * 120 * DEG + 0.5) * 3.4, 0);
    return lamp;
  }));
  const rings = new InstancedMesh(ringFrame, lambert(colors.white, 0.12), options.ringCount);
  const lamps = new InstancedMesh(ringLamps, new MeshBasicMaterial({ color: colors.lamp }), options.ringCount);
  rings.frustumCulled = false;
  lamps.frustumCulled = false;
  group.add(rings, lamps);

  const matrix = new Matrix4();
  const position = new Vector3();
  const identity = new Quaternion();
  const scale = new Vector3();
  const collarSpan = options.collarSpacing * options.collarCount;
  const ringSpan = options.ringSpacing * options.ringCount;
  const wrap = (value: number, span: number) => ((value % span) + span) % span;

  function update(climbed: number, stretch: number, clipAbove: number) {
    for (let i = 0; i < options.collarCount; i += 1) {
      const up = wrap(i * options.collarSpacing - climbed, collarSpan) - collarSpan * 0.25;
      position.set(0, 0, -up);
      scale.set(1, 1, stretch).multiplyScalar(up > clipAbove ? 0 : 1);
      matrix.compose(position, identity, scale);
      collars.setMatrixAt(i, matrix);
      bands.setMatrixAt(i, matrix);
    }
    for (let i = 0; i < options.ringCount; i += 1) {
      const up = wrap(i * options.ringSpacing + options.ringSpacing * 0.4 - climbed, ringSpan) - ringSpan * 0.25;
      position.set(0, 0, -up);
      scale.set(1, 1, 1 + (stretch - 1) * 0.8).multiplyScalar(up > clipAbove ? 0 : 1);
      matrix.compose(position, identity, scale);
      rings.setMatrixAt(i, matrix);
      lamps.setMatrixAt(i, matrix);
    }
    collars.instanceMatrix.needsUpdate = true;
    bands.instanceMatrix.needsUpdate = true;
    rings.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
  }

  return { group, update };
}

// ---- climber car -----------------------------------------------------------------

export type ClimberCar = {
  group: Group;
  beacons: MeshBasicMaterial;
  strobe: MeshBasicMaterial;
  cabin: MeshBasicMaterial;
  /** Scorch marks revealed one per hull point lost. */
  scorches: Mesh[];
  /** Panels that blow off as damage mounts. */
  panels: Mesh[];
  /** Rig-space points where sparks and smoke vent once damaged. */
  vents: Vector3[];
};

export function createClimberCar(colors: HardwareColors): ClimberCar {
  const group = new Group();
  group.name = 'climber-car';

  const white: BufferGeometry[] = [];
  const grey: BufferGeometry[] = [];
  const carbon: BufferGeometry[] = [];
  const hazard: BufferGeometry[] = [];
  const radiator: BufferGeometry[] = [];

  // Pressure hull and its end caps.
  white.push(box(2.6, 2.2, 4.4));
  grey.push(box(2.2, 1.8, 0.5, 0, 0, -2.42), box(2.2, 1.8, 0.5, 0, 0, 2.42));
  // Panel seams wrap the whole body.
  for (const z of [-1.55, -0.45, 1.55]) grey.push(box(2.64, 2.24, 0.045, 0, 0, z));
  for (const x of [-0.65, 0.65]) grey.push(box(0.045, 2.24, 4.3, x, 0, 0));
  // Hazard band low on the hull, broken by carbon chevron bars on the faces we see.
  hazard.push(box(2.66, 2.26, 0.56, 0, 0, 0.95));
  for (let i = -3; i <= 3; i += 1) {
    const bar = new BoxGeometry(0.13, 0.03, 0.72);
    bar.rotateY(0.55);
    bar.translate(i * 0.36, 1.135, 0.95);
    carbon.push(bar);
  }
  // Bumpers top and bottom, orange with carbon blocks.
  for (const z of [-2.72, 2.72]) {
    hazard.push(box(2.3, 1.9, 0.14, 0, 0, z));
    for (let i = -2; i <= 2; i += 1) carbon.push(box(0.26, 1.94, 0.16, i * 0.5, 0, z));
  }
  // Viewport strip.
  carbon.push(box(1.7, 0.08, 0.5, 0, 1.1, -1.0));
  // Drive bogies gripping the ribbon.
  for (const z of [-3.15, 3.15]) {
    carbon.push(box(1.7, 1.5, 0.7, 0, 0, z));
    for (const y of [-0.52, 0.52]) {
      grey.push(cylinder(0.44, 1.2, 'x', 0, y, z + Math.sign(z) * 0.2));
    }
  }
  // Radiator wings on short arms.
  for (const side of [-1, 1]) {
    white.push(box(0.9, 0.12, 0.12, side * 1.7, 0, -1.2), box(0.9, 0.12, 0.12, side * 1.7, 0, 1.2));
    radiator.push(box(0.07, 1.8, 3.3, side * 2.15, 0, 0));
    white.push(box(0.1, 1.86, 0.08, side * 2.15, 0, -1.68), box(0.1, 1.86, 0.08, side * 2.15, 0, 1.68));
    white.push(box(0.1, 0.08, 3.4, side * 2.15, 0.92, 0), box(0.1, 0.08, 3.4, side * 2.15, -0.92, 0));
  }
  // Mast and dish on the roof.
  grey.push(cylinder(0.05, 1.7, 'z', 0.85, -0.6, -3.5, 6));
  white.push(cylinder(0.42, 0.14, 'z', 0.85, -0.6, -4.3, 12, 0.1));

  group.add(new Mesh(merged(white), lambert(colors.white, 0.1)));
  group.add(new Mesh(merged(grey), lambert(colors.grey, 0.08)));
  group.add(new Mesh(merged(carbon), lambert(colors.carbon.clone().multiplyScalar(1.4), 0.1)));
  group.add(new Mesh(merged(hazard), lambert(colors.hazard, 0.22)));
  group.add(new Mesh(merged(radiator), lambert(colors.radiator, 0.15)));

  // Lamps: two hazard beacons on the roof corners, a white strobe underneath,
  // and the warm line of the cabin viewport.
  const beacons = new MeshBasicMaterial({ color: colors.beacon });
  const beaconGeometry = merged([
    new SphereGeometry(0.17, 10, 8).translate(-1.15, 0.95, -2.3),
    new SphereGeometry(0.17, 10, 8).translate(1.15, 0.95, -2.3),
    new SphereGeometry(0.14, 10, 8).translate(-1.15, 0.95, 2.3),
    new SphereGeometry(0.14, 10, 8).translate(1.15, 0.95, 2.3),
  ]);
  group.add(new Mesh(beaconGeometry, beacons));
  const strobe = new MeshBasicMaterial({ color: colors.lamp });
  group.add(new Mesh(new SphereGeometry(0.15, 10, 8).translate(0, 0.9, 3.35), strobe));
  const cabin = new MeshBasicMaterial({ color: colors.lamp });
  group.add(new Mesh(box(1.5, 0.02, 0.12, 0, 1.15, -1.0), cabin));

  // Damage dressing.
  const scorchMaterial = new MeshLambertMaterial({ color: 0x241d1a });
  const scorchSpots: Array<[number, number, number, number]> = [
    [0.7, 1.11, -0.2, 0.34],
    [-0.8, 1.11, 1.5, 0.3],
    [1.31, 0.3, -1.3, 0.36],
    [-0.4, 1.11, -1.7, 0.28],
    [-1.31, -0.2, 0.6, 0.36],
    [0.2, 1.11, 0.5, 0.4],
  ];
  const scorches = scorchSpots.map(([x, y, z, size]) => {
    const geometry = new IcosahedronGeometry(size, 0);
    geometry.scale(Math.abs(x) > 1.3 ? 0.05 : 1.3, Math.abs(y) > 1.1 ? 0.05 : 1.3, 0.8);
    const mesh = new Mesh(geometry, scorchMaterial);
    mesh.position.set(x, y, z);
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  });
  const panelMaterial = lambert(colors.white, 0.1);
  const panels = [
    new Mesh(box(1.2, 0.05, 1.0), panelMaterial),
    new Mesh(box(0.05, 1.3, 1.0), panelMaterial),
  ];
  panels[0].position.set(-0.02, 1.13, 0.0);
  panels[1].position.set(1.33, 0.1, -1.0);
  group.add(...panels);

  const vents = [new Vector3(0.7, 1.2, -0.2), new Vector3(-0.8, 1.2, 1.5), new Vector3(1.4, 0.3, -1.3), new Vector3(-0.4, 1.2, -1.7)];
  return { group, beacons, strobe, cabin, scorches, panels, vents };
}

// ---- station dock ------------------------------------------------------------------

export type StationDock = {
  group: Group;
  petals: Group[];
  guideLights: MeshBasicMaterial;
  rimLights: MeshBasicMaterial;
  /** 0 closed → 1 open. */
  setOpen(open: number): void;
};

export const BAY_RADIUS = 17;
export const BAY_MOUTH = 46; // metres below the dock point
export const BAY_DEPTH = 24; // metres above the dock point to the end wall

export function createStationDock(colors: HardwareColors): StationDock {
  const group = new Group();
  group.name = 'station';

  // Bay barrel and end wall, seen from inside.
  const barrelLength = BAY_MOUTH + BAY_DEPTH;
  const barrel = new CylinderGeometry(BAY_RADIUS, BAY_RADIUS, barrelLength, 24, 1, true);
  barrel.rotateX(Math.PI / 2);
  barrel.translate(0, 0, (BAY_MOUTH - BAY_DEPTH) / 2);
  const wallMaterial = new MeshLambertMaterial({ color: colors.grey, emissive: colors.white.clone().multiplyScalar(0.07), side: DoubleSide });
  group.add(new Mesh(barrel, wallMaterial));
  const endWall = new CircleGeometry(BAY_RADIUS, 24);
  endWall.translate(0, 0, -BAY_DEPTH);
  group.add(new Mesh(endWall, new MeshLambertMaterial({ color: colors.grey, emissive: colors.white.clone().multiplyScalar(0.04), side: DoubleSide })));

  // Ribs every eleven metres: they are what tells you the car is slowing.
  const ribs: BufferGeometry[] = [];
  const ribHazard: BufferGeometry[] = [];
  for (let z = BAY_MOUTH - 4; z > -BAY_DEPTH; z -= 11) {
    const rib = new TorusGeometry(BAY_RADIUS - 0.45, 0.42, 6, 32);
    rib.translate(0, 0, z);
    ribs.push(rib);
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2 + 0.2;
      ribHazard.push(box(1.6, 0.5, 0.9, Math.cos(angle) * (BAY_RADIUS - 0.7), Math.sin(angle) * (BAY_RADIUS - 0.7), z, angle + Math.PI / 2));
    }
  }
  // End-wall plating: concentric seams and a hazard ring so the last frame has something to read.
  for (const radius of [6.5, 10, 13.5]) ribs.push(new TorusGeometry(radius, 0.14, 4, 40).translate(0, 0, -BAY_DEPTH + 0.15));
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    ribHazard.push(box(1.5, 0.55, 0.3, Math.cos(angle) * 5.2, Math.sin(angle) * 5.2, -BAY_DEPTH + 0.2, angle + Math.PI / 2));
  }
  // Docking collar on the end wall where the tether lands.
  ribs.push(new TorusGeometry(3.2, 0.5, 8, 24).translate(0, 0, -BAY_DEPTH + 0.6));
  ribs.push(cylinder(2.4, 1.2, 'z', 0, 0, -BAY_DEPTH + 0.6, 16));
  group.add(new Mesh(merged(ribs), lambert(colors.white, 0.12)));
  group.add(new Mesh(merged(ribHazard), lambert(colors.hazard, 0.25)));

  // Guide lights: long warm strips down the barrel, and a ring on the collar.
  const guideLights = new MeshBasicMaterial({ color: colors.lamp });
  const strips: BufferGeometry[] = [];
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    strips.push(box(0.22, 0.1, barrelLength - 6, Math.cos(angle) * (BAY_RADIUS - 0.2), Math.sin(angle) * (BAY_RADIUS - 0.2), (BAY_MOUTH - BAY_DEPTH) / 2, angle + Math.PI / 2));
  }
  strips.push(new TorusGeometry(4.3, 0.09, 6, 32).translate(0, 0, -BAY_DEPTH + 0.3));
  group.add(new Mesh(merged(strips), guideLights));

  // The station's underside: a broad annulus of paneling around the mouth.
  const underside = new RingGeometry(BAY_RADIUS, 118, 48, 1);
  underside.translate(0, 0, BAY_MOUTH - 0.5);
  group.add(new Mesh(underside, new MeshLambertMaterial({ color: colors.grey, emissive: colors.white.clone().multiplyScalar(0.03), side: DoubleSide })));
  const trusses: BufferGeometry[] = [];
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    trusses.push(box(100, 1.4, 1.2, Math.cos(angle) * 68, Math.sin(angle) * 68, BAY_MOUTH, angle));
  }
  trusses.push(new TorusGeometry(60, 1.1, 5, 48).translate(0, 0, BAY_MOUTH), new TorusGeometry(117, 1.6, 5, 64).translate(0, 0, BAY_MOUTH));
  trusses.push(new TorusGeometry(BAY_RADIUS + 0.8, 1.0, 6, 32).translate(0, 0, BAY_MOUTH + 0.4));
  group.add(new Mesh(merged(trusses), lambert(colors.white, 0.1)));
  // Solar wings beyond the rim.
  const wings: BufferGeometry[] = [];
  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    wings.push(box(150, 34, 0.6, Math.cos(angle) * 205, Math.sin(angle) * 205, BAY_MOUTH - 6, angle));
  }
  group.add(new Mesh(merged(wings), lambert(colors.radiator, 0.2)));
  // Rim running lights and the hazard ring around the mouth.
  const rimLights = new MeshBasicMaterial({ color: colors.lamp });
  const rim: BufferGeometry[] = [];
  for (let i = 0; i < 24; i += 1) {
    const angle = (i / 24) * Math.PI * 2;
    rim.push(new SphereGeometry(0.9, 6, 5).translate(Math.cos(angle) * 60, Math.sin(angle) * 60, BAY_MOUTH + 1.2));
    rim.push(new SphereGeometry(1.2, 6, 5).translate(Math.cos(angle + 0.13) * 117, Math.sin(angle + 0.13) * 117, BAY_MOUTH + 1.8));
  }
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2;
    rim.push(new SphereGeometry(0.45, 6, 5).translate(Math.cos(angle) * (BAY_RADIUS + 2.4), Math.sin(angle) * (BAY_RADIUS + 2.4), BAY_MOUTH + 1));
  }
  group.add(new Mesh(merged(rim), rimLights));

  // Iris: eight petals that slide out and fold back to open the mouth.
  const petals: Group[] = [];
  const petalMaterial = new MeshLambertMaterial({ color: colors.white, emissive: colors.white.clone().multiplyScalar(0.05), side: DoubleSide });
  const petalEdge = lambert(colors.hazard, 0.25);
  for (let i = 0; i < 8; i += 1) {
    const petal = new Group();
    const start = -Math.PI / 8;
    const sector = new CircleGeometry(BAY_RADIUS + 0.4, 5, start, Math.PI / 4);
    petal.add(new Mesh(sector, petalMaterial));
    const edge = box(BAY_RADIUS, 0.5, 0.3, BAY_RADIUS / 2, 0, 0.2);
    const edgeA = new Mesh(edge, petalEdge);
    edgeA.rotation.z = start;
    const edgeB = new Mesh(edge, petalEdge);
    edgeB.rotation.z = -start;
    petal.add(edgeA, edgeB);
    petal.rotation.z = (i / 8) * Math.PI * 2;
    petal.position.z = BAY_MOUTH + 0.8;
    petal.userData.angle = (i / 8) * Math.PI * 2;
    group.add(petal);
    petals.push(petal);
  }

  function setOpen(open: number) {
    for (const petal of petals) {
      const angle = petal.userData.angle as number;
      const slide = open * (BAY_RADIUS + 3);
      petal.position.x = Math.cos(angle) * slide;
      petal.position.y = Math.sin(angle) * slide;
      petal.rotation.z = angle + open * 0.5;
    }
  }
  setOpen(0);

  return { group, petals, guideLights, rimLights, setOpen };
}
