import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { mulberry32 } from '../../engine/rng';
import type { Latch } from './story';
import { STRANDLINE_BARS, STRANDLINE_DURATION, bar } from './timing';

// THE ANIMAL
//
// One gigantic jellyfish swimming up and to the left, seen in profile from +Z.
// Everything in the level is laid out against its body axis:
//
//   SWIM   the direction it swims (bell apex), up-left in the XY plane
//   TRAIL  the opposite: the way its strands stream out behind it
//   SIDE   world +Z, across the bundle
//   LIFT   the other cross-section axis (up-ish, perpendicular to TRAIL)
//
// `d` is distance down the trail from the CROWN — the root cluster under the
// bell where every strand gathers. The rail starts out at the strand tips
// (d ≈ 470), threads the bundle toward the crown, swings wide once for a look
// at the bell, and finally hooks round to face the crown side-on, looking down
// world −Z. That last heading is deliberate: the finale is a pure pull-back
// along +Z, and the profile of the whole animal is what it reveals.

export const CROWN = new Vector3(0, 0, 0);
export const SWIM = new Vector3(-0.94, 0.34, 0).normalize();
export const TRAIL = SWIM.clone().negate();
export const SIDE = new Vector3(0, 0, 1);
export const LIFT = new Vector3().crossVectors(SIDE, TRAIL).normalize();

const SAG = 0.00016; // the trail droops under its own weight
export const TRAIL_LENGTH = 500;

export const BELL_BASE_D = -15; // the bell's mouth plane sits just past the crown
export const BELL_RADIUS = 104;
export const BELL_HEIGHT = 70;
export const TRUNK_RADIUS = 4.6;

/** Where the parent organism is dug in: on the trunk, facing the +Z approach. */
export const PARENT_POSITION = new Vector3().copy(CROWN).addScaledVector(SWIM, 2.5).addScaledVector(SIDE, 4.4);

export function axisPoint(d: number, out = new Vector3()) {
  out.copy(CROWN).addScaledVector(TRAIL, d);
  if (d > 0) out.y -= SAG * d * d;
  return out;
}

/** Point in bundle coordinates: `d` down the trail, `u` along SIDE, `v` along LIFT. */
export function duv(d: number, u: number, v: number, out = new Vector3()) {
  return axisPoint(d, out).addScaledVector(SIDE, u).addScaledVector(LIFT, v);
}

/** Distance down the trail for any world position (ignores sag; good to a few units). */
export function trailDistance(position: Vector3) {
  return position.x * TRAIL.x + position.y * TRAIL.y + position.z * TRAIL.z;
}

export function bundleRadius(d: number) {
  return 8 + 0.09 * Math.max(0, d);
}

// ---- the rail ---------------------------------------------------------------

type RailKnot = { p: Vector3; bar?: number };

// Authored in bundle coordinates while inside the strands, world coordinates
// for the hook round to the crown. A knot with a `bar` pins the camera to that
// place at that bar; the rest ride the spline between pins.
const RAIL_KNOTS: RailKnot[] = [
  // Drift + Strands: the long weave up the bundle.
  { p: duv(470, 0, 2), bar: 0 },
  { p: duv(448, -6, 4) },
  { p: duv(426, -11, 0) },
  { p: duv(404, -4, -5) },
  { p: duv(382, 8, -2), bar: 3.7 },
  { p: duv(360, 13, 5) },
  { p: duv(338, 5, 8) },
  { p: duv(316, -7, 3) },
  { p: duv(294, -12, -4) },
  { p: duv(276, -6, -3), bar: 7.2 },
  // Vista: out through the side of the bundle and up, wide — then a long
  // shallow leg aimed straight at the bell before the dive back in.
  { p: duv(260, 8, 2) },
  { p: duv(246, 28, 10) },
  { p: duv(232, 45, 18), bar: 8.5 },
  { p: duv(212, 51, 21) },
  { p: duv(190, 48, 20) },
  { p: duv(168, 43, 17), bar: 9.9 },
  { p: duv(158, 30, 10) },
  { p: duv(148, 16, 3) },
  { p: duv(140, 5, -2), bar: 10.8 },
  // Thicket: tight turns where the strands crowd together.
  { p: duv(128, -6, -4) },
  { p: duv(116, -9, 3) },
  { p: duv(104, -2, 8) },
  { p: duv(93, 7, 5) },
  { p: duv(83, 10, -2) },
  { p: duv(74, 6, -5), bar: 14.6 },
  // Emergence: burst out of the bundle, swing wide, hook round to the crown.
  { p: new Vector3(53, -18.5, 25) },
  { p: new Vector3(37, -11.5, 37) },
  { p: new Vector3(23, -6, 45.5) },
  { p: new Vector3(11.5, -2.2, 49.5) },
  { p: new Vector3(5.2, -0.4, 48) },
  { p: new Vector3(3.4, 0.2, 43), bar: 16.6 },
  // The crown: a slow creep in while the parent is fought.
  { p: new Vector3(1.4, 1.0, 36) },
  { p: new Vector3(2.6, 0.5, 29), bar: STRANDLINE_BARS.deadline },
  { p: new Vector3(2.2, 0.6, 13), bar: STRANDLINE_BARS.end },
];

