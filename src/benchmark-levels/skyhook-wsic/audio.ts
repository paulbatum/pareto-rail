import type { EventBus } from '../../events';
import { createBeatLevelAudio, type BeatLevelAudioStep } from '../../engine/audio-kit';
import { createArrangement, fn, hits, oneShot, type ArrangementContext } from '../../engine/arrangement';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { midiToFreq } from '../../engine/music';
import { createScore, lerp, type SectionMix } from '../../engine/score';
import { createSkyhookBuses, createSkyhookVoices, type SkyhookBuses, type SkyhookTone } from './audio-voices';
import { breaker } from './breaker';
import {
  BAR,
  LIGHTNING_STRIKES,
  SKYHOOK_BARS,
  SKYHOOK_SCORE_SECTIONS,
  SKYHOOK_STEPS_PER_BAR,
  SKYHOOK_TIME,
  SKYHOOK_WSIC_BPM,
  SKYHOOK_WSIC_RUN_DURATION,
} from './timing';

// The Skyhook score: 128 BPM, 32 bars = the 60-second climb, scored the way
// the air behaves.
//
//   0–8    In the weather: everything is here. Wind and rain bed, thunder on
//          the lightning, a wide pad, bass, kick, clap, hats, arp, a bell line.
//   8      Breakout: the weather bed stops dead. Same band, suddenly in clear air.
//   8–12   Blue: bright and open — the fullest *musical* the level ever gets.
//   12–16  Thinning: half-time kick, no clap, the bass down to whole notes,
//          the hall and the echoes starting to close.
//   16–20  Vacuum: no drums at all. A pulse, a glass dyad, single notes. The
//          mix is dry and dull — sound that has to come through the structure.
//   20–29  The Breaker: its steps on the tether are the only rhythm section.
//   29–32  Dock: inside the bay there is air again, so the room comes back for
//          one warm chord and the clamps.
//
// Thinning is done two ways at once: layers leave the arrangement, and the
// mix itself loses air (AIR_KEYS closes a lowpass and pulls the reverb and
// delay sends down). The player's guns go through the same sends, so the
// soloist dries out with the band.

const SIXTEENTH = SKYHOOK_TIME.stepSeconds;
const THIRTYSECOND = SIXTEENTH / 2;
const STEPS = SKYHOOK_STEPS_PER_BAR;

type Chord = { name: string; bass: number; pad: number[]; lead: number[] };
type Section = 0 | 1 | 2 | 3;

// The climb: F – C – Dm – G in D dorian, two bars each. The eight-bar cycle
// puts Fmaj7 under the breakout (bar 8) and under the first bar of vacuum.
const CLIMB: Chord[] = [
  { name: 'Fmaj7', bass: 41, pad: [53, 57, 60, 64], lead: [60, 65, 69, 72, 76, 77, 81, 84] },
  { name: 'Cmaj9', bass: 36, pad: [48, 55, 59, 62, 64], lead: [60, 64, 67, 71, 74, 76, 79, 83] },
  { name: 'Dm9', bass: 38, pad: [50, 57, 60, 64, 65], lead: [62, 65, 69, 72, 74, 76, 77, 81] },
  { name: 'G69', bass: 43, pad: [55, 59, 62, 64, 69], lead: [59, 62, 67, 69, 74, 76, 79, 81] },
];

// The Breaker: D minor with the light taken out. Indexed by absolute bar pair,
// so the array order is rotated: bars 20–21 Dm, 22–23 Bb, 24–25 Dm, 26–27 Asus, 28 Dm.
const DM: Chord = { name: 'Dm', bass: 38, pad: [50, 57, 62, 65], lead: [62, 65, 69, 72, 74, 77, 81, 84] };
const BREAKER_CHORDS: Chord[] = [
  DM,
  { name: 'A7sus', bass: 33, pad: [45, 52, 57, 62, 67], lead: [57, 62, 64, 67, 69, 74, 76, 79] },
  DM,
  { name: 'Bbmaj7', bass: 34, pad: [46, 53, 57, 62], lead: [58, 62, 65, 69, 70, 74, 77, 81] },
];
// Arrival: the first major tonic in the piece.
const ARRIVAL: Chord[] = [{ name: 'Dadd9', bass: 38, pad: [50, 57, 62, 64, 66], lead: [62, 66, 69, 74, 76, 78, 81, 86] }];

