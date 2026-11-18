import {
  BackSide,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  SphereGeometry,
  TetrahedronGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { cameraPosition, float, mx_noise_float, normalWorld, positionLocal, positionWorld, smoothstep, time, uniform, vec3 } from 'three/tsl';
import { mulberry32 } from '../../../engine/rng';
import { additiveMaterialParameters, createAdditiveBasicMaterial } from '../../../engine/visual-kit';
import { flightPoint } from '../flight';
import { bar, CATAPULT_TIME, FLANK_TIME } from '../timing';
import {
  BROADSIDE_SALVO_TIMES,
  CARRIER,
  DREADNOUGHT,
  EYE_WRECK,
  FLANK,
  FLANK_VICTIM,
  HOME,
  LINE_SHIPS,
} from './battlefield';
import { createCrossfire, createStreaks, type TracerLane } from './crossfire';
import { burstSparks, spawnBeam, spawnFireball, spawnGlint, spawnRing } from './effects';
import {
  buildCarrier,
  buildDreadnought,
  buildFlankCruiser,
  buildHomeFlagship,
  buildLineShips,
  buildWreck,
  shipMatrix,
  type FleetColors,
} from './fleet';
import { BASALT, CRIMSON, CYAN, EMBER, FROST, GOLD, hdr, ICE, MAGENTA, MOLTEN, NEBULA_DIRECTION, OBSIDIAN, VOID, WHITE_HOT } from './palette';
import { createSky } from './sky';
import { buildEnemyCruiser, createEnemyHullMaterial, createFriendlyHullMaterial, GlowBuilder, HullBuilder, type HullLook } from './ships';

// The battlefield, assembled: sky, both fleets, the crossfire, and the set
// pieces that have moving parts (catapult lamps, the flank's batteries, the
// dreadnought's shield and its death). What goes where is battlefield.ts;
// when things fire is read off the run clock, so every tool that steps the
// runtime without audio still sees the choreography.

export type EnvironmentFrame = {
  camera: PerspectiveCamera;
  dt: number;
  elapsed: number;
  runTime: number;
  running: boolean;
  /** Airspeed in units per second. */
  speed: number;
  beat: number;
};

export type BroadsideCue = { kind: 'battery' | 'salvo'; position: Vector3 };

export type Environment = {
  root: Group;
  dreadnoughtCenter: Vector3;
  update(frame: EnvironmentFrame): void;
  reset(): void;
  /** Generators still standing, of four: the shield thins as they die. */
  setShield(alive: number, total: number): void;
  /** The cores are gone: the dreadnought comes apart and the enemy line breaks. */
  breakFlagship(): void;
  /** The deadline passed: the cores seal and the shield snaps back. */
  sealFlagship(): void;
  /** Called when a battery or a full salvo fires, for camera and post reactions. */
  onBroadside: ((cue: BroadsideCue) => void) | null;
};

const HOME_LOOK: HullLook = { nebulaDirection: NEBULA_DIRECTION, rimHigh: GOLD, rimLow: MAGENTA, emissive: CYAN, emissiveHot: ICE };
// Obsidian takes the nebula as a cooler, redder sheen than the white hulls do.
const ENEMY_LOOK: HullLook = { nebulaDirection: NEBULA_DIRECTION, rimHigh: MAGENTA.clone().lerp(GOLD, 0.5), rimLow: MAGENTA, emissive: MOLTEN, emissiveHot: EMBER };

const COLORS: FleetColors = {
  homeHull: ICE,
  homeShade: FROST,
  homeGlow: CYAN,
  enemyHull: OBSIDIAN,
  enemyShade: BASALT,
  enemyGlow: MOLTEN,
};

const SHIELD_COLOR = new Color(1.0, 0.24, 0.3);

type Blast = { at: number; position: Vector3; color: Color; scale: number };

export function createEnvironmentInternal(scene: Scene): Environment {
  scene.background = VOID.clone();
  const root = new Group();
  const rng = mulberry32(48400152);

  // ---- sky ----
  const sky = createSky({ direction: NEBULA_DIRECTION, core: GOLD, cloud: MAGENTA, deep: new Color(0.16, 0.03, 0.2), space: VOID }, rng);
  root.add(sky.group);

  // ---- materials ----
  const homeLine = createFriendlyHullMaterial(HOME_LOOK);
  const flankHull = createFriendlyHullMaterial(HOME_LOOK);
  const enemyLine = createEnemyHullMaterial(ENEMY_LOOK);
  const dreadHull = createEnemyHullMaterial(ENEMY_LOOK);
  const wreckHull = createEnemyHullMaterial(ENEMY_LOOK);
  wreckHull.uniforms.heat.value = 0.16;

  const homeGlow = new GlowBuilder();
  const enemyGlow = new GlowBuilder();
  const dreadGlow = new GlowBuilder();

  // ---- hero ships ----
  const home = new Mesh(buildHomeFlagship(HOME, COLORS, homeGlow, rng), homeLine.material);
  home.name = 'home-flagship';
  root.add(home);

  const flankBuild = buildFlankCruiser(FLANK, FLANK_TIME, COLORS, homeGlow, rng);
  const flank = new Mesh(flankBuild.geometry, flankHull.material);
  flank.name = 'flank-cruiser';
  root.add(flank);

  const carrier = new Mesh(buildCarrier(CARRIER, bar(17.3), COLORS, enemyGlow, rng), enemyLine.material);
  carrier.name = 'carrier';
  root.add(carrier);

  const dreadBuild = buildDreadnought(DREADNOUGHT, bar(22.3), COLORS, dreadGlow, rng);
  const dreadChunks = dreadBuild.chunks.map((geometry, index) => {
    const mesh = new Mesh(geometry, dreadHull.material);
    mesh.name = `dreadnought-${index}`;
    root.add(mesh);
    return mesh;
  });
  const dreadFlames = dreadGlow.build();
  root.add(dreadFlames);

  // The cruiser on the receiving end of the broadside.
  const victimBuilder = new HullBuilder(COLORS.enemyHull);
  const victimMatrix = shipMatrix(FLANK_VICTIM.position, FLANK_VICTIM.yawDegrees, 4);
  const victimParts = buildEnemyCruiser(victimBuilder, FLANK_VICTIM.spec, rng, COLORS.enemyShade);
  const victimAft = new Vector3(0, 0, 1).transformDirection(victimMatrix);
  enemyGlow.flame(victimParts.slit.clone().applyMatrix4(victimMatrix), victimAft, 26, 3, MOLTEN, 0.55);
  const victim = new Mesh(victimBuilder.build(victimMatrix), enemyLine.material);
  victim.name = 'broadside-victim';
  victim.raycast = () => {};
  root.add(victim);

  const wreck = new Mesh(buildWreck(EYE_WRECK.position, EYE_WRECK.yawDegrees, EYE_WRECK.rollDegrees, COLORS, rng), wreckHull.material);
  wreck.name = 'wreck';
  root.add(wreck);

  // ---- the line ----
  for (const side of ['home', 'enemy'] as const) {
    const geometries = buildLineShips(LINE_SHIPS, side, COLORS, side === 'home' ? homeGlow : enemyGlow, rng);
    // The five ships the gaps thread between stay raycastable (they can hide
    // a target); the far line never can, and is merged out of the way.
    const near = LINE_SHIPS.filter((ship) => ship.side === side).map((_, index) => index).filter((index) => index < (side === 'home' ? 2 : 3));
    const nearGeometries = geometries.filter((_, index) => near.includes(index));
    const farGeometries = geometries.filter((_, index) => !near.includes(index));
    const material = side === 'home' ? homeLine.material : enemyLine.material;
    if (nearGeometries.length > 0) {
      const mesh = new Mesh(mergeGeometries(nearGeometries, false), material);
      mesh.name = `${side}-line-near`;
      root.add(mesh);
    }
    if (farGeometries.length > 0) {
      const mesh = new Mesh(mergeGeometries(farGeometries, false), material);
      mesh.name = `${side}-line-far`;
      mesh.raycast = () => {};
      root.add(mesh);
    }
    for (const geometry of geometries) geometry.dispose();
  }
  root.add(homeGlow.build(), enemyGlow.build());

  // ---- drifting debris in the eye ----
  const debrisCount = 70;
  const debris = new InstancedMesh(new TetrahedronGeometry(1, 0), new MeshBasicMaterial({ color: BASALT.clone().multiplyScalar(1.6) }), debrisCount);
  const debrisMatrix = new Matrix4();
  const debrisQuaternion = new Quaternion();
  for (let i = 0; i < debrisCount; i += 1) {
    const t = bar(19.1 + rng() * 3.4);
    const angle = rng() * Math.PI * 2;
    const radius = 20 + rng() * 60;
    const position = flightPoint(t, Math.cos(angle) * radius, Math.sin(angle) * radius * 0.6 + 6, rng() * 30);
    debrisQuaternion.setFromAxisAngle(new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(), rng() * Math.PI * 2);
    debrisMatrix.compose(position, debrisQuaternion, new Vector3(0.5 + rng() * 2.6, 0.2 + rng() * 0.9, 0.5 + rng() * 3.4));
    debris.setMatrixAt(i, debrisMatrix);
  }
  debris.raycast = () => {};
  debris.userData.raildIgnoreOcclusion = true;
  root.add(debris);

  // ---- crossfire ----
  const lanes = createTracerLanes(rng);
  const crossfire = createCrossfire(lanes, hdr(CYAN, 1), hdr(CRIMSON, 1), rng);
  root.add(crossfire.mesh);

  const streaks = createStreaks(rng, [ICE, CYAN, new Color(1, 0.8, 0.9), FROST]);
  root.add(streaks.group);

  // ---- catapult runner lamps ----
  const runnerMaterial = createAdditiveBasicMaterial({ color: 0x000000, side: DoubleSide });
  const runners: Mesh[] = [];
  for (let i = 0; i < 6; i += 1) {
    const runner = new Mesh(new PlaneGeometry(1.1, 2.4), runnerMaterial);
    runner.rotation.x = -Math.PI / 2;
    runner.userData.raildIgnoreOcclusion = true;
    runner.raycast = () => {};
    root.add(runner);
    runners.push(runner);
  }
  let runnerPhase = 0;

  // ---- the dreadnought's shield ----
  const shieldLevel = uniform(1);
  const shieldFlash = uniform(0);
  const shieldMaterial = new MeshBasicNodeMaterial(additiveMaterialParameters({ side: DoubleSide }));
  const shieldDirection = positionLocal.normalize();
  const film = mx_noise_float(shieldDirection.mul(vec3(26, 18, 60)).add(vec3(0, time.mul(0.12), 0)));
  // The film only reads at range: up close it would be a web across the canopy.
  const shieldRange = smoothstep(float(60), float(260), cameraPosition.sub(positionWorld).length());
  const cells = float(1).sub(smoothstep(float(0), float(0.07), film.abs())).mul(shieldRange);
  const shieldView = cameraPosition.sub(positionWorld).normalize();
  const shieldRim = float(1).sub(normalWorld.dot(shieldView).abs()).pow(2.2);
  shieldMaterial.colorNode = vec3(SHIELD_COLOR.r, SHIELD_COLOR.g, SHIELD_COLOR.b)
    .mul(cells.mul(0.09).add(shieldRim.mul(shieldRange).mul(0.34)).add(0.004))
    .mul(shieldLevel.add(shieldFlash.mul(2.4)));
  const shield = new Mesh(new SphereGeometry(1, 56, 36), shieldMaterial);
  shield.position.copy(DREADNOUGHT.frame.point(0, 2, 92));
  shield.scale.set(84, 80, 196);
  shield.userData.raildIgnoreOcclusion = true;
  shield.raycast = () => {};
  shield.renderOrder = 3;
  root.add(shield);
  // A faint inner skin so the film still reads from underneath it.
  const shieldInner = new Mesh(new SphereGeometry(1, 32, 20), new MeshBasicNodeMaterial(additiveMaterialParameters({ side: BackSide })));
  (shieldInner.material as MeshBasicNodeMaterial).colorNode = vec3(SHIELD_COLOR.r, SHIELD_COLOR.g, SHIELD_COLOR.b).mul(cells.mul(0.035)).mul(shieldLevel);
  shieldInner.position.copy(shield.position);
  shieldInner.scale.copy(shield.scale).multiplyScalar(0.995);
  shieldInner.userData.raildIgnoreOcclusion = true;
  shieldInner.raycast = () => {};
  shieldInner.visible = false;
  root.add(shieldInner);

  scene.add(root);

  // ---- run state ----
  let lastRunTime = -1;
  let shieldTarget = 1;
  let shieldCurrent = 1;
  let flagshipState: 'intact' | 'breaking' | 'sealed' = 'intact';
  let stateAge = 0;
  let blastTimer = 0;
  let routTimer = 0;
  let breakupOpened = false;
  let bombardFrom = -1;
  let bombardTimer = 0;
  let ambientTimer = 0.4;
  const pendingBlasts: Blast[] = [];
  const chunkQuaternion = new Quaternion();
  const chunkOffset = new Vector3();
  const chunkDrift = [new Vector3(-7, 5, 21), new Vector3(4, -15, 2), new Vector3(8, 9, -24)];
  const chunkSpin = [new Vector3(0.11, 0.03, -0.05), new Vector3(-0.03, 0.02, 0.09), new Vector3(-0.1, -0.05, 0.07)];
  const blastTargets = LINE_SHIPS.map((ship) => ({ position: new Vector3(...ship.position), side: ship.side, reach: ship.length * 0.35 }));
  const environment: Environment = {
    root,
    dreadnoughtCenter: DREADNOUGHT.center.clone(),
    onBroadside: null,
    update,
    reset,
    setShield(alive, total) {
      shieldTarget = total === 0 ? 0 : alive / total;
      if (alive === 0) {
        shieldFlash.value = 1;
        // With the film down the home fleet's guns finally reach her.
        bombardFrom = Math.max(0, lastRunTime);
      } else {
        shieldFlash.value = Math.max(shieldFlash.value, 0.45);
      }
    },
    breakFlagship() {
      if (flagshipState !== 'intact') return;
      flagshipState = 'breaking';
      stateAge = 0;
      shieldTarget = 0;
      dreadHull.uniforms.flash.value = 1;
    },
    sealFlagship() {
      if (flagshipState !== 'intact') return;
      flagshipState = 'sealed';
      stateAge = 0;
      shieldTarget = 1;
      shieldFlash.value = 1;
    },
  };

  function reset() {
    lastRunTime = -1;
    shieldTarget = 1;
    shieldCurrent = 1;
    shieldLevel.value = 1;
    shieldFlash.value = 0;
    flagshipState = 'intact';
    stateAge = 0;
    pendingBlasts.length = 0;
    blastTimer = 0;
    routTimer = 0;
    breakupOpened = false;
    bombardFrom = -1;
    bombardTimer = 0;
    dreadHull.uniforms.heat.value = 1;
    dreadHull.uniforms.flash.value = 0;
    enemyLine.uniforms.heat.value = 1;
    enemyLine.uniforms.flash.value = 0;
    flankHull.uniforms.flash.value = 0;
    crossfire.enemyFire.value = 1;
    crossfire.homeFire.value = 1;
    dreadFlames.visible = true;
    for (const chunk of dreadChunks) {
      chunk.position.set(0, 0, 0);
      chunk.quaternion.identity();
    }
  }

  function fireBattery(index: number, salvo: boolean) {
    const muzzle = flankBuild.muzzles[index];
    if (!muzzle) return;
    const direction = flankBuild.fireDirection;
    for (const offset of [-1.25, 1.25]) {
      const from = muzzle.clone().addScaledVector(FLANK.frame.forward, offset);
      const to = from.clone().addScaledVector(direction, 260).addScaledVector(FLANK.frame.up, 18 + offset * 4);
      spawnBeam(from, to, hdr(CYAN, 2.6), salvo ? 0.8 : 1.05, 0.34, { bolt: 0.2 });
    }
    spawnFireball(muzzle, hdr(CYAN, 1.5), salvo ? 7 : 10, 0.28);
    spawnGlint(muzzle, hdr(ICE, 2.2), salvo ? 4 : 7, 0.2);
    burstSparks(muzzle, hdr(CYAN, 1.4), salvo ? 4 : 9, 30, { direction, spread: 0.8, life: 0.4, size: 1.1 });
    pendingBlasts.push({
      at: lastRunTimeSafe() + 0.3 + Math.random() * 0.12,
      position: FLANK_VICTIM.position.clone().add(new Vector3(-20 + Math.random() * 6, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 150)),
      color: hdr(CYAN, 1.6).lerp(hdr(WHITE_HOT, 1.6), 0.4),
      scale: 12 + Math.random() * 10,
    });
  }

  function lastRunTimeSafe() {
    return Math.max(0, lastRunTime);
  }

  function update(frame: EnvironmentFrame) {
    const { camera, dt, runTime, running, beat } = frame;
    sky.update(camera.position);
    sky.glow.value = beat * 0.5 + (flagshipState === 'breaking' ? Math.min(1.2, stateAge * 0.5) : 0);

    streaks.group.position.copy(camera.position);
    streaks.group.quaternion.copy(camera.quaternion);
    streaks.offset.value = (streaks.offset.value + dt * (frame.speed * 1.5 + 4)) % 6000;
    const fast = MathUtils.clamp(frame.speed / 60, 0, 1.6);
    streaks.stretch.value = MathUtils.lerp(streaks.stretch.value, 0.5 + fast * 3.4, Math.min(1, dt * 5));
    streaks.glow.value = MathUtils.lerp(streaks.glow.value, running ? 0.1 + fast * 0.3 : 0.04, Math.min(1, dt * 4));

    homeLine.uniforms.lamps.value = 0.75 + beat * 0.7;
    flankHull.uniforms.lamps.value = 0.75 + beat * 0.9;
    flankHull.uniforms.flash.value = Math.max(0, flankHull.uniforms.flash.value - dt * 4.5);
    dreadHull.uniforms.flash.value = Math.max(0, dreadHull.uniforms.flash.value - dt * 1.6);
    enemyLine.uniforms.flash.value = Math.max(0, enemyLine.uniforms.flash.value - dt * 2.4);

    // Catapult lamps chase the rails toward the bow, faster and faster, and
    // let go on the bar-1 downbeat.
    const charging = running && runTime < CATAPULT_TIME + 0.5;
    const chaseRate = !running ? 0.55 : charging ? 0.8 + 4.6 * (runTime / CATAPULT_TIME) ** 2 : 0;
    runnerPhase = (runnerPhase + dt * chaseRate) % 1;
    const trackLength = HOME.bowAhead + 10;
    runnerMaterial.color.copy(CYAN).multiplyScalar(chaseRate > 0 ? 0.55 + beat * 0.3 + (charging ? 0.45 * (runTime / CATAPULT_TIME) : 0) : 0);
    runners.forEach((runner, index) => {
      const lane = index % 2 === 0 ? -1 : 1;
      const slot = Math.floor(index / 2);
      const ahead = ((runnerPhase + slot / 3) % 1) * trackLength - 8;
      runner.position.copy(HOME.frame.point(lane * 2.3, HOME.floorY + 0.36, ahead));
      runner.visible = chaseRate > 0;
    });

    // The broadside: each battery fires as it passes overhead, and the whole
    // flank fires together on the bar lines.
    if (running && lastRunTime >= 0) {
      const crossed = (t: number) => lastRunTime < t && runTime >= t;
      FLANK.batteryTimes.forEach((time, index) => {
        if (!crossed(time - 0.05)) return;
        fireBattery(index, false);
        flankHull.uniforms.flash.value = 1;
        environment.onBroadside?.({ kind: 'battery', position: flankBuild.muzzles[index] });
      });
      for (const time of BROADSIDE_SALVO_TIMES) {
        if (!crossed(time)) continue;
        flankBuild.muzzles.forEach((_, index) => fireBattery(index, true));
        flankHull.uniforms.flash.value = 1.3;
        environment.onBroadside?.({ kind: 'salvo', position: FLANK.frame.point(0, FLANK.shelfY, 0) });
      }
    }

    for (let i = pendingBlasts.length - 1; i >= 0; i -= 1) {
      const blast = pendingBlasts[i];
      if (runTime < blast.at) continue;
      pendingBlasts.splice(i, 1);
      spawnFireball(blast.position, blast.color, blast.scale, 0.6);
      spawnGlint(blast.position, hdr(WHITE_HOT, 1.8), blast.scale * 0.5, 0.22);
    }

    // The wider battle keeps landing hits whether or not anyone is watching.
    ambientTimer -= dt;
    if (ambientTimer <= 0) {
      const routed = flagshipState === 'breaking';
      ambientTimer = 0.32 + Math.random() * 0.5;
      const candidates = routed ? blastTargets.filter((target) => target.side === 'enemy') : blastTargets;
      const target = candidates[Math.floor(Math.random() * candidates.length)];
      const position = target.position.clone().add(new Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * target.reach * 2));
      const color = target.side === 'enemy' ? hdr(GOLD, 1.5).lerp(hdr(CYAN, 1.5), 0.25) : hdr(CRIMSON, 1.4).lerp(hdr(GOLD, 1.4), 0.4);
      spawnFireball(position, color, 10 + Math.random() * 14, 0.55);
    }

    // Shield down: long-range fire from the home line walks along the
    // dreadnought's starboard side, clear of the pass and the trench.
    if (running && bombardFrom >= 0 && flagshipState === 'intact') {
      bombardTimer -= dt;
      if (bombardTimer <= 0) {
        bombardTimer = 0.28 + Math.random() * 0.3;
        const impact = DREADNOUGHT.frame.point(24 + Math.random() * 30, 2 + Math.random() * 30, Math.random() * DREADNOUGHT.sternAhead);
        const from = impact.clone().add(new Vector3((Math.random() - 0.5) * 500, 160 + Math.random() * 160, 760 + Math.random() * 200));
        spawnBeam(from, impact, hdr(CYAN, 2.4), 1.5, 0.42, { bolt: 0.22 });
        pendingBlasts.push({ at: runTime + 0.36, position: impact, color: hdr(CYAN, 1.5).lerp(hdr(WHITE_HOT, 1.7), 0.5), scale: 12 + Math.random() * 12 });
        dreadHull.uniforms.flash.value = Math.max(dreadHull.uniforms.flash.value, 0.2);
      }
    }

    // Shield: follows the generator count, flares when it changes.
    shieldCurrent += (shieldTarget - shieldCurrent) * Math.min(1, dt * 3.2);
    shieldLevel.value = shieldCurrent * (0.82 + beat * 0.2);
    shieldFlash.value = Math.max(0, shieldFlash.value - dt * 1.9);
    shield.visible = shieldLevel.value + shieldFlash.value > 0.004;
    shieldInner.visible = shield.visible;

    if (flagshipState !== 'intact') {
      stateAge += dt;
      if (flagshipState === 'breaking') updateBreakup(dt, camera);
      else {
        dreadHull.uniforms.heat.value = 1 + Math.sin(Math.min(1, stateAge / 1.2) * Math.PI) * 1.2;
      }
    }

    lastRunTime = running ? runTime : -1;
  }

  // The dreadnought dies in three pieces: seams blow, the pieces drift and
  // tumble apart, the veins flare white and then gutter, and the enemy
  // line's guns go quiet.
  function updateBreakup(dt: number, camera: PerspectiveCamera) {
    const t = stateAge;
    // Blasts are sized for wherever the camera is: the same death has to
    // read from inside the trench and from a kilometre back.
    const range = MathUtils.clamp(camera.position.distanceTo(DREADNOUGHT.center) / 260, 1, 5.5);
    if (!breakupOpened) {
      breakupOpened = true;
      const heart = DREADNOUGHT.frame.point(0, -6, DREADNOUGHT.coreAhead);
      spawnFireball(heart, hdr(WHITE_HOT, 2.6), 150, 1.6);
      spawnFireball(heart, hdr(GOLD, 2), 260, 2.6);
      spawnRing(heart, hdr(WHITE_HOT, 1.8), 320, 2.0);
      spawnRing(heart, hdr(GOLD, 1.4), 520, 3.2);
    }
    dreadHull.uniforms.heat.value = t < 1.4 ? 1 + t * 2.4 : Math.max(0.5, 4.4 - (t - 1.4) * 0.9);
    enemyLine.uniforms.heat.value = 1 + Math.min(1.5, t * 0.6);
    crossfire.enemyFire.value = Math.max(0, 1 - t / 1.6);
    dreadFlames.visible = t < 0.5;
    const ease = (t * t) / (t + 1.2);
    dreadChunks.forEach((chunk, index) => {
      const spin = chunkSpin[index];
      chunkQuaternion.setFromAxisAngle(scratchAxis.copy(spin).normalize(), spin.length() * ease);
      const center = dreadBuild.chunkCenters[index];
      chunkOffset.copy(center).applyQuaternion(chunkQuaternion);
      chunk.quaternion.copy(chunkQuaternion);
      chunk.position.copy(center).sub(chunkOffset).addScaledVector(chunkDrift[index], ease);
    });

    blastTimer -= dt;
    if (blastTimer <= 0) {
      blastTimer = 0.06 + Math.random() * 0.1;
      const onSeam = Math.random() < 0.6;
      const ahead = onSeam
        ? DREADNOUGHT.breakAheads[Math.random() < 0.5 ? 0 : 1] + (Math.random() - 0.5) * 30
        : MathUtils.lerp(DREADNOUGHT.bowAhead, DREADNOUGHT.sternAhead, Math.random());
      const position = DREADNOUGHT.frame.point((Math.random() - 0.5) * 90, (Math.random() - 0.4) * 34, ahead);
      const hot = Math.random();
      const color = hdr(hot < 0.45 ? GOLD : hot < 0.8 ? MOLTEN : WHITE_HOT, 2);
      spawnFireball(position, color, (18 + Math.random() * 30) * range, 0.8 + Math.random() * 0.9);
      if (Math.random() < 0.3) spawnRing(position, hdr(GOLD, 1.3), (30 + Math.random() * 50) * range, 1.1);
      burstSparks(position, hdr(MOLTEN, 1.7), 9, 40 * range, { life: 1.8, size: 3 * range, coolTo: OBSIDIAN, drag: 0.4 });
      dreadHull.uniforms.flash.value = Math.max(dreadHull.uniforms.flash.value, 0.4);
    }
    // The rest of their line starts to go with it.
    routTimer -= dt;
    if (routTimer <= 0 && t > 0.8) {
      routTimer = 0.1 + Math.random() * 0.14;
      const enemies = blastTargets.filter((target) => target.side === 'enemy');
      const target = enemies[Math.floor(Math.random() * enemies.length)];
      const position = target.position.clone().add(new Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * target.reach * 2));
      const reach = MathUtils.clamp(camera.position.distanceTo(position) / 300, 1, 5);
      spawnFireball(position, hdr(Math.random() < 0.6 ? GOLD : MOLTEN, 1.9), (14 + Math.random() * 16) * reach, 0.9 + Math.random() * 0.6);
      enemyLine.uniforms.flash.value = Math.max(enemyLine.uniforms.flash.value, 0.25);
    }
  }

  reset();
  return environment;
}

