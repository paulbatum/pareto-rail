import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import {
  AMBER_WARNING,
  CARBON_DARK,
  CERAMIC_WHITE,
  FOIL_GOLD,
  GUNMETAL,
  HAZARD_ORANGE,
  hdr,
  PRIMER_GREY,
  STEEL_GREY,
  TUNGSTEN_WHITE,
} from './palette';

export type TintPart = {
  material: MeshBasicMaterial | MeshLambertMaterial;
  base: Color;
};

// Shared module-level geometries so spawning enemies creates zero extra GPU geometries.
const kiteBodyGeo = new ConeGeometry(0.55, 2.2, 4);
kiteBodyGeo.rotateX(Math.PI / 2);
const kiteWingGeo = new BoxGeometry(3.8, 0.12, 1.05);
const kiteFinGeo = new BoxGeometry(0.1, 0.72, 0.65);
const kiteTipGeo = new BoxGeometry(0.28, 0.16, 0.95);
const kiteEdgeGeo = new EdgesGeometry(kiteWingGeo);

const siphonHullGeo = new ConeGeometry(0.95, 2.1, 6);
siphonHullGeo.rotateX(Math.PI / 2);
const siphonShroudGeo = new BoxGeometry(1.65, 0.55, 1.15);
const siphonJawGeo = new BoxGeometry(0.22, 0.24, 1.05);
const siphonBeaconGeo = new SphereGeometry(0.22, 10, 8);

const squallRingGeo = new TorusGeometry(0.82, 0.16, 8, 20);
const squallBladeGeo = new BoxGeometry(1.38, 0.08, 0.16);
const squallBridgeGeo = new BoxGeometry(2.05, 0.36, 0.88);
const squallCoreGeo = new CylinderGeometry(0.32, 0.32, 0.7, 10);
squallCoreGeo.rotateX(Math.PI / 2);

const vaneCoreGeo = new CylinderGeometry(0.68, 0.68, 0.95, 6);
vaneCoreGeo.rotateX(Math.PI / 2);
const vanePaddleGeo = new BoxGeometry(1.45, 0.08, 0.82);
const vanePaddleEdgeGeo = new EdgesGeometry(vanePaddleGeo);
const vanePodGeo = new BoxGeometry(0.32, 0.32, 0.45);
const vaneMastGeo = new CylinderGeometry(0.04, 0.04, 1.35, 6);
const vanePuffGeo = new ConeGeometry(0.22, 0.8, 6);

const leechBodyGeo = new BoxGeometry(1.5, 0.85, 1.45);
const leechPlateGeo = new BoxGeometry(1.66, 0.3, 1.15);
const leechArmGeo = new BoxGeometry(0.26, 0.26, 1.3);
const leechClawGeo = new ConeGeometry(0.22, 0.72, 4);
leechClawGeo.rotateX(Math.PI / 2);
const leechLampGeo = new SphereGeometry(0.2, 8, 8);

const sentinelCoreGeo = new CylinderGeometry(1.25, 1.35, 1.4, 8);
sentinelCoreGeo.rotateX(Math.PI / 2);
const sentinelArmorGeo = new BoxGeometry(0.42, 2.2, 1.25);
const sentinelCollarGeo = new TorusGeometry(1.42, 0.18, 8, 16);
const sentinelBarrelGeo = new CylinderGeometry(0.24, 0.3, 1.65, 8);
sentinelBarrelGeo.rotateX(Math.PI / 2);
const sentinelMuzzleGeo = new SphereGeometry(0.28, 10, 8);

const boltCoreGeo = new OctahedronGeometry(0.48, 0);
const boltRingGeo = new TorusGeometry(0.68, 0.09, 6, 12);

function lambert(color: Color, flatShading = true) {
  return new MeshLambertMaterial({ color: color.clone(), flatShading });
}

function addTint(tintParts: TintPart[], material: MeshBasicMaterial | MeshLambertMaterial) {
  tintParts.push({ material, base: material.color.clone() });
}

