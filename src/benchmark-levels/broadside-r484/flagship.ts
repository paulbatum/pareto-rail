import type { LockOnSpawnEntry } from '../../engine/lock-on-runner';
import type { EventBus } from '../../events';

// The enemy flagship, as a state machine riding the event bus.
//
//   Pass one   Four shield generators stand along the hull. Each one killed
//              thins the shield; all four and it falls outright ('exposed').
//   Pass two   Three power cores sit at the end of the trench: an armored
//              shell (one hit), then the heart (two) — so the killing blow
//              is a full six-lock volley. Every generator left standing keeps a
//              shield film over one core — an extra layer to chew through
//              before the bar-36 deadline, so a clean first pass buys the
//              time to finish the second.
//   Outcome    All three cores dead: 'destroyed', and the pull-out shows the
//              flagship breaking. Any core alive at the deadline: it seals,
//              and the pull-out shows the enemy line holding.

export const CORE_SHELL_HP = 1;
export const CORE_HEART_HP = 2;
export const CORE_SHIELD_HP = 2;
export const GENERATOR_COUNT = 4;
export const CORE_COUNT = 3;

export type FlagshipOutcome = 'pending' | 'destroyed' | 'escaped';

type CoreEntry = Pick<LockOnSpawnEntry, 'hitStages'>;

export function createFlagshipDirector(bus: EventBus, coreEntries: CoreEntry[]) {
  const state = {
    generatorIds: new Set<number>(),
    generatorsSeen: 0,
    generatorsKilled: 0,
    generatorsResolved: 0,
    coreIds: new Set<number>(),
    coresKilled: 0,
    engaged: false,
    shieldDown: false,
    outcome: 'pending' as FlagshipOutcome,
  };

  function resetCores() {
    for (const entry of coreEntries) entry.hitStages = [CORE_SHELL_HP, CORE_HEART_HP];
  }

  // Each surviving generator films one more core (wrapping, so four survivors
  // double up on the first core).
  function shieldCores() {
    resetCores();
    const survivors = GENERATOR_COUNT - state.generatorsKilled;
    for (let i = 0; i < survivors; i += 1) {
      const entry = coreEntries[i % coreEntries.length];
      entry.hitStages = [CORE_SHIELD_HP, ...(entry.hitStages ?? [])];
    }
  }

  function resolveGenerator(enemyId: number, killed: boolean) {
    if (!state.generatorIds.delete(enemyId)) return;
    state.generatorsResolved += 1;
    if (killed) state.generatorsKilled += 1;
    if (killed && state.generatorsKilled === GENERATOR_COUNT && !state.shieldDown) {
      state.shieldDown = true;
      bus.emit('bossphase', { phase: 'exposed' });
    }
    if (state.generatorsResolved === GENERATOR_COUNT) shieldCores();
  }

  bus.on('runstart', () => {
    state.generatorIds.clear();
    state.generatorsSeen = 0;
    state.generatorsKilled = 0;
    state.generatorsResolved = 0;
    state.coreIds.clear();
    state.coresKilled = 0;
    state.engaged = false;
    state.shieldDown = false;
    state.outcome = 'pending';
    resetCores();
  });

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'generator') {
      state.generatorIds.add(enemyId);
      state.generatorsSeen += 1;
      if (!state.engaged) {
        state.engaged = true;
        bus.emit('bossphase', { phase: 'summoned' });
      }
    } else if (kind === 'core') {
      state.coreIds.add(enemyId);
    }
  });

  bus.on('kill', ({ enemyId }) => {
    resolveGenerator(enemyId, true);
    if (state.coreIds.delete(enemyId)) {
      state.coresKilled += 1;
      if (state.coresKilled === CORE_COUNT && state.outcome === 'pending') {
        state.outcome = 'destroyed';
        bus.emit('bossphase', { phase: 'destroyed' });
      }
    }
  });

  bus.on('miss', ({ enemyId }) => {
    resolveGenerator(enemyId, false);
    // A core only leaves the field un-killed when the deadline seals it.
    if (state.coreIds.delete(enemyId) && state.outcome === 'pending') state.outcome = 'escaped';
  });

  return {
    /** True once the fight is decided either way; the field clears for the pull-out. */
    settled: () => state.outcome !== 'pending',
    outcome: () => state.outcome,
    shieldDown: () => state.shieldDown,
    generatorsDestroyed: () => state.generatorsKilled,
    summaryLine() {
      if (!state.engaged) return undefined;
      const generators = `generators ${state.generatorsKilled}/${GENERATOR_COUNT}`;
      if (state.outcome === 'destroyed') return `Flagship destroyed — ${generators}`;
      if (state.outcome === 'escaped') return `Flagship escaped — ${generators}`;
      return `Flagship engaged — ${generators}`;
    },
  };
}

export type FlagshipDirector = ReturnType<typeof createFlagshipDirector>;
