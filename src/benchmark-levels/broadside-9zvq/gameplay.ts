import { CatmullRomCurve3, MathUtils, Quaternion, Vector3 } from 'three';
import type { EventBus } from '../../events';
import type { LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner';
import { createMusicTime } from '../../engine/music-time';

export const BPM = 120;
export const musicTime = createMusicTime(BPM, { stepsPerBar: 16 });
export const DURATION = musicTime.bar(30);
export const sections = [
  { name: 'Catapult', time: 0 },
  { name: 'The melee', time: 6 },
  { name: 'Rolling thunder', time: 12 },
  { name: 'Under the keel', time: 22 },
  { name: 'The eye', time: 30 },
  { name: 'Shield batteries', time: 34 },
  { name: 'Escort scramble', time: 42 },
  { name: 'Dorsal trench', time: 48 },
  { name: 'Breakaway', time: 56 },
];

// Two seconds between knots. The change in spacing is the catapult and the flank burn.
const knots = [
  [0, 5, 132],
  [0, 6, 111],
  [0, 11, 60],
  [7, 17, 0],
  [24, 21, -58],
  [35, 9, -111],
  [12, -3, -154],
  [0.5, -4, -212],
  [1, -4, -278],
  [4, -3, -345],
  [15, 1, -408],
  [29, 4, -456],
  [29, 2, -501],
  [20, 1, -550],
  [12, 0, -600],
  [-6, 6, -654],
  [-27, 13, -702],
  [-24, 9, -750],
  [-24, 6, -806],
  [-21, 4, -866],
  [-22, 6, -930],
  [-24, 12, -998],
  [-24, 25, -1062],
  [1, 40, -1116],
  [39, 26, -1134],
  [45, 10, -1080],
  [44, 6, -1007],
  [44, 6, -934],
  [43, 8, -848],
  [44, 12, -759],
  [45, 19, -684],
  [-59, -55, -484],
];
const path = new CatmullRomCurve3(
  knots.map((p) => new Vector3(...p)),
  false,
  'centripetal',
);
path.arcLengthDivisions = 2400;
const lengths = path.getLengths(),
  length = lengths[lengths.length - 1];
export function progress(t: number) {
  const i = MathUtils.clamp(t / 2 / (knots.length - 1), 0, 1) * (lengths.length - 1);
  const lo = Math.floor(i);
  return MathUtils.lerp(lengths[lo], lengths[Math.min(lo + 1, lengths.length - 1)], i - lo) / length;
}
export const routePoint = (time: number) =>
  path.getPoint(MathUtils.clamp(time / 2 / (knots.length - 1), 0, 1));
const smooth = (t: number) => MathUtils.smoothstep(t, 0, 1);

type Kind = 'rapier' | 'manta' | 'spindle' | 'turret' | 'generator' | 'reactor' | 'flak';
type Data = { x: number; y: number; z?: number; life: number; phase: number };
type Entry = LockOnSpawnEntry<Kind, Data>;
const timeline: Entry[] = [];
function wing(bar: number, step: number, kind: Kind, positions: number[][], stagger: number, life: number) {
  positions.forEach(([x, y], i) =>
    timeline.push({
      kind,
      time: bar * 2 + (step + i * stagger) * 0.125,
      data: { x, y, life, phase: i * 1.62 + bar },
    }),
  );
}
const v = [
  [-0.78, 0.43],
  [-0.52, 0.24],
  [-0.27, 0.04],
  [0.27, 0.04],
  [0.52, 0.24],
  [0.78, 0.43],
];
wing(
  0,
  9,
  'rapier',
  [
    [0.63, 0.45],
    [0.19, 0.22],
    [-0.26, 0.69],
  ],
  1,
  4.1,
);
wing(
  2,
  8,
  'manta',
  [
    [-0.66, 0.46],
    [-0.27, 0.2],
    [0.27, -0.13],
    [0.64, -0.44],
  ],
  1,
  4.3,
);
wing(
  4,
  1,
  'spindle',
  [
    [0.73, 0.14],
    [-0.69, -0.29],
    [0.3, 0.53],
  ],
  3,
  3.5,
);
wing(
  6,
  4,
  'rapier',
  [
    [-0.39, 0.79],
    [-0.21, 0.41],
    [0.07, -0.12],
    [0.34, 0.06],
    [0.55, 0.4],
    [0.81, 0.7],
  ],
  1,
  3.9,
);
wing(
  8,
  4,
  'manta',
  [
    [0.66, 0.5],
    [0.71, -0.04],
    [0.46, -0.53],
  ],
  2,
  4,
);
wing(
  9,
  10,
  'rapier',
  [
    [-0.2, 0.55],
    [0.22, 0.43],
    [0.64, 0.3],
  ],
  2,
  3.8,
);
wing(
  11,
  5,
  'spindle',
  [
    [-0.73, -0.52],
    [-0.31, -0.35],
    [0.16, -0.23],
    [0.63, -0.12],
  ],
  1,
  4.4,
);
wing(
  13,
  5,
  'manta',
  [
    [-0.7, -0.19],
    [-0.2, -0.5],
    [0.45, -0.36],
  ],
  2,
  3.6,
);
wing(
  15,
  7,
  'spindle',
  [
    [0.58, 0.27],
    [-0.54, 0.44],
  ],
  4,
  3.0,
);
wing(
  17,
  4,
  'rapier',
  [
    [-0.54, 0.43],
    [0.1, -0.43],
    [0.27, -0.52],
  ],
  2,
  3.6,
);
wing(
  19,
  5,
  'manta',
  [
    [-0.65, 0.5],
    [-0.45, -0.12],
    [-0.17, -0.54],
  ],
  2,
  3.5,
);
wing(21, 8, 'rapier', v, 1, 3.7);
wing(
  23,
  3,
  'spindle',
  [
    [-0.7, 0.44],
    [-0.31, -0.46],
    [0.32, 0.55],
    [0.7, -0.28],
  ],
  2,
  3.2,
);
function fixture(
  kind: Kind,
  time: number,
  x: number,
  y: number,
  z: number,
  life: number,
  hitStages?: number[],
) {
  timeline.push({ kind, time, hitStages, data: { x, y, z, life, phase: 0 } });
}
fixture('turret', 21.35, 22, 17, -499, 3.8);
fixture('turret', 23.65, 28, 17, -555, 4.1);
fixture('turret', 25.9, 12, 17, -610, 4.3);
fixture('generator', 33.6, -4, 6, -811, 4.1);
fixture('generator', 36.25, -4.2, 5, -885, 4.15);
fixture('generator', 39.45, -3.8, 6, -979, 4.25);
fixture('reactor', 49.6, 40, 3.6, -1032, 3.75);
fixture('reactor', 51.5, 49, 3.6, -956, 3.9);
fixture('reactor', 53.45, 42, 3.6, -865, 3.7, [1, 1]);
for (const [t, x, y] of [
  [35.2, -0.62, 0.62],
  [38.55, 0.42, -0.56],
  [41.35, 0.65, 0.34],
  [50.4, -0.56, 0.5],
  [53.2, 0.56, 0.51],
]) {
  timeline.push({ kind: 'flak', time: t, data: { x, y, life: 3.2, phase: t }, countsTowardTotal: false });
}
timeline.sort((a, b) => a.time - b.time);

export const flightLog = () => ({ shields: 0, cores: 0, breakTime: -1, time: 0, exposed: false });
export function createBroadsideGameplay(bus: EventBus, state = flightLog()) {
  const ids = new Map<number, string>();
  let recoil = 0;
  let flagshipAnnounced = false;
  bus.on('fire', ({ volleySize, indexInVolley }) => {
    if (indexInVolley === 0) recoil = Math.max(recoil, volleySize === 6 ? 0.9 : 0.12);
  });
  bus.on('playerhit', () => {
    recoil = 1.35;
  });
  bus.on('runstart', () => {
    ids.clear();
    recoil = 0;
    flagshipAnnounced = false;
    Object.assign(state, { shields: 0, cores: 0, breakTime: -1, time: 0, exposed: false });
  });
  bus.on('spawn', ({ enemyId, kind }) => {
    ids.set(enemyId, kind);
    if (kind === 'generator' && !flagshipAnnounced) {
      flagshipAnnounced = true;
      bus.emit('bossphase', { phase: 'summoned' });
    }
  });
  bus.on('kill', ({ enemyId }) => {
    const kind = ids.get(enemyId);
    if (kind === 'generator' && ++state.shields === 3) {
      state.exposed = true;
      bus.emit('bossphase', { phase: 'exposed' });
    }
    if (kind === 'reactor' && ++state.cores === 3) {
      state.breakTime = state.time;
      bus.emit('bossphase', { phase: 'destroyed' });
    }
    ids.delete(enemyId);
  });
  bus.on('miss', ({ enemyId }) => ids.delete(enemyId));
  const forward = new Vector3(),
    right = new Vector3(),
    up = new Vector3(),
    axis = new Vector3(0, 1, 0);
  const look = new Vector3(),
    eye = new Vector3(),
    rotation = new Quaternion();
  const gameplay: LockOnRunnerLevel<Kind, Data> = {
    bpm: BPM,
    duration: DURATION,
    createRail: () => path,
    easeRunProgress: progress,
    spawnTimeline: timeline,
    playerHealth: 5,
    lockRadiusNdc: 0.145,
    timing: {
      shotDelay: { pattern: 'linear', gapThirtyseconds: 1, releaseShare: 0.58, maxGridSeconds: 0.24 },
      actionSfx: { enabled: true, gridThirtyseconds: 1 },
    },
    updateAttractCamera({ camera, modeTime }) {
      camera.position.set(Math.sin(modeTime * 0.18) * 0.65, 6.2 + Math.sin(modeTime * 0.25) * 0.2, 134);
      camera.lookAt(1, 8, 25);
    },
    updateCameraEffects({ camera, runTime: t, dt }) {
      state.time = t;
      recoil *= Math.exp(-dt * 8);
      const roll =
        -0.29 * Math.exp(-((t - 7) ** 2) / 3) +
        Math.PI * 2 * smooth((t - 8.2) / 4) +
        0.19 * Math.exp(-((t - 20.7) ** 2) / 3) -
        0.49 * Math.exp(-((t - 45.8) ** 2) / 6) +
        0.22 * Math.exp(-((t - 48.6) ** 2) / 2);
      camera.rotateZ(roll + recoil * 0.012 * Math.sin(t * 38));
      camera.rotateX(recoil * 0.012);
      const breakaway = state.breakTime < 0 ? 56 : state.breakTime + 0.3;
      if (t > breakaway) {
        const climb = smooth((t - breakaway) / (DURATION - breakaway));
        rotation.copy(camera.quaternion);
        eye.copy(routePoint(breakaway));
        camera.position.copy(eye).lerp(look.set(465, 345, -1520), climb);
        camera.position.x += 68 * Math.sin(climb * Math.PI);
        camera.position.y += 51 * Math.sin(climb * Math.PI);
        look.copy(routePoint(breakaway + 0.92)).lerp(new Vector3(-4, -7, -560), climb);
        camera.lookAt(look);
        camera.quaternion.slerp(rotation, 1 - smooth((t - breakaway) / 0.56));
      }
      camera.fov =
        62 +
        recoil * 1.7 +
        9 * smooth((t - 1) / 3) -
        7 * smooth((t - 27) / 4) +
        5 * smooth((t - 48) / 2) -
        9 * smooth((t - 56) / 4);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    },
    updateEnemy({ enemy, age, runTime: t, camera, damagePlayer, enemyState }) {
      const { data } = enemy.entry,
        mesh = enemy.mesh;
      const { x, y, z, life, phase } = data,
        kind = enemy.kind;
      if (z !== undefined) {
        mesh.position.set(x, y, z);
        if (kind === 'generator') mesh.rotation.z = Math.PI / 2;
        if (kind === 'turret') mesh.rotation.z = Math.PI;
        const rotor = mesh.getObjectByName('rotor');
        if (kind === 'reactor') {
          const shutter = mesh.getObjectByName('shield shutter');
          if (shutter) shutter.visible = !state.exposed;
          if (rotor) {
            rotor.visible = state.exposed;
            const collar = rotor.getObjectByName('collar');
            if (collar) collar.visible = enemy.hitStageIndex === 0;
            if (enemy.hitStageIndex > 0) rotor.scale.setScalar(1.19 + Math.sin(t * 19) * 0.1);
          }
        }
        if (rotor) rotor.rotation.y = t * (kind === 'generator' ? 2.6 : 1.8);
        return age > life;
      }
      const u = Math.min(1.18, age / life),
        wave = Math.sin(age * 1.6 + phase);
      // Fighters fly an interception course in the rail's unbanked frame.
      // They lead, cross and overtake in world space, independent of pointer look.
      const pos = routePoint(t),
        ahead = routePoint(t + 0.84);
      forward.subVectors(ahead, pos).normalize();
      right.crossVectors(forward, axis).normalize();
      up.crossVectors(right, forward);
      let distance = 45 - 23 * u - 23 * u * u;
      let fx = x,
        fy = y;
      if (kind === 'rapier') {
        fx += 0.19 * (1 - u) * Math.sin(u * 3.4 + phase);
        fy += 0.17 * wave;
      }
      if (kind === 'manta') {
        fx += 0.33 * Math.sin(age * 1.22 + phase);
        fy += 0.18 * Math.cos(age * 1.27 + phase);
      }
      if (kind === 'spindle') {
        fx += 0.16 * Math.cos(age * 2.45 + phase);
        fy += 0.29 * Math.sin(age * 2.45 + phase);
      }
      if (kind === 'flak') {
        distance = 40 * (1 - u) + 1.3;
        fx *= 1 - u;
        fy *= 1 - u;
        if (u >= 0.97) {
          const fuse = enemyState(() => ({ spent: false }));
          if (!fuse.spent) {
            fuse.spent = true;
            damagePlayer();
          }
          return true;
        }
      }
      mesh.position
        .copy(pos)
        .addScaledVector(forward, distance)
        .addScaledVector(right, fx * 38 * Math.min(1, camera.aspect / (16 / 9)) * (1 - u * 0.63))
        .addScaledVector(up, fy * 27 * (1 - u * 0.6));
      mesh.lookAt(camera.position);
      mesh.rotateZ(kind === 'spindle' ? age * 2 + phase : (kind === 'manta' ? 0.5 : 0.3) * wave);
      return age > life;
    },
    validateRelease(enemies) {
      const shielded = enemies.filter((e) => e.kind === 'reactor' && !state.exposed);
      if (shielded.length)
        bus.emit('shielded', {
          shields: shielded.map((e) => ({ enemyId: e.id, worldPosition: e.mesh.position.clone() })),
          blockedEnemyIds: shielded.map((e) => e.id),
        });
      return enemies.filter((e) => !shielded.includes(e));
    },
    rankForRun(_score, kills, total) {
      const ratio = kills / total;
      if (state.cores < 3) return ratio > 0.66 ? 'B' : 'C';
      if (ratio > 0.91) return 'S';
      return ratio > 0.72 ? 'A' : 'B';
    },
    scoreForHit: () => 150,
    scoreForKill: (n, e) =>
      (e.kind === 'reactor' ? 700 : e.kind === 'generator' ? 450 : e.kind === 'turret' ? 240 : 100) +
      35 * (n - 1),
    scoreForVolley: (members) => (members.length === 6 && members.every((m) => m.killed) ? 600 : 0),
    detailsForRun: () => [
      state.cores === 3
        ? 'Flagship destroyed'
        : state.exposed
          ? 'Flagship escaped with shields down'
          : 'Flagship survived',
      `Generators ${state.shields}/3   ·   Reactors ${state.cores}/3`,
    ],
  };
  return gameplay;
}
