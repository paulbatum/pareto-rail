import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import type { EventBus } from '../../events';
import {
  hostileShotAimPoint,
  shotBehindCamera,
  steerHomingShot,
  updateHostileShotImpact,
  type HostileShotImpactState,
} from '../../engine/hostile-shot';
import type {
  LockOnEnemy,
  LockOnEnemyUpdate,
  LockOnRunnerLevel,
  LockOnSpawnEntry,
} from '../../engine/lock-on-runner-types';
import { offsetFromRail, sampleRailFrame } from '../../engine/rail';
import { createSpeedProfile } from '../../engine/speed-profile';
import {
  TINKER_BALL_BPM,
  TINKER_BALL_DURATION,
  TINKER_BALL_TIME,
  TINKER_MARKERS,
} from './timing';
import type { TinkerEnemyKind } from './visuals/enemies';

export { TINKER_BALL_BPM };

export const SPILL_CENTER = new Vector3(0, 0, 0);
export const SPOTLESS_EXIT = new Vector3(44, 0, -16);

// Piecewise speed profile: nimble marble -> bouncy tennis ball -> bold melon ->
// sweeping boss turns -> thrilling plunge through the heart -> spotless coast.
const speedProfile = createSpeedProfile(
  [
    [0, 0.72],
    [TINKER_MARKERS.tennis, 0.96],
    [TINKER_MARKERS.melon, 1.24],
    [TINKER_MARKERS.bossEntrance, 1.08],
    [TINKER_MARKERS.heartExpose, 1.02],
    [TINKER_MARKERS.spillSmash, 1.38],
    [TINKER_MARKERS.spotlessCoast + 1.0, 0.82],
    [TINKER_BALL_DURATION, 0.52],
  ],
  TINKER_BALL_DURATION,
);

export function tinkerRunProgress(time: number, duration = TINKER_BALL_DURATION) {
  return speedProfile.runProgress(time, duration);
}

// Smooth baseline radius of the rolling Tinker Ball in world units:
// marble (0.58) -> tennis ball (1.35) -> melon (2.45) -> boss crusher (3.05).
export function baseBallRadiusAt(runTime: number): number {
  const t = MathUtils.clamp(runTime / TINKER_BALL_DURATION, 0, 1);
  if (t < 0.25) return MathUtils.lerp(0.58, 1.05, t / 0.25);
  if (t < 0.50) return MathUtils.lerp(1.05, 1.75, (t - 0.25) / 0.25);
  if (t < 0.70) return MathUtils.lerp(1.75, 2.42, (t - 0.50) / 0.20);
  if (t < 0.94) return MathUtils.lerp(2.42, 3.05, (t - 0.70) / 0.24);
  return 3.05;
}

export function scaleTierAt(runTime: number): 0 | 1 | 2 {
  if (runTime < TINKER_MARKERS.tennis) return 0;
  if (runTime < TINKER_MARKERS.melon) return 1;
  return 2;
}

// One giant cluttered worktable (Y = 0). Control points rise gradually in Y
// as the ball grows from marble to tennis ball to melon, spiraling around the
// Central Glue Spill at (0, 0, 0) before rolling straight through its heart
// onto a spotless sunlit patch of tabletop.
export function createTinkerBallRail(): CatmullRomCurve3 {
  return new CatmullRomCurve3(
    [
      // Act 0: Marble scale — South-West Notions & Cutting Mat scratches
      new Vector3(-122, 2.3, 112),
      new Vector3(-76, 2.5, 122),
      new Vector3(-22, 2.8, 116),
      new Vector3(32, 3.1, 104),
      new Vector3(76, 3.5, 84),

      // Act 1: Tennis-ball scale — East Art & Drafting zone
      new Vector3(110, 4.1, 46),
      new Vector3(118, 4.7, -8),
      new Vector3(102, 5.2, -62),
      new Vector3(64, 5.7, -98),

      // Act 2: Melon scale — North-West Studio Clutter sweep
      new Vector3(10, 6.4, -114),
      new Vector3(-48, 7.0, -104),
      new Vector3(-92, 7.5, -66),
      new Vector3(-94, 7.9, -12),
      new Vector3(-64, 8.2, 32),

      // Act 3: Sweeping Boss Orbit around the Central Glue Spill (0, 0, 0)
      new Vector3(-18, 8.4, 46),
      new Vector3(30, 8.6, 34),
      new Vector3(44, 8.8, -8),
      new Vector3(20, 8.9, -40),
      new Vector3(-24, 9.0, -30),
      new Vector3(-32, 9.0, 2),

      // Act 4: Roll straight through the heart (0, 0, 0) onto the spotless patch
      new Vector3(-12, 9.0, 1),
      new Vector3(0, 9.1, 0),
      new Vector3(22, 9.3, -8),
      new Vector3(46, 9.4, -16),
    ],
    false,
    'catmullrom',
    0.45,
  );
}

export type TinkerEnemyData = {
  /** Seconds ahead of camera where the target seats itself on the rail. */
  lead: number;
  /** Lateral offset from rail centerline (world units). */
  laneX: number;
  /** Vertical offset relative to camera rail Y (or tabletop override). */
  laneY: number;
  /** Motion amplitude for weave / hop / swoop. */
  ampX: number;
  ampY: number;
  freq: number;
  phase: number;
  /** Whether enemy can fire a sticky glue glob once mid-window. */
  shoots?: boolean;
  /** Boss core slot index (0, 1, 2) or heart marker. */
  bossSlot?: number;
  /** Initial position & velocity for dynamically spawned hostile glue globs. */
  globOrigin?: Vector3;
  globVelocity?: Vector3;
};

