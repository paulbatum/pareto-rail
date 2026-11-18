import { CatmullRomCurve3, MathUtils, Quaternion, Vector3 } from 'three';
import { createMusicTime } from '../../engine/music-time';
import { createSpeedProfile } from '../../engine/speed-profile';
import type { LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner';
import type { EventBus } from '../../events';

export const BPM = 128;
export const TIME = createMusicTime(BPM);
export const DURATION = TIME.bar(32);
export const MARKERS = TIME.markers({ launch: 0, cloudbreak: 7, mesopause: 15, contact: 22, capture: 30 });
export const RAIL_LENGTH = 760;
export const TRACK = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.16);
export const CABLE = { x: -7.5, y: -5.8 };
export const SIGHT_PITCH = -0.17;
export const SIGHT_YAW = -0.13;
const speed = createSpeedProfile(
  [
    [0, 0.62],
    [4, 0.88],
    [12, 1],
    [14, 1.56],
    [19, 1.13],
    [40, 1.08],
    [52, 1.1],
    [55, 1.42],
    [58.3, 0.49],
    [59.65, 0.005],
    [60, 0.005],
  ],
  DURATION,
);

export type Kind = 'petrel' | 'borer' | 'needle' | 'limpet' | 'derrick';
type Formation = { x: number; y: number; side: number; window: number };
type Entry = LockOnSpawnEntry<Kind, Formation>;
const timeline: Entry[] = [];
// Coordinates are fractions of the opening sight picture. Each row is a
// phrase, with stagger measured in beats to keep the final pickup deliberate.
function flight(bar: number, beat: number, kind: Kind, points: number[][], stagger: number, window = 5) {
  points.forEach(([x, y], i) =>
    timeline.push({
      time: TIME.bar(bar, beat + i * stagger),
      kind,
      data: { x, y, side: Math.sign(x) || 1, window },
    }),
  );
}
flight(
  0,
  1,
  'petrel',
  [
    [-0.64, 0.46],
    [-0.24, 0.22],
    [0.23, -0.1],
    [0.66, -0.36],
  ],
  0.55,
);
flight(
  2,
  2,
  'petrel',
  [
    [0.7, 0.48],
    [0.33, 0.63],
    [-0.12, 0.5],
    [-0.52, 0.35],
  ],
  0.4,
);
flight(4, 0, 'borer', [[0.46, -0.52]], 0, 6.4);
flight(
  4,
  2,
  'petrel',
  [
    [-0.68, -0.28],
    [-0.33, -0.1],
    [0.2, 0.23],
  ],
  0.75,
);
flight(
  6,
  2,
  'petrel',
  [
    [-0.78, 0.16],
    [-0.5, 0.4],
    [-0.23, 0.54],
    [0.17, 0.53],
    [0.51, 0.36],
    [0.77, 0.12],
  ],
  0.18,
  5.6,
);
flight(
  8,
  3,
  'needle',
  [
    [0.72, -0.46],
    [-0.61, 0.43],
  ],
  1.2,
  5.3,
);
flight(
  10,
  0,
  'petrel',
  [
    [0.63, 0.38],
    [0.32, -0.08],
    [-0.05, -0.36],
    [-0.48, -0.5],
  ],
  0.6,
);
flight(
  11,
  2,
  'borer',
  [
    [-0.55, 0.62],
    [0.7, -0.27],
  ],
  1,
  6,
);
flight(
  13,
  0,
  'needle',
  [
    [-0.68, -0.03],
    [-0.35, -0.26],
    [0.42, 0.35],
    [0.68, 0.52],
  ],
  0.6,
);
flight(
  15,
  0,
  'limpet',
  [
    [0.62, 0.24],
    [-0.59, 0.09],
  ],
  1,
  6.4,
);
flight(
  16,
  1,
  'needle',
  [
    [-0.59, 0.57],
    [0.24, -0.55],
    [0.7, -0.32],
  ],
  0.75,
);
flight(
  17,
  3,
  'limpet',
  [
    [-0.48, 0.41],
    [0.52, -0.48],
  ],
  2,
  6,
);
flight(
  19,
  0,
  'needle',
  [
    [-0.76, 0.16],
    [-0.34, -0.48],
    [0.29, 0.58],
    [0.67, 0.39],
  ],
  0.35,
);
flight(20, 1, 'limpet', [[0.64, 0.57]], 0, 5.7);
timeline.push({
  kind: 'derrick',
  time: MARKERS.contact,
  data: { x: 0, y: 0, side: 1, window: 13.1 },
  hitStages: [3, 4, 5],
});
timeline.sort((a, b) => a.time - b.time);

