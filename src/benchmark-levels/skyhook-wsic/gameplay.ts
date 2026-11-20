import { CatmullRomCurve3, MathUtils, Quaternion, Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import type {
  LockOnAttractCameraUpdate,
  LockOnCameraEffectsUpdate,
  LockOnEnemyUpdate,
  LockOnRunnerLevel,
  LockOnSpawnEntry,
} from '../../engine/lock-on-runner';
import { createSpeedProfile } from '../../engine/speed-profile';
import type { EventBus } from '../../events';
import { breaker, createBreaker, createBreakerEntries } from './breaker';
import { BEAT, SKYHOOK_WSIC_BPM, SKYHOOK_WSIC_RUN_DURATION, bar } from './timing';

// SKYHOOK — sixty seconds up a space elevator, riding gun for the climber car.
//
//   Squall   (bars 0–4)    In the weather, looking up the tether. Kites ride
//                          the gusts across the sky; the first spinner comes
//                          down the line for the car.
//   Storm    (bars 4–8)    Thicker, lightning-lit. Latchers walk the tether on
//                          the beat. A six-kite gust front before the deck.
//   Blue     (bars 8–12)   Punch through the cloud deck. The camera cranes out:
//                          the cloud sea falls away, the horizon appears.
//   Thinning (bars 12–16)  Blue to indigo. The last kites stall in thin air;
//                          vacuum-hardened pickers arrive on cold-gas hops.
//   Vacuum   (bars 16–20)  Black sky. Pickers close on the car in formation.
//   Breaker  (bars 20–29)  Something huge latches on far above and climbs down
//                          the tether, one beat at a time. Kill it before it
//                          reaches the car.
//   Dock     (bars 29–32)  The station opens overhead and takes the car.
//
// World frame: the tether runs along -Z ("up"). The camera rides a straight
// rail beside it; where it looks is an authored crane move (RIG_KEYS), so the
// same run can look up the line in the storm, out across the horizon in the
// blue, and back up the line when the Breaker arrives.

export { SKYHOOK_WSIC_BPM, SKYHOOK_WSIC_RUN_DURATION } from './timing';
export const SKYHOOK_PLAYER_HEALTH = 6;

export type SkyhookEnemyKind =
  | 'kite'
  | 'spinner'
  | 'latcher'
  | 'picker'
  | 'bolt'
  | 'clamp'
  | 'breaker'
  | 'director';

type V2 = readonly [number, number];
type V3 = readonly [number, number, number];

// Timeline data is immutable; per-enemy runtime state lives in enemyState bags.
export type SkyhookSpawnData =
  | {
      role: 'kite';
      from: V2;
      to: V2;
      depth: V2;
      cross: number;
      hang: number;
      arc: number;
      sway: number;
      seed: number;
      dive?: 'you' | 'car';
      sink?: number;
    }
  | { role: 'spinner'; h0: number; r0: number; turns: number; dir: 1 | -1; life: number }
  | { role: 'latcher'; h0: number; step: number; side: number }
  | { role: 'picker'; path: readonly V3[]; hopBeats: number; end: 'leave' | 'grapple'; fireAt?: number; fireTarget?: 'you' | 'car'; seed: number }
  | { role: 'bolt'; target: 'you' | 'car'; start?: V3; startRel?: Vector3; flight: number }
  | { role: 'clamp'; socket: number }
  | { role: 'core' }
  | { role: 'director' };

export type SkyhookSpawnEntry = LockOnSpawnEntry<SkyhookEnemyKind, SkyhookSpawnData>;
export type SkyhookUpdate = LockOnEnemyUpdate<SkyhookEnemyKind, SkyhookSpawnData>;

// ---- climb speed → rail ------------------------------------------------------

// The climb the player feels, in metres per second. The scenery scrolls past
// the rig at this speed (see visuals); the breakout kick and the station
// arrest are the two places it changes hard.
const SPEED_KEYS: Array<[number, number]> = [
  [bar(0), 36],
  [bar(4), 50],
  [bar(7.5), 58],
  [bar(8.2), 118], // the kick out of the cloud deck
  [bar(9.6), 92],
  [bar(12), 108],
  [bar(16), 132],
  [bar(20), 150],
  [bar(29), 150],
  [bar(30.4), 62], // station arrest
  [bar(31.5), 9],
  [bar(32), 1.2],
];

const speedProfile = createSpeedProfile(SPEED_KEYS, SKYHOOK_WSIC_RUN_DURATION);
export const climbSpeedAt = speedProfile.speedAt;

function integrateSpeed() {
  const samples = 1200;
  const dt = SKYHOOK_WSIC_RUN_DURATION / samples;
  let sum = 0;
  for (let i = 0; i < samples; i += 1) sum += climbSpeedAt((i + 0.5) * dt) * dt;
  return sum;
}

/** Total metres of tether climbed in a run. */
export const SKYHOOK_CLIMB_LENGTH = integrateSpeed();

// The rail the camera physically rides is the same climb at 1:30. Everything
// in the fight — car, targets, the Breaker — rides the rig, and the engine's
// homing shots fly in world space: a rig that really moved at 150 m/s would
// drag every target away from every shot. So the rig creeps, and the sky,
// clouds, collars and debris scroll past it at the full climb speed instead.
const RAIL_SCALE = 1 / 30;
export const SKYHOOK_RAIL_LENGTH = SKYHOOK_CLIMB_LENGTH * RAIL_SCALE;

export function skyhookRunProgress(time: number, duration = SKYHOOK_WSIC_RUN_DURATION) {
  return speedProfile.runProgress(time, duration);
}

/** Metres climbed since START. */
export const climbedAt = (time: number) => SKYHOOK_CLIMB_LENGTH * skyhookRunProgress(time);

export function createSkyhookWsicRail() {
  const points = [0, 1, 2, 3, 4].map((i) => new Vector3(0, 0, (-SKYHOOK_RAIL_LENGTH * i) / 4));
  return new CatmullRomCurve3(points, false, 'catmullrom', 0.5);
}

// ---- the camera rig ----------------------------------------------------------

export type RigPose = {
  /** Camera tilt away from straight up the tether, radians. 0 looks up the line, PI/2 looks at the horizon. */
  tilt: number;
  /** Horizontal distance from the camera to the tether. */
  tetherOut: number;
  /** Height of the car above the camera along the tether. */
  carUp: number;
};

// [bar, tilt degrees, tether distance, car height]. Eased between keys.
const RIG_KEYS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 28, 9, 10.4],
  [7.6, 28, 9, 10.4],
  [9.6, 76, 13.5, 1.7], // crane out over the cloud sea
  [16, 84, 14, -0.2],
  [20.1, 94, 14, -2.7], // level with the car, planet below
  [21.9, 26, 9, 10.4], // tilt up to find the Breaker
  [28.6, 24, 9, 10.4],
  [30.6, 6, 6, 11.5],
  [31.6, 0, 4.5, 13.5], // straight up into the dock
  [32, 0, 4.5, 13.5],
];

