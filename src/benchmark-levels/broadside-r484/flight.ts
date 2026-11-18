import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { sampleRailFrame, type RailFrame } from '../../engine/rail';
import { bar, BROADSIDE_DURATION } from './timing';

// The sortie is authored as a flight script, not as hand-placed control
// points: airspeed, heading, and pitch are keyed against bar lines, the script
// is integrated into a path, and the rail is a spline through that path with a
// time→progress table that puts the camera exactly where the script says at
// every tenth of a second. Set pieces are then placed from `flightFrame(time)`
// so a ship that should fill the left of the frame on bar 11 is there on bar 11.
//
// Heading: yaw 0 flies down −Z (toward the nebula), positive yaw turns right.

type Key = readonly [time: number, value: number];

const STEP = 0.1;
const SUBDIVISIONS = 8;
const SMOOTH_WINDOW = 0.34;
const WORLD_UP = new Vector3(0, 1, 0);

// Airspeed in world units per second. These are small numbers on purpose:
// the engine's homing shots cannot run down a target that paces the camera
// much faster than ~30 units a second, so the sortie is scaled to a fighter's
// world — hulls a few units off the canopy — and the speed is read from how
// close everything is, not from how far the camera travels. Where the script
// does go fast (the flank, the trench), fighters are overtaken, not paced.
const SPEED_KEYS: Key[] = [
  [0, 3],
  [bar(0.8), 7],
  [bar(1.0), 14],
  [bar(1.25), 72],
  [bar(2.0), 46],
  [bar(3.0), 27],
  [bar(6.5), 26],
  [bar(7.0), 31],
  [bar(8.0), 26],
  [bar(10.3), 27],
  [bar(11.0), 41],
  [bar(14.5), 40],
  [bar(15.2), 24],
  [bar(15.6), 20],
  [bar(18.7), 20],
  [bar(19.3), 12],
  [bar(21.5), 10],
  [bar(22.3), 20],
  [bar(27.7), 20],
  [bar(28.3), 34],
  [bar(30.7), 36],
  [bar(31.2), 46],
  [bar(32.4), 44],
  [bar(33.0), 14],
  // Hidden tail (the pull-out camera owns these bars): run straight on far
  // enough that the look-ahead never bends before the deadline, then come about.
  [bar(36.0), 4],
  [bar(36.08), 64],
  [bar(38.0), 64],
];

const YAW_KEYS: Key[] = [
  [0, 0],
  [bar(1.8), 0],
  [bar(2.8), -18],
  [bar(3.4), -18],
  [bar(4.8), 30],
  [bar(5.4), 30],
  [bar(6.8), -32],
  [bar(7.4), -32],
  [bar(8.8), 24],
  [bar(9.3), 24],
  [bar(10.5), 0],
  [bar(14.75), 0],
  [bar(15.6), 52],
  [bar(18.9), 52],
  [bar(20.6), 30],
  [bar(22.1), 0],
  [bar(27.75), 0],
  [bar(28.15), -40],
  [bar(28.8), -40],
  [bar(31.1), 180],
  [bar(36.75), 180],
  // Hidden tail: the run's last three seconds are a cinematic camera, so the
  // rail only has to end pointing where that camera ends — back at the battle.
  [bar(37.35), 360],
  [bar(38.0), 360],
];

const PITCH_KEYS: Key[] = [
  [0, 0],
  [bar(1.5), 0],
  [bar(1.9), 5],
  [bar(2.6), 5],
  [bar(3.2), 0],
  [bar(5.2), 0],
  [bar(5.8), -12],
  [bar(6.6), -12],
  [bar(7.2), 0],
  [bar(8.2), 9],
  [bar(9.0), 9],
  [bar(9.6), 0],
  [bar(14.6), 0],
  [bar(15.0), -14],
  [bar(15.5), -14],
  [bar(15.9), 0],
  [bar(18.9), 0],
  [bar(19.3), 7],
  [bar(20.2), 7],
  [bar(20.8), -9],
  [bar(21.8), -9],
  [bar(22.2), 0],
  [bar(27.8), 0],
  [bar(28.2), 8],
  [bar(29.2), 8],
  [bar(29.8), 0],
  [bar(30.2), -18],
  [bar(31.25), -18],
  [bar(31.55), 0],
  [bar(36.75), 0],
  [bar(37.0), 10],
  [bar(37.35), -12],
  [bar(38.0), -12],
];

