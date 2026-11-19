import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import type {
  LockOnEnemy,
  LockOnEnemyUpdate,
  LockOnRunnerLevel,
  LockOnSpawnEntry,
} from '../../engine/lock-on-runner';
import {
  hostileShotAimPoint,
  shotBehindCamera,
  steerHomingShot,
  updateHostileShotImpact,
  type HostileShotImpactState,
} from '../../engine/hostile-shot';
import { offsetFromRail } from '../../engine/rail';
import { createSpeedProfile } from '../../engine/speed-profile';
import type { EventBus } from '../../events';
import { createStrandlineBoss, type BossSpawnData } from './boss';
import {
  createStrandlineRunState,
  resetStrandlineRunState,
  updateJellyfishAnchors,
  type StrandlineRunState,
} from './state';
import {
  STRANDLINE_BARS,
  STRANDLINE_BPM,
  STRANDLINE_DURATION,
  STRANDLINE_TIME,
} from './timing';

export type StrandlineEnemyKind =
  | 'clinger'
  | 'lasher'
  | 'broodsac'
  | 'spore'
  | 'broodling'
  | 'parent-core';

export type StrandlineSpawnData =
  | {
    role: 'clinger';
    /** Starting latch position on a flanking tentacle (rail-relative). */
    latchX: number;
    latchY: number;
    /** Target defensive sweep position after detaching from the strand. */
    sweepX: number;
    sweepY: number;
    lead: number;
    detachAt: number;
    phase: number;
  }
  | {
    role: 'lasher';
    startX: number;
    startY: number;
    ampX: number;
    ampY: number;
    freq: number;
    lead: number;
    phase: number;
    direction: 1 | -1;
  }
  | {
    role: 'broodsac';
    offsetX: number;
    offsetY: number;
    lead: number;
    phase: number;
    sporeAt: number;
  }
  | {
    role: 'spore';
    origin: Vector3;
    initialVelocity: Vector3;
  }
  | BossSpawnData;

export type StrandlineSpawnEntry = LockOnSpawnEntry<StrandlineEnemyKind, StrandlineSpawnData>;
export type StrandlineUpdate = LockOnEnemyUpdate<StrandlineEnemyKind, StrandlineSpawnData>;
export type StrandlineEnemy = LockOnEnemy<StrandlineEnemyKind, StrandlineSpawnData>;

const T = STRANDLINE_TIME;
const at = (bar: number, beat = 0, step = 0) => T.bar(bar, beat) + step * T.stepSeconds;

// Rail winds through trailing tentacles (u=0..0.17), swings wide into sunlit
// open water to frame the bell like a green moon (u=0.17..0.41), banks back
// into the dense upper strand forest (u=0.41..0.72), and cradles smoothly
// beneath the crown nexus at ~34m distance (u=0.72..1.00).
export const STRANDLINE_RAIL_CONTROL_POINTS: readonly Vector3[] = [
  new Vector3(0, 2, 0),
  new Vector3(-9, 6, -26),
  new Vector3(12, 12, -50),
  new Vector3(42, 23, -74),
  new Vector3(48, 32, -102),
  new Vector3(24, 38, -136),
  new Vector3(-2, 35, -160),
  new Vector3(-16, 39, -177),
  new Vector3(5, 42, -190),
  new Vector3(0, 44, -200),
  new Vector3(0.4, 45, -207),
  new Vector3(-0.4, 45, -214),
  new Vector3(0, 46, -220),
];

export function createStrandlineRail() {
  return new CatmullRomCurve3(
    STRANDLINE_RAIL_CONTROL_POINTS.map((p) => p.clone()),
    false,
    'catmullrom',
    0.5,
  );
}

// Variable swimming pace: slow and buoyant at start, wide gliding sweep around
// the bell, exhilarating dive back through the strands, deliberate cradle at the
// crown, and serene drift at the close.
export const STRANDLINE_SPEED_PROFILE = createSpeedProfile(
  [
    [0, 0.78],
    [T.bar(STRANDLINE_BARS.wideSwing), 0.92],
    [T.bar(STRANDLINE_BARS.greenMoon), 1.14],
    [T.bar(STRANDLINE_BARS.diveBack), 1.18],
    [T.bar(STRANDLINE_BARS.awakening), 1.24],
    [T.bar(13.2), 0.95],
    [T.bar(STRANDLINE_BARS.crownBoss), 0.56],
    [T.bar(STRANDLINE_BARS.finale), 0.46],
    [STRANDLINE_DURATION, 0.38],
  ],
  STRANDLINE_DURATION,
);