export const ATTRACT_TILT = MathUtils.degToRad(RIG_KEYS[0][1]);
/** Height of the car's roof above its centre; where things land on it. */
export const CAR_TOP = 2.6;

const smooth = (x: number) => x * x * (3 - 2 * x);

export function rigPoseAt(time: number, target: RigPose = { tilt: 0, tetherOut: 0, carUp: 0 }): RigPose {
  const barTime = time / bar(1);
  let index = 1;
  while (index < RIG_KEYS.length - 1 && barTime > RIG_KEYS[index][0]) index += 1;
  const a = RIG_KEYS[index - 1];
  const b = RIG_KEYS[index];
  const t = smooth(MathUtils.clamp((barTime - a[0]) / Math.max(0.0001, b[0] - a[0]), 0, 1));
  target.tilt = MathUtils.degToRad(MathUtils.lerp(a[1], b[1], t));
  target.tetherOut = MathUtils.lerp(a[2], b[2], t);
  target.carUp = MathUtils.lerp(a[3], b[3], t);
  return target;
}

// Design frustum (62° vertical, 16:9). View-space placements are authored in
// these normalised units so "0.9" means "near the screen edge".
const TAN_V = Math.tan(MathUtils.degToRad(31));
const TAN_H = (TAN_V * 16) / 9;
const X_AXIS = new Vector3(1, 0, 0);

/** World point for a design-NDC position at a depth along the authored view. */
export function viewPoint(origin: Vector3, tilt: number, nx: number, ny: number, depth: number, target: Vector3) {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  const vx = nx * depth * TAN_H;
  const vy = ny * depth * TAN_V;
  return target.set(origin.x + vx, origin.y - s * depth + c * vy, origin.z - c * depth - s * vy);
}

/** Point on the tether `up` metres above the camera. */
export function tetherPoint(origin: Vector3, pose: RigPose, up: number, target: Vector3) {
  return target.set(origin.x, origin.y - pose.tetherOut, origin.z - up);
}

export function carPoint(origin: Vector3, pose: RigPose, target: Vector3) {
  return tetherPoint(origin, pose, pose.carUp, target);
}

const tiltQuaternion = new Quaternion();

/**
 * The crane move. The runner aims the camera up the rail; this pitches it to
 * the authored attitude. Pre-multiplying keeps the player's edge-look yawing
 * around the tilted view instead of the rail.
 */
export function applyRigTilt(camera: PerspectiveCamera, runTime: number, railLength: number) {
  const pose = rigPoseAt(runTime, scratchPose);
  // During the runner's one-second ease from the attract pose its own
  // look-at still carries most of the attract tilt; only add the remainder.
  let basePitch = 0;
  if (runTime < 1) {
    const eased = smooth(Math.min(1, runTime));
    const lookDistance = railLength * 0.025;
    basePitch = Math.atan2(
      (1 - eased) * Math.sin(ATTRACT_TILT),
      (1 - eased) * Math.cos(ATTRACT_TILT) + eased * lookDistance,
    );
  }
  tiltQuaternion.setFromAxisAngle(X_AXIS, -(pose.tilt - basePitch));
  camera.quaternion.premultiply(tiltQuaternion);
  camera.updateMatrixWorld();
}

const scratchPose: RigPose = { tilt: 0, tetherOut: 0, carUp: 0 };

// ---- spawn timeline ------------------------------------------------------------

