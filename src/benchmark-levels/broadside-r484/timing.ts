import { createMusicTime } from '../../engine/music-time';

// Broadside rides a 152 BPM grid: one bar = 240/152 s, 38 bars = exactly the
// 60-second sortie. Every set piece is a bar line first and a place second:
// the catapult fires on bar 1, the battle opens on bar 3, the friendly
// broadside lights off across bars 11–14, the carrier's belly is bars 15–18,
// the eye of the battle falls silent at bar 19 (the 30-second mark), and the
// enemy flagship owns everything from bar 22 to the bar-36 deadline.
export const BROADSIDE_BPM = 152;
export const BROADSIDE_STEPS_PER_BAR = 16;
export const BROADSIDE_TIME = createMusicTime(BROADSIDE_BPM, { stepsPerBar: BROADSIDE_STEPS_PER_BAR });
export const BROADSIDE_BAR = BROADSIDE_TIME.barSeconds;
export const BROADSIDE_BEAT = BROADSIDE_TIME.beatSeconds;

export const BROADSIDE_BARS = {
  launch: 0,
  catapult: 1,
  gaps: 3,
  crossfire: 7,
  flank: 11,
  belly: 15,
  eye: 19,
  flagship: 22,
  escorts: 28,
  trench: 31,
  cores: 33,
  finale: 36,
  end: 38,
} as const;

export const BROADSIDE_MARKERS = BROADSIDE_TIME.markers({
  launch: BROADSIDE_BARS.launch,
  catapult: BROADSIDE_BARS.catapult,
  gaps: BROADSIDE_BARS.gaps,
  crossfire: BROADSIDE_BARS.crossfire,
  flank: BROADSIDE_BARS.flank,
  belly: BROADSIDE_BARS.belly,
  eye: BROADSIDE_BARS.eye,
  flagship: BROADSIDE_BARS.flagship,
  escorts: BROADSIDE_BARS.escorts,
  trench: BROADSIDE_BARS.trench,
  cores: BROADSIDE_BARS.cores,
  finale: BROADSIDE_BARS.finale,
  end: BROADSIDE_BARS.end,
});

export const BROADSIDE_DURATION = BROADSIDE_MARKERS.end;
export const CATAPULT_TIME = BROADSIDE_MARKERS.catapult;
export const GAPS_TIME = BROADSIDE_MARKERS.gaps;
export const FLANK_TIME = BROADSIDE_MARKERS.flank;
export const BELLY_TIME = BROADSIDE_MARKERS.belly;
export const EYE_TIME = BROADSIDE_MARKERS.eye;
export const FLAGSHIP_TIME = BROADSIDE_MARKERS.flagship;
export const ESCORTS_TIME = BROADSIDE_MARKERS.escorts;
export const TRENCH_TIME = BROADSIDE_MARKERS.trench;
export const CORES_TIME = BROADSIDE_MARKERS.cores;
/** The hard deadline: cores still standing at this bar line seal, and the flagship survives. */
export const FINALE_TIME = BROADSIDE_MARKERS.finale;

// Player-instrument sections (timbre + kill-lane changes). Each change is
// covered by an orchestration turn-over at the same bar.
export const BROADSIDE_SCORE_SECTIONS = [
  { index: 0, fromBar: BROADSIDE_BARS.launch },
  { index: 1, fromBar: BROADSIDE_BARS.flank, crossfadeBars: 1 },
  { index: 2, fromBar: BROADSIDE_BARS.belly, crossfadeBars: 1 },
  { index: 3, fromBar: BROADSIDE_BARS.eye },
  { index: 4, fromBar: BROADSIDE_BARS.flagship },
  { index: 5, fromBar: BROADSIDE_BARS.trench, crossfadeBars: 1 },
] as const;

export const BROADSIDE_RUN_SECTIONS = [
  { name: 'launch', fromBar: BROADSIDE_BARS.launch, toBar: BROADSIDE_BARS.gaps },
  { name: 'gaps', fromBar: BROADSIDE_BARS.gaps, toBar: BROADSIDE_BARS.crossfire },
  { name: 'crossfire', fromBar: BROADSIDE_BARS.crossfire, toBar: BROADSIDE_BARS.flank },
  { name: 'broadside', fromBar: BROADSIDE_BARS.flank, toBar: BROADSIDE_BARS.belly },
  { name: 'belly', fromBar: BROADSIDE_BARS.belly, toBar: BROADSIDE_BARS.eye },
  { name: 'eye', fromBar: BROADSIDE_BARS.eye, toBar: BROADSIDE_BARS.flagship },
  { name: 'flagship', fromBar: BROADSIDE_BARS.flagship, toBar: BROADSIDE_BARS.escorts },
  { name: 'escorts', fromBar: BROADSIDE_BARS.escorts, toBar: BROADSIDE_BARS.trench },
  { name: 'trench', fromBar: BROADSIDE_BARS.trench, toBar: BROADSIDE_BARS.finale },
  { name: 'finale', fromBar: BROADSIDE_BARS.finale, toBar: BROADSIDE_BARS.end },
] as const;

export const bar = BROADSIDE_TIME.bar;