// 1. KITE — Wind-riding swept-wing aero glider (matte ceramic white + carbon + hazard orange tips)
export function createKiteMesh(): Group {
  const group = new Group();
  const tintParts: TintPart[] = [];

  const bodyMat = lambert(CERAMIC_WHITE);
  addTint(tintParts, bodyMat);
  const body = new Mesh(kiteBodyGeo, bodyMat);

  const wingMat = lambert(PRIMER_GREY);
  addTint(tintParts, wingMat);
  const wing = new Mesh(kiteWingGeo, wingMat);
  wing.position.set(0, -0.05, -0.15);
  const wingEdges = new LineSegments(kiteEdgeGeo, new LineBasicMaterial({ color: GUNMETAL }));
  wing.add(wingEdges);

  const orangeMat = lambert(HAZARD_ORANGE);
  addTint(tintParts, orangeMat);
  const leftTip = new Mesh(kiteTipGeo, orangeMat);
  leftTip.position.set(-1.95, 0.04, -0.15);
  const rightTip = new Mesh(kiteTipGeo, orangeMat);
  rightTip.position.set(1.95, 0.04, -0.15);

  const finMat = lambert(GUNMETAL);
  const leftFin = new Mesh(kiteFinGeo, finMat);
  leftFin.position.set(-1.05, 0.36, -0.35);
  leftFin.rotation.z = 0.22;
  const rightFin = new Mesh(kiteFinGeo, finMat);
  rightFin.position.set(1.05, 0.36, -0.35);
  rightFin.rotation.z = -0.22;

  const lampMat = new MeshBasicMaterial({ color: hdr(TUNGSTEN_WHITE, 1.35) });
  addTint(tintParts, lampMat);
  const noseLamp = new Mesh(leechLampGeo, lampMat);
  noseLamp.scale.setScalar(0.75);
  noseLamp.position.set(0, 0, 1.05);

  group.add(body, wing, leftTip, rightTip, leftFin, rightFin, noseLamp);
  group.userData.tintParts = tintParts;
  group.userData.accent = HAZARD_ORANGE.clone();
  return group;
}

// 2. SIPHON — Heavy wedge-nosed storm car-diver with forward orange shear-claws & warning beacon
export function createSiphonMesh(): Group {
  const group = new Group();
  const tintParts: TintPart[] = [];

  const hullMat = lambert(CERAMIC_WHITE);
  addTint(tintParts, hullMat);
  const hull = new Mesh(siphonHullGeo, hullMat);

  const shroudMat = lambert(GUNMETAL);
  const shroud = new Mesh(siphonShroudGeo, shroudMat);
  shroud.position.set(0, 0.05, -0.25);

  const clawMat = lambert(HAZARD_ORANGE);
  addTint(tintParts, clawMat);
  const leftJaw = new Mesh(siphonJawGeo, clawMat);
  leftJaw.position.set(-0.62, -0.15, 0.72);
  leftJaw.rotation.y = 0.18;
  const rightJaw = new Mesh(siphonJawGeo, clawMat);
  rightJaw.position.set(0.62, -0.15, 0.72);
  rightJaw.rotation.y = -0.18;

  const beaconMat = new MeshBasicMaterial({ color: hdr(HAZARD_ORANGE, 1.75) });
  addTint(tintParts, beaconMat);
  const beacon = new Mesh(siphonBeaconGeo, beaconMat);
  beacon.position.set(0, 0.52, 0.1);

  group.add(hull, shroud, leftJaw, rightJaw, beacon);
  group.userData.tintParts = tintParts;
  group.userData.beacon = beaconMat;
  group.userData.accent = HAZARD_ORANGE.clone();
  return group;
}