export type TinkerSpawnEntry = LockOnSpawnEntry<TinkerEnemyKind, TinkerEnemyData>;

export type TinkerGameplayStats = {
  piecesRescued: number;
  maxVolley: number;
  coresCracked: number;
  heartDestroyed: boolean;
  bossActive: boolean;
  heartExposed: boolean;
  spillCleanProgress: number;
};

export type TinkerGameplayLevel = LockOnRunnerLevel<TinkerEnemyKind, TinkerEnemyData> & {
  stats: TinkerGameplayStats;
  recordPiecesRescued(count: number): void;
};

function buildSpawnTimeline(): TinkerSpawnEntry[] {
  const { bar } = TINKER_BALL_TIME;
  const entries: TinkerSpawnEntry[] = [];

  const add = (
    barIndex: number,
    beatOffset: number,
    kind: TinkerEnemyKind,
    data: Partial<TinkerEnemyData> & { laneX: number; laneY?: number },
    extra: Partial<Pick<TinkerSpawnEntry, 'hitPoints' | 'hitStages' | 'lockable' | 'countsTowardTotal'>> = {},
  ) => {
    const defaultLead =
      kind === 'beetle' ? 2.15 :
      kind === 'walker' ? 2.45 :
      kind === 'bird' ? 2.25 :
      kind === 'crawler' ? 2.5 :
      kind === 'tower' ? 2.65 : 2.35;

    // Push lateral lanes cleanly out from dead center so players sweep wide across the full screen
    const widenedX = data.laneX === 0 ? 0 : Math.sign(data.laneX) * (Math.abs(data.laneX) * 1.32 + 1.8);
    const liftedY = kind === 'bird' ? (data.laneY ?? 3.5) + 1.6 : (data.laneY ?? 0);

    entries.push({
      time: bar(barIndex, beatOffset),
      kind,
      data: {
        lead: data.lead ? Math.max(1.9, data.lead - 0.32) : defaultLead,
        laneX: widenedX,
        laneY: liftedY,
        ampX: data.ampX ?? 1.8,
        ampY: data.ampY ?? 0.5,
        freq: data.freq ?? 2.2,
        phase: data.phase ?? (barIndex * 1.1 + beatOffset * 0.7),
        shoots: data.shoots,
        bossSlot: data.bossSlot,
      },
      ...extra,
    });
  };

  // =========================================================================
  // ACT 0: MARBLE SCALE (Bars 0–7, 0.0s – 15.0s)
  // Buttons, pins, beads, paperclips — low camera, wide playful scuttles!
  // =========================================================================

  // Bar 0: Immediate welcoming pair of button beetles scuttling wide left & right
  add(0, 1.0, 'beetle', { laneX: -5.6, laneY: -0.6, ampX: 1.4, phase: 0.2, lead: 2.35 });
  add(0, 2.5, 'beetle', { laneX: 5.8, laneY: -0.6, ampX: 1.4, phase: 1.8, lead: 2.35 });

  // Bar 1: Diagonal 3-beetle scuttle wave sweeping left -> upper-mid -> right
  add(1, 0.5, 'beetle', { laneX: -6.8, laneY: -0.5, ampX: 1.6, lead: 2.4 });
  add(1, 1.5, 'beetle', { laneX: 6.8, laneY: -0.5, ampX: 1.6, lead: 2.45 });
  add(1, 3.0, 'beetle', { laneX: -4.2, laneY: -0.4, ampX: 2.2, lead: 2.4 });

  // Bar 2: First tall Pencil-Ruler Striders framing the scratch road + beetle flanks
  add(2, 0.0, 'walker', { laneX: -7.0, laneY: 0.5, ampX: 1.5, lead: 2.75 });
  add(2, 1.5, 'walker', { laneX: 7.2, laneY: 0.6, ampX: 1.5, lead: 2.75 });
  add(2, 3.0, 'beetle', { laneX: -5.2, laneY: -0.5, ampX: 2.0, lead: 2.45 });
  add(2, 3.5, 'beetle', { laneX: 5.2, laneY: -0.5, ampX: 2.0, lead: 2.45 });

  // Bar 3: First Cardboard-Clothespin Birds swooping high across upper quadrants!
  add(3, 0.5, 'bird', { laneX: -7.5, laneY: 3.1, ampX: 2.8, ampY: 1.1, lead: 2.55 });
  add(3, 1.5, 'bird', { laneX: 7.5, laneY: 3.4, ampX: 2.8, ampY: 1.1, lead: 2.55 });
  add(3, 3.0, 'beetle', { laneX: 4.8, laneY: -0.5, ampX: 1.8, lead: 2.4 });

  // Bar 4: 6-lock showcase phrase — alternating high birds & wide ground beetles
  add(4, 0.0, 'beetle', { laneX: -7.4, laneY: -0.4, ampX: 1.6, lead: 2.5 });
  add(4, 0.5, 'beetle', { laneX: 7.4, laneY: -0.4, ampX: 1.6, lead: 2.5 });
  add(4, 1.5, 'bird', { laneX: -6.2, laneY: 3.6, ampX: 2.4, ampY: 1.0, shoots: true, lead: 2.65 });
  add(4, 2.0, 'bird', { laneX: 6.2, laneY: 3.6, ampX: 2.4, ampY: 1.0, lead: 2.65 });
  add(4, 3.0, 'walker', { laneX: -5.8, laneY: 0.7, ampX: 1.8, lead: 2.7 });
  add(4, 3.5, 'walker', { laneX: 5.8, laneY: 0.7, ampX: 1.8, lead: 2.7 });

  // Bar 5–6: Lively workshop weave building toward the Tennis-Ball scale up!
  add(5, 1.0, 'beetle', { laneX: -6.4, laneY: -0.4, ampX: 2.2, lead: 2.45 });
  add(5, 2.0, 'walker', { laneX: 7.8, laneY: 0.9, ampX: 1.6, lead: 2.75 });
  add(5, 3.0, 'bird', { laneX: -5.5, laneY: 3.8, ampX: 3.0, ampY: 1.2, lead: 2.55 });

  add(6, 0.0, 'walker', { laneX: -7.8, laneY: 0.9, ampX: 1.8, lead: 2.7 });
  add(6, 1.0, 'beetle', { laneX: 6.4, laneY: -0.3, ampX: 2.1, lead: 2.45 });
  add(6, 2.0, 'bird', { laneX: 7.2, laneY: 4.0, ampX: 2.6, ampY: 1.0, shoots: true, lead: 2.65 });
  add(6, 3.0, 'beetle', { laneX: -5.2, laneY: -0.3, ampX: 1.9, lead: 2.4 });

  // Bar 7: Scale-up crescendo volley (4-piece fan before Bar 8 drop!)
  add(7, 0.0, 'beetle', { laneX: -8.2, laneY: -0.2, ampX: 1.5, lead: 2.45 });
  add(7, 0.5, 'bird', { laneX: -4.8, laneY: 3.9, ampX: 2.0, ampY: 0.9, lead: 2.5 });
  add(7, 1.0, 'bird', { laneX: 4.8, laneY: 3.9, ampX: 2.0, ampY: 0.9, lead: 2.5 });
  add(7, 1.5, 'beetle', { laneX: 8.2, laneY: -0.2, ampX: 1.5, lead: 2.45 });

  // =========================================================================
  // ACT 1: TENNIS-BALL SCALE (Bars 8–15, 15.0s – 30.0s)
  // Thread spools, erasers, paint pots, wooden blocks — exuberant pop chorus!
  // =========================================================================

  // Bar 8: Enter Spool & Paint-Pot Hoppers (`crawler`, 2 HP!) flanking wide
  add(8, 0.5, 'crawler', { laneX: -8.6, laneY: 0.2, ampX: 2.0, ampY: 1.8, lead: 2.75 }, { hitPoints: 2 });
  add(8, 2.0, 'crawler', { laneX: 8.6, laneY: 0.2, ampX: 2.0, ampY: 1.8, lead: 2.75 }, { hitPoints: 2 });
  add(8, 3.0, 'bird', { laneX: -6.8, laneY: 4.6, ampX: 3.2, ampY: 1.2, lead: 2.55 });

  // Bar 9: High/low split — tall pencil striders + bounding spool hoppers
  add(9, 0.5, 'walker', { laneX: 8.8, laneY: 1.2, ampX: 1.8, lead: 2.75 });
  add(9, 1.5, 'walker', { laneX: -8.8, laneY: 1.2, ampX: 1.8, lead: 2.75 });
  add(9, 2.5, 'beetle', { laneX: 6.2, laneY: -0.6, ampX: 2.4, lead: 2.4 });
  add(9, 3.5, 'bird', { laneX: 7.4, laneY: 4.8, ampX: 3.0, ampY: 1.3, shoots: true, lead: 2.65 });

  // Bar 10: Bouncy zigzag chorus wave across full viewport
  add(10, 0.0, 'crawler', { laneX: -9.5, laneY: 0.4, ampX: 2.2, ampY: 2.0, lead: 2.8 }, { hitPoints: 2 });
  add(10, 1.0, 'bird', { laneX: -5.5, laneY: 5.0, ampX: 2.8, ampY: 1.1, lead: 2.55 });
  add(10, 2.0, 'bird', { laneX: 5.5, laneY: 5.0, ampX: 2.8, ampY: 1.1, lead: 2.55 });
  add(10, 3.0, 'crawler', { laneX: 9.5, laneY: 0.4, ampX: 2.2, ampY: 2.0, lead: 2.8 }, { hitPoints: 2 });

  // Bar 11: Rapid button-beetle & walker flourish
  add(11, 0.5, 'beetle', { laneX: -7.6, laneY: -0.6, ampX: 2.5, lead: 2.4 });
  add(11, 1.0, 'walker', { laneX: 7.6, laneY: 1.4, ampX: 2.0, lead: 2.65 });
  add(11, 2.0, 'beetle', { laneX: 8.2, laneY: -0.6, ampX: 2.5, lead: 2.4 });
  add(11, 3.0, 'walker', { laneX: -7.6, laneY: 1.4, ampX: 2.0, shoots: true, lead: 2.65 });

  // Bar 12: Bench Chorus Peak — twin hoppers + soaring cardboard flock (6-lock dream!)
  add(12, 0.0, 'crawler', { laneX: -9.2, laneY: 0.4, ampX: 2.0, ampY: 2.1, lead: 2.8 }, { hitPoints: 2 });
  add(12, 0.5, 'bird', { laneX: -6.8, laneY: 5.4, ampX: 2.6, ampY: 1.3, lead: 2.6 });
  add(12, 1.5, 'bird', { laneX: 6.8, laneY: 5.4, ampX: 2.6, ampY: 1.3, lead: 2.6 });
  add(12, 2.0, 'crawler', { laneX: 9.2, laneY: 0.4, ampX: 2.0, ampY: 2.1, lead: 2.8 }, { hitPoints: 2 });
  add(12, 3.5, 'walker', { laneX: -8.0, laneY: 1.6, ampX: 2.2, lead: 2.7 });

  // Bar 13–14: Sweeping drafting-table slalom
  add(13, 0.5, 'walker', { laneX: 8.4, laneY: 1.6, ampX: 2.0, shoots: true, lead: 2.7 });
  add(13, 1.5, 'beetle', { laneX: -6.5, laneY: -0.8, ampX: 2.4, lead: 2.4 });
  add(13, 2.5, 'bird', { laneX: -8.6, laneY: 5.2, ampX: 3.4, ampY: 1.2, lead: 2.55 });
  add(13, 3.5, 'crawler', { laneX: 7.4, laneY: 0.6, ampX: 2.2, ampY: 1.9, lead: 2.75 }, { hitPoints: 2 });

  add(14, 0.5, 'bird', { laneX: 8.6, laneY: 5.5, ampX: 3.2, ampY: 1.2, lead: 2.55 });
  add(14, 1.5, 'walker', { laneX: -9.0, laneY: 1.8, ampX: 1.8, lead: 2.7 });
  add(14, 2.5, 'crawler', { laneX: -6.8, laneY: 0.6, ampX: 2.0, ampY: 2.0, lead: 2.75 }, { hitPoints: 2 });
  add(14, 3.5, 'beetle', { laneX: 6.8, laneY: -0.8, ampX: 2.2, lead: 2.4 });

  // Bar 15: Melon-scale transition fanfare!
  add(15, 0.0, 'walker', { laneX: -9.8, laneY: 1.8, ampX: 1.6, lead: 2.65 });
  add(15, 0.75, 'bird', { laneX: -5.8, laneY: 5.8, ampX: 2.4, ampY: 1.0, lead: 2.5 });
  add(15, 1.5, 'bird', { laneX: 5.8, laneY: 5.8, ampX: 2.4, ampY: 1.0, lead: 2.5 });
  add(15, 2.25, 'walker', { laneX: 9.8, laneY: 1.8, ampX: 1.6, lead: 2.65 });

  // =========================================================================
  // ACT 2: MELON SCALE (Bars 16–21, 30.0s – 41.25s)
  // Long rulers, glass jars, cardboard constructs — grand rolling triumph!
  // =========================================================================

  // Bar 16: Enter Jar & Cardboard Constructs (`tower`, hitStages [2, 1] = 3 HP!)
  add(16, 0.5, 'tower', { laneX: -11.5, laneY: 0.4, ampX: 1.8, shoots: true, lead: 2.95 }, { hitStages: [2, 1] });
  add(16, 2.0, 'bird', { laneX: 9.2, laneY: 6.2, ampX: 3.4, ampY: 1.4, lead: 2.5 });
  add(16, 3.0, 'crawler', { laneX: 10.2, laneY: 0.2, ampX: 2.2, ampY: 2.2, lead: 2.65 }, { hitPoints: 2 });

  // Bar 17: Right-flank Jar Tower + wide aerial escort
  add(17, 0.5, 'tower', { laneX: 11.5, laneY: 0.4, ampX: 1.8, lead: 2.95 }, { hitStages: [2, 1] });
  add(17, 1.5, 'bird', { laneX: -9.4, laneY: 6.4, ampX: 3.4, ampY: 1.4, lead: 2.5 });
  add(17, 2.5, 'walker', { laneX: -8.4, laneY: 2.2, ampX: 2.2, lead: 2.6 });
  add(17, 3.5, 'walker', { laneX: 8.4, laneY: 2.2, ampX: 2.2, lead: 2.6 });

  // Bar 18: Grand Melon 6-lock sweep — twin crawlers, high birds, wide towers
  add(18, 0.0, 'crawler', { laneX: -10.6, laneY: 0.4, ampX: 2.2, ampY: 2.4, lead: 2.65 }, { hitPoints: 2 });
  add(18, 0.5, 'bird', { laneX: -7.2, laneY: 6.6, ampX: 3.0, ampY: 1.3, shoots: true, lead: 2.55 });
  add(18, 1.5, 'bird', { laneX: 7.2, laneY: 6.6, ampX: 3.0, ampY: 1.3, lead: 2.55 });
  add(18, 2.0, 'crawler', { laneX: 10.6, laneY: 0.4, ampX: 2.2, ampY: 2.4, lead: 2.65 }, { hitPoints: 2 });
  add(18, 3.0, 'tower', { laneX: -11.2, laneY: 0.6, ampX: 1.6, lead: 2.9 }, { hitStages: [2, 1] });

  // Bar 19–20: Converging toward the Central Glue Spill!
  add(19, 1.0, 'tower', { laneX: 11.4, laneY: 0.6, ampX: 1.8, shoots: true, lead: 2.9 }, { hitStages: [2, 1] });
  add(19, 2.0, 'bird', { laneX: -8.6, laneY: 6.8, ampX: 3.2, ampY: 1.5, lead: 2.5 });
  add(19, 3.0, 'walker', { laneX: 7.8, laneY: 2.4, ampX: 2.4, lead: 2.6 });

  add(20, 0.0, 'crawler', { laneX: -9.8, laneY: 0.5, ampX: 2.4, ampY: 2.2, lead: 2.65 }, { hitPoints: 2 });
  add(20, 1.0, 'crawler', { laneX: 9.8, laneY: 0.5, ampX: 2.4, ampY: 2.2, lead: 2.65 }, { hitPoints: 2 });
  add(20, 2.0, 'bird', { laneX: -9.4, laneY: 6.5, ampX: 3.0, ampY: 1.2, lead: 2.5 });
  add(20, 2.5, 'bird', { laneX: 9.4, laneY: 6.5, ampX: 3.0, ampY: 1.2, shoots: true, lead: 2.5 });

  // Bar 21: Final pre-boss flourish (clears cleanly before Bar 22 Boss Drop!)
  add(21, 0.0, 'walker', { laneX: -10.5, laneY: 2.2, ampX: 1.8, lead: 2.45 });
  add(21, 0.5, 'walker', { laneX: 10.5, laneY: 2.2, ampX: 1.8, lead: 2.45 });

  // =========================================================================
  // ACT 3: BOSS — THE CENTRAL GLUE SPILL (Bars 22–29, 41.25s – 56.25s)
  // Crack 3 orbiting dark adhesive outer cores one by one -> shower rescued
  // pieces across the sweeping orbital track -> shatter the Central Heart ->
  // roll straight through (0, 0, 0) onto the spotless patch!
  // =========================================================================

  // 3 orbiting dark adhesive outer cores (`spill-core`, hitStages [2, 1] = 3 HP each)
  add(22, 0.25, 'spill-core', { laneX: -9.5, laneY: 1.0, ampX: 1.8, ampY: 1.0, bossSlot: 0, shoots: true, lead: 2.6 }, { hitStages: [2, 1] });
  add(22, 1.25, 'spill-core', { laneX: 9.5, laneY: 2.2, ampX: 1.8, ampY: 1.2, bossSlot: 1, lead: 2.6 }, { hitStages: [2, 1] });
  add(22, 2.25, 'spill-core', { laneX: -5.5, laneY: 5.4, ampX: 2.4, ampY: 0.9, bossSlot: 2, shoots: true, lead: 2.6 }, { hitStages: [2, 1] });

  // Central Spill Heart (`spill-heart`, hitStages [3, 3] = 6 HP!)
  // Begins shielded (lockable: false) until all 3 outer cores are cracked (or Bar 26:2 fallback)
  add(22, 3.0, 'spill-heart', { laneX: 0, laneY: 2.6, ampX: 3.4, ampY: 1.1, bossSlot: 99, lead: 2.6 }, {
    hitStages: [3, 3],
    lockable: false,
  });

  // Recycled skirmishers flung from the spill across the sweeping turns (Bars 23–27)
  add(23, 2.0, 'bird', { laneX: -11.2, laneY: 6.2, ampX: 2.8, ampY: 1.4, lead: 2.4 });
  add(23, 3.0, 'bird', { laneX: 11.2, laneY: 6.2, ampX: 2.8, ampY: 1.4, lead: 2.4 });

  add(24, 2.0, 'crawler', { laneX: -10.8, laneY: 0.2, ampX: 2.2, ampY: 2.0, shoots: true, lead: 2.5 }, { hitPoints: 2 });
  add(24, 3.5, 'crawler', { laneX: 10.8, laneY: 0.2, ampX: 2.2, ampY: 2.0, lead: 2.5 }, { hitPoints: 2 });

  add(26, 0.5, 'bird', { laneX: -10.4, laneY: 6.6, ampX: 3.0, ampY: 1.2, shoots: true, lead: 2.4 });
  add(26, 1.5, 'bird', { laneX: 10.4, laneY: 6.6, ampX: 3.0, ampY: 1.2, lead: 2.4 });

  add(27, 2.0, 'walker', { laneX: -10.2, laneY: 2.0, ampX: 2.0, lead: 2.35 });
  add(27, 3.0, 'walker', { laneX: 10.2, laneY: 2.0, ampX: 2.0, lead: 2.35 });

  return entries.sort((a, b) => a.time - b.time);
}