// Kill lanes: one written note per sixteenth, as a degree into the live lead
// set. A chained volley plays whatever stretch of the lane it lands on.
const KILL_LANES: Record<Section, number[]> = {
  // Weather: wide arches.
  0: [0, 2, 4, 5, 7, 5, 4, 2, 1, 3, 5, 6, 7, 6, 5, 3, 0, 2, 4, 7, 5, 4, 2, 1, 3, 5, 7, 6, 5, 4, 3, 2],
  // Blue: climbing sequences — every group starts a step higher.
  1: [0, 1, 2, 4, 1, 2, 3, 5, 2, 3, 4, 6, 3, 4, 5, 7, 4, 5, 6, 7, 5, 6, 7, 4, 7, 6, 5, 4, 5, 6, 7, 7],
  // Vacuum: wide, bare intervals.
  2: [0, 4, 7, 4, 2, 5, 7, 5, 1, 4, 6, 4, 3, 5, 7, 3, 0, 3, 5, 7, 2, 4, 6, 7, 7, 5, 3, 1, 4, 6, 7, 4],
  // Breaker: it only ever goes up.
  3: [0, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 6, 4, 5, 6, 7, 2, 4, 5, 7, 4, 5, 6, 7, 5, 6, 7, 7, 6, 7, 7, 7],
};

// The gun as an instrument, per altitude band. Gains are tuned by ear-class
// (square is far louder than sine at the same number), not matched.
const PLAYER: Record<Section, { lock: SkyhookTone; kill: SkyhookTone; fireHz: number; fireNoise: number }> = {
  0: {
    lock: { oscillator: 'triangle', decay: 0.12, cutoff: 3800, gain: 0.11, partial: 0, click: 0.028, reverb: 0.3, delay: 0.14 },
    kill: { oscillator: 'triangle', decay: 0.5, cutoff: 4200, gain: 0.13, partial: 0.35, click: 0.02, reverb: 0.6, delay: 0.34 },
    fireHz: 2300,
    fireNoise: 0.05,
  },
  1: {
    lock: { oscillator: 'square', decay: 0.09, cutoff: 3000, gain: 0.048, partial: 0, click: 0.03, reverb: 0.22, delay: 0.1 },
    kill: { oscillator: 'triangle', decay: 0.42, cutoff: 5200, gain: 0.13, partial: 0.45, click: 0.02, reverb: 0.46, delay: 0.3 },
    fireHz: 2900,
    fireNoise: 0.05,
  },
  2: {
    lock: { oscillator: 'sine', decay: 0.07, cutoff: 6000, gain: 0.1, partial: 0, click: 0.05, reverb: 0.06, delay: 0 },
    kill: { oscillator: 'sine', decay: 0.3, cutoff: 6000, gain: 0.14, partial: 0.25, click: 0.04, reverb: 0.12, delay: 0.06 },
    fireHz: 1500,
    fireNoise: 0.035,
  },
  3: {
    lock: { oscillator: 'sine', decay: 0.09, cutoff: 5000, gain: 0.11, partial: 0, click: 0.06, reverb: 0.06, delay: 0 },
    kill: { oscillator: 'triangle', decay: 0.34, cutoff: 3600, gain: 0.14, partial: 0.3, click: 0.05, reverb: 0.14, delay: 0.06 },
    fireHz: 1300,
    fireNoise: 0.04,
  },
};

// How much air the mix has, by bar: [bar, music lowpass Hz, sfx lowpass Hz, reverb send, delay send].
const AIR_KEYS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0, 16000, 17000, 1.0, 1.0],
  [8, 17000, 17000, 0.9, 0.9],
  [12, 15000, 16000, 0.8, 0.8],
  [16, 6200, 9000, 0.34, 0.4],
  [20, 2500, 5400, 0.1, 0.12],
  [29, 2500, 5400, 0.1, 0.12],
  [30.5, 9000, 12000, 0.7, 0.3], // inside the bay: a room again
  [32, 11000, 14000, 0.8, 0.3],
];

// Bell line, as [bar in the four-bar phrase, step, lead-set degree, length in beats].
type Phrase = Array<readonly [number, number, number, number]>;
const STORM_LINE: Phrase = [
  [0, 0, 4, 2], [0, 8, 5, 1], [0, 12, 7, 1],
  [1, 4, 6, 1.5], [1, 10, 4, 1.5],
  [2, 0, 5, 2], [2, 8, 7, 1], [2, 12, 6, 1],
  [3, 0, 4, 3],
];
const BLUE_LINE: Phrase = [
  [0, 0, 7, 1.5], [0, 6, 6, 0.5], [0, 8, 5, 1], [0, 12, 4, 1],
  [1, 0, 5, 2], [1, 8, 6, 1], [1, 12, 7, 1],
  [2, 0, 7, 1], [2, 4, 6, 1], [2, 8, 5, 1], [2, 12, 7, 1],
  [3, 0, 6, 3],
];
const THIN_LINE: Phrase = [[0, 0, 7, 3], [2, 0, 5, 3]];

export function createAudio(bus: EventBus) {
  return createSkyhookAudio(bus).audio;
}

export const traceSkyhookWsicAudio = createAudioTraceHarness({
  level: 'skyhook-wsic',
  bpm: SKYHOOK_WSIC_BPM,
  stepSeconds: SIXTEENTH,
  defaultSeconds: SKYHOOK_WSIC_RUN_DURATION,
  createAudio: createSkyhookAudio,
});

