import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import {
  hostileShotAimPoint,
  shotBehindCamera,
  steerHomingShot,
  updateHostileShotImpact,
  type HostileShotImpactState,
} from '../../engine/hostile-shot';
import type { LockOnEnemyUpdate, LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner';
import { offsetFromRail, sampleRailFrame } from '../../engine/rail';
import { createSpeedProfile } from '../../engine/speed-profile';
import type { EventBus } from '../../events';
import { createDerrick, createDerrickEntries, type DerrickSnapshot } from './derrick';
import {
  BOSS_TIME,
  CLOUD_BREAK_TIME,
  DOCKING_TIME,
  MESOSPHERE_TIME,
  SKYHOOK_BPM,
  SKYHOOK_DURATION,
  SKYHOOK_TIME,
  STRATOSPHERE_TIME,
  bar,
} from './timing';

export {
  BOSS_TIME,
  CLOUD_BREAK_TIME,
  DOCKING_TIME,
  MESOSPHERE_TIME,
  SKYHOOK_BPM,
  SKYHOOK_DURATION,
  STRATOSPHERE_TIME,
  bar,
} from './timing';

export const SKYHOOK_PLAYER_HEALTH = 4;

// Climber car bow sits sleekly along the lower ~15% edge of the player's viewport.
export const CLIMBER_BOW_LOCAL = new Vector3(0, -2.75, 5.8);

export type SkyhookEnemyKind =
  | 'kite'
  | 'siphon'
  | 'squall'
  | 'vane'
  | 'leech'
  | 'sentinel'
  | 'bolt'
  | 'clamp'
  | 'derrick';

export type SkyhookSpawnData =
  | { role: 'kite'; lead: number; fromX: number; toX: number; y: number; arc: number; crossTime: number }
  | { role: 'siphon'; lead: number; startX: number; startY: number; diveAt: number }
  | { role: 'squall'; lead: number; radiusX: number; radiusY: number; startAngle: number; turns: number; yBias: number }
  | { role: 'vane'; lead: number; waypoints: Array<[number, number]>; stepSeconds: number }
  | { role: 'leech'; lead: number; side: -1 | 1; startX: number; startY: number }
  | { role: 'sentinel'; lead: number; offset: Vector3; seed: number }
  | { role: 'bolt'; position: Vector3; velocity: Vector3; lastAge: number; impact: HostileShotImpactState; targetsCar: boolean }
  | { role: 'clamp'; socket: number }
  | { role: 'derrick' };

export type SkyhookSpawnEntry = LockOnSpawnEntry<SkyhookEnemyKind, SkyhookSpawnData>;
export type SkyhookUpdate = LockOnEnemyUpdate<SkyhookEnemyKind, SkyhookSpawnData>;

export type SkyhookTelemetry = {
  carHits: number;
  playerHits: number;
  health: number;
  maxHealth: number;
  lastCarImpactAt: number;
  derrick: DerrickSnapshot;
  derrickKilledAt: number;
  dockingOpenProgress: number;
};

// ---- speed profile → rail easing --------------------------------------------

// The climb accelerates out of the storm, punches hard through the cloud deck,
// cruises fast through the thinning stratosphere & mesosphere, holds steady
// tension during The Derrick fight, then smoothly decelerates into the orbital
// station docking bay.
const SPEED_KEYS: Array<[number, number]> = [
  [SKYHOOK_TIME.bar(0), 0.72],
  [SKYHOOK_TIME.bar(2), 1.02],
  [SKYHOOK_TIME.bar(7, 2), 1.12],
  [SKYHOOK_TIME.bar(8, 1), 0.92], // brief drag entering dense cloud deck
  [SKYHOOK_TIME.bar(9, 2), 1.48], // punch-through surge into sunlit blue!
  [SKYHOOK_TIME.bar(11), 1.24],
  [SKYHOOK_TIME.bar(16), 1.36],   // thin air acceleration
  [SKYHOOK_TIME.bar(19, 2), 1.22],
  [SKYHOOK_TIME.bar(20, 1), 0.92], // steady tension while Derrick descends
  [SKYHOOK_TIME.bar(27, 2), 0.94],
  [SKYHOOK_TIME.bar(28, 2), 0.78], // station capture braking begins
  [SKYHOOK_TIME.bar(29, 2), 0.48],
  [SKYHOOK_TIME.bar(30, 2), 0.22],
  [SKYHOOK_TIME.bar(31, 2), 0.08],
  [SKYHOOK_TIME.bar(32), 0.03],    // docked
];

const speedProfile = createSpeedProfile(SPEED_KEYS, SKYHOOK_DURATION);

export const speedFactorAt = speedProfile.speedAt;

export function skyhookRunProgress(time: number, duration = SKYHOOK_DURATION) {
  return speedProfile.runProgress(time, duration);
}

// ---- rail -------------------------------------------------------------------

// An ascending ~30° inclined space-elevator climb (length ~980m, average ~16.3 m/s).
// Inclining along (+Y, -Z) avoids camera.lookAt gimbal lock while naturally framing
// the zenith/stars/station above and the dropping clouds/curved planet limb below.
// Subtle lateral wind sway in the lower storm tightens to ruler-straight tautness
// in vacuum and orbital docking.
export function createSkyhookRail() {
  const points: Vector3[] = [
    new Vector3(0, 0, 0),
    new Vector3(4.5, 36, -62),
    new Vector3(-6.0, 74, -128),
    new Vector3(7.0, 114, -196),
    new Vector3(-5.0, 155, -268),
    new Vector3(3.5, 198, -342),
    new Vector3(-2.5, 242, -418),
    new Vector3(1.8, 286, -495),
    new Vector3(-1.2, 330, -572),
    new Vector3(0.6, 374, -648),
    new Vector3(0, 418, -724),
    new Vector3(0, 462, -800),
    new Vector3(0, 505, -875),
  ];
  return new CatmullRomCurve3(points, false, 'catmullrom', 0.45);
}

// ---- wave builders ----------------------------------------------------------

const kites = (
  time: number,
  lead: number,
  runs: Array<{ fromX: number; toX: number; y: number; arc: number; crossTime?: number; stagger?: number }>,
): SkyhookSpawnEntry[] =>
  runs.map((run, index) => ({
    time: time + (run.stagger ?? index * 0.14),
    kind: 'kite',
    data: {
      role: 'kite',
      lead,
      fromX: run.fromX,
      toX: run.toX,
      y: run.y,
      arc: run.arc,
      crossTime: run.crossTime ?? 2.35,
    },
  }));

const siphons = (
  time: number,
  lead: number,
  entries: Array<{ x: number; y: number; diveAt?: number; stagger?: number }>,
): SkyhookSpawnEntry[] =>
  entries.map((item, index) => ({
    time: time + (item.stagger ?? index * 0.22),
    kind: 'siphon',
    data: {
      role: 'siphon',
      lead,
      startX: item.x,
      startY: item.y,
      diveAt: item.diveAt ?? 1.15,
    },
  }));

const squalls = (
  time: number,
  lead: number,
  entries: Array<{ radiusX: number; radiusY: number; startAngle: number; turns?: number; yBias?: number; stagger?: number }>,
): SkyhookSpawnEntry[] =>
  entries.map((item, index) => ({
    time: time + (item.stagger ?? index * 0.16),
    kind: 'squall',
    data: {
      role: 'squall',
      lead,
      radiusX: item.radiusX,
      radiusY: item.radiusY,
      startAngle: item.startAngle,
      turns: item.turns ?? 0.65,
      yBias: item.yBias ?? 1.6,
    },
  }));

const vanes = (
  time: number,
  lead: number,
  entries: Array<{ waypoints: Array<[number, number]>; stepSeconds?: number; stagger?: number }>,
): SkyhookSpawnEntry[] =>
  entries.map((item, index) => ({
    time: time + (item.stagger ?? index * 0.14),
    kind: 'vane',
    data: {
      role: 'vane',
      lead,
      waypoints: item.waypoints,
      stepSeconds: item.stepSeconds ?? 0.72,
    },
  }));

const leeches = (
  time: number,
  lead: number,
  entries: Array<{ side: -1 | 1; x: number; y: number; stagger?: number }>,
): SkyhookSpawnEntry[] =>
  entries.map((item, index) => ({
    time: time + (item.stagger ?? index * 0.24),
    kind: 'leech',
    hitPoints: 2,
    data: {
      role: 'leech',
      lead,
      side: item.side,
      startX: item.x,
      startY: item.y,
    },
  }));

const sentinels = (
  time: number,
  lead: number,
  offsets: Array<[number, number]>,
): SkyhookSpawnEntry[] =>
  offsets.map((offset, index) => ({
    time: time + index * 0.22,
    kind: 'sentinel',
    hitStages: [2, 2],
    data: {
      role: 'sentinel',
      lead,
      offset: new Vector3(offset[0], offset[1], 0),
      seed: time + index * 2.17,
    },
  }));

// ---- choreographed 32-bar / 60-second spawn timeline ------------------------

function buildSkyhookTimeline(derrickEntries: SkyhookSpawnEntry[]): SkyhookSpawnEntry[] {
  return [
    // --- ACT 1: TROPOSPHERE STORM (Bars 0–8, 0.0–15.0s) ---
    // Bar 0.5: Opening wide crosswind glider sweep across upper & lower outer lanes.
    ...kites(bar(0, 2), 2.35, [
      { fromX: -24, toX: 18, y: 9.2, arc: 2.4 },
      { fromX: 24, toX: -18, y: 4.6, arc: 2.2 },
      { fromX: -22, toX: 19, y: -5.4, arc: 1.8 },
      { fromX: 22, toX: -19, y: 10.6, arc: -1.8 },
    ]),

    // Bar 2.0: First car-attacker! Siphon looms high-right & dives at the climber car,
    // flanked by wide crosswind Kites on the left and low right.
    ...siphons(bar(2), 2.95, [
      { x: 17.5, y: 10.4, diveAt: 1.45 },
    ]),
    ...kites(bar(2, 1), 2.35, [
      { fromX: -25, toX: 12, y: 8.8, arc: 2.0 },
      { fromX: -24, toX: 14, y: -6.2, arc: 2.0 },
      { fromX: 24, toX: -14, y: -4.6, arc: -1.8 },
    ]),

    // Bar 4.0: Squall vortex pickup — wide helical interceptors carve all four outer quadrants
    // while a left-flank Siphon dives for the climber deck.
    ...squalls(bar(4), 2.5, [
      { radiusX: 18.5, radiusY: 9.2, startAngle: 0.25, turns: 0.6, yBias: 2.0 },
      { radiusX: 18.5, radiusY: 9.2, startAngle: Math.PI + 0.25, turns: 0.6, yBias: 2.0 },
      { radiusX: 15.5, radiusY: 8.2, startAngle: Math.PI * 0.58, turns: -0.55, yBias: 2.4 },
      { radiusX: 15.5, radiusY: 8.2, startAngle: Math.PI * 1.58, turns: -0.55, yBias: 2.4 },
    ]),
    ...siphons(bar(4, 3), 2.95, [
      { x: -18.0, y: 10.2, diveAt: 1.45 },
    ]),

    // Bar 6.0: Pre-cloud-deck storm surge — twin wide car-divers + crisp glider scissors.
    ...siphons(bar(6), 3.0, [
      { x: -19.0, y: 10.6, diveAt: 1.5 },
      { x: 19.0, y: 9.8, diveAt: 1.65 },
    ]),
    ...kites(bar(6, 1), 2.3, [
      { fromX: -25, toX: 20, y: 9.6, arc: 2.2 },
      { fromX: 25, toX: -20, y: -6.2, arc: 2.0 },
      { fromX: -23, toX: 19, y: -4.8, arc: -1.8 },
      { fromX: 23, toX: -19, y: 8.2, arc: -1.8 },
    ]),

    // --- ACT 2: CLOUD BREAK & STRATOSPHERE (Bars 8–16, 15.0–30.0s) ---
    // Bar 8.5: Punching through the sunlit cloud deck — wide fan bursting into bright blue!
    ...kites(bar(8, 2), 2.2, [
      { fromX: -25, toX: 18, y: 10.4, arc: 2.2 },
      { fromX: 25, toX: -18, y: 9.8, arc: 2.2 },
      { fromX: -24, toX: 17, y: -6.4, arc: 1.8 },
      { fromX: 24, toX: -17, y: -5.8, arc: 1.8 },
    ]),
    ...squalls(bar(9, 1), 2.25, [
      { radiusX: 18.8, radiusY: 8.8, startAngle: 0.35, turns: 0.55, yBias: 2.2 },
      { radiusX: 18.8, radiusY: 8.8, startAngle: Math.PI + 0.35, turns: 0.55, yBias: 2.2 },
    ]),

    // Bar 10.5: Sunlit blue stratosphere — high-speed dive attack on the car + wide vortex sweep.
    ...siphons(bar(10, 2), 2.85, [
      { x: 18.5, y: 10.8, diveAt: 1.45 },
      { x: -18.5, y: 9.6, diveAt: 1.6 },
    ]),
    ...squalls(bar(11), 2.25, [
      { radiusX: 17.6, radiusY: 8.6, startAngle: 0.15, turns: -0.6, yBias: 2.0 },
      { radiusX: 17.6, radiusY: 8.6, startAngle: Math.PI + 0.15, turns: -0.6, yBias: 2.0 },
      { radiusX: 15.2, radiusY: 8.2, startAngle: Math.PI * 0.5, turns: 0.55, yBias: 2.4 },
    ]),

    // Bar 12.25: First armored Leech tether-crawlers (2 HP) ratcheting down toward the car!
    ...leeches(bar(12, 1), 2.95, [
      { side: -1, x: -14.5, y: 9.6 },
      { side: 1, x: 14.5, y: 9.0 },
    ]),
    ...kites(bar(12, 3), 2.15, [
      { fromX: -24, toX: 18, y: 10.6, arc: 1.6 },
      { fromX: 24, toX: -18, y: -6.0, arc: 1.6 },
    ]),

    // Bar 14.0: Air thins into indigo — first vacuum-hardened Vane drones arrive with crisp RCS snaps!
    ...vanes(bar(14), 2.25, [
      { waypoints: [[-21.5, 9.6], [-15.5, 4.2], [-20.0, -4.5]] },
      { waypoints: [[21.5, 9.2], [15.5, 3.8], [20.0, -4.8]] },
      { waypoints: [[-18.5, -5.8], [-12.8, 6.8], [-18.2, 10.4]] },
      { waypoints: [[18.5, -5.4], [12.8, 7.2], [18.2, 10.0]] },
      { waypoints: [[-13.5, 11.4], [13.5, 11.4], [10.5, 6.0]] },
    ]),

    // --- ACT 3: MESOSPHERE / BLACK SPACE (Bars 16–20, 30.0–37.5s) ---
    // Bar 16.0: Vacuum gun-platform Sentinel (armored 2+2 HP, fires interceptable slugs) + Vanes!
    ...sentinels(bar(16), 2.45, [[-16.4, 7.8]]),
    ...vanes(bar(16, 2), 2.2, [
      { waypoints: [[21.2, 9.4], [14.8, -4.2], [19.6, 4.6]] },
      { waypoints: [[17.2, -6.2], [21.6, 5.2], [14.2, 10.2]] },
      { waypoints: [[-19.8, -5.6], [-13.8, -6.4], [-20.4, 4.8]] },
    ]),

    // Bar 17.5: Dual tether Leeches descending at the car + right-flank Sentinel!
    ...sentinels(bar(17, 2), 2.45, [[16.6, 7.6]]),
    ...leeches(bar(17, 3), 2.95, [
      { side: -1, x: -15.2, y: 9.8 },
      { side: 1, x: 14.8, y: -4.8 },
    ]),

    // Bar 18.75: Final crisp 6-target Vane perimeter sweep before The Derrick latches on!
    ...vanes(bar(18, 3), 2.05, [
      { waypoints: [[-22.0, 10.2], [-15.5, 8.0], [-20.5, 3.6]] },
      { waypoints: [[22.0, 10.2], [15.5, 8.0], [20.5, 3.6]] },
      { waypoints: [[-20.4, -6.0], [-14.2, -1.8], [-19.4, 6.2]] },
      { waypoints: [[20.4, -6.0], [14.2, -1.8], [19.4, 6.2]] },
      { waypoints: [[-12.5, 11.4], [-9.2, 9.6], [-14.2, 10.8]] },
      { waypoints: [[12.5, 11.4], [9.2, 9.6], [14.2, 10.8]] },
    ]),

    // --- ACT 4: BOSS — THE DERRICK (Bars 20–28, 37.5–52.5s) ---
    // Latches onto the tether high above and climbs steadily down toward the climber car.
    ...derrickEntries,

    // --- ACT 5: ORBITAL DOCKING (Bars 28–32, 52.5–60.0s) ---
    // Clear stretch: station bay opens overhead, swallows the car, decelerates and goes quiet.
  ].sort((a, b) => a.time - b.time);
}

let latestTelemetry: () => SkyhookTelemetry = () => ({
  carHits: 0,
  playerHits: 0,
  health: SKYHOOK_PLAYER_HEALTH,
  maxHealth: SKYHOOK_PLAYER_HEALTH,
  lastCarImpactAt: -10,
  derrick: {
    active: false,
    spawned: false,
    killed: false,
    exposed: false,
    toreClimber: false,
    distance: 54,
    progressToCar: 0,
    stridePhase: 0,
    leftClampAlive: true,
    rightClampAlive: true,
    stageIndex: 0,
    damageFraction: 0,
    worldPosition: new Vector3(),
    worldForward: new Vector3(0, 0, 1),
    worldUp: new Vector3(0, 1, 0),
    worldRight: new Vector3(1, 0, 0),
  },
  derrickKilledAt: -1,
  dockingOpenProgress: 0,
});

export function getSkyhookTelemetry(): SkyhookTelemetry {
  return latestTelemetry();
}

// ---- gameplay factory -------------------------------------------------------

export function createSkyhookGameplay(bus: EventBus): LockOnRunnerLevel<SkyhookEnemyKind, SkyhookSpawnData> {
  const { coreEntry, timeline: derrickEntries } = createDerrickEntries(BOSS_TIME);
  const spawnTimeline = buildSkyhookTimeline(derrickEntries);

  let carHits = 0;
  let playerHits = 0;
  let health = SKYHOOK_PLAYER_HEALTH;
  let lastCarImpactAt = -10;
  let derrickKilledAt = -1;
  let runTimeNow = 0;
  const interceptedShots = new Set<number>();

  const spawnHostileBolt = (context: SkyhookUpdate, origin: Vector3, targetsCar: boolean) => {
    const frame = sampleRailFrame(context.curve, context.runProgress);
    const initialTarget = targetsCar
      ? frame.position
          .clone()
          .addScaledVector(frame.right, CLIMBER_BOW_LOCAL.x)
          .addScaledVector(frame.up, CLIMBER_BOW_LOCAL.y)
          .addScaledVector(frame.tangent, CLIMBER_BOW_LOCAL.z)
      : hostileShotAimPoint(context.camera, origin);
    const direction = initialTarget.sub(origin).normalize();
    context.spawnEnemy({
      time: context.runTime,
      kind: 'bolt',
      countsTowardTotal: false,
      data: {
        role: 'bolt',
        position: origin.clone(),
        velocity: direction.multiplyScalar(19),
        lastAge: 0,
        impact: {},
        targetsCar,
      },
    });
  };

  const derrick = createDerrick(bus, {
    coreEntry,
    spawnBossBolt(context, origin) {
      spawnHostileBolt(context, origin, false);
    },
    onCarTornApart() {
      carHits += 1;
      lastCarImpactAt = runTimeNow;
    },
  });

  bus.on('runstart', () => {
    carHits = 0;
    playerHits = 0;
    health = SKYHOOK_PLAYER_HEALTH;
    lastCarImpactAt = -10;
    derrickKilledAt = -1;
    runTimeNow = 0;
    interceptedShots.clear();
  });

  bus.on('fire', ({ enemyId }) => {
    interceptedShots.add(enemyId);
  });

  bus.on('playerhit', ({ healthRemaining }) => {
    health = healthRemaining;
  });

  bus.on('bossphase', ({ phase }) => {
    if (phase === 'destroyed') {
      derrickKilledAt = runTimeNow;
    }
  });

  function climberBowWorld(curve: CatmullRomCurve3, runProgress: number) {
    const frame = sampleRailFrame(curve, runProgress);
    return frame.position
      .clone()
      .addScaledVector(frame.right, CLIMBER_BOW_LOCAL.x)
      .addScaledVector(frame.up, CLIMBER_BOW_LOCAL.y)
      .addScaledVector(frame.tangent, CLIMBER_BOW_LOCAL.z);
  }

  function updateEnemy(context: SkyhookUpdate): boolean {
    const { enemy, runTime, runProgress, age, curve, camera } = context;
    runTimeNow = runTime;
    const data = enemy.entry.data;

    switch (data.role) {
      case 'kite': {
        // Crosswind glider: banks smoothly across full screen width on wind gusts.
        const anchorU = context.railAnchor(data.lead);
        const t = MathUtils.clamp(age / data.crossTime, 0, 1.35);
        const x = MathUtils.lerp(data.fromX, data.toX, MathUtils.clamp(t, 0, 1));
        const gustY = Math.sin(Math.min(1, t) * Math.PI) * data.arc + Math.sin(age * 4.5 + data.fromX) * 0.35;
        enemy.mesh.position.copy(offsetFromRail(curve, anchorU, new Vector3(x, data.y + gustY, 0)));
        enemy.mesh.lookAt(camera.position);
        // Bank cleanly into crosswind direction.
        const dir = Math.sign(data.toX - data.fromX);
        enemy.mesh.rotateZ(-dir * 0.42 + Math.cos(Math.min(1, t) * Math.PI) * dir * 0.22);
        return runProgress > anchorU + 0.014 || age > data.crossTime + 1.2;
      }

      case 'siphon': {
        // Wind-riding car-attacker: looms on high flank, locks orange laser on climber car, then dives!
        const anchorU = context.railAnchor(data.lead);
        const bow = climberBowWorld(curve, runProgress);
        const hoverPos = offsetFromRail(
          curve,
          anchorU,
          new Vector3(data.startX, data.startY + Math.sin(age * 3.8) * 0.4, 0),
        );

        const diveWindow = Math.max(0.8, data.lead - data.diveAt);
        const diveT = MathUtils.clamp((age - data.diveAt) / diveWindow, 0, 1);
        const diveEase = diveT * diveT * (3 - 2 * diveT);

        const pos = hoverPos.clone().lerp(bow, diveEase);
        enemy.mesh.position.copy(pos);
        enemy.mesh.lookAt(diveT > 0.05 ? bow : camera.position);
        enemy.mesh.userData.targetingCar = age > data.diveAt * 0.45;
        enemy.mesh.userData.diveProgress = diveT;

        if (diveT >= 0.96 || pos.distanceTo(bow) <= 2.1) {
          carHits += 1;
          lastCarImpactAt = runTime;
          context.damagePlayer(1);
          return true;
        }
        return runProgress > anchorU + 0.025 || age > data.lead + 1.0;
      }

      case 'squall': {
        // Helical updraft turbine interceptor: spirals around outer screen quadrants.
        const anchorU = context.railAnchor(data.lead);
        const angle = data.startAngle + age * Math.PI * 2 * data.turns * 0.42;
        const x = Math.cos(angle) * data.radiusX;
        const y = data.yBias + Math.sin(angle) * data.radiusY;
        enemy.mesh.position.copy(offsetFromRail(curve, anchorU, new Vector3(x, y, 0)));
        enemy.mesh.lookAt(camera.position);
        enemy.mesh.rotateZ(angle * 0.65);
        return runProgress > anchorU + 0.015 || age > data.lead + 1.0;
      }

      case 'vane': {
        // Vacuum-hardened orbital drone: crisp RCS thruster step-strafes (zero air-banking).
        const anchorU = context.railAnchor(data.lead);
        const total = data.waypoints.length;
        const rawStep = age / data.stepSeconds;
        const idx = Math.min(total - 1, Math.floor(rawStep));
        const nextIdx = Math.min(total - 1, idx + 1);
        const frac = rawStep - Math.floor(rawStep);
        // Snappy 30% RCS burn transition, then 70% dead-still vacuum drift!
        const burnT = MathUtils.clamp(frac / 0.3, 0, 1);
        const snap = burnT * burnT * (3 - 2 * burnT);
        const [x0, y0] = data.waypoints[idx];
        const [x1, y1] = data.waypoints[nextIdx];
        const x = MathUtils.lerp(x0, x1, snap);
        const y = MathUtils.lerp(y0, y1, snap);

        enemy.mesh.position.copy(offsetFromRail(curve, anchorU, new Vector3(x, y, 0)));
        enemy.mesh.lookAt(camera.position);
        enemy.mesh.userData.thrusterBurn = frac < 0.32 && idx !== nextIdx ? 1 : 0;
        return runProgress > anchorU + 0.015 || age > data.lead + 1.0;
      }

      case 'leech': {
        // Armored vacuum tether-crawler: ratchets down toward the climber car in crisp beats!
        const anchorU = context.railAnchor(data.lead);
        const bow = climberBowWorld(curve, runProgress);
        const targetSpot = bow.clone().add(new Vector3(data.side * 1.1, 0.3, 0));

        // Ratcheting climb steps synchronized to 128 BPM half-beats.
        const stepRate = (SKYHOOK_BPM / 60) * 2;
        const rawProgress = MathUtils.clamp(age / (data.lead * 0.94), 0, 1);
        const stepped = Math.min(
          1,
          (Math.floor(rawProgress * 7) + MathUtils.smoothstep((rawProgress * 7) % 1, 0, 0.45)) / 7,
        );
        const startPos = offsetFromRail(curve, anchorU, new Vector3(data.startX, data.startY, 0));
        const pos = startPos.lerp(targetSpot, stepped);

        enemy.mesh.position.copy(pos);
        enemy.mesh.lookAt(targetSpot);
        enemy.mesh.rotateZ(Math.sin(age * stepRate * Math.PI) * 0.14);
        enemy.mesh.userData.targetingCar = true;
        enemy.mesh.userData.diveProgress = rawProgress;

        if (rawProgress >= 0.96 || pos.distanceTo(targetSpot) <= 2.0) {
          carHits += 1;
          lastCarImpactAt = runTime;
          context.damagePlayer(1);
          return true;
        }
        return runProgress > anchorU + 0.025 || age > data.lead + 1.2;
      }

      case 'sentinel': {
        // Heavy armored vacuum gun-platform: holds high flank and launches interceptable slugs.
        const anchorU = context.railAnchor(data.lead);
        const paceU = MathUtils.clamp(Math.max(anchorU, runProgress + 0.03), 0, 0.97);
        const holdPos = offsetFromRail(
          curve,
          age < 2.2 ? paceU : anchorU,
          new Vector3(
            data.offset.x + Math.sin(age * 1.4 + data.seed) * 0.65,
            data.offset.y + Math.cos(age * 1.1 + data.seed) * 0.5,
            0,
          ),
        );
        enemy.mesh.position.copy(holdPos);
        enemy.mesh.lookAt(camera.position);
        enemy.mesh.userData.stageIndex = enemy.hitStageIndex;

        const fire = context.enemyState(() => ({ firedCount: 0, nextAt: 0.75 }));
        if (age >= fire.nextAt && fire.firedCount < 2 && holdPos.distanceTo(camera.position) > 14) {
          fire.firedCount += 1;
          fire.nextAt = age + 1.35;
          spawnHostileBolt(context, holdPos, false);
        }
        return runProgress > anchorU + 0.018 || age > 4.2;
      }

      case 'bolt': {
        const dt = Math.max(0, Math.min(0.1, age - data.lastAge));
        data.lastAge = age;
        const target = data.targetsCar
          ? climberBowWorld(curve, runProgress)
          : hostileShotAimPoint(camera, data.position);
        const impact = updateHostileShotImpact({
          age,
          camera,
          position: data.position,
          velocity: data.velocity,
          state: data.impact,
          intercepted: interceptedShots.has(enemy.id),
        });
        if (impact.phase === 'approach') {
          steerHomingShot(data.position, data.velocity, target, age, dt, {
            baseSpeed: 20,
            maxSpeed: 31,
            accel: 3.5,
            turnRate: 4.0,
          });
        } else if (impact.damaged) {
          playerHits += 1;
          context.damagePlayer(1);
          return true;
        }
        enemy.mesh.position.copy(data.position);
        enemy.mesh.lookAt(camera.position);
        enemy.mesh.rotateZ(age * 8);
        return age > 4.8 || shotBehindCamera(camera, data.position);
      }

      case 'clamp':
        return derrick.updateClamp(context, data);

      case 'derrick':
        return derrick.updateCore(context, data);
    }
  }

  function scoreForHit(volleySize: number, enemy: { kind: SkyhookEnemyKind }) {
    const base = enemy.kind === 'derrick' ? 180 : enemy.kind === 'clamp' ? 140 : 100;
    return base * Math.max(1, volleySize);
  }

  function scoreForKill(volleySize: number, enemy: { kind: SkyhookEnemyKind }) {
    const base: Record<SkyhookEnemyKind, number> = {
      kite: 120,
      siphon: 180,
      squall: 150,
      vane: 160,
      leech: 240,
      sentinel: 320,
      bolt: 100,
      clamp: 450,
      derrick: 2000,
    };
    return base[enemy.kind] * Math.max(1, volleySize);
  }

  function scoreForVolley(results: Array<{ enemy: { kind: SkyhookEnemyKind }; killed: boolean }>) {
    const kills = results.filter((r) => r.killed).length;
    if (results.length >= 6 && kills >= 4) return 600;
    if (kills >= 4) return 250;
    return 0;
  }

  function rankForRun(score: number, kills: number, totalEnemies: number) {
    const ratio = totalEnemies > 0 ? kills / totalEnemies : 0;
    if (derrick.isKilled() && carHits === 0 && ratio >= 0.9 && score >= 11000) return 'S';
    if (derrick.isKilled() && ratio >= 0.72) return 'A';
    if (ratio >= 0.55) return 'B';
    if (ratio >= 0.35) return 'C';
    return 'D';
  }

  function detailsForRun() {
    const lines: string[] = [];
    if (carHits === 0) lines.push(`Climber hull ${health}/${SKYHOOK_PLAYER_HEALTH} — Car untouched`);
    else lines.push(`Climber hull ${health}/${SKYHOOK_PLAYER_HEALTH} — ${carHits} car impact${carHits === 1 ? '' : 's'}`);
    const bossLine = derrick.summaryLine();
    if (bossLine) lines.push(bossLine);
    if (derrick.isKilled()) lines.push('Orbital Anchor Station — Docked');
    return lines;
  }

  function getTelemetry(): SkyhookTelemetry {
    const snap = derrick.getSnapshot();
    // Station bay doors start opening as soon as The Derrick is destroyed, or at DOCKING_TIME.
    const openStart = derrickKilledAt >= 0 ? Math.min(DOCKING_TIME - 1.0, derrickKilledAt + 0.6) : DOCKING_TIME;
    const dockingOpenProgress = MathUtils.clamp((runTimeNow - openStart) / 3.8, 0, 1);
    return {
      carHits,
      playerHits,
      health,
      maxHealth: SKYHOOK_PLAYER_HEALTH,
      lastCarImpactAt,
      derrick: snap,
      derrickKilledAt,
      dockingOpenProgress,
    };
  }

  latestTelemetry = getTelemetry;

  return {
    duration: SKYHOOK_DURATION,
    bpm: SKYHOOK_BPM,
    createRail: createSkyhookRail,
    spawnTimeline,
    updateEnemy,
    easeRunProgress: skyhookRunProgress,
    playerHealth: SKYHOOK_PLAYER_HEALTH,
    scoreForHit,
    scoreForKill,
    scoreForVolley,
    rankForRun,
    detailsForRun,
    timing: {
      shotDelay: { maxGridSeconds: 0.24 },
      actionSfx: { gridThirtyseconds: 1 },
    },
  };
}
