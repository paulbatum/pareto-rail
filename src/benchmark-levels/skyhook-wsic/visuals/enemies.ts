import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Leaf: wrecker meshes. Geometry and materials are built once and shared by
// every instance, so spawning costs nothing but a few Object3Ds. Each mesh
// exposes the handful of moving parts the spine animates through userData.

export type EnemyColors = {
  red: Color;
  rust: Color;
  dark: Color;
  bone: Color;
  gunmetal: Color;
  tile: Color;
  eye: Color;
  eyeDim: Color;
  gas: Color;
  coreHot: Color;
};

function box(w: number, h: number, d: number, x = 0, y = 0, z = 0): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y, z);
}

function merged(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)), false);
  for (const part of parts) part.dispose();
  return geometry;
}

function triangle(a: [number, number, number], b: [number, number, number], c: [number, number, number]) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([...a, ...b, ...c], 3));
  geometry.computeVertexNormals();
  geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  return geometry;
}

/** A beam of square section from one point to another. */
function strut(from: [number, number, number], to: [number, number, number], thickness: number) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const length = Math.hypot(dx, dy, dz);
  const geometry = new BoxGeometry(thickness, thickness, length);
  geometry.lookAt(new Vector3(dx, dy, dz));
  geometry.translate((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2);
  return geometry;
}

export type EnemyKit = ReturnType<typeof createEnemyKit>;

