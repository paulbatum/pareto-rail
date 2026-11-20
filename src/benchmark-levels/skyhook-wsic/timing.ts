import { createMusicTime } from '../../engine/music-time';

// One tempo for the whole climb: 128 BPM, so 32 bars is exactly 60 seconds and
// the run closes on an eight-phrase boundary.
export const SKYHOOK_WSIC_BPM = 128;
export const SKYHOOK_STEPS_PER_BAR = 16;
export const SKYHOOK_TIME = createMusicTime(SKYHOOK_WSIC_BPM, { stepsPerBar: SKYHOOK_STEPS_PER_BAR });
export const BAR = SKYHOOK_TIME.barSeconds;
export const BEAT = SKYHOOK_TIME.beatSeconds;
export const bar = SKYHOOK_TIME.bar;

// The climb in four-bar phrases. Every phrase boundary is also an altitude
// band, a camera attitude, and a layer leaving (or entering) the mix.
export const SKYHOOK_BARS = {
  squall: 0, // in the weather, looking up the tether
  storm: 4, // the squall thickens; lightning
  breakout: 8, // punch through the cloud deck into sunlit blue
  thinning: 12, // blue goes indigo, the air stops carrying things
  vacuum: 16, // black sky, stars, the planet curving away
  contact: 20, // the Breaker latches on far above
  inRange: 23, // its clamps come into gun range
  mawOpen: 24.5, // earliest moment the core can be exposed
  reach: 29, // it gets to the car — or it is already scrap
  dock: 29, // the station takes the car
  end: 32,
} as const;

export const SKYHOOK_MARKERS = SKYHOOK_TIME.markers({
  squall: SKYHOOK_BARS.squall,
  storm: SKYHOOK_BARS.storm,
  breakout: SKYHOOK_BARS.breakout,
  thinning: SKYHOOK_BARS.thinning,
  vacuum: SKYHOOK_BARS.vacuum,
  contact: SKYHOOK_BARS.contact,
  bossEntrance: [21, 3],
  inRange: SKYHOOK_BARS.inRange,
  mawOpen: [24, 2],
  dock: SKYHOOK_BARS.dock,
  end: SKYHOOK_BARS.end,
});

export const SKYHOOK_WSIC_RUN_DURATION = bar(SKYHOOK_BARS.end);
export const BREAKOUT_TIME = bar(SKYHOOK_BARS.breakout);
export const CONTACT_TIME = bar(SKYHOOK_BARS.contact);
export const IN_RANGE_TIME = bar(SKYHOOK_BARS.inRange);
export const MAW_OPEN_TIME = bar(SKYHOOK_BARS.mawOpen);
export const REACH_TIME = bar(SKYHOOK_BARS.reach);
export const DOCK_TIME = bar(SKYHOOK_BARS.dock);

// Player-instrument sections (lock / fire / kill timbres and kill lanes).
export const SKYHOOK_SCORE_SECTIONS = [
  { index: 0, fromBar: SKYHOOK_BARS.squall },
  { index: 1, fromBar: SKYHOOK_BARS.breakout, crossfadeBars: 1 },
  { index: 2, fromBar: SKYHOOK_BARS.vacuum, crossfadeBars: 2 },
  { index: 3, fromBar: SKYHOOK_BARS.contact, crossfadeBars: 1 },
] as const;

export const SKYHOOK_RUN_SECTIONS = [
  { name: 'squall', fromBar: SKYHOOK_BARS.squall, toBar: SKYHOOK_BARS.storm },
  { name: 'storm', fromBar: SKYHOOK_BARS.storm, toBar: SKYHOOK_BARS.breakout },
  { name: 'blue', fromBar: SKYHOOK_BARS.breakout, toBar: SKYHOOK_BARS.thinning },
  { name: 'thinning', fromBar: SKYHOOK_BARS.thinning, toBar: SKYHOOK_BARS.vacuum },
  { name: 'vacuum', fromBar: SKYHOOK_BARS.vacuum, toBar: SKYHOOK_BARS.contact },
  { name: 'contact', fromBar: SKYHOOK_BARS.contact, toBar: 24 },
  { name: 'breaker', fromBar: 24, toBar: SKYHOOK_BARS.dock },
  { name: 'dock', fromBar: SKYHOOK_BARS.dock, toBar: SKYHOOK_BARS.end },
] as const;

// Lightning strikes are scored: the flash, the thunder roll, and the sky all
// read these bar positions. [bar, strength 0..1, side -1 left / +1 right]
export const LIGHTNING_STRIKES: ReadonlyArray<readonly [number, number, number]> = [
  [1.5, 0.55, -1],
  [3.0, 0.7, 1],
  [4.0, 1.0, -1],
  [5.25, 0.6, 1],
  [6.0, 0.85, 1],
  [7.0, 0.7, -1],
  [7.5, 0.5, 1],
];