export type CarStatus = { shoes: number; hull: number; bossDown: boolean; torn: boolean };
export function createSkyhookGameplay(
  bus: EventBus,
  car: CarStatus = { shoes: 3, hull: 4, bossDown: false, torn: false },
): LockOnRunnerLevel<Kind, Formation> {
  let boss = -1;
  let impacts = 0;
  bus.on('runstart', () => {
    Object.assign(car, { shoes: 3, hull: 4, bossDown: false, torn: false });
    boss = -1;
  });
  bus.on('playerhit', (e) => {
    impacts++;
    car.hull = e.healthRemaining;
  });
  bus.on('spawn', (e) => {
    if (e.kind === 'derrick') {
      boss = e.enemyId;
      bus.emit('bossphase', { phase: 'summoned' });
    }
  });
  bus.on('kill', (e) => {
    if (e.enemyId === boss) {
      car.bossDown = true;
      bus.emit('bossphase', { phase: 'destroyed' });
    }
  });
  const offset = new Vector3();
  return {
    duration: DURATION,
    bpm: BPM,
    spawnTimeline: timeline.map((entry) => ({ ...entry })),
    playerHealth: 4,
    lockRadiusNdc: 0.115,
    timing: { shotDelay: { maxGridSeconds: TIME.beatSeconds, releaseShare: 0.5 } },
    createRail: () =>
      new CatmullRomCurve3(
        [0, 0.33, 0.67, 1].map((u) => new Vector3(0, 0, -RAIL_LENGTH * u).applyQuaternion(TRACK)),
      ),
    // Leave the runner a short sight line beyond the stopped carriage.
    easeRunProgress: (time, duration) => speed.runProgress(time, duration) * 0.99996,
    updateAttractCamera({ camera, modeTime }) {
      camera.position.set(0, Math.sin(modeTime * 0.55) * 0.04, 0);
      camera.quaternion.copy(TRACK);
      camera.rotateY(SIGHT_YAW);
      camera.rotateX(SIGHT_PITCH);
      camera.updateMatrixWorld();
    },
    updateCameraEffects({ camera, runTime }) {
      const settle = 1 - MathUtils.smoothstep(runTime, 57, 59.8);
      camera.rotateY(SIGHT_YAW * settle);
      camera.rotateX(SIGHT_PITCH * settle);
      camera.rotateZ(0.009 * Math.sin(runTime * 2.6) * (1 - MathUtils.smoothstep(runTime, 8, 17)));
      camera.updateMatrixWorld();
    },
    updateEnemy({ enemy, age, runProgress, camera, damagePlayer, enemyState }) {
      const {
        mesh,
        kind,
        entry: { data },
      } = enemy;
      const u = Math.min(1, age / data.window);
      const sweep = MathUtils.smoothstep(u, 0.18, 1);
      let ahead = 36 - u * 26;
      let x = (0.14 + data.x * Math.min(camera.aspect, 1.88) * 0.57) * ahead;
      let y = (data.y * 0.55 - 0.17) * ahead;
      let bank = 0;
      const phase = data.x * 4;
      if (kind === 'petrel') {
        x += Math.sin(age * 1.5 + phase) * 2.4 - data.side * sweep * 7;
        y += Math.sin(age * 2.4 + phase) * 1.3;
        bank = 0.4 * Math.cos(age * 1.5 + phase);
      } else if (kind === 'needle') {
        x *= 1 - sweep;
        y *= 1 - sweep;
        x += data.side * 3 * Math.sin(u * Math.PI * 2);
        ahead -= sweep * 8;
        bank = data.side * age * 1.8;
      } else if (kind === 'limpet' || kind === 'borer') {
        const dive = MathUtils.smoothstep(u, 0.38, 1);
        x = MathUtils.lerp(x + Math.cos(age * 2) * 1.5, CABLE.x, dive);
        y = MathUtils.lerp(y + Math.sin(age * 2) * (kind === 'limpet' ? 2.4 : 1), CABLE.y + 1.1, dive);
        ahead = MathUtils.lerp(ahead, 8, dive);
        bank = kind === 'limpet' ? age * 0.55 : -0.35 * data.side * Math.cos(u * Math.PI);
      } else {
        const state = enemyState(() => ({ exposedStage: -1 }));
        // The runner reads lockable on the timeline entry. Reset on every
        // spawn and only withdraw locks between complete damage stages.
        const ready = age >= [1.2, 4.4, 7.8][enemy.hitStageIndex];
        enemy.entry.lockable = ready;
        if (ready && state.exposedStage !== enemy.hitStageIndex) {
          state.exposedStage = enemy.hitStageIndex;
          bus.emit('bossphase', { phase: 'exposed' });
        }
        ahead = 86 - 79 * u - 10 * Math.sin(Math.PI * u) * u;
        x = CABLE.x + 1.05;
        y = CABLE.y + 2.55 + 0.16 * Math.cos(age * 3);
        const latch = 1 - MathUtils.smoothstep(age, 0.08, 1.18);
        x += latch * 8;
        y += latch * 5;
        bank = 0.035 * Math.sin(age * 3) + latch * 0.51;
      }
      offset.set(x, y, -RAIL_LENGTH * runProgress - ahead).applyQuaternion(TRACK);
      mesh.position.copy(offset);
      mesh.quaternion.copy(TRACK);
      mesh.rotateZ(bank);
      mesh.userData.stroke = age;
      mesh.userData.closingOnCar = (kind === 'limpet' || kind === 'borer') && u > 0.59;
      mesh.userData.damageStage = enemy.hitStageIndex;
      mesh.userData.armored = kind === 'derrick' && enemy.entry.lockable === false;
      if (u < 1) return false;
      if (kind === 'needle') damagePlayer();
      if (kind === 'borer' || kind === 'limpet') {
        car.shoes = Math.max(0, car.shoes - 1);
        if (car.shoes === 0) {
          const before = impacts;
          damagePlayer(4);
          // A cabin hit can briefly grant invulnerability while the carriage
          // is detaching. Keep its last attacker attached until impact lands.
          return impacts !== before;
        }
      }
      if (kind === 'derrick') {
        car.torn = true;
        damagePlayer(4);
      }
      return true;
    },
    scoreForHit: (size) => 15 * size,
    scoreForKill: (size, enemy) =>
      Math.round(
        (enemy.kind === 'derrick' ? 450 : enemy.kind === 'limpet' || enemy.kind === 'borer' ? 85 : 55) *
          (1 + size * 0.25),
      ),
    scoreForVolley: (hits) => (hits.length === 6 ? 360 : 0),
    rankForRun: (_, kills, total) =>
      kills === total ? 'S' : kills / total > 0.8 ? 'A' : kills / total > 0.55 ? 'B' : 'C',
    detailsForRun: () => [
      car.torn
        ? 'Tether severed'
        : !car.shoes
          ? 'Carriage detached'
          : car.hull === 0
            ? 'Cabin breached'
            : 'Hard dock confirmed',
      'Cable shoes ' + car.shoes + '/3',
    ],
  };
}
