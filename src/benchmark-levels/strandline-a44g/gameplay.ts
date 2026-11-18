import { CatmullRomCurve3, MathUtils, Quaternion, Vector3 } from 'three';
import type { EventBus } from '../../events';
import type { LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner';
import { createMusicTime } from '../../engine/music-time';

export const BPM = 96;
export const time = createMusicTime(BPM);
export const duration = time.bar(24);
export const crown = new Vector3(24, 17, -89);
export const seaUp = new Vector3(0, 1, 0);
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
export const smooth = (x: number) => MathUtils.smoothstep(x, 0, 1);
// The current falls away at the roots. Filaments and attached parasites use
// the same displacement, so a clamp holds its place while the host breathes.
export function currentAt(p: Vector3) {
  const length = Math.min(1, Math.max(0, (p.z + 110) / 125));
  return v(
    Math.sin(p.z * 0.059 + p.x * 0.026) * 1.85 * length,
    Math.cos(p.z * 0.041 + p.y * 0.045) * 0.95 * length,
    0.5 * length * Math.sin(p.x * 0.083),
  );
}
export const rail = new CatmullRomCurve3(
  [
    v(12, -33, 92),
    v(3, -30, 63),
    v(-14, -19, 40),
    v(-5, -19, 14),
    v(-35, -13, -2),
    v(-61, 0, -30),
    v(-60, 9, -61),
    v(-36, 7, -83),
    v(-10, -8, -59),
    v(15, -12, -55),
    v(45, -5, -47),
    v(58, 2, -60),
    v(51, 7, -69),
    v(40, 5, -78),
  ],
  false,
  'centripetal',
);
const approach = (t: number) => Math.min(0.972, (t / 42) * 0.972);
const dock = rail.getPointAt(approach(42));
const forward = crown.clone().sub(dock).normalize();

// The pilot turns her head across the outer bend, then tracks the crown on approach.
export function course(t: number) {
  const u = approach(t);
  const eye = rail.getPointAt(u);
  const ahead = rail
    .getPointAt(u + 0.025)
    .sub(eye)
    .normalize();
  const view = v(0, 34, -118).sub(eye).normalize();
  ahead.lerp(view, smooth((u - 0.3) / 0.12) * (1 - smooth((u - 0.53) / 0.12)) * 0.94).normalize();
  ahead.lerp(crown.clone().sub(eye).normalize(), smooth((u - 0.77) / 0.12)).normalize();
  const right = new Vector3().crossVectors(ahead, seaUp).normalize();
  const up = new Vector3().crossVectors(right, ahead).normalize();
  return { eye, ahead, right, up };
}

type Kind = 'hook' | 'veil' | 'roe' | 'brood' | 'parent';
type Site = {
  seat: Vector3;
  perch: Vector3;
  right: Vector3;
  up: Vector3;
  dir: Vector3;
  seed: number;
  site: number;
  clutch: number;
};
type Entry = LockOnSpawnEntry<Kind, Site>;
export const spawns: Entry[] = [];
function shoal(bar: number, beat: number, kind: Kind, slots: number[][], stagger: number) {
  slots.forEach(([x, y], i) => {
    const at = time.bar(bar, beat + i * stagger);
    const { eye, ahead, right, up } = course(at);
    const seed = spawns.length * 2.39996;
    const seat = eye
      .addScaledVector(ahead, 25 + 2.7 * Math.cos(seed))
      .addScaledVector(right, x)
      .addScaledVector(up, y);
    const perch = seat.clone();
    if (bar >= 5 && bar < 10) {
      // On the outside turn, swimmers leave the forest for open water.
      perch.x = Math.max(-37, perch.x);
      perch.y = Math.min(-8, perch.y);
      const intercept = course(at + 2.1);
      seat
        .copy(intercept.eye)
        .addScaledVector(intercept.ahead, 24)
        .addScaledVector(intercept.right, x)
        .addScaledVector(intercept.up, y);
    }
    spawns.push({
      time: at,
      kind,
      hitPoints: kind === 'roe' ? 2 : 1,
      data: { seat, perch, right, up, dir: ahead, seed, site: spawns.length, clutch: -1 },
    });
  });
}
shoal(
  0,
  1,
  'hook',
  [
    [-11, 4],
    [9, -5],
  ],
  1.25,
);
shoal(
  1,
  2,
  'veil',
  [
    [12, 5],
    [0, -6],
    [-12, 2],
  ],
  0.6,
);
shoal(
  2,
  3,
  'hook',
  [
    [-13, -5],
    [-5, 5],
    [7, 7],
    [13, -3],
  ],
  0.45,
);
shoal(
  4,
  0,
  'roe',
  [
    [-10, 4],
    [9, -4],
  ],
  1.5,
);
shoal(
  5,
  0,
  'veil',
  [
    [-14, -5],
    [-7, 1],
    [2, 6],
    [12, 5],
  ],
  0.55,
);
shoal(
  6,
  2,
  'hook',
  [
    [12, -6],
    [7, 0],
    [0, 6],
    [-8, 7],
    [-13, 1],
    [-10, -6],
  ],
  0.22,
);
shoal(
  9,
  0.2,
  'veil',
  [
    [-12, 5],
    [11, -4],
  ],
  0.75,
);
shoal(
  9,
  3,
  'roe',
  [
    [-10, -5],
    [10, 5],
  ],
  1,
);
shoal(
  10,
  3,
  'hook',
  [
    [13, 3],
    [5, -5],
    [-5, -7],
    [-14, 0],
  ],
  0.35,
);
shoal(
  12,
  0,
  'veil',
  [
    [-12, 6],
    [0, 1],
    [11, -6],
  ],
  0.55,
);
shoal(
  13,
  0,
  'roe',
  [
    [12, 6],
    [-11, -5],
  ],
  1,
);
shoal(
  14,
  0,
  'hook',
  [
    [-13, 4],
    [-8, -5],
    [0, -8],
    [9, -5],
    [13, 3],
    [2, 7],
  ],
  0.25,
);
shoal(
  15,
  1,
  'veil',
  [
    [9, 5],
    [-10, -4],
  ],
  0.5,
);

export const clutchSize = [3, 4, 5];
export const broodTimes = [16.5, 18, 19.5].map((b) => time.bar(b));
const bossSite = {
  seat: crown,
  perch: crown,
  right: new Vector3().crossVectors(forward, seaUp).normalize(),
  up: new Vector3(),
  dir: forward,
  seed: 0,
  site: -1,
  clutch: -1,
};
bossSite.up.crossVectors(bossSite.right, forward);
for (let c = 0; c < 3; c++)
  for (let i = 0; i < clutchSize[c]; i++) {
    const theta = 0.65 + c * 1.9 + (i * Math.PI * 2) / clutchSize[c];
    spawns.push({
      kind: 'brood',
      time: broodTimes[c] + i * time.stepSeconds,
      data: { ...bossSite, seed: theta, clutch: c },
    });
  }

export function createStrandlineGameplay(bus: EventBus): LockOnRunnerLevel<Kind, Site> {
  const living = new Map<number, number>();
  let remaining = [...clutchSize],
    freed = -1,
    exposed = false,
    clock = 0,
    cleansed = 0;
  let kick = 0;
  bus.on('fire', (e) => {
    if (!e.letter && e.volleySize === 6 && e.indexInVolley === 0) kick = 2.1;
  });
  let summon: ((entry: Entry) => number) | undefined;
  bus.on('runstart', () => {
    remaining = [...clutchSize];
    living.clear();
    freed = -1;
    exposed = false;
    cleansed = 0;
    clock = 0;
    kick = 0;
  });
  bus.on('kill', ({ enemyId, letter }) => {
    if (letter) return;
    cleansed++;
    const c = living.get(enemyId);
    if (c === -1) {
      freed = clock;
      bus.emit('bossphase', { phase: 'destroyed' });
    } else if (c !== undefined && --remaining[c] === 0 && remaining.every((n) => n === 0)) {
      exposed = true;
      bus.emit('bossphase', { phase: 'exposed' });
      summon?.({ time: clock, kind: 'parent', hitPoints: 4, data: bossSite });
    }
    living.delete(enemyId);
  });
  return {
    bpm: BPM,
    duration,
    createRail: () => rail,
    spawnTimeline: spawns,
    easeRunProgress: approach,
    lockRadiusNdc: 0.115,
    allowLockUndo: true,
    updateCameraEffects({ camera, runTime, dt }) {
      clock = runTime;
      const u = approach(clock),
        { eye, ahead } = course(clock);
      // Retain the runner's pointer steering around the authored sightline.
      const steering = camera.quaternion.clone();
      camera.lookAt(rail.getPointAt(u + 0.025));
      steering.premultiply(camera.quaternion.clone().invert());
      if (clock < 1) steering.identity();
      const moon = smooth((clock - 16) / 2.8) * (1 - smooth((clock - 22) / 2.4));
      const retreat = freed < 0 ? 0 : smooth((clock - freed) / Math.max(0.01, duration - freed));
      kick *= Math.exp(-dt * 5.8);
      const fov = 62 - 12 * moon - 7 * retreat + kick;
      if (Math.abs(camera.fov - fov) > 0.001) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      if (freed >= 0) {
        const p = retreat;
        const focus = crown.clone().lerp(v(0, -24, -33), p);
        const sight = ahead.clone().lerp(
          rail
            .getPointAt(u + 0.025)
            .sub(eye)
            .normalize(),
          p,
        );
        // Widen the final shot on a narrow viewport so the tail stays in frame.
        const distance = dock.distanceTo(crown) + 195 * Math.max(1, 1.52 / camera.aspect) * p;
        if (camera.far < distance + 145) {
          camera.far = distance + 200;
          camera.updateProjectionMatrix();
        }
        camera.position.copy(focus).addScaledVector(sight, -distance);
        camera.lookAt(focus);
      } else {
        camera.position.copy(eye);
        const glance = smooth((clock - 58) / 2);
        ahead.lerp(
          rail
            .getPointAt(u + 0.025)
            .sub(eye)
            .normalize(),
          glance,
        );
        camera.lookAt(eye.clone().add(ahead));
        camera.rotateZ(0.095 * Math.sin(u * 16) * Math.sin(Math.PI * u) * (1 - smooth((u - 0.8) / 0.15)));
      }
      camera.quaternion.multiply(steering);
      camera.updateMatrixWorld();
    },
    updateAttractCamera({ camera, modeTime }) {
      camera.position.set(-53 + Math.sin(modeTime * 0.17) * 1.4, -3, -40);
      camera.lookAt(0, 20, -108);
      camera.updateMatrixWorld();
    },
    updateEnemy({ enemy, age, spawnEnemy, runTime }) {
      const { seat, perch, right, up, dir, seed, clutch } = enemy.entry.data;
      const mesh = enemy.mesh;
      mesh.userData.site = enemy.entry.data.site;
      mesh.userData.clutch = clutch;
      mesh.position.copy(seat);
      if (enemy.kind === 'parent' || enemy.kind === 'brood') {
        summon = spawnEnemy;
        living.set(enemy.id, enemy.kind === 'parent' ? -1 : clutch);
        if (enemy.kind === 'brood') {
          enemy.entry.lockable = age >= 0.42;
          const radius = 1.3 + smooth(age / 0.86) * (7.4 + clutch * 0.86);
          const a = seed + age * (clutch % 2 ? -0.28 : 0.27);
          mesh.position
            .addScaledVector(right, Math.cos(a) * radius * 1.25)
            .addScaledVector(up, Math.sin(a) * radius * 0.79)
            .addScaledVector(dir, -3.8 - smooth(age) * 2);
          mesh.quaternion.setFromUnitVectors(v(0, 0, 1), dir.clone().negate());
          mesh.rotateZ(a - Math.PI * 0.5);
        } else {
          mesh.quaternion.setFromUnitVectors(v(0, 0, 1), dir.clone().negate());
          mesh.rotateZ(0.08 * Math.sin(age * 2));
        }
        return false;
      }
      const release = smooth((age - 0.35) / 1.25);
      mesh.position
        .copy(perch)
        .lerp(seat, release)
        .addScaledVector(currentAt(perch), Math.sin(runTime * 0.83) * (1 - release));
      const side = Math.cos(seed) > 0 ? 1 : -1;
      const sway = Math.sin(age * 2 + seed);
      if (enemy.kind === 'hook')
        mesh.position
          .addScaledVector(right, side * release * (3 + 2 * sway))
          .addScaledVector(up, release * 2.8 * Math.sin(age * 2.7));
      if (enemy.kind === 'veil')
        mesh.position
          .addScaledVector(right, -side * release * age * 1.7)
          .addScaledVector(up, release * 3 * Math.sin(age * 1.4 + seed));
      if (enemy.kind === 'roe')
        mesh.position
          .addScaledVector(up, release * (1.3 * age + 1.4 * sway))
          .addScaledVector(right, release * Math.sin(age + seed));
      mesh.position.addScaledVector(dir, -release * (1.7 + 0.35 * age));
      mesh.quaternion.copy(new Quaternion().setFromUnitVectors(v(0, 0, 1), dir.clone().negate()));
      mesh.rotateZ(seed * 0.36 + (enemy.kind === 'hook' ? 0.9 : 0.26) * sway * release);
      mesh.userData.stroke = release * (0.5 + 0.5 * Math.sin(runTime * 6 + seed));
      return age > 5.1;
    },
    scoreForKill: (n, e) => (e.kind === 'parent' ? 2500 : 100 + 45 * (n - 1)),
    scoreForHit: (n) => 40 * n,
    scoreForVolley: (r) => (r.length === 6 ? 600 : 0),
    detailsForRun: () => [
      freed >= 0 ? 'Host released' : exposed ? 'Parent exposed' : 'Colony persists',
      remaining.filter((n) => n === 0).length + ' / 3 broods cleared',
      cleansed + ' parasites removed',
    ],
  };
}