type KiteRun = { from: V2; to: V2; hang?: number; arc?: number; dive?: 'you' | 'car'; sink?: number };
type KiteWave = { depth?: V2; cross?: number; stagger?: number; sway?: number };

const kites = (time: number, wave: KiteWave, runs: KiteRun[]): SkyhookSpawnEntry[] =>
  runs.map((run, index) => ({
    time: time + index * (wave.stagger ?? 0.25),
    kind: 'kite',
    data: {
      role: 'kite',
      from: run.from,
      to: run.to,
      depth: wave.depth ?? [27, 21],
      cross: wave.cross ?? 3.8,
      hang: run.hang ?? 0.35,
      arc: run.arc ?? 0,
      sway: wave.sway ?? 1,
      seed: time * 1.7 + index * 2.39,
      dive: run.dive,
      sink: run.sink,
    },
  }));

const spinner = (time: number, dir: 1 | -1, life = 5.6, h0 = 46, r0 = 7, turns = 1.6): SkyhookSpawnEntry => ({
  time,
  kind: 'spinner',
  data: { role: 'spinner', h0, r0, turns, dir, life },
});

/** Latchers walk down one step per beat and bite after `beats` steps. */
const latchers = (time: number, h0: number, beats: number, sides: number[]): SkyhookSpawnEntry[] =>
  sides.map((side, index) => ({
    time: time + index * BEAT,
    kind: 'latcher',
    hitPoints: 2,
    data: { role: 'latcher', h0, step: (h0 - CAR_TOP) / beats, side },
  }));

type PickerSpec = { path: V3[]; end?: 'leave' | 'grapple'; fireAt?: number; fireTarget?: 'you' | 'car'; delayBeats?: number };

const pickers = (time: number, hopBeats: number, specs: PickerSpec[]): SkyhookSpawnEntry[] =>
  specs.map((spec, index) => ({
    time: time + (spec.delayBeats ?? 0) * BEAT,
    kind: 'picker',
    hitPoints: 2,
    data: {
      role: 'picker',
      path: spec.path,
      hopBeats,
      end: spec.end ?? 'leave',
      fireAt: spec.fireAt,
      fireTarget: spec.fireTarget,
      seed: time + index * 1.93,
    },
  }));

const bolts = (time: number, flight: number, shots: Array<{ start: V3; target: 'you' | 'car' }>): SkyhookSpawnEntry[] =>
  shots.map((shot, index) => ({
    time: time + index * BEAT,
    kind: 'bolt',
    countsTowardTotal: false,
    data: { role: 'bolt', target: shot.target, start: shot.start, flight },
  }));

const mirrorPath = (path: V3[]): V3[] => path.map(([x, y, d]) => [-x, y, d] as const);

// A ring of pickers that tightens and turns one notch per hop.
function ringPath(angleDegrees: number, radii: number[], turnDegrees: number, depth: number): V3[] {
  return radii.map((radius, index) => {
    const angle = MathUtils.degToRad(angleDegrees + index * turnDegrees);
    return [Math.cos(angle) * radius * 0.62, -0.05 + Math.sin(angle) * radius, depth - index * 2] as const;
  });
}

// Corners of the square the bar-14 pickers trade places around.
const SQUARE: V2[] = [[-0.62, 0.5], [0.62, 0.5], [0.62, -0.62], [-0.62, -0.62]];
const squarePath = (corner: number): V3[] => {
  const at = (i: number): V3 => [SQUARE[i % 4][0], SQUARE[i % 4][1], 26];
  const off = (i: number): V3 => [SQUARE[i % 4][0] * 2.1, SQUARE[i % 4][1] * 2.3, 30];
  return [off(corner), at(corner), at(corner + 1), at(corner + 2), off(corner + 2)];
};

