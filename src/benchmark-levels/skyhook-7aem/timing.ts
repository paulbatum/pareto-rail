import { createMusicTime } from '../../engine/music-time';

export const SKYHOOK_BPM = 128;
export const SKYHOOK_STEPS_PER_BAR = 16;
export const SKYHOOK_TIME = createMusicTime(SKYHOOK_BPM, { stepsPerBar: SKYHOOK_STEPS_PER_BAR });
export const SKYHOOK_BAR = SKYHOOK_TIME.barSeconds; // 1.875s per bar

// 32 bars at 128 BPM = exactly 60.0 seconds.
export const SKYHOOK_BARS = {
  troposphere: 0,
  squall: 4,
  cloudBreak: 8,
  stratosphere: 10,
  mesosphere: 16,
  boss: 20,
  docking: 28,
  end: 32,
} as const;

export const SKYHOOK_MARKERS = SKYHOOK_TIME.markers({
  troposphere: SKYHOOK_BARS.troposphere,
  squall: SKYHOOK_BARS.squall,
  cloudBreak: SKYHOOK_BARS.cloudBreak,
  stratosphere: SKYHOOK_BARS.stratosphere,
  mesosphere: SKYHOOK_BARS.mesosphere,
  boss: SKYHOOK_BARS.boss,
  docking: SKYHOOK_BARS.docking,
  end: SKYHOOK_BARS.end,
});

export const SKYHOOK_DURATION = SKYHOOK_MARKERS.end; // 60.0s
export const CLOUD_BREAK_TIME = SKYHOOK_MARKERS.cloudBreak; // 15.0s
export const STRATOSPHERE_TIME = SKYHOOK_MARKERS.stratosphere; // 18.75s
export const MESOSPHERE_TIME = SKYHOOK_MARKERS.mesosphere; // 30.0s
export const BOSS_TIME = SKYHOOK_MARKERS.boss; // 37.5s
export const DOCKING_TIME = SKYHOOK_MARKERS.docking; // 52.5s

export type SkyhookSectionIndex = 0 | 1 | 2 | 3 | 4;

export const SKYHOOK_SCORE_SECTIONS = [
  { index: 0 as SkyhookSectionIndex, fromBar: SKYHOOK_BARS.troposphere },
  { index: 1 as SkyhookSectionIndex, fromBar: SKYHOOK_BARS.cloudBreak, crossfadeBars: 2 },
  { index: 2 as SkyhookSectionIndex, fromBar: SKYHOOK_BARS.mesosphere, crossfadeBars: 2 },
  { index: 3 as SkyhookSectionIndex, fromBar: SKYHOOK_BARS.boss, crossfadeBars: 1 },
  { index: 4 as SkyhookSectionIndex, fromBar: SKYHOOK_BARS.docking, crossfadeBars: 2 },
] as const;

export const SKYHOOK_RUN_SECTIONS = [
  { name: 'troposphere', fromBar: SKYHOOK_BARS.troposphere, toBar: SKYHOOK_BARS.cloudBreak },
  { name: 'cloud-break', fromBar: SKYHOOK_BARS.cloudBreak, toBar: SKYHOOK_BARS.stratosphere },
  { name: 'stratosphere', fromBar: SKYHOOK_BARS.stratosphere, toBar: SKYHOOK_BARS.mesosphere },
  { name: 'mesosphere', fromBar: SKYHOOK_BARS.mesosphere, toBar: SKYHOOK_BARS.boss },
  { name: 'boss', fromBar: SKYHOOK_BARS.boss, toBar: SKYHOOK_BARS.docking },
  { name: 'docking', fromBar: SKYHOOK_BARS.docking, toBar: SKYHOOK_BARS.end },
] as const;

export const bar = SKYHOOK_TIME.bar;
