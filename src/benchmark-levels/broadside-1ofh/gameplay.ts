import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import {
  hostileShotAimPoint,
  shotBehindCamera,
  steerHomingShot,
  updateHostileShotImpact,
  type HostileShotImpactState,
} from '../../engine/hostile-shot';
import type { LockOnEnemyUpdate, LockOnRunnerLevel, LockOnSpawnEntry } from '../../engine/lock-on-runner-types';
import { offsetFromRail, sampleRailFrame } from '../../engine/rail';
import { createRailPacer, type RailLead } from '../../engine/rail-pacer';
import { createSpeedProfile } from '../../engine/speed-profile';
import type { EventBus } from '../../events';
import {
  BROADSIDE_BPM,
  BROADSIDE_DURATION,
  BROADSIDE_MARKERS,
  BROADSIDE_TIME,
} from './timing';

export { BROADSIDE_BPM, BROADSIDE_DURATION, BROADSIDE_MARKERS } from './timing';

export const BROADSIDE_PLAYER_HEALTH = 4;

export type BroadsideEnemyKind =
  | 'dart'
  | 'weaver'
  | 'bomber'
  | 'turret'
  | 'pdBolt'
  | 'shieldGen'
  | 'powerCore';

export type BroadsideSpawnData =
  | {
      role: 'dart';
      engagement: RailLead;
      fromX: number;
      toX: number;
      fromY: number;
      toY: number;
      arc: number;
      bankSign: number;
    }
  | {
      role: 'weaver';
      engagement: RailLead;
      radiusX: number;
      radiusY: number;
      startAngle: number;
      turns: number;
      centerX: number;
      centerY: number;
    }
  | {
      role: 'bomber';
      engagement: RailLead;
      offsetX: number;
      offsetY: number;
      driftX: number;
      fireAt: number;
    }
  | {
      role: 'turret';
      worldPos: Vector3;
      passTime: number;
      fireAt?: number;
      side: number;
    }
  | {
      role: 'pdBolt';
      position: Vector3;
      velocity: Vector3;
      lastAge: number;
      lastCamPos?: Vector3;
      impact: HostileShotImpactState;
    }
  | {
      role: 'shieldGen';
      index: number;
      worldPos: Vector3;
      passTime: number;
      fireInterval: number;
    }
  | {
      role: 'powerCore';
      index: number;
      isMainCore: boolean;
      worldPos: Vector3;
      passTime: number;
    };

export type BroadsideSpawnEntry = LockOnSpawnEntry<BroadsideEnemyKind, BroadsideSpawnData>;
export type BroadsideEnemyUpdate = LockOnEnemyUpdate<BroadsideEnemyKind, BroadsideSpawnData>;

// ---- shared battlefield state (read by visuals & audio) ---------------------

export type BroadsideBattleState = {
  shieldsTotal: number;
  shieldsDestroyed: number;
  shieldsDown: boolean;
  shieldsDownAt: number;
  coresTotal: number;
  coresDestroyed: number;
  flagshipDestroyed: boolean;
  flagshipDestroyedAt: number;
  turretsDestroyed: number;
  boltsIntercepted: number;
  fullBroadsides: number;
  bossSummoned: boolean;
  destroyedShieldIndices: Set<number>;
  destroyedCoreIndices: Set<number>;
};

const battleState: BroadsideBattleState = {
  shieldsTotal: 4,
  shieldsDestroyed: 0,
  shieldsDown: false,
  shieldsDownAt: -1,
  coresTotal: 3,
  coresDestroyed: 0,
  flagshipDestroyed: false,
  flagshipDestroyedAt: -1,
  turretsDestroyed: 0,
  boltsIntercepted: 0,
  fullBroadsides: 0,
  bossSummoned: false,
  destroyedShieldIndices: new Set<number>(),
  destroyedCoreIndices: new Set<number>(),
};

export function getBroadsideState(): Readonly<BroadsideBattleState> {
  return battleState;
}

function resetBattleState() {
  battleState.shieldsDestroyed = 0;
  battleState.shieldsDown = false;
  battleState.shieldsDownAt = -1;
  battleState.coresDestroyed = 0;
  battleState.flagshipDestroyed = false;
  battleState.flagshipDestroyedAt = -1;
  battleState.turretsDestroyed = 0;
  battleState.boltsIntercepted = 0;
  battleState.fullBroadsides = 0;
  battleState.bossSummoned = false;
  battleState.destroyedShieldIndices.clear();
  battleState.destroyedCoreIndices.clear();
}

// ---- speed profile -> rail easing -------------------------------------------

const bar = BROADSIDE_TIME.bar;

