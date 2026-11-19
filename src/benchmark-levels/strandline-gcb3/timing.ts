import { createMusicTime } from '../../engine/music-time';
import type { ScoreSection } from '../../engine/score';

// Authoritative tempo and structural timeline for Strandline.
// 96 BPM, 4 beats/bar => 2.5 seconds per bar => 24 bars = 60.0 seconds exact.
export const STRANDLINE_BPM = 96;
export const STRANDLINE_STEPS_PER_BAR = 16;
export const STRANDLINE_TIME = createMusicTime(STRANDLINE_BPM, {
  stepsPerBar: STRANDLINE_STEPS_PER_BAR,
});

export const STRANDLINE_BARS = {
  /** Act 1: deep in the trailing dim strands, slow aquatic pulse. */
  dimStrands: 0,
  /** Act 2: rail swings wide outward; bell fills the view like a green moon. */
  wideSwing: 4,
  /** Mid-swing peak open-water view of the colossal bell. */
  greenMoon: 6,
  /** Act 3: rail banks sharply and dives back into the upper strand forest. */
  diveBack: 8,
  /** High-energy climb through glowing oral arms toward the bell underside. */
  awakening: 11,
  /** Act 4: emerge beneath the crown; Parent Organism + 3-tier violet webbing. */
  crownBoss: 14,
  /** Act 5: serene resolution / grand camera pullback window. */
  finale: 21,
  /** Exact run end: 24 bars = 60.0 seconds. */
  end: 24,
} as const;

export const STRANDLINE_DURATION = STRANDLINE_TIME.bar(STRANDLINE_BARS.end);

export type StrandlineSectionIndex = 0 | 1 | 2 | 3 | 4;

export const STRANDLINE_SCORE_SECTIONS: readonly ScoreSection<StrandlineSectionIndex>[] = [
  { index: 0, fromBar: STRANDLINE_BARS.dimStrands },
  { index: 1, fromBar: STRANDLINE_BARS.wideSwing, crossfadeBars: 1 },
  { index: 2, fromBar: STRANDLINE_BARS.diveBack, crossfadeBars: 1 },
  { index: 3, fromBar: STRANDLINE_BARS.crownBoss, crossfadeBars: 0 },
  { index: 4, fromBar: STRANDLINE_BARS.finale, crossfadeBars: 0 },
];

export const STRANDLINE_MARKERS: Record<string, number> = {
  dimStrands: STRANDLINE_TIME.bar(STRANDLINE_BARS.dimStrands),
  wideSwing: STRANDLINE_TIME.bar(STRANDLINE_BARS.wideSwing),
  greenMoon: STRANDLINE_TIME.bar(STRANDLINE_BARS.greenMoon),
  diveBack: STRANDLINE_TIME.bar(STRANDLINE_BARS.diveBack),
  awakening: STRANDLINE_TIME.bar(STRANDLINE_BARS.awakening),
  crownBoss: STRANDLINE_TIME.bar(STRANDLINE_BARS.crownBoss),
  finale: STRANDLINE_TIME.bar(STRANDLINE_BARS.finale),
};

export const STRANDLINE_SECTIONS = [
  { name: 'dim-strands', fromBar: STRANDLINE_BARS.dimStrands },
  { name: 'wide-swing', fromBar: STRANDLINE_BARS.wideSwing },
  { name: 'dive-back', fromBar: STRANDLINE_BARS.diveBack },
  { name: 'awakening', fromBar: STRANDLINE_BARS.awakening },
  { name: 'crown-boss', fromBar: STRANDLINE_BARS.crownBoss },
  { name: 'finale', fromBar: STRANDLINE_BARS.finale },
] as const;
