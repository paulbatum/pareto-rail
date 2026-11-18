import { MathUtils, Vector3 } from 'three';
import type { EventBus } from '../../events';
import type { StrandlineSpawnData, StrandlineSpawnEntry, StrandlineUpdate } from './gameplay';
import { RING_SEGMENTS, type Story } from './story';
import { BAR_SECONDS, DEADLINE_TIME, PARENT_TIME, STRANDLINE_BARS, bar } from './timing';
import { PARENT_POSITION, SIDE, viewFrame } from './world';

// THE PARENT
//
// Dug in at the crown, behind three rings of its own webbing. It cannot be
// touched while any ring stands. Every two bars it convulses and pumps a brood
// out through its pores; each brood feeds one ring, filament by filament —
// kill a hatchling and the filament it fed withers, kill the whole brood and
// the ring dies back. Three rings down and the parent is bare: its core is
// exposed, and six hits tear it off the trunk. Take too long and it keeps the
// crown.
//
// Mechanically the fight is run by the infested crown itself — an unlockable,
// uncounted director entry parked far outside the view — so that nothing
// un-shootable ever sits in the player's lock cone. The parent's body is
// scenery (see visuals/boss.ts) until the webbing is gone; only then does its
// exposed core enter play as a real target.

// Earliest bar each brood may be pumped. Fast players are held to the phrase;
// slow players slip behind it and run out of bars.
const WAVE_BARS = [STRANDLINE_BARS.parent, STRANDLINE_BARS.parent + 2, STRANDLINE_BARS.parent + 4];
export const PUMP_TELEGRAPH = 0.55; // seconds of visible convulsion before a brood emerges
const RING_DIEBACK = BAR_SECONDS * 0.5; // a dead ring takes half a bar to wither
const FLINCH_SECONDS = 0.85;
// The first pair is a greeting, spat as you come round the hook; then one pair per phrase.
const SPIT_BARS = [15.45, 17.5, 19.5, 21.5, 24, 25.5];
const EMERGE_SECONDS = 1.25;
export const PARENT_STAGES = [3, 3];

// Formation slots in the camera's view frame: (right, up, ahead).
const WAVE_SLOTS: Array<Array<[number, number, number]>> = [
  // A broad W across the whole frame.
  [[-15.5, 5.5, 23], [-8, -6.5, 22], [0, 7.5, 24], [8, -6.5, 22], [15.5, 5.5, 23]],
  // A wheel that turns around the lattice.
  [0, 1, 2, 3, 4, 5].map((i) => {
    const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
    return [Math.cos(angle) * 14.5, Math.sin(angle) * 8.6, 22] as [number, number, number];
  }),
  // Two rows sliding against each other.
  [[-13.5, 7.4, 21], [0, 8.4, 22], [13.5, 7.4, 21], [-13.5, -7.4, 21], [0, -8.4, 22], [13.5, -7.4, 21]],
];

export type ParentOptions = {
  spawnSpore(context: StrandlineUpdate, from: Vector3, nudge: Vector3): void;
  /** Debug scenario: clear the whole fight automatically at this run time. */
  autoClearAt?: number;
};

export function createCrownEntry(time: number): StrandlineSpawnEntry {
  return { time, kind: 'crown', lockable: false, countsTowardTotal: false, data: { role: 'director' } };
}