function buildTimeline(): SkyhookSpawnEntry[] {
  return [
    // --- Squall: learn the sweep. Kites cross on the wind and hang mid-gust.
    ...kites(bar(0.75), { cross: 4.0, stagger: 0.3 }, [
      { from: [-1.2, 0.62], to: [1.2, 0.42], hang: 0.34, arc: 0.12 },
      { from: [-1.2, 0.3], to: [1.2, 0.52], hang: 0.42, arc: -0.1 },
      { from: [-1.2, 0.02], to: [1.2, 0.2], hang: 0.3, arc: 0.14 },
    ]),
    ...kites(bar(1.75), { cross: 3.9, stagger: 0.3 }, [
      { from: [1.2, 0.0], to: [-1.2, 0.2], hang: 0.32, arc: 0.1 },
      { from: [1.2, 0.45], to: [-1.2, 0.25], hang: 0.4, arc: -0.12 },
      { from: [1.2, -0.3], to: [0.3, -1.3], hang: 0.4, arc: -0.12 },
    ]),
    // The first thing that wants the car: a spinner winding down the tether.
    spinner(bar(2.5), 1),
    ...kites(bar(3), { cross: 3.5, stagger: 0.18 }, [
      { from: [-0.15, 1.25], to: [-1.25, 0.0], hang: 0.5, arc: 0.1 },
      { from: [0.15, 1.25], to: [1.25, 0.0], hang: 0.5, arc: -0.1 },
      { from: [-0.35, 1.25], to: [-1.25, -0.62], hang: 0.56, arc: 0.16 },
      { from: [0.35, 1.25], to: [1.25, -0.62], hang: 0.56, arc: -0.16 },
    ]),

    // --- Storm: two layers crossing against each other on the lightning.
    ...kites(bar(4), { cross: 3.7, stagger: 0.2 }, [
      { from: [-1.2, 0.78], to: [1.2, 0.58], hang: 0.3 },
      { from: [-1.2, 0.56], to: [1.2, 0.36], hang: 0.36 },
      { from: [-1.2, 0.34], to: [1.2, 0.14], hang: 0.42 },
      { from: [1.2, -0.35], to: [0.28, -1.3], hang: 0.42, arc: -0.1 },
      { from: [-1.2, -0.6], to: [-0.3, -1.3], hang: 0.45, arc: 0.1 },
    ]),
    spinner(bar(4.25), -1),
    ...latchers(bar(5), 34, 12, [1, -1]),
    // Two that fold their wings and stoop at you.
    ...kites(bar(5.5), { cross: 2.0, stagger: 0.47, depth: [30, 20] }, [
      { from: [1.2, 0.75], to: [0.52, 0.36], dive: 'you' },
      { from: [-1.2, 0.72], to: [-0.5, 0.3], dive: 'you' },
    ]),
    spinner(bar(6), 1, 3.5, 30, 6, 1.1),
    spinner(bar(6.25), -1, 3.4, 30, 6, 1.1),
    // The gust front: six on one diagonal, one sweep, right before the deck.
    ...kites(bar(6.2), { cross: 2.9, stagger: 0.11, sway: 1.5 }, [
      { from: [-1.2, 0.8], to: [1.2, 0.95], hang: 0.3 },
      { from: [-1.2, 0.54], to: [1.2, 0.69], hang: 0.36 },
      { from: [-1.2, 0.28], to: [1.2, 0.43], hang: 0.42 },
      { from: [-1.2, 0.02], to: [1.2, 0.17], hang: 0.58 },
      { from: [-1.2, -0.24], to: [1.2, -0.09], hang: 0.64 },
      { from: [-1.2, -0.5], to: [1.2, -0.35], hang: 0.7 },
    ]),

    // (bars 7.7–8.5: clear — the cloud deck, the breakout, the crane-out)

    // --- Blue: sunlit air. A thermal column of kites climbs the right side.
    ...kites(bar(8.5), { cross: 3.6, stagger: 0.28, depth: [28, 22] }, [
      { from: [0.35, -1.25], to: [0.85, 1.25], hang: 0.45, arc: 0.2 },
      { from: [0.5, -1.25], to: [0.7, 1.25], hang: 0.5, arc: -0.2 },
      { from: [0.62, -1.25], to: [0.55, 1.25], hang: 0.55, arc: 0.2 },
      { from: [0.76, -1.25], to: [0.4, 1.25], hang: 0.6, arc: -0.2 },
      { from: [0.9, -1.25], to: [0.28, 1.25], hang: 0.65, arc: 0.2 },
    ]),
    ...latchers(bar(9.75), 12.5, 10, [1, -1]),
    // Three break off and dive on the car.
    ...kites(bar(10.5), { cross: 1.8, stagger: 0.47, depth: [28, 20] }, [
      { from: [-1.2, 0.6], to: [-0.55, 0.38], dive: 'car' },
      { from: [1.2, 0.42], to: [0.58, 0.2], dive: 'car' },
      { from: [-1.2, 0.05], to: [-0.62, -0.05], dive: 'car' },
    ]),
    // A rainbow arc over the top of the frame.
    ...kites(bar(11.25), { cross: 3.4, stagger: 0.2 }, [
      { from: [-1.2, 0.3], to: [1.2, 0.3], hang: 0.3, arc: 0.38 },
      { from: [-1.2, 0.38], to: [1.2, 0.38], hang: 0.36, arc: 0.38 },
      { from: [-1.2, 0.46], to: [1.2, 0.46], hang: 0.42, arc: 0.38 },
      { from: [-1.2, 0.54], to: [1.2, 0.54], hang: 0.6, arc: 0.38 },
      { from: [-1.2, 0.62], to: [1.2, 0.62], hang: 0.66, arc: 0.38 },
    ]),

    // --- Thinning: the first vacuum-hardened things hop in on cold gas.
    ...pickers(bar(12), 2, [
      { path: [[1.3, 0.62, 30], [0.72, 0.55, 28], [0.45, 0.2, 26], [0.74, -0.1, 26], [1.35, -0.2, 28]], fireAt: 2, fireTarget: 'you' },
      { path: [[1.3, 0.15, 30], [0.84, 0.06, 28], [0.52, 0.52, 26], [0.3, 0.8, 26], [0.4, 1.35, 28]], delayBeats: 1 },
      { path: [[1.3, -0.5, 30], [0.78, -0.45, 28], [0.42, -0.62, 26], [0.62, -0.86, 26], [0.8, -1.4, 28]], delayBeats: 2 },
    ]),
    // The last kites: the air no longer holds them. They flutter and sink.
    ...kites(bar(13), { cross: 3.6, stagger: 0.26, sway: 2.2 }, [
      { from: [-1.2, 0.85], to: [-0.22, 0.55], hang: 0.5, sink: 0.6 },
      { from: [-1.2, 0.6], to: [-0.36, 0.25], hang: 0.55, sink: 0.7 },
      { from: [-1.2, 0.34], to: [-0.5, 0.0], hang: 0.6, sink: 0.8 },
      { from: [-1.2, 0.08], to: [-0.3, -0.2], hang: 0.65, sink: 0.9 },
    ]),
    ...latchers(bar(13.75), 12.5, 10, [-1]),
    // Four pickers trade corners around the car, one hop every two beats.
    ...pickers(bar(14.25), 2, [
      { path: squarePath(0), fireAt: 1, fireTarget: 'you' },
      { path: squarePath(1) },
      { path: squarePath(2), fireAt: 2, fireTarget: 'you' },
      { path: squarePath(3) },
    ]),
    ...pickers(bar(15.5), 2, [
      { path: [[-1.3, 1.15, 30], [-0.7, 0.7, 26], [-0.62, 0.2, 22], [-0.3, 0.12, 18]], end: 'grapple' },
      { path: [[1.3, 1.15, 30], [0.7, 0.7, 26], [0.62, 0.2, 22], [0.78, -0.4, 24], [1.35, -0.6, 28]], delayBeats: 1 },
    ]),

    // --- Vacuum: a ring closes on the car, one notch per hop.
    ...pickers(bar(16.25), 2, [
      { path: ringPath(90, [2.3, 0.92, 0.68, 0.46], 40, 28), end: 'grapple' },
      { path: ringPath(210, [2.3, 0.92, 0.68, 0.46], 40, 28), end: 'grapple' },
      { path: ringPath(330, [2.3, 0.92, 0.68, 0.46], 40, 28), end: 'grapple' },
    ]),
    // A salvo from somewhere out in the dark.
    ...bolts(bar(17.5), 3.6, [
      { start: [-1.15, 0.6, 46], target: 'car' },
      { start: [1.15, 0.45, 46], target: 'you' },
      { start: [-1.15, -0.25, 44], target: 'car' },
    ]),
    // Two leapfrog down either side of the tether.
    ...pickers(bar(17.75), 2, [
      { path: [[-0.3, 1.3, 28], [-0.3, 0.78, 26], [0.3, 0.46, 24], [-0.34, 0.12, 22], [-0.6, -1.4, 24]] },
      { path: [[0.3, 1.3, 28], [0.3, 0.78, 26], [-0.3, 0.46, 24], [0.34, 0.12, 22], [0.6, -1.4, 24]], delayBeats: 1 },
    ]),

    // (bars 19.9–21.9: clear — contact, and the tilt up to find it)

    // --- The Breaker. Its entries arrive from breaker.ts; these are its escorts.
    ...createBreakerEntries(),
    ...latchers(bar(22.25), 38, 12, [1, -1]),
    ...pickers(bar(21), 2, [
      { path: [[-1.3, 0.5, 30], [-0.74, 0.42, 26], [-0.7, -0.05, 24], [-0.38, -0.2, 20]], end: 'grapple' },
      { path: mirrorPath([[-1.3, 0.5, 30], [-0.74, 0.42, 26], [-0.7, -0.05, 24], [-0.38, -0.2, 20]]), end: 'grapple', delayBeats: 1 },
    ]),
    ...pickers(bar(25), 2, [
      { path: [[-1.3, -0.1, 28], [-0.76, 0.05, 26], [-0.82, 0.5, 26], [-1.35, 0.7, 28]], fireAt: 1, fireTarget: 'you' },
      { path: mirrorPath([[-1.3, -0.1, 28], [-0.76, 0.05, 26], [-0.82, 0.5, 26], [-1.35, 0.7, 28]]), fireAt: 1, fireTarget: 'you', delayBeats: 2 },
    ]),
  ];
}