export function createStrandlineRail() {
  return new CatmullRomCurve3(RAIL_KNOTS.map((knot) => knot.p.clone()), false, 'catmullrom', 0.5);
}

const railCurve = createStrandlineRail();
export const RAIL_LENGTH = railCurve.getLength();

// Monotone cubic (PCHIP) through the pinned knots: the camera is where the
// music says it is, and the speed between pins is whatever gets it there
// smoothly — a surge out of the thicket, a hard brake at the crown.
const RAIL_SAMPLES = 1600;
const railSamples: Vector3[] = [];
for (let i = 0; i <= RAIL_SAMPLES; i += 1) railSamples.push(railCurve.getPointAt(i / RAIL_SAMPLES));

function railUNearest(point: Vector3) {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i <= RAIL_SAMPLES; i += 1) {
    const distance = railSamples[i].distanceToSquared(point);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best / RAIL_SAMPLES;
}

const pinTimes: number[] = [];
const pinProgress: number[] = [];
RAIL_KNOTS.forEach((knot, index) => {
  if (knot.bar === undefined) return;
  pinTimes.push(bar(knot.bar));
  pinProgress.push(index === 0 ? 0 : index === RAIL_KNOTS.length - 1 ? 1 : railUNearest(knot.p));
});

const pinSlopes = (() => {
  const n = pinTimes.length;
  const h: number[] = [];
  const delta: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    h.push(pinTimes[i + 1] - pinTimes[i]);
    delta.push((pinProgress[i + 1] - pinProgress[i]) / h[i]);
  }
  const slopes = new Array<number>(n).fill(0);
  slopes[0] = delta[0];
  slopes[n - 1] = delta[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (delta[i - 1] * delta[i] <= 0) continue;
    const w1 = 2 * h[i] + h[i - 1];
    const w2 = h[i] + 2 * h[i - 1];
    slopes[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
  }
  return slopes;
})();

export function strandlineRunProgress(time: number, duration = STRANDLINE_DURATION) {
  const t = MathUtils.clamp(time / duration, 0, 1) * STRANDLINE_DURATION;
  if (t >= STRANDLINE_DURATION) return 1;
  let i = 0;
  while (i < pinTimes.length - 2 && t >= pinTimes[i + 1]) i += 1;
  const h = pinTimes[i + 1] - pinTimes[i];
  const s = (t - pinTimes[i]) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  const value =
    (2 * s3 - 3 * s2 + 1) * pinProgress[i]
    + (s3 - 2 * s2 + s) * h * pinSlopes[i]
    + (-2 * s3 + 3 * s2) * pinProgress[i + 1]
    + (s3 - s2) * h * pinSlopes[i + 1];
  return MathUtils.clamp(value, 0, 1);
}

const WORLD_UP = new Vector3(0, 1, 0);

/**
 * The frame the camera actually looks through at rail progress `u`: the runner
 * aims at a point a little further up the rail, so on a hard turn this leads
 * the rail tangent. Anything that must hold a place on screen uses this.
 */
export function viewFrame(curve: CatmullRomCurve3, u: number) {
  const position = curve.getPointAt(MathUtils.clamp(u, 0, 1));
  const forward = curve.getPointAt(MathUtils.clamp(u + 0.025, 0, 1)).sub(position);
  if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
  forward.normalize();
  const right = new Vector3().crossVectors(forward, WORLD_UP).normalize();
  const up = new Vector3().crossVectors(right, forward).normalize();
  return { position, forward, right, up };
}

