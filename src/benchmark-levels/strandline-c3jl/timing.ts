import { createMusicTime } from '../../engine/music-time';

export const BPM = 96;
export const TIME = createMusicTime(BPM);
export const BARS = { drift: 0, weave: 3, broadside: 7, return: 10, crown: 16, coda: 22, end: 24 };
export const DURATION = TIME.bar(BARS.end);
export const MARKERS = TIME.markers({
  firstWeave: BARS.weave,
  greenMoon: BARS.broadside,
  backInside: BARS.return,
  crown: BARS.crown,
  firstBrood: [16, 2],
  secondBrood: [18, 0],
  thirdBrood: [19, 2],
  release: BARS.coda,
});

export const SECTION_NAMES = {
  drift: 'Below the strands',
  weave: 'Cross currents',
  broadside: 'Green moon',
  return: 'Through the frills',
  crown: 'At the crown',
  coda: 'Drift onward',
} as const;

export const STRANDLINE_SPAWN_SYNC = {
  bpm: BPM,
  beatsPerBar: TIME.beatsPerBar,
  duration: DURATION,
  sections: (Object.keys(SECTION_NAMES) as Array<keyof typeof SECTION_NAMES>).map(key => ({
    name: SECTION_NAMES[key],
    fromBar: BARS[key],
  })),
};
