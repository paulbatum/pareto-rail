import { MathUtils, Vector3 } from 'three';
import {
  hostileShotAimPoint,
  shotBehindCamera,
  steerHomingShot,
  updateHostileShotImpact,
  type HostileShotImpactState,
} from '../../engine/hostile-shot';
import type { LockOnEnemyUpdate, LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner';
import { offsetFromRail } from '../../engine/rail';
import { sortTimeline } from '../../engine/spawn-patterns';
import type { EventBus } from '../../events';
import { createCrownEntry, createParent } from './parent';
import { BASE_VITALITY, storyFor, type Latch } from './story';
import { BEAT_SECONDS, STRANDLINE_BARS, STRANDLINE_BPM, STRANDLINE_DURATION, bar } from './timing';
import {
  createStrandlineRail,
  findLatch,
  latchPosition,
  latchTangent,
  strandlineRunProgress,
} from './world';

// STRANDLINE — sixty seconds freeing a gigantic jellyfish from an infestation.
//
//   Drift      (bars 0–4)    Strand tips. Sparse clingers; learn the sweep.
//   Strands    (bars 4–8)    The forest proper: leeches uncoil, sacs spit.
//   Vista      (bars 8–11)   The rail swings wide of the bundle — the bell
//                            like a green moon — and a school crosses it.
//   Thicket    (bars 11–15)  Back in where the strands crowd. Full pressure.
//   Emergence  (bars 15–16)  Out under the bell; the crown comes round.
//   The Parent (bars 16–26)  Kill each brood and the webbing it fed dies back.
//                            Bare it, tear it loose.
//   Release    (kill → end)  The camera pulls back, and back, and back.
//
// Parasites are latched to the strands ahead and come off them as you close:
// mites pop loose and hop to a guard post on the beat; leeches uncoil and
// swim an eel's S across the frame (the marked ones turn and bite); sacs stay
// rooted and spit homing spores. Every one of them has a home strand, and a
// kill sends light back down it.

export { STRANDLINE_BPM, STRANDLINE_DURATION } from './timing';

export const STRANDLINE_PLAYER_HEALTH = 4;

export type StrandlineEnemyKind = 'mite' | 'leech' | 'sac' | 'spore' | 'brood' | 'parent' | 'crown';

// Timeline data is immutable — the engine reuses the timeline across runs.
// Per-enemy runtime state lives in enemyState bags; boss state lives in the
// parent module; dynamically spawned spores get fresh data objects.
export type StrandlineSpawnData =
  | { role: 'mite'; lead: number; post: readonly [number, number]; latch: Latch; detachAt: number; seed: number }
  | {
    role: 'leech';
    lead: number;
    from: readonly [number, number];
    to: readonly [number, number];
    latch: Latch;
    uncoilAt: number;
    crossTime: number;
    bite: boolean;
    seed: number;
  }
  | { role: 'sac'; lead: number; latch: Latch; firstShot: number; period: number }
  | { role: 'bolt'; position: Vector3; velocity: Vector3; lastAge: number; impact: HostileShotImpactState }
  | { role: 'brood'; wave: number; index: number; count: number }
  | { role: 'parent' }
  | { role: 'director' };

export type StrandlineSpawnEntry = LockOnSpawnEntry<StrandlineEnemyKind, StrandlineSpawnData>;
export type StrandlineUpdate = LockOnEnemyUpdate<StrandlineEnemyKind, StrandlineSpawnData>;

// ---- tuning -------------------------------------------------------------------

const HALF_BEAT = BEAT_SECONDS / 2;
const PASS_MARGIN = 0.0015; // rail progress past its anchor before a target counts as missed
const MITE_HOPS = 4; // eighth-note hops from strand to guard post
const LEECH_COIL_RADIUS = 1.5;
const LEECH_LUNGE_CHARGE = 0.5;
const LEECH_LUNGE_DASH = 0.5;
const SPORE_MAX_AGE = 9;
const SPORE_STEER = { baseSpeed: 6.5, maxSpeed: 14, accel: 3.2, turnRate: 2.6 };

const KILL_SCORE: Record<StrandlineEnemyKind, number> = {
  mite: 100,
  leech: 150,
  sac: 240,
  spore: 40,
  brood: 180,
  parent: 3000,
  crown: 0,
};

// ---- spawn timeline ------------------------------------------------------------

const timelineRail = createStrandlineRail();
const takenLatches = new Set<string>();
let seedCounter = 0;

/** Clamp a parasite onto the strand nearest a rail-frame offset at its anchor. */
function latchNear(time: number, lead: number, x: number, y: number) {
  const anchorU = strandlineRunProgress(time + lead);
  return findLatch(offsetFromRail(timelineRail, anchorU, new Vector3(x, y, 0)), takenLatches);
}

type Post = readonly [number, number];

/**
 * Mites: `posts` are guard positions in the rail frame; each mite starts
 * clamped to the strand out beyond its post and hops in. `stagger` is in
 * eighth notes, so a group wakes as a little run of pops.
 */
function mites(atBar: number, lead: number, posts: Post[], stagger = 1): StrandlineSpawnEntry[] {
  return posts.map((post, index) => {
    const time = bar(atBar) + index * stagger * HALF_BEAT;
    return {
      time,
      kind: 'mite',
      data: {
        role: 'mite',
        lead,
        post,
        latch: latchNear(time, lead, post[0] * 1.5, post[1] * 1.5),
        detachAt: HALF_BEAT * 2,
        seed: (seedCounter += 1),
      },
    };
  });
}

function leeches(
  atBar: number,
  lead: number,
  runs: Array<{ from: Post; to: Post; bite?: boolean; crossTime?: number }>,
  stagger = 1,
): StrandlineSpawnEntry[] {
  return runs.map((run, index) => {
    const time = bar(atBar) + index * stagger * HALF_BEAT;
    const bite = run.bite ?? false;
    return {
      time,
      kind: 'leech',
      data: {
        role: 'leech',
        lead,
        from: run.from,
        to: run.to,
        latch: latchNear(time, lead, run.from[0] * 1.15, run.from[1] * 1.15),
        uncoilAt: HALF_BEAT * 2,
        crossTime: run.crossTime ?? (bite ? 1.5 : 2.1),
        bite,
        seed: (seedCounter += 1),
      },
    };
  });
}

function sac(atBar: number, lead: number, at: Post, firstShot = 1.0, period = 2.4): StrandlineSpawnEntry {
  const time = bar(atBar);
  return {
    time,
    kind: 'sac',
    hitPoints: 2,
    data: { role: 'sac', lead, latch: latchNear(time, lead, at[0], at[1]), firstShot, period },
  };
}

const DRIFT_LEAD = 3.6;
const STRANDS_LEAD = 3.1;
const VISTA_LEAD = 2.6;
const THICKET_LEAD = 3.4;

function buildTimeline(crownEntry: StrandlineSpawnEntry): StrandlineSpawnEntry[] {
  takenLatches.clear();
  seedCounter = 0;
  return sortTimeline<StrandlineEnemyKind, StrandlineSpawnData>([
    // --- Drift: two, then three, then four. One on each beat, wide apart.
    ...mites(0.5, DRIFT_LEAD, [[-12, 4.5], [11.5, -3.5]], 2),
    ...mites(1.75, DRIFT_LEAD, [[-15, -5], [-4.5, 7.5], [9, 8]]),
    ...mites(3, DRIFT_LEAD, [[14, 5.5], [15.5, -4.5], [-13.5, 6.5], [-15, -3.5]]),

    // --- Strands: the first leeches cross, the first sac spits.
    ...leeches(4.1, STRANDS_LEAD, [
      { from: [-21, 7], to: [15, -3] },
      { from: [21, -6.5], to: [-14, 4.5] },
    ], 2),
    ...mites(4.75, STRANDS_LEAD, [[-14.5, 8], [-5, -8], [6, 9], [15, -6]]),
    sac(5.3, STRANDS_LEAD, [15, 7.5]),
    ...leeches(5.5, STRANDS_LEAD, [{ from: [-20, -7], to: [10, 5], bite: true }]),
    // A broad W to close the phrase: five pops, five locks, and the rail lifts away.
    ...mites(5.75, STRANDS_LEAD, [[-16, 2.5], [-9, -7.5], [0, 9], [9, -7.5], [16, 2.5]]),

    // The last clingers on the bundle wall as the rail breaks out through it.
    ...mites(6.85, 2.3, [[11, -6.5], [15, 3.5], [6.5, 8.5]]),

    // --- Vista: a school peels off the bundle wall and crosses the moon.
    ...leeches(8.3, VISTA_LEAD, [
      { from: [24, -9], to: [-17, 6.5], crossTime: 1.9 },
      { from: [25, -3], to: [-10, -9], crossTime: 1.9 },
      { from: [24, 4], to: [-3, 10], crossTime: 1.9 },
      { from: [23, 10], to: [6, -10], crossTime: 1.9 },
      { from: [22, -13], to: [13, 8], crossTime: 1.9 },
      { from: [26, 0], to: [-15, -2], crossTime: 1.9 },
    ]),
    // The bundle wall coming back up: three clingers on the strands we re-enter.
    ...mites(9.75, VISTA_LEAD, [[12, -6], [15.5, 3.5], [7, 9]]),

    // --- Thicket: everything at once, close.
    ...mites(11, THICKET_LEAD, [[-11.5, 7.5], [11.5, 7.5], [-12.5, 0], [12.5, 0], [-11.5, -7.5], [11.5, -7.5]]),
    sac(11.6, THICKET_LEAD, [-13, 7], 0.9, 2.2),
    sac(11.6, THICKET_LEAD, [14, -6], 1.5, 2.2),
    ...leeches(11.85, THICKET_LEAD, [
      { from: [18, 8.5], to: [-9, -4], bite: true },
      { from: [-18, -8.5], to: [12, 6] },
    ], 2),
    // The ring: six around the reticle, popping round the clock.
    ...mites(12.4, THICKET_LEAD, [[13.5, 0], [6.8, 8.2], [-6.8, 8.2], [-13.5, 0], [-6.8, -8.2], [6.8, -8.2]], 0.5),
    ...leeches(12.85, THICKET_LEAD, [
      { from: [-19, 4], to: [14, -7] },
      { from: [19, -2], to: [-9, 5], bite: true },
      { from: [-18, -9.5], to: [15, 3] },
    ]),

    // (bars 14.6–16: the emergence. Nothing spawns but the thing at the crown.)
    crownEntry,
  ]);
}

/** Parasites on the strands before the crown: what "vitality" is measured against. */
function countStrandParasites(timeline: StrandlineSpawnEntry[]) {
  return timeline.filter((entry) => entry.kind === 'mite' || entry.kind === 'leech' || entry.kind === 'sac').length;
}

export type StrandlineGameplayOptions = {
  /** Debug scenario id (see the level's debug selector). */
  scenario?: string;
};

export function createStrandlineGameplay(
  bus: EventBus,
  options: StrandlineGameplayOptions = {},
): LockOnRunnerLevel<StrandlineEnemyKind, StrandlineSpawnData> {
  const story = storyFor(bus);
  const timeline = buildTimeline(createCrownEntry(bar(STRANDLINE_BARS.emergence + 0.2)));
  const strandParasites = countStrandParasites(timeline);

  const interceptions = new Set<number>();
  let hitsTaken = 0;
  let cleared = 0;
  let fullBlooms = 0;
  let sporesShot = 0;

  bus.on('runstart', () => {
    story.reset();
    interceptions.clear();
    hitsTaken = 0;
    cleared = 0;
    fullBlooms = 0;
    sporesShot = 0;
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
    story.state.homes.delete(enemyId);
  });

  function spawnSpore(context: StrandlineUpdate, from: Vector3, nudge?: Vector3) {
    const velocity = hostileShotAimPoint(context.camera, from).sub(from).normalize().multiplyScalar(5);
    if (nudge) velocity.add(nudge);
    context.spawnEnemy({
      time: context.runTime,
      kind: 'spore',
      countsTowardTotal: false,
      data: { role: 'bolt', position: from.clone(), velocity, lastAge: 0, impact: {} },
    });
  }

  const parent = createParent(bus, story, {
    spawnSpore: (context, from, nudge) => spawnSpore(context, from, nudge),
    autoClearAt: options.scenario === 'finale' ? bar(21) : undefined,
  });

  // ---- movement ---------------------------------------------------------------

  const latchScratch = new Vector3();
  const tangentScratch = new Vector3();
  const postScratch = new Vector3();
  const sideScratch = new Vector3();
  const upScratch = new Vector3();

  function registerHome(context: StrandlineUpdate, latch: Latch) {
    if (context.age === 0) story.state.homes.set(context.enemy.id, latch);
  }

  /** A point just off the strand surface, on the side facing the camera. */
  function onStrand(latch: Latch, camera: Vector3, lift: number, out: Vector3) {
    latchPosition(latch, out);
    sideScratch.copy(camera).sub(out);
    latchTangent(latch, tangentScratch);
    sideScratch.addScaledVector(tangentScratch, -sideScratch.dot(tangentScratch));
    if (sideScratch.lengthSq() > 1e-6) out.addScaledVector(sideScratch.normalize(), lift);
    return out;
  }

  function updateMite(context: StrandlineUpdate, data: Extract<StrandlineSpawnData, { role: 'mite' }>) {
    const { enemy, runTime, runProgress, age, curve, camera, railAnchor } = context;
    registerHome(context, data.latch);
    const anchorU = railAnchor(data.lead);
    if (runProgress > anchorU + PASS_MARGIN) return true;

    onStrand(data.latch, camera.position, 0.85, latchScratch);
    const t = age - data.detachAt;
    const beatPhase = (runTime / BEAT_SECONDS) % 1;
    const userData = enemy.mesh.userData;

    if (t < 0) {
      // Clamped on. It quivers in the last eighth before it lets go.
      const tension = MathUtils.clamp(1 + t / HALF_BEAT, 0, 1);
      enemy.mesh.position.copy(latchScratch);
      enemy.mesh.position.addScaledVector(tangentScratch, Math.sin(age * 46) * 0.05 * tension);
      userData.latched = 1;
      userData.kick = tension * 0.4;
    } else {
      postScratch.copy(offsetFromRail(curve, anchorU, new Vector3(data.post[0], data.post[1], 0)));
      const hop = Math.min(MITE_HOPS, Math.floor(t / HALF_BEAT));
      const within = MathUtils.clamp((t - hop * HALF_BEAT) / (HALF_BEAT * 0.62), 0, 1);
      const burst = 1 - (1 - within) ** 3;
      userData.latched = 0;
      if (hop < MITE_HOPS) {
        // Burst-and-glide, one hop per eighth note: a copepod's swim.
        const k = (hop + burst) / MITE_HOPS;
        enemy.mesh.position.copy(latchScratch).lerp(postScratch, k);
        const arc = Math.sin(within * Math.PI) * 0.7 * (hop % 2 === 0 ? 1 : -1);
        enemy.mesh.position.y += arc;
        userData.kick = 1 - within;
      } else {
        // On post: hangs in the water and twitches on every beat.
        const twitch = Math.exp(-beatPhase * 7);
        const sway = runTime * 1.9 + data.seed * 2.3;
        enemy.mesh.position.copy(postScratch);
        enemy.mesh.position.x += Math.sin(sway) * 0.35;
        enemy.mesh.position.y += Math.cos(sway * 0.8) * 0.3 + twitch * 0.55;
        userData.kick = twitch;
      }
    }
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(data.seed * 1.7 + Math.sin(age * 2.2 + data.seed) * 0.25);
    return false;
  }

  function leechPath(
    curve: StrandlineUpdate['curve'],
    anchorU: number,
    data: Extract<StrandlineSpawnData, { role: 'leech' }>,
    k: number,
    out: Vector3,
  ) {
    const clamped = MathUtils.clamp(k, 0, 1.25);
    const s = clamped <= 1 ? clamped * clamped * (3 - 2 * clamped) : clamped;
    const dx = data.to[0] - data.from[0];
    const dy = data.to[1] - data.from[1];
    const length = Math.hypot(dx, dy) || 1;
    // The undulation is perpendicular to travel and swells mid-crossing.
    const wave = Math.sin(clamped * Math.PI * 2 * 1.75 + data.seed) * 2.3 * (0.35 + 0.65 * Math.sin(Math.min(1, clamped) * Math.PI));
    const x = data.from[0] + dx * s + (-dy / length) * wave;
    const y = data.from[1] + dy * s + (dx / length) * wave;
    return out.copy(offsetFromRail(curve, anchorU, new Vector3(x, y, 2 - 5 * Math.min(1, s))));
  }

  function updateLeech(context: StrandlineUpdate, data: Extract<StrandlineSpawnData, { role: 'leech' }>) {
    const { enemy, runProgress, age, curve, camera, railAnchor, damagePlayer } = context;
    registerHome(context, data.latch);
    const anchorU = railAnchor(data.lead);
    const userData = enemy.mesh.userData;
    const state = context.enemyState(() => ({ lungeAt: -1, lungeFrom: new Vector3(), bitten: false }));
    if (state.lungeAt < 0 && runProgress > anchorU + PASS_MARGIN) return true;

    // Coil position: winding round and round its strand.
    latchPosition(data.latch, latchScratch);
    latchTangent(data.latch, tangentScratch);
    sideScratch.copy(camera.position).sub(latchScratch);
    sideScratch.addScaledVector(tangentScratch, -sideScratch.dot(tangentScratch)).normalize();
    upScratch.crossVectors(tangentScratch, sideScratch).normalize();
    const wind = age * 6.2 + data.seed;
    const coilLift = Math.sin(age * 2.4 + data.seed) * 1.1;
    latchScratch
      .addScaledVector(sideScratch, Math.cos(wind) * LEECH_COIL_RADIUS)
      .addScaledVector(upScratch, Math.sin(wind) * LEECH_COIL_RADIUS)
      .addScaledVector(tangentScratch, coilLift);

    const t = age - data.uncoilAt;
    userData.lunge = 0;
    userData.biter = data.bite;
    userData.swim = age * 7.5 + data.seed;
    if (t < 0) {
      enemy.mesh.position.copy(latchScratch);
      // Heading: tangent to the coil.
      postScratch
        .copy(latchScratch)
        .addScaledVector(sideScratch, -Math.sin(wind))
        .addScaledVector(upScratch, Math.cos(wind));
      enemy.mesh.lookAt(postScratch);
      userData.coiled = 1;
      return false;
    }

    userData.coiled = 0;
    const k = t / data.crossTime;
    if (state.lungeAt < 0) {
      leechPath(curve, anchorU, data, k, postScratch);
      // Peel off the strand into the swimming line over the first moments.
      const peel = MathUtils.clamp(t / 0.5, 0, 1);
      enemy.mesh.position.copy(latchScratch).lerp(postScratch, peel * peel * (3 - 2 * peel));
      leechPath(curve, anchorU, data, k + 0.03, sideScratch);
      enemy.mesh.lookAt(sideScratch);
      if (data.bite && k >= 1) {
        state.lungeAt = age;
        state.lungeFrom.copy(enemy.mesh.position);
      }
      return false;
    }

    // The marked ones turn at the end of the crossing, rear back, and strike.
    const lunge = age - state.lungeAt;
    if (lunge < LEECH_LUNGE_CHARGE) {
      const charge = lunge / LEECH_LUNGE_CHARGE;
      userData.lunge = charge;
      enemy.mesh.position.copy(state.lungeFrom);
      // Rear back along the line of attack.
      sideScratch.copy(state.lungeFrom).sub(camera.position).normalize();
      enemy.mesh.position.addScaledVector(sideScratch, charge * 1.6);
      enemy.mesh.position.y += Math.sin(age * 40) * 0.06 * charge;
      enemy.mesh.lookAt(camera.position);
      return false;
    }
    const dash = MathUtils.clamp((lunge - LEECH_LUNGE_CHARGE) / LEECH_LUNGE_DASH, 0, 1);
    userData.lunge = 1;
    camera.getWorldDirection(upScratch);
    postScratch.copy(camera.position).addScaledVector(upScratch, 1.4);
    enemy.mesh.position.copy(state.lungeFrom).lerp(postScratch, dash * dash);
    enemy.mesh.lookAt(camera.position);
    if (dash >= 1) {
      if (!state.bitten) {
        state.bitten = true;
        damagePlayer(1);
      }
      return true;
    }
    return false;
  }

  function updateSac(context: StrandlineUpdate, data: Extract<StrandlineSpawnData, { role: 'sac' }>) {
    const { enemy, runProgress, age, camera, railAnchor } = context;
    registerHome(context, data.latch);
    const anchorU = railAnchor(data.lead);
    if (runProgress > anchorU + PASS_MARGIN) return true;
    const state = context.enemyState(() => ({ nextShot: data.firstShot }));

    onStrand(data.latch, camera.position, 1.5, latchScratch);
    enemy.mesh.position.copy(latchScratch);
    enemy.mesh.lookAt(camera.position);

    // Swell, then spit. It stops bothering once you are nearly on top of it.
    const untilShot = state.nextShot - age;
    const distance = camera.position.distanceTo(latchScratch);
    enemy.mesh.userData.charge = distance > 15 && untilShot < 0.8 ? 1 - Math.max(0, untilShot) / 0.8 : 0;
    enemy.mesh.userData.cracked = enemy.hitPointsRemaining < 2;
    if (age >= state.nextShot) {
      state.nextShot = age + data.period;
      if (distance > 15) {
        camera.getWorldDirection(sideScratch);
        spawnSpore(context, latchScratch.clone().addScaledVector(sideScratch, -1.6));
      }
    }
    return false;
  }

  function updateSpore(context: StrandlineUpdate, data: Extract<StrandlineSpawnData, { role: 'bolt' }>) {
    const { enemy, age, camera, damagePlayer } = context;
    const dt = Math.max(0, age - data.lastAge);
    data.lastAge = age;
    // With the parent gone there is nothing left to drive them.
    if (parent.killed()) return true;

    const impact = updateHostileShotImpact({
      age,
      camera,
      position: data.position,
      velocity: data.velocity,
      state: data.impact,
      intercepted: interceptions.delete(enemy.id),
    });
    if (impact.phase === 'braking') {
      enemy.mesh.position.copy(data.position);
      enemy.mesh.quaternion.copy(camera.quaternion);
      enemy.mesh.rotateZ(age * 6);
      enemy.mesh.userData.braking = 1;
      if (impact.damaged) {
        damagePlayer(1);
        return true;
      }
      return false;
    }

    steerHomingShot(data.position, data.velocity, hostileShotAimPoint(camera, data.position), age, dt, SPORE_STEER);
    enemy.mesh.position.copy(data.position);
    enemy.mesh.quaternion.copy(camera.quaternion);
    enemy.mesh.rotateZ(age * 3.4);
    return age > SPORE_MAX_AGE || shotBehindCamera(camera, data.position);
  }

  // ---- level definition -----------------------------------------------------------

  return {
    duration: STRANDLINE_DURATION,
    bpm: STRANDLINE_BPM,
    playerHealth: STRANDLINE_PLAYER_HEALTH,
    createRail: createStrandlineRail,
    spawnTimeline: timeline,
    easeRunProgress: strandlineRunProgress,
    startWord: 'RESCUE',
    lockRadiusNdc: 0.09,
    timing: {
      // A slow tempo makes the stock bar-long ramp drag: cap the coarsest snap
      // at a half note and let consecutive impacts widen by one 32nd, so a
      // six-lock volley is a run that settles over just under two beats.
      shotDelay: { maxGridSeconds: 1.1, gridRampGapGrowthThirtyseconds: 1 },
      actionSfx: { enabled: true, gridThirtyseconds: 1 },
    },
    updateEnemy(context) {
      const data = context.enemy.entry.data;
      switch (data.role) {
        case 'mite':
          return updateMite(context, data);
        case 'leech':
          return updateLeech(context, data);
        case 'sac':
          return updateSac(context, data);
        case 'bolt':
          return updateSpore(context, data);
        case 'brood':
          return parent.updateBrood(context, data);
        case 'parent':
          return parent.updateParent(context, data);
        case 'director':
          story.state.pumpIn = parent.untilPump();
          return parent.updateDirector(context, data);
      }
    },
    scoreForKill(volleySize, enemy) {
      if (enemy.kind === 'spore') sporesShot += 1;
      else if (enemy.kind !== 'parent' && enemy.kind !== 'brood') {
        // Every strand parasite cleared brings a little more of the animal back.
        cleared += 1;
        const share = Math.min(1, cleared / strandParasites);
        story.state.vitality = Math.max(story.state.vitality, BASE_VITALITY + 0.56 * share);
      }
      const multiplier = 1 + Math.max(0, volleySize - 1) * 0.16;
      return Math.round(KILL_SCORE[enemy.kind] * multiplier);
    },
    scoreForHit: () => 50,
    scoreForVolley(results) {
      if (results.length < 4) return 0;
      if (!results.every((result) => result.killed)) return 0;
      if (results.length === 6) {
        fullBlooms += 1;
        return 450;
      }
      return results.length * 50;
    },
    rankForRun(score, kills, totalEnemies) {
      const clearRate = totalEnemies === 0 ? 0 : kills / totalEnemies;
      if (!parent.killed()) {
        // The animal is still infested: nothing above a C.
        return score >= 6000 && clearRate >= 0.5 ? 'C' : 'D';
      }
      if (score >= 17000 && clearRate >= 0.94) return 'S';
      if (score >= 13500 && clearRate >= 0.75) return 'A';
      if (score >= 9000 && clearRate >= 0.5) return 'B';
      return 'C';
    },
    detailsForRun() {
      const lines: string[] = [];
      if (parent.killed()) lines.push(`Jellyfish freed at ${parent.killedAt().toFixed(1)}s`);
      else if (parent.summoned()) lines.push('The parent kept the crown');
      lines.push(`Strand parasites cleared ${cleared}/${strandParasites}`);
      if (fullBlooms > 0) lines.push(`${fullBlooms} full bloom${fullBlooms === 1 ? '' : 's'} (six-lock clears)`);
      if (sporesShot > 0) lines.push(`${sporesShot} spore${sporesShot === 1 ? '' : 's'} burst in the water`);
      lines.push(`Hull ${Math.max(0, STRANDLINE_PLAYER_HEALTH - hitsTaken)}/${STRANDLINE_PLAYER_HEALTH}`);
      return lines;
    },
  };
}
