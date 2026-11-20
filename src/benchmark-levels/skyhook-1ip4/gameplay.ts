import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import type { LockOnEnemyUpdate, LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner-types';
import { hostileShotAimPoint, shotBehindCamera, steerHomingShot, updateHostileShotImpact, type HostileShotImpactState } from '../../engine/hostile-shot';
import type { EventBus } from '../../events';
import { BARS, BOSS_STAGE_TIMES, BPM, BREACH_TIME, DURATION, GRIP_STAGES, HULL, MARKERS, RAIL_LENGTH, SPEED, TETHER_X, TETHER_Y, TIME } from './timing';

type Fighter = 'kite' | 'cutter' | 'sentry' | 'tug';
type Kind = Fighter | 'slug' | 'grapnel';
type Lane = { x: number; y: number; phase: number; duration: number; depth: number; armSentry: boolean };
type SpawnData = Lane | { origin: Vector3; role: 'bolt' } | null;
type Entry = LockOnSpawnEntry<Kind, SpawnData>;
type Update = LockOnEnemyUpdate<Kind, SpawnData>;

const CRAFT = {
  kite:   { duration: 4.7, depth: 43, hp: 1, points: 100 },
  cutter: { duration: 6.2, depth: 46, hp: 2, points: 270 },
  sentry: { duration: 5.6, depth: 48, hp: 1, points: 155 },
  tug:    { duration: 5.4, depth: 44, hp: 2, points: 215 },
};

// Each row is a phrase, with its individual entrances on the sixteenth grid.
type Cue = [step: number, kind: Fighter, x: number, y: number, armSentry?: boolean];
const WAVES: Array<[bar: number, cues: Cue[]]> = [
  [1, [[0, 'kite', -.70, .47], [3, 'kite', -.37, -.46], [10, 'kite', .67, .51]]],
  [3, [[8, 'kite', .72, -.24], [10, 'kite', -.64, .27], [14, 'cutter', -.36, -.55], [19, 'kite', .06, .67]]],
  [5, [[8, 'kite', -.73, -.46], [10, 'kite', .63, .08], [14, 'kite', -.23, .71], [20, 'kite', .65, -.57]]],
  [7, [[7, 'sentry', -.66, .39], [10, 'kite', .64, .41], [12, 'kite', -.42, -.54], [16, 'kite', .52, -.65], [21, 'sentry', .30, .72], [24, 'kite', -.74, .02]]],
  [10, [[2, 'cutter', -.50, -.55], [5, 'sentry', .72, .52, true], [8, 'kite', -.69, .61], [14, 'sentry', .57, -.26]]],
  [12, [[1, 'sentry', -.72, -.46], [4, 'kite', .67, .66], [10, 'kite', -.47, .68], [12, 'sentry', .69, -.55]]],
  [14, [[8, 'tug', -.69, .49], [11, 'cutter', .59, -.55], [14, 'tug', .68, .39], [20, 'sentry', -.53, -.55], [24, 'sentry', .13, .69]]],
  [17, [[2, 'tug', .70, -.35], [6, 'tug', -.69, -.41], [11, 'sentry', -.39, .66], [14, 'tug', .59, .63], [21, 'sentry', .56, -.55]]],
  [19, [[0, 'cutter', -.68, .54], [4, 'tug', .72, -.42], [7, 'sentry', .61, .58, true]]],
  [21, [[4, 'tug', -.66, -.49], [8, 'sentry', .69, .56]]],
  [23, [[2, 'tug', .68, -.44], [5, 'sentry', -.71, .47], [10, 'tug', -.62, -.32]]],
];

export function createSkyhookGameplay(bus: EventBus): LockOnRunnerLevel<Kind, SpawnData> & { dispose(): void } {
  const spawnTimeline: Entry[] = WAVES.flatMap(([bar, cues]) => cues.map(([step, kind, x, y, armSentry = false], index) => ({
    time: TIME.step(bar, step),
    kind,
    hitPoints: CRAFT[kind].hp,
    data: { duration: CRAFT[kind].duration, depth: CRAFT[kind].depth, x, y, armSentry, phase: bar * 1.71 + index * 2.13 },
  })));
  spawnTimeline.push({ time: MARKERS.contact, kind: 'grapnel', hitStages: GRIP_STAGES, data: null, lockable: false });
  spawnTimeline.sort((a, b) => a.time - b.time);
  const totalCutters = spawnTimeline.filter(({ kind }) => kind === 'cutter').length;

  let grapnelId = -1;
  let hull = HULL;
  let cuttersStopped = 0;
  let breakTime = Infinity;
  let lastTime = 0;
  const cutters = new Set<number>();
  const aim = new Vector3();

  const listeners = [
    bus.on('runstart', () => {
      grapnelId = -1;
      hull = HULL;
      cuttersStopped = 0;
      breakTime = Infinity;
      lastTime = 0;
      cutters.clear();
    }),
    bus.on('spawn', ({ enemyId, kind }) => {
      if (kind === 'cutter') cutters.add(enemyId);
      if (kind === 'grapnel') {
        grapnelId = enemyId;
        bus.emit('bossphase', { phase: 'summoned' });
      }
    }),
    bus.on('stage', ({ enemyId, stageIndex }) => {
      if (enemyId === grapnelId && stageIndex === GRIP_STAGES.length - 1) bus.emit('bossphase', { phase: 'exposed' });
    }),
    bus.on('kill', ({ enemyId }) => {
      if (cutters.delete(enemyId)) cuttersStopped += 1;
      if (enemyId === grapnelId) {
        breakTime = lastTime;
        bus.emit('bossphase', { phase: 'destroyed' });
      }
    }),
    bus.on('miss', ({ enemyId }) => { cutters.delete(enemyId); }),
    bus.on('playerhit', ({ healthRemaining }) => { hull = healthRemaining; }),
  ];

  function updateEnemy(context: Update) {
    const { enemy, runProgress, runTime, age, camera, damagePlayer } = context;
    const { kind, mesh, entry } = enemy;
    if (kind === 'grapnel') {
      const descent = MathUtils.clamp(age / (BREACH_TIME - MARKERS.contact), 0, 1);
      const depth = MathUtils.lerp(102, 7, descent ** 1.22);
      const step = age * Math.PI * 2 * 1.3;
      mesh.position.set(TETHER_X - .55 + Math.sin(step) * .23, TETHER_Y + 4.65 + Math.cos(step * 2) * .2, -RAIL_LENGTH * runProgress - depth);
      mesh.rotation.z = Math.sin(step) * .045;
      entry.lockable = runTime >= BOSS_STAGE_TIMES[enemy.hitStageIndex];
      mesh.userData.exposed = entry.lockable;
      mesh.userData.phase = enemy.hitStageIndex;
      mesh.userData.gait = step;
      mesh.userData.integrity = enemy.hitPointsRemaining;
      if (runTime >= BREACH_TIME) {
        // Repeat through the hull's damage cooldown if an escort hit just landed.
        damagePlayer(HULL);
        return;
      }
      return;
    }

    if (runTime > breakTime + .76) return true;
    if (kind === 'slug' && entry.data && 'origin' in entry.data) {
      return updateSlug(context, entry.data.origin);
    }

    const lane = entry.data;
    if (!lane || !('duration' in lane)) return true;
    const t = MathUtils.clamp(age / lane.duration, 0, 1);
    const phase = lane.phase;
    let depth = MathUtils.lerp(lane.depth, 13, t ** .86);
    let x = lane.x;
    let y = lane.y;
    switch (kind) {
      case 'kite': {
        const gust = Math.sin(age * 2.6 + phase);
        x += .17 * gust + .11 * t * Math.sign(x);
        y += .16 * Math.cos(age * 3.25 + phase);
        mesh.rotation.set(.16 * Math.cos(age * 3 + phase), -.31 * gust, -.46 * gust);
        break;
      }
      case 'cutter': {
        const dive = MathUtils.smoothstep(t, .60, 1);
        depth = MathUtils.lerp(depth, 7.2, dive);
        x = MathUtils.lerp(x + .10 * Math.cos(age * 1.9 + phase), TETHER_X / 7.2, dive);
        y = MathUtils.lerp(y - .06 * Math.sin(age * 1.9), -.68, dive);
        mesh.rotation.set(.2 + dive * .35, .3 * Math.sign(x), -lane.x * .6 * (1 - dive));
        mesh.userData.attack = MathUtils.smoothstep(t, .46, .89);
        break;
      }
      case 'sentry': {
        const strafe = Math.sin(age * 1.55 + phase);
        x += .18 * strafe;
        y += .11 * Math.sin(age * 2.5 + phase);
        depth += Math.sin(age * 2.35) * 2.1;
        mesh.rotation.set(.24, strafe * .38, age * .94 + phase);
        const release = 3.65;
        mesh.userData.attack = lane.armSentry && age <= release ? MathUtils.smoothstep(age, 1.7, release) : 0;
        const state = context.enemyState(() => ({ fired: false }));
        if (lane.armSentry && age >= release && !state.fired && runTime < breakTime) {
          state.fired = true;
          context.spawnEnemy({ time: runTime, kind: 'slug', countsTowardTotal: false, data: { origin: mesh.position.clone(), role: 'bolt' } });
        }
        break;
      }
      case 'tug': {
        const slide = MathUtils.smoothstep(t, .18, .62);
        const side = Math.sign(x);
        x -= side * .39 * slide;
        y += .16 * Math.sin(age * 2.3 + phase) + .11 * slide * Math.sign(y);
        mesh.rotation.set(.15 * Math.cos(age * 2), side * (.7 - slide * 1.35), .26 * side - side * slide * .7);
        break;
      }
    }
    // Maintain the lane in the climber's frame while the craft closes.
    const settle = 1 + .16 * Math.exp(-age * 5);
    y = MathUtils.clamp(y, -.75, .82);
    const retreat = Math.max(0, runTime - breakTime) / .76;
    x += Math.sign(x) * retreat * 1.4;
    y += retreat * .32;
    mesh.position.set(camera.position.x + x * (depth * 1.04) * settle, camera.position.y + y * (depth * .61) * settle, -RAIL_LENGTH * runProgress - depth);
    mesh.userData.integrity = enemy.hitPointsRemaining;
    if (t < 1) return;
    if (kind === 'cutter' && runTime < breakTime) damagePlayer();
    return true;
  }

  function updateSlug(context: Update, origin: Vector3) {
    const { enemy, age, camera, damagePlayer } = context;
    const state = context.enemyState(() => ({
      position: origin.clone(),
      velocity: new Vector3(0, 0, 5),
      lastCameraZ: camera.position.z,
      lastAge: 0,
      impact: {} as HostileShotImpactState,
    }));
    const dt = age - state.lastAge;
    state.lastAge = age;
    if (state.impact.impactAt === undefined) {
      // Keep enough closing time for the slug to steer and for the player to intercept.
      state.position.z += camera.position.z - state.lastCameraZ;
      aim.copy(hostileShotAimPoint(camera, state.position));
      steerHomingShot(state.position, state.velocity, aim, age, dt, {
        baseSpeed: 14, maxSpeed: 21, accel: 7, turnRate: 6,
      });
    }
    state.lastCameraZ = camera.position.z;
    const impact = updateHostileShotImpact({ age, camera, position: state.position, velocity: state.velocity, state: state.impact });
    enemy.mesh.position.copy(state.position);
    enemy.mesh.rotation.z = age * 8;
    if (impact.phase === 'braking' && impact.damaged) {
      damagePlayer();
      return true;
    }
    return age > 4 || shotBehindCamera(camera, state.position);
  }

  return {
    bpm: BPM,
    duration: DURATION,
    playerHealth: HULL,
    lockRadiusNdc: .093,
    createRail: () => new CatmullRomCurve3([0, .33, .67, 1].map((u) => new Vector3(0, 0, -u * RAIL_LENGTH))),
    easeRunProgress: SPEED.runProgress,
    spawnTimeline,
    dispose() { listeners.forEach((off) => off()); },
    updateCameraEffects({ runTime }) { lastTime = runTime; },
    updateEnemy,
    timing: { shotDelay: { maxGridSeconds: .18 } },
    scoreForKill(size, { kind }) {
      const base = kind === 'grapnel' ? 1400 : kind === 'slug' ? 90 : CRAFT[kind].points;
      return base + Math.max(0, size - 1) * 25;
    },
    scoreForHit: (_size, { kind }) => kind === 'grapnel' ? 85 : 35,
    scoreForVolley(results) {
      return results.length >= 4 && results.every(({ killed }) => killed) ? results.length ** 2 * 18 : 0;
    },
    rankForRun(_score, kills, total) {
      if (!Number.isFinite(breakTime)) return '—';
      if (kills === total && hull === HULL) return 'S';
      if (kills / total >= .86) return 'A';
      if (kills / total >= .65) return 'B';
      return 'C';
    },
    detailsForRun() {
      const status = hull === 0 ? 'Climber lost' : lastTime >= MARKERS.approach && Number.isFinite(breakTime) ? 'Docking complete' : 'Docking aborted';
      return [status, `Hull ${hull}/${HULL}  ·  Cutters intercepted ${cuttersStopped}/${totalCutters}`];
    },
  };
}

export const SKYHOOK_SPAWN_SYNC = {
  bpm: BPM,
  beatsPerBar: TIME.beatsPerBar,
  duration: DURATION,
  sections: [
    { name: 'weather', fromBar: BARS.weather, toBar: BARS.breakout },
    { name: 'breakout', fromBar: BARS.breakout, toBar: BARS.rarefied },
    { name: 'rarefied', fromBar: BARS.rarefied, toBar: BARS.orbit },
    { name: 'orbit', fromBar: BARS.orbit, toBar: BARS.contact },
    { name: 'contact', fromBar: BARS.contact, toBar: BARS.approach },
    { name: 'approach', fromBar: BARS.approach, toBar: BARS.end },
  ],
};
