import type { EventBus } from '../../events';
import {
  createBeatLevelAudio,
  playOscillatorVoice,
  type BeatLevelAudioStep,
} from '../../engine/audio-kit';
import { createArrangement, hits, oneShot } from '../../engine/arrangement';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { voice } from '../../engine/audio-voices';
import { midiToFreq } from '../../engine/music';
import { createScore, lerp, type SectionMix } from '../../engine/score';
import { createStrandlineVoices } from './audio-voices';
import {
  STRANDLINE_BARS,
  STRANDLINE_BPM,
  STRANDLINE_DURATION,
  STRANDLINE_SCORE_SECTIONS,
  STRANDLINE_STEPS_PER_BAR,
  STRANDLINE_TIME,
  type StrandlineSectionIndex,
} from './timing';

const SIXTEENTH = STRANDLINE_TIME.stepSeconds;
const THIRTYSECOND = SIXTEENTH / 2;
const STEPS_PER_BAR = STRANDLINE_STEPS_PER_BAR;
const LANE_STEPS = 32;

// Pelagic D Dorian -> F Lydian progression (Acts 1–3): luminous, buoyant, sunlit water.
const MAIN_CHORDS = [
  { bass: 38, pad: [50, 57, 60, 64], arp: [62, 65, 69, 72, 76] }, // Dm9
  { bass: 41, pad: [53, 57, 60, 64], arp: [64, 69, 71, 72, 76] }, // Fmaj7#11
  { bass: 43, pad: [55, 59, 62, 64], arp: [62, 67, 69, 71, 74] }, // G6/9
  { bass: 45, pad: [52, 57, 59, 64], arp: [64, 67, 69, 71, 76] }, // Am9
] as const;

// Infested Crown progression (Act 4, Bars 14–21): tauter minor tension around D.
const BOSS_CHORDS = [
  { bass: 38, pad: [50, 57, 60, 65], arp: [62, 65, 69, 72, 74] }, // Dm(add11)
  { bass: 34, pad: [50, 53, 57, 62], arp: [62, 65, 69, 70, 74] }, // Bbmaj7
  { bass: 43, pad: [50, 55, 58, 62], arp: [62, 67, 70, 74, 77] }, // Gm9
  { bass: 45, pad: [52, 55, 57, 62], arp: [64, 67, 69, 74, 76] }, // A7sus4
] as const;

// Serene Resolution (Act 5 / Freed Finale): radiant Dmaj9 / Bm9 / Gmaj7#11 bloom.
const FINALE_CHORDS = [
  { bass: 38, pad: [50, 57, 61, 66], arp: [62, 66, 69, 73, 76] }, // Dmaj9
  { bass: 35, pad: [47, 54, 57, 62], arp: [62, 66, 69, 71, 76] }, // Bm9
  { bass: 43, pad: [55, 59, 62, 66], arp: [62, 66, 69, 71, 74] }, // Gmaj7
  { bass: 45, pad: [52, 57, 61, 66], arp: [64, 66, 69, 73, 76] }, // A6/9
] as const;

type Chord = {
  readonly bass: number;
  readonly pad: readonly number[];
  readonly arp: readonly number[];
};

// Per-section hidden melodic kill lanes (degrees 0–9 into the 10-note live chord lead set).
// Kills unmute consecutive steps of these contours so chained volleys sing real underwater melodies.
const KILL_LANES: Record<StrandlineSectionIndex, readonly number[]> = {
  // Act 1 — Dim Strands: calm, drifting rising-and-falling kelp arch.
  0: [
    0, 1, 2, 3, 2, 1, 2, 4,
    3, 2, 1, 2, 3, 4, 5, 4,
    2, 3, 4, 5, 4, 3, 2, 1,
    2, 3, 5, 6, 5, 4, 3, 2,
  ],
  // Act 2 — Wide Swing / Green Moon: soaring wide intervals like sunlight breaking through water.
  1: [
    0, 2, 4, 5, 7, 5, 4, 2,
    1, 3, 5, 6, 8, 6, 5, 3,
    2, 4, 6, 7, 9, 7, 6, 4,
    5, 6, 7, 8, 7, 5, 4, 2,
  ],
  // Act 3 — Awakening Current: sparkling, rippling broken-chord cascades.
  2: [
    0, 4, 2, 5, 3, 6, 4, 7,
    5, 2, 6, 3, 7, 4, 8, 5,
    4, 7, 5, 8, 6, 9, 7, 5,
    8, 7, 6, 5, 7, 6, 4, 2,
  ],
  // Act 4 — Crown Boss: resolute, bell-like descending peals answered by climbs.
  3: [
    9, 7, 6, 5, 8, 6, 5, 4,
    7, 5, 4, 3, 6, 5, 4, 2,
    4, 5, 6, 7, 5, 6, 7, 8,
    6, 7, 8, 9, 7, 6, 5, 4,
  ],
  // Act 5 — Serene Finale: gentle high glass-chime resolution.
  4: [
    5, 6, 7, 8, 9, 8, 7, 6,
    7, 6, 5, 4, 5, 6, 7, 5,
    4, 5, 6, 7, 8, 7, 6, 5,
    6, 7, 8, 9, 8, 7, 5, 4,
  ],
};