/** Rail speed in world units per second at run time `t`. */
export function railSpeedAt(time: number) {
  const dt = 0.05;
  const a = strandlineRunProgress(Math.max(0, time - dt));
  const b = strandlineRunProgress(Math.min(STRANDLINE_DURATION, time + dt));
  return ((b - a) * RAIL_LENGTH) / (2 * dt);
}

// ---- the strands --------------------------------------------------------------

export type Strand = {
  id: number;
  phase: number;
  length: number;
  /** Tube radius at the root; tapers to a thread at the tip. */
  rootRadius: number;
  /** Rest-pose centre line, one point per STRAND_STEP of trail distance. */
  points: Vector3[];
  /** Trail distance of each point. */
  ds: number[];
};

export const STRAND_STEP = 4;
const STRAND_COUNT = 62;
const RAIL_CLEARANCE = 5.6;
const MIN_CLEARANCE = 3.8;

// Shared sway clock. The visuals advance it; gameplay reads it so that
// anything latched to a strand rides the same slow undulation the shader
// draws. (Headless simulation never advances it: strands simply hold still.)
export const worldClock = { t: 0 };

export function strandSway(d: number, phase: number, clock: number, out = new Vector3()) {
  const reach = Math.max(0, d);
  const amp = 0.16 + 0.0042 * reach;
  const a = Math.sin(clock * 0.62 + reach * 0.045 + phase) * amp;
  const b = Math.sin(clock * 0.47 + reach * 0.036 + phase * 1.7) * amp * 0.7;
  return out.set(0, 0, 0).addScaledVector(SIDE, a).addScaledVector(LIFT, b);
}

const railSampleD = railSamples.map((sample) => trailDistance(sample));
const pushScratch = new Vector3();