export function createParent(bus: EventBus, story: Story, options: ParentOptions) {
  const boss = {
    parentId: -1,
    parentEntry: null as StrandlineSpawnEntry | null,
    summoned: false,
    killed: false,
    lost: false,
    wave: -1, // index of the brood currently out (or last pumped)
    pumpAt: -1, // run time the next brood emerges
    nextWave: 0,
    bareAt: -1,
    flinchUntil: -1,
    lastRunTime: 0,
    nextSpit: 0,
    killedAt: -1,
    broods: new Map<number, { wave: number; index: number }>(),
  };

  bus.on('runstart', () => {
    boss.parentId = -1;
    boss.parentEntry = null;
    boss.summoned = false;
    boss.killed = false;
    boss.lost = false;
    boss.wave = -1;
    boss.pumpAt = -1;
    boss.nextWave = 0;
    boss.bareAt = -1;
    boss.flinchUntil = -1;
    boss.lastRunTime = 0;
    boss.nextSpit = 0;
    boss.killedAt = -1;
    boss.broods.clear();
  });

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'parent') boss.parentId = enemyId;
  });

  bus.on('kill', ({ enemyId, worldPosition }) => {
    const brood = boss.broods.get(enemyId);
    if (brood) {
      boss.broods.delete(enemyId);
      const segments = story.state.ringSegments;
      segments[brood.wave] = Math.max(0, segments[brood.wave] - 1);
      story.emit('websegment', {
        ring: brood.wave,
        index: brood.index,
        remaining: segments[brood.wave],
        worldPosition: worldPosition.clone(),
      });
      if (segments[brood.wave] === 0) ringDied(brood.wave);
      return;
    }
    if (enemyId === boss.parentId && !boss.killed) freeTheAnimal(boss.lastRunTime);
  });

  bus.on('miss', ({ enemyId }) => {
    boss.broods.delete(enemyId);
  });

  bus.on('stage', ({ enemyId }) => {
    if (enemyId !== boss.parentId) return;
    boss.flinchUntil = boss.lastRunTime + FLINCH_SECONDS;
    if (boss.parentEntry) boss.parentEntry.lockable = false;
    story.emit('flinch', { seconds: FLINCH_SECONDS });
  });

  function freeTheAnimal(runTime: number) {
    boss.killed = true;
    boss.killedAt = runTime;
    if (boss.parentEntry) boss.parentEntry.lockable = false;
    story.state.cleansedAt = runTime;
    story.state.bossActive = false;
    story.state.vitality = 1;
    bus.emit('bossphase', { phase: 'destroyed' });
    story.emit('cleansed', { runTime });
  }

  function ringDied(ring: number) {
    const ringsLeft = story.state.ringSegments.filter((count) => count > 0).length;
    story.state.vitality = Math.min(0.92, story.state.vitality + 0.07);
    story.emit('ringdead', { ring, ringsLeft });
    if (ringsLeft === 0) {
      boss.bareAt = boss.lastRunTime + RING_DIEBACK;
    } else {
      // The next brood comes on the next half-bar, and never ahead of its phrase.
      const earliest = Math.max(bar(WAVE_BARS[boss.nextWave] ?? 0), boss.lastRunTime + RING_DIEBACK);
      boss.pumpAt = Math.ceil(earliest / (BAR_SECONDS / 2) - 1e-6) * (BAR_SECONDS / 2);
    }
  }

  function pump(context: StrandlineUpdate) {
    const wave = boss.nextWave;
    const count = RING_SEGMENTS[wave];
    boss.wave = wave;
    boss.nextWave += 1;
    boss.pumpAt = -1;
    story.emit('pump', { wave, count });
    for (let index = 0; index < count; index += 1) {
      const id = context.spawnEnemy({
        time: context.runTime,
        kind: 'brood',
        data: { role: 'brood', wave, index, count },
      });
      if (id >= 0) boss.broods.set(id, { wave, index });
    }
  }

  /** The crown runs the fight. It is never on screen and never a target. */
  function updateDirector(context: StrandlineUpdate, _data: Extract<StrandlineSpawnData, { role: 'director' }>) {
    const { enemy, runTime, camera } = context;
    boss.lastRunTime = runTime;
    enemy.mesh.position.set(camera.position.x, camera.position.y + 4.0e5, camera.position.z);
    if (boss.killed || boss.lost) return false;

    if (!boss.summoned) {
      boss.summoned = true;
      story.state.bossActive = true;
      bus.emit('bossphase', { phase: 'summoned' });
    }

    if (options.autoClearAt !== undefined && runTime >= options.autoClearAt) {
      // Debug scenario: skip the fight and let the finale play.
      for (let ring = 0; ring < story.state.ringSegments.length; ring += 1) story.state.ringSegments[ring] = 0;
      story.state.bare = true;
      freeTheAnimal(runTime);
      return false;
    }

    if (runTime >= DEADLINE_TIME) {
      boss.lost = true;
      if (boss.parentEntry) boss.parentEntry.lockable = false;
      story.state.lostAt = runTime;
      story.state.bossActive = false;
      story.emit('lost', { runTime });
      return false;
    }

    // Brood schedule.
    if (boss.wave < 0 && boss.pumpAt < 0) boss.pumpAt = Math.max(PARENT_TIME, runTime + PUMP_TELEGRAPH);
    if (boss.pumpAt >= 0 && runTime >= boss.pumpAt && boss.nextWave < WAVE_BARS.length) pump(context);

    // Bare: the webbing has finished dying back, and the core is in play.
    if (boss.bareAt >= 0 && !story.state.bare && runTime >= boss.bareAt) {
      story.state.bare = true;
      boss.parentEntry = {
        time: runTime,
        kind: 'parent',
        hitStages: [...PARENT_STAGES],
        lockable: true,
        data: { role: 'parent' },
      };
      context.spawnEnemy(boss.parentEntry);
      story.emit('bare', undefined);
      bus.emit('bossphase', { phase: 'exposed' });
    }

    // Spores: its only way of reaching you.
    while (boss.nextSpit < SPIT_BARS.length && runTime >= bar(SPIT_BARS[boss.nextSpit])) {
      const stale = runTime - bar(SPIT_BARS[boss.nextSpit]) > 0.3;
      boss.nextSpit += 1;
      if (stale) continue;
      story.emit('spit', undefined);
      const side = boss.nextSpit % 2 === 0 ? 1 : -1;
      options.spawnSpore(context, PARENT_POSITION.clone().add(new Vector3(side * 3.4, 2.6, 2.5)), new Vector3(side * 5, 3.2, 3));
      options.spawnSpore(context, PARENT_POSITION.clone().add(new Vector3(-side * 3.0, -2.8, 2.5)), new Vector3(-side * 4.2, -3.4, 3));
    }
    return false;
  }

  /** Seconds until the next brood emerges (Infinity when none is pending). */
  function untilPump() {
    return boss.pumpAt < 0 || boss.killed || boss.lost ? Infinity : boss.pumpAt - boss.lastRunTime;
  }

  /** The exposed core: fixed on the trunk, breathing; unlockable mid-flinch. */
  function updateParent(context: StrandlineUpdate, _data: Extract<StrandlineSpawnData, { role: 'parent' }>) {
    const { enemy, runTime, age } = context;
    const flinching = boss.flinchUntil > runTime;
    if (boss.lost) {
      // It closes up again and keeps the crown.
      enemy.mesh.userData.flinching = true;
      return age > 0 && runTime > (story.state.lostAt ?? runTime) + 0.6;
    }
    if (boss.parentEntry) boss.parentEntry.lockable = !flinching && !boss.killed;
    enemy.mesh.position
      .copy(PARENT_POSITION)
      .addScaledVector(SIDE, 4.5 + Math.sin(runTime * 2.93) * 0.16 - (flinching ? 1.1 : 0));
    enemy.mesh.lookAt(enemy.mesh.position.x, enemy.mesh.position.y, enemy.mesh.position.z + 30);
    enemy.mesh.userData.flinching = flinching;
    enemy.mesh.userData.stage = enemy.hitStageIndex;
    return false;
  }

  const slotScratch = new Vector3();

  function updateBrood(context: StrandlineUpdate, data: Extract<StrandlineSpawnData, { role: 'brood' }>) {
    const { enemy, age, runTime, runProgress, curve, camera } = context;
    const frame = viewFrame(curve, runProgress);
    const [sx, sy, sz] = WAVE_SLOTS[data.wave][data.index];

    // Each brood holds formation its own way.
    let x = sx;
    let y = sy;
    if (data.wave === 1) {
      const turn = runTime * 0.42;
      x = sx * Math.cos(turn) - (sy / 8.6) * 14.5 * Math.sin(turn);
      y = (sx / 14.5) * 8.6 * Math.sin(turn) + sy * Math.cos(turn);
    } else if (data.wave === 2) {
      x = sx + Math.sin(runTime * 1.05 + (sy > 0 ? 0 : Math.PI)) * 3.6;
    } else {
      y = sy + Math.sin(runTime * 1.4 + data.index * 1.3) * 1.3;
    }

    // Small private orbit: a swarm, not a grid.
    const orbit = age * 2.7 + data.index * 2.1;
    x += Math.cos(orbit) * 1.15;
    y += Math.sin(orbit * 1.3) * 0.9;

    slotScratch
      .copy(frame.position)
      .addScaledVector(frame.forward, sz)
      .addScaledVector(frame.right, x)
      .addScaledVector(frame.up, y);

    if (boss.lost || boss.killed) {
      // The colony is done either way: scatter back toward the crown.
      const state = context.enemyState(() => ({ fleeAt: age, from: enemy.mesh.position.clone() }));
      const k = MathUtils.clamp((age - state.fleeAt) / 0.9, 0, 1);
      enemy.mesh.position.copy(state.from).lerp(PARENT_POSITION, k * k);
      enemy.mesh.userData.emerge = 1 - k;
      return k >= 1;
    }

    const delay = data.index * 0.07;
    const emerge = MathUtils.clamp((age - delay) / EMERGE_SECONDS, 0, 1);
    const eased = 1 - (1 - emerge) ** 3;
    enemy.mesh.position.copy(PARENT_POSITION).lerp(slotScratch, eased);
    // Corkscrew out of the pore.
    const curl = (1 - eased) * 3.2 * Math.min(1, emerge * 6);
    enemy.mesh.position
      .addScaledVector(frame.right, Math.cos(age * 9 + data.index * 1.05) * curl)
      .addScaledVector(frame.up, Math.sin(age * 9 + data.index * 1.05) * curl);
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(Math.sin(age * 5.3 + data.index) * 0.4);
    enemy.mesh.userData.emerge = eased;
    enemy.mesh.userData.wave = data.wave;
    enemy.mesh.userData.index = data.index;
    return false;
  }

  return {
    updateDirector,
    updateParent,
    updateBrood,
    untilPump,
    killed: () => boss.killed,
    lost: () => boss.lost,
    summoned: () => boss.summoned,
    killedAt: () => boss.killedAt,
  };
}
