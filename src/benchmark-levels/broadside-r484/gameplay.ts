import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { updateHostileShotImpact, type HostileShotImpactState } from '../../engine/hostile-shot';
import type { LockOnEnemyUpdate, LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner';
import type { EventBus } from '../../events';
import {
  createBroadsideRail,
  flightPitchRateAt,
  flightPoint,
  flightProgress,
  flightYawRateAt,
} from './flight';
import { createFlagshipDirector, CORE_HEART_HP, CORE_SHELL_HP } from './flagship';
import {
  bar,
  BROADSIDE_BPM,
  BROADSIDE_DURATION,
  BROADSIDE_TIME,
  CORES_TIME,
  FINALE_TIME,
} from './timing';

// BROADSIDE — sixty seconds across a fleet engagement, scored to 38 bars at
// 152 BPM (see timing.ts). The sortie in bars:
//
//   0–3    Launch      catapult off the flagship's deck on the bar-1 downbeat
//   3–11   The gaps    hard banks and two corkscrews between the slugging cruisers
//   11–15  Broadside   flat out down a friendly flank while its batteries fire overhead
//   15–19  The belly   under an enemy carrier, raking its ventral turrets
//   19–22  The eye     near silence; a cold wing drifting between the lines
//   22–28  Flagship I  along the hull, shield generators one by one
//   28–31  Escorts     the shield falls, fighters pour in, the rail comes around
//   31–36  Flagship II the trench, then the three power cores before the bar-36 deadline
//   36–38  Finale      the camera pulls out over the whole battle
//
// The swarm flies *with* the player: every fighter lives in the camera's own
// look frame (a screen slot and a range ahead), so formations hold their
// shape at 116 units a second exactly as they do at 20. Emplacements —
// turrets, generators, cores — are bolted to their ships and are overtaken.

export { BROADSIDE_BPM, BROADSIDE_DURATION } from './timing';

export const BROADSIDE_PLAYER_HEALTH = 4;

export type BroadsideEnemyKind = 'dart' | 'weaver' | 'gunship' | 'turret' | 'generator' | 'core' | 'bolt';

type Slot = readonly [x: number, y: number];
type Engagement = { leadSeconds: number; windowSeconds: number };

export type BroadsideSpawnData =
  | {
      role: 'dart';
      slot: Slot;
      from: Slot;
      enter: number;
      hold: number;
      depth: number;
      farDepth: number;
      /** Range closed per second once in the slot. Small: it holds formation. Large: you are overtaking it. */
      closing: number;
      arc: number;
      seed: number;
      sleeper?: boolean;
      engagement: Engagement;
    }
  | {
      role: 'weaver';
      from: Slot;
      to: Slot;
      hold: number;
      /** Range at the start and end of the run; a falling range is an overtake. */
      depth: number;
      depthTo: number;
      radius: number;
      rate: number;
      phase: number;
      engagement: Engagement;
    }
  | { role: 'picket'; site: PicketSite; seed: number; engagement: Engagement }
  | { role: 'gunship'; slot: Slot; hold: number; depth: number; shots: number; seed: number; engagement: Engagement }
  | { role: 'turret'; site: TurretSite; engagement: Engagement }
  | { role: 'generator'; site: GeneratorSite; engagement: Engagement }
  | { role: 'core'; site: CoreSite }
  | { role: 'bolt'; x: number; y: number; depth: number; closing: number; spin: number; lastAge: number; impact: HostileShotImpactState };

export type BroadsideSpawnEntry = LockOnSpawnEntry<BroadsideEnemyKind, BroadsideSpawnData>;
export type BroadsideUpdate = LockOnEnemyUpdate<BroadsideEnemyKind, BroadsideSpawnData>;

// ---- screen-slot space --------------------------------------------------------

// A slot of (±1, ±1) sits just inside the frame edge at any range: world
// offset = slot × range × span. Formations are authored in this space so the
// spread across the screen is a design decision, not a side effect of range.
const X_SPAN = 0.9;
const Y_SPAN = 0.5;
const TURN_LAG = 7;
const BREAK_SECONDS = 0.7;

type ViewFrame = { time: number; position: Vector3; forward: Vector3; right: Vector3; up: Vector3 };
const WORLD_UP = new Vector3(0, 1, 0);
const view: ViewFrame = { time: -1, position: new Vector3(), forward: new Vector3(0, 0, -1), right: new Vector3(1, 0, 0), up: new Vector3(0, 1, 0) };
let viewCurve: CatmullRomCurve3 | null = null;

/** The camera's un-shaken look frame at a run time: the same position and look-ahead the runner uses. */
function viewFrame(curve: CatmullRomCurve3, runTime: number): ViewFrame {
  if (view.time === runTime && viewCurve === curve) return view;
  const u = flightProgress(runTime);
  curve.getPointAt(u, view.position);
  curve.getPointAt(MathUtils.clamp(u + 0.025, 0, 1), view.forward);
  view.forward.sub(view.position).normalize();
  view.right.crossVectors(view.forward, WORLD_UP).normalize();
  view.up.crossVectors(view.right, view.forward).normalize();
  view.time = runTime;
  viewCurve = curve;
  return view;
}

function placeInView(target: Vector3, frame: ViewFrame, x: number, y: number, depth: number) {
  return target
    .copy(frame.position)
    .addScaledVector(frame.forward, depth)
    .addScaledVector(frame.right, x)
    .addScaledVector(frame.up, y);
}

// ---- emplacement sites (shared with the environment, which builds their mounts) ----

export type TurretSite = {
  /** Run time at which the camera draws level with the emplacement. */
  passTime: number;
  /** Offset in the rail frame at passTime: x right, y up. */
  x: number;
  y: number;
  mount: 'ceiling' | 'gondola' | 'deck' | 'mast';
  /** Seconds after waking at which it fires, if it fires at all. */
  fireAfter?: number;
};

export type GeneratorSite = { index: number; passTime: number; x: number; y: number };
export type PicketSite = { passTime: number; x: number; y: number };
export type CoreSite = { index: number; x: number; y: number };

// Section geometry, in rail-frame units around the flight path. The
// environment builds to these numbers; gameplay keeps targets inside them.
export const FLANK_WALL_X = -21;
export const FLANK_SHELF_Y = 13;
export const BELLY_CEILING_Y = 9;
export const BELLY_KEEL_X = 22;
export const HULL_DECK_Y = -8;
export const TRENCH_HALF_WIDTH = 9;
export const TRENCH_FLOOR_Y = -6;
export const TRENCH_RIM_Y = 8;
export const CORE_STANDOFF = 10;
export const CORE_CHAMBER_HALF_WIDTH = 17;

const BELLY_WAKE = 3.2;
const HULL_TURRET_WAKE = 3.2;
const GENERATOR_WAKE = 3.7;
// An emplacement leaves the frame a little before the canopy draws level, so
// the lockable window is this share of its wake time.
const EMPLACEMENT_WINDOW = 0.74;
const PICKET_WAKE = 2.5;

export const BELLY_TURRET_SITES: readonly TurretSite[] = [
  { passTime: bar(17.0), x: -11, y: 5, mount: 'ceiling' },
  { passTime: bar(17.15), x: 0.5, y: 6.5, mount: 'ceiling', fireAfter: 0.9 },
  { passTime: bar(17.3), x: 11, y: 5, mount: 'ceiling' },
  { passTime: bar(17.8), x: -16, y: -2, mount: 'gondola' },
  { passTime: bar(18.0), x: 16, y: -3, mount: 'gondola', fireAfter: 1.0 },
  { passTime: bar(18.45), x: -6, y: 6, mount: 'ceiling' },
  { passTime: bar(18.6), x: 7, y: 4.5, mount: 'ceiling' },
  { passTime: bar(18.85), x: -16, y: -4, mount: 'gondola', fireAfter: 1.0 },
  { passTime: bar(19.1), x: 16, y: -1, mount: 'gondola' },
  { passTime: bar(19.25), x: 0, y: 4, mount: 'ceiling' },
];

export const HULL_TURRET_SITES: readonly TurretSite[] = [
  { passTime: bar(23.3), x: 7, y: -5, mount: 'deck', fireAfter: 1.0 },
  { passTime: bar(24.45), x: -16, y: 6, mount: 'mast' },
  { passTime: bar(24.9), x: -2, y: -5, mount: 'deck' },
  { passTime: bar(25.8), x: -5, y: -5.5, mount: 'deck', fireAfter: 1.0 },
  { passTime: bar(26.95), x: 14, y: 6.5, mount: 'mast', fireAfter: 0.9 },
  { passTime: bar(27.4), x: -6, y: -5, mount: 'deck' },
];

export const GENERATOR_SITES: readonly GeneratorSite[] = [
  { index: 0, passTime: bar(24.0), x: -11, y: 0.5 },
  { index: 1, passTime: bar(25.25), x: 12, y: 2.5 },
  { index: 2, passTime: bar(26.5), x: -12.5, y: 3.5 },
  { index: 3, passTime: bar(27.7), x: 10.5, y: 0 },
];

// The escort picket: fighters holding station around the come-about. They are
// fixed in space (a camera-paced fighter would be swung sideways faster than
// a shot can follow), so the turn sweeps the whole line across the frame.
export const PICKET_SITES: readonly PicketSite[] = [
  { passTime: bar(29.9), x: -6, y: 5 },
  { passTime: bar(30.05), x: 7, y: -4 },
  { passTime: bar(30.2), x: -3, y: -7 },
  { passTime: bar(30.4), x: 8, y: 6 },
  { passTime: bar(30.55), x: -8, y: -1 },
  { passTime: bar(30.7), x: 4, y: 8 },
  { passTime: bar(30.85), x: 9, y: -6 },
  { passTime: bar(31.0), x: -5, y: 3 },
];

export const CORE_SITES: readonly CoreSite[] = [
  { index: 0, x: -11, y: -1.5 },
  { index: 1, x: 0, y: 5 },
  { index: 2, x: 11, y: -1.5 },
];

export function turretWorldPosition(site: TurretSite) {
  return flightPoint(site.passTime, site.x, site.y);
}

export function generatorWorldPosition(site: GeneratorSite) {
  return flightPoint(site.passTime, site.x, site.y);
}

export function coreWorldPosition(site: CoreSite) {
  return flightPoint(FINALE_TIME, site.x, site.y, CORE_STANDOFF);
}

// ---- spawn timeline ------------------------------------------------------------

const STEP = BROADSIDE_TIME.stepSeconds;
const FAR_DEPTH = 66;
const AHEAD_DEPTH = 124;

type Entry = 'left' | 'right' | 'top' | 'bottom' | 'ahead' | 'split';

function entryPoint(slot: Slot, entry: Entry): Slot {
  switch (entry) {
    case 'left':
      return [-1.5, slot[1] + 0.25];
    case 'right':
      return [1.5, slot[1] + 0.25];
    case 'top':
      return [slot[0] * 0.5, 1.5];
    case 'bottom':
      return [slot[0] * 0.5, -1.5];
    case 'split':
      return [slot[0] < 0 ? -1.5 : 1.5, slot[1] * 0.6];
    case 'ahead':
      return [slot[0] * 0.16, slot[1] * 0.16 + 0.04];
  }
}

type DartWave = {
  entry: Entry;
  hold?: number;
  depth?: number;
  /** Units of range closed per second after settling; pass an overtake rate on the fast stretches. */
  closing?: number;
  /** 16th-note steps between members; the wave arrives as a rhythm. */
  stagger?: number;
  enter?: number;
  /** Range the wave first appears at; shorten it when a hull sits dead ahead. */
  farDepth?: number;
  sleeper?: boolean;
};

function darts(at: number, slots: readonly Slot[], wave: DartWave): BroadsideSpawnEntry[] {
  const hold = wave.hold ?? 3.4;
  const enter = wave.enter ?? (wave.entry === 'ahead' ? 1.25 : 0.85);
  // A fighter being overtaken slides out of frame before its hold is up.
  const window = hold * ((wave.closing ?? 0) > 5 ? 0.66 : 1);
  return slots.map((slot, index) => ({
    time: at + index * (wave.stagger ?? 2) * STEP,
    kind: 'dart' as const,
    data: {
      role: 'dart' as const,
      slot,
      from: entryPoint(slot, wave.entry),
      enter,
      hold,
      depth: wave.depth ?? 29,
      farDepth: wave.farDepth ?? (wave.entry === 'ahead' ? AHEAD_DEPTH : FAR_DEPTH),
      closing: wave.closing ?? 1.15,
      arc: wave.entry === 'ahead' ? 0 : (index % 2 === 0 ? 0.45 : -0.3),
      seed: at * 3.1 + index * 1.7,
      sleeper: wave.sleeper,
      engagement: { leadSeconds: window, windowSeconds: window },
    },
  }));
}

type WeaverRun = { from: Slot; to: Slot; phase?: number; radius?: number };

function weavers(at: number, hold: number, runs: readonly WeaverRun[], options: { depth?: number; depthTo?: number; stagger?: number; window?: number } = {}): BroadsideSpawnEntry[] {
  const depth = options.depth ?? 28;
  const window = hold * (options.window ?? ((options.depthTo ?? depth) < depth ? 0.5 : 0.74));
  return runs.map((run, index) => ({
    time: at + index * (options.stagger ?? 0) * STEP,
    kind: 'weaver' as const,
    data: {
      role: 'weaver' as const,
      from: run.from,
      to: run.to,
      hold,
      depth,
      depthTo: options.depthTo ?? depth,
      radius: run.radius ?? 3.1,
      rate: 2.6,
      phase: run.phase ?? index * Math.PI,
      engagement: { leadSeconds: window, windowSeconds: window },
    },
  }));
}

function gunships(at: number, slots: readonly Slot[], options: { hold?: number; shots?: number } = {}): BroadsideSpawnEntry[] {
  const hold = options.hold ?? 4.3;
  return slots.map((slot, index) => ({
    time: at + index * 4 * STEP,
    kind: 'gunship' as const,
    hitPoints: 3,
    data: {
      role: 'gunship' as const,
      slot,
      hold,
      depth: 33,
      shots: options.shots ?? 2,
      seed: at * 1.9 + index * 2.3,
      engagement: { leadSeconds: hold, windowSeconds: hold },
    },
  }));
}

function pickets(sites: readonly PicketSite[]): BroadsideSpawnEntry[] {
  return sites.map((site, index) => ({
    time: site.passTime - PICKET_WAKE,
    kind: 'dart' as const,
    data: { role: 'picket' as const, site, seed: index * 2.4, engagement: { leadSeconds: PICKET_WAKE * 0.8, windowSeconds: PICKET_WAKE * 0.8 } },
  }));
}

function turrets(sites: readonly TurretSite[], wake: number): BroadsideSpawnEntry[] {
  return sites.map((site) => ({
    time: site.passTime - wake,
    kind: 'turret' as const,
    data: { role: 'turret' as const, site, engagement: { leadSeconds: wake * EMPLACEMENT_WINDOW, windowSeconds: wake * EMPLACEMENT_WINDOW } },
  }));
}

function buildTimeline(coreEntries: BroadsideSpawnEntry[]): BroadsideSpawnEntry[] {
  return [
    // --- Launch. The first wing resolves out of the battle as the bow falls away.
    ...darts(bar(2), [[-0.6, 0.28], [-0.22, -0.12], [0.22, -0.12], [0.6, 0.28]], { entry: 'ahead', hold: 3.7, stagger: 4 }),

    // --- The gaps (bars 3–7): formations first, one idea every bar and a half.
    ...darts(bar(3.75), [[0.8, 0.3], [0.42, 0.52], [0, 0.6], [-0.42, 0.52], [-0.8, 0.3]], { entry: 'top', hold: 3.0 }),
    ...weavers(bar(5), 3.2, [
      { from: [-1.25, -0.45], to: [1.25, -0.2] },
      { from: [-1.25, -0.45], to: [1.25, -0.2] },
    ]),
    ...gunships(bar(5.75), [[-0.62, 0.46]], { hold: 3.8, shots: 1 }),
    ...darts(bar(6.25), [[0.32, -0.3], [0.58, -0.48], [0.84, -0.66]], { entry: 'right', hold: 2.9 }),

    // --- Crossfire (bars 7–11): out of the corkscrew into a full six, then braids.
    ...darts(bar(7.75), [[0.5, 0.32], [0, 0.64], [-0.5, 0.32], [-0.5, -0.32], [0, -0.64], [0.5, -0.32]], { entry: 'ahead', hold: 3.2, farDepth: 72 }),
    // The friendly cruiser's stern is filling the left of the frame by now,
    // so the braid crosses on the right and leaves over and under.
    ...weavers(bar(9), 3.1, [
      { from: [1.25, 0.55], to: [-0.1, -1.35] },
      { from: [1.25, 0.55], to: [-0.1, -1.35] },
      { from: [1.25, -0.55], to: [-0.1, 1.35] },
      { from: [1.25, -0.55], to: [-0.1, 1.35] },
    ]),
    ...gunships(bar(9.5), [[0, 0.5]], { hold: 3.6, shots: 1 }),

    // --- Broadside (bars 11–15): the cruiser owns the left of the frame, so
    // everything arrives from the right, above, or dead ahead.
    ...darts(bar(11.25), [[-0.3, -0.42], [-0.1, -0.25], [0.1, -0.08], [0.3, 0.14], [0.52, 0.36], [0.74, 0.58]], { entry: 'right', hold: 2.9, depth: 46, closing: 13.5 }),
    ...weavers(bar(12.4), 2.9, [
      { from: [0.27, 1.35], to: [0.2, -1.35], phase: 0 },
      { from: [0.56, 1.35], to: [0.5, -1.35], phase: 2.1 },
      { from: [0.86, 1.35], to: [0.8, -1.35], phase: 4.2 },
    ], { stagger: 2, depth: 52, depthTo: 14 }),
    // Last of the flank: low, because the carrier's prow is about to fill the sky.
    ...darts(bar(13.0), [[0.1, 0.3], [-0.24, -0.1], [0.5, -0.06], [0.14, -0.5]], { entry: 'right', hold: 2.3, depth: 44, closing: 15 }),

    // --- The belly (bars 15–19): ventral turrets in rows, fighters dropping
    // into the channel between the keels.
    ...turrets(BELLY_TURRET_SITES, BELLY_WAKE),
    ...darts(bar(16.5), [[-0.52, -0.5], [-0.18, -0.64], [0.18, -0.64], [0.52, -0.5]], { entry: 'ahead', hold: 3.0, depth: 26, farDepth: 78 }),

    // --- The eye (bars 19–22): six cold fighters adrift between the lines.
    ...darts(bar(19.5), [[-0.82, 0.08], [-0.5, 0.46], [-0.17, 0.62], [0.17, 0.62], [0.5, 0.46], [0.82, 0.08]], {
      entry: 'ahead',
      hold: 4.5,
      depth: 31,
      enter: 2.2,
      stagger: 4,
      sleeper: true,
    }),

    // --- Flagship, first pass (bars 22–28).
    ...GENERATOR_SITES.map((site): BroadsideSpawnEntry => ({
      time: site.passTime - GENERATOR_WAKE,
      kind: 'generator',
      hitPoints: 3,
      data: { role: 'generator', site, engagement: { leadSeconds: GENERATOR_WAKE * EMPLACEMENT_WINDOW, windowSeconds: GENERATOR_WAKE * EMPLACEMENT_WINDOW } },
    })),
    ...turrets(HULL_TURRET_SITES, HULL_TURRET_WAKE),
    ...darts(bar(25), [[-0.4, 0.62], [0, 0.74], [0.4, 0.62]], { entry: 'top', hold: 2.8 }),

    // --- Escorts (bars 28–31): they pour off the flagship as the rail comes around.
    ...darts(bar(27.9), [[-0.72, 0.42], [-0.36, 0.1], [0, 0.5], [0.36, 0.1], [0.72, 0.42], [0, -0.36]], { entry: 'left', hold: 2.4, depth: 40, closing: 11 }),
    ...pickets(PICKET_SITES),

    // --- Flagship, second pass (bars 31–36): two chasers braid down the
    // trench, then the cores.
    ...weavers(bar(31.5), 2.5, [
      { from: [-0.16, 0.1], to: [0.12, -0.04], radius: 2.6 },
      { from: [-0.16, 0.1], to: [0.12, -0.04], radius: 2.6 },
    ], { depth: 84, depthTo: 9, window: 0.8 }),
    ...coreEntries,
  ];
}

function createCoreEntries(): BroadsideSpawnEntry[] {
  return CORE_SITES.map((site) => ({
    time: CORES_TIME - BROADSIDE_TIME.barSeconds * 0.25 + site.index * 2 * STEP,
    kind: 'core' as const,
    hitStages: [CORE_SHELL_HP, CORE_HEART_HP],
    data: { role: 'core' as const, site },
  }));
}

export function createBroadsideTimeline() {
  const coreEntries = createCoreEntries();
  const timeline = buildTimeline(coreEntries).sort((a, b) => a.time - b.time);
  return { timeline, coreEntries };
}

// ---- scoring --------------------------------------------------------------------

const KILL_SCORE: Record<BroadsideEnemyKind, number> = {
  dart: 100,
  weaver: 140,
  gunship: 320,
  turret: 160,
  generator: 700,
  core: 1500,
  bolt: 40,
};

// ---- gameplay ---------------------------------------------------------------------

export function createBroadsideGameplay(bus: EventBus): LockOnRunnerLevel<BroadsideEnemyKind, BroadsideSpawnData> {
  const { timeline, coreEntries } = createBroadsideTimeline();
  const flagship = createFlagshipDirector(bus, coreEntries);

  const interceptions = new Set<number>();
  let hitsTaken = 0;
  let boltsDowned = 0;
  let perfectVolleys = 0;

  bus.on('runstart', () => {
    interceptions.clear();
    hitsTaken = 0;
    boltsDowned = 0;
    perfectVolleys = 0;
    view.time = -1;
  });
  bus.on('playerhit', () => {
    hitsTaken += 1;
  });
  bus.on('fire', ({ enemyId }) => {
    interceptions.add(enemyId);
  });
  bus.on('kill', ({ enemyId }) => {
    interceptions.delete(enemyId);
  });
  bus.on('miss', ({ enemyId }) => {
    interceptions.delete(enemyId);
  });

  const scratch = new Vector3();
  const lookTarget = new Vector3();

  /** Crimson point-defense bolt, launched from a world position and flown in the camera's frame. */
  function fireBolt(context: BroadsideUpdate, from: Vector3) {
    if (flagship.settled()) return;
    const frame = viewFrame(context.curve, context.runTime);
    scratch.copy(from).sub(frame.position);
    const depth = scratch.dot(frame.forward);
    if (depth < 10) return;
    context.spawnEnemy({
      time: context.runTime,
      kind: 'bolt',
      countsTowardTotal: false,
      data: {
        role: 'bolt',
        x: scratch.dot(frame.right),
        y: scratch.dot(frame.up),
        depth,
        closing: MathUtils.clamp(depth / 3.0, 10, 30),
        spin: from.x * 0.37 + from.z * 0.11,
        lastAge: 0,
        impact: {},
      },
    });
  }

  function turnLag(context: BroadsideUpdate, depth: number) {
    const scale = MathUtils.clamp(depth / 30, 0, 1.6) * TURN_LAG;
    return { x: -flightYawRateAt(context.runTime) * scale, y: -flightPitchRateAt(context.runTime) * scale };
  }

  // ---- dart: swoops into a formation slot, holds it, breaks past the canopy ----

  function updateDart(context: BroadsideUpdate, data: Extract<BroadsideSpawnData, { role: 'dart' }>) {
    const { enemy, age, runTime, curve } = context;
    const breakT = MathUtils.clamp((age - data.hold) / BREAK_SECONDS, 0, 1);
    if (breakT >= 1) return true;

    const frame = viewFrame(curve, runTime);
    const enterT = MathUtils.clamp(age / data.enter, 0, 1);
    const eased = 1 - (1 - enterT) ** 3;
    const dx = data.slot[0] - data.from[0];
    const dy = data.slot[1] - data.from[1];
    // The swoop bows sideways off the straight line, so a wave fans in on arcs.
    const bulge = Math.sin(enterT * Math.PI) * data.arc * (1 - enterT * 0.5);
    let sx = data.from[0] + dx * eased - dy * bulge;
    let sy = data.from[1] + dy * eased + dx * bulge * 0.6;
    // After the swoop the lateral offset is frozen at the slot's range, so a
    // fighter being overtaken slides out toward the frame edge as it nears.
    const spread = MathUtils.lerp(data.farDepth, data.depth, eased);
    let depth = spread - Math.max(0, age - data.enter) * data.closing;

    if (data.sleeper) {
      // Engines cold: no formation-keeping, just a slow shared drift.
      sx += Math.sin(age * 0.5 + data.seed) * 0.018;
      sy += Math.cos(age * 0.42 + data.seed * 1.3) * 0.022;
    } else {
      sx += Math.sin(age * 1.9 + data.seed) * 0.024 * eased;
      sy += Math.cos(age * 2.6 + data.seed * 1.7) * 0.034 * eased;
    }

    const side = data.slot[0] === 0 ? (Math.sin(data.seed * 7.3) > 0 ? 1 : -1) : Math.sign(data.slot[0]);
    if (breakT > 0) {
      const b = breakT * breakT;
      sx += side * b * 0.75;
      sy += (data.slot[1] >= 0 ? 1 : -1) * b * 0.4;
      depth = MathUtils.lerp(depth, -8, b);
    }

    const lag = turnLag(context, depth);
    placeInView(enemy.mesh.position, frame, sx * spread * X_SPAN + lag.x * eased, sy * spread * Y_SPAN + lag.y * eased, depth);

    if (data.sleeper) {
      enemy.mesh.rotation.set(age * 0.31 + data.seed, age * 0.23 + data.seed * 2, age * 0.17);
      enemy.mesh.userData.cold = true;
    } else {
      enemy.mesh.lookAt(frame.position);
      const swoop = (1 - eased) * Math.sign(dx || 1) * -1.15;
      enemy.mesh.rotateZ(swoop + Math.sin(age * 1.9 + data.seed) * 0.12 + breakT * side * -2.6);
    }
    enemy.mesh.userData.thrust = data.sleeper ? 0 : 0.6 + (1 - eased) * 0.4 + breakT;
    return false;
  }

  // ---- weaver: never holds still — a helix drawn across (or straight down) the frame ----

  function updateWeaver(context: BroadsideUpdate, data: Extract<BroadsideSpawnData, { role: 'weaver' }>) {
    const { enemy, age, runTime, curve } = context;
    const p = age / data.hold;
    if (p >= 1) return true;
    const frame = viewFrame(curve, runTime);

    // Range falls from depth to depthTo across the run (an overtake when the
    // two differ); the lateral track is laid out at the starting range.
    const depth = MathUtils.lerp(data.depth, data.depthTo, p) + (1 - MathUtils.smoothstep(p, 0, 0.22)) * 14;
    const spread = data.depth === data.depthTo ? depth : Math.min(data.depth, 46);
    const travel = p * p * (3 - 2 * p) * 0.35 + p * 0.65;

    const sx = MathUtils.lerp(data.from[0], data.to[0], travel);
    const sy = MathUtils.lerp(data.from[1], data.to[1], travel);
    const phase = data.phase + age * data.rate;
    const radius = data.radius * MathUtils.smoothstep(p, 0, 0.12);
    const lag = turnLag(context, depth);
    placeInView(
      enemy.mesh.position,
      frame,
      sx * spread * X_SPAN + Math.cos(phase) * radius + lag.x,
      sy * spread * Y_SPAN + Math.sin(phase) * radius + lag.y,
      depth,
    );

    // Tail-on: it is running with you, wings rolling around its own helix.
    lookTarget.copy(enemy.mesh.position).addScaledVector(frame.forward, 12).addScaledVector(frame.right, (data.to[0] - data.from[0]) * 3);
    enemy.mesh.lookAt(lookTarget);
    enemy.mesh.rotateZ(-phase - Math.PI / 2);
    enemy.mesh.userData.thrust = 1;
    return false;
  }

  // ---- gunship: drops in, strafes, telegraphs, and shoots back ----

  function updateGunship(context: BroadsideUpdate, data: Extract<BroadsideSpawnData, { role: 'gunship' }>) {
    const { enemy, age, runTime, curve } = context;
    const leaveT = MathUtils.clamp((age - data.hold) / 0.9, 0, 1);
    if (leaveT >= 1) return true;
    const frame = viewFrame(curve, runTime);

    const enterT = MathUtils.clamp(age / 1.1, 0, 1);
    const eased = 1 - (1 - enterT) ** 3;
    const strafe = Math.sin(age * 0.95 + data.seed) * 0.17 * eased;
    const sx = data.slot[0] + strafe;
    let sy = MathUtils.lerp(data.slot[1] >= 0 ? 1.5 : -1.5, data.slot[1], eased) + Math.sin(age * 1.4 + data.seed * 2) * 0.03;
    let depth = MathUtils.lerp(60, data.depth, eased);
    if (leaveT > 0) {
      sy += (data.slot[1] >= 0 ? 1 : -1) * leaveT * leaveT * 1.5;
      depth += leaveT * 14;
    }

    const fire = context.enemyState(() => ({ nextAt: 1.75, fired: 0, recoil: 0 }));
    const untilShot = fire.nextAt - age;
    const armed = fire.fired < data.shots && leaveT === 0;
    enemy.mesh.userData.charge = armed ? MathUtils.clamp(1 - untilShot / 0.75, 0, 1) : 0;
    // Rear back while charging, lunge on the shot.
    if (armed && untilShot < 0.75) depth += (0.75 - Math.max(0, untilShot)) * 3.2;
    fire.recoil = Math.max(0, fire.recoil - 0.05);
    depth -= fire.recoil * 3;

    const lag = turnLag(context, depth);
    placeInView(enemy.mesh.position, frame, sx * depth * X_SPAN + lag.x, sy * depth * Y_SPAN + lag.y, depth);
    enemy.mesh.lookAt(frame.position);
    enemy.mesh.rotateZ(Math.cos(age * 0.95 + data.seed) * -0.32 * eased);

    if (armed && age >= fire.nextAt) {
      fire.fired += 1;
      fire.nextAt = age + 1.75;
      fire.recoil = 1;
      fireBolt(context, enemy.mesh.position);
    }
    enemy.mesh.userData.thrust = 0.5;
    return false;
  }

  // ---- picket: a fighter holding station in space; the turn sweeps it across the frame ----

  function updatePicket(context: BroadsideUpdate, data: Extract<BroadsideSpawnData, { role: 'picket' }>) {
    const { enemy, age, runTime, camera } = context;
    const state = context.enemyState(() => ({ position: flightPoint(data.site.passTime, data.site.x, data.site.y) }));
    enemy.mesh.position.copy(state.position);
    enemy.mesh.position.x += Math.sin(age * 1.6 + data.seed) * 0.7;
    enemy.mesh.position.y += Math.cos(age * 2.1 + data.seed * 1.3) * 0.6;
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(Math.sin(age * 1.6 + data.seed) * 0.4);
    enemy.mesh.userData.thrust = 0.35;
    return runTime > data.site.passTime - 0.1;
  }

  // ---- turret: bolted to a hull, tracks the canopy, is overtaken ----

  function updateTurret(context: BroadsideUpdate, data: Extract<BroadsideSpawnData, { role: 'turret' }>) {
    const { enemy, age, runTime, camera } = context;
    const state = context.enemyState(() => ({ position: turretWorldPosition(data.site), fired: false }));
    enemy.mesh.position.copy(state.position);
    enemy.mesh.lookAt(camera.position);
    const fireAfter = data.site.fireAfter;
    if (fireAfter !== undefined && !state.fired) {
      enemy.mesh.userData.charge = MathUtils.clamp(1 - (fireAfter - age) / 0.6, 0, 1);
      if (age >= fireAfter) {
        state.fired = true;
        fireBolt(context, state.position);
      }
    } else {
      enemy.mesh.userData.charge = 0;
    }
    return runTime > data.site.passTime - 0.1;
  }

  // ---- generator: a shield emitter on the flagship's hull; three hits ----

  function updateGenerator(context: BroadsideUpdate, data: Extract<BroadsideSpawnData, { role: 'generator' }>) {
    const { enemy, runTime } = context;
    const state = context.enemyState(() => ({ position: generatorWorldPosition(data.site) }));
    enemy.mesh.position.copy(state.position);
    enemy.mesh.quaternion.identity();
    return runTime > data.site.passTime - 0.12;
  }

  // ---- core: the flagship's power systems, shell then heart, on a deadline ----

  function updateCore(context: BroadsideUpdate, data: Extract<BroadsideSpawnData, { role: 'core' }>) {
    const { enemy, age, runTime } = context;
    const state = context.enemyState(() => ({ position: coreWorldPosition(data.site), nextShot: 1.3 + data.site.index * 0.9 }));
    enemy.mesh.position.copy(state.position);
    enemy.mesh.quaternion.identity();
    enemy.mesh.rotation.y = Math.PI;
    enemy.mesh.userData.stage = enemy.hitStageIndex;
    enemy.mesh.userData.stageCount = enemy.hitStageCount;
    if (runTime >= FINALE_TIME) return true;
    if (age >= state.nextShot && runTime < FINALE_TIME - 1.4) {
      state.nextShot = age + 2.5;
      fireBolt(context, state.position);
    }
    return false;
  }

  // ---- bolt: flown in the camera frame so it closes at the same rate at any airspeed ----

  function updateBolt(context: BroadsideUpdate, data: Extract<BroadsideSpawnData, { role: 'bolt' }>) {
    const { enemy, age, runTime, curve, camera, damagePlayer } = context;
    const dt = Math.max(0, age - data.lastAge);
    data.lastAge = age;
    const frame = viewFrame(curve, runTime);

    if (data.impact.impactAt === undefined) {
      data.depth -= data.closing * dt;
      const pull = 1 - Math.exp(-dt * 1.7);
      data.x += (0 - data.x) * pull;
      data.y += (0 - data.y) * pull;
    }
    const wobble = Math.min(1, data.depth / 30) * 0.5;
    placeInView(scratch, frame, data.x + Math.cos(age * 7 + data.spin) * wobble, data.y + Math.sin(age * 7 + data.spin) * wobble, data.depth);

    const impact = updateHostileShotImpact({
      age,
      camera,
      position: scratch,
      velocity: lookTarget.set(0, 0, 0),
      state: data.impact,
      intercepted: interceptions.delete(enemy.id),
      config: { hitDistance: 2.6, impactBrake: 0.4, damageDistance: 0.7 },
    });
    enemy.mesh.position.copy(scratch);
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(age * 9);
    if (impact.phase === 'braking') {
      if (impact.damaged) {
        damagePlayer(1);
        return true;
      }
      return false;
    }
    return data.depth < -2 || age > 7;
  }

  return {
    duration: BROADSIDE_DURATION,
    bpm: BROADSIDE_BPM,
    playerHealth: BROADSIDE_PLAYER_HEALTH,
    createRail: createBroadsideRail,
    spawnTimeline: timeline,
    easeRunProgress: flightProgress,
    startWord: 'LAUNCH',
    replayWord: 'SORTIE',
    // A fighter's guns: volleys resolve inside a beat instead of ramping out
    // to the bar line, so a six-lock release is a sixteenth-note run and two
    // of them fit in the trench's last three bars.
    timing: {
      shotDelay: { maxGridSeconds: 0.4, gridRampGapGrowthThirtyseconds: 1 },
    },
    updateEnemy(context) {
      const data = context.enemy.entry.data;
      // Once the flagship is dead (or has sealed its cores), the stage clears
      // for the pull-out.
      if (flagship.settled() && data.role !== 'core') return true;
      switch (data.role) {
        case 'dart':
          return updateDart(context, data);
        case 'weaver':
          return updateWeaver(context, data);
        case 'picket':
          return updatePicket(context, data);
        case 'gunship':
          return updateGunship(context, data);
        case 'turret':
          return updateTurret(context, data);
        case 'generator':
          return updateGenerator(context, data);
        case 'core':
          return updateCore(context, data);
        case 'bolt':
          return updateBolt(context, data);
      }
    },
    scoreForKill(volleySize, enemy) {
      if (enemy.kind === 'bolt') boltsDowned += 1;
      const multiplier = 1 + Math.max(0, volleySize - 1) * 0.16;
      return Math.round(KILL_SCORE[enemy.kind] * multiplier);
    },
    scoreForHit: () => 60,
    scoreForVolley(results) {
      if (results.length < 4 || !results.every((result) => result.killed)) return 0;
      if (results.length === 6) {
        perfectVolleys += 1;
        return 600;
      }
      return results.length * 70;
    },
    rankForRun(score, kills, totalEnemies) {
      const clearRate = totalEnemies === 0 ? 0 : kills / totalEnemies;
      const destroyed = flagship.outcome() === 'destroyed';
// S is the whole sortie: every generator, the flagship, and volleys big
      // enough to push past what single shots can score.
      if (destroyed && flagship.generatorsDestroyed() === GENERATOR_SITES.length && score >= 22000 && clearRate >= 0.85) return 'S';
      if (destroyed && score >= 14000 && clearRate >= 0.6) return 'A';
      if (destroyed || (score >= 9500 && clearRate >= 0.5)) return 'B';
      if (score >= 4000 && clearRate >= 0.22) return 'C';
      return 'D';
    },
    detailsForRun() {
      const hull = Math.max(0, BROADSIDE_PLAYER_HEALTH - hitsTaken);
      const lines = [`Hull ${hull}/${BROADSIDE_PLAYER_HEALTH}`];
      const outcome = flagship.summaryLine();
      if (outcome) lines.push(outcome);
      if (perfectVolleys > 0) lines.push(`${perfectVolleys} full broadside${perfectVolleys === 1 ? '' : 's'}`);
      if (boltsDowned > 0) lines.push(`${boltsDowned} bolt${boltsDowned === 1 ? '' : 's'} intercepted`);
      return lines;
    },
  };
}