// 3. SQUALL — Twin-ducted catamaran vortex turbine craft
export function createSquallMesh(): Group {
  const group = new Group();
  const tintParts: TintPart[] = [];

  const bridgeMat = lambert(CERAMIC_WHITE);
  addTint(tintParts, bridgeMat);
  const bridge = new Mesh(squallBridgeGeo, bridgeMat);

  const coreMat = lambert(GUNMETAL);
  const core = new Mesh(squallCoreGeo, coreMat);

  const ringMat = lambert(HAZARD_ORANGE);
  addTint(tintParts, ringMat);
  const leftRing = new Mesh(squallRingGeo, ringMat);
  leftRing.position.set(-1.35, 0, 0);
  const rightRing = new Mesh(squallRingGeo, ringMat);
  rightRing.position.set(1.35, 0, 0);

  const bladeMat = lambert(CARBON_DARK);
  const leftRotor = new Group();
  leftRotor.position.set(-1.35, 0, 0);
  const lb1 = new Mesh(squallBladeGeo, bladeMat);
  const lb2 = new Mesh(squallBladeGeo, bladeMat);
  lb2.rotation.z = Math.PI / 2;
  leftRotor.add(lb1, lb2);

  const rightRotor = new Group();
  rightRotor.position.set(1.35, 0, 0);
  const rb1 = new Mesh(squallBladeGeo, bladeMat);
  const rb2 = new Mesh(squallBladeGeo, bladeMat);
  rb2.rotation.z = Math.PI / 2;
  rightRotor.add(rb1, rb2);

  group.add(bridge, core, leftRing, rightRing, leftRotor, rightRotor);
  group.userData.tintParts = tintParts;
  group.userData.rotors = [leftRotor, rightRotor];
  group.userData.accent = PRIMER_GREY.clone();
  return group;
}

// 4. VANE — Vacuum-hardened orbital satellite interceptor (Kapton gold foil + white thermal paddles + RCS pods)
export function createVaneMesh(): Group {
  const group = new Group();
  const tintParts: TintPart[] = [];

  const foilMat = lambert(FOIL_GOLD);
  addTint(tintParts, foilMat);
  const core = new Mesh(vaneCoreGeo, foilMat);

  const paddleMat = lambert(CERAMIC_WHITE);
  addTint(tintParts, paddleMat);
  const leftPaddle = new Mesh(vanePaddleGeo, paddleMat);
  leftPaddle.position.set(-1.42, 0, 0);
  leftPaddle.add(new LineSegments(vanePaddleEdgeGeo, new LineBasicMaterial({ color: STEEL_GREY })));
  const rightPaddle = new Mesh(vanePaddleGeo, paddleMat);
  rightPaddle.position.set(1.42, 0, 0);
  rightPaddle.add(new LineSegments(vanePaddleEdgeGeo, new LineBasicMaterial({ color: STEEL_GREY })));

  const podMat = lambert(GUNMETAL);
  const topPod = new Mesh(vanePodGeo, podMat);
  topPod.position.set(0, 0.72, 0.15);
  const botPod = new Mesh(vanePodGeo, podMat);
  botPod.position.set(0, -0.72, 0.15);

  const mastMat = lambert(HAZARD_ORANGE);
  addTint(tintParts, mastMat);
  const mast = new Mesh(vaneMastGeo, mastMat);
  mast.position.set(0, 1.12, -0.1);

  const puffMat = new MeshBasicMaterial({
    color: hdr(TUNGSTEN_WHITE, 1.5),
    transparent: true,
    opacity: 0,
  });
  const puffLeft = new Mesh(vanePuffGeo, puffMat);
  puffLeft.rotation.z = Math.PI / 2;
  puffLeft.position.set(-0.95, 0.65, 0);
  const puffRight = new Mesh(vanePuffGeo, puffMat);
  puffRight.rotation.z = -Math.PI / 2;
  puffRight.position.set(0.95, -0.65, 0);

  group.add(core, leftPaddle, rightPaddle, topPod, botPod, mast, puffLeft, puffRight);
  group.userData.tintParts = tintParts;
  group.userData.rcsPuffMat = puffMat;
  group.userData.accent = FOIL_GOLD.clone();
  return group;
}

