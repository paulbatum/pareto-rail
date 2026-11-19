import { MathUtils, Vector3 } from 'three';
import { sampleRailFrame } from '../../engine/rail';
import type { EventBus } from '../../events';
import type { SkyhookSpawnData, SkyhookSpawnEntry, SkyhookUpdate } from './gameplay';
import { BOSS_TIME, DOCKING_TIME, SKYHOOK_BPM } from './timing';

const BEAT_SECONDS = 60 / SKYHOOK_BPM;

// Left and right hydraulic clamp pods reaching down-tether ahead of The Derrick's hull.
const CLAMP_SOCKETS: Array<[number, number, number]> = [
  [-9.0, 1.4, 4.6],
  [9.0, 1.4, 4.6],
];

const START_DISTANCE = 50;
const CONTACT_DISTANCE = 9.5;
const RECOIL_DURATION = 1.15;

export type DerrickSnapshot = {
  active: boolean;
  spawned: boolean;
  killed: boolean;
  exposed: boolean;
  toreClimber: boolean;
  distance: number;
  progressToCar: number; // 0 = high up tether, 1 = reached climber car
  stridePhase: number;
  leftClampAlive: boolean;
  rightClampAlive: boolean;
  stageIndex: number;
  damageFraction: number;
  worldPosition: Vector3;
  worldForward: Vector3;
  worldUp: Vector3;
  worldRight: Vector3;
};

type DerrickOptions = {
  coreEntry: SkyhookSpawnEntry;
  spawnBossBolt(context: SkyhookUpdate, origin: Vector3): void;
  onCarTornApart(): void;
};

export function createDerrickEntries(time = BOSS_TIME) {
  const coreEntry: SkyhookSpawnEntry = {
    time,
    kind: 'derrick',
    hitStages: [5, 5, 6],
    lockable: true,
    data: { role: 'derrick' },
  };
  const clamps: SkyhookSpawnEntry[] = [0, 1].map((socket, index) => ({
    time: time + 0.12 + index * 0.1,
    kind: 'clamp',
    hitPoints: 3,
    data: { role: 'clamp', socket },
  }));
  return { coreEntry, timeline: [coreEntry, ...clamps] };
}

