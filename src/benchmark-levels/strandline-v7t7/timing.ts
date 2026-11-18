import { createMusicTime } from '../../engine/music-time';

// Strandline breathes at 112 BPM: one bar = 2.143 s and 28 bars = exactly the
// 60-second run. The jellyfish's bell pulse IS the bar line, so every set
// piece is a bar boundary first and a place in the water second.
export const STRANDLINE_BPM = 112;
export const STRANDLINE_STEPS_PER_BAR = 16;
export const STRANDLINE_TIME = createMusicTime(STRANDLINE_BPM, { stepsPerBar: STRANDLINE_STEPS_PER_BAR });
export const BAR_SECONDS = STRANDLINE_TIME.barSeconds;
export const BEAT_SECONDS = STRANDLINE_TIME.beatSeconds;
export const bar = STRANDLINE_TIME.bar;

export const STRANDLINE_BARS = {
  drift: 0, // strand tips: sparse, slow, the first clingers
  strands: 4, // the forest proper; the pulse finds its feet
  vista: 8, // the rail swings wide: the bell like a green moon
  thicket: 11, // back in, where the strands crowd together
  emergence: 15, // break out under the bell; the crown comes round
  parent: 16, // the parent organism pumps its first brood
  deadline: 26, // if the parent still holds here, it keeps the crown
  end: 28,
} as const;

export const STRANDLINE_MARKERS = STRANDLINE_TIME.markers({
  drift: STRANDLINE_BARS.drift,
  strands: STRANDLINE_BARS.strands,
  vista: [STRANDLINE_BARS.vista, 3],
  thicket: STRANDLINE_BARS.thicket,
  emergence: STRANDLINE_BARS.emergence,
  bossEntrance: [STRANDLINE_BARS.parent, 2],
  parent: STRANDLINE_BARS.parent + 2,
  deadline: STRANDLINE_BARS.deadline,
  end: STRANDLINE_BARS.end,
});

export const STRANDLINE_DURATION = STRANDLINE_MARKERS.end;
export const PARENT_TIME = bar(STRANDLINE_BARS.parent);
export const DEADLINE_TIME = bar(STRANDLINE_BARS.deadline);

// Score sections drive the player's instrument timbres and the kill lanes.
// `release` and `lost` are not on the clock: the audio score overrides into
// them when the parent dies (or holds), whenever that happens.
export type StrandlineSection = 'drift' | 'strands' | 'vista' | 'thicket' | 'parent' | 'release';

export const STRANDLINE_SCORE_SECTIONS = [
  { index: 'drift', fromBar: STRANDLINE_BARS.drift },
  { index: 'strands', fromBar: STRANDLINE_BARS.strands, crossfadeBars: 1 },
  { index: 'vista', fromBar: STRANDLINE_BARS.vista, crossfadeBars: 1 },
  { index: 'thicket', fromBar: STRANDLINE_BARS.thicket, crossfadeBars: 1 },
  { index: 'parent', fromBar: STRANDLINE_BARS.parent },
  { index: 'release', fromBar: STRANDLINE_BARS.end + 4 },
] as const satisfies ReadonlyArray<{ index: StrandlineSection; fromBar: number; crossfadeBars?: number }>;

export const STRANDLINE_RUN_SECTIONS = [
  { name: 'drift', fromBar: STRANDLINE_BARS.drift },
  { name: 'strands', fromBar: STRANDLINE_BARS.strands },
  { name: 'vista', fromBar: STRANDLINE_BARS.vista },
  { name: 'thicket', fromBar: STRANDLINE_BARS.thicket },
  { name: 'emergence', fromBar: STRANDLINE_BARS.emergence },
  { name: 'parent', fromBar: STRANDLINE_BARS.parent },
  { name: 'release', fromBar: STRANDLINE_BARS.deadline },
] as const;