const SPEED_KEYS: Array<[number, number]> = [
  [bar(0), 0.72],
  [bar(0, 1.5), 1.44], // Catapult slam off your flagship deck
  [bar(1, 2), 1.32],
  [bar(3, 2), 1.38],   // Corkscrew through the gaps
  [bar(5, 3), 1.36],
  [bar(6), 1.46],      // High-speed friendly broadside flank run
  [bar(10, 2), 1.28],
  [bar(11), 0.62],     // Eye of the battle: dramatic hush & drift
  [bar(12, 3), 0.68],
  [bar(13), 1.36],     // Slam back in for enemy warship belly run
  [bar(17, 2), 1.20],
  [bar(18), 0.92],     // Flagship Phase 1: close-range shield pass
  [bar(21, 3), 0.90],
  [bar(22), 1.22],     // High-G turnaround & escort scramble
  [bar(24, 2), 1.05],
  [bar(25), 0.80],     // Phase 2: tense trench dive into the flagship power cores
  [bar(28, 2), 0.82],
  [bar(29), 0.95],     // Pull-out exit
  [bar(32), 0.85],
];

const speedProfile = createSpeedProfile(SPEED_KEYS, BROADSIDE_DURATION);
export const speedFactorAt = speedProfile.speedAt;
export function broadsideRunProgress(time: number, duration = BROADSIDE_DURATION) {
  return speedProfile.runProgress(time, duration);
}
export const railU = (time: number) => broadsideRunProgress(time, BROADSIDE_DURATION);

// ---- rail geometry & canonical set-piece anchors ----------------------------

// Carefully proportioned rail (~2520u total) so every musical bar aligns exactly
// with its landmark:
//   bars  0..1.5:  Launch deck (z = 0..-130)
//   bars  1.5..6:  Cruiser gaps & corkscrew (z = -130..-540)
//   bars  6..11:   Friendly cruiser broadside flank (z = -540..-990)
//   bars 11..13:   Eye of the battle hush (z = -990..-1080)
//   bars 13..18:   Enemy warship belly run (z = -1080..-1520)
//   bars 18..23:   Enemy flagship Phase 1 port flank shield pass (z = -1520..-1850)
//   bars 23..26:   High-G 180 deg turnaround around flagship stern (z = -1850..-1960 -> -1850)
//   bars 26..29.5: Enemy flagship Phase 2 dorsal trench dive heading +Z (z = -1850..-1530)
//   bars 29.5..32: Trench exit & victory pull-out tail (z = -1530..-1360)
export function createBroadsideRail() {
  return new CatmullRomCurve3(
    [
      // Act I: Flagship launch deck (0..1.5 bars)
      new Vector3(0, 0, 0),
      new Vector3(0, 0.5, -58),
      new Vector3(0, 3.5, -130),

      // Act I: Through the gaps - hard banks & corkscrew (1.5..6 bars)
      new Vector3(-24, 14, -240),
      new Vector3(24, -6, -370),
      new Vector3(-16, 11, -515),

      // Act II: Friendly cruiser broadside flank run (6..11 bars)
      new Vector3(8, 3, -650),
      new Vector3(12, -2, -805),
      new Vector3(6, 1, -965),

      // Act IIIa: Eye of the battle (11..13 bars)
      new Vector3(-10, 7, -1035),
      new Vector3(-4, 5, -1095),

      // Act IIIb: Enemy warship belly run (13..18 bars)
      new Vector3(0, 1, -1225),
      new Vector3(4, 0, -1365),
      new Vector3(-8, 4, -1505),

      // Act IV: Enemy flagship Phase 1 - port flank shield pass (18..23 bars)
      new Vector3(-42, 11, -1590),
      new Vector3(-45, 14, -1705),
      new Vector3(-42, 17, -1820),

      // Act V: Turnaround around flagship stern (23..26 bars)
      new Vector3(-34, 30, -1915),
      new Vector3(0, 44, -1968),
      new Vector3(32, 36, -1915),

      // Act VI: Phase 2 - dorsal trench dive heading +Z (26..29.5 bars)
      new Vector3(0, 26, -1835),
      new Vector3(0, 21.5, -1735),
      new Vector3(0, 21, -1635),
      new Vector3(0, 22, -1535),

      // Act VII: Trench exit & elevated fleet flyover tail (29.5..32 bars)
      new Vector3(0, 56, -1430),
      new Vector3(0, 96, -1320),
    ],
    false,
    'catmullrom',
    0.45,
  );
}

const referenceRail = createBroadsideRail();

// Exported canonical world anchors so environment geometry & gameplay targets align exactly.
export const ENEMY_FLAGSHIP_CENTER = new Vector3(0, 14, -1720);
export const ENEMY_FLAGSHIP_LENGTH = 340; // z from -1550 (bow) to -1890 (stern)

export const FRIENDLY_FLANK_START = referenceRail.getPointAt(railU(bar(6)));
export const FRIENDLY_FLANK_END = referenceRail.getPointAt(railU(bar(11)));
export const FRIENDLY_FLANK_MID = referenceRail.getPointAt(railU(bar(8, 2)));

export const ENEMY_BELLY_START = referenceRail.getPointAt(railU(bar(13)));
export const ENEMY_BELLY_END = referenceRail.getPointAt(railU(bar(18)));
export const ENEMY_BELLY_MID = referenceRail.getPointAt(railU(bar(15, 2)));