export function createDerrick(bus: EventBus, options: DerrickOptions) {
  const state = {
    coreId: -1,
    spawned: false,
    killed: false,
    exposed: false,
    toreClimber: false,
    clampIds: new Map<number, number>(), // enemyId -> socket (0 | 1)
    leftClampAlive: true,
    rightClampAlive: true,
    distance: START_DISTANCE,
    lastRunTime: -1,
    recoilUntil: -1,
    recoilTriggered: false,
    stageIndex: 0,
    totalHp: 16,
    hpRemaining: 16,
    stridePhase: 0,
    worldPosition: new Vector3(),
    worldRight: new Vector3(1, 0, 0),
    worldUp: new Vector3(0, 1, 0),
    worldForward: new Vector3(0, 0, 1),
  };

  bus.on('runstart', () => {
    state.coreId = -1;
    state.spawned = false;
    state.killed = false;
    state.exposed = false;
    state.toreClimber = false;
    state.clampIds.clear();
    state.leftClampAlive = true;
    state.rightClampAlive = true;
    state.distance = START_DISTANCE;
    state.lastRunTime = -1;
    state.recoilUntil = -1;
    state.recoilTriggered = false;
    state.stageIndex = 0;
    state.hpRemaining = state.totalHp;
    state.stridePhase = 0;
    options.coreEntry.lockable = true;
  });

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'derrick') {
      state.coreId = enemyId;
      state.spawned = true;
      bus.emit('bossphase', { phase: 'summoned' });
    } else if (kind === 'clamp') {
      const socket = state.clampIds.size === 0 ? 0 : 1;
      state.clampIds.set(enemyId, socket);
    }
  });

  bus.on('hit', ({ enemyId, hitPointsRemaining, hitStageIndex }) => {
    if (enemyId === state.coreId) {
      state.hpRemaining = hitPointsRemaining;
      state.stageIndex = hitStageIndex;
    }
  });

  const handleClampRemoved = (enemyId: number) => {
    const socket = state.clampIds.get(enemyId);
    if (socket === undefined) return;
    state.clampIds.delete(enemyId);
    if (socket === 0) state.leftClampAlive = false;
    else state.rightClampAlive = false;

    if (state.clampIds.size === 0 && state.spawned && !state.exposed && !state.killed) {
      state.exposed = true;
      bus.emit('bossphase', { phase: 'exposed' });
    }
  };

  bus.on('kill', ({ enemyId }) => {
    handleClampRemoved(enemyId);
    if (enemyId === state.coreId) {
      state.killed = true;
      state.hpRemaining = 0;
      bus.emit('bossphase', { phase: 'destroyed' });
    }
  });

  bus.on('miss', ({ enemyId }) => {
    handleClampRemoved(enemyId);
  });

  bus.on('stage', ({ enemyId }) => {
    if (enemyId !== state.coreId) return;
    state.recoilTriggered = true;
    if (!state.exposed) {
      state.exposed = true;
      bus.emit('bossphase', { phase: 'exposed' });
    }
  });

  function updateCore(context: SkyhookUpdate, _data: Extract<SkyhookSpawnData, { role: 'derrick' }>) {
    const { enemy, runTime, age, runProgress, curve, camera } = context;
    const dt = state.lastRunTime < 0 ? 0 : MathUtils.clamp(runTime - state.lastRunTime, 0, 0.1);
    state.lastRunTime = runTime;

    // Mechanical recoil stagger when Stage 1 armor cowling shears off.
    if (state.recoilTriggered && state.recoilUntil < 0) {
      state.recoilUntil = runTime + RECOIL_DURATION;
      const leftOrigin = state.worldPosition.clone().addScaledVector(state.worldRight, -5.5);
      const rightOrigin = state.worldPosition.clone().addScaledVector(state.worldRight, 5.5);
      options.spawnBossBolt(context, leftOrigin);
      options.spawnBossBolt(context, rightOrigin);
    }

    const recoiling = state.recoilUntil > runTime;

    // Climb hand-over-hand down the tether on the beat.
    // Destroying flanking clamp pods visibly slows its grip and descent!
    state.stridePhase = age / BEAT_SECONDS;
    const stridePulse = 0.55 + 0.9 * Math.pow(Math.abs(Math.sin(state.stridePhase * Math.PI)), 1.6);

    if (recoiling) {
      state.distance = Math.min(START_DISTANCE, state.distance + dt * 4.2);
    } else {
      const clampCount = state.clampIds.size;
      const baseSpeed = clampCount === 2 ? 3.1 : clampCount === 1 ? 2.55 : enemy.hitStageIndex > 0 ? 2.9 : 2.2;
      state.distance = Math.max(CONTACT_DISTANCE, state.distance - dt * baseSpeed * stridePulse);
    }

    const frame = sampleRailFrame(curve, runProgress);
    const sway = Math.sin(state.stridePhase * Math.PI) * (recoiling ? 1.5 : 0.75);
    const progress = MathUtils.clamp((START_DISTANCE - state.distance) / (START_DISTANCE - CONTACT_DISTANCE), 0, 1);
    const climbHeight = MathUtils.lerp(4.4, -0.4, progress);

    state.worldPosition
      .copy(frame.position)
      .addScaledVector(frame.right, sway)
      .addScaledVector(frame.up, climbHeight)
      .addScaledVector(frame.tangent, state.distance);
    state.worldRight.copy(frame.right);
    state.worldUp.copy(frame.up);
    state.worldForward.copy(frame.tangent).negate();

    enemy.mesh.position.copy(state.worldPosition);
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(Math.sin(state.stridePhase * Math.PI) * 0.08);
    enemy.mesh.userData.exposed = state.exposed || enemy.hitStageIndex > 0;
    enemy.mesh.userData.recoiling = recoiling;
    enemy.mesh.userData.stridePhase = state.stridePhase;
    enemy.mesh.userData.leftClampAlive = state.leftClampAlive;
    enemy.mesh.userData.rightClampAlive = state.rightClampAlive;
    enemy.mesh.userData.stageIndex = enemy.hitStageIndex;
    enemy.mesh.userData.proximity = progress;

    // Periodic demolition bolts while climbing down.
    if (age > 2.4 && !recoiling && state.distance > CONTACT_DISTANCE + 4) {
      const boltState = context.enemyState(() => ({ nextAt: age + 2.2, side: 1 }));
      if (age >= boltState.nextAt) {
        boltState.nextAt = age + (enemy.hitStageIndex > 0 ? 2.6 : 3.5);
        boltState.side *= -1;
        const launchPos = state.worldPosition
          .clone()
          .addScaledVector(state.worldRight, boltState.side * 5.2)
          .addScaledVector(state.worldUp, 1.6)
          .addScaledVector(state.worldForward, 2.5);
        options.spawnBossBolt(context, launchPos);
      }
    }

    // Contact! If The Derrick reaches the climber car before dying, it tears the climber apart.
    if (state.distance <= CONTACT_DISTANCE + 0.05) {
      const tearState = context.enemyState(() => ({ nextHitAt: -Infinity }));
      if (runTime >= tearState.nextHitAt) {
        tearState.nextHitAt = runTime + 1.05;
        state.toreClimber = true;
        options.onCarTornApart();
        context.damagePlayer(4);
      }
      if (runTime >= DOCKING_TIME - 0.1) return true;
    }

    return false;
  }

  function updateClamp(context: SkyhookUpdate, data: Extract<SkyhookSpawnData, { role: 'clamp' }>) {
    const { enemy, age, camera, curve, runProgress } = context;
    const [sx, sy, sz] = CLAMP_SOCKETS[data.socket];
    const armPhase = state.stridePhase * Math.PI + data.socket * Math.PI;
    const reachZ = Math.sin(armPhase) * 1.45;
    const reachY = Math.cos(armPhase) * 0.55;

    if (state.killed) {
      // If core died first, detached clamp drifts cleanly forward-sideways so player can finish it!
      const frame = sampleRailFrame(curve, runProgress);
      const drift = context.enemyState(() => ({ bornAt: age }));
      const dtDrift = age - drift.bornAt;
      enemy.mesh.position
        .copy(frame.position)
        .addScaledVector(frame.right, sx * (1 + dtDrift * 0.12))
        .addScaledVector(frame.up, sy - dtDrift * 1.8)
        .addScaledVector(frame.tangent, Math.max(12, state.distance - dtDrift * 6));
      enemy.mesh.lookAt(camera.position);
      enemy.mesh.rotateZ(dtDrift * 2.4);
      return dtDrift > 4.0;
    }

    enemy.mesh.position
      .copy(state.worldPosition)
      .addScaledVector(state.worldRight, sx)
      .addScaledVector(state.worldUp, sy + reachY)
      .addScaledVector(state.worldForward, sz + reachZ);
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.userData.socket = data.socket;
    enemy.mesh.userData.armPhase = armPhase;
    return false;
  }

  function getSnapshot(): DerrickSnapshot {
    return {
      active: state.spawned && !state.killed,
      spawned: state.spawned,
      killed: state.killed,
      exposed: state.exposed,
      toreClimber: state.toreClimber,
      distance: state.distance,
      progressToCar: MathUtils.clamp((START_DISTANCE - state.distance) / (START_DISTANCE - CONTACT_DISTANCE), 0, 1),
      stridePhase: state.stridePhase,
      leftClampAlive: state.leftClampAlive,
      rightClampAlive: state.rightClampAlive,
      stageIndex: state.stageIndex,
      damageFraction: MathUtils.clamp(1 - state.hpRemaining / state.totalHp, 0, 1),
      worldPosition: state.worldPosition,
      worldForward: state.worldForward,
      worldUp: state.worldUp,
      worldRight: state.worldRight,
    };
  }

  function summaryLine() {
    if (!state.spawned) return undefined;
    if (state.killed) return 'The Derrick destroyed — clear ascent to dock';
    if (state.toreClimber) return 'The Derrick tore the climber apart';
    return 'The Derrick remained on the tether';
  }

  return {
    updateCore,
    updateClamp,
    getSnapshot,
    summaryLine,
    isKilled: () => state.killed,
  };
}

export type DerrickBoss = ReturnType<typeof createDerrick>;
