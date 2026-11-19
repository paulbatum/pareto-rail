import { MathUtils, Vector3 } from 'three';
import type { LockOnEnemy } from '../../engine/lock-on-runner';
import type { EventBus } from '../../events';
import type { StrandlineRunState } from './state';
import type {
  StrandlineEnemyKind,
  StrandlineSpawnData,
  StrandlineSpawnEntry,
  StrandlineUpdate,
} from './gameplay';

export type BossSpawnData =
  | { role: 'parent' }
  | {
    role: 'broodling';
    brood: 1 | 2 | 3;
    index: number;
    count: number;
    spitsSpore: boolean;
  };

type StrandlineEnemy = LockOnEnemy<StrandlineEnemyKind, StrandlineSpawnData>;

const BROOD_CONFIGS: readonly {
  brood: 1 | 2 | 3;
  count: number;
  lifeSeconds: number;
  radiusX: number;
  radiusY: number;
  orbitSpeed: number;
  sporeIndices: readonly number[];
}[] = [
  { brood: 1, count: 4, lifeSeconds: 4.6, radiusX: 9.8, radiusY: 5.4, orbitSpeed: 0.72, sporeIndices: [1] },
  { brood: 2, count: 5, lifeSeconds: 4.8, radiusX: 10.6, radiusY: 5.9, orbitSpeed: -0.82, sporeIndices: [1, 3] },
  { brood: 3, count: 6, lifeSeconds: 5.0, radiusX: 11.4, radiusY: 6.4, orbitSpeed: 0.9, sporeIndices: [0, 3] },
];

const BROOD_GAP_SECONDS = 0.78;
const INITIAL_BROOD_DELAY = 0.65;
const PARENT_STAGE_HP = 6;
const PARENT_TOTAL_HP = PARENT_STAGE_HP * 2;