// Compute exact world positions for the 6 belly turrets anchored underneath the enemy warship Oblivion
// (Oblivion spans bars 13.0..16.2, z = -1115..-1440, centered at (0, 26.5, -1275))
const BELLY_TURRET_SPECS = [
  { passBar: 13.35, x: -7.0, y: 8.6, fire: false },
  { passBar: 13.90, x: 7.0, y: 8.4, fire: true },
  { passBar: 14.45, x: -7.5, y: 8.8, fire: false },
  { passBar: 15.00, x: 7.5, y: 8.5, fire: true },
  { passBar: 15.55, x: -7.0, y: 8.8, fire: false },
  { passBar: 16.10, x: 7.0, y: 8.6, fire: true },
] as const;

export const BELLY_TURRET_POSITIONS = BELLY_TURRET_SPECS.map((spec) => {
  const passTime = bar(spec.passBar);
  const frame = sampleRailFrame(referenceRail, railU(passTime));
  return {
    passTime,
    side: Math.sign(spec.x),
    fire: spec.fire,
    worldPos: frame.position
      .clone()
      .addScaledVector(frame.right, spec.x)
      .addScaledVector(frame.up, spec.y),
  };
});

// 4 Flagship Shield Generators mounted proud on outrigger pylons along Iron Sovereign's port flank
// (Aligned to camera rail pass bars 18.0..21.5 along x = -45, z = -1642..-1885)
export const SHIELD_GEN_SPECS = [
  { index: 0, passTime: bar(18.85), worldPos: new Vector3(-31.5, 13.0, -1695), fireInterval: 1.15 },
  { index: 1, passTime: bar(19.65), worldPos: new Vector3(-31.5, 16.5, -1752), fireInterval: 1.1 },
  { index: 2, passTime: bar(20.45), worldPos: new Vector3(-31.5, 14.0, -1810), fireInterval: 1.05 },
  { index: 3, passTime: bar(21.25), worldPos: new Vector3(-31.0, 18.0, -1868), fireInterval: 1.0 },
] as const;

// 3 Flagship Exposed Power Systems deep inside Iron Sovereign's open dorsal trench
// (Camera enters trench at bar 24.5 z = -1841 heading +Z through z = -1502 at bar 29.1)
export const POWER_CORE_SPECS = [
  { index: 0, isMainCore: false, passTime: bar(25.6), worldPos: new Vector3(-7.4, 20.6, -1755) },
  { index: 1, isMainCore: false, passTime: bar(26.8), worldPos: new Vector3(7.4, 20.6, -1662) },
  { index: 2, isMainCore: true, passTime: bar(28.2), worldPos: new Vector3(0, 20.8, -1565) },
] as const;

// ---- rail pacer for swarm craft ---------------------------------------------

const pacer = createRailPacer({
  curve: referenceRail,
  duration: BROADSIDE_DURATION,
  runProgress: broadsideRunProgress,
  spawnAheadUnits: 46,
  defaultLeadSeconds: 2.7,
});

// ---- spawn timeline builders ------------------------------------------------

function dartWave(
  startBar: number,
  spacingBeats: number,
  lead: number,
  specs: Array<{ fromX: number; toX: number; fromY: number; toY: number; arc?: number }>,
): BroadsideSpawnEntry[] {
  return specs.map((spec, idx) => {
    const time = BROADSIDE_TIME.bar(startBar, idx * spacingBeats);
    return {
      time,
      kind: 'dart',
      data: {
        role: 'dart',
        engagement: pacer.resolve(time, lead),
        fromX: spec.fromX,
        toX: spec.toX,
        fromY: spec.fromY,
        toY: spec.toY,
        arc: spec.arc ?? (idx % 2 === 0 ? 3.2 : -3.2),
        bankSign: Math.sign(spec.toX - spec.fromX) || 1,
      },
    };
  });
}

function weaverWave(
  startBar: number,
  spacingBeats: number,
  lead: number,
  specs: Array<{ centerX: number; centerY: number; radiusX: number; radiusY: number; startAngle: number; turns?: number }>,
): BroadsideSpawnEntry[] {
  return specs.map((spec, idx) => {
    const time = BROADSIDE_TIME.bar(startBar, idx * spacingBeats);
    return {
      time,
      kind: 'weaver',
      data: {
        role: 'weaver',
        engagement: pacer.resolve(time, lead),
        centerX: spec.centerX,
        centerY: spec.centerY,
        radiusX: spec.radiusX,
        radiusY: spec.radiusY,
        startAngle: spec.startAngle,
        turns: spec.turns ?? 1.25,
      },
    };
  });
}

function bomberEntry(
  startBar: number,
  beat: number,
  lead: number,
  offsetX: number,
  offsetY: number,
  driftX: number,
  fireAt = 1.25,
): BroadsideSpawnEntry {
  const time = BROADSIDE_TIME.bar(startBar, beat);
  return {
    time,
    kind: 'bomber',
    hitPoints: 2,
    data: {
      role: 'bomber',
      engagement: pacer.resolve(time, lead),
      offsetX,
      offsetY,
      driftX,
      fireAt,
    },
  };
}