/** Smoothly shoulder a strand point out of the rail's way. */
function pushFromRail(point: Vector3) {
  const d = trailDistance(point);
  let best = -1;
  let bestDistance = 14 * 14;
  for (let i = 0; i <= RAIL_SAMPLES; i += 1) {
    if (Math.abs(railSampleD[i] - d) > 16) continue;
    const distance = railSamples[i].distanceToSquared(point);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  if (best < 0) return point;
  const distance = Math.sqrt(bestDistance);
  const sample = railSamples[best];
  if (distance < 0.001) pushScratch.copy(LIFT);
  else pushScratch.copy(point).sub(sample).multiplyScalar(1 / distance);
  const pushed = distance + RAIL_CLEARANCE * Math.exp(-((distance / RAIL_CLEARANCE) ** 2));
  return point.copy(sample).addScaledVector(pushScratch, pushed);
}

/** Hard floor after smoothing: nothing is left hanging in the camera's path. */
function keepClear(point: Vector3, clearance: number) {
  const d = trailDistance(point);
  let best = -1;
  let bestDistance = clearance * clearance;
  for (let i = 0; i <= RAIL_SAMPLES; i += 1) {
    if (Math.abs(railSampleD[i] - d) > 8) continue;
    const distance = railSamples[i].distanceToSquared(point);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  if (best < 0) return point;
  const sample = railSamples[best];
  const distance = Math.sqrt(bestDistance);
  if (distance < 0.001) return point.copy(sample).addScaledVector(LIFT, clearance);
  pushScratch.copy(point).sub(sample).multiplyScalar(1 / distance);
  return point.copy(sample).addScaledVector(pushScratch, clearance);
}

function buildStrands(): Strand[] {
  const rng = mulberry32(0x57a4d);
  const strands: Strand[] = [];
  for (let id = 0; id < STRAND_COUNT; id += 1) {
    const rho = 0.2 + 0.8 * Math.sqrt(rng());
    const phi = rng() * Math.PI * 2;
    // A third of the strands run the whole trail; the rest give out early, so
    // the forest thins toward the tips and thickens toward the crown.
    const length = rng() < 0.34 ? 430 + rng() * 70 : 170 + rng() * 250;
    const twist = (rng() - 0.5) * 0.005;
    const a1 = 1.6 + rng() * 3.2;
    const k1 = (Math.PI * 2) / (70 + rng() * 90);
    const p1 = rng() * Math.PI * 2;
    const a2 = 1.6 + rng() * 3.2;
    const k2 = (Math.PI * 2) / (60 + rng() * 80);
    const p2 = rng() * Math.PI * 2;
    const raw: Vector3[] = [];
    const ds: number[] = [];
    for (let d = 1; d <= length; d += STRAND_STEP) {
      const tidy = Math.min(1, d / 46);
      const radius = bundleRadius(d) * rho;
      const angle = phi + twist * d;
      const u = radius * Math.cos(angle) + a1 * Math.sin(k1 * d + p1) * tidy;
      const v = radius * Math.sin(angle) + a2 * Math.sin(k2 * d + p2) * tidy;
      raw.push(duv(d, u, v));
      ds.push(d);
    }
    // Shoulder the strand out of the rail's way, then smooth the shove along
    // its length so it bows aside instead of kinking.
    const shove = raw.map((point) => pushFromRail(point.clone()).sub(point));
    for (let pass = 0; pass < 3; pass += 1) {
      const previous = shove.map((offset) => offset.clone());
      for (let k = 0; k < shove.length; k += 1) {
        const a = previous[Math.max(0, k - 2)];
        const b = previous[Math.max(0, k - 1)];
        const c = previous[k];
        const e = previous[Math.min(shove.length - 1, k + 1)];
        const f = previous[Math.min(shove.length - 1, k + 2)];
        shove[k].set(0, 0, 0).addScaledVector(a, 1 / 9).addScaledVector(b, 2 / 9).addScaledVector(c, 3 / 9).addScaledVector(e, 2 / 9).addScaledVector(f, 1 / 9);
      }
    }
    const points = raw.map((point, k) => keepClear(point.add(shove[k].multiplyScalar(1.25)), MIN_CLEARANCE));
    // The hard floor can leave an elbow: relax it and re-floor a little lower, twice.
    for (const floor of [MIN_CLEARANCE - 0.2, MIN_CLEARANCE - 0.4]) {
      const previous = points.map((point) => point.clone());
      for (let k = 1; k < points.length - 1; k += 1) {
        points[k].copy(previous[k]).multiplyScalar(0.5).addScaledVector(previous[k - 1], 0.25).addScaledVector(previous[k + 1], 0.25);
        keepClear(points[k], floor);
      }
    }
    strands.push({ id, phase: rng() * Math.PI * 2, length, rootRadius: 0.7 + rng() * 0.45, points, ds });
  }
  return strands;
}

export const STRANDS: Strand[] = buildStrands();

/** Tube radius of a strand at trail distance `d`. */
export function strandRadiusAt(strand: Strand, d: number) {
  const t = MathUtils.clamp(d / strand.length, 0, 1);
  return strand.rootRadius * (1 - 0.48 * t ** 1.2);
}

const latchScratch = new Vector3();

/** The strand point nearest a world position: where a parasite would clamp on. */
export function findLatch(target: Vector3, taken?: Set<string>): Latch {
  const d = trailDistance(target);
  let bestStrand = 0;
  let bestIndex = 0;
  let bestDistance = Infinity;
  for (const strand of STRANDS) {
    for (let k = 0; k < strand.points.length; k += 1) {
      if (Math.abs(strand.ds[k] - d) > 16) continue;
      const key = `${strand.id}:${k}`;
      if (taken?.has(key)) continue;
      const distance = strand.points[k].distanceToSquared(target);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestStrand = strand.id;
        bestIndex = k;
      }
    }
  }
  taken?.add(`${bestStrand}:${bestIndex}`);
  const strand = STRANDS[bestStrand];
  return { strand: bestStrand, d: strand.ds[bestIndex], point: strand.points[bestIndex].clone() };
}

/** Live (swaying) position of a latch point. */
export function latchPosition(latch: Latch, out = new Vector3()) {
  const strand = STRANDS[latch.strand];
  strandSway(latch.d, strand.phase, worldClock.t, latchScratch);
  return out.copy(latch.point).add(latchScratch);
}

/** Unit tangent of the strand at a latch point (pointing down the trail). */
export function latchTangent(latch: Latch, out = new Vector3()) {
  const strand = STRANDS[latch.strand];
  const k = Math.round((latch.d - 1) / STRAND_STEP);
  const a = strand.points[Math.max(0, k - 1)];
  const b = strand.points[Math.min(strand.points.length - 1, k + 1)];
  out.copy(b).sub(a);
  if (out.lengthSq() < 1e-6) return out.copy(TRAIL);
  return out.normalize();
}