function createSkyhookAudio(bus: EventBus, trace?: AudioTraceSink) {
  let ctx: AudioContext | null = null;
  let buses: SkyhookBuses | null = null;
  let coreId = -1;
  let coreMaxHp = 0;
  let clampsArmed = 0;
  let finaleAt = -1;
  let ranOnce = false;
  const hostile = new Map<number, string>();

  const score = createScore<Chord, Section>({
    bpm: SKYHOOK_WSIC_BPM,
    stepsPerBar: STEPS,
    chords: CLIMB,
    barsPerChord: 2,
    alternateChordSets: [
      { fromBar: SKYHOOK_BARS.contact, toBar: SKYHOOK_BARS.dock, chords: BREAKER_CHORDS, barsPerChord: 2 },
      { fromBar: SKYHOOK_BARS.dock, chords: ARRIVAL, barsPerChord: 4 },
    ],
    sections: SKYHOOK_SCORE_SECTIONS,
    leadSet: (chord) => chord.lead,
    killLanes: KILL_LANES,
  });

  const runtime = createBeatLevelAudio({
    bus,
    trace,
    stepSeconds: SIXTEENTH,
    volumeScale: 0.85,
    score,
    runAlignment: 'step',
    beatNumber: 'position',
    onBeforeBeat({ step, bar, time, mode }) {
      if (mode === 'run' && step === 0) runArrangement.recordSectionStart(time, bar);
    },
    mix: {
      compressor: { threshold: -17, ratio: 4.5, attack: 0.005, release: 0.22 },
      delay: { time: SIXTEENTH * 3, feedback: 0.36, dampHz: 2600 },
      reverb: { seconds: 3.2, decay: 2.3, level: 0.55 },
      noiseSeconds: 2.5,
    },
    onPostBuild(context, mix) {
      ctx = context;
      buses = createSkyhookBuses(context, mix);
      // The start screen sits at the foot of the tether, in the storm.
      buses.stormGain.gain.setValueAtTime(1.2, context.currentTime);
    },
    onStep: scheduleStep,
    onRunStart() {
      coreId = -1;
      coreMaxHp = 0;
      clampsArmed = 0;
      finaleAt = -1;
      hostile.clear();
      ranOnce = true;
      if (ctx) setAir(ctx.currentTime, 0, 0.05);
      if (ctx && buses) {
        buses.stormGain.gain.cancelScheduledValues(ctx.currentTime);
        buses.stormGain.gain.setTargetAtTime(1, ctx.currentTime, 0.2);
      }
    },
    onRunEnd() {
      if (!ctx || !buses) return;
      const time = ctx.currentTime;
      // Whatever happened, the storm is far below now; the idle bed is just a pad.
      buses.stormGain.gain.cancelScheduledValues(time);
      buses.stormGain.gain.setTargetAtTime(0, time, 0.3);
      setAir(time + 0.3, 31, 1.5);
    },
    onDispose() {
      ctx = null;
      buses = null;
    },
  });

  const voices = createSkyhookVoices({ trace, context: () => ctx, mix: runtime.mix, buses: () => buses });
  const { kick, clap, hat, rim, bass, pad, glassPad, arp, bell, pulse, thunder, riser, impact, crash, thud, twang, drone, clunk, playerTone, playerNoise, playerOsc } = voices;

  // ---- air ----------------------------------------------------------------------------

  function airAt(barTime: number) {
    let index = 1;
    while (index < AIR_KEYS.length - 1 && barTime > AIR_KEYS[index][0]) index += 1;
    const a = AIR_KEYS[index - 1];
    const b = AIR_KEYS[index];
    const t = Math.min(1, Math.max(0, (barTime - a[0]) / (b[0] - a[0])));
    return [lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t), lerp(a[4], b[4], t)] as const;
  }

  /** Glide the mix toward the air values for `barTime`, arriving `seconds` after `time`. */
  function setAir(time: number, barTime: number, seconds: number) {
    const mix = runtime.mix();
    if (!ctx || !buses || !mix) return;
    const [cutoff, sfxCutoff, reverb, delay] = airAt(barTime);
    const glide = (param: AudioParam, value: number) => {
      param.cancelScheduledValues(time);
      param.setTargetAtTime(value, time, Math.max(0.01, seconds / 3));
    };
    glide(buses.airFilter.frequency, cutoff);
    glide(buses.sfxFilter.frequency, sfxCutoff);
    if (mix.reverbSend) glide(mix.reverbSend.gain, reverb);
    if (mix.delaySend) glide(mix.delaySend.gain, delay);
  }

  const airTrack = fn<Chord>(({ step, bar, time }) => {
    // Each bar glides toward where the next bar should be.
    if (step === 0) setAir(time, bar + 1, BAR);
  });

  // ---- arrangement ---------------------------------------------------------------------

  const line = (phrase: Phrase, velocity: number, octave = 0) =>
    fn<Chord>(({ step, barInSection, time, chord }) => {
      const phraseBar = barInSection % 4;
      for (const [noteBar, noteStep, degree, beats] of phrase) {
        if (noteBar === phraseBar && noteStep === step) bell(time, chord.lead[degree] + octave, velocity, beats * 4 * SIXTEENTH * 1.6);
      }
    });

  const arpOrder = (order: number[], octave: number, bright: number, stride: number) =>
    ({ time, step, chord }: ArrangementContext<Chord>, velocity: number) => {
      arp(time, chord.lead[order[(step / stride) % order.length]] + octave, velocity, bright);
    };

  const padTrack = (velocity: number, bright: number) =>
    fn<Chord>(({ step, bar, time, chord }) => {
      if (step === 0 && bar % 2 === 0) pad(time, chord.pad, BAR * 2.05, velocity, bright);
    });

  const thunderTrack = fn<Chord>(({ bar, step, time }) => {
    for (const [strikeBar, strength] of LIGHTNING_STRIKES) {
      const at = Math.round(strikeBar * STEPS);
      if (at === bar * STEPS + step) thunder(time + 0.06, strength);
    }
  });

  // The Breaker walks the tether on the beat. Nothing else keeps time up here.
  const breakerSteps = fn<Chord>(({ bar, step, time, chord }) => {
    if (breaker.killedAt >= 0 || finaleAt >= 0) return;
    const position = bar + step / STEPS;
    if (position < 21.5) return;
    const onBeat = step % 4 === 0;
    const onEighth = step % 4 === 2;
    if (!onBeat && !(onEighth && breaker.rage)) return;
    const near = Math.min(1, (position - 21.5) / 7);
    thud(time, chord.bass - 12, (0.26 + near * 0.44) * (onBeat ? 1 : 0.7));
    // The line rings a little after every blow once it is close.
    if (onBeat && step === 0 && near > 0.3) twang(time + 0.02, chord.bass, 1.3, near * 0.5);
  });

  const gated = (track: ReturnType<typeof fn<Chord>>) =>
    fn<Chord>((context) => {
      if (breaker.killedAt < 0 && finaleAt < 0) track.run(context);
    });

  const ambientArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS,
    chordAt: (position) => CLIMB[Math.floor(Math.floor(position / STEPS) / 2) % CLIMB.length],
    sections: [
      {
        name: 'ambient',
        fromBar: 0,
        tracks: [
          fn(({ step, bar, time, chord }) => {
            if (step === 0 && bar % 2 === 0) {
              if (ranOnce) glassPad(time, chord.pad, BAR * 2.1, 0.7);
              else pad(time, chord.pad, BAR * 2.1, 0.7, 1400);
            }
          }),
          hits('A...........A.......A.......A...', { A: 0.5 }, ({ time, step, bar, chord }, velocity) => {
            bell(time, chord.lead[[4, 7, 5, 6][(bar * 2 + Math.floor(step / 8)) % 4]], velocity * (ranOnce ? 0.6 : 1), 1.6);
          }),
          fn(({ step, bar, time }) => {
            // Matches the start screen's lightning: last bar of every four.
            if (!ranOnce && step === 0 && bar % 4 === 3) thunder(time + 0.06, 0.7);
          }),
        ],
      },
    ],
  });

  const runArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS,
    chordAt: score.chordAt,
    trace,
    emitSections: true,
    sections: [
      {
        name: 'squall',
        fromBar: SKYHOOK_BARS.squall,
        tracks: [
          airTrack,
          thunderTrack,
          padTrack(0.9, 1500),
          hits('K...K...K...K...', { K: 0.82 }, ({ time }, velocity) => kick(time, velocity)),
          hits('B.....B...B.....', { B: 0.7 }, ({ time, chord }, velocity) => bass(time, chord.bass, velocity, 0.34)),
          hits('..h...h...h...h.', { h: 0.04 }, ({ time }, velocity) => hat(time, velocity, 0.04)),
          hits('A.A.A.A.A.A.A.A.', { A: 0.62 }, arpOrder([0, 2, 4, 2, 5, 4, 2, 1], -12, 2400, 2)),
          hits('................' + '............c...', { c: 0.5 }, ({ time }, velocity) => clap(time, velocity)),
        ],
      },
      {
        name: 'storm',
        fromBar: SKYHOOK_BARS.storm,
        tracks: [
          airTrack,
          thunderTrack,
          padTrack(1, 1900),
          hits('K...K...K...K...', { K: 0.92 }, ({ time }, velocity) => kick(time, velocity)),
          hits('....C.......C...', { C: 0.85 }, ({ time }, velocity) => clap(time, velocity)),
          hits('hhHhhhHhhhHhhhHh', { h: 0.03, H: 0.055 }, ({ time }, velocity, symbol) => hat(time, velocity, symbol === 'H' ? 0.05 : 0.025)),
          hits('B..B..B.B..B..B.', { B: 0.74 }, ({ time, step, chord }, velocity) => bass(time, chord.bass + (step === 14 ? 12 : 0), velocity, 0.22)),
          hits('AAAAAAAAAAAAAAAA', { A: 0.52 }, arpOrder([0, 2, 4, 5, 7, 5, 4, 2, 1, 3, 5, 6, 7, 6, 5, 3], -12, 3000, 1)),
          line(STORM_LINE, 0.8),
          // Into the deck: a two-bar riser and a roll that the breakout cuts off.
          oneShot(2, 0, ({ time }) => riser(time, BAR * 2, 1)),
          fn(({ bar, step, time }) => {
            if (bar === 7 && step >= 8) clap(time, 0.2 + (step - 8) * 0.07);
          }),
          oneShot(3, 0, ({ time }) => {
            if (ctx && buses) buses.stormGain.gain.setTargetAtTime(1.5, time, 0.5);
          }),
        ],
      },
      {
        name: 'blue',
        fromBar: SKYHOOK_BARS.breakout,
        tracks: [
          airTrack,
          oneShot(0, 0, ({ time }) => {
            // Out of the weather: the bed is simply gone.
            if (ctx && buses) {
              buses.stormGain.gain.cancelScheduledValues(time);
              buses.stormGain.gain.setTargetAtTime(0, time, 0.05);
            }
            impact(time, 0.9);
            crash(time, 0.9);
          }),
          padTrack(0.95, 3400),
          hits('K...K...K...K...', { K: 0.85 }, ({ time }, velocity) => kick(time, velocity)),
          hits('....C.......C...', { C: 0.7 }, ({ time }, velocity) => clap(time, velocity)),
          hits('..H...H...H...H.', { H: 0.06 }, ({ time }, velocity) => hat(time, velocity, 0.09)),
          hits('B.....b.B.....b.', { B: 0.7, b: 0.5 }, ({ time, chord }, velocity, symbol) => bass(time, chord.bass + (symbol === 'b' ? 12 : 0), velocity, 0.3)),
          hits('AAAAAAAAAAAAAAAA', { A: 0.5 }, ({ time, step, chord }, velocity) => {
            const order = [0, 2, 4, 7, 4, 2, 5, 3];
            arp(time, chord.lead[order[step % order.length]] + (step >= 8 ? 0 : -12), velocity, 4200);
          }),
          line(BLUE_LINE, 0.85, 12),
        ],
      },
      {
        name: 'thinning',
        fromBar: SKYHOOK_BARS.thinning,
        tracks: [
          airTrack,
          padTrack(0.7, 2600),
          hits('K.......K.......', { K: 0.7 }, ({ time }, velocity) => kick(time, velocity)),
          hits('........r.......', { r: 0.8 }, ({ time }, velocity) => rim(time, velocity)),
          hits('h...h...h...h...', { h: 0.035 }, ({ time, bar }, velocity) => {
            if (bar < 14) hat(time, velocity, 0.05);
          }),
          hits('B...............', { B: 0.62 }, ({ time, chord }, velocity) => bass(time, chord.bass, velocity, 1.4)),
          hits('A...A.A...A.A...', { A: 0.5 }, ({ time, step, chord }, velocity) => arp(time, chord.lead[[0, 4, 2, 5, 7][(step / 2) % 5]], velocity, 2600)),
          line(THIN_LINE, 0.7, 12),
        ],
      },
      {
        name: 'vacuum',
        fromBar: SKYHOOK_BARS.vacuum,
        tracks: [
          airTrack,
          fn(({ step, bar, time, chord }) => {
            if (step === 0 && bar % 2 === 0) glassPad(time, [chord.pad[1] + 12, chord.pad[3] + 12], BAR * 2, 0.8);
          }),
          hits('P.......p.......', { P: 0.7, p: 0.4 }, ({ time, bar, chord }, velocity) => {
            if (bar < 19) pulse(time, chord.bass + 12, velocity);
          }),
          hits('A.......A...A...', { A: 0.42 }, ({ time, step, bar, chord }, velocity) => {
            if (bar < 19 || step === 0) arp(time, chord.lead[[4, 7, 5][step === 0 ? 0 : step === 8 ? 1 : 2]], velocity, 2200);
          }),
        ],
      },
      {
        name: 'contact',
        fromBar: SKYHOOK_BARS.contact,
        tracks: [
          airTrack,
          oneShot(0, 0, ({ time, chord }) => {
            // It lands on the line somewhere above: one blow, and the tether sings.
            thud(time, chord.bass - 12, 1.3);
            impact(time, 0.7);
            twang(time + 0.03, chord.bass - 12, BAR * 1.6, 1.4);
            twang(time + 0.05, chord.bass + 7, BAR * 1.1, 0.5);
          }),
          breakerSteps,
          gated(fn(({ step, bar, time, chord }) => {
            if (step === 0 && bar >= 22 && bar % 2 === 0) drone(time, [chord.pad[0] + 12, chord.pad[1] + 12], BAR * 2.1, 0.9);
          })),
        ],
      },
      {
        name: 'breaker',
        fromBar: 24,
        tracks: [
          airTrack,
          breakerSteps,
          gated(fn(({ step, bar, time, chord }) => {
            if (step === 0 && bar % 2 === 0) drone(time, [chord.pad[0] + 12, chord.pad[1] + 12, chord.pad[2] + 12], BAR * 2.1, 1);
            // The car's proximity tone: two notes a bar, closer together as it nears.
            if (bar >= 26 && (step === 0 || step === (bar >= 28 ? 4 : 8))) bell(time, chord.lead[step === 0 ? 4 : 3] + 12, 0.5, 0.5);
          })),
          gated(oneShot(4, 0, ({ time }) => riser(time, BAR, 0.5))),
        ],
      },
      {
        name: 'dock',
        fromBar: SKYHOOK_BARS.dock,
        toBar: SKYHOOK_BARS.end,
        tracks: [
          airTrack,
          fn(({ step, barInSection, time, chord }) => {
            if (breaker.killedAt < 0 && !trace) return; // no car, no dock
            // One warm chord as the bay closes around the car...
            if (barInSection === 0 && step === 8) glassPad(time, chord.pad, BAR * 2.4, 1.2);
            if (barInSection === 1 && step === 0) pad(time, chord.pad, BAR * 1.9, 0.5, 1800);
            // ...a bell figure that slows with the climber...
            const slowing: Array<readonly [number, number, number]> = [[1, 0, 7], [1, 3, 5], [1, 7, 4], [1, 12, 2], [2, 2, 1]];
            for (const [noteBar, noteStep, degree] of slowing) {
              if (noteBar === barInSection && noteStep === step) bell(time, chord.lead[degree] + 12, 0.6, 1.8);
            }
            // ...the clamps, and the last note.
            if (barInSection === 2 && step === 8) clunk(time, 1);
            if (barInSection === 2 && step === 10) clunk(time, 0.7);
            if (barInSection === 2 && step === 13) bell(time, chord.lead[0] + 12, 0.7, 3);
          }),
        ],
      },
    ],
  });

  function scheduleStep({ position, time, mode }: BeatLevelAudioStep) {
    if (mode === 'ambient') ambientArrangement.schedule(position, time);
    else runArrangement.schedule(position, time);
  }

  // ---- the gun as an instrument -----------------------------------------------------------
  // Every player action snaps to the transport and reads the live harmony.
  // Locks climb the lead set; shots are a pitched thup on the chord root;
  // kills walk the section's kill lane, so a chained volley is a written run.

  function blend(mix: SectionMix<Section>, pick: (section: Section) => number) {
    return lerp(pick(mix.from), pick(mix.to), mix.t);
  }

  bus.on('lock', ({ lockCount }) => {
    if (!ctx) return;
    const time = score.quantizePlayerAction(ctx.currentTime);
    const position = score.arrangementPositionAt(time);
    const lead = score.leadSetAt(position);
    const midi = lead[Math.min(7, Math.max(0, lockCount - 1))];
    const mix = score.sectionMixAt(position);
    for (const [section, weight] of score.sectionLayers(mix)) playerTone(time, midi, PLAYER[section].lock, 1, weight);
    if (lockCount >= 6) {
      // Full charge: the octave answers and the breech thumps.
      playerTone(time + THIRTYSECOND, midi + 12, PLAYER[mix.to].kill, 0.5, 1);
      const root = midiToFreq(score.chordAt(position).bass + 12);
      playerOsc(time, 'sine', root * 2, root, 0.2, 0.2);
    }
  });

  bus.on('fire', ({ indexInVolley, volleySize }) => {
    if (!ctx) return;
    const time = score.quantizePlayerAction(ctx.currentTime);
    const position = score.arrangementPositionAt(time);
    const chord = score.chordAt(position);
    const mix = score.sectionMixAt(position);
    const index = indexInVolley ?? 0;
    // Root and fifth alternate through the volley; each round drops as it leaves.
    const midi = chord.bass + 24 + (index % 2 === 0 ? 0 : 7) + (index >= 4 ? 12 : 0);
    const hz = midiToFreq(midi);
    const weight = volleySize >= 5 ? 1.15 : 1;
    playerOsc(time, 'square', hz * 2, hz, 0.04 * weight, 0.07, blend(mix, (section) => PLAYER[section].fireHz), 0.1);
    playerNoise(time, blend(mix, (section) => PLAYER[section].fireNoise) * weight, 0.035, 'bandpass', blend(mix, (section) => PLAYER[section].fireHz));
    if (index === 0 && volleySize >= 4) playerOsc(time, 'sine', 150, 62, 0.16, 0.14);
  });

  bus.on('hit', ({ lethal, enemyId, hitPointsRemaining }) => {
    if (lethal || !ctx) return;
    const time = score.nextGridTime(ctx.currentTime, 0.5);
    const position = score.arrangementPositionAt(time);
    const chord = score.chordAt(position);
    if (enemyId === coreId) {
      // The core answers every hit, brighter and higher as it fails.
      coreMaxHp = Math.max(coreMaxHp, hitPointsRemaining + 1);
      const damage = 1 - hitPointsRemaining / Math.max(1, coreMaxHp);
      const root = midiToFreq(chord.bass);
      playerOsc(time, 'sine', root * 4, root, 0.2 + damage * 0.16, 0.4);
      playerOsc(time, 'sawtooth', midiToFreq(chord.pad[1] + 12), midiToFreq(chord.pad[1] + 12), 0.04 + damage * 0.03, 0.26, 1400 + damage * 3600, 0.3);
      playerTone(time + THIRTYSECOND, score.leadSetAt(position)[Math.min(7, Math.floor(damage * 8))] + 12, PLAYER[3].kill, 0.5 + damage * 0.4, 1);
      playerNoise(time, 0.08 + damage * 0.06, 0.09, 'bandpass', 3000);
      return;
    }
    // Armor: a short struck-plate ring on the fifth.
    const midi = chord.lead[2] + 12;
    playerOsc(time, 'triangle', midiToFreq(midi), midiToFreq(midi), 0.07, 0.11, 4200, 0.2);
    playerOsc(time, 'sine', midiToFreq(midi) * 2.76, midiToFreq(midi) * 2.76, 0.03, 0.08);
    playerNoise(time, 0.05, 0.03, 'highpass', 4200);
  });

  bus.on('stage', ({ enemyId }) => {
    if (!ctx || enemyId !== coreId) return;
    const time = score.nextGridTime(ctx.currentTime, 1);
    const chord = score.chordAt(score.arrangementPositionAt(time));
    // Core cracked: the jaws slam — a struck girder and the breath before the last volley.
    playerNoise(time, 0.22, 0.2, 'bandpass', 1800, 300);
    playerOsc(time, 'square', midiToFreq(chord.bass + 12), midiToFreq(chord.bass), 0.16, 0.5, 900, 0.4);
    twang(time, chord.bass, 1.4, 0.9);
    riser(time + 0.1, 1.1, 0.6);
  });

  bus.on('kill', ({ enemyId, indexInVolley, letter }) => {
    if (!ctx) return;
    const kill = score.nextKill(ctx.currentTime);
    const kind = hostile.get(enemyId);
    hostile.delete(enemyId);
    if (enemyId === coreId) {
      breakerFinale(kill.time);
      return;
    }
    const position = Math.max(0, kill.step - score.arrangementStart);
    const mix = score.sectionMixAt(position);
    const chain = indexInVolley ?? 0;
    const velocity = Math.min(1.4, 1 + chain * 0.12);
    // The lane note, an octave above the arrangement's own register.
    for (const [section, weight] of score.sectionLayers(mix)) playerTone(kill.time, kill.midi + 12, PLAYER[section].kill, velocity, weight);
    // Body under the note: a soft octave-down knock so the kill has weight.
    playerOsc(kill.time, 'sine', midiToFreq(kill.midi), midiToFreq(kill.midi - 12), 0.11, 0.16);
    if (letter === undefined) playerNoise(kill.time, 0.05, 0.1, 'bandpass', 1800, 500);
    if (kind === 'clamp') {
      // A clamp letting go: a girder dropping away under the note.
      const chord = score.chordAt(position);
      playerOsc(kill.time, 'square', midiToFreq(chord.bass + 12), midiToFreq(chord.bass - 5), 0.2, 0.6, 700, 0.3);
      playerNoise(kill.time, 0.2, 0.3, 'lowpass', 1600, 200);
    }
  });

  bus.on('volley', ({ size, kills }) => {
    if (!ctx || size < 4 || kills < size) return;
    // A clean big volley gets a chord back from the band, on the next eighth.
    const time = score.nextGridTime(ctx.currentTime, 2);
    const position = score.arrangementPositionAt(time);
    const chord = score.chordAt(position);
    const tone = PLAYER[score.sectionMixAt(position).to].kill;
    chord.pad.slice(0, 4).forEach((midi, index) => playerTone(time, midi + 24, tone, 0.5 - index * 0.05, 1));
    if (size >= 6) {
      const lead = score.leadSetAt(position);
      [0, 2, 4, 7].forEach((degree, index) => playerTone(time + (index + 1) * THIRTYSECOND, lead[degree] + 24, tone, 0.55 - index * 0.06, 1));
      runtime.mix()?.duckAt(time, 0.72, 0.5);
    }
  });

  bus.on('reject', () => {
    if (!ctx) return;
    const time = ctx.currentTime;
    // Safety interlock: two dead relay clacks, no pitch to reward it.
    for (const offset of [0, 0.07]) {
      playerOsc(time + offset, 'square', 150, 80, 0.13, 0.07, 520);
      playerNoise(time + offset, 0.1, 0.03, 'bandpass', 700);
    }
  });

  bus.on('miss', ({ enemyId }) => {
    if (!ctx) return;
    const kind = hostile.get(enemyId);
    hostile.delete(enemyId);
    if (runtime.mode() !== 'run' || (kind !== 'kite' && kind !== 'picker')) return;
    // Something got away: a small falling tone, kept under everything.
    const time = score.nextGridTime(ctx.currentTime, 1);
    const chord = score.chordAt(score.arrangementPositionAt(time));
    playerOsc(time, 'sine', midiToFreq(chord.bass + 24), midiToFreq(chord.bass + 17), 0.04, 0.14);
  });

  bus.on('playerhit', ({ healthRemaining }) => {
    if (!ctx) return;
    const time = ctx.currentTime;
    const chord = score.chordAt(score.arrangementPositionAt(time));
    // Hull strike: the blow, then the car's two-tone alarm voiced from the chord.
    playerOsc(time, 'sine', midiToFreq(chord.bass + 12), midiToFreq(chord.bass - 5), 0.42, 0.45);
    playerNoise(time, 0.24, 0.22, 'lowpass', 1400, 200);
    const urgent = healthRemaining <= 2;
    [chord.lead[4], chord.lead[2]].forEach((midi, index) => {
      playerOsc(time + 0.09 + index * 0.13, 'square', midiToFreq(midi), midiToFreq(midi), urgent ? 0.07 : 0.05, 0.11, 2200, 0.15);
    });
    runtime.mix()?.duckAt(time, 0.55, 0.6);
  });

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind !== 'letter') hostile.set(enemyId, kind);
    if (!ctx || runtime.mode() !== 'run') return;
    const time = score.nextGridTime(ctx.currentTime, 1);
    const position = score.arrangementPositionAt(time);
    const lead = score.leadSetAt(position);
    const chord = score.chordAt(position);
    if (kind === 'spinner' || kind === 'latcher') {
      // Proximity chirp: something is on the line and coming for the car.
      playerOsc(time, 'sine', midiToFreq(lead[5] + 12), midiToFreq(lead[5] + 12), 0.05, 0.07, undefined, 0.2);
      playerOsc(time + SIXTEENTH, 'sine', midiToFreq(lead[7] + 12), midiToFreq(lead[7] + 12), 0.05, 0.09, undefined, 0.2);
    } else if (kind === 'bolt') {
      playerOsc(time, 'square', midiToFreq(lead[7] + 12), midiToFreq(lead[6] + 12), 0.03, 0.08, 3600, 0.1);
    } else if (kind === 'clamp') {
      // Four clamps arm in a rising figure as the Breaker comes into range.
      const degree = [0, 2, 4, 7][clampsArmed % 4];
      clampsArmed += 1;
      playerTone(time, lead[degree], PLAYER[3].kill, 0.9, 1);
      playerOsc(time, 'square', midiToFreq(chord.bass + 12), midiToFreq(chord.bass + 12), 0.06, 0.12, 800);
    } else if (kind === 'breaker') {
      coreId = enemyId;
      coreMaxHp = 0;
      // Jaws open: a low reed swell on the root.
      playerOsc(time, 'sawtooth', midiToFreq(chord.bass), midiToFreq(chord.bass + 0.3), 0.14, 1.1, 620, 0.4);
      playerOsc(time, 'sawtooth', midiToFreq(chord.bass + 7), midiToFreq(chord.bass + 7), 0.07, 0.9, 900, 0.4);
    }
  });

  bus.on('runend', ({ died }) => {
    if (!ctx || !died) return;
    // Signal lost: one long falling tone into noise.
    const time = ctx.currentTime + 0.05;
    playerOsc(time, 'sawtooth', 220, 41, 0.2, 1.6, 900, 0.5);
    playerNoise(time, 0.3, 1.2, 'lowpass', 2400, 120);
  });

  function breakerFinale(time: number) {
    const mix = runtime.mix();
    if (!ctx || !mix) return;
    finaleAt = time;
    // The only loud thing in the second half of the level, and the first
    // major chord in it: the mix gets its air back for a breath to carry it.
    mix.duckAt(time, 0.2, 1.8);
    if (mix.reverbSend) {
      mix.reverbSend.gain.cancelScheduledValues(time);
      mix.reverbSend.gain.setTargetAtTime(0.85, time, 0.03);
      mix.reverbSend.gain.setTargetAtTime(0.1, time + 2.6, 0.9);
    }
    if (buses) {
      buses.sfxFilter.frequency.cancelScheduledValues(time);
      buses.sfxFilter.frequency.setTargetAtTime(15000, time, 0.03);
      buses.sfxFilter.frequency.setTargetAtTime(5400, time + 2.6, 0.9);
    }
    playerOsc(time, 'sine', 180, 30, 0.6, 1.3);
    playerNoise(time, 0.34, 0.9, 'lowpass', 3200, 150);
    twang(time + 0.02, 26, 3.4, 1.6);
    const arrival = ARRIVAL[0];
    arrival.pad.forEach((midi, index) => playerTone(time + 0.06, midi + 12, PLAYER[0].kill, 0.7 - index * 0.05, 1));
    arrival.lead.forEach((midi, index) => playerTone(time + 0.1 + index * THIRTYSECOND * 1.5, midi + 12, PLAYER[0].kill, 0.85 - index * 0.05, 1));
    glassPad(time + 0.1, [50, 57, 62, 66, 69], 5.5, 0.9);
  }

  return runtime;
}