type KillTimbre = {
  oscillator: OscillatorType;
  decay: number;
  cutoff: number;
  gain: number;
  shimmer: number;
};

// Gains tuned for equal perceived loudness across waveforms (sine/triangle warmer than saw).
const SECTION_TIMBRES: Record<StrandlineSectionIndex, {
  kill: KillTimbre;
  lock: { oscillator: OscillatorType; cutoff: number; gain: number };
  fire: { cutoff: number; noise: number };
}> = {
  0: {
    kill: { oscillator: 'sine', decay: 0.48, cutoff: 2600, gain: 0.17, shimmer: 0.25 },
    lock: { oscillator: 'sine', cutoff: 2200, gain: 0.14 },
    fire: { cutoff: 1700, noise: 0.028 },
  },
  1: {
    kill: { oscillator: 'triangle', decay: 0.42, cutoff: 3200, gain: 0.16, shimmer: 0.45 },
    lock: { oscillator: 'triangle', cutoff: 2800, gain: 0.12 },
    fire: { cutoff: 2400, noise: 0.036 },
  },
  2: {
    kill: { oscillator: 'triangle', decay: 0.36, cutoff: 4000, gain: 0.165, shimmer: 0.65 },
    lock: { oscillator: 'triangle', cutoff: 3400, gain: 0.115 },
    fire: { cutoff: 3200, noise: 0.045 },
  },
  3: {
    kill: { oscillator: 'sawtooth', decay: 0.44, cutoff: 2900, gain: 0.085, shimmer: 0.72 },
    lock: { oscillator: 'sawtooth', cutoff: 2100, gain: 0.052 },
    fire: { cutoff: 3600, noise: 0.055 },
  },
  4: {
    kill: { oscillator: 'sine', decay: 0.65, cutoff: 3600, gain: 0.16, shimmer: 0.5 },
    lock: { oscillator: 'sine', cutoff: 2800, gain: 0.12 },
    fire: { cutoff: 2200, noise: 0.025 },
  },
};

export function createAudio(bus: EventBus) {
  return createStrandlineAudio(bus).audio;
}

export const traceStrandlineAudio = createAudioTraceHarness({
  level: 'strandline-gcb3',
  bpm: STRANDLINE_BPM,
  stepSeconds: SIXTEENTH,
  defaultSeconds: STRANDLINE_DURATION,
  createAudio: createStrandlineAudio,
});