// 5. LEECH — Armored tether-crawling clamp-crab (2 HP, attacks the climber car!)
export function createLeechMesh(): Group {
  const group = new Group();
  const tintParts: TintPart[] = [];

  const bodyMat = lambert(GUNMETAL);
  const body = new Mesh(leechBodyGeo, bodyMat);

  const plateMat = lambert(CERAMIC_WHITE);
  addTint(tintParts, plateMat);
  const topPlate = new Mesh(leechPlateGeo, plateMat);
  topPlate.position.set(0, 0.5, -0.05);
  const botPlate = new Mesh(leechPlateGeo, plateMat);
  botPlate.position.set(0, -0.5, -0.05);

  const orangeMat = lambert(HAZARD_ORANGE);
  addTint(tintParts, orangeMat);
  const leftArm = new Mesh(leechArmGeo, orangeMat);
  leftArm.position.set(-0.95, 0, 0.55);
  leftArm.rotation.y = 0.25;
  const rightArm = new Mesh(leechArmGeo, orangeMat);
  rightArm.position.set(0.95, 0, 0.55);
  rightArm.rotation.y = -0.25;

  const leftClaw = new Mesh(leechClawGeo, orangeMat);
  leftClaw.position.set(-0.78, 0, 1.32);
  const rightClaw = new Mesh(leechClawGeo, orangeMat);
  rightClaw.position.set(0.78, 0, 1.32);

  const lampMat = new MeshBasicMaterial({ color: hdr(AMBER_WARNING, 1.8) });
  addTint(tintParts, lampMat);
  const lamp = new Mesh(leechLampGeo, lampMat);
  lamp.position.set(0, 0.1, 0.85);

  group.add(body, topPlate, botPlate, leftArm, rightArm, leftClaw, rightClaw, lamp);
  group.userData.tintParts = tintParts;
  group.userData.beacon = lampMat;
  group.userData.accent = HAZARD_ORANGE.clone();
  return group;
}

// 6. SENTINEL — Multi-stage armored vacuum gun-platform (shield shutters blow off on Stage 1!)
export function createSentinelMesh(): Group {
  const group = new Group();
  const tintParts: TintPart[] = [];

  const coreMat = lambert(GUNMETAL);
  const core = new Mesh(sentinelCoreGeo, coreMat);

  const collarMat = lambert(HAZARD_ORANGE);
  addTint(tintParts, collarMat);
  const collar = new Mesh(sentinelCollarGeo, collarMat);

  const barrelMat = lambert(STEEL_GREY);
  const barrel = new Mesh(sentinelBarrelGeo, barrelMat);
  barrel.position.set(0, 0, 0.95);

  const muzzleMat = new MeshBasicMaterial({ color: hdr(AMBER_WARNING, 1.7) });
  addTint(tintParts, muzzleMat);
  const muzzle = new Mesh(sentinelMuzzleGeo, muzzleMat);
  muzzle.position.set(0, 0, 1.78);

  // Breakable white ceramic shield shutters (hidden when hitStageIndex > 0)
  const armorGroup = new Group();
  const armorMat = lambert(CERAMIC_WHITE);
  addTint(tintParts, armorMat);
  const leftShutter = new Mesh(sentinelArmorGeo, armorMat);
  leftShutter.position.set(-1.55, 0, 0.2);
  const rightShutter = new Mesh(sentinelArmorGeo, armorMat);
  rightShutter.position.set(1.55, 0, 0.2);
  armorGroup.add(leftShutter, rightShutter);

  group.add(core, collar, barrel, muzzle, armorGroup);
  group.userData.tintParts = tintParts;
  group.userData.armorGroup = armorGroup;
  group.userData.collar = collar;
  group.userData.accent = CERAMIC_WHITE.clone();
  return group;
}

// 7. BOLT — Interceptable hot tungsten-orange kinetic/slag hostile shot
export function createBoltMesh(): Group {
  const group = new Group();
  const tintParts: TintPart[] = [];

  const coreMat = new MeshBasicMaterial({ color: hdr(TUNGSTEN_WHITE, 1.7) });
  addTint(tintParts, coreMat);
  const core = new Mesh(boltCoreGeo, coreMat);

  const ringMat = new MeshBasicMaterial({ color: hdr(HAZARD_ORANGE, 1.65) });
  addTint(tintParts, ringMat);
  const ring = new Mesh(boltRingGeo, ringMat);

  group.add(core, ring);
  group.userData.tintParts = tintParts;
  group.userData.accent = HAZARD_ORANGE.clone();
  return group;
}