export function createEnemyKit(colors: EnemyColors) {
  const lit = (color: Color, floor: number, doubleSided = false) =>
    new MeshLambertMaterial({
      color,
      emissive: color.clone().multiplyScalar(floor),
      side: doubleSided ? DoubleSide : undefined,
      flatShading: true,
    });

  // The emissive floor keeps every wrecker readable in the storm murk and
  // against black sky with bloom off; the light only models them.
  const red = lit(colors.red, 0.42);
  const sail = lit(colors.red, 0.5, true);
  const rust = lit(colors.rust, 0.4);
  const dark = lit(colors.dark, 0.35);
  const bone = lit(colors.bone, 0.45, true);
  const gunmetal = lit(colors.gunmetal, 0.38);
  const tile = lit(colors.tile, 0.4);
  const eye = new MeshBasicMaterial({ color: colors.eye });
  const eyeDim = new MeshBasicMaterial({ color: colors.eyeDim });
  const gas = new MeshBasicMaterial({ color: colors.gas, transparent: true, opacity: 0.75, depthWrite: false });
  const blur = new MeshBasicMaterial({ color: colors.red, transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide });
  const coreHot = new MeshBasicMaterial({ color: colors.coreHot });

  // ---- kite: a delta sail on a keel, nose along +Z -------------------------------
  const kiteWing = triangle([0, 0, 1.0], [0, 0, -0.9], [1.9, 0.05, -1.15]);
  const kiteEdge = strut([0, 0.02, 1.0], [1.9, 0.07, -1.15], 0.09);
  const kiteBatten = strut([0, 0.02, -0.2], [1.25, 0.06, -1.05], 0.05);
  const kiteKeel = merged([box(0.1, 0.1, 2.5, 0, 0, 0), triangle([0, 0, -0.5], [0, 0.6, -1.25], [0, 0, -1.25])]);
  const kitePod = new OctahedronGeometry(0.3, 0).scale(0.8, 0.7, 1.7).translate(0, -0.26, 0.25);
  const kiteEye = new SphereGeometry(0.13, 8, 6).translate(0, -0.3, 0.72);

  function createKite() {
    const group = new Group();
    const wings: Group[] = [];
    for (const side of [1, -1]) {
      const wing = new Group();
      const panel = new Mesh(kiteWing, sail);
      const edge = new Mesh(kiteEdge, bone);
      const batten = new Mesh(kiteBatten, dark);
      wing.add(panel, edge, batten);
      wing.scale.x = side;
      wings.push(wing);
      group.add(wing);
    }
    group.add(new Mesh(kiteKeel, dark), new Mesh(kitePod, rust), new Mesh(kiteEye, eye));
    group.userData.wings = wings;
    group.userData.radius = 1.9;
    return group;
  }

  // ---- spinner: a one-bladed autorotating seed, rotor axis along Z ----------------
  const spinnerBlade = new BoxGeometry(2.0, 0.55, 0.06).rotateX(0.28).translate(1.25, 0, 0);
  const spinnerEdge = box(2.0, 0.09, 0.09, 1.25, 0.27, 0.07);
  const spinnerHub = merged([
    new SphereGeometry(0.36, 10, 8).scale(1, 1, 1.25),
    box(0.6, 0.2, 0.12, -0.45, 0, 0),
    new SphereGeometry(0.2, 8, 6).translate(-0.8, 0, 0),
  ]);
  const spinnerEye = new SphereGeometry(0.15, 8, 6).translate(0, 0, 0.42);
  const spinnerBlur = new RingGeometry(0.5, 2.25, 32);

  function createSpinner() {
    const group = new Group();
    group.add(
      new Mesh(spinnerBlade, sail),
      new Mesh(spinnerEdge, bone),
      new Mesh(spinnerHub, dark),
      new Mesh(spinnerEye, eye),
      new Mesh(spinnerBlur, blur),
    );
    group.userData.radius = 1.8;
    return group;
  }

  // ---- latcher: a segmented tether-walker, body along Z, back toward +Y -----------
  const latcherPlates = merged([box(0.74, 0.46, 0.62, 0, 0, 0.78), box(0.96, 0.58, 0.84, 0, 0.03, 0), box(0.78, 0.5, 0.7, 0, 0, -0.82)]);
  const latcherJoints = merged([
    box(0.5, 0.34, 0.24, 0, -0.04, 0.42),
    box(0.5, 0.34, 0.24, 0, -0.04, -0.44),
    ...[-0.75, 0, 0.75].flatMap((z) => [
      strut([0.42, 0, z], [0.95, -0.25, z + 0.1], 0.11),
      strut([0.95, -0.25, z + 0.1], [0.55, -0.9, z + 0.25], 0.11),
      strut([-0.42, 0, z], [-0.95, -0.25, z + 0.1], 0.11),
      strut([-0.95, -0.25, z + 0.1], [-0.55, -0.9, z + 0.25], 0.11),
    ]),
  ]);
  const latcherStripe = merged([box(0.98, 0.06, 0.16, 0, 0.33, 0.14), box(0.98, 0.06, 0.16, 0, 0.33, -0.16)]);
  const latcherEyes = merged([new SphereGeometry(0.11, 8, 6).translate(-0.2, 0.12, 1.1), new SphereGeometry(0.11, 8, 6).translate(0.2, 0.12, 1.1)]);

  function createLatcher() {
    const group = new Group();
    const body = new Group();
    body.add(new Mesh(latcherPlates, red), new Mesh(latcherJoints, dark), new Mesh(latcherStripe, bone), new Mesh(latcherEyes, eye));
    group.add(body);
    group.userData.body = body;
    group.userData.radius = 1.5;
    return group;
  }

  // ---- picker: a vacuum-hardened cross of cold-gas thrusters, facing +Z -----------
  const pickerCore = new OctahedronGeometry(0.82, 0);
  const pickerArms = merged([box(2.5, 0.13, 0.13), box(0.13, 2.5, 0.13)]);
  const pickerPods = merged([box(0.34, 0.34, 0.34, 1.3, 0, 0), box(0.34, 0.34, 0.34, -1.3, 0, 0), box(0.34, 0.34, 0.34, 0, 1.3, 0), box(0.34, 0.34, 0.34, 0, -1.3, 0)]);
  const pickerTiles = merged([
    new BoxGeometry(0.62, 0.62, 0.07).rotateZ(Math.PI / 4).translate(0, 0, 0.5),
    box(0.3, 0.3, 0.06, 0.52, 0.52, 0.12),
    box(0.3, 0.3, 0.06, -0.52, 0.52, 0.12),
    box(0.3, 0.3, 0.06, 0.52, -0.52, 0.12),
    box(0.3, 0.3, 0.06, -0.52, -0.52, 0.12),
  ]);
  const pickerEye = new SphereGeometry(0.17, 8, 6).translate(0, 0, 0.56);
  const pickerPuff = new ConeGeometry(0.26, 1.1, 8, 1, true).translate(0, -0.55, 0);

  function createPicker() {
    const group = new Group();
    group.add(new Mesh(pickerCore, gunmetal), new Mesh(pickerArms, dark), new Mesh(pickerPods, red), new Mesh(pickerTiles, tile));
    const lamp = new Mesh(pickerEye, eye);
    group.add(lamp);
    const puffs: Mesh[] = [];
    for (let i = 0; i < 4; i += 1) {
      const puff = new Mesh(pickerPuff, gas);
      const angle = (i * Math.PI) / 2;
      puff.position.set(Math.cos(angle) * 1.5, Math.sin(angle) * 1.5, 0);
      puff.rotation.z = angle + Math.PI / 2;
      puff.scale.setScalar(0.001);
      group.add(puff);
      puffs.push(puff);
    }
    group.userData.puffs = puffs;
    group.userData.lamp = lamp;
    group.userData.radius = 1.7;
    return group;
  }

  // ---- bolt: a barbed harpoon, flying along +Z --------------------------------------
  const boltShaft = merged([box(0.09, 0.09, 1.5, 0, 0, -0.2), box(0.5, 0.05, 0.3, 0, 0, -0.85), box(0.05, 0.5, 0.3, 0, 0, -0.85)]);
  const boltHead = new ConeGeometry(0.2, 0.62, 6).rotateX(Math.PI / 2).translate(0, 0, 0.85);
  const boltLamp = new SphereGeometry(0.16, 8, 6).translate(0, 0, 0.42);
  const boltHalo = new RingGeometry(0.42, 0.52, 20);

  function createBolt() {
    const group = new Group();
    const lamp = new Mesh(boltLamp, eye);
    const halo = new Mesh(boltHalo, eye);
    group.add(new Mesh(boltShaft, dark), new Mesh(boltHead, red), lamp, halo);
    group.userData.halo = halo;
    group.userData.radius = 0.9;
    return group;
  }

  // ---- clamp: one of the Breaker's four tether clamps, facing +Z --------------------
  const clampDrum = new CylinderGeometry(1.5, 1.7, 1.1, 8).rotateX(Math.PI / 2);
  const clampJaws = merged([box(0.7, 2.6, 0.9, -1.75, 0, -0.1), box(0.7, 2.6, 0.9, 1.75, 0, -0.1), box(3.4, 0.5, 0.5, 0, 0, -0.5)]);
  const clampChevrons = merged([0, 1, 2, 3].map((i) => new BoxGeometry(1.1, 0.2, 0.08).rotateZ(Math.PI / 4 + (i * Math.PI) / 2).translate(Math.cos((i * Math.PI) / 2) * 1.05, Math.sin((i * Math.PI) / 2) * 1.05, 0.58)));
  const clampFace = new CylinderGeometry(0.95, 0.95, 0.12, 16).rotateX(Math.PI / 2).translate(0, 0, 0.58);
  const clampRing = new TorusGeometry(0.62, 0.13, 6, 20).translate(0, 0, 0.66);
  const clampReach = new RingGeometry(2.5, 2.66, 32);

  function createClamp() {
    const group = new Group();
    const lamp = new Mesh(clampRing, eye);
    const reach = new Mesh(clampReach, eye);
    group.add(new Mesh(clampDrum, red), new Mesh(clampJaws, dark), new Mesh(clampChevrons, bone), new Mesh(clampFace, dark), lamp, reach);
    group.userData.radius = 2.6;
    return group;
  }

  // ---- core: the Breaker's reactor behind six shutter plates, facing +Z ---------------
  const coreSphere = new SphereGeometry(1.5, 20, 14);
  const coreHeart = new SphereGeometry(0.7, 14, 10).translate(0, 0, 1.1);
  const coreCage = merged([
    new TorusGeometry(2.2, 0.2, 6, 24),
    new TorusGeometry(2.2, 0.16, 6, 24).rotateY(Math.PI / 2),
    new TorusGeometry(2.2, 0.16, 6, 24).rotateX(Math.PI / 2),
  ]);
  const coreShutter = new CylinderGeometry(2.45, 2.45, 0.3, 6, 1, false, 0, Math.PI / 3).rotateX(Math.PI / 2).translate(0, 0, 1.75);
  const coreShutterEdge = new BoxGeometry(2.3, 0.16, 0.34).translate(1.2, 0, 1.78);

  function createCore() {
    const group = new Group();
    const sphere = new Mesh(coreSphere, coreHot);
    const heart = new Mesh(coreHeart, eye);
    group.add(sphere, heart, new Mesh(coreCage, dark));
    const shutters: Group[] = [];
    for (let i = 0; i < 6; i += 1) {
      const shutter = new Group();
      const edge = new Mesh(coreShutterEdge, bone);
      shutter.add(new Mesh(coreShutter, rust), edge);
      shutter.rotation.z = (i * Math.PI) / 3;
      shutter.userData.angle = (i * Math.PI) / 3 + Math.PI / 6;
      group.add(shutter);
      shutters.push(shutter);
    }
    group.userData.shutters = shutters;
    group.userData.sphere = sphere;
    group.userData.radius = 2.8;
    return group;
  }

  return {
    materials: { red, sail, rust, dark, bone, gunmetal, tile, eye, eyeDim, gas, coreHot },
    createKite,
    createSpinner,
    createLatcher,
    createPicker,
    createBolt,
    createClamp,
    createCore,
  };
}
