import { createMusicTime } from '../../engine/music-time';
import type { ScoreSection } from '../../engine/score';

export const TINKER_BALL_BPM = 128;
export const TINKER_BALL_STEPS_PER_BAR = 16;
export const TINKER_BALL_BARS = 32; // 32 bars at 128 BPM = exactly 60.0s

export const TINKER_BALL_TIME = createMusicTime(TINKER_BALL_BPM, {
  beatsPerBar: 4,
  stepsPerBar: TINKER_BALL_STEPS_PER_BAR,
});

export const TINKER_BALL_DURATION = TINKER_BALL_TIME.bar(TINKER_BALL_BARS); // 60.0s

export type TinkerSectionIndex = 0 | 1 | 2 | 3 | 4;

export const TINKER_SCORE_SECTIONS: readonly ScoreSection<TinkerSectionIndex>[] = [
  { index: 0, fromBar: 0 }, // Marble scale — buttons, pins, beads, paperclips
  { index: 1, fromBar: 8, crossfadeBars: 1 }, // Tennis-ball scale — spools, erasers, paint pots, blocks
  { index: 2, fromBar: 16, crossfadeBars: 1 }, // Melon scale — rulers, jars, cardboard structures
  { index: 3, fromBar: 22 }, // Boss — Central Glue Spill
  { index: 4, fromBar: 30, crossfadeBars: 0.5 }, // Spotless table victory coast
];

export const TINKER_RUN_SECTIONS = [
  { name: 'marble-hop', fromBar: 0, label: 'MARBLE SCALE' },
  { name: 'bench-stride', fromBar: 8, label: 'TENNIS-BALL SCALE' },
  { name: 'melon-sweep', fromBar: 16, label: 'MELON SCALE' },
  { name: 'glue-spill', fromBar: 22, label: 'CENTRAL GLUE SPILL' },
  { name: 'spotless-coast', fromBar: 30, label: 'SPOTLESS TABLE' },
] as const;

export const TINKER_MARKERS = TINKER_BALL_TIME.markers({
  marble: 0,
  firstStride: 4,
  tennis: 8,
  benchChorus: 12,
  melon: 16,
  bossEntrance: 22,
  heartExpose: [26, 2],
  spillSmash: 29,
  spotlessCoast: 30,
});