const scratchAxis = new Vector3();

// Who is shooting at whom. Long lanes between the two lines; incoming fire
// that crosses the flank run and bursts on the wall beside the canopy;
// point-defense streams lifting off the dreadnought's deck; and a handful of
// lanes laid deliberately close to the rail so fire passes the canopy.
function createTracerLanes(rng: () => number): TracerLane[] {
  const lanes: TracerLane[] = [];
  type Gunner = { position: Vector3; side: 'home' | 'enemy'; reach: number };
  const gunners: Gunner[] = LINE_SHIPS.map((ship) => ({ position: new Vector3(...ship.position), side: ship.side, reach: ship.length * 0.36 }));
  gunners.push({ position: HOME.frame.point(0, -6, -110), side: 'home', reach: 110 });
  gunners.push({ position: FLANK.frame.point(FLANK.wallX - 30, 10, FLANK.runLength / 2), side: 'home', reach: 110 });
  gunners.push({ position: FLANK_VICTIM.position.clone(), side: 'enemy', reach: 80 });
  gunners.push({ position: CARRIER.frame.point(0, 30, 0), side: 'enemy', reach: 40 });
  gunners.push({ position: DREADNOUGHT.center.clone().setY(DREADNOUGHT.center.y + 10), side: 'enemy', reach: 120 });
  const homeGunners = gunners.filter((gunner) => gunner.side === 'home');
  const enemyGunners = gunners.filter((gunner) => gunner.side === 'enemy');
  const jitter = (gunner: Gunner, spread: number) =>
    gunner.position.clone().add(new Vector3((rng() - 0.5) * spread, (rng() - 0.5) * spread * 0.6, (rng() - 0.5) * gunner.reach * 2));

  for (let i = 0; i < 340; i += 1) {
    let shooter = homeGunners[Math.floor(rng() * homeGunners.length)];
    let target = enemyGunners[Math.floor(rng() * enemyGunners.length)];
    for (let attempt = 0; attempt < 6 && shooter.position.distanceTo(target.position) > 760; attempt += 1) {
      target = enemyGunners[Math.floor(rng() * enemyGunners.length)];
    }
    if (rng() < 0.46) [shooter, target] = [target, shooter];
    lanes.push({
      from: jitter(shooter, 26),
      to: jitter(target, 22),
      team: shooter.side,
      rate: 0.22 + rng() * 0.5,
      length: 12 + rng() * 16,
      width: 0.5 + rng() * 0.6,
      intensity: 1.0 + rng() * 0.9,
    });
  }

  // Return fire across the flank run: it comes in from starboard, over and
  // around the pass, and dies on the armour belt alongside.
  for (let i = 0; i < 44; i += 1) {
    const ahead = rng() * FLANK.runLength;
    const to = FLANK.frame.point(FLANK.wallX + 0.4, -12 + rng() * 44, ahead);
    const from = FLANK_VICTIM.position.clone().add(new Vector3(-24, (rng() - 0.5) * 20, (rng() - 0.5) * 170));
    lanes.push({ from, to, team: 'enemy', rate: 0.3 + rng() * 0.5, length: 9 + rng() * 8, width: 0.38 + rng() * 0.3, intensity: 1.3 + rng() * 0.8 });
  }

  // Point defense off the dreadnought's deck, filling the space over the first pass.
  for (let i = 0; i < 80; i += 1) {
    const ahead = -10 + rng() * (DREADNOUGHT.passLength + 30);
    const from = DREADNOUGHT.frame.point(-52 + rng() * 104, 1.2, ahead + (rng() - 0.5) * 50);
    const through = DREADNOUGHT.frame.point(DREADNOUGHT.passX + (rng() - 0.5) * 44, DREADNOUGHT.passY + 3 + rng() * 22, ahead);
    const to = from.clone().add(through.clone().sub(from).multiplyScalar(3.2 + rng() * 2));
    lanes.push({ from, to, team: 'enemy', rate: 0.7 + rng() * 0.9, length: 4 + rng() * 4, width: 0.2 + rng() * 0.16, intensity: 1.4 + rng() * 0.8 });
  }

  // Near misses: lanes threaded a few units off the rail.
  const nearMiss = (from: number, to: number, step: number, bias: 'mixed' | 'home' | 'enemy') => {
    for (let b = from; b < to; b += step * (0.7 + rng() * 0.6)) {
      const angle = rng() * Math.PI * 2;
      const offset = 7 + rng() * 12;
      const point = flightPoint(bar(b), Math.cos(angle) * offset, Math.sin(angle) * offset * 0.7);
      const direction = new Vector3(rng() - 0.5, (rng() - 0.5) * 0.5, (rng() - 0.5) * 0.7).normalize();
      const team = bias === 'mixed' ? (rng() < 0.5 ? 'home' : 'enemy') : bias;
      lanes.push({
        from: point.clone().addScaledVector(direction, -150),
        to: point.clone().addScaledVector(direction, 150),
        team,
        rate: 0.3 + rng() * 0.45,
        length: 10 + rng() * 9,
        width: 0.34 + rng() * 0.3,
        intensity: 1.5 + rng() * 0.8,
      });
    }
  };
  nearMiss(2.6, 10.6, 0.22, 'mixed');
  nearMiss(19.2, 21.8, 0.5, 'mixed');
  nearMiss(28.2, 31, 0.24, 'enemy');
  return lanes;
}