type SporeState = {
  position: Vector3;
  velocity: Vector3;
  lastRunTime: number;
  impact: HostileShotImpactState;
  damaged: boolean;
};

const SPORE_STEER = {
  baseSpeed: 11.5,
  maxSpeed: 18.0,
  accel: 2.8,
  turnRate: 3.4,
};

const SPORE_IMPACT = {
  hitDistance: 2.5,
  impactBrake: 0.38,
  damageDistance: 0.72,
};

export function createStrandlineGameplay(
  bus: EventBus,
  state: StrandlineRunState = createStrandlineRunState(),
  onWebbingDieback: (tierRemoved: number, remaining: number, position: Vector3) => void = () => {},
): LockOnRunnerLevel<StrandlineEnemyKind, StrandlineSpawnData> {
  let cleanFullVolleys = 0;

  function fireSpore(context: StrandlineUpdate, from: Vector3) {
    const forward = new Vector3();
    context.camera.getWorldDirection(forward);
    const toCamera = context.camera.position.clone().sub(from).normalize();
    const initialVelocity = toCamera.multiplyScalar(SPORE_STEER.baseSpeed * 0.85);
    context.spawnEnemy({
      time: context.runTime,
      kind: 'spore',
      countsTowardTotal: false,
      data: {
        role: 'spore',
        origin: from.clone(),
        initialVelocity,
      },
    });
  }

  const boss = createStrandlineBoss(bus, state, fireSpore, onWebbingDieback);

  const enemyKindById = new Map<number, StrandlineEnemyKind>();

  bus.on('runstart', () => {
    resetStrandlineRunState(state);
    enemyKindById.clear();
    cleanFullVolleys = 0;
  });

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind !== 'letter') {
      enemyKindById.set(enemyId, kind as StrandlineEnemyKind);
    }
  });

  bus.on('kill', ({ enemyId }) => {
    const kind = enemyKindById.get(enemyId);
    enemyKindById.delete(enemyId);
    if (!kind) return;
    if (kind === 'spore') {
      state.sporesIntercepted += 1;
    } else {
      state.parasitesCleared += 1;
      // Clearing parasites steadily restores the jellyfish's green-gold bioluminescence.
      const boost = kind === 'broodsac' ? 0.024 : kind === 'parent-core' ? 0.25 : 0.012;
      state.vitality = Math.min(1, state.vitality + boost);
    }
  });

  bus.on('miss', ({ enemyId }) => {
    enemyKindById.delete(enemyId);
  });

  const spawnTimeline = buildSpawnTimeline(boss.entries(T.bar(STRANDLINE_BARS.crownBoss)));

  function updateClinger(
    context: StrandlineUpdate,
    data: Extract<StrandlineSpawnData, { role: 'clinger' }>,
  ) {
    const { enemy, age, runTime, curve, camera } = context;
    const anchorU = context.railAnchor(data.lead);
    const detachT = MathUtils.clamp((age - data.detachAt) / 1.35, 0, 1);
    const easedDetach = detachT * detachT * (3 - 2 * detachT);

    // Subtle clinging shiver while latched onto the strand, then sweeping arc inward.
    const shiver = detachT <= 0 ? Math.sin(runTime * 18 + data.phase) * 0.16 : 0;
    const arcLift = Math.sin(easedDetach * Math.PI) * 1.4;
    const x = MathUtils.lerp(data.latchX, data.sweepX, easedDetach) + shiver;
    const y = MathUtils.lerp(data.latchY, data.sweepY, easedDetach) + arcLift;
    const z = Math.sin(easedDetach * Math.PI) * 1.6;

    enemy.mesh.position.copy(offsetFromRail(curve, anchorU, new Vector3(x, y, z)));
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(Math.sin(runTime * 3.8 + data.phase) * 0.24 + easedDetach * Math.sign(data.sweepX - data.latchX) * 0.35);
    enemy.mesh.userData.detached = detachT > 0.05;
    enemy.mesh.userData.animPhase = runTime * 6 + data.phase;

    return age >= data.lead + 0.35;
  }

  function updateLasher(
    context: StrandlineUpdate,
    data: Extract<StrandlineSpawnData, { role: 'lasher' }>,
  ) {
    const { enemy, age, runTime, curve, camera } = context;
    const anchorU = context.railAnchor(data.lead);
    const t = age * data.freq + data.phase;

    // Sweeping figure-8 / sinusoidal ribbon across the full width & height.
    const x = data.startX + Math.sin(t) * data.ampX * data.direction;
    const y = data.startY + Math.sin(t * 2 + 0.5) * data.ampY;
    const z = Math.cos(t) * 2.1;

    enemy.mesh.position.copy(offsetFromRail(curve, anchorU, new Vector3(x, y, z)));
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(Math.cos(t) * 0.45 * data.direction);
    enemy.mesh.userData.animPhase = runTime * 7.2 + data.phase;

    return age >= data.lead + 0.35;
  }

  function updateBroodsac(
    context: StrandlineUpdate,
    data: Extract<StrandlineSpawnData, { role: 'broodsac' }>,
  ) {
    const { enemy, age, runTime, curve, camera } = context;
    const anchorU = context.railAnchor(data.lead);

    // Heaving, pulsing cyst riding the upper/flanking canopy.
    const swell = Math.sin(runTime * 4.4 + data.phase);
    const x = data.offsetX + Math.sin(age * 0.9 + data.phase) * 1.4;
    const y = data.offsetY + Math.cos(age * 1.1 + data.phase) * 1.1;
    enemy.mesh.position.copy(offsetFromRail(curve, anchorU, new Vector3(x, y, 0)));
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(runTime * 0.55 + data.phase);
    enemy.mesh.userData.animPhase = runTime * 5 + data.phase;
    enemy.mesh.userData.damaged = enemy.hitPointsRemaining < 2;
    enemy.mesh.userData.swell = swell;

    const fireState = context.enemyState(() => ({ fired: false }));
    if (!fireState.fired && age >= data.sporeAt) {
      fireState.fired = true;
      fireSpore(context, enemy.mesh.position);
    }

    return age >= data.lead + 0.4;
  }

  function updateSpore(
    context: StrandlineUpdate,
    data: Extract<StrandlineSpawnData, { role: 'spore' }>,
  ) {
    const { enemy, age, runTime, camera } = context;
    const sporeState = context.enemyState<SporeState>(() => ({
      position: data.origin.clone(),
      velocity: data.initialVelocity.clone(),
      lastRunTime: runTime,
      impact: {},
      damaged: false,
    }));

    const dt = Math.min(0.05, Math.max(0, runTime - sporeState.lastRunTime));
    sporeState.lastRunTime = runTime;

    const impactResult = updateHostileShotImpact({
      age,
      camera,
      position: sporeState.position,
      velocity: sporeState.velocity,
      state: sporeState.impact,
      config: SPORE_IMPACT,
    });

    if (impactResult.phase === 'approach') {
      const aim = hostileShotAimPoint(camera, sporeState.position, SPORE_IMPACT.hitDistance);
      steerHomingShot(sporeState.position, sporeState.velocity, aim, age, dt, SPORE_STEER);
    } else if (impactResult.damaged && !sporeState.damaged) {
      sporeState.damaged = true;
      context.damagePlayer(1);
      return true;
    }

    enemy.mesh.position.copy(sporeState.position);
    enemy.mesh.rotation.x = runTime * 4.2;
    enemy.mesh.rotation.y = runTime * 5.1;
    enemy.mesh.userData.braking = impactResult.phase === 'braking';

    return age >= 5.2 || shotBehindCamera(camera, sporeState.position, 2.5);
  }

  function updateEnemy(context: StrandlineUpdate) {
    updateJellyfishAnchors(state, context.runTime);
    const data = context.enemy.entry.data;
    switch (data.role) {
      case 'clinger':
        return updateClinger(context, data);
      case 'lasher':
        return updateLasher(context, data);
      case 'broodsac':
        return updateBroodsac(context, data);
      case 'spore':
        return updateSpore(context, data);
      case 'parent':
      case 'broodling':
        return boss.update(context, data);
    }
  }

  return {
    duration: STRANDLINE_DURATION,
    bpm: STRANDLINE_BPM,
    createRail: createStrandlineRail,
    easeRunProgress: STRANDLINE_SPEED_PROFILE.runProgress,
    spawnTimeline,
    updateEnemy,
    validateRelease: boss.validateRelease,
    playerHealth: 4,
    lockRadiusNdc: 0.092,
    timing: {
      shotDelay: {
        maxGridSeconds: 0.17,
      },
      actionSfx: {
        enabled: true,
        gridThirtyseconds: 1,
      },
    },
    scoreForHit(volleySize, enemy) {
      if (enemy.kind === 'parent-core') return 180 + volleySize * 45;
      return 90 + volleySize * 20;
    },
    scoreForKill(volleySize, enemy) {
      const base =
        enemy.kind === 'parent-core' ? 2800
          : enemy.kind === 'broodsac' ? 320
            : enemy.kind === 'lasher' ? 210
              : enemy.kind === 'broodling' ? 240
                : enemy.kind === 'spore' ? 180
                  : 160;
      return base + volleySize * 65;
    },
    scoreForVolley(results) {
      const kills = results.filter((r) => r.killed).length;
      if (results.length === 6 && kills === 6) {
        cleanFullVolleys += 1;
        return 900;
      }
      if (kills >= 4 && kills === results.length) return 320;
      return 0;
    },
    rankForRun(score, kills, totalEnemies) {
      const ratio = totalEnemies > 0 ? kills / totalEnemies : 0;
      if (state.bossDestroyed && ratio >= 0.84 && score >= 28000) return 'S';
      if (state.bossDestroyed && ratio >= 0.70) return 'A';
      if (ratio >= 0.54) return 'B';
      if (ratio >= 0.34) return 'C';
      return 'D';
    },
    detailsForRun() {
      const lines = [
        `Parasites cleared: ${state.parasitesCleared}`,
        `Sting spores intercepted: ${state.sporesIntercepted}`,
      ];
      if (cleanFullVolleys > 0) lines.push(`Full 6-strand cleanses: ${cleanFullVolleys}`);
      const bossLine = boss.summary();
      if (bossLine) lines.push(bossLine);
      return lines;
    },
  };
}