function buildSpawnTimeline(): BroadsideSpawnEntry[] {
  const entries: BroadsideSpawnEntry[] = [
    // ---- ACT I: Catapult Launch & Through the Gaps (bars 0..6) ----
    // Burst out off the deck into the first carrier vanguard (wide viewport sweep!)
    ...dartWave(1, 0.5, 3.0, [
      { fromX: -16, toX: 13, fromY: 8.5, toY: -4.5, arc: 3.0 },
      { fromX: 16, toX: -13, fromY: -7.5, toY: 8.0, arc: -3.0 },
      { fromX: -15, toX: 12, fromY: -8.0, toY: 7.0, arc: 3.5 },
      { fromX: 15, toX: -12, fromY: 8.5, toY: -7.5, arc: -3.5 },
    ]),

    // Weavers corkscrewing wide through the crossfire gap
    ...weaverWave(2.4, 0.65, 3.2, [
      { centerX: -9.0, centerY: 4.5, radiusX: 7.5, radiusY: 5.2, startAngle: 0.4, turns: 1.15 },
      { centerX: 9.5, centerY: -4.0, radiusX: 7.5, radiusY: 5.2, startAngle: 2.6, turns: -1.15 },
      { centerX: -7.5, centerY: -5.0, radiusX: 8.0, radiusY: 5.5, startAngle: 4.2, turns: 1.25 },
    ]),

    // Heavy bombers & escort darts across the corkscrew roll (bars 3.75..5.5)
    bomberEntry(3, 3.0, 3.6, -12.5, 6.8, 3.5, 1.35),
    bomberEntry(4, 1.0, 3.6, 12.5, -6.5, -3.5, 1.45),
    ...dartWave(4.1, 0.5, 2.9, [
      { fromX: 15, toX: -13, fromY: 8.0, toY: 4.5, arc: -2.4 },
      { fromX: -15, toX: 13, fromY: -7.5, toY: -4.5, arc: 2.4 },
      { fromX: 14, toX: -11, fromY: -8.0, toY: 7.5, arc: 3.0 },
    ]),
    ...weaverWave(5.2, 0.5, 2.9, [
      { centerX: 9.5, centerY: 5.0, radiusX: 6.5, radiusY: 4.8, startAngle: 0.8, turns: 1.1 },
      { centerX: -9.5, centerY: -5.0, radiusX: 6.5, radiusY: 4.8, startAngle: 3.9, turns: -1.1 },
    ]),

    // ---- ACT II: Friendly Cruiser Broadside Flank Run (bars 6..11) ----
    // Swarm raiders weaving wide across starboard & low under the cyan broadsides
    ...dartWave(6.1, 0.45, 3.0, [
      { fromX: 16, toX: -9, fromY: -8.0, toY: 4.5, arc: 2.8 },
      { fromX: 15, toX: -8, fromY: 7.0, toY: -7.0, arc: -2.8 },
      { fromX: -8, toX: 15, fromY: -7.5, toY: 6.5, arc: 2.8 },
      { fromX: 16, toX: -7, fromY: 5.5, toY: -8.0, arc: -3.0 },
      { fromX: -7, toX: 16, fromY: 7.5, toY: -5.0, arc: 2.4 },
    ]),

    // Heavy raid pair with weaver escorts on bars 7.6..9.0
    bomberEntry(7, 2.5, 3.6, 12.5, 6.2, -3.5, 1.3),
    bomberEntry(8, 0.5, 3.6, -9.5, -7.2, 4.5, 1.4),
    ...weaverWave(7.8, 0.6, 3.1, [
      { centerX: 10.0, centerY: -4.5, radiusX: 6.5, radiusY: 5.0, startAngle: 1.0, turns: -1.2 },
      { centerX: -7.0, centerY: -5.0, radiusX: 6.5, radiusY: 4.8, startAngle: 3.8, turns: 1.2 },
      { centerX: 9.5, centerY: 5.8, radiusX: 6.8, radiusY: 4.6, startAngle: 5.1, turns: -1.25 },
    ]),

    // 6-target broadside climax sweep on bars 9.2..10.4
    ...dartWave(9.2, 0.35, 3.0, [
      { fromX: -9, toX: 14, fromY: 7.8, toY: 5.5, arc: 2.0 },
      { fromX: 16, toX: -8, fromY: 6.0, toY: 7.5, arc: -2.0 },
      { fromX: -9, toX: 15, fromY: -7.5, toY: -5.0, arc: 2.2 },
      { fromX: 15, toX: -8, fromY: -6.0, toY: -7.8, arc: -2.2 },
    ]),
    ...weaverWave(9.7, 0.5, 2.9, [
      { centerX: 10.5, centerY: 4.5, radiusX: 5.8, radiusY: 4.6, startAngle: 0.2, turns: 1.1 },
      { centerX: 9.0, centerY: -5.5, radiusX: 5.8, radiusY: 4.6, startAngle: 3.3, turns: -1.1 },
    ]),

    // ---- ACT IIIa: Eye of the Battle (bars 11..13) ----
    // Sparse, wide, lyrical scout arcs across the orchestral hush
    ...dartWave(11.15, 0.9, 3.3, [
      { fromX: -15, toX: 14, fromY: 8.0, toY: -6.0, arc: 3.6 },
      { fromX: 15, toX: -14, fromY: -7.0, toY: 7.8, arc: -3.6 },
    ]),
    ...weaverWave(11.85, 0.95, 3.3, [
      { centerX: -9.5, centerY: 4.5, radiusX: 7.0, radiusY: 4.8, startAngle: 0.5, turns: 1.0 },
      { centerX: 9.5, centerY: -4.5, radiusX: 7.0, radiusY: 4.8, startAngle: 3.6, turns: -1.0 },
    ]),

    // ---- ACT IIIb: Enemy Warship Belly Run (bars 13..18) ----
    // 6 hull-mounted underside turrets raked along the enemy dreadnought's belly
    ...BELLY_TURRET_POSITIONS.map((spec): BroadsideSpawnEntry => ({
      time: Math.max(bar(12, 3), spec.passTime - 2.6),
      kind: 'turret',
      hitPoints: 1,
      lockable: false,
      data: {
        role: 'turret',
        worldPos: spec.worldPos,
        passTime: spec.passTime,
        fireAt: spec.fire ? 1.15 : undefined,
        side: spec.side,
      },
    })),
    // Ventral hangar fighters dropping out wide beneath the warship's belly
    ...dartWave(13.8, 0.65, 2.8, [
      { fromX: -14, toX: 12, fromY: -7.5, toY: -4.5, arc: -2.2 },
      { fromX: 14, toX: -12, fromY: -6.5, toY: -7.5, arc: 2.2 },
      { fromX: -13, toX: 13, fromY: -5.5, toY: -8.0, arc: -2.0 },
    ]),
    ...weaverWave(15.6, 0.65, 2.9, [
      { centerX: -10.0, centerY: -5.5, radiusX: 5.8, radiusY: 3.8, startAngle: 0.7, turns: 1.15 },
      { centerX: 10.0, centerY: -5.5, radiusX: 5.8, radiusY: 3.8, startAngle: 3.8, turns: -1.15 },
      { centerX: -8.5, centerY: -7.0, radiusX: 7.5, radiusY: 3.2, startAngle: 1.9, turns: 1.0 },
    ]),

    // ---- ACT IV: Enemy Flagship Phase 1 - Close-Range Shield Pass (bars 18..21.5) ----
    ...SHIELD_GEN_SPECS.map((spec): BroadsideSpawnEntry => ({
      time: Math.max(bar(17, 3.6), spec.passTime - 2.4),
      kind: 'shieldGen',
      hitPoints: 2,
      lockable: false,
      data: {
        role: 'shieldGen',
        index: spec.index,
        worldPos: spec.worldPos,
        passTime: spec.passTime,
        fireInterval: spec.fireInterval,
      },
    })),
    // Flanking interceptors off the port (left) edge to balance the right-side hull pass
    ...dartWave(18.5, 0.9, 2.7, [
      { fromX: -15, toX: -7, fromY: 8.0, toY: -7.0, arc: -2.4 },
      { fromX: -14, toX: -6, fromY: -7.5, toY: 7.5, arc: 2.4 },
      { fromX: -15, toX: -8, fromY: 6.5, toY: -7.5, arc: -2.6 },
    ]),

    // ---- ACT V: Turnaround & Escort Scramble (bars 21.5..24.5) ----
    // Shield falls; escort fighters pour out as the rail banks 180 deg for Pass 2
    ...dartWave(21.65, 0.35, 2.6, [
      { fromX: -14, toX: 12, fromY: 8.0, toY: -6.5, arc: 2.6 },
      { fromX: 14, toX: -12, fromY: -7.5, toY: 7.5, arc: -2.6 },
      { fromX: -13, toX: 13, fromY: -8.0, toY: 6.5, arc: 2.4 },
      { fromX: 13, toX: -13, fromY: 8.5, toY: -7.0, arc: -2.4 },
    ]),
    bomberEntry(22, 2.5, 3.0, -10.5, 9.2, 3.5, 0.65),
    bomberEntry(23, 0.5, 3.0, 10.5, 8.2, -3.5, 1.35),
    ...weaverWave(22.8, 0.5, 2.6, [
      { centerX: 9.0, centerY: 6.5, radiusX: 6.2, radiusY: 3.8, startAngle: 0.4, turns: 1.15 },
      { centerX: -9.0, centerY: 4.5, radiusX: 6.2, radiusY: 3.8, startAngle: 3.5, turns: -1.15 },
    ]),

    // ---- ACT VI: Enemy Flagship Phase 2 - Trench Dive (bars 24.5..28.5) ----
    // Two trench-rim escort darts as you pitch into the trench mouth
    ...dartWave(24.4, 0.5, 2.4, [
      { fromX: -12.0, toX: 10.5, fromY: 7.5, toY: 4.0, arc: 1.8 },
      { fromX: 12.0, toX: -10.5, fromY: 7.0, toY: 3.5, arc: -1.8 },
    ]),
    // Three exposed power systems inside Iron Sovereign's dorsal trench
    ...POWER_CORE_SPECS.map((spec): BroadsideSpawnEntry => ({
      time: Math.max(bar(24, 1), spec.passTime - 2.9),
      kind: 'powerCore',
      hitPoints: spec.isMainCore ? undefined : 2,
      hitStages: spec.isMainCore ? [2, 2] : undefined,
      lockable: false,
      data: {
        role: 'powerCore',
        index: spec.index,
        isMainCore: spec.isMainCore,
        worldPos: spec.worldPos,
        passTime: spec.passTime,
      },
    })),
  ];

  return entries.sort((a, b) => a.time - b.time);
}