export function createStrandlineBoss(
  bus: EventBus,
  state: StrandlineRunState,
  fireSpore: (context: StrandlineUpdate, from: Vector3) => void,
  onWebbingDieback: (tierRemoved: number, remaining: number, position: Vector3) => void,
) {
  let parentId = -1;
  let parentEntry: StrandlineSpawnEntry | undefined;
  let parentSpawnTime = -1;
  let nextBroodIndex = 0; // 0 -> Brood 1, 1 -> Brood 2, 2 -> Brood 3
  let nextBroodReadyAt = Infinity;
  let activeBroodIds = new Set<number>();
  let broodPositions = new Map<number, Vector3>();
  let currentBroodNum = 0;

  function reset() {
    parentId = -1;
    parentSpawnTime = -1;
    nextBroodIndex = 0;
    nextBroodReadyAt = Infinity;
    activeBroodIds.clear();
    broodPositions.clear();
    currentBroodNum = 0;
    if (parentEntry) parentEntry.lockable = false;
  }

  bus.on('runstart', reset);

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'parent-core') {
      parentId = enemyId;
      state.bossActive = true;
      state.webbingTiersRemaining = 3;
      state.activeBrood = 0;
      state.bossExposed = false;
      state.bossDamageRatio = 0;
      state.bossDestroyed = false;
      state.bossDestroyedAt = -1;
      bus.emit('bossphase', { phase: 'summoned' });
    } else if (kind === 'broodling') {
      activeBroodIds.add(enemyId);
    }
  });

  bus.on('hit', ({ enemyId, hitPointsRemaining, lethal }) => {
    if (enemyId !== parentId) return;
    if (lethal) {
      state.bossDamageRatio = 1;
    } else {
      state.bossDamageRatio = MathUtils.clamp(
        1 - hitPointsRemaining / PARENT_TOTAL_HP,
        0,
        1,
      );
    }
  });

  function resolveBroodMemberGone(enemyId: number, killed: boolean, runTimeHint?: number) {
    if (!activeBroodIds.delete(enemyId)) return;
    broodPositions.delete(enemyId);
    if (killed) {
      state.vitality = Math.min(1, state.vitality + 0.025);
    }
    if (activeBroodIds.size > 0 || currentBroodNum === 0) return;

    // The entire brood feeding this webbing tier is gone -> webbing dies back!
    const tierRemoved = state.webbingTiersRemaining;
    if (tierRemoved > 0) {
      state.webbingTiersRemaining = Math.max(0, state.webbingTiersRemaining - 1);
      state.webbingCleared += 1;
      state.vitality = Math.min(1, state.vitality + 0.09);
      onWebbingDieback(tierRemoved, state.webbingTiersRemaining, state.crownPosition.clone());
    }

    currentBroodNum = 0;
    if (state.webbingTiersRemaining > 0) {
      // Schedule next brood shortly after a brief visual breath for the die-back.
      nextBroodReadyAt = (runTimeHint ?? lastRunTime) + BROOD_GAP_SECONDS;
    } else if (!state.bossExposed && parentEntry) {
      state.bossExposed = true;
      parentEntry.lockable = true;
      bus.emit('bossphase', { phase: 'exposed' });
    }
  }

  let lastRunTime = 0;

  bus.on('kill', ({ enemyId }) => {
    resolveBroodMemberGone(enemyId, true);
    if (enemyId === parentId && !state.bossDestroyed) {
      state.bossDestroyed = true;
      state.bossDestroyedAt = lastRunTime;
      state.bossDamageRatio = 1;
      state.vitality = 1;
      state.webbingTiersRemaining = 0;
      bus.emit('bossphase', { phase: 'destroyed' });
    }
  });

  bus.on('miss', ({ enemyId }) => {
    resolveBroodMemberGone(enemyId, false);
  });

  function entries(bossTime: number): StrandlineSpawnEntry[] {
    const core: StrandlineSpawnEntry = {
      time: bossTime,
      kind: 'parent-core',
      hitStages: [PARENT_STAGE_HP, PARENT_STAGE_HP],
      lockable: false,
      data: { role: 'parent' },
    };
    parentEntry = core;
    return [core];
  }

  function spawnNextBrood(context: StrandlineUpdate) {
    const config = BROOD_CONFIGS[nextBroodIndex];
    if (!config) return;
    nextBroodIndex += 1;
    currentBroodNum = config.brood;
    state.activeBrood = config.brood;
    nextBroodReadyAt = Infinity;

    for (let i = 0; i < config.count; i += 1) {
      context.spawnEnemy({
        time: context.runTime,
        kind: 'broodling',
        data: {
          role: 'broodling',
          brood: config.brood,
          index: i,
          count: config.count,
          spitsSpore: config.sporeIndices.includes(i),
        },
      });
    }
  }

  function updateParentCore(context: StrandlineUpdate) {
    const { enemy, runTime, age, camera } = context;
    lastRunTime = runTime;

    if (parentSpawnTime < 0) {
      parentSpawnTime = runTime;
      nextBroodReadyAt = runTime + INITIAL_BROOD_DELAY;
    }

    // Pump out successive broods as previous webbing tiers die back.
    if (
      !state.bossExposed
      && !state.bossDestroyed
      && activeBroodIds.size === 0
      && nextBroodIndex < BROOD_CONFIGS.length
      && runTime >= nextBroodReadyAt
    ) {
      spawnNextBrood(context);
    }

    // Position dug directly into the crown nexus of the jellyfish bell, with
    // defensive writhing once its webbing is stripped away.
    const exposedFactor = state.bossExposed ? 1 : 0;
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    const forward = new Vector3();
    camera.getWorldDirection(forward);

    // Keep the parent anchored right on the crown, gently writhing when bare.
    const writheX = exposedFactor * (Math.sin(runTime * 3.1) * 1.45 + Math.sin(runTime * 5.3) * 0.55);
    const writheY = exposedFactor * (Math.cos(runTime * 2.7) * 0.95);
    enemy.mesh.position
      .copy(state.crownPosition)
      .addScaledVector(right, writheX)
      .addScaledVector(up, writheY);

    // Orient toward the camera so its maw & root plates read boldly.
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(Math.sin(runTime * (state.bossExposed ? 2.4 : 0.9)) * 0.28);

    // Publish live boss visual flags on mesh.userData for the renderer leaf.
    enemy.mesh.userData.exposed = state.bossExposed;
    enemy.mesh.userData.webbingTiers = state.webbingTiersRemaining;
    enemy.mesh.userData.damageRatio = state.bossDamageRatio;
    enemy.mesh.userData.stageIndex = enemy.hitStageIndex;
    enemy.mesh.userData.age = age;

    // While exposed, the panicked parent occasionally spits twin defense spores.
    if (state.bossExposed && !state.bossDestroyed) {
      const fireState = context.enemyState(() => ({ nextAt: runTime + 1.55 }));
      if (runTime >= fireState.nextAt) {
        fireState.nextAt = runTime + 2.55;
        fireSpore(context, enemy.mesh.position.clone().addScaledVector(right, 2.4));
        fireSpore(context, enemy.mesh.position.clone().addScaledVector(right, -2.4));
      }
    }

    return false;
  }

  function updateBroodling(
    context: StrandlineUpdate,
    data: Extract<BossSpawnData, { role: 'broodling' }>,
  ) {
    const { enemy, runTime, age, camera } = context;
    lastRunTime = runTime;
    const config = BROOD_CONFIGS[data.brood - 1] ?? BROOD_CONFIGS[0];

    // If the parent already died, clean up stray broodlings.
    if (state.bossDestroyed) return true;

    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    const forward = new Vector3();
    camera.getWorldDirection(forward);

    // Smooth radial eruption out of the crown webbing into a wide full-viewport ring.
    const emerge = 1 - Math.exp(-age * 3.8);
    const baseAngle = (data.index / data.count) * Math.PI * 2 + data.brood * 0.62;
    const angle = baseAngle + age * config.orbitSpeed;
    const weave = 1 + Math.sin(age * 3.1 + data.index * 1.4) * 0.14;

    // Sit ~8.5m in front of the crown (around ~33m from camera) so the brood
    // swarms boldly across the foreground in front of the glowing webbed crown!
    const offsetX = Math.cos(angle) * config.radiusX * emerge * weave;
    const offsetY = Math.sin(angle) * config.radiusY * emerge * weave + Math.sin(age * 2.2 + data.index) * 0.85;
    const forwardPull = -8.5 - Math.sin(age * 1.9 + data.index) * 1.6;

    enemy.mesh.position
      .copy(state.crownPosition)
      .addScaledVector(right, offsetX)
      .addScaledVector(up, offsetY)
      .addScaledVector(forward, forwardPull);

    broodPositions.set(enemy.id, enemy.mesh.position.clone());

    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(angle + Math.PI * 0.5 + Math.sin(runTime * 6 + data.index) * 0.18);
    enemy.mesh.userData.animPhase = runTime * 7.5 + data.index * 1.3;

    // Designated broodlings spit one interceptable spore mid-flight.
    if (data.spitsSpore) {
      const fire = context.enemyState(() => ({ fired: false }));
      if (!fire.fired && age >= 1.35 + data.index * 0.18) {
        fire.fired = true;
        fireSpore(context, enemy.mesh.position);
      }
    }

    return age >= config.lifeSeconds;
  }

  function update(context: StrandlineUpdate, data: BossSpawnData) {
    if (data.role === 'parent') return updateParentCore(context);
    return updateBroodling(context, data);
  }

  function validateRelease(enemies: StrandlineEnemy[]): boolean | StrandlineEnemy[] {
    if (state.webbingTiersRemaining <= 0) return true;
    const blocked = enemies.filter((enemy) => enemy.kind === 'parent-core');
    if (blocked.length === 0) return true;

    bus.emit('shielded', {
      shields: [...activeBroodIds].map((id) => ({
        enemyId: id,
        worldPosition: broodPositions.get(id)?.clone() ?? state.crownPosition.clone(),
      })),
      blockedEnemyIds: blocked.map((enemy) => enemy.id),
    });
    return enemies.filter((enemy) => enemy.kind !== 'parent-core');
  }

  function summary() {
    if (!state.bossActive) return undefined;
    return state.bossDestroyed
      ? 'Parent organism torn loose — jelly freed'
      : `Parent organism survived (${state.webbingCleared}/3 webbing tiers stripped)`;
  }

  return { entries, update, validateRelease, summary };
}