const KILL_BASE_SCORE: Record<TinkerEnemyKind, number> = {
  beetle: 120,
  walker: 180,
  bird: 160,
  crawler: 240,
  tower: 320,
  glob: 150,
  'spill-core': 600,
  'spill-heart': 1800,
};

export function createTinkerBallGameplay(bus: EventBus): TinkerGameplayLevel {
  const spawnTimeline = buildSpawnTimeline();

  const stats: TinkerGameplayStats = {
    piecesRescued: 0,
    maxVolley: 0,
    coresCracked: 0,
    heartDestroyed: false,
    bossActive: false,
    heartExposed: false,
    spillCleanProgress: 0,
  };

  const activeCoreIds = new Set<number>();
  let heartId = -1;
  let bossSummonedEmitted = false;
  let heartExposedEmitted = false;

  bus.on('runstart', () => {
    stats.piecesRescued = 0;
    stats.maxVolley = 0;
    stats.coresCracked = 0;
    stats.heartDestroyed = false;
    stats.bossActive = false;
    stats.heartExposed = false;
    stats.spillCleanProgress = 0;
    activeCoreIds.clear();
    heartId = -1;
    bossSummonedEmitted = false;
    heartExposedEmitted = false;
  });

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'spill-core') {
      activeCoreIds.add(enemyId);
      stats.bossActive = true;
      if (!bossSummonedEmitted) {
        bossSummonedEmitted = true;
        bus.emit('bossphase', { phase: 'summoned' });
      }
    } else if (kind === 'spill-heart') {
      heartId = enemyId;
      stats.bossActive = true;
    }
  });

  bus.on('kill', ({ enemyId }) => {
    if (activeCoreIds.delete(enemyId)) {
      stats.coresCracked += 1;
      stats.spillCleanProgress = Math.min(0.65, stats.coresCracked * 0.22);
      if (activeCoreIds.size === 0 && !heartExposedEmitted) {
        heartExposedEmitted = true;
        stats.heartExposed = true;
        bus.emit('bossphase', { phase: 'exposed' });
      }
    } else if (enemyId === heartId) {
      stats.heartDestroyed = true;
      stats.spillCleanProgress = 1.0;
      bus.emit('bossphase', { phase: 'destroyed' });
    }
  });

  bus.on('miss', ({ enemyId }) => {
    activeCoreIds.delete(enemyId);
  });

  const tmpVec = new Vector3();
  const tmpDir = new Vector3();
  const tmpRight = new Vector3();
  const tmpUp = new Vector3(0, 1, 0);

  function updateEnemy(context: LockOnEnemyUpdate<TinkerEnemyKind, TinkerEnemyData>): boolean {
    const { enemy, runTime, age, curve, camera, railAnchor, enemyState, spawnEnemy, damagePlayer } = context;
    const { data, kind } = enemy.entry;

    // 1. Hostile sticky glue glob (uses shared hostile-shot engine helper)
    if (kind === 'glob') {
      const state = enemyState<{
        position: Vector3;
        velocity: Vector3;
        impact: HostileShotImpactState;
        lastAge: number;
      }>(() => ({
        position: (data.globOrigin ?? enemy.mesh.position).clone(),
        velocity: (data.globVelocity ?? new Vector3(0, 0, 1)).clone(),
        impact: {},
        lastAge: age,
      }));
      const dt = MathUtils.clamp(age - state.lastAge, 1 / 120, 0.05);
      state.lastAge = age;

      const aim = hostileShotAimPoint(camera, state.position, 2.8);
      steerHomingShot(state.position, state.velocity, aim, age, dt, {
        baseSpeed: 20,
        maxSpeed: 28,
        accel: 3.5,
        turnRate: 2.8,
      });

      const impact = updateHostileShotImpact({
        age,
        camera,
        position: state.position,
        velocity: state.velocity,
        state: state.impact,
        config: {
          hitDistance: 2.8,
          impactBrake: 0.35,
          damageDistance: 0.75,
        },
      });
      enemy.mesh.position.copy(state.position);
      enemy.mesh.rotation.x += 0.08;
      enemy.mesh.rotation.y += 0.11;

      if (impact.phase === 'braking' && impact.damaged) {
        damagePlayer(1);
        return true;
      }
      if (age > 4.2 || shotBehindCamera(camera, state.position, 1.4)) return true;
      return false;
    }

    // 2. Boss Central Spill Outer Cores (`spill-core`)
    if (kind === 'spill-core') {
      const slot = data.bossSlot ?? 0;
      const coreState = enemyState(() => ({ firedGlob: false }));

      // Position on the camera-facing hemisphere of the Central Glue Spill,
      // spread generously left / upper / right so they never bunch or occlude!
      tmpDir.subVectors(camera.position, SPILL_CENTER);
      tmpDir.y = 0;
      if (tmpDir.lengthSq() < 0.001) tmpDir.set(0, 0, 1);
      tmpDir.normalize();
      tmpRight.crossVectors(tmpUp, tmpDir).normalize();

      const sway = Math.sin(runTime * 1.45 + slot * 2.15);
      const bob = Math.cos(runTime * 1.9 + slot * 1.7);
      const lateral =
        slot === 0 ? -9.8 + sway * 2.4 :
        slot === 1 ? 9.8 + sway * 2.4 :
        sway * 7.2;
      const height =
        slot === 0 ? 5.2 + bob * 1.1 :
        slot === 1 ? 6.4 + bob * 1.2 :
        11.2 + bob * 1.3;
      const forwardFromCenter =
        slot === 2 ? 11.5 : 13.5 + Math.cos(runTime * 1.2 + slot) * 2.0;

      enemy.mesh.position
        .copy(SPILL_CENTER)
        .addScaledVector(tmpDir, forwardFromCenter)
        .addScaledVector(tmpRight, lateral);
      enemy.mesh.position.y = height;
      enemy.mesh.lookAt(camera.position);

      // Fire one telegraphed sticky glue glob mid-fight
      if (data.shoots && !coreState.firedGlob && age > 3.2 + slot * 1.1 && runTime < TINKER_MARKERS.spillSmash - 1.5) {
        coreState.firedGlob = true;
        spawnGlueGlob(spawnEnemy, runTime, enemy.mesh.position, camera.position);
      }

      // Despawn cleanly when we roll into the heart plunge
      if (runTime >= TINKER_MARKERS.spillSmash + 0.2) return true;
      return false;
    }

    // 3. Boss Central Spill Heart (`spill-heart`)
    if (kind === 'spill-heart') {
      const heartState = enemyState(() => ({ firedGlob: false }));

      // Expose once all 3 outer cores are cracked, OR gracefully at Bar 26:2
      const readyToExpose = activeCoreIds.size === 0 || runTime >= TINKER_MARKERS.heartExpose;
      if (readyToExpose && enemy.entry.lockable === false) {
        enemy.entry.lockable = true;
        if (!heartExposedEmitted) {
          heartExposedEmitted = true;
          stats.heartExposed = true;
          bus.emit('bossphase', { phase: 'exposed' });
        }
      }

      tmpDir.subVectors(camera.position, SPILL_CENTER);
      tmpDir.y = 0;
      if (tmpDir.lengthSq() < 0.001) tmpDir.set(0, 0, 1);
      tmpDir.normalize();
      tmpRight.crossVectors(tmpUp, tmpDir).normalize();

      const exposedLift = enemy.entry.lockable === false ? 0 : 1;
      const sway = Math.sin(runTime * 1.75) * (exposedLift ? 6.4 : 2.0);
      const bob = Math.sin(runTime * 2.6) * 1.2;

      // Rises prominently out of the spill when exposed, slightly toward camera so
      // it never gets blocked by the spill rim and stays cleanly lockable!
      enemy.mesh.position
        .copy(SPILL_CENTER)
        .addScaledVector(tmpDir, exposedLift ? 7.5 : 3.0)
        .addScaledVector(tmpRight, sway);
      enemy.mesh.position.y = (exposedLift ? 8.2 : 4.2) + bob;
      enemy.mesh.lookAt(camera.position);

      if (exposedLift && !heartState.firedGlob && runTime > TINKER_MARKERS.heartExpose + 1.4 && runTime < TINKER_MARKERS.spillSmash - 1.2) {
        heartState.firedGlob = true;
        spawnGlueGlob(spawnEnemy, runTime, enemy.mesh.position, camera.position);
      }

      if (runTime >= TINKER_MARKERS.spotlessCoast) return true;
      return false;
    }

    // 4. Regular tabletop & aerial Glue Monsters (`beetle`, `walker`, `bird`, `crawler`, `tower`)
    const state = enemyState(() => ({ firedGlob: false }));
    const anchorU = railAnchor(data.lead);
    const frame = sampleRailFrame(curve, anchorU);

    // Distinct per-kind motion patterns!
    let xOff = data.laneX;
    let yOff = data.laneY;
    let zOff = 0;

    if (kind === 'beetle') {
      // Brisk scuttling zig-zag across tabletop scratches with beat hops
      xOff = data.laneX + Math.sin(age * 4.4 + data.phase) * data.ampX;
      const hop = Math.abs(Math.sin(age * 6.8 + data.phase)) * 0.55;
      tmpVec.set(xOff, 0, zOff);
      const pos = offsetFromRail(curve, anchorU, tmpVec);
      // Hug tabletop (Y = 0) with gentle scale lift so it stays crisp and grounded!
      pos.y = 0.85 + hop + Math.max(0, (frame.position.y - 2.3) * 0.28);
      enemy.mesh.position.copy(pos);
      enemy.mesh.rotation.set(0, Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z), Math.sin(age * 9) * 0.14);
    } else if (kind === 'walker') {
      // High-stepping mechanical stride weaving smoothly across flanking lanes
      xOff = data.laneX + Math.cos(age * 2.1 + data.phase) * data.ampX;
      const strideBob = Math.abs(Math.sin(age * 3.8 + data.phase)) * 0.72;
      tmpVec.set(xOff, 0, zOff);
      const pos = offsetFromRail(curve, anchorU, tmpVec);
      pos.y = Math.max(2.15, frame.position.y * 0.62) + strideBob;
      enemy.mesh.position.copy(pos);
      enemy.mesh.rotation.set(0, Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z), Math.sin(age * 3.8 + data.phase) * 0.11);
    } else if (kind === 'bird') {
      // Wide figure-8 diving sweeps across the upper viewport quadrants!
      xOff = data.laneX + Math.sin(age * 2.4 + data.phase) * data.ampX;
      yOff = data.laneY + Math.sin(age * 4.8 + data.phase) * data.ampY;
      tmpVec.set(xOff, yOff, zOff);
      const pos = offsetFromRail(curve, anchorU, tmpVec);
      pos.y = Math.max(frame.position.y + 1.8, pos.y);
      enemy.mesh.position.copy(pos);
      const bank = -Math.cos(age * 2.4 + data.phase) * 0.38;
      enemy.mesh.lookAt(camera.position);
      enemy.mesh.rotateZ(bank);
    } else if (kind === 'crawler') {
      // Buoyant parabolic hops across tabletop lanes with squash-stretch
      const hopPhase = (age * 2.1 + data.phase) % Math.PI;
      const arc = Math.sin(hopPhase);
      xOff = data.laneX + Math.sin(age * 1.9 + data.phase) * data.ampX;
      tmpVec.set(xOff, 0, zOff);
      const pos = offsetFromRail(curve, anchorU, tmpVec);
      pos.y = 1.45 + Math.max(0, (frame.position.y - 3.0) * 0.34) + arc * data.ampY;
      enemy.mesh.position.copy(pos);
      enemy.mesh.lookAt(camera.position);
      const stretch = 1 + (arc - 0.45) * 0.22;
      enemy.mesh.scale.set(1 / Math.sqrt(Math.max(0.6, stretch)), stretch, 1 / Math.sqrt(Math.max(0.6, stretch)));
    } else if (kind === 'tower') {
      // Lumbering melon-scale mason-jar & cardboard guardian striding the flanks
      xOff = data.laneX + Math.sin(age * 1.3 + data.phase) * data.ampX;
      tmpVec.set(xOff, 0, zOff);
      const pos = offsetFromRail(curve, anchorU, tmpVec);
      pos.y = Math.max(3.2, frame.position.y * 0.56) + Math.sin(age * 2.4 + data.phase) * 0.5;
      enemy.mesh.position.copy(pos);
      enemy.mesh.rotation.set(0, Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z), Math.sin(age * 1.8) * 0.06);
    }

    // Optional telegraphed glue-glob attack mid-window
    if (data.shoots && !state.firedGlob && age >= data.lead * 0.42 && age <= data.lead * 0.72) {
      state.firedGlob = true;
      spawnGlueGlob(spawnEnemy, runTime, enemy.mesh.position, camera.position);
    }

    // Despawn cleanly shortly after camera passes the target
    return age > data.lead + 0.55;
  }

  function spawnGlueGlob(
    spawnEnemy: (entry: TinkerSpawnEntry) => number,
    runTime: number,
    origin: Vector3,
    cameraPos: Vector3,
  ) {
    const vel = cameraPos.clone().sub(origin);
    if (vel.lengthSq() < 0.001) vel.set(0, 0, 1);
    vel.normalize().multiplyScalar(22);
    spawnEnemy({
      time: runTime,
      kind: 'glob',
      countsTowardTotal: false,
      hitPoints: 1,
      data: {
        lead: 0,
        laneX: 0,
        laneY: 0,
        ampX: 0,
        ampY: 0,
        freq: 0,
        phase: 0,
        globOrigin: origin.clone(),
        globVelocity: vel,
      },
    });
  }

  const level: LockOnRunnerLevel<TinkerEnemyKind, TinkerEnemyData> = {
    duration: TINKER_BALL_DURATION,
    bpm: TINKER_BALL_BPM,
    createRail: createTinkerBallRail,
    spawnTimeline,
    updateEnemy,
    easeRunProgress: tinkerRunProgress,
    playerHealth: 4,
    lockRadiusNdc: 0.088,
    startWord: 'START!',
    replayWord: 'REPLAY',
    timing: {
      shotDelay: {
        maxGridSeconds: 0.14,
      },
    },
    scoreForHit(volleySize: number) {
      return Math.round(65 * (1 + (volleySize - 1) * 0.15));
    },
    scoreForKill(volleySize: number, enemy: LockOnEnemy<TinkerEnemyKind, TinkerEnemyData>) {
      const base = KILL_BASE_SCORE[enemy.kind] ?? 140;
      const mult = 1 + (volleySize - 1) * 0.25;
      return Math.round(base * mult);
    },
    scoreForVolley(results) {
      if (results.length > stats.maxVolley) stats.maxVolley = results.length;
      const killsInVolley = results.filter((r) => r.killed).length;
      if (results.length >= 6 && killsInVolley >= 4) return 450;
      if (results.length >= 4 && killsInVolley >= 3) return 180;
      return 0;
    },
    rankForRun(score, kills, totalEnemies) {
      const ratio = totalEnemies > 0 ? kills / totalEnemies : 0;
      if (stats.heartDestroyed && ratio >= 0.82 && score >= 14000) return 'S';
      if (ratio >= 0.72 || score >= 11500) return 'A';
      if (ratio >= 0.55 || score >= 8000) return 'B';
      if (ratio >= 0.35 || score >= 4500) return 'C';
      return 'D';
    },
    detailsForRun() {
      const cm = (2.0 + Math.min(34, stats.piecesRescued * 0.24 + (stats.heartDestroyed ? 6.5 : 0))).toFixed(1);
      return [
        `Rescued supplies: ${stats.piecesRescued}`,
        `Final ball size: ${cm} cm`,
        `Central glue spill: ${stats.heartDestroyed ? 'SPOTLESS' : `${stats.coresCracked}/3 CORES CRACKED`}`,
      ];
    },
  };

  return {
    ...level,
    stats,
    recordPiecesRescued(count: number) {
      stats.piecesRescued += count;
    },
  };
}