export const SKYHOOK_WSIC_SPAWN_TIMELINE: SkyhookSpawnEntry[] = buildTimeline().sort((a, b) => a.time - b.time);

const KILL_SCORE: Record<SkyhookEnemyKind, number> = {
  kite: 100,
  spinner: 160,
  latcher: 220,
  picker: 200,
  bolt: 50,
  clamp: 450,
  breaker: 3000,
  director: 0,
};

const DIVE_TELEGRAPH = 0.55;
const DIVE_TIME = 0.9;
const INTERCEPT_GRACE = 0.45;
const BURN_BEATS = 0.7;
const BOLT_LOCK_RANGE = 85;

const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;

/** Monotone 0..1 ease that lingers around `hang` — a kite stalling on a gust. */
function hangEase(tau: number, hang: number) {
  const amplitude = 0.085;
  const phase = (x: number) => Math.sin(2 * Math.PI * (x - hang + 0.5));
  return tau + amplitude * (phase(tau) - phase(0));
}

export function createSkyhookWsicGameplay(bus: EventBus): LockOnRunnerLevel<SkyhookEnemyKind, SkyhookSpawnData> {
  const interceptions = new Set<number>();
  let hitsTaken = 0;
  let carSaves = 0;
  let boltsDowned = 0;

  bus.on('runstart', () => {
    interceptions.clear();
    hitsTaken = 0;
    carSaves = 0;
    boltsDowned = 0;
  });
  bus.on('playerhit', () => {
    hitsTaken += 1;
  });
  bus.on('fire', ({ enemyId }) => interceptions.add(enemyId));
  bus.on('hit', ({ enemyId }) => interceptions.delete(enemyId));
  bus.on('kill', ({ enemyId }) => interceptions.delete(enemyId));
  bus.on('miss', ({ enemyId }) => interceptions.delete(enemyId));

  const pose: RigPose = { tilt: 0, tetherOut: 0, carUp: 0 };
  const car = new Vector3();
  const a = new Vector3();
  const b = new Vector3();
  const screenUp = new Vector3();

  const poseFor = (context: SkyhookUpdate) => rigPoseAt(context.runTime, pose);

  /** Near-side point on the car: where things that want the car arrive. */
  function carNearPoint(context: SkyhookUpdate, target: Vector3) {
    carPoint(context.camera.position, poseFor(context), target);
    target.y += 1.7;
    return target;
  }

  function fireBolt(context: SkyhookUpdate, fromWorld: Vector3, flight: number, target: 'you' | 'car' = 'car') {
    context.spawnEnemy({
      time: context.runTime,
      kind: 'bolt',
      countsTowardTotal: false,
      lockable: false,
      data: { role: 'bolt', target, startRel: fromWorld.clone().sub(context.camera.position), flight },
    });
  }

  const breakerFight = createBreaker(bus, {
    carPoint: (context, target) => carPoint(context.camera.position, poseFor(context), target),
    fireBolt: (context, from, flight) => fireBolt(context, from, flight, 'car'),
  });

  // ---- movement ---------------------------------------------------------------

  function updateKite(context: SkyhookUpdate, data: Extract<SkyhookSpawnData, { role: 'kite' }>) {
    const { enemy, age, camera } = context;
    const { tilt } = poseFor(context);
    const state = context.enemyState(() => ({ previousNx: 0, seeded: false, bank: 0, hold: 0 }));
    const tau = Math.min(1, age / data.cross);
    const s = data.dive ? easeOutCubic(tau) : hangEase(tau, data.hang);

    const dx = data.to[0] - data.from[0];
    const dy = data.to[1] - data.from[1];
    const length = Math.hypot(dx, dy) || 1;
    const bulge = Math.sin(Math.PI * s) * data.arc;
    // Gusts: every kite is always being pushed around a little.
    const gustX = Math.sin(age * 1.3 + data.seed * 2) * 0.022 * data.sway;
    const gustY = Math.sin(age * 2.1 + data.seed) * 0.04 * data.sway;
    const nx = MathUtils.lerp(data.from[0], data.to[0], s) + (-dy / length) * bulge + gustX;
    let ny = MathUtils.lerp(data.from[1], data.to[1], s) + (dx / length) * bulge + gustY;
    if (data.sink) ny -= data.sink * tau * tau;
    const depth = MathUtils.lerp(data.depth[0], data.depth[1], s);
    viewPoint(camera.position, tilt, nx, ny, depth, a);

    let telegraph = 0;
    if (data.dive && age > data.cross) {
      const since = age - data.cross;
      telegraph = Math.min(1, since / DIVE_TELEGRAPH);
      if (since > DIVE_TELEGRAPH) {
        const u = Math.min(1, (since - DIVE_TELEGRAPH) / DIVE_TIME);
        if (data.dive === 'car') carNearPoint(context, b);
        else viewPoint(camera.position, tilt, 0, -0.3, 2.6, b);
        a.lerp(b, u * u);
        if (u >= 1) {
          // A shot already on its way gets a breath to land.
          if (interceptions.has(enemy.id) && state.hold < INTERCEPT_GRACE) {
            state.hold += 1 / 60;
          } else {
            context.damagePlayer(1);
            return true;
          }
        }
      } else {
        // Flare up and back before the stoop.
        viewPoint(camera.position, tilt, nx, ny + 0.07 * Math.sin(telegraph * Math.PI), depth + telegraph * 2, a);
      }
    }

    enemy.mesh.position.copy(a);
    // Nose along the path, wings banked into whatever the gust is doing.
    const lateral = state.seeded ? nx - state.previousNx : 0;
    state.previousNx = nx;
    state.seeded = true;
    screenUp.set(0, Math.cos(tilt), -Math.sin(tilt));
    enemy.mesh.up.copy(screenUp);
    if (telegraph > 0 && data.dive === 'you') enemy.mesh.lookAt(camera.position);
    else if (telegraph >= 1 && data.dive === 'car') enemy.mesh.lookAt(carNearPoint(context, b));
    else {
      viewPoint(camera.position, tilt, nx + (dx / length) * 0.1, ny + (dy / length) * 0.1 - (data.sink ?? 0) * tau * 0.08, depth, b);
      enemy.mesh.lookAt(b);
    }
    const stall = data.sink ? tau * tau * 2.4 : 0;
    const targetBank = MathUtils.clamp(-lateral * 60, -0.9, 0.9) * (dx >= 0 ? 1 : -1)
      + Math.sin(age * 3.1 + data.seed) * (0.16 * data.sway + stall * 0.5);
    state.bank += (targetBank - state.bank) * 0.18;
    enemy.mesh.rotateZ(state.bank);
    if (stall > 0) enemy.mesh.rotateX(Math.sin(age * 5 + data.seed) * stall * 0.35);
    enemy.mesh.userData.telegraph = telegraph;
    return !data.dive && tau >= 1;
  }

  function updateSpinner(context: SkyhookUpdate, data: Extract<SkyhookSpawnData, { role: 'spinner' }>) {
    const { enemy, age, camera } = context;
    const tau = age / data.life;
    if (tau >= 1) {
      context.damagePlayer(1);
      return true;
    }
    carPoint(camera.position, poseFor(context), car);
    const remaining = 1 - tau;
    const height = CAR_TOP + data.h0 * remaining ** 1.4;
    const radius = 1.9 + (data.r0 - 1.9) * remaining ** 0.85;
    // Ends on the camera side of the car so the last turn is never hidden.
    const phi = -Math.PI / 2 + data.dir * data.turns * Math.PI * 2 * remaining;
    enemy.mesh.position.set(car.x + Math.cos(phi) * radius, car.y - Math.sin(phi) * radius, car.z - height);
    // Autorotation: the disc stays roughly level with the planet and wobbles.
    enemy.mesh.rotation.set(Math.sin(age * 2.3) * 0.28, Math.cos(age * 1.9) * 0.28, age * 13 * data.dir);
    enemy.mesh.userData.urgency = MathUtils.clamp(1 - remaining * 2.2, 0, 1);
    return false;
  }

  function updateLatcher(context: SkyhookUpdate, data: Extract<SkyhookSpawnData, { role: 'latcher' }>) {
    const { enemy, runTime, camera } = context;
    const beats = Math.max(0, (runTime - enemy.entry.time) / BEAT);
    const stepIndex = Math.floor(beats);
    const phase = beats - stepIndex;
    const lunge = easeOutCubic(Math.min(1, phase / 0.42));
    const height = data.h0 - (stepIndex + lunge) * data.step;
    if (height <= CAR_TOP + 0.02) {
      context.damagePlayer(1);
      return true;
    }
    carPoint(camera.position, poseFor(context), car);
    const angle = data.side * 0.62;
    enemy.mesh.position.set(car.x + Math.sin(angle) * 0.85, car.y + Math.cos(angle) * 0.85, car.z - height);
    enemy.mesh.rotation.set(0, 0, -angle);
    enemy.mesh.userData.stepPhase = phase;
    enemy.mesh.userData.urgency = MathUtils.clamp(1 - (height - CAR_TOP) / (data.step * 4), 0, 1);
    return false;
  }

  function updatePicker(context: SkyhookUpdate, data: Extract<SkyhookSpawnData, { role: 'picker' }>) {
    const { enemy, runTime, camera } = context;
    const { tilt } = poseFor(context);
    const state = context.enemyState(() => ({ fired: false }));
    const hops = Math.max(0, (runTime - enemy.entry.time) / (data.hopBeats * BEAT));
    const hopIndex = Math.floor(hops);
    const phase = hops - hopIndex;
    // Cold gas: a hard burn, a drift to a dead stop, then nothing moves at all.
    const move = easeOutCubic(Math.min(1, (phase * data.hopBeats) / BURN_BEATS));
    const last = data.path.length - 1;

    if (hopIndex >= last) {
      if (data.end === 'leave') return true;
      const from = data.path[last];
      viewPoint(camera.position, tilt, from[0], from[1], from[2], a);
      carNearPoint(context, b);
      a.lerp(b, move);
      enemy.mesh.position.copy(a);
      if (move >= 1) {
        context.damagePlayer(1);
        return true;
      }
    } else {
      const from = data.path[hopIndex];
      const to = data.path[hopIndex + 1];
      viewPoint(
        camera.position,
        tilt,
        MathUtils.lerp(from[0], to[0], move),
        MathUtils.lerp(from[1], to[1], move),
        MathUtils.lerp(from[2], to[2], move),
        a,
      );
      enemy.mesh.position.copy(a);
      if (!state.fired && data.fireAt !== undefined && hopIndex === data.fireAt && phase >= 0.5) {
        state.fired = true;
        fireBolt(context, a, 2.7, data.fireTarget ?? 'you');
      }
    }

    // Attitude changes are quarter-turn snaps that happen during the burn.
    enemy.mesh.quaternion.setFromAxisAngle(X_AXIS, -tilt);
    enemy.mesh.rotateZ((hopIndex + move) * (Math.PI / 2) + data.seed);
    enemy.mesh.userData.burn = move < 1 ? 1 - move : 0;
    enemy.mesh.userData.grappling = data.end === 'grapple' && hopIndex >= last ? 1 : 0;
    enemy.mesh.userData.charge = data.fireAt !== undefined && hopIndex === data.fireAt && !state.fired ? phase * 2 : 0;
    return false;
  }

  function updateBolt(context: SkyhookUpdate, data: Extract<SkyhookSpawnData, { role: 'bolt' }>) {
    const { enemy, age, camera } = context;
    const { tilt, tetherOut, carUp } = poseFor(context);
    // Bolts live in camera-relative space: everything out here is climbing at
    // the same speed, so only the closing motion matters.
    const state = context.enemyState(() => {
      const rel = new Vector3();
      if (data.startRel) rel.copy(data.startRel);
      else if (data.start) viewPoint(a.set(0, 0, 0), tilt, data.start[0], data.start[1], data.start[2], rel);
      return { rel, velocity: new Vector3(), lastAge: 0, hold: 0, launched: false };
    });
    const dt = Math.max(0, age - state.lastAge);
    state.lastAge = age;

    if (data.target === 'car') b.set(0, -tetherOut + 1.7, -carUp);
    else viewPoint(a.set(0, 0, 0), tilt, 0, -0.25, 2.4, b);
    const remaining = Math.max(0.3, data.flight - age);
    a.copy(b).sub(state.rel).multiplyScalar(1 / remaining);
    if (!state.launched) {
      state.velocity.copy(a);
      state.launched = true;
    } else {
      state.velocity.lerp(a, Math.min(1, dt * 4));
    }
    const distance = state.rel.distanceTo(b);
    if (distance < 1.1 || age > data.flight + 0.5) {
      if (data.target === 'you' && interceptions.has(enemy.id) && state.hold < INTERCEPT_GRACE) {
        state.hold += dt;
      } else {
        context.damagePlayer(1);
        return true;
      }
    } else {
      state.rel.addScaledVector(state.velocity, dt);
    }
    enemy.mesh.position.copy(camera.position).add(state.rel);
    a.copy(enemy.mesh.position).add(state.velocity);
    enemy.mesh.lookAt(a);
    enemy.mesh.rotateZ(age * 7);
    enemy.entry.lockable = state.rel.length() < BOLT_LOCK_RANGE;
    enemy.mesh.userData.armed = enemy.entry.lockable;
    return false;
  }

  return {
    duration: SKYHOOK_WSIC_RUN_DURATION,
    bpm: SKYHOOK_WSIC_BPM,
    playerHealth: SKYHOOK_PLAYER_HEALTH,
    createRail: createSkyhookWsicRail,
    spawnTimeline: SKYHOOK_WSIC_SPAWN_TIMELINE,
    easeRunProgress: skyhookRunProgress,
    startWord: 'ASCEND',
    // Tracer fire should feel like a gun, not a slow chord: keep the coarsest
    // snap at a half-bar so a six-lock volley resolves inside one bar.
    timing: { shotDelay: { maxGridSeconds: BEAT * 2 } },
    updateAttractCamera({ camera, curve, modeTime }: LockOnAttractCameraUpdate) {
      camera.position.copy(curve.getPointAt(0));
      const breathe = Math.sin(modeTime * 0.45) * 0.012;
      camera.quaternion.setFromAxisAngle(X_AXIS, -(ATTRACT_TILT + breathe));
    },
    updateCameraEffects({ camera, runTime }: LockOnCameraEffectsUpdate) {
      applyRigTilt(camera, runTime, SKYHOOK_RAIL_LENGTH);
    },
    updateEnemy(context) {
      const data = context.enemy.entry.data;
      switch (data.role) {
        case 'kite':
          return updateKite(context, data);
        case 'spinner':
          return updateSpinner(context, data);
        case 'latcher':
          return updateLatcher(context, data);
        case 'picker':
          return updatePicker(context, data);
        case 'bolt':
          return updateBolt(context, data);
        case 'clamp':
          return breakerFight.updateClamp(context, data);
        case 'core':
          return breakerFight.updateCore(context);
        case 'director':
          return breakerFight.updateDirector(context);
      }
    },
    scoreForKill(volleySize, enemy) {
      if (enemy.kind === 'bolt') boltsDowned += 1;
      if (enemy.kind === 'spinner' || enemy.kind === 'latcher') carSaves += 1;
      const multiplier = 1 + Math.max(0, volleySize - 1) * 0.16;
      return Math.round(KILL_SCORE[enemy.kind] * multiplier);
    },
    scoreForHit: () => 40,
    scoreForVolley(results) {
      if (results.length < 4 || !results.every((result) => result.killed)) return 0;
      return results.length === 6 ? 600 : results.length * 50;
    },
    rankForRun(score, kills, totalEnemies) {
      const clearRate = totalEnemies === 0 ? 0 : kills / totalEnemies;
      if (breakerFight.killed() && score >= 21000 && clearRate >= 0.85) return 'S';
      if (breakerFight.killed() && score >= 15000 && clearRate >= 0.65) return 'A';
      if (score >= 9000 && clearRate >= 0.45) return 'B';
      if (score >= 4000 && clearRate >= 0.25) return 'C';
      return 'D';
    },
    detailsForRun() {
      const hull = Math.max(0, SKYHOOK_PLAYER_HEALTH - hitsTaken);
      const lines = [`Climber hull ${hull}/${SKYHOOK_PLAYER_HEALTH}`];
      const breakerLine = breakerFight.summaryLine();
      if (breakerLine) lines.push(breakerLine);
      if (carSaves > 0 || boltsDowned > 0) lines.push(`${carSaves} boarders, ${boltsDowned} bolts shot off the line`);
      if (breaker.killedAt >= 0 && hull > 0) lines.push('Docked');
      return lines;
    },
  };
}