// Corkscrews: the path really does wind around its own spine (so the fleet
// wheels around the canopy), and the camera rolls with it.
export type Corkscrew = { from: number; to: number; radius: number; turns: number; direction: 1 | -1 };
export const CORKSCREWS: readonly Corkscrew[] = [
  { from: bar(6.6), to: bar(7.6), radius: 4, turns: 1, direction: 1 },
  { from: bar(10.05), to: bar(10.95), radius: 3.5, turns: 1, direction: -1 },
  { from: bar(30.35), to: bar(31.25), radius: 3, turns: 1, direction: 1 },
];

function sampleKeys(keys: readonly Key[], time: number) {
  if (time <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i += 1) {
    if (time <= keys[i][0]) {
      const [t0, v0] = keys[i - 1];
      const [t1, v1] = keys[i];
      return v0 + (v1 - v0) * ((time - t0) / Math.max(1e-6, t1 - t0));
    }
  }
  return keys[keys.length - 1][1];
}

// Box-filtered key lookup: constant turn rates with rounded shoulders.
function smoothKeys(keys: readonly Key[], time: number, window = SMOOTH_WINDOW) {
  let sum = 0;
  const taps = 9;
  for (let i = 0; i < taps; i += 1) sum += sampleKeys(keys, time + ((i / (taps - 1)) * 2 - 1) * window);
  return sum / taps;
}

export function flightSpeedAt(time: number) {
  return sampleKeys(SPEED_KEYS, MathUtils.clamp(time, 0, BROADSIDE_DURATION));
}

function yawAt(time: number) {
  return MathUtils.degToRad(smoothKeys(YAW_KEYS, time));
}

function pitchAt(time: number) {
  return MathUtils.degToRad(smoothKeys(PITCH_KEYS, time));
}

/** Heading change in radians per second; positive turns right. */
export function flightYawRateAt(time: number) {
  return (yawAt(time + 0.12) - yawAt(time - 0.12)) / 0.24;
}

export function flightPitchRateAt(time: number) {
  return (pitchAt(time + 0.12) - pitchAt(time - 0.12)) / 0.24;
}

function corkscrewPhase(screw: Corkscrew, time: number) {
  const p = MathUtils.clamp((time - screw.from) / (screw.to - screw.from), 0, 1);
  const eased = p * p * (3 - 2 * p);
  return eased * Math.PI * 2 * screw.turns;
}

/** Cosmetic camera roll (radians, three.js rotateZ sense): banks into turns, winds through corkscrews. */
export function flightRollAt(time: number) {
  let roll = -MathUtils.clamp(flightYawRateAt(time) * 0.82, -0.95, 0.95);
  for (const screw of CORKSCREWS) {
    if (time <= screw.from || time >= screw.to) continue;
    roll += screw.direction * corkscrewPhase(screw, time);
  }
  return roll;
}

/** 0..1 while a corkscrew is in progress (peaks mid-roll); used for FOV and streak accents. */
export function flightCorkscrewAmount(time: number) {
  for (const screw of CORKSCREWS) {
    if (time <= screw.from || time >= screw.to) continue;
    return Math.sin(((time - screw.from) / (screw.to - screw.from)) * Math.PI);
  }
  return 0;
}

function headingAt(time: number, target = new Vector3()) {
  const yaw = yawAt(time);
  const pitch = pitchAt(time);
  return target.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
}

