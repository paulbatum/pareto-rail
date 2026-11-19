import {
  BoxGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import {
  AMBER_WARNING,
  CARBON_DARK,
  CERAMIC_WHITE,
  GUNMETAL,
  HAZARD_ORANGE,
  hdr,
  PRIMER_GREY,
  STEEL_GREY,
  TUNGSTEN_WHITE,
} from './palette';
import type { TintPart } from './enemies';

// THE DERRICK — colossal utilitarian white-and-hazard-orange tether-crawler boss.
// High-contrast ceramic-white armor plates + hazard-orange hydraulic arms & floodlights
// so its silhouette pops unmistakably against black orbital space as it climbs down the tether.

const chassisGeo = new BoxGeometry(9.4, 5.4, 6.2);
const chassisEdgeGeo = new EdgesGeometry(chassisGeo);
const cowlGeo = new BoxGeometry(10.2, 2.8, 5.4);
const drumGeo = new CylinderGeometry(2.5, 2.5, 4.4, 12);
drumGeo.rotateZ(Math.PI / 2);
const coreGlowGeo = new SphereGeometry(1.9, 14, 12);
const shoulderGeo = new BoxGeometry(3.4, 2.1, 2.8);
const armBeamGeo = new BoxGeometry(1.5, 1.6, 7.2);
const floodGeo = new SphereGeometry(0.62, 10, 8);
const beaconGeo = new CylinderGeometry(0.42, 0.56, 0.72, 8);
const jawRingGeo = new TorusGeometry(3.2, 0.48, 8, 18);

const clampBodyGeo = new BoxGeometry(3.2, 2.6, 3.4);
const clampEdgeGeo = new EdgesGeometry(clampBodyGeo);
const clampJawGeo = new BoxGeometry(0.85, 3.0, 2.0);
const clampPistonGeo = new CylinderGeometry(0.42, 0.42, 3.4, 8);
clampPistonGeo.rotateX(Math.PI / 2);
const clampLampGeo = new SphereGeometry(0.48, 10, 8);

function lambert(color: typeof CERAMIC_WHITE) {
  return new MeshLambertMaterial({ color: color.clone(), flatShading: true });
}

export function createDerrickCoreMesh(): Group {
  const group = new Group();
  const tintParts: TintPart[] = [];

  // Main industrial superstructure (primer-white outer frame for stark visibility in black space)
  const chassisMat = lambert(PRIMER_GREY);
  tintParts.push({ material: chassisMat, base: chassisMat.color.clone() });
  const chassis = new Mesh(chassisGeo, chassisMat);
  chassis.add(new LineSegments(chassisEdgeGeo, new LineBasicMaterial({ color: CARBON_DARK })));

  // Upper & lower armored white ceramic cowlings (sheared away on Stage 1 break!)
  const cowlGroup = new Group();
  const cowlMat = lambert(CERAMIC_WHITE);
  tintParts.push({ material: cowlMat, base: cowlMat.color.clone() });
  const topCowl = new Mesh(cowlGeo, cowlMat);
  topCowl.position.set(0, 2.85, 0.4);
  const botCowl = new Mesh(cowlGeo, cowlMat);
  botCowl.position.set(0, -2.85, 0.4);
  cowlGroup.add(topCowl, botCowl);

  // Bold hazard-orange cable-cutter collar ring around the tether throat
  const jawRingMat = lambert(HAZARD_ORANGE);
  tintParts.push({ material: jawRingMat, base: jawRingMat.color.clone() });
  const jawRing = new Mesh(jawRingGeo, jawRingMat);
  jawRing.position.set(0, 0, 3.0);

  // Rotating central winch drum + exposed drive core
  const drumMat = lambert(GUNMETAL);
  const winchDrum = new Mesh(drumGeo, drumMat);
  winchDrum.position.set(0, 0, 1.5);

  const coreMat = new MeshBasicMaterial({ color: hdr(AMBER_WARNING, 1.2) });
  tintParts.push({ material: coreMat, base: coreMat.color.clone() });
  const coreHeart = new Mesh(coreGlowGeo, coreMat);
  coreHeart.position.set(0, 0, 2.25);

  // Articulated left and right structural shoulder booms (pump hand-over-hand with climbing strides)
  const shoulderMat = lambert(CERAMIC_WHITE);
  const armMat = lambert(HAZARD_ORANGE);
  tintParts.push({ material: armMat, base: armMat.color.clone() });

  const leftArm = new Group();
  leftArm.position.set(-5.8, 1.0, 0.3);
  leftArm.add(new Mesh(shoulderGeo, shoulderMat));
  const leftBeam = new Mesh(armBeamGeo, armMat);
  leftBeam.position.set(-1.6, 0.25, 2.6);
  leftArm.add(leftBeam);

  const rightArm = new Group();
  rightArm.position.set(5.8, 1.0, 0.3);
  rightArm.add(new Mesh(shoulderGeo, shoulderMat));
  const rightBeam = new Mesh(armBeamGeo, armMat);
  rightBeam.position.set(1.6, 0.25, 2.6);
  rightArm.add(rightBeam);

  // Twin tungsten work floodlights pointed straight down at the climber car
  const floodMat = new MeshBasicMaterial({ color: hdr(TUNGSTEN_WHITE, 2.0) });
  const leftFlood = new Mesh(floodGeo, floodMat);
  leftFlood.position.set(-3.2, -2.0, 3.3);
  const rightFlood = new Mesh(floodGeo, floodMat);
  rightFlood.position.set(3.2, -2.0, 3.3);

  // Flashing hazard-orange top beacons
  const beaconMat = new MeshBasicMaterial({ color: hdr(HAZARD_ORANGE, 1.9) });
  const leftBeacon = new Mesh(beaconGeo, beaconMat);
  leftBeacon.position.set(-3.6, 4.5, 0.6);
  const rightBeacon = new Mesh(beaconGeo, beaconMat);
  rightBeacon.position.set(3.6, 4.5, 0.6);

  group.add(
    chassis,
    cowlGroup,
    jawRing,
    winchDrum,
    coreHeart,
    leftArm,
    rightArm,
    leftFlood,
    rightFlood,
    leftBeacon,
    rightBeacon,
  );

  group.userData.tintParts = tintParts;
  group.userData.cowlGroup = cowlGroup;
  group.userData.winchDrum = winchDrum;
  group.userData.coreMat = coreMat;
  group.userData.leftArm = leftArm;
  group.userData.rightArm = rightArm;
  group.userData.beaconMat = beaconMat;
  group.userData.accent = HAZARD_ORANGE.clone();
  return group;
}

export function createClampPodMesh(): Group {
  const group = new Group();
  const tintParts: TintPart[] = [];

  const bodyMat = lambert(CERAMIC_WHITE);
  tintParts.push({ material: bodyMat, base: bodyMat.color.clone() });
  const body = new Mesh(clampBodyGeo, bodyMat);
  body.add(new LineSegments(clampEdgeGeo, new LineBasicMaterial({ color: CARBON_DARK })));

  const jawMat = lambert(HAZARD_ORANGE);
  tintParts.push({ material: jawMat, base: jawMat.color.clone() });
  const innerJaw = new Mesh(clampJawGeo, jawMat);
  innerJaw.position.set(0, -0.55, 1.7);

  const pistonMat = lambert(GUNMETAL);
  const piston = new Mesh(clampPistonGeo, pistonMat);
  piston.position.set(0, 0.85, 0.65);

  const lampMat = new MeshBasicMaterial({ color: hdr(HAZARD_ORANGE, 1.9) });
  tintParts.push({ material: lampMat, base: lampMat.color.clone() });
  const lamp = new Mesh(clampLampGeo, lampMat);
  lamp.position.set(0, 0.2, 1.9);

  group.add(body, innerJaw, piston, lamp);
  group.userData.tintParts = tintParts;
  group.userData.beacon = lampMat;
  group.userData.accent = HAZARD_ORANGE.clone();
  return group;
}

export function animateDerrickCoreMesh(mesh: Group, elapsed: number, dt: number) {
  const stridePhase = (mesh.userData.stridePhase as number | undefined) ?? 0;
  const exposed = mesh.userData.exposed === true;
  const stageIndex = (mesh.userData.stageIndex as number | undefined) ?? 0;
  const leftAlive = mesh.userData.leftClampAlive !== false;
  const rightAlive = mesh.userData.rightClampAlive !== false;

  const cowlGroup = mesh.userData.cowlGroup as Group | undefined;
  if (cowlGroup) cowlGroup.visible = stageIndex === 0;

  const winchDrum = mesh.userData.winchDrum as Mesh | undefined;
  if (winchDrum) winchDrum.rotation.x += dt * (exposed ? 5.5 : 2.2);

  const leftArm = mesh.userData.leftArm as Group | undefined;
  if (leftArm) {
    leftArm.visible = leftAlive;
    leftArm.position.z = 0.3 + Math.sin(stridePhase * Math.PI) * 1.8;
    leftArm.rotation.x = Math.sin(stridePhase * Math.PI) * 0.28;
  }

  const rightArm = mesh.userData.rightArm as Group | undefined;
  if (rightArm) {
    rightArm.visible = rightAlive;
    rightArm.position.z = 0.3 + Math.sin(stridePhase * Math.PI + Math.PI) * 1.8;
    rightArm.rotation.x = Math.sin(stridePhase * Math.PI + Math.PI) * 0.28;
  }

  const coreMat = mesh.userData.coreMat as MeshBasicMaterial | undefined;
  if (coreMat) {
    const pulse = 0.85 + 0.35 * Math.sin(elapsed * (stageIndex > 0 ? 14 : 7));
    if (exposed) {
      coreMat.color.copy(hdr(stageIndex > 0 ? HAZARD_ORANGE : AMBER_WARNING, (stageIndex > 0 ? 2.1 : 1.7) * pulse));
    } else {
      coreMat.color.copy(STEEL_GREY);
    }
  }

  const beaconMat = mesh.userData.beaconMat as MeshBasicMaterial | undefined;
  if (beaconMat) {
    const strobe = Math.sin(elapsed * 10) > 0 ? 2.0 : 0.4;
    beaconMat.color.copy(hdr(HAZARD_ORANGE, strobe));
  }
}
