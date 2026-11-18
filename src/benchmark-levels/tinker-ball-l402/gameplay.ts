import { CatmullRomCurve3, MathUtils, Quaternion, Vector3, PerspectiveCamera } from 'three';
import { createMusicTime } from '../../engine/music-time';
import type { LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner';

export const BPM = 128;
export const time = createMusicTime(BPM);
export const duration = time.bar(32);
export const markers = time.markers({ buttonBox: 0, bobbins: 10, lumber: 19, spill: 24, coast: 31 });
export type Critter = 'buttonbug' | 'pinwheel' | 'caliper' | 'bobbin' | 'pegwing' | 'potbelly' | 'spill';
type Entry = LockOnSpawnEntry<Critter, { lane: number; height: number; seed: number; }>;
const route = new CatmullRomCurve3([
  [-62, 65], [-63, 53], [-55, 43], [-55, 30], [-64, 20], [-61, 4], [-48, -8], [-51, -29], [-36, -48], [-12, -54],
  [14, -46], [42, -50], [64, -29], [62, -2], [38, 13], [7, 5], [-24, 4], [-48, 10],
].map(([x, z]) => new Vector3(x, 0, z)));
const sectionLength = time.bar(2);
export function pathPoint(t: number) { return route.getPoint(MathUtils.clamp(t / (sectionLength * 17), 0, 1)); }
export function sizeAt(t: number) {
  return .59 + .21 * MathUtils.smoothstep(t, 0, 16) + .82 * MathUtils.smoothstep(t, 14, 26) + 1.05 * MathUtils.smoothstep(t, 31, 42) + .33 * MathUtils.smoothstep(t, 47, 55);
}
export function track(t: number) {
  const center = pathPoint(t);
  const forward = pathPoint(t + .25).sub(pathPoint(t - .25)).normalize();
  return { center, forward, right: new Vector3(-forward.z, 0, forward.x), unit: sizeAt(t) };
}
// A small second curve inside the big bends. The catch points and camera use the
// same coordinate so the ball runs through the pieces even around hairpin turns.
export function rollPoint(t: number) {
  const { center, right, unit } = track(t);
  const coast = 1 - .9 * MathUtils.smoothstep(t, 57.3, 59.7);
  return center.addScaledVector(right, unit * coast * (1.75 * Math.sin(t * 1.2) + .4 * Math.sin(t * 2.15)));
}
export function frame(camera: PerspectiveCamera, t: number, attract = false) {
  const { center, forward, right, unit } = track(t);
  const coast = MathUtils.smoothstep(t, 55.9, 59);
  const scale = attract ? 1.75 : unit * (1 + .23 * coast);
  camera.position.copy(center).addScaledVector(forward, -9.5 * scale).addScaledVector(right, Math.sin(t * 1.2) * unit * .55);
  camera.position.y = (6.1 + .08 * Math.sin(t * 4)) * scale;
  const look = center.clone().addScaledVector(forward, 12 * scale);
  look.y = (1.7 - 1.25 * coast) * scale;
  camera.lookAt(look);
  camera.rotateZ(.018 * Math.sin(t * 1.42));
  camera.updateMatrixWorld();
}
// The runner keeps the rail's last tangent for REPLAY. Continue the camera
// spline through the final look point so the finished marble stays in view.
const probe = new PerspectiveCamera();
const cameraStops = Array.from({ length: 121 }, (_, n) => {
  frame(probe, n * .5);
  return probe.position.clone();
});
cameraStops.push(probe.position.clone().addScaledVector(probe.getWorldDirection(new Vector3()), 28));
const cameraRail = new CatmullRomCurve3(cameraStops);
cameraRail.arcLengthDivisions = 1210;
const distances = cameraRail.getLengths(1210);
function cameraProgress(t: number) {
  const index = Math.min(1200, t * 20);
  const i = Math.floor(index);
  return MathUtils.lerp(distances[i], distances[i + 1], index - i) / distances[1210];
}
const extraLook = new Quaternion();
const entries: Entry[] = [];
function wave(bar: number, beat: number, kind: Critter, lanes: number[], heights: number[] = [0], stagger = .25) {
  lanes.forEach((lane, i) => entries.push({
    time: time.bar(bar, beat + i * stagger),
    kind,
    data: { lane, height: heights[i % heights.length], seed: entries.length * 2.39996 },
    ...(kind === 'spill' ? { hitStages: [2, 3, 3] } : {})
  }));
}
wave(0, 1, 'buttonbug', [-.6, .55]);
wave(1, 2, 'pinwheel', [.7, -.38], [.65, .85], .5);
wave(3, 0, 'buttonbug', [-.78, -.22, .48]);
wave(4, 2, 'caliper', [.65, -.55], [0, .2], .75);
wave(6, 0, 'pinwheel', [-.7, 0, .68], [.55, .9, .64]);
wave(6, .5, 'buttonbug', [-.52, .25, .78], [0], .125);
wave(7, 2, 'buttonbug', [.72, .12, -.6]);
wave(9, 0, 'caliper', [-.73, .55]);
wave(9, 2, 'pinwheel', [.12], [.93]);
wave(10, .5, 'bobbin', [-.58, .67]);
wave(11, 2, 'pegwing', [.65, -.62], [.68, .92]);
wave(13, 0, 'potbelly', [-.7, .16, .76]);
wave(14, 2, 'bobbin', [.47, -.65]);
wave(15, 1, 'pegwing', [-.74, -.1, .62], [.68, .94, .72]);
wave(16, 2, 'potbelly', [.66, -.5]);
wave(17, 2.5, 'bobbin', [-.65, .68]);
wave(18, 1, 'pegwing', [.15], [.89]);
wave(19, 0, 'caliper', [-.75, .62]);
wave(20, 1, 'pegwing', [.78, .2, -.6], [.65, .96, .58]);
wave(20, 1.5, 'caliper', [.56, -.12, -.78], [0], .125);
wave(21, 2, 'potbelly', [-.71, .68]);
wave(22, 2, 'caliper', [.52, -.66]);
wave(23, .5, 'pegwing', [-.48, .65], [.8, .61]);
wave(24, 0, 'spill', [0]);
wave(25, 1, 'pegwing', [-.66, .7], [.82, .65]);
wave(27, 0, 'potbelly', [.67, -.68]);
wave(28, 2, 'pegwing', [.64, -.69], [.82, .66]);

export const tinkerBallGameplay: LockOnRunnerLevel<Critter, Entry['data']> = {
  bpm: BPM,
  duration,
  createRail: () => cameraRail,
  easeRunProgress: cameraProgress,
  spawnTimeline: entries.sort((a, b) => a.time - b.time),
  lockRadiusNdc: .14,
  allowLockUndo: true,
  timing: { shotDelay: { maxGridSeconds: .47 } },
  updateCameraEffects({ camera, runTime, runProgress }) {
    // Preserve the runner's pointer-edge look relative to the chase shot.
    probe.position.copy(cameraRail.getPointAt(runProgress));
    probe.lookAt(cameraRail.getPointAt(Math.min(1, runProgress + .025)));
    extraLook.copy(probe.quaternion).invert().multiply(camera.quaternion);
    frame(camera, runTime);
    if (runTime > 1) camera.quaternion.multiply(extraLook);
    camera.updateMatrixWorld();
  },
  updateAttractCamera: ({ camera, modeTime }) => frame(camera, .6 + .45 * Math.sin(modeTime * .35), true),
  updateEnemy({ enemy, runTime, age, enemyState, camera }) {
    const { kind, mesh, entry } = enemy;
    const { seed, lane, height } = entry.data;
    const boss = kind === 'spill';
    // The crawlers flee down the bench for a few seconds, then lose ground.
    const follow = boss ? runTime : entry.time + Math.min(age * .69, 2.75);
    const { center, forward, right, unit } = track(follow);
    const gait = age * (kind === 'bobbin' ? 7 : 4.4) + seed;
    const closing = boss ? 10 - MathUtils.smoothstep(runTime, 52, 57) * 9 : (kind === 'buttonbug' ? 4.4 : 9) - Math.max(0, age - 2.8) * 1.5;
    const side = boss ? Math.sin(age * .72) * 3.8 : lane * 13 + Math.sin(gait * .47) * (kind === 'pinwheel' ? 2 : .65);
    mesh.position.copy(center).addScaledVector(forward, closing * unit).addScaledVector(right, side * unit * Math.min(1, camera.aspect / 1.55));
    let y = 1.25 + height * 8;
    if (kind === 'pegwing') y += 1.45 * Math.sin(gait * .77);
    if (kind === 'potbelly') y += Math.pow(Math.abs(Math.sin(gait * .7)), 1.7) * 2.8;
    if (kind === 'pinwheel') y += 1.2 * Math.sin(gait * .68);
    if (kind === 'caliper') y += .7 + .55 * Math.abs(Math.cos(gait));
    if (boss) y = 3.5 + .45 * Math.sin(age * 3);
    mesh.position.y = y * unit;
    if (boss) {
      const heart = rollPoint(57.3);
      heart.y = 2.4 * unit;
      mesh.position.lerp(heart, MathUtils.smoothstep(runTime, 52.5, 55.8));
    }
    mesh.rotation.set(0, Math.atan2(-forward.x, -forward.z), 0);
    mesh.rotateZ(boss ? .08 * Math.sin(age * 2) : Math.sin(gait) * (kind === 'pegwing' ? .27 : .12));
    const state = enemyState(() => ({ stage: 0, changed: -10 }));
    if (state.stage !== enemy.hitStageIndex) {
      state.stage = enemy.hitStageIndex;
      state.changed = runTime;
    }
    const reform = boss ? MathUtils.smoothstep(runTime - state.changed, 0, 1.1) : 1;
    if (boss) {
      entry.lockable = reform > .82 && runTime >= [0, time.bar(26), time.bar(29)][enemy.hitStageIndex];
      mesh.position.y += (1 - reform) * 1.7 * unit;
      mesh.position.addScaledVector(right, (1 - reform) * unit * (state.stage === 1 ? 2 : -2));
    }
    mesh.scale.setScalar(unit * (boss ? 2.3 : 1.05) * (.65 + .35 * MathUtils.smoothstep(age, 0, .25)));
    // Geometry is optional here because the mechanical simulator supplies bare meshes.
    mesh.userData.pose?.(gait, enemy.hitStageIndex, reform, entry.lockable !== false);
    if (boss && runTime >= 57.3) {
      mesh.scale.multiplyScalar(1 - MathUtils.smoothstep(runTime, 57.3, 57.75));
      return runTime >= 57.75;
    }
    return !boss && age > 5.65;
  },
  scoreForKill: (n, e) => (e.kind === 'spill' ? 1250 : 85) + n * n * 9,
  scoreForHit: (n) => 55 + n * 12,
  scoreForVolley: (results) => results.length === 6 ? 600 : 0,
  rankForRun: (_s, k, n) => k / n >= .92 ? 'MASTER TINKER' : k / n >= .64 ? 'CABINET MAKER' : k / n >= .32 ? 'MENDER' : 'APPRENTICE',
};