type FlightTable = {
  points: Vector3[];
  progress: Float64Array;
  length: number;
};

let table: FlightTable | null = null;

function buildPoints() {
  const count = Math.round(BROADSIDE_DURATION / STEP) + 1;
  const spine: Vector3[] = [new Vector3(0, 0, 0)];
  const heading = new Vector3();
  for (let i = 1; i < count; i += 1) {
    const mid = (i - 0.5) * STEP;
    headingAt(mid, heading);
    spine.push(spine[i - 1].clone().addScaledVector(heading, flightSpeedAt(mid) * STEP));
  }

  const right = new Vector3();
  const up = new Vector3();
  return spine.map((point, index) => {
    const time = index * STEP;
    const result = point.clone();
    for (const screw of CORKSCREWS) {
      if (time <= screw.from || time >= screw.to) continue;
      const phase = corkscrewPhase(screw, time);
      headingAt(time, heading);
      right.crossVectors(heading, WORLD_UP).normalize();
      up.crossVectors(right, heading).normalize();
      result
        .addScaledVector(right, screw.direction * Math.sin(phase) * screw.radius)
        .addScaledVector(up, (1 - Math.cos(phase)) * screw.radius);
    }
    return result;
  });
}

function buildCurve(points: Vector3[]) {
  const curve = new CatmullRomCurve3(points.map((point) => point.clone()), false, 'centripetal');
  curve.arcLengthDivisions = (points.length - 1) * SUBDIVISIONS;
  return curve;
}

function getTable(): FlightTable {
  if (table) return table;
  const points = buildPoints();
  const curve = buildCurve(points);
  const lengths = curve.getLengths(curve.arcLengthDivisions);
  const length = lengths[lengths.length - 1];
  const progress = new Float64Array(points.length);
  for (let i = 0; i < points.length; i += 1) progress[i] = lengths[i * SUBDIVISIONS] / length;
  table = { points, progress, length };
  return table;
}

export function createBroadsideRail() {
  return buildCurve(getTable().points);
}

let sharedRail: CatmullRomCurve3 | null = null;
/** One shared spline for placement queries; the runner gets its own from createBroadsideRail. */
export function flightRail() {
  sharedRail ??= createBroadsideRail();
  return sharedRail;
}

export function flightLength() {
  return getTable().length;
}

// The runner looks at progress + 0.025, so progress never reaches exactly 1:
// a camera sitting on the rail's last point has nothing to look at.
const MAX_PROGRESS = 0.9995;

/** Rail progress for a run time: a Catmull-Rom read of the per-step table, so speed is continuous. */
export function flightProgress(time: number, duration = BROADSIDE_DURATION) {
  const { progress } = getTable();
  const last = progress.length - 1;
  const x = MathUtils.clamp(time / duration, 0, 1) * last;
  const i = Math.min(last - 1, Math.floor(x));
  const t = x - i;
  const p0 = progress[Math.max(0, i - 1)];
  const p1 = progress[i];
  const p2 = progress[i + 1];
  const p3 = progress[Math.min(last, i + 2)];
  const value = 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
  return MathUtils.clamp(value, 0, MAX_PROGRESS);
}

/** Distance flown along the rail by `time`, in world units. */
export function flightDistanceAt(time: number) {
  return flightProgress(time) * getTable().length;
}

/** World-space rail frame at a run time. Set pieces are built from these. */
export function flightFrame(time: number): RailFrame {
  return sampleRailFrame(flightRail(), flightProgress(time));
}

/** A world point `ahead` units beyond the camera's position at `time`, offset in that frame. */
export function flightPoint(time: number, right = 0, up = 0, ahead = 0) {
  const frame = flightFrame(time);
  return frame.position
    .clone()
    .addScaledVector(frame.right, right)
    .addScaledVector(frame.up, up)
    .addScaledVector(frame.tangent, ahead);
}
