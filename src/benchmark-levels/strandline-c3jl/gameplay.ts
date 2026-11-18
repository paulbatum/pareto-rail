import { CatmullRomCurve3, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { EventBus } from '../../events';
import type { LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner-types';
import { CROWN, nearestStrand } from './animal';
import { BPM, DURATION, MARKERS, TIME } from './timing';

type Parasite = 'clasp' | 'ray' | 'spiral';
type Kind = Parasite | 'parent';

type SpawnData = {
  seat: Vector3;
  latch: Vector3;
  right: Vector3;
  up: Vector3;
  phase: number;
  life: number;
  brood?: number;
  strandIndex?: number;
  depthOnStrand?: number;
};

type Entry = LockOnSpawnEntry<Kind, SpawnData>;
type Lane = readonly [Parasite, x: number, y: number, beat?: number];

const railKeys = [
  [0, -7, -71, 37],
  [3.5, -13, -67, 19],
  [7.5, 0, -62, 0],
  [11, -7, -54, -9],
  [14.5, -27, -44, 2],
  [17.5, -46, -31, 18],
  [21.5, -54, -19, 4],
  [25, -41, -17, -19],
  [28.5, -23, -27, -22],
  [31.5, -2, -34, -18],
  [34.5, 17, -28, -11],
  [37.5, 24, -19, 7],
  [40, 13, -12, 22],
  [42.5, 5, -8, 23],
  [46.5, 1, -7, 22],
  [51, -1, -6.8, 20],
  [56, -5, -8, 23],
  [60, -10, -10, 28],
] as const;

function createRail() {
  const rail = new CatmullRomCurve3(railKeys.map(([, x, y, z]) => new Vector3(x, y, z)));
  rail.arcLengthDivisions = (railKeys.length - 1) * 120;
  rail.updateArcLengths();
  return rail;
}

const layoutRail = createRail();
const lengths = layoutRail.getLengths();
const clockCurve = new CatmullRomCurve3(
  railKeys.map(([time], index) => new Vector3(time, index, 0)),
  false,
  'catmullrom',
  0.5,
);

function progressAt(time: number) {
  // Interpolate the authored time keys before converting the rail parameter to arc length.
  let low = 0;
  let high = 1;
  for (let step = 0; step < 16; step++) {
    const mid = (low + high) * 0.5;
    if (clockCurve.getPoint(mid).x < time) low = mid;
    else high = mid;
  }
  const sample = (low + high) * 0.5 * layoutRail.arcLengthDivisions;
  const index = Math.floor(sample);
  return MathUtils.lerp(lengths[index], lengths[index + 1], sample - index) / lengths[lengths.length - 1];
}

const UP = new Vector3(0, 1, 0);
const MOON = new Vector3(-4, -3, -2);
const REEF = new Vector3(72, -35, 140);
const WHOLE_ANIMAL = new Vector3(7, -47, 5);
const blend = (time: number, start: number, end: number) => MathUtils.smoothstep(time, start, end);
export const pullbackStart = (freedAt: number) => Math.max(51.4, freedAt + 0.36);
export const PULLBACK_END = 59.5;

function forwardAt(curve: CatmullRomCurve3, time: number, progress: number, position: Vector3) {
  const forward = curve.getPointAt(Math.min(progress + 0.025, 1)).sub(position).normalize();
  const moon = blend(time, 14.8, 17.7) * (1 - blend(time, 22.3, 26.3));
  const crown = blend(time, 37.4, 41.2);
  forward.lerp(MOON.clone().sub(position).normalize(), moon);
  return forward.lerp(CROWN.clone().sub(position).normalize(), crown).normalize();
}

const formations: Array<[number, number, Lane[]]> = [
  [0, 1, [['clasp', -0.63, 0.35], ['clasp', 0.60, -0.36, 0.5], ['ray', -0.28, -0.57, 1.5]]],
  [1, 2, [['ray', 0.60, 0.46], ['clasp', -0.58, -0.43, 0.5], ['spiral', 0.33, -0.52, 1.5]]],
  [3, 0, [['clasp', -0.66, 0.44], ['spiral', 0.35, 0.57], ['ray', 0.55, -0.34, 0.75], ['clasp', -0.39, -0.55, 1.25]]],
  [4, 2, [['spiral', 0.57, -0.50], ['spiral', -0.54, 0.30], ['ray', 0.42, 0.55, 1.5]]],
  [5, 3, [['ray', -0.67, -0.42], ['clasp', 0.62, 0.43], ['ray', -0.56, 0.52, 1], ['spiral', 0.44, -0.48, 1.5]]],
  [7, 0, [['ray', -0.66, -0.26], ['ray', 0.67, -0.38, 0.5], ['spiral', 0.37, -0.60, 1.5]]],
  [8, 1, [['clasp', -0.63, 0.52], ['spiral', 0.64, 0.39], ['clasp', -0.29, -0.58, 1]]],
  [9, 2, [['ray', 0.61, -0.43], ['clasp', -0.45, 0.56], ['spiral', -0.59, -0.39, 0.75], ['ray', 0.42, 0.55, 1.5]]],
  [11, 0, [['clasp', -0.66, 0.42], ['clasp', 0.61, -0.47], ['ray', -0.36, -0.61, 0.5], ['spiral', 0.40, 0.52, 1.25]]],
  [12, 1.5, [['spiral', 0.63, -0.30], ['ray', -0.62, -0.35], ['clasp', 0.28, 0.59, 0.5], ['spiral', -0.48, 0.44, 1.5]]],
  [13, 3, [['clasp', -0.67, 0.15], ['ray', 0.55, 0.50], ['spiral', 0.30, -0.55, 0.5], ['clasp', -0.34, -0.51, 1.5]]],
  [15, 0, [['ray', 0.62, -0.38], ['clasp', -0.60, 0.55], ['spiral', -0.52, -0.52, 0.75], ['ray', 0.48, 0.52, 1.25]]],
];

function makeEntry(time: number, [kind, x, y]: Lane, phase: number): Entry {
  const poseTime = time + 0.92;
  const progress = progressAt(poseTime);
  const camera = layoutRail.getPointAt(progress);
  const forward = forwardAt(layoutRail, poseTime, progress, camera);
  const right = new Vector3().crossVectors(forward, UP).normalize();
  const up = new Vector3().crossVectors(right, forward).normalize();
  const distance = 13.5 + Math.sin(phase) * 1.8;
  const seat = camera.clone().addScaledVector(forward, distance).addScaledVector(right, x * distance * 0.95).addScaledVector(up, y * distance * 0.56);
  const { point, strandIndex, depthOnStrand } = nearestStrand(seat);
  const latch = seat.clone().lerp(point, Math.min(1, 3.1 / Math.max(0.001, seat.distanceTo(point))));
  return {
    time, kind,
    data: { seat, latch, right, up, phase, strandIndex, depthOnStrand, life: kind === 'clasp' ? 4.4 : 4.1 },
  };
}

export const BROODS = [
  { time: MARKERS.firstBrood, points: [[-7.2, 3.0, 1.0], [-7.7, -3.8, 1.5], [7.5, 0.1, 0.8]], kind: 'clasp' },
  { time: MARKERS.secondBrood, points: [[-4.8, 5.4, 2.7], [5.9, 3.8, 1.7], [1.8, -5.6, 2.6]], kind: 'ray' },
  { time: MARKERS.thirdBrood, points: [[-7.2, -0.7, 3.3], [0.2, 5.2, 3.8], [6.4, -4.6, 2.9]], kind: 'spiral' },
] as const;
export const broodPoint = (point: readonly [number, number, number]) => CROWN.clone().add(new Vector3(...point));

function createTimeline() {
  const entries = formations.flatMap(([bar, beat, lanes], phrase) => lanes.map((lane, slot) =>
    makeEntry(TIME.bar(bar, beat + (lane[3] ?? 0)), lane, phrase * 2.39996 + slot * 1.86),
  ));
  BROODS.forEach(({ time, points, kind }, brood) => points.forEach((point, slot) => {
    const seat = broodPoint(point);
    entries.push({
      time: time + slot * TIME.stepSeconds, kind,
      data: {
        seat, latch: CROWN.clone().lerp(seat, 0.45), right: new Vector3(1, 0, 0), up: UP,
        phase: slot * 2.1 + brood, life: DURATION, brood,
      },
    });
  }));
  return entries.sort((a, b) => a.time - b.time);
}

export const STRANDLINE_SPAWN_TIMELINE = createTimeline();

export type ReefState = {
  time: number;
  beat: number;
  clears: number;
  broodLeft: number[];
  openedAt: number[];
  exposedAt: number;
  freedAt: number;
  parentHits: number;
  rinsed: Map<number, { time: number; depth: number }>;
};

export function createStrandlineGameplay(bus: EventBus, callout?: (text: string) => void) {
  const state: ReefState = {
    time: -1, beat: 0, clears: 0, broodLeft: [3, 3, 3], openedAt: [-1, -1, -1],
    exposedAt: -1, freedAt: -1, parentHits: 0, rinsed: new Map(),
  };
  const timeline = STRANDLINE_SPAWN_TIMELINE;
  const parent: Entry = {
    time: MARKERS.crown, kind: 'parent', hitStages: [3, 3],
    data: { seat: CROWN, latch: CROWN, right: new Vector3(1, 0, 0), up: UP, phase: 0, life: DURATION },
  };
  let hatchParent: ((entry: Entry) => number) | undefined;
  const enemies = new Map<number, Entry>();
  let nextEntry = 0;
  let parentId = -1;
  let lastCallout = '';
  let running = false;
  const correction = new Quaternion();
  const basis = new Quaternion();
  const viewMatrix = new Matrix4();
  const farLook = new Vector3();

  function show(text: string) {
    if (text === lastCallout) return;
    lastCallout = text;
    callout?.(text);
  }

  const subscriptions = [
    bus.on('runstart', () => {
      Object.assign(state, {
        time: 0, beat: 0, clears: 0, broodLeft: [3, 3, 3], openedAt: [-1, -1, -1],
        exposedAt: -1, freedAt: -1, parentHits: 0,
      });
      enemies.clear();
      state.rinsed.clear();
      nextEntry = 0;
      parentId = -1;
      hatchParent = undefined;
      running = true;
      lastCallout = '';
    }),
    bus.on('beat', () => { state.beat = 1; }),
    bus.on('spawn', ({ enemyId, kind }) => {
      if (!running || kind === 'letter') return;
      const entry = kind === 'parent' ? parent : timeline[nextEntry++];
      if (!entry) return;
      enemies.set(enemyId, entry);
      if (kind === 'parent') parentId = enemyId;
    }),
    bus.on('hit', ({ enemyId }) => { if (enemyId === parentId) state.parentHits++; }),
    bus.on('miss', ({ enemyId }) => { enemies.delete(enemyId); }),
    bus.on('kill', ({ enemyId }) => {
      const entry = enemies.get(enemyId);
      if (!entry) return;
      enemies.delete(enemyId);
      if (entry.kind === 'parent') {
        state.freedAt = state.time;
        bus.emit('bossphase', { phase: 'destroyed' });
      } else {
        state.clears++;
        const { brood, strandIndex, depthOnStrand } = entry.data;
        if (strandIndex !== undefined && depthOnStrand !== undefined) {
          state.rinsed.set(strandIndex, { time: state.time, depth: depthOnStrand });
        }
        if (brood === undefined || --state.broodLeft[brood] !== 0) return;
        state.openedAt[brood] = state.time;
        if (state.broodLeft.every(left => left === 0)) {
          state.exposedAt = state.time;
          hatchParent?.({ ...parent, time: state.time });
          bus.emit('bossphase', { phase: 'exposed' });
        }
      }
    }),
    bus.on('runend', () => { running = false; lastCallout = ''; callout?.(''); }),
  ];

  const level: LockOnRunnerLevel<Kind, SpawnData> = {
    duration: DURATION,
    bpm: BPM,
    createRail() {
      const curve = createRail();
      const lastRailPoint = curve.getPointAt(1);
      const sample = curve.getPointAt.bind(curve);
      // The runner keeps its final look-ahead orientation when it lays out REPLAY.
      curve.getPointAt = (u, target = new Vector3()) => {
        if (u < 1 || state.time < 50) return sample(u, target);
        if (state.freedAt < 0) return target.copy(CROWN);
        return target.copy(lastRailPoint).add(WHOLE_ANIMAL.clone().sub(REEF));
      };
      return curve;
    },
    spawnTimeline: timeline,
    easeRunProgress: progressAt,
    lockRadiusNdc: 0.073,
    timing: { shotDelay: { maxGridSeconds: 0.625 }, actionSfx: { gridThirtyseconds: 1 } },
    updateAttractCamera({ camera, curve, modeTime }) {
      camera.position.copy(curve.getPointAt(0));
      camera.position.x += Math.sin(modeTime * 0.45) * 0.24;
      camera.position.y += Math.cos(modeTime * 0.53) * 0.16;
      camera.lookAt(curve.getPointAt(0.036).add(new Vector3(0, 4.4, 0)));
    },
    updateCameraEffects({ camera, curve, runTime, runProgress, dt }) {
      const previousTime = state.time;
      state.time = runTime;
      if (previousTime < MARKERS.crown && runTime >= MARKERS.crown) {
        bus.emit('bossphase', { phase: 'summoned' });
      }
      state.beat *= Math.exp(-dt * 5.4);
      const base = curve.getPointAt(runProgress);
      const nominal = curve.getPointAt(Math.min(1, runProgress + 0.025)).sub(base).normalize();
      const desired = forwardAt(curve, runTime, runProgress, base);
      viewMatrix.lookAt(base, base.clone().add(nominal), UP);
      basis.setFromRotationMatrix(viewMatrix).invert();
      viewMatrix.lookAt(base, base.clone().add(desired), UP);
      correction.setFromRotationMatrix(viewMatrix).multiply(basis);
      camera.quaternion.premultiply(correction);
      const bank = Math.sin(runTime * 0.9) * 0.040 + Math.sin(runTime * 0.39) * 0.061;
      camera.rotateZ(bank * (1 - blend(runTime, 37.6, 41.7)));
      if (state.freedAt >= 0) {
        const release = pullbackStart(state.freedAt);
        const pull = blend(runTime, release, PULLBACK_END);
        const look = blend(runTime, release, Math.min(59.0, release + 5.3));
        camera.position.lerp(REEF, pull);
        const shot = camera.quaternion.clone();
        farLook.copy(CROWN).lerp(WHOLE_ANIMAL, look);
        camera.lookAt(farLook);
        camera.quaternion.slerp(shot, 1 - blend(runTime, release, release + 0.75));
      }
      camera.updateMatrixWorld();

      if (runTime < MARKERS.crown) {
        show(runTime > 0.5 && runTime < 4.3 ? 'CLEAR THE STRANDS' : '');
      } else if (state.freedAt >= 0) {
        show(runTime - state.freedAt < 2.1 ? 'CROWN FREED' : '');
      } else if (runTime >= MARKERS.release) {
        show('THE INFESTATION HOLDS');
      } else if (state.exposedAt >= 0) {
        show(state.parentHits >= 3 ? 'ANCHOR EXPOSED' : 'TEAR THE PARENT LOOSE');
      } else {
        const cleared = state.openedAt.filter(time => time >= 0).length;
        show(`BREAK THE BROODS   ${cleared} / 3`);
      }
    },
    updateEnemy({ enemy, age, runTime, camera, spawnEnemy }) {
      const { seat, latch, phase, right, up, life, brood } = enemy.entry.data;
      if (enemy.kind === 'parent') {
        enemy.mesh.position.copy(seat);
        enemy.mesh.rotation.set(0.10 + 0.06 * Math.sin(age * 2.2), -0.18, 0.08 * Math.sin(age * 1.3));
        enemy.mesh.scale.setScalar(1 + 0.033 * Math.sin(age * 5) + state.beat * 0.022);
        enemy.mesh.userData.molt = state.parentHits;
        enemy.mesh.userData.exposed = state.exposedAt >= 0;
        return runTime > MARKERS.release && state.freedAt < 0;
      }
      if (age > life || (brood !== undefined && runTime > MARKERS.release)) return true;
      if (brood !== undefined) hatchParent = spawnEnemy;
      const detach = blend(age, 0.04, brood === undefined ? 0.82 : 0.52);
      const turn = age * 2.15 + phase;
      enemy.mesh.position.copy(latch).lerp(seat, detach);
      if (enemy.kind === 'clasp') {
        enemy.mesh.position.addScaledVector(up, detach * Math.sin(age * 3.1 + phase) * 0.36);
        enemy.mesh.lookAt(camera.position);
        enemy.mesh.rotateY(Math.sin(turn) * 0.56);
        enemy.mesh.rotateZ(Math.sin(turn * 0.87) * 0.28);
      } else if (enemy.kind === 'ray') {
        const sweep = Math.sin(age * 2.1 + phase) - Math.sin(phase);
        enemy.mesh.position.addScaledVector(right, sweep * 1.5 * detach).addScaledVector(up, Math.sin(turn * 0.65) * 0.30);
        enemy.mesh.lookAt(camera.position);
        enemy.mesh.rotateX(Math.sin(turn) * 0.29);
        enemy.mesh.rotateZ(sweep * 0.27);
        enemy.mesh.userData.gait = turn * 2.8;
      } else {
        enemy.mesh.position.addScaledVector(right, Math.cos(turn * 1.38) * detach * 0.92)
          .addScaledVector(up, Math.sin(turn * 1.38) * detach * 0.95);
        enemy.mesh.lookAt(camera.position);
        enemy.mesh.rotateY(Math.sin(turn * 0.83) * 0.42);
        enemy.mesh.rotateZ(turn * 0.84);
      }
      enemy.mesh.scale.setScalar(0.78 + detach * (brood === undefined ? 0.22 : 0.46));
    },
    scoreForKill(size, enemy) {
      return (enemy.kind === 'parent' ? 3400 : enemy.entry.data.brood === undefined ? 180 : 330) * (1 + (size - 1) * 0.2);
    },
    scoreForHit(size, enemy) { return enemy.kind === 'parent' ? 105 * size : 0; },
    scoreForVolley(results) { return results.length === 6 && results.every(result => result.killed) ? 1350 : 0; },
    rankForRun(_score, kills, total) {
      if (state.freedAt < 0) return 'STILL ENTANGLED';
      if (kills / total >= 0.94) return 'CLEAR WATER';
      return kills / total >= 0.74 ? 'STRANDKEEPER' : 'CROWN FREED';
    },
    detailsForRun() {
      return [
        state.freedAt >= 0 ? 'The jelly drifts free.' : 'The parent still holds the crown.',
        `${state.openedAt.filter(time => time >= 0).length} of 3 broods cleared`,
      ];
    },
  };

  return { ...level, state, dispose: () => subscriptions.forEach(unsubscribe => unsubscribe()) };
}