// ---- hostile bolt helper ----------------------------------------------------

function launchHostileBolt(
  context: BroadsideEnemyUpdate,
  origin: Vector3,
  spreadX = 0,
  spreadY = 0,
) {
  const aim = hostileShotAimPoint(context.camera, origin, 3.8);
  const toAim = aim.sub(origin);
  if (toAim.lengthSq() < 16) return;
  const dir = toAim.normalize();
  dir.x += spreadX * 0.025;
  dir.y += spreadY * 0.025;
  dir.normalize();

  context.spawnEnemy({
    time: context.runTime,
    kind: 'pdBolt',
    hitPoints: 1,
    countsTowardTotal: false,
    data: {
      role: 'pdBolt',
      position: origin.clone(),
      velocity: dir.multiplyScalar(14),
      lastAge: 0,
      impact: {},
    },
  });
}

// ---- enemy update motion ----------------------------------------------------

const MISS_GRACE = 0.22;
const tempVec = new Vector3();
const tempForward = new Vector3();
const tempOffset = new Vector3();

function updateBroadsideEnemy(context: BroadsideEnemyUpdate): boolean | void {
  const { enemy, runTime, age, curve, camera } = context;
  const data = enemy.entry.data;

  // If the enemy flagship has already blown, let non-core survivors scatter cleanly
  if (battleState.flagshipDestroyed && data.role !== 'powerCore') {
    return true;
  }

  if (data.role === 'dart') {
    const sample = pacer.sample(enemy.spawnTime, runTime, data.engagement);
    const t = MathUtils.clamp(age / Math.max(0.1, sample.windowSeconds), 0, 1.2);
    const ease = MathUtils.smoothstep(Math.min(1, t), 0, 1);
    const x = MathUtils.lerp(data.fromX, data.toX, ease);
    const y = MathUtils.lerp(data.fromY, data.toY, ease) + Math.sin(ease * Math.PI) * data.arc;
    tempOffset.set(x, y, 0);
    enemy.mesh.position.copy(offsetFromRail(curve, sample.anchorU, tempOffset));

    const frame = sampleRailFrame(curve, sample.anchorU);
    const lookTarget = enemy.mesh.position
      .clone()
      .addScaledVector(frame.tangent, -14)
      .addScaledVector(frame.right, (data.toX - data.fromX) * 0.35);
    enemy.mesh.lookAt(lookTarget);
    enemy.mesh.rotateZ(data.bankSign * (0.65 + Math.sin(age * 4) * 0.18));

    return runTime > sample.passTime + MISS_GRACE;
  }

  if (data.role === 'weaver') {
    const sample = pacer.sample(enemy.spawnTime, runTime, data.engagement);
    const t = MathUtils.clamp(age / Math.max(0.1, sample.windowSeconds), 0, 1.2);
    const angle = data.startAngle + t * Math.PI * 2 * data.turns;
    const x = data.centerX + Math.cos(angle) * data.radiusX;
    const y = data.centerY + Math.sin(angle) * data.radiusY;
    tempOffset.set(x, y, 0);
    enemy.mesh.position.copy(offsetFromRail(curve, sample.anchorU, tempOffset));

    const frame = sampleRailFrame(curve, sample.anchorU);
    enemy.mesh.lookAt(enemy.mesh.position.clone().addScaledVector(frame.tangent, -12));
    enemy.mesh.rotateZ(angle * 1.4);

    return runTime > sample.passTime + MISS_GRACE;
  }

  if (data.role === 'bomber') {
    const sample = pacer.sample(enemy.spawnTime, runTime, data.engagement);
    const t = MathUtils.clamp(age / Math.max(0.1, sample.windowSeconds), 0, 1.2);
    const x = data.offsetX + Math.sin(t * Math.PI * 0.85) * data.driftX;
    const y = data.offsetY + Math.cos(t * Math.PI) * 1.6;
    tempOffset.set(x, y, 0);
    enemy.mesh.position.copy(offsetFromRail(curve, sample.anchorU, tempOffset));

    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(Math.sin(age * 2.2) * 0.18);

    const state = context.enemyState(() => ({ fired: false }));
    if (!state.fired && age >= data.fireAt && sample.distanceAheadUnits > 12 && sample.distanceAheadUnits < 42) {
      state.fired = true;
      launchHostileBolt(context, enemy.mesh.position, Math.sign(x) * 0.5, 0);
    }

    return runTime > sample.passTime + MISS_GRACE;
  }

  if (data.role === 'turret') {
    enemy.mesh.position.copy(data.worldPos);
    enemy.mesh.lookAt(camera.position);

    camera.getWorldDirection(tempForward);
    tempVec.copy(data.worldPos).sub(camera.position);
    const ahead = tempVec.dot(tempForward);
    const dist = tempVec.length();

    // Enter lockable weapon range inside 72m for a crisp close-range strafe
    enemy.entry.lockable = ahead > 3.5 && dist <= 72;

    const state = context.enemyState(() => ({ fired: false }));
    if (data.fireAt !== undefined && !state.fired && ahead > 18 && dist <= 60) {
      state.fired = true;
      launchHostileBolt(context, data.worldPos, data.side * 0.2, -0.15);
    }

    return runTime > data.passTime + 0.6;
  }

  if (data.role === 'shieldGen') {
    enemy.mesh.position.copy(data.worldPos);
    // Orient generator outward toward the player's port flight lane (-X)
    enemy.mesh.rotation.set(0, -Math.PI * 0.5, Math.sin(age * 2.4 + data.index) * 0.04);

    camera.getWorldDirection(tempForward);
    tempVec.copy(data.worldPos).sub(camera.position);
    const ahead = tempVec.dot(tempForward);
    const dist = tempVec.length();

    enemy.entry.lockable = ahead > 4 && dist <= 88;

    const state = context.enemyState(() => ({ lastFire: 0.2 + data.index * 0.12 }));
    if (ahead > 20 && dist <= 72 && age - state.lastFire >= data.fireInterval) {
      state.lastFire = age;
      launchHostileBolt(
        context,
        data.worldPos.clone().add(new Vector3(-3.5, (data.index % 2 === 0 ? 1 : -1) * 1.2, 0)),
        -0.15,
        (data.index % 2 === 0 ? 0.15 : -0.15),
      );
    }

    return runTime > data.passTime + 0.95;
  }

  if (data.role === 'powerCore') {
    enemy.mesh.position.copy(data.worldPos);
    enemy.mesh.rotation.y = age * (data.isMainCore ? 1.5 : 1.1) + data.index;
    enemy.mesh.rotation.x = Math.sin(age * 1.7 + data.index) * 0.22;

    camera.getWorldDirection(tempForward);
    tempVec.copy(data.worldPos).sub(camera.position);
    const ahead = tempVec.dot(tempForward);
    const dist = tempVec.length();

    // Enter lockable range as you dive into the dorsal trench
    enemy.entry.lockable = ahead > 3.5 && dist <= 105 && runTime >= bar(24, 0);

    return runTime > data.passTime + 1.15;
  }

  if (data.role === 'pdBolt') {
    const dt = Math.min(0.05, Math.max(0.001, age - data.lastAge));
    data.lastAge = age;

    // Pace a fraction of camera forward motion so incoming bolts remain readable
    // and reliably converge onto the cockpit centerline at high fighter speeds.
    if (data.lastCamPos) {
      tempVec.copy(camera.position).sub(data.lastCamPos);
      if (data.impact.impactAt === undefined) {
        data.position.addScaledVector(tempVec, 0.68);
      }
      data.lastCamPos.copy(camera.position);
    } else {
      data.lastCamPos = camera.position.clone();
    }

    const impact = updateHostileShotImpact({
      age,
      camera,
      position: data.position,
      velocity: data.velocity,
      state: data.impact,
      config: {
        hitDistance: 3.4,
        impactBrake: 0.4,
        damageDistance: 0.85,
      },
    });

    if (impact.phase === 'approach') {
      const target = hostileShotAimPoint(camera, data.position, 3.4);
      steerHomingShot(data.position, data.velocity, target, age, dt, {
        baseSpeed: 8.5,
        maxSpeed: 18,
        accel: 5.5,
        turnRate: 6.2,
      });
    } else if (impact.damaged) {
      context.damagePlayer(1);
      return true;
    }

    enemy.mesh.position.copy(data.position);
    enemy.mesh.lookAt(camera.position);
    enemy.mesh.rotateZ(age * 6.5);

    if (age > 4.8 || shotBehindCamera(camera, data.position, 2.5)) return true;
    return false;
  }

  return false;
}

