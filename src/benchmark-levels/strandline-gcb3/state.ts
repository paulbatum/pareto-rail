import { MathUtils, Vector3 } from 'three';
import { STRANDLINE_BARS, STRANDLINE_TIME } from './timing';

export type StrandlineWebbingTier = 1 | 2 | 3;

export type StrandlineRunState = {
  /** 0..1 overall bioluminescence recovery as parasites are cleared. */
  vitality: number;
  /** Number of violet webbing tiers still shielding the Parent Organism (3 -> 0). */
  webbingTiersRemaining: number;
  /** Which brood wave is currently active (0 = none yet, 1..3 = active). */
  activeBrood: number;
  /** Whether the Parent Organism is currently spawned. */
  bossActive: boolean;
  /** Whether all webbing has died back and the Parent is bare and lockable. */
  bossExposed: boolean;
  /** 0..1 damage dealt to the exposed Parent Organism. */
  bossDamageRatio: number;
  /** True once the Parent Organism is torn loose and destroyed. */
  bossDestroyed: boolean;
  /** runTime when the Parent Organism was destroyed (-1 if alive). */
  bossDestroyedAt: number;
  /** Live world position of the jellyfish bell dome center. */
  bellPosition: Vector3;
  /** Live world position of the underside crown nexus where strands root & Parent digs in. */
  crownPosition: Vector3;
  /** Total parasites killed (non-spore) in this run. */
  parasitesCleared: number;
  /** Total hostile spores intercepted in this run. */
  sporesIntercepted: number;
  /** Total webbing tiers died back (0..3). */
  webbingCleared: number;
  /** 0..1 smooth pullback progress after boss death. */
  pullbackProgress: number;
  /** 0..1 bioluminescent cleansing wave traveling down the strands after boss death. */
  cleanseWave: number;
};

export const BELL_RADIUS = 38;
export const JELLYFISH_TILT_X = 0.34;
export const BELL_INITIAL_POS = new Vector3(0, 62, -254);

const BOSS_START_TIME = STRANDLINE_TIME.bar(STRANDLINE_BARS.crownBoss);
const FINALE_START_TIME = STRANDLINE_TIME.bar(STRANDLINE_BARS.finale);

// Underside crown nexus where the trailing strands root and the Parent Organism
// digs in — positioned at the forward-facing underside of the tilted bell so
// the camera approaches to ~34m without ever clipping inside the dome.
export const CROWN_LOCAL_OFFSET = new Vector3(0, -14.5, 13.5);

export function createStrandlineRunState(): StrandlineRunState {
  const state: StrandlineRunState = {
    vitality: 0.14,
    webbingTiersRemaining: 3,
    activeBrood: 0,
    bossActive: false,
    bossExposed: false,
    bossDamageRatio: 0,
    bossDestroyed: false,
    bossDestroyedAt: -1,
    bellPosition: BELL_INITIAL_POS.clone(),
    crownPosition: BELL_INITIAL_POS.clone().add(CROWN_LOCAL_OFFSET),
    parasitesCleared: 0,
    sporesIntercepted: 0,
    webbingCleared: 0,
    pullbackProgress: 0,
    cleanseWave: 0,
  };
  updateJellyfishAnchors(state, 0);
  return state;
}

export function resetStrandlineRunState(state: StrandlineRunState) {
  state.vitality = 0.14;
  state.webbingTiersRemaining = 3;
  state.activeBrood = 0;
  state.bossActive = false;
  state.bossExposed = false;
  state.bossDamageRatio = 0;
  state.bossDestroyed = false;
  state.bossDestroyedAt = -1;
  state.parasitesCleared = 0;
  state.sporesIntercepted = 0;
  state.webbingCleared = 0;
  state.pullbackProgress = 0;
  state.cleanseWave = 0;
  updateJellyfishAnchors(state, 0);
}

/**
 * Computes the living jellyfish's smooth swimming drift across the 60s run.
 * During Acts 1-3 it glides slowly forward; during the boss fight it paces
 * gently ahead of the rail so the crown stays at ~34m combat distance outside
 * the bell rim; once freed, it pulses gracefully upward and forward as the
 * camera pulls far back.
 */
export function updateJellyfishAnchors(state: StrandlineRunState, runTime: number) {
  const pulsePhase = (runTime / 2.5) * Math.PI * 2; // 1 bell contraction per bar (96 BPM)
  const gentleBob = Math.sin(pulsePhase) * 1.1;

  let driftZ = -runTime * 0.14;
  let driftY = gentleBob;
  let driftX = Math.sin(runTime * 0.22) * 1.2;

  if (runTime > BOSS_START_TIME) {
    const bossElapsed = Math.min(FINALE_START_TIME - BOSS_START_TIME, runTime - BOSS_START_TIME);
    driftZ -= bossElapsed * 0.62;
  }

  if (state.bossDestroyed && state.bossDestroyedAt >= 0) {
    const freedAge = Math.max(0, runTime - state.bossDestroyedAt);
    const sereneEase = 1 - Math.exp(-freedAge * 0.36);
    state.pullbackProgress = MathUtils.clamp(freedAge / 5.0, 0, 1);
    state.cleanseWave = MathUtils.clamp(freedAge / 2.6, 0, 1);
    // Once freed, the jellyfish lifts serenely upward and glides forward.
    driftY += freedAge * 2.1 + sereneEase * 3.2;
    driftZ -= freedAge * 2.2;
    driftX *= Math.max(0.2, 1 - sereneEase * 0.8);
  } else {
    state.pullbackProgress = 0;
    state.cleanseWave = 0;
  }

  state.bellPosition.set(
    BELL_INITIAL_POS.x + driftX,
    BELL_INITIAL_POS.y + driftY,
    BELL_INITIAL_POS.z + driftZ,
  );
  state.crownPosition.copy(state.bellPosition).add(CROWN_LOCAL_OFFSET);
}
