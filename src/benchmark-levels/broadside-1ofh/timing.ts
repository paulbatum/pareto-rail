import { createMusicTime } from '../../engine/music-time';

export const BROADSIDE_BPM = 128;
export const BROADSIDE_STEPS_PER_BAR = 16;
export const BROADSIDE_BARS = 32;
export const BROADSIDE_TIME = createMusicTime(BROADSIDE_BPM, {
  beatsPerBar: 4,
  stepsPerBar: BROADSIDE_STEPS_PER_BAR,
});

// 32 bars at 128 BPM = exactly 60.0 seconds.
export const BROADSIDE_DURATION = BROADSIDE_TIME.bar(BROADSIDE_BARS);

export const BROADSIDE_MARKERS = BROADSIDE_TIME.markers({
  launch: 0,
  gaps: [1, 2],
  corkscrew: [3, 2],
  broadside: 6,
  eye: 11,
  belly: 13,
  shieldPass: 18,
  turnaround: 21.5,
  trenchDive: 24.5,
  victory: 28,
});

export type BroadsideSectionIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const BROADSIDE_SCORE_SECTIONS = [
  { index: 0 as const, fromBar: 0 },
  { index: 1 as const, fromBar: 6, crossfadeBars: 1 },
  { index: 2 as const, fromBar: 11 },
  { index: 3 as const, fromBar: 13 },
  { index: 4 as const, fromBar: 18 },
  { index: 5 as const, fromBar: 22 },
  { index: 6 as const, fromBar: 28 },
];

export const BROADSIDE_RUN_SECTIONS = [
  { name: 'launch', fromBar: 0 },
  { name: 'broadside', fromBar: 6 },
  { name: 'eye', fromBar: 11 },
  { name: 'belly', fromBar: 13 },
  { name: 'shieldPass', fromBar: 18 },
  { name: 'turnaround', fromBar: 22 },
  { name: 'trenchDive', fromBar: 25 },
  { name: 'victory', fromBar: 28 },
] as const;