function createStrandlineAudio(bus: EventBus, trace?: AudioTraceSink) {
  let ctx: AudioContext | null = null;
  let parentId = -1;
  let parentMaxHp = 12;
  let sereneActive = false;
  const activeBroodIds = new Set<number>();

  const score = createScore<Chord, StrandlineSectionIndex>({
    bpm: STRANDLINE_BPM,
    stepsPerBar: STEPS_PER_BAR,
    chords: MAIN_CHORDS,
    barsPerChord: 2,
    alternateChordSets: [
      { fromBar: STRANDLINE_BARS.crownBoss, toBar: STRANDLINE_BARS.finale, chords: BOSS_CHORDS, barsPerChord: 2 },
      { fromBar: STRANDLINE_BARS.finale, chords: FINALE_CHORDS, barsPerChord: 2 },
    ],
    sections: STRANDLINE_SCORE_SECTIONS,
    killLanes: KILL_LANES,
  });

  const runtime = createBeatLevelAudio({
    bus,
    trace,
    bpm: STRANDLINE_BPM,
    stepSeconds: SIXTEENTH,
    stepsPerBar: STEPS_PER_BAR,
    volumeScale: 0.82,
    score,
    runAlignment: 'bar',
    beatNumber: 'absolute',
    mix: {
      compressor: { threshold: -17, ratio: 4.5, attack: 0.008, release: 0.25 },
      delay: { time: SIXTEENTH * 3, feedback: 0.36, dampHz: 2800, sendGain: 0.88 },
      reverb: { seconds: 2.4, decay: 2.3, level: 0.32 },
      noiseSeconds: 2.2,
    },
    onPostBuild(context) {
      ctx = context;
    },
    onStep: scheduleStep,
    onRunStart() {
      score.clearOverride();
      parentId = -1;
      parentMaxHp = 12;
      sereneActive = false;
      activeBroodIds.clear();
    },
    onRunEnd() {
      score.clearOverride();
      sereneActive = false;
      const context = runtime.context();
      if (context) {
        voices.oceanPad(context.currentTime + 0.06, [50, 57, 61, 66], 5.2, 1100, 0.9);
      }
    },
    onDispose() {
      ctx = null;
    },
  });

  const voices = createStrandlineVoices({ trace, context: () => ctx, mix: runtime.mix });
  const { subPulse, waterRim, tideHat, currentBass, oceanPad, kelpHarp, droplet, oceanSwell, noiseHit } = voices;
  const sfxDest = () => runtime.mix()?.sfx ?? runtime.mix()?.master ?? null;

  // ---- Player voices ------------------------------------------------------

  const killLeadVoice = voice<{ timbre: KillTimbre }>({
    oscillators: [{ type: ({ timbre }) => timbre.oscillator, gain: ({ timbre }) => timbre.gain }],
    duration: ({ timbre }) => timbre.decay,
    stopPadding: 0.06,
    filter: { type: 'lowpass', cutoff: ({ timbre }) => timbre.cutoff },
    envelope: { attack: 0.004, decay: ({ timbre }) => timbre.decay },
  });

  const killBodyVoice = voice<{ decay: number; gain: number }>({
    oscillators: [{ type: 'sine', octave: -1, gain: 0.52 }],
    duration: ({ decay }) => decay,
    stopPadding: 0.05,
    gainAutomation: (time, gain, { decay }) => [
      { type: 'set', value: gain, time },
      { type: 'exponentialRamp', value: 0.001, time: time + decay * 0.85 },
    ],
  });

  const killShimmerVoice = voice<{ decay: number; gain: number }>({
    oscillators: [{ type: 'sine', octave: 1, gain: 0.34 }],
    duration: ({ decay }) => decay * 1.15,
    stopPadding: 0.06,
    envelope: { attack: 0.006, decay: ({ decay }) => decay * 1.15 },
  });

  const lockVoice = voice<{ oscillator: OscillatorType; cutoff: number; gainValue: number; lockCount: number }>({
    oscillators: [{ type: ({ oscillator }) => oscillator, gain: ({ gainValue }) => gainValue }],
    duration: 0.13,
    stopPadding: 0.03,
    filter: { type: 'lowpass', cutoff: ({ cutoff, lockCount }) => cutoff + lockCount * 220 },
    envelope: { attack: 0.003, decay: 0.13 },
  });

  const fireVoice = voice<{ cutoff: number }>({
    oscillators: [{ type: 'triangle', gain: 0.12 }],
    duration: 0.1,
    stopPadding: 0.03,
    filter: { type: 'lowpass', cutoff: ({ cutoff }) => cutoff },
    envelope: { attack: 0.003, decay: 0.1 },
  });

  const rejectVoice = voice<{ vel: number }>({
    oscillators: [{ type: 'sawtooth' }],
    duration: 0.24,
    stopPadding: 0.03,
    filter: {
      type: 'bandpass',
      Q: 4.5,
      frequencyAutomation: (time) => [
        { type: 'set', value: 860, time },
        { type: 'exponentialRamp', value: 290, time: time + 0.2 },
      ],
    },
    gainAutomation: (time, _gain, { vel }) => [
      { type: 'set', value: vel, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.23 },
    ],
  });

  // ---- Arrangements -------------------------------------------------------

  const blankBar = '................';
  const padEven = 'P...............' + blankBar;
  const padOdd = blankBar + 'P...............';

  const padTrack = (fromBar: number, cutoff: number, vel = 1) =>
    hits<Chord>(fromBar % 2 === 0 ? padEven : padOdd, { P: 1 }, ({ time, chord }) => {
      oceanPad(time, chord.pad, STEPS_PER_BAR * 2 * SIXTEENTH * 1.06, cutoff, vel);
    });

  const ambientArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS_PER_BAR,
    chordAt: score.chordAt,
    sections: [{
      name: 'ambient',
      fromBar: 0,
      tracks: [
        padTrack(0, 620, 0.85),
        hits('D.......d.......', { D: 0.55, d: 0.38 }, ({ time, step, chord }, vel) => {
          droplet(time, chord.arp[(step / 4) % chord.arp.length] + 12, vel, 0.72);
        }),
      ],
    }],
  });

  const sereneArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS_PER_BAR,
    chordAt: (pos) => FINALE_CHORDS[Math.floor(Math.floor(pos / STEPS_PER_BAR) / 2) % FINALE_CHORDS.length],
    sections: [{
      name: 'serene-drift',
      fromBar: 0,
      tracks: [
        padTrack(0, 1380, 1.15),
        // Slow warm jellyfish heartbeat pulse on bar downbeat only.
        hits('K...............' + blankBar, { K: 0.52 }, ({ time }, vel) => {
          subPulse(time, vel, false);
        }),
        // Sparse sunlit high droplets drifting peacefully.
        hits('....D.......d...' + '..d.......D.....', { D: 0.56, d: 0.36 }, ({ time, position, chord }, vel) => {
          const note = chord.arp[position % chord.arp.length] + 12;
          droplet(time, note, vel, 0.88);
        }),
      ],
    }],
  });

  const runArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS_PER_BAR,
    chordAt: score.chordAt,
    trace,
    emitSections: true,
    sections: [
      // Act 1 (Bars 0–4): Dim Strands — slow half-time aquatic pulse, hushed dark pad, sparse droplets.
      {
        name: 'dim-strands',
        fromBar: STRANDLINE_BARS.dimStrands,
        toBar: STRANDLINE_BARS.wideSwing,
        tracks: [
          padTrack(STRANDLINE_BARS.dimStrands, 540, 0.88),
          hits('K.......k.......', { K: 0.86, k: 0.48 }, ({ time }, vel) => subPulse(time, vel, false)),
          hits('....d.......d...', { d: 0.45 }, ({ time, bar, step, chord }, vel) => {
            droplet(time, chord.arp[(bar + step / 4) % chord.arp.length], vel, 0.62);
          }),
          hits('B.........b.....', { B: 0.7, b: 0.48 }, ({ time, chord }, vel) => {
            currentBass(time, chord.bass, vel, 460, 0.44);
          }),
        ],
      },
      // Act 2 (Bars 4–8): Wide Swing & Green Moon — warmer brighter pad, rolling marimba bass, gentle rim & harp!
      {
        name: 'wide-swing',
        fromBar: STRANDLINE_BARS.wideSwing,
        toBar: STRANDLINE_BARS.diveBack,
        tracks: [
          padTrack(STRANDLINE_BARS.wideSwing, 960, 1.0),
          hits('K...k...K...k...', { K: 0.9, k: 0.62 }, ({ time }, vel) => subPulse(time, vel, false)),
          hits('....R.......R...', { R: 0.68 }, ({ time }, vel) => waterRim(time, vel)),
          hits('..h...h...h...h.', { h: 0.045 }, ({ time }, vel) => tideHat(time, vel, false)),
          hits('B..b..u.B..b..f.', { B: 0.88, b: 0.66, u: 0.62, f: 0.64 }, ({ time, chord }, vel, sym) => {
            const offset = sym === 'u' ? 12 : sym === 'f' ? 7 : 0;
            currentBass(time, chord.bass + offset, vel, 760, 0.34);
          }),
          hits('H.h.H.h.H.h.H.h.', { H: 0.56, h: 0.38 }, ({ time, step, chord }, vel) => {
            const order = [0, 2, 1, 4, 3, 1, 2, 0];
            kelpHarp(time, chord.arp[order[(step / 2) % order.length]] - 12, vel, 2100);
          }),
        ],
      },
      // Act 3a (Bars 8–11): Diving Back In — vibrant sunlit pads, crisp aquatic kit, shimmering 16th-note harp!
      {
        name: 'dive-back',
        fromBar: STRANDLINE_BARS.diveBack,
        toBar: STRANDLINE_BARS.awakening,
        tracks: [
          padTrack(STRANDLINE_BARS.diveBack, 1340, 1.06),
          hits('K...k...K...k...', { K: 0.98, k: 0.84 }, ({ time }, vel) => subPulse(time, vel, true)),
          hits('....R.......R..r', { R: 0.92, r: 0.45 }, ({ time }, vel) => waterRim(time, vel)),
          hits('h.O.h.h.h.O.h.h.', { h: 0.048, O: 0.095 }, ({ time }, vel, sym) => tideHat(time, vel, sym === 'O')),
          hits('B..b..u.b..b..f.', { B: 0.96, b: 0.74, u: 0.72, f: 0.74 }, ({ time, chord }, vel, sym) => {
            const offset = sym === 'u' ? 12 : sym === 'f' ? 7 : 0;
            currentBass(time, chord.bass + offset, vel, 980, 0.3);
          }),
          hits('HhHhHhHhHhHhHhHh', { H: 0.62, h: 0.36 }, ({ time, step, chord }, vel) => {
            const order = [0, 2, 4, 2, 1, 3, 4, 1];
            kelpHarp(time, chord.arp[order[step % order.length]] - 12, vel, 2650);
          }),
        ],
      },
      // Act 3b (Bars 11–14): Awakening — brightest luminous chorus before the Crown + ocean swell into Boss!
      {
        name: 'awakening',
        fromBar: STRANDLINE_BARS.awakening,
        toBar: STRANDLINE_BARS.crownBoss,
        tracks: [
          padTrack(STRANDLINE_BARS.awakening, 1680, 1.12),
          hits('K...k...K...k.k.', { K: 1.0, k: 0.88 }, ({ time }, vel) => subPulse(time, vel, true)),
          hits('....R.......R.r.', { R: 1.0, r: 0.56 }, ({ time }, vel) => waterRim(time, vel)),
          hits('hhOhhhOhhhOhhhOh', { h: 0.052, O: 0.11 }, ({ time }, vel, sym) => tideHat(time, vel, sym === 'O')),
          hits('B..b..u.B..b..f.', { B: 1.0, b: 0.8, u: 0.78, f: 0.8 }, ({ time, chord }, vel, sym) => {
            const offset = sym === 'u' ? 12 : sym === 'f' ? 7 : 0;
            currentBass(time, chord.bass + offset, vel, 1180, 0.28);
          }),
          hits('HhHhHhHhHhHhHhHh', { H: 0.74, h: 0.44 }, ({ time, step, chord }, vel) => {
            const order = [0, 2, 4, 3, 1, 4, 2, 3];
            kelpHarp(time, chord.arp[order[step % order.length]] - 12, vel, 3100);
          }),
          oneShot(2, 0, ({ time }) => oceanSwell(time, STEPS_PER_BAR * SIXTEENTH)),
        ],
      },
      // Act 4 (Bars 14–21): Crown Boss — taut rhythmic infestation tension.
      {
        name: 'crown-boss',
        fromBar: STRANDLINE_BARS.crownBoss,
        toBar: STRANDLINE_BARS.finale,
        tracks: [
          padTrack(STRANDLINE_BARS.crownBoss, 1120, 1.04),
          hits('K...k..kK...k.k.', { K: 1.0, k: 0.86 }, ({ time }, vel) => subPulse(time, vel, true)),
          hits('....R.......R...', { R: 0.96 }, ({ time }, vel) => waterRim(time, vel)),
          hits('hhOhhhOhhhOhhhOh', { h: 0.056, O: 0.115 }, ({ time }, vel, sym) => tideHat(time, vel, sym === 'O')),
          hits('B.b.B.b.u.b.f.b.', { B: 0.98, b: 0.7, u: 0.78, f: 0.76 }, ({ time, chord }, vel, sym) => {
            const offset = sym === 'u' ? 12 : sym === 'f' ? 7 : 0;
            currentBass(time, chord.bass + offset, vel, 1040, 0.22);
          }),
          hits('H.h.H.h.H.h.H.h.', { H: 0.62, h: 0.42 }, ({ time, step, chord }, vel) => {
            const order = [0, 3, 2, 4, 1, 3, 2, 0];
            kelpHarp(time, chord.arp[order[(step / 2) % order.length]] - 12, vel, 2300);
          }),
        ],
      },
      // Act 5 (Bars 21–24): Serene Resolution — stripped back to glowing Dmaj9 pad & soft pulse.
      {
        name: 'finale',
        fromBar: STRANDLINE_BARS.finale,
        tracks: [
          padTrack(STRANDLINE_BARS.finale, 1420, 1.15),
          hits('K...............' + blankBar, { K: 0.5 }, ({ time }, vel) => subPulse(time, vel, false)),
          hits('....D.......d...', { D: 0.58, d: 0.38 }, ({ time, step, chord }, vel) => {
            droplet(time, chord.arp[(step / 4) % chord.arp.length] + 12, vel, 0.86);
          }),
        ],
      },
    ],
  });

  function scheduleStep({ position, time, mode }: BeatLevelAudioStep) {
    if (mode === 'ambient') {
      ambientArrangement.schedule(position, time);
      return;
    }
    if (sereneActive) {
      sereneArrangement.schedule(position, time);
      return;
    }
    runArrangement.schedule(position, time);
  }

  // ---- Player musical action sounds ---------------------------------------

  function playKillMelody(time: number, position: number, mixSec: SectionMix<StrandlineSectionIndex>, chain: number) {
    const output = sfxDest();
    const audioMix = runtime.mix();
    if (!ctx || !output) return;
    const sends = [
      ...(audioMix?.delaySend ? [{ destination: audioMix.delaySend, gain: 0.46 }] : []),
      ...(audioMix?.reverbSend ? [{ destination: audioMix.reverbSend, gain: 0.3 }] : []),
    ];

    const laneSection = mixSec.t >= 0.5 ? mixSec.to : mixSec.from;
    const degree = KILL_LANES[laneSection][position % LANE_STEPS];
    const lead = score.leadSetAt(position);
    const midi = lead[degree % lead.length];

    const fromT = SECTION_TIMBRES[mixSec.from].kill;
    const toT = SECTION_TIMBRES[mixSec.to].kill;
    const vel = Math.min(1.32, 1 + chain * 0.11);
    const decay = lerp(fromT.decay, toT.decay, mixSec.t);
    const gain = lerp(fromT.gain, toT.gain, mixSec.t);
    const shimmer = lerp(fromT.shimmer, toT.shimmer, mixSec.t);

    const layers: Array<[KillTimbre, number]> = mixSec.from === mixSec.to
      ? [[toT, 1]]
      : [[fromT, 1 - mixSec.t], [toT, mixSec.t]];

    for (const [timbre, weight] of layers) {
      if (weight < 0.02) continue;
      killLeadVoice.play({
        context: ctx,
        time,
        midi,
        timbre,
        velocity: vel,
        weight,
        destination: output,
        sends,
      });
    }

    killBodyVoice.play({ context: ctx, time, midi, decay, gain, velocity: vel, destination: output });
    if (chain >= 2) {
      killShimmerVoice.play({
        context: ctx,
        time,
        midi,
        decay,
        gain: gain * 0.9,
        velocity: vel,
        destination: output,
        sends,
      });
    }
    noiseHit(time, 0.036 * shimmer + 0.02, 0.06, 'highpass', 5400, output);
  }

  function playWebbingDiebackChime() {
    const output = sfxDest();
    const audioMix = runtime.mix();
    if (!ctx || !output) return;
    const time = score.nextGridTime(ctx.currentTime, 1);
    const sends = [
      ...(audioMix?.delaySend ? [{ destination: audioMix.delaySend, gain: 0.5 }] : []),
      ...(audioMix?.reverbSend ? [{ destination: audioMix.reverbSend, gain: 0.42 }] : []),
    ];
    // Radiant ascending green-gold Lydian harp bloom as violet webbing dissolves!
    [62, 66, 69, 73, 76, 81].forEach((midi, i) => {
      if (!ctx) return;
      const at = time + i * THIRTYSECOND * 1.5;
      playOscillatorVoice({
        context: ctx,
        time: at,
        stopTime: at + 0.55,
        oscillatorType: 'triangle',
        frequency: midiToFreq(midi),
        filter: { type: 'lowpass', frequency: 3800 },
        gainAutomation: [
          { type: 'set', value: 0.001, time: at },
          { type: 'linearRamp', value: 0.12 - i * 0.008, time: at + 0.01 },
          { type: 'exponentialRamp', value: 0.001, time: at + 0.5 },
        ],
        destination: output,
        sends,
      });
    });
    noiseHit(time, 0.08, 0.28, 'bandpass', 2800, output);
  }

  function playParentHit(intensity: number) {
    const output = sfxDest();
    const audioMix = runtime.mix();
    if (!ctx || !output) return;
    const time = score.nextGridTime(ctx.currentTime, 0.5);
    const pos = score.arrangementPositionAt(time);
    const chord = score.chordAt(pos);
    const sends = [
      ...(audioMix?.delaySend ? [{ destination: audioMix.delaySend, gain: 0.42 }] : []),
      ...(audioMix?.reverbSend ? [{ destination: audioMix.reverbSend, gain: 0.35 }] : []),
    ];

    // Deep resonant ocean-bell impact climbing in intensity as you tear it loose.
    const rootFreq = midiToFreq(chord.bass + 12);
    playOscillatorVoice({
      context: ctx,
      time,
      stopTime: time + 0.46,
      oscillatorType: 'sine',
      frequency: rootFreq * 2.5,
      frequencyAutomation: [{ type: 'exponentialRamp', value: rootFreq, time: time + 0.11 }],
      gainAutomation: [
        { type: 'set', value: 0.28 + 0.16 * intensity, time },
        { type: 'exponentialRamp', value: 0.001, time: time + 0.42 },
      ],
      destination: output,
    });

    const lead = score.leadSetAt(pos);
    const beaconMidi = lead[Math.min(lead.length - 1, Math.floor(intensity * lead.length))];
    playOscillatorVoice({
      context: ctx,
      time,
      stopTime: time + 0.52,
      oscillatorType: 'triangle',
      frequency: midiToFreq(beaconMidi + 12),
      filter: { type: 'lowpass', frequency: 2400 + 2400 * intensity },
      gainAutomation: [
        { type: 'set', value: 0.09 + 0.08 * intensity, time },
        { type: 'exponentialRamp', value: 0.001, time: time + 0.48 },
      ],
      destination: output,
      sends,
    });
    noiseHit(time, 0.1 + 0.07 * intensity, 0.07, 'bandpass', 1500, output);
  }

  function playSereneFinaleBloom() {
    const output = sfxDest();
    const audioMix = runtime.mix();
    if (!ctx || !output) return;
    const time = score.nextGridTime(ctx.currentTime, 2);
    audioMix?.duckAt(time, 0.18, 2.2);

    const sends = [
      ...(audioMix?.delaySend ? [{ destination: audioMix.delaySend, gain: 0.52 }] : []),
      ...(audioMix?.reverbSend ? [{ destination: audioMix.reverbSend, gain: 0.58 }] : []),
    ];

    // Deep releasing sub-breath on D2 (73.4 Hz) -> D1 (36.7 Hz)
    playOscillatorVoice({
      context: ctx,
      time,
      stopTime: time + 1.4,
      oscillatorType: 'sine',
      frequency: 146.8,
      frequencyAutomation: [{ type: 'exponentialRamp', value: 73.4, time: time + 0.55 }],
      gainAutomation: [
        { type: 'set', value: 0.44, time },
        { type: 'exponentialRamp', value: 0.001, time: time + 1.3 },
      ],
      destination: output,
    });

    // Radiant Dmaj9 sunlit ocean chord blooming wide!
    for (const midi of [50, 57, 61, 66, 69, 73]) {
      for (const detune of [-5, 5]) {
        playOscillatorVoice({
          context: ctx,
          time,
          stopTime: time + 3.2,
          oscillatorType: 'triangle',
          frequency: midiToFreq(midi),
          detune,
          filter: {
            type: 'lowpass',
            frequencyAutomation: [
              { type: 'set', value: 640, time },
              { type: 'linearRamp', value: 2600, time: time + 1.2 },
              { type: 'linearRamp', value: 1100, time: time + 3.0 },
            ],
          },
          gainAutomation: [
            { type: 'set', value: 0.001, time },
            { type: 'linearRamp', value: 0.048, time: time + 0.25 },
            { type: 'exponentialRamp', value: 0.001, time: time + 3.1 },
          ],
          destination: output,
          sends,
        });
      }
    }

    // Serene crystalline descending chime peal (D major pentatonic + major 7th)
    [86, 85, 81, 78, 76, 74, 69].forEach((midi, i) => {
      if (!ctx) return;
      const at = time + i * SIXTEENTH * 1.5;
      playOscillatorVoice({
        context: ctx,
        time: at,
        stopTime: at + 0.95,
        oscillatorType: 'sine',
        frequency: midiToFreq(midi),
        gainAutomation: [
          { type: 'set', value: 0.11 - i * 0.008, time: at },
          { type: 'exponentialRamp', value: 0.001, time: at + 0.88 },
        ],
        destination: output,
        sends,
      });
    });
    noiseHit(time, 0.09, 0.65, 'highpass', 4800, output);
  }

  // ---- Bus bindings -------------------------------------------------------

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'parent-core') {
      parentId = enemyId;
      score.overrideSection(3);
      if (ctx) {
        const time = score.nextGridTime(ctx.currentTime, 2);
        oceanSwell(time, 1.4);
      }
    } else if (kind === 'broodling') {
      activeBroodIds.add(enemyId);
    }
  });

  bus.on('bossphase', ({ phase }) => {
    if (phase === 'destroyed') {
      sereneActive = true;
      score.overrideSection(4);
      playSereneFinaleBloom();
    }
  });

  bus.on('lock', ({ lockCount }) => {
    const output = sfxDest();
    const audioMix = runtime.mix();
    if (!ctx || !output) return;
    const time = score.quantizePlayerAction(ctx.currentTime);
    const pos = score.arrangementPositionAt(time);
    const lead = score.leadSetAt(pos);
    const midi = lead[Math.min(lead.length - 1, Math.max(0, lockCount - 1))];
    const mixSec = score.sectionMixAt(pos);
    const sends = audioMix?.delaySend ? [{ destination: audioMix.delaySend, gain: 0.34 }] : undefined;

    for (const [section, weight] of score.sectionLayers(mixSec)) {
      if (weight < 0.02) continue;
      const lockSpec = SECTION_TIMBRES[section].lock;
      lockVoice.play({
        context: ctx,
        time,
        midi,
        oscillator: lockSpec.oscillator,
        cutoff: lockSpec.cutoff,
        gainValue: lockSpec.gain,
        lockCount,
        weight,
        destination: output,
        sends,
      });
    }
  });

  bus.on('fire', () => {
    const output = sfxDest();
    if (!ctx || !output) return;
    const time = score.quantizePlayerAction(ctx.currentTime);
    const pos = score.arrangementPositionAt(time);
    const mixSec = score.sectionMixAt(pos);
    const cutoff = lerp(SECTION_TIMBRES[mixSec.from].fire.cutoff, SECTION_TIMBRES[mixSec.to].fire.cutoff, mixSec.t);
    const noise = lerp(SECTION_TIMBRES[mixSec.from].fire.noise, SECTION_TIMBRES[mixSec.to].fire.noise, mixSec.t);
    const root = score.chordAt(pos).bass;

    fireVoice.play({
      context: ctx,
      time,
      midi: root + 36,
      cutoff,
      frequencyAutomation: [{ type: 'exponentialRamp', value: midiToFreq(root + 24), time: time + 0.085 }],
      destination: output,
    });
    noiseHit(time, noise, 0.028, 'bandpass', 2800, output);
  });

  bus.on('hit', ({ lethal, enemyId, hitPointsRemaining }) => {
    const output = sfxDest();
    const audioMix = runtime.mix();
    if (lethal || !ctx || !output) return;
    if (enemyId === parentId) {
      parentMaxHp = Math.max(parentMaxHp, hitPointsRemaining + 1);
      playParentHit(1 - hitPointsRemaining / parentMaxHp);
      return;
    }
    // Non-lethal chip on 2-HP broodsac: delicate chord glass tap.
    const time = score.nextGridTime(ctx.currentTime, 0.5);
    const arp = score.chordAt(score.arrangementPositionAt(time)).arp;
    const sends = audioMix?.delaySend ? [{ destination: audioMix.delaySend, gain: 0.35 }] : undefined;
    [0, 2].forEach((idx, i) => {
      if (!ctx) return;
      const at = time + i * THIRTYSECOND;
      playOscillatorVoice({
        context: ctx,
        time: at,
        stopTime: at + 0.16,
        oscillatorType: 'triangle',
        frequency: midiToFreq(arp[idx] + 12),
        filter: { type: 'lowpass', frequency: 3400 },
        gainAutomation: [
          { type: 'set', value: 0.085, time: at },
          { type: 'exponentialRamp', value: 0.001, time: at + 0.14 },
        ],
        destination: output,
        sends,
      });
    });
    noiseHit(time, 0.035, 0.03, 'highpass', 4800, output);
  });

  bus.on('kill', ({ enemyId, indexInVolley }) => {
    if (activeBroodIds.delete(enemyId) && activeBroodIds.size === 0) {
      playWebbingDiebackChime();
    }
    if (!ctx) return;
    if (enemyId === parentId) return; // bossphase:'destroyed' triggers the serene finale bloom
    const kill = score.nextKill(ctx.currentTime);
    const pos = Math.max(0, kill.step - score.arrangementStart);
    playKillMelody(kill.time, pos, score.sectionMixAt(pos), indexInVolley ?? 0);
  });

  bus.on('volley', ({ size, kills }) => {
    const audioMix = runtime.mix();
    if (!ctx || !audioMix?.duck || kills < 4 || kills < size) return;
    const time = score.nextGridTime(ctx.currentTime, 4);
    const chord = score.chordAt(score.arrangementPositionAt(time));
    const sends = [
      ...(audioMix.delaySend ? [{ destination: audioMix.delaySend, gain: 0.45 }] : []),
      ...(audioMix.reverbSend ? [{ destination: audioMix.reverbSend, gain: 0.35 }] : []),
    ];
    for (const midi of chord.pad) {
      playOscillatorVoice({
        context: ctx,
        time,
        stopTime: time + 0.65,
        oscillatorType: 'triangle',
        frequency: midiToFreq(midi + 12),
        filter: { type: 'lowpass', frequency: 2800 },
        gainAutomation: [
          { type: 'set', value: 0.06, time },
          { type: 'exponentialRamp', value: 0.001, time: time + 0.6 },
        ],
        destination: audioMix.duck,
        sends,
      });
    }
    noiseHit(time, 0.07, 0.25, 'highpass', 5600, audioMix.duck);
  });

  bus.on('reject', () => {
    const output = sfxDest();
    if (!ctx || !output) return;
    const time = ctx.currentTime;
    // Dissonant sickly-violet underwater rejection buzz + muffled thud.
    rejectVoice.play({
      context: ctx,
      time,
      frequency: 277,
      frequencyAutomation: [{ type: 'exponentialRamp', value: 98, time: time + 0.2 }],
      vel: 0.16,
      destination: output,
    });
    rejectVoice.play({
      context: ctx,
      time: time + 0.026,
      frequency: 196,
      frequencyAutomation: [{ type: 'exponentialRamp', value: 69, time: time + 0.22 }],
      vel: 0.12,
      destination: output,
    });
    noiseHit(time, 0.13, 0.08, 'bandpass', 620, output);
  });

  bus.on('playerhit', () => {
    const output = sfxDest();
    if (!ctx || !output) return;
    const time = ctx.currentTime;
    // Deep cavitation thump + dissonant sting tritone.
    playOscillatorVoice({
      context: ctx,
      time,
      stopTime: time + 0.42,
      oscillatorType: 'sine',
      frequency: 98,
      frequencyAutomation: [{ type: 'exponentialRamp', value: 32, time: time + 0.28 }],
      gainAutomation: [
        { type: 'set', value: 0.42, time },
        { type: 'exponentialRamp', value: 0.001, time: time + 0.4 },
      ],
      destination: output,
    });
    for (const midi of [61, 67]) {
      playOscillatorVoice({
        context: ctx,
        time,
        stopTime: time + 0.26,
        oscillatorType: 'sawtooth',
        frequency: midiToFreq(midi),
        filter: { type: 'lowpass', frequency: 1400 },
        gainAutomation: [
          { type: 'set', value: 0.075, time },
          { type: 'exponentialRamp', value: 0.001, time: time + 0.24 },
        ],
        destination: output,
      });
    }
    noiseHit(time, 0.18, 0.16, 'bandpass', 820, output);
  });

  bus.on('miss', ({ enemyId }) => {
    activeBroodIds.delete(enemyId);
    const output = sfxDest();
    if (!ctx || !output) return;
    const time = ctx.currentTime;
    playOscillatorVoice({
      context: ctx,
      time,
      stopTime: time + 0.16,
      oscillatorType: 'sine',
      frequency: 155,
      frequencyAutomation: [{ type: 'exponentialRamp', value: 78, time: time + 0.13 }],
      gainAutomation: [
        { type: 'set', value: 0.045, time },
        { type: 'exponentialRamp', value: 0.001, time: time + 0.14 },
      ],
      destination: output,
    });
  });

  return runtime;
}
