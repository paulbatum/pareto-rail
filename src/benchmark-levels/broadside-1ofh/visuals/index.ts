import {
  BoxGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  RingGeometry,
  Scene,
  Vector3,
} from 'three';
import type { CameraFeelRig, CameraFeelShakeOptions } from '../../../engine/camera-feel';
import { sampleRailFrame } from '../../../engine/rail';
import {
  createAdditiveBasicMaterial,
  createAdornmentSlot,
  createPendingVisualRecords,
} from '../../../engine/visual-kit';
import type { EventBus } from '../../../events';
import {
  createBroadsideRail,
  ENEMY_FLAGSHIP_CENTER,
  getBroadsideState,
  speedFactorAt,
} from '../gameplay';
import { BROADSIDE_TIME } from '../timing';
import {
  createEffects,
  resetEffects,
  spawnExplosion,
  spawnProjectileTrail,
  spawnShockRing,
  updateEffects,
} from './effects';
import {
  createHostileMesh,
  pulseHostileDamaged,
  setHostileDenied,
  setHostileLocked,
  type EnemyMaterials,
} from './enemies';
import { createBroadsideEnvironment, type BroadsideEnvironment } from './environment';
import { createLetterMesh, setLetterDenied, setLetterLocked, type LetterMaterials } from './letters';
import {
  CRIMSON,
  CYAN,
  CYAN_BRIGHT,
  DENY_CRIMSON,
  hdr,
  ICE_WHITE,
  LOCK_COLORS,
  MOLTEN_GOLD,
  MOLTEN_ORANGE,
} from './palette';
import { cyanFlashUniform, damageFlashUniform, goldFlashUniform } from './post-fx';

type EnemyRecord = {
  mesh: Group;
  kind: string;
  bornAt: number;
  lockBracket: Group | null;
  isSetPiece: boolean;
};

type ProjectileRecord = {
  mesh: Object3D;
  trailTimer: number;
};

const SET_PIECE_KINDS = new Set(['turret', 'shieldGen', 'powerCore']);

// Shared lock-bracket & projectile geometries (zero per-event geometry leaks!)
const lockOuterGeo = new RingGeometry(1.55, 1.82, 4);
const lockInnerGeo = new RingGeometry(1.12, 1.24, 4);
const projCoreGeo = new ConeGeometry(0.18, 1.75, 6);
projCoreGeo.rotateX(Math.PI / 2);
const projHaloGeo = new BoxGeometry(0.46, 0.14, 1.35);

const CAMERA_SHAKE_OPTS: CameraFeelShakeOptions = {
  decay: 2.4,
  maxTrauma: 1.6,
  pitchDegrees: 0.42,
  yawDegrees: 0.34,
  rollDegrees: 0.85,
  frequency: 9.0,
  smoothing: 20,
};

let env: BroadsideEnvironment | null = null;
let elapsedNow = 0;
let currentRunTime = 0;
let isRunning = false;
let smoothedBank = 0;
let victoryStartPos: Vector3 | null = null;
let victoryStartLook: Vector3 | null = null;

const referenceRail = createBroadsideRail();

const lockBrackets = createAdornmentSlot<EnemyRecord, Group>({
  get: (r) => r.lockBracket,
  set: (r, b) => {
    r.lockBracket = b;
  },
  disposeAdornment(group) {
    group.traverse((child) => {
      if (child instanceof Mesh && child.material instanceof MeshBasicMaterial) {
        child.material.dispose();
      }
    });
  },
});

const enemyRecords = createPendingVisualRecords<Group, EnemyRecord, [string]>({
  createRecord: (mesh, kind) => ({
    mesh,
    kind,
    bornAt: elapsedNow,
    lockBracket: null,
    isSetPiece: SET_PIECE_KINDS.has(kind),
  }),
  disposeRecord: (rec) => lockBrackets.detach(rec),
});

const projectileRecords = createPendingVisualRecords<ProjectileRecord, ProjectileRecord>({
  createRecord: (rec) => rec,
});