// ---- gameplay factory -------------------------------------------------------

export function createBroadsideGameplay(bus: EventBus): LockOnRunnerLevel<BroadsideEnemyKind, BroadsideSpawnData> {
  const spawnTimeline = buildSpawnTimeline();

  const activeKinds = new Map<number, { kind: BroadsideEnemyKind; dataIndex?: number }>();
  let latestRunTime = 0;

  bus.on('runstart', () => {
    resetBattleState();
    activeKinds.clear();
    latestRunTime = 0;
  });

  bus.on('spawn', ({ enemyId, kind }) => {
    activeKinds.set(enemyId, { kind: kind as BroadsideEnemyKind });
    if (kind === 'shieldGen' && !battleState.bossSummoned) {
      battleState.bossSummoned = true;
      bus.emit('bossphase', { phase: 'summoned' });
    }
  });

  bus.on('kill', ({ enemyId }) => {
    const info = activeKinds.get(enemyId);
    if (!info) return;
    activeKinds.delete(enemyId);

    if (info.kind === 'turret') {
      battleState.turretsDestroyed += 1;
    } else if (info.kind === 'pdBolt') {
      battleState.boltsIntercepted += 1;
    } else if (info.kind === 'shieldGen') {
      battleState.shieldsDestroyed += 1;
      if (battleState.shieldsDestroyed >= battleState.shieldsTotal && !battleState.shieldsDown) {
        battleState.shieldsDown = true;
        battleState.shieldsDownAt = latestRunTime;
        bus.emit('bossphase', { phase: 'exposed' });
      }
    } else if (info.kind === 'powerCore') {
      battleState.coresDestroyed += 1;
      if (battleState.coresDestroyed >= battleState.coresTotal && !battleState.flagshipDestroyed) {
        battleState.flagshipDestroyed = true;
        battleState.flagshipDestroyedAt = latestRunTime;
        bus.emit('bossphase', { phase: 'destroyed' });
      }
    }
  });

  bus.on('miss', ({ enemyId }) => {
    const info = activeKinds.get(enemyId);
    if (!info) return;
    activeKinds.delete(enemyId);
    // If the shield pass finishes even with a missed generator, shields overload/drop for Pass 2
    if (info.kind === 'shieldGen' && !battleState.shieldsDown) {
      let remaining = 0;
      for (const entry of activeKinds.values()) {
        if (entry.kind === 'shieldGen') remaining += 1;
      }
      if (remaining === 0 && latestRunTime >= bar(22)) {
        battleState.shieldsDown = true;
        battleState.shieldsDownAt = latestRunTime;
        bus.emit('bossphase', { phase: 'exposed' });
      }
    }
  });

  return {
    duration: BROADSIDE_DURATION,
    bpm: BROADSIDE_BPM,
    playerHealth: BROADSIDE_PLAYER_HEALTH,
    startWord: 'LAUNCH',
    replayWord: 'SORTIE',
    lockRadiusNdc: 0.14,
    timing: {
      shotDelay: {
        maxGridSeconds: 0.14,
      },
    },
    createRail: createBroadsideRail,
    easeRunProgress: broadsideRunProgress,
    spawnTimeline,
    updateEnemy(context) {
      latestRunTime = context.runTime;
      const data = context.enemy.entry.data;
      if (data.role === 'shieldGen' || data.role === 'powerCore') {
        const info = activeKinds.get(context.enemy.id);
        if (info) info.dataIndex = data.index;
      }
      return updateBroadsideEnemy(context);
    },
    scoreForHit(volleySize, enemy) {
      if (enemy.kind === 'powerCore') return 250 + volleySize * 40;
      if (enemy.kind === 'shieldGen') return 200 + volleySize * 30;
      return 100 + volleySize * 20;
    },
    scoreForKill(volleySize, enemy) {
      const mult = Math.min(6, Math.max(1, volleySize));
      switch (enemy.kind) {
        case 'powerCore':
          return (enemy.entry.data.role === 'powerCore' && enemy.entry.data.isMainCore ? 2400 : 1200) * mult;
        case 'shieldGen':
          return 900 * mult;
        case 'turret':
          return 450 * mult;
        case 'bomber':
          return 500 * mult;
        case 'pdBolt':
          return 250 * mult;
        case 'weaver':
          return 300 * mult;
        case 'dart':
        default:
          return 220 * mult;
      }
    },
    scoreForVolley(results) {
      let kills = 0;
      for (const r of results) {
        if (r.killed) {
          kills += 1;
          const data = r.enemy.entry.data;
          if (data.role === 'shieldGen') battleState.destroyedShieldIndices.add(data.index);
          if (data.role === 'powerCore') battleState.destroyedCoreIndices.add(data.index);
        }
      }
      if (results.length >= 6 && kills >= 5) {
        battleState.fullBroadsides += 1;
        return 1800; // FULL BROADSIDE volley bonus
      }
      return 0;
    },
    rankForRun(score, kills, totalEnemies) {
      const ratio = totalEnemies > 0 ? kills / totalEnemies : 0;
      if (battleState.flagshipDestroyed && ratio >= 0.88 && score >= 36000) return 'S';
      if (battleState.flagshipDestroyed && ratio >= 0.72) return 'A';
      if (battleState.flagshipDestroyed || ratio >= 0.55) return 'B';
      if (ratio >= 0.35) return 'C';
      return 'D';
    },
    detailsForRun() {
      const lines = [
        battleState.flagshipDestroyed
          ? 'ENEMY FLAGSHIP DESTROYED — FLEET SCATTERED'
          : `ENEMY FLAGSHIP SURVIVED (${battleState.coresDestroyed}/${battleState.coresTotal} CORES)`,
        `SHIELDS ${battleState.shieldsDestroyed}/${battleState.shieldsTotal} · BELLY TURRETS ${battleState.turretsDestroyed}/6`,
        `POINT DEFENSE INTERCEPTED ${battleState.boltsIntercepted} · FULL BROADSIDES ${battleState.fullBroadsides}`,
      ];
      return lines;
    },
  };
}