function buildSpawnTimeline(bossEntries: StrandlineSpawnEntry[]): StrandlineSpawnEntry[] {
  const entries: StrandlineSpawnEntry[] = [];

  const clinger = (
    time: number,
    latchX: number,
    latchY: number,
    sweepX: number,
    sweepY: number,
    lead = 3.2,
    detachAt = 0.75,
    phase = 0,
  ) => {
    entries.push({
      time,
      kind: 'clinger',
      data: { role: 'clinger', latchX, latchY, sweepX, sweepY, lead, detachAt, phase },
    });
  };

  const lasher = (
    time: number,
    startX: number,
    startY: number,
    ampX: number,
    ampY: number,
    direction: 1 | -1,
    lead = 3.5,
    freq = 1.65,
    phase = 0,
  ) => {
    entries.push({
      time,
      kind: 'lasher',
      data: { role: 'lasher', startX, startY, ampX, ampY, direction, lead, freq, phase },
    });
  };

  const broodsac = (
    time: number,
    offsetX: number,
    offsetY: number,
    lead = 3.9,
    sporeAt = 1.45,
    phase = 0,
  ) => {
    entries.push({
      time,
      kind: 'broodsac',
      hitStages: [2],
      data: { role: 'broodsac', offsetX, offsetY, lead, sporeAt, phase },
    });
  };

  // =========================================================================
  // ACT 1: DIM STRANDS (Bars 0–4, 0.0s–10.0s)
  // Parasites latched on the flanking strands ahead, snapping loose as you close in.
  // =========================================================================

  // Wave 1 (Bar 0:2 – 1:0): Three lone strand-clingers waking on left, right, upper strands.
  clinger(at(0, 1, 2), -10.5, 2.2, -5.2, 1.4, 3.2, 0.8, 0.2);
  clinger(at(0, 2, 2), 10.8, -1.6, 5.6, -2.4, 3.2, 0.8, 1.4);
  clinger(at(0, 3, 2), -7.8, 5.8, 3.6, 4.4, 3.3, 0.85, 2.6);

  // Wave 2 (Bar 1:2 – 2:1): Four flanking latches detaching in wide opposing sweeps.
  clinger(at(1, 2, 0), -9.6, -2.8, -5.8, 2.4, 3.4, 0.7, 0.5);
  clinger(at(1, 2, 2), 9.4, 3.2, 5.8, -2.0, 3.4, 0.7, 1.7);
  clinger(at(1, 3, 0), -9.2, 4.8, -4.2, -3.4, 3.4, 0.75, 2.8);
  clinger(at(1, 3, 2), 9.2, -4.2, 4.6, 3.2, 3.4, 0.75, 3.9);

  // Wave 3 (Bar 2:2 – 3:0): First Lashers uncoiling in broad sunlit ribbons.
  lasher(at(2, 2, 0), -4.8, 3.4, 6.2, 2.6, 1, 3.5, 1.55, 0.0);
  lasher(at(2, 2, 2), 4.8, -2.8, 6.2, 2.4, -1, 3.5, 1.55, 1.6);
  lasher(at(2, 3, 0), 0.0, 4.8, 7.6, 1.8, 1, 3.6, 1.7, 3.1);

  // Wave 4 (Bar 3:1 – 3:3): Four-corner strand ambush before swinging wide.
  clinger(at(3, 1, 0), -11.2, 5.2, -6.6, 4.2, 3.2, 0.65, 0.4);
  clinger(at(3, 1, 2), 11.2, 5.2, 6.6, 4.2, 3.2, 0.65, 1.5);
  clinger(at(3, 2, 0), -10.8, -4.8, -6.2, -3.6, 3.3, 0.7, 2.6);
  clinger(at(3, 2, 2), 10.8, -4.8, 6.2, -3.6, 3.3, 0.7, 3.7);

  // =========================================================================
  // ACT 2: WIDE SWING — THE GREEN MOON (Bars 4–8, 10.0s–20.0s)
  // Curve swings wide into open water; the colossal bell fills the view.
  // =========================================================================

  // Wave 5 (Bar 4:1 – 4:3): Banking out of the curtain — 5-target sweeping arc.
  clinger(at(4, 1, 0), -11.5, 1.0, -7.8, 4.8, 3.3, 0.65, 0.2);
  clinger(at(4, 1, 2), -6.5, -5.0, -3.2, -4.4, 3.3, 0.65, 1.1);
  lasher(at(4, 2, 0), 2.5, 3.8, 6.8, 2.6, 1, 3.5, 1.7, 0.4);
  lasher(at(4, 2, 2), 5.5, -2.4, 6.4, 2.5, -1, 3.5, 1.7, 2.1);
  clinger(at(4, 3, 0), 11.4, 4.6, 7.6, 1.4, 3.3, 0.65, 3.2);

  // Wave 6 (Bar 5:1 – 5:3): First Brood-Sac (2 HP + sting spore) with 3 flanking clingers.
  broodsac(at(5, 1, 0), -8.2, 4.6, 3.8, 1.35, 0.3);
  clinger(at(5, 1, 2), 10.8, 4.2, 6.4, 3.0, 3.3, 0.7, 1.2);
  clinger(at(5, 2, 0), -10.2, -4.4, -5.8, -3.4, 3.3, 0.7, 2.3);
  clinger(at(5, 2, 2), 10.6, -4.2, 6.2, -2.8, 3.3, 0.7, 3.4);

  // Wave 7 (Bar 6:1 – 6:3, Green Moon apex!): Sweeping ribbons beneath the glowing moon-bell.
  broodsac(at(6, 1, 0), 8.6, 4.4, 3.8, 1.4, 1.1);
  lasher(at(6, 1, 2), -6.2, 4.2, 5.8, 2.6, 1, 3.5, 1.75, 0.2);
  lasher(at(6, 2, 0), -5.8, -3.6, 6.2, 2.4, -1, 3.5, 1.75, 1.8);
  lasher(at(6, 2, 2), 5.2, -3.8, 5.8, 2.5, 1, 3.5, 1.75, 3.4);
  clinger(at(6, 3, 0), -11.4, 0.4, -7.2, 1.6, 3.2, 0.65, 4.5);

  // Wave 8 (Bar 7:1 – 7:3): Full 6-target grand crescent sweep before diving back in!
  clinger(at(7, 1, 0), -8.8, -3.4, -6.8, -2.6, 3.4, 0.55, 0.1);
  clinger(at(7, 1, 1), -7.8, 3.2, -5.2, 4.2, 3.4, 0.55, 0.9);
  lasher(at(7, 1, 2), -2.8, 5.0, 4.8, 1.8, 1, 3.5, 1.75, 1.7);
  lasher(at(7, 1, 3), 2.8, -4.6, 4.8, 1.8, -1, 3.5, 1.75, 2.5);
  clinger(at(7, 2, 0), 8.2, 3.4, 5.6, 4.4, 3.4, 0.55, 3.3);
  clinger(at(7, 2, 1), 9.2, -3.4, 6.8, -2.4, 3.4, 0.55, 4.1);

  // =========================================================================
  // ACT 3: DIVING BACK IN & AWAKENING (Bars 8–14, 20.0s–35.0s)
  // Banking steeply back into the dense upper glowing strands, climbing to the crown!
  // =========================================================================

  // Wave 9 (Bar 8:1 – 8:3): Plunge back into the strands — close flanking clingers + low sac.
  broodsac(at(8, 1, 0), -8.4, -4.0, 3.7, 1.3, 0.6);
  clinger(at(8, 1, 2), -11.4, 4.8, -6.8, 3.8, 3.1, 0.55, 1.3);
  clinger(at(8, 2, 0), 11.4, 4.6, 6.8, 3.6, 3.1, 0.55, 2.4);
  clinger(at(8, 2, 2), 11.2, -4.4, 6.4, -3.0, 3.1, 0.55, 3.5);
  clinger(at(8, 3, 0), -9.6, 0.6, -5.4, -0.8, 3.1, 0.55, 4.6);

  // Wave 10 (Bar 9:1 – 9:3): Opposing whip-worm ribbons across the full viewport!
  lasher(at(9, 1, 0), -6.4, 4.8, 6.2, 2.4, 1, 3.4, 1.9, 0.0);
  lasher(at(9, 1, 2), 6.4, 4.6, 6.2, 2.4, -1, 3.4, 1.9, 1.2);
  lasher(at(9, 2, 0), -6.2, -4.4, 6.4, 2.2, -1, 3.4, 1.9, 2.4);
  lasher(at(9, 2, 2), 6.2, -4.4, 6.4, 2.2, 1, 3.4, 1.9, 3.6);
  clinger(at(9, 3, 0), 11.6, 0.4, 7.6, 1.0, 3.1, 0.6, 4.8);

  // Wave 11 (Bar 10:1 – 10:3): Twin Brood-Sacs on upper flanks + 4 strand clingers.
  broodsac(at(10, 1, 0), -8.8, 4.8, 3.8, 1.25, 0.2);
  broodsac(at(10, 1, 2), 8.8, 4.8, 3.8, 1.55, 2.1);
  clinger(at(10, 2, 0), -11.4, -4.2, -7.2, -3.4, 3.2, 0.6, 0.9);
  clinger(at(10, 2, 1), 11.4, -4.2, 7.2, -3.4, 3.2, 0.6, 1.8);
  clinger(at(10, 2, 2), -9.6, 0.2, -5.8, -1.6, 3.2, 0.6, 2.7);
  clinger(at(10, 2, 3), 9.6, 0.2, 5.8, -1.6, 3.2, 0.6, 3.6);

  // Wave 12 (Bar 11:1 – 11:3, Awakening!): Wide 6-target spiral around the oral arms!
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2 + 0.35;
    const latchX = Math.cos(angle) * 11.5;
    const latchY = Math.sin(angle) * 6.4;
    const sweepX = Math.cos(angle + 0.45) * 7.8;
    const sweepY = Math.sin(angle + 0.45) * 4.8;
    clinger(at(11, 1, i), latchX, latchY, sweepX, sweepY, 3.2, 0.55, i * 0.9);
  }

  // Wave 13 (Bar 12:1 – 12:3): High-energy surge beneath the glowing rim!
  broodsac(at(12, 1, 0), -8.6, -4.2, 3.6, 1.25, 0.4);
  broodsac(at(12, 1, 2), 8.6, 4.6, 3.6, 1.45, 2.6);
  lasher(at(12, 2, 0), -5.8, 4.6, 6.2, 2.3, 1, 3.3, 2.0, 0.3);
  lasher(at(12, 2, 1), 5.8, -4.2, 6.2, 2.3, -1, 3.3, 2.0, 1.7);
  lasher(at(12, 2, 2), -6.4, -1.0, 5.6, 3.0, -1, 3.3, 1.95, 3.1);
  lasher(at(12, 2, 3), 6.4, 1.0, 5.6, 3.0, 1, 3.3, 1.95, 4.5);

  // Wave 14 (Bar 13:0 – 13:2): Gateway sweep right before entering the Crown!
  clinger(at(13, 0, 0), -7.8, 4.0, -5.8, 3.4, 3.0, 0.45, 0.2);
  clinger(at(13, 0, 1), 7.8, 4.0, 5.8, 3.4, 3.0, 0.45, 1.3);
  clinger(at(13, 0, 2), -7.6, -3.8, -5.4, -3.2, 3.0, 0.45, 2.4);
  clinger(at(13, 0, 3), 7.6, -3.8, 5.4, -3.2, 3.0, 0.45, 3.5);

  // =========================================================================
  // ACT 4: THE CROWN — PARENT ORGANISM BOSS (Bar 14.0 = 35.0s)
  // =========================================================================
  entries.push(...bossEntries);

  return entries.sort((a, b) => a.time - b.time);
}