function createLockBracket(color: Color, scale = 1): Group {
  const g = new Group();
  const outerMat = new MeshBasicMaterial({
    color: hdr(color, 1.65),
    side: DoubleSide,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const innerMat = createAdditiveBasicMaterial({
    color: hdr(ICE_WHITE, 1.5),
    opacity: 0.8,
    side: DoubleSide,
  });
  const outer = new Mesh(lockOuterGeo, outerMat);
  const inner = new Mesh(lockInnerGeo, innerMat);
  inner.rotation.z = Math.PI / 4;
  g.add(outer, inner);
  g.scale.setScalar(scale);
  g.userData.raildIgnoreOcclusion = true;
  return g;
}

export function createEnvironment(scene: Scene) {
  env = createBroadsideEnvironment(scene);
  createEffects(scene);
  return env.root;
}

export function createEnemyMesh(kind: string, letter?: string): Object3D {
  const mesh = kind === 'letter' ? createLetterMesh(letter ?? 'A') : createHostileMesh(kind);
  mesh.userData.kind = kind;
  if (!SET_PIECE_KINDS.has(kind) && kind !== 'letter') {
    mesh.scale.setScalar(0.01);
  }
  enemyRecords.enqueue(mesh);
  return mesh;
}

export function setEnemyLocked(mesh: Object3D, locked: boolean, lockCount = 1) {
  const group = mesh as Group;
  if (group.userData.isLetter) {
    setLetterLocked(group, locked);
  } else {
    setHostileLocked(group, locked);
  }

  for (const rec of enemyRecords.values()) {
    if (rec.mesh !== group) continue;
    if (locked) {
      const col = LOCK_COLORS[Math.min(LOCK_COLORS.length - 1, Math.max(0, lockCount - 1))];
      const bracketScale =
        rec.kind === 'powerCore' ? 2.4 : rec.kind === 'shieldGen' ? 2.2 : rec.kind === 'turret' ? 1.6 : 1.15;
      lockBrackets.attach(rec, createLockBracket(col, bracketScale), group);
    } else {
      lockBrackets.detach(rec);
    }
    break;
  }
}

export function setEnemyDenied(mesh: Object3D) {
  const group = mesh as Group;
  if (group.userData.isLetter) {
    setLetterDenied(group);
  } else {
    setHostileDenied(group);
  }
}

export function createProjectileMesh(): Object3D {
  const group = new Group();
  const coreMat = new MeshBasicMaterial({ color: hdr(ICE_WHITE, 1.9) });
  const haloMat = createAdditiveBasicMaterial({ color: hdr(CYAN, 1.85), opacity: 0.9 });
  const core = new Mesh(projCoreGeo, coreMat);
  const halo = new Mesh(projHaloGeo, haloMat);
  const haloV = new Mesh(projHaloGeo, haloMat);
  haloV.rotation.z = Math.PI / 2;
  group.add(core, halo, haloV);
  group.userData.raildIgnoreOcclusion = true;

  projectileRecords.enqueue({ mesh: group, trailTimer: 0 });
  return group;
}

type ReticleParts = {
  outerRing: Mesh;
  outerMat: MeshBasicMaterial;
  innerCross: Group;
  pips: Array<{ mesh: Mesh; mat: MeshBasicMaterial }>;
};

export function createReticle(): Object3D {
  const group = new Group();
  group.userData.raildIgnoreOcclusion = true;

  // Crisp naval gun-sight ring + 4 corner ticks + 6 lock-count pip indicators (fully legible at bloom=0!)
  const outerGeo = new RingGeometry(0.46, 0.53, 24);
  const outerMat = new MeshBasicMaterial({
    color: hdr(CYAN, 1.35),
    side: DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
  });
  const outerRing = new Mesh(outerGeo, outerMat);
  group.add(outerRing);

  const innerCross = new Group();
  const tickGeo = new BoxGeometry(0.22, 0.045, 0.01);
  const tickMat = new MeshBasicMaterial({
    color: hdr(ICE_WHITE, 1.45),
    depthTest: false,
  });
  for (let i = 0; i < 4; i += 1) {
    const angle = (i * Math.PI) / 2;
    const tick = new Mesh(tickGeo, tickMat);
    tick.position.set(Math.cos(angle) * 0.34, Math.sin(angle) * 0.34, 0);
    tick.rotation.z = angle;
    innerCross.add(tick);
  }
  group.add(innerCross);

  // 6 lock-count pips encircling the gunsight
  const pipGeo = new BoxGeometry(0.11, 0.055, 0.01);
  const pips: Array<{ mesh: Mesh; mat: MeshBasicMaterial }> = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = Math.PI * 0.5 - (i * Math.PI * 2) / 6;
    const mat = new MeshBasicMaterial({
      color: CYAN.clone().multiplyScalar(0.3),
      transparent: true,
      opacity: 0.35,
      depthTest: false,
    });
    const pip = new Mesh(pipGeo, mat);
    pip.position.set(Math.cos(angle) * 0.68, Math.sin(angle) * 0.68, 0);
    pip.rotation.z = angle + Math.PI / 2;
    group.add(pip);
    pips.push({ mesh: pip, mat });
  }

  group.renderOrder = 999;
  const parts: ReticleParts = { outerRing, outerMat, innerCross, pips };
  group.userData.reticleParts = parts;
  return group;
}

export function setReticleActive(reticle: Object3D, active: boolean, lockCount: number) {
  const parts = reticle.userData.reticleParts as ReticleParts | undefined;
  if (!parts) return;

  const targetScale = active ? 1.08 + lockCount * 0.05 : 0.92;
  reticle.scale.setScalar(targetScale);
  parts.innerCross.rotation.z = elapsedNow * (active ? 1.9 : 0.45);

  const ringColor = lockCount > 0
    ? LOCK_COLORS[Math.min(LOCK_COLORS.length - 1, lockCount - 1)]
    : active
      ? CYAN_BRIGHT
      : CYAN;
  parts.outerMat.color.copy(hdr(ringColor, active ? 1.55 : 1.2));
  parts.outerMat.opacity = active ? 0.96 : 0.78;

  for (let i = 0; i < parts.pips.length; i += 1) {
    const lit = i < lockCount;
    const pip = parts.pips[i];
    if (lit) {
      pip.mat.color.copy(hdr(LOCK_COLORS[i], 1.7));
      pip.mat.opacity = 1.0;
      pip.mesh.scale.setScalar(1.3);
    } else {
      pip.mat.color.copy(CYAN).multiplyScalar(0.28);
      pip.mat.opacity = active ? 0.45 : 0.22;
      pip.mesh.scale.setScalar(0.85);
    }
  }
}

export function installVisualEventHandlers(bus: EventBus, _scene: Scene, feel: CameraFeelRig) {
  const unsubs: Array<() => void> = [];

  unsubs.push(
    bus.on('runstart', () => {
      resetEffects();
      enemyRecords.clear({ dispose: true, pending: true });
      projectileRecords.clear({ pending: true });
      env?.reset();
      feel.restore();
      smoothedBank = 0;
      victoryStartPos = null;
      victoryStartLook = null;
      goldFlashUniform.value = 0;
      cyanFlashUniform.value = 0.28; // catapult launch flash
      damageFlashUniform.value = 0;
      feel.kickFov(9.0, { decay: 2.2 });
      feel.shake(0.55, CAMERA_SHAKE_OPTS);
    }),

    bus.on('spawn', ({ enemyId, kind, worldPosition }) => {
      const rec = enemyRecords.claim(enemyId, kind);
      if (rec && !rec.isSetPiece && kind !== 'letter' && kind !== 'pdBolt') {
        spawnShockRing(worldPosition, MOLTEN_ORANGE, 0.4, 3.2, 0.26);
      }
    }),

    bus.on('lock', ({ lockCount, worldPosition }) => {
      const col = LOCK_COLORS[Math.min(LOCK_COLORS.length - 1, Math.max(0, lockCount - 1))];
      spawnShockRing(worldPosition, col, 0.8, 3.6, 0.25);
      feel.kickFov(0.45, { decay: 9 });
    }),

    bus.on('unlock', ({ worldPosition }) => {
      spawnShockRing(worldPosition, CYAN, 1.4, 0.4, 0.18);
    }),

    bus.on('fire', ({ projectileId, volleySize, worldPosition }) => {
      projectileRecords.claim(projectileId);
      if (volleySize >= 4) {
        feel.kickFov(1.6, { decay: 6.5 });
        feel.shake(0.18, CAMERA_SHAKE_OPTS);
      }
      spawnShockRing(worldPosition, CYAN_BRIGHT, 0.3, 1.6, 0.16);
    }),

    bus.on('hit', ({ enemyId, projectileId, worldPosition, lethal }) => {
      projectileRecords.delete(projectileId);
      const rec = enemyRecords.get(enemyId);
      if (!lethal && rec) {
        pulseHostileDamaged(rec.mesh);
        if (rec.kind === 'shieldGen') {
          env?.pulseShieldHit();
          spawnExplosion(worldPosition, CRIMSON, 1.35, 6);
        } else {
          spawnExplosion(worldPosition, MOLTEN_GOLD, 1.15, 6);
        }
        feel.shake(0.24, CAMERA_SHAKE_OPTS);
      }
    }),

    bus.on('stage', ({ worldPosition }) => {
      spawnExplosion(worldPosition, MOLTEN_GOLD, 2.8, 12);
      goldFlashUniform.value = Math.max(goldFlashUniform.value, 0.42);
      feel.kickFov(5.0, { decay: 3.0 });
      feel.shake(0.75, CAMERA_SHAKE_OPTS);
    }),

    bus.on('kill', ({ enemyId, worldPosition }) => {
      const rec = enemyRecords.get(enemyId);
      const kind = rec?.kind ?? 'dart';
      enemyRecords.delete(enemyId, { dispose: true });

      if (kind === 'powerCore') {
        spawnExplosion(worldPosition, MOLTEN_GOLD, 3.4, 12);
        goldFlashUniform.value = Math.max(goldFlashUniform.value, 0.52);
        feel.kickFov(5.5, { decay: 2.8 });
        feel.shake(0.85, CAMERA_SHAKE_OPTS);
      } else if (kind === 'shieldGen') {
        env?.pulseShieldHit();
        spawnExplosion(worldPosition, CRIMSON, 2.6, 10);
        goldFlashUniform.value = Math.max(goldFlashUniform.value, 0.3);
        feel.shake(0.55, CAMERA_SHAKE_OPTS);
      } else if (kind === 'turret') {
        spawnExplosion(worldPosition, MOLTEN_ORANGE, 2.0, 9);
        feel.shake(0.35, CAMERA_SHAKE_OPTS);
      } else if (kind === 'bomber') {
        spawnExplosion(worldPosition, MOLTEN_GOLD, 1.8, 9);
        feel.shake(0.32, CAMERA_SHAKE_OPTS);
      } else if (kind === 'pdBolt') {
        spawnExplosion(worldPosition, CYAN_BRIGHT, 0.95, 5);
      } else if (kind === 'letter') {
        spawnExplosion(worldPosition, CYAN, 1.4, 8);
      } else {
        spawnExplosion(worldPosition, MOLTEN_ORANGE, 1.3, 7);
        feel.shake(0.14, CAMERA_SHAKE_OPTS);
      }
    }),

    bus.on('miss', ({ enemyId, worldPosition }) => {
      enemyRecords.delete(enemyId, { dispose: true });
      spawnShockRing(worldPosition, CRIMSON, 1.2, 2.8, 0.2);
    }),

    bus.on('reject', ({ enemyIds }) => {
      for (const id of enemyIds) {
        const rec = enemyRecords.get(id);
        if (rec) spawnShockRing(rec.mesh.position, DENY_CRIMSON, 0.8, 3.6, 0.3);
      }
      damageFlashUniform.value = Math.max(damageFlashUniform.value, 0.25);
      feel.shake(0.32, CAMERA_SHAKE_OPTS);
    }),

    bus.on('playerhit', () => {
      damageFlashUniform.value = 0.72;
      feel.kickFov(-6.0, { decay: 4.0 });
      feel.shake(1.1, CAMERA_SHAKE_OPTS);
    }),

    bus.on('beat', ({ beatNumber, isDownbeat }) => {
      if (!isRunning) return;
      const bar6 = BROADSIDE_TIME.bar(6);
      const bar11 = BROADSIDE_TIME.bar(11);
      // During Act II Friendly Broadside Flank Run, light off overhead broadside salvos on beats!
      if (currentRunTime >= bar6 - 0.1 && currentRunTime < bar11 && (isDownbeat || beatNumber % 4 === 2)) {
        env?.triggerBroadsideSalvo(beatNumber);
        if (isDownbeat) {
          cyanFlashUniform.value = Math.max(cyanFlashUniform.value, 0.2);
          feel.shake(0.32, CAMERA_SHAKE_OPTS);
        }
      }
    }),

    bus.on('bossphase', ({ phase }) => {
      if (phase === 'exposed') {
        goldFlashUniform.value = 0.58;
        feel.kickFov(6.5, { decay: 2.2 });
        feel.shake(0.95, CAMERA_SHAKE_OPTS);
      } else if (phase === 'destroyed') {
        goldFlashUniform.value = 0.88;
        feel.kickFov(10.0, { decay: 1.4 });
        feel.shake(1.4, CAMERA_SHAKE_OPTS);
      }
    }),
  );

  return () => {
    for (const u of unsubs) u();
  };
}

// ---- Attract Camera & Dynamic Fighter / Victory Pull-Out Camera -------------

const tmpLookAt = new Vector3();
const tmpPullPos = new Vector3();
const tmpPullLook = new Vector3();

export function updateBroadsideAttractCamera(
  camera: PerspectiveCamera,
  modeTime: number,
) {
  // Positioned right on your own flagship's flight deck (UNS Aegis), looking down the
  // glowing cyan catapult lane toward the distant cruisers & magenta-and-gold nebula!
  camera.position.set(
    Math.sin(modeTime * 0.42) * 1.1,
    1.8 + Math.cos(modeTime * 0.55) * 0.35,
    15 + Math.sin(modeTime * 0.3) * 0.6,
  );
  tmpLookAt.set(
    Math.sin(modeTime * 0.35) * 2.2,
    2.4 + Math.cos(modeTime * 0.4) * 0.5,
    -180,
  );
  camera.lookAt(tmpLookAt);
}

export function updateBroadsideCameraEffects(
  dt: number,
  camera: PerspectiveCamera,
  runTime: number,
  runProgress: number,
  feel: CameraFeelRig,
) {
  const state = getBroadsideState();
  const bar = BROADSIDE_TIME.bar;

  // VICTORY PULL-OUT CAMERA:
  // When the final flagship power core blows, smoothly pull out past the breaking
  // flagship and both fleets until the entire battle is in frame against the nebula!
  if (state.flagshipDestroyed && state.flagshipDestroyedAt >= 0) {
    if (!victoryStartPos || !victoryStartLook) {
      victoryStartPos = camera.position.clone();
      const dir = new Vector3();
      camera.getWorldDirection(dir);
      victoryStartLook = camera.position.clone().addScaledVector(dir, 140);
    }

    const vicAge = Math.max(0, runTime - state.flagshipDestroyedAt);
    // Smooth 2-stage pull-out over ~5.5 seconds:
    // 0..1.4s: sweep up and past the cracking flagship bow, swinging view onto the splitting hull
    // 1.4..5.5s: pull far back & upward past both fleets so the entire engagement fills the frame!
    const t1 = MathUtils.smoothstep(Math.min(1, vicAge / 1.6), 0, 1);
    const t2 = MathUtils.smoothstep(Math.min(1, Math.max(0, vicAge - 0.8) / 4.8), 0, 1);

    const midPos = new Vector3(48, 76, -1420);
    const grandPos = new Vector3(295, 205, -880);

    tmpPullPos.copy(victoryStartPos).lerp(midPos, t1).lerp(grandPos, t2);
    // Look smoothly from the exploding flagship toward the grand center of both fleets + nebula
    const flagshipCenter = ENEMY_FLAGSHIP_CENTER.clone().add(new Vector3(0, 6, 0));
    const battleCenter = new Vector3(-20, 12, -1580);
    tmpPullLook.copy(victoryStartLook).lerp(flagshipCenter, Math.min(1, t1 * 1.15)).lerp(battleCenter, t2 * 0.65);

    camera.position.copy(tmpPullPos);
    camera.lookAt(tmpPullLook);

    feel.setFovOffset(MathUtils.lerp(4, 10, t2), { response: 3.5 });
    feel.update(dt, { shake: CAMERA_SHAKE_OPTS });
    return;
  }

  // Normal combat flight: dynamic fighter banking + authored corkscrew & set-piece leans!
  const fNow = sampleRailFrame(referenceRail, runProgress);
  const fAhead = sampleRailFrame(referenceRail, Math.min(1, runProgress + 0.014));
  const turnLat = fAhead.tangent.clone().sub(fNow.tangent).dot(fNow.right);
  let targetBank = MathUtils.clamp(-turnLat * 3.4, -0.52, 0.52);

  // Act II: slight crisp wing-dip under the friendly cruiser broadside
  if (runTime >= bar(6) && runTime < bar(11)) {
    targetBank -= 0.16;
  }
  // Act IIIa: Eye of the Battle — calm wings level
  if (runTime >= bar(11) && runTime < bar(13)) {
    targetBank *= 0.35;
  }
  // Act IIIb: Enemy Warship Belly Run — aggressive banked weave under the warship's keel
  if (runTime >= bar(13) && runTime < bar(18)) {
    targetBank += Math.sin((runTime - bar(13)) * 1.15) * 0.32;
  }
  // Act V: High-G turnaround bank around Iron Sovereign's stern
  if (runTime >= bar(21, 2) && runTime < bar(24, 2)) {
    targetBank = MathUtils.clamp(targetBank - 0.36, -0.68, 0.68);
  }
  // Act VI: Trench dive — lock wings crisp & level between the trench walls
  if (runTime >= bar(24, 2) && runTime < bar(28, 2)) {
    targetBank *= 0.25;
  }

  const bankAlpha = dt <= 0 ? 1 : 1 - Math.exp(-6.5 * dt);
  smoothedBank += (targetBank - smoothedBank) * bankAlpha;

  // Thrilling 360-degree fighter corkscrew through the crossfire gap (bars 3.25 .. 4.85)!
  let corkscrewRoll = 0;
  const corkStart = bar(3, 1);
  const corkEnd = bar(4, 3.4);
  if (runTime >= corkStart && runTime <= corkEnd) {
    const u = MathUtils.smoothstep((runTime - corkStart) / (corkEnd - corkStart), 0, 1);
    corkscrewRoll = u * Math.PI * 2;
  }

  camera.rotateZ(smoothedBank + corkscrewRoll);

  // Authored speed-driven FOV feel
  const speed = speedFactorAt(runTime);
  const eyeBreath = runTime >= bar(11) && runTime < bar(13) ? -4.0 : 0;
  const trenchPush = runTime >= bar(24, 2) && runTime < bar(28, 2) ? 6.5 : 0;
  feel.setFovOffset((speed - 1.0) * 11 + eyeBreath + trenchPush, { response: 5.0 });
  feel.update(dt, { shake: CAMERA_SHAKE_OPTS });
}

export function updateVisuals(
  dt: number,
  context: {
    scene: Scene;
    camera: PerspectiveCamera;
    elapsed: number;
    runTime: number;
    running: boolean;
  },
) {
  elapsedNow = context.elapsed;
  currentRunTime = context.runTime;
  isRunning = context.running;

  // Decay screen-space post flashes
  goldFlashUniform.value = Math.max(0, goldFlashUniform.value - dt * 1.45);
  cyanFlashUniform.value = Math.max(0, cyanFlashUniform.value - dt * 2.2);
  damageFlashUniform.value = Math.max(0, damageFlashUniform.value - dt * 2.6);

  // Update environment (nebula, fleet battle, broadsides, flagship breakup, speed dust)
  env?.update(dt, context.elapsed, context.runTime, context.running, context.camera.position);

  // Update active enemy pop-in, lock brackets facing camera, and denial decay
  for (const rec of enemyRecords.values()) {
    const mats = rec.mesh.userData.enemyMaterials as EnemyMaterials | undefined;
    const baseScale = mats?.baseScale ?? 1.0;

    if (!rec.isSetPiece && rec.kind !== 'letter') {
      const pop = MathUtils.clamp((elapsedNow - rec.bornAt) / 0.22, 0, 1);
      const ease = 1 - (1 - pop) ** 3;
      rec.mesh.scale.setScalar(Math.max(0.01, baseScale * ease));
    } else if (rec.isSetPiece) {
      rec.mesh.scale.setScalar(baseScale);
    }

    if (rec.lockBracket) {
      rec.lockBracket.quaternion.copy(context.camera.quaternion);
      rec.lockBracket.rotateZ(elapsedNow * 3.2);
    }

    if (mats && mats.deniedTimer > 0) {
      mats.deniedTimer = Math.max(0, mats.deniedTimer - dt);
      if (mats.deniedTimer === 0) setHostileLocked(rec.mesh, rec.lockBracket !== null);
    }

    const letterMats = rec.mesh.userData.letterMaterials as LetterMaterials | undefined;
    if (letterMats && letterMats.deniedUntil > 0) {
      letterMats.deniedUntil = Math.max(0, letterMats.deniedUntil - dt);
      if (letterMats.deniedUntil === 0) setLetterLocked(rec.mesh, rec.lockBracket !== null);
    }
  }

  // Drop sleek cyan trails behind player homing projectiles
  for (const proj of projectileRecords.values()) {
    proj.trailTimer += dt;
    if (proj.trailTimer >= 0.025) {
      proj.trailTimer = 0;
      spawnProjectileTrail(proj.mesh.position, proj.mesh.quaternion, CYAN);
    }
  }

  updateEffects(dt);
}

export function disposeVisuals() {
  resetEffects();
  enemyRecords.clear({ dispose: true, pending: true });
  projectileRecords.clear({ pending: true });
  env?.dispose();
  env = null;
}
