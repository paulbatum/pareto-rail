import type { EventBus } from '../../events';
import {
  createBeatLevelAudio,
  type BeatLevelAudioStep,
} from '../../engine/audio-kit';
import { voice } from '../../engine/audio-voices';
import { createArrangement, fn, hits, oneShot } from '../../engine/arrangement';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { midiToFreq } from '../../engine/music';
import { createScore, lerp } from '../../engine/score';
import { createBroadsideVoices, type BroadsideKillTimbre } from './audio-voices';
import {
  BROADSIDE_BPM,
  BROADSIDE_DURATION,
  BROADSIDE_SCORE_SECTIONS,
  BROADSIDE_STEPS_PER_BAR,
  BROADSIDE_TIME,
  type BroadsideSectionIndex,
} from './timing';

// BROADSIDE — Full space-opera orchestral score in D minor -> heroic D Major victory.
//
//   Section 0 (bars  0–5):  Launch & Through the Gaps — soaring horns, timpani march, spiccato strings.
//   Section 1 (bars  6–10): Friendly Broadside Flank — full orchestral swell + broadside cannon booms.
//   Section 2 (bars 11–12): Eye of the Battle — drops to near silence: trembling high strings & heartbeat timpani.
//   Section 3 (bars 13–17): Enemy Warship Belly Run — fierce Phrygian low brass & urgent spiccato assault.
//   Section 4 (bars 18–22): Flagship Phase 1 (Shield Pass) — imperial brass menace over driving timpani.
//   Section 5 (bars 23–28): Turnaround & Trench Dive — climbing harmonic urgency, snare rolls, heroic horns.
//   Section 6 (bars 29–32): Victory Pull-Out — glorious D Major fanfare resolving on bar 32.
//
// Player actions are transport-quantized and pitched from the live harmony.
// Chained kills perform written per-section soloist melodic runs in open upper-mid register.

const SIXTEENTH = BROADSIDE_TIME.stepSeconds;
const STEPS_PER_BAR = BROADSIDE_STEPS_PER_BAR;

type BroadsideChord = {
  bass: number;
  fifth: number;
  pad: readonly number[];
  arp: readonly number[];
};

// Primary heroic D minor battle progression (bars 0..10 & turnaround)
const HEROIC_CHORDS: readonly BroadsideChord[] = [
  { bass: 38, fifth: 45, pad: [50, 57, 62, 65], arp: [62, 65, 69, 74] }, // Dm
  { bass: 34, fifth: 41, pad: [46, 53, 58, 62], arp: [62, 65, 70, 74] }, // Bbmaj7
  { bass: 36, fifth: 43, pad: [48, 55, 60, 64], arp: [60, 64, 67, 72] }, // C
  { bass: 33, fifth: 40, pad: [45, 52, 57, 61], arp: [61, 64, 69, 73] }, // A7
];

// Eye of the Battle (bars 11..12): suspended, hollow tension
const EYE_CHORDS: readonly BroadsideChord[] = [
  { bass: 43, fifth: 50, pad: [55, 62, 65, 69], arp: [67, 70, 74, 77] }, // Gm9
  { bass: 45, fifth: 52, pad: [57, 62, 64, 69], arp: [69, 74, 76, 81] }, // Asus4
];

// Enemy Dreadnought & Flagship Phrygian menace (bars 13..22)
const IMPERIAL_CHORDS: readonly BroadsideChord[] = [
  { bass: 38, fifth: 45, pad: [50, 57, 62, 65], arp: [62, 65, 69, 74] }, // Dm
  { bass: 39, fifth: 46, pad: [51, 58, 63, 67], arp: [63, 67, 70, 75] }, // Eb (Phrygian!)
  { bass: 43, fifth: 50, pad: [55, 62, 67, 70], arp: [67, 70, 74, 79] }, // Gm
  { bass: 33, fifth: 40, pad: [45, 52, 57, 61], arp: [61, 64, 69, 73] }, // A7
];

// Turnaround & Trench Dive climb (bars 23..28)
const TRENCH_CHORDS: readonly BroadsideChord[] = [
  { bass: 34, fifth: 41, pad: [46, 53, 58, 62], arp: [62, 65, 70, 74] }, // Bb
  { bass: 36, fifth: 43, pad: [48, 55, 60, 64], arp: [64, 67, 72, 76] }, // C
  { bass: 38, fifth: 45, pad: [50, 57, 62, 65], arp: [65, 69, 74, 77] }, // Dm
  { bass: 41, fifth: 48, pad: [53, 60, 65, 69], arp: [65, 69, 72, 77] }, // F
  { bass: 43, fifth: 50, pad: [55, 62, 67, 70], arp: [67, 70, 74, 79] }, // Gm
  { bass: 33, fifth: 40, pad: [45, 52, 57, 61], arp: [61, 64, 69, 73] }, // A7
];

// Victory Pull-Out modulation to glorious D Major! (bars 29..32)
const VICTORY_CHORDS: readonly BroadsideChord[] = [
  { bass: 34, fifth: 41, pad: [46, 53, 58, 62], arp: [62, 65, 70, 74] }, // Bb
  { bass: 36, fifth: 43, pad: [48, 55, 60, 64], arp: [64, 67, 72, 76] }, // C
  { bass: 38, fifth: 45, pad: [50, 57, 62, 66], arp: [62, 66, 69, 74] }, // D Major!
  { bass: 38, fifth: 45, pad: [50, 57, 62, 66], arp: [66, 69, 74, 78] }, // D Major high
];

// Per-section melodic kill lanes (degrees 0..7 into chord leadSet)
const KILL_LANES: Record<BroadsideSectionIndex, readonly number[]> = {
  // 0: Launch & Gaps — heroic rising fanfare leaps
  0: [
    0, 2, 3, 4, 3, 2, 4, 5,
    4, 5, 6, 7, 6, 5, 4, 3,
    2, 3, 4, 6, 5, 4, 3, 2,
    4, 5, 6, 7, 6, 4, 5, 7,
  ],
  // 1: Friendly Broadside — bold brass broken-chord sweeps
  1: [
    0, 3, 4, 7, 6, 4, 5, 7,
    2, 4, 6, 7, 5, 3, 4, 6,
    0, 4, 5, 7, 6, 5, 4, 2,
    3, 5, 6, 7, 6, 7, 5, 4,
  ],
  // 2: Eye of the Battle — delicate, lyrical harp arch in the hush
  2: [
    4, 5, 6, 5, 4, 3, 4, 5,
    6, 7, 6, 5, 4, 2, 3, 4,
    5, 6, 7, 6, 5, 4, 3, 2,
    3, 4, 5, 6, 5, 4, 3, 2,
  ],
  // 3: Enemy Belly Run — razor-sharp octave plunges & climbs
  3: [
    0, 4, 1, 5, 2, 6, 3, 7,
    7, 3, 6, 2, 5, 1, 4, 0,
    1, 5, 2, 6, 3, 7, 4, 6,
    7, 6, 5, 4, 6, 7, 5, 3,
  ],
  // 4: Flagship Shield Pass — tolling imperial bell/brass descent & surge
  4: [
    7, 6, 5, 4, 6, 5, 4, 3,
    4, 5, 6, 7, 6, 5, 4, 2,
    3, 4, 5, 6, 7, 6, 5, 4,
    5, 6, 7, 6, 7, 5, 4, 3,
  ],
  // 5: Turnaround & Trench Dive — relentless heroic ascent
  5: [
    0, 1, 2, 3, 4, 5, 6, 7,
    4, 5, 6, 7, 6, 5, 6, 7,
    2, 3, 4, 5, 6, 7, 6, 5,
    4, 6, 5, 7, 6, 7, 6, 7,
  ],
  // 6: Victory Pull-Out — radiant major fanfare resolution
  6: [
    4, 5, 6, 7, 6, 7, 7, 6,
    4, 6, 7, 6, 5, 6, 7, 7,
  ],
};

// Section-specific soloist timbres (perceived loudness carefully balanced across waveforms)
const SECTION_VOICES: Record<BroadsideSectionIndex, {
  kill: BroadsideKillTimbre;
  lock: { oscillator: OscillatorType; cutoff: number; gain: number };
  fire: { cutoff: number; noise: number };
}> = {
  0: {
    kill: { oscillator: 'sawtooth', decay: 0.36, cutoff: 2600, gain: 0.12, shimmer: 0.42, attack: 0.014 },
    lock: { oscillator: 'triangle', cutoff: 2800, gain: 0.11 },
    fire: { cutoff: 2400, noise: 0.045 },
  },
  1: {
    kill: { oscillator: 'sawtooth', decay: 0.34, cutoff: 3100, gain: 0.13, shimmer: 0.48, attack: 0.012 },
    lock: { oscillator: 'triangle', cutoff: 3000, gain: 0.11 },
    fire: { cutoff: 3000, noise: 0.055 },
  },
  2: {
    // Eye of the Battle: pure crystalline harp/celeste solo over the quiet strings
    kill: { oscillator: 'sine', decay: 0.62, cutoff: 4200, gain: 0.18, shimmer: 0.72, attack: 0.008 },
    lock: { oscillator: 'sine', cutoff: 3200, gain: 0.12 },
    fire: { cutoff: 1800, noise: 0.025 },
  },
  3: {
    kill: { oscillator: 'square', decay: 0.28, cutoff: 2400, gain: 0.105, shimmer: 0.45, attack: 0.008 },
    lock: { oscillator: 'sawtooth', cutoff: 2000, gain: 0.05 },
    fire: { cutoff: 3400, noise: 0.06 },
  },
  4: {
    kill: { oscillator: 'sawtooth', decay: 0.42, cutoff: 2900, gain: 0.13, shimmer: 0.56, attack: 0.012 },
    lock: { oscillator: 'sawtooth', cutoff: 2200, gain: 0.052 },
    fire: { cutoff: 3800, noise: 0.065 },
  },
  5: {
    kill: { oscillator: 'sawtooth', decay: 0.38, cutoff: 3400, gain: 0.14, shimmer: 0.62, attack: 0.01 },
    lock: { oscillator: 'triangle', cutoff: 3200, gain: 0.115 },
    fire: { cutoff: 4100, noise: 0.07 },
  },
  6: {
    kill: { oscillator: 'triangle', decay: 0.65, cutoff: 4400, gain: 0.17, shimmer: 0.78, attack: 0.012 },
    lock: { oscillator: 'sine', cutoff: 3600, gain: 0.11 },
    fire: { cutoff: 3200, noise: 0.04 },
  },
};

export function createAudio(bus: EventBus) {
  return createBroadsideAudio(bus).audio;
}

export const traceBroadsideAudio = createAudioTraceHarness({
  level: 'broadside-1ofh',
  bpm: BROADSIDE_BPM,
  stepSeconds: SIXTEENTH,
  defaultSeconds: BROADSIDE_DURATION,
  createAudio: createBroadsideAudio,
});

function createBroadsideAudio(bus: EventBus, trace?: AudioTraceSink) {
  let ctx: AudioContext | null = null;
  let bossHits = 0;
  let victoryTriggered = false;

  const score = createScore<BroadsideChord, BroadsideSectionIndex>({
    bpm: BROADSIDE_BPM,
    stepsPerBar: STEPS_PER_BAR,
    chords: HEROIC_CHORDS,
    barsPerChord: 2,
    alternateChordSets: [
      { fromBar: 11, toBar: 13, chords: EYE_CHORDS, barsPerChord: 1 },
      { fromBar: 13, toBar: 22, chords: IMPERIAL_CHORDS, barsPerChord: 2 },
      { fromBar: 22, toBar: 28, chords: TRENCH_CHORDS, barsPerChord: 1 },
      { fromBar: 28, chords: VICTORY_CHORDS, barsPerChord: 1 },
    ],
    sections: BROADSIDE_SCORE_SECTIONS,
    killLanes: KILL_LANES,
  });

  const runtime = createBeatLevelAudio({
    bus,
    trace,
    stepSeconds: SIXTEENTH,
    volumeScale: 0.82,
    score,
    runAlignment: 'bar',
    beatNumber: 'absolute',
    mix: {
      compressor: { threshold: -16, ratio: 4.5, attack: 0.008, release: 0.24 },
      delay: { time: SIXTEENTH * 3, feedback: 0.3, dampHz: 2400 },
      reverb: { seconds: 2.2, decay: 2.6, level: 0.3 },
      noiseSeconds: 2,
    },
    onPostBuild(context) {
      ctx = context;
    },
    onStep: scheduleStep,
    onRunStart() {
      score.clearOverride();
      bossHits = 0;
      victoryTriggered = false;
    },
    onRunEnd() {
      score.clearOverride();
      const context = runtime.context();
      if (context) {
        // Warm orchestral D-major / D-minor resolution tail
        const tailChord = victoryTriggered ? [50, 57, 62, 66, 74] : [50, 57, 62, 65];
        voices.strings(context.currentTime + 0.04, tailChord, 4.2, 0.75, 1600);
      }
    },
    onDispose() {
      ctx = null;
    },
  });

  const voices = createBroadsideVoices({ trace, context: () => ctx, mix: runtime.mix });
  const sfxDestination = () => runtime.mix()?.sfx ?? runtime.mix()?.master ?? null;

  // Player SFX voice specs
  const lockVoice = voice<{ oscillator: OscillatorType; cutoff: number; gainValue: number; lockCount: number }>({
    oscillators: [{ type: ({ oscillator }) => oscillator, gain: ({ gainValue }) => gainValue }],
    duration: 0.11,
    stopPadding: 0.03,
    filter: { type: 'lowpass', cutoff: ({ cutoff, lockCount }) => cutoff + lockCount * 220 },
    envelope: { attack: 0.004, decay: 0.11 },
  });

  const fireVoice = voice<{ cutoff: number; volleySize: number }>({
    oscillators: [
      { type: 'sawtooth', gain: 0.085 },
      { type: 'triangle', octave: -1, gain: ({ volleySize }) => 0.05 + Math.min(6, volleySize) * 0.012 },
    ],
    duration: 0.11,
    stopPadding: 0.03,
    filter: {
      type: 'lowpass',
      frequencyAutomation: (time, { cutoff }) => [
        { type: 'set', value: cutoff, time },
        { type: 'exponentialRamp', value: 420, time: time + 0.1 },
      ],
    },
    envelope: { decay: 0.11 },
  });

  const bossHitVoice = voice<{ brightness: number; vel: number }>({
    oscillators: [
      { type: 'sawtooth', detune: -5, gain: 0.6 },
      { type: 'sawtooth', detune: 5, gain: 0.6 },
    ],
    duration: 0.22,
    stopPadding: 0.04,
    filter: { type: 'lowpass', Q: 3.0, cutoff: ({ brightness }) => brightness },
    gainAutomation: (time, gain, { vel }) => [
      { type: 'set', value: 0.22 * vel * gain, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.22 },
    ],
  });

  const rejectVoice = voice({
    oscillators: [
      { type: 'sawtooth', gain: 0.12 },
      { type: 'sawtooth', frequencyRatio: 1.414, gain: 0.09 }, // dissonant tritone brass blat
    ],
    duration: 0.22,
    stopPadding: 0.03,
    filter: {
      type: 'bandpass',
      Q: 4,
      frequencyAutomation: (time) => [
        { type: 'set', value: 520, time },
        { type: 'exponentialRamp', value: 220, time: time + 0.2 },
      ],
    },
    envelope: { decay: 0.22 },
  });

  const hullImpactVoice = voice({
    oscillators: [{ type: 'sine', gain: 0.45 }],
    duration: 0.42,
    stopPadding: 0.05,
    frequencyAutomation: (time) => [
      { type: 'set', value: 110, time },
      { type: 'exponentialRamp', value: 32, time: time + 0.3 },
    ],
    envelope: { decay: 0.42 },
  });

  // ---- Orchestral Arrangement (32 bars) ------------------------------------

  const BAR_SEC = BROADSIDE_TIME.barSeconds;

  // Shared spiccato engine: drives 8th/16th bowed tension on chord roots & fifths
  const spiccatoPattern = (pattern: string, octaveOffset = 0, velScale = 1) =>
    hits<BroadsideChord>(pattern, { x: 0.62, X: 0.92, o: 0.45 }, ({ time, chord, step }, vel) => {
      const note = step % 4 === 0 ? chord.pad[0] : step % 2 === 0 ? chord.pad[1] : chord.pad[2];
      voices.spiccato(time, note + octaveOffset * 12, vel * velScale);
    });

  const arrangement = createArrangement<BroadsideChord>({
    stepsPerBar: STEPS_PER_BAR,
    chordAt: (position) => score.chordAt(position),
    trace,
    emitSections: true,
    sections: [
      // SECTION 0: Launch & Through the Gaps (bars 0..5)
      {
        fromBar: 0,
        name: 'launch',
        tracks: [
          oneShot(0, 0, ({ time }) => {
            voices.cymbal(time, 0.72, 1.3);
            voices.horn(time, 62, BAR_SEC * 0.75, 0.85);
            voices.horn(time + SIXTEENTH * 6, 69, BAR_SEC * 0.9, 0.92);
          }),
          // Driving timpani march
          hits('X...x...X..xx.x.', { X: 0.95, x: 0.62 }, ({ time, chord, step }, vel) => {
            voices.timpani(time, step === 8 ? chord.fifth : chord.bass, vel, 0.44);
          }),
          // Military field snare cadence
          hits('....x.......x.xx', { x: 0.58 }, ({ time }, vel) => {
            voices.fieldSnare(time, vel);
          }),
          spiccatoPattern('X.x.x.x.X.x.x.xx', 0, 0.88),
          fn(({ barInSection, step, time, chord }) => {
            if (step === 0) {
              voices.strings(time, chord.pad, BAR_SEC * 1.05, 0.85, 1750);
              voices.lowBrass(time, chord.bass + 12, BAR_SEC * 0.85, 0.78);
            }
            if (barInSection >= 2 && step === 0) {
              voices.horn(time, chord.pad[2], BAR_SEC * 0.6, 0.72);
            }
            if (barInSection >= 2 && step === 10) {
              voices.horn(time, chord.pad[3], SIXTEENTH * 6, 0.76);
            }
            // Cymbal swell into Friendly Broadside drop at bar 6
            if (barInSection === 5 && step === 4) {
              voices.cymbal(time, 0.85, SIXTEENTH * 12, true);
            }
          }),
        ],
      },

      // SECTION 1: Friendly Broadside Flank Run (bars 6..10)
      {
        fromBar: 6,
        name: 'broadside',
        tracks: [
          oneShot(0, 0, ({ time }) => voices.cymbal(time, 0.92, 1.5)),
          // Thunderous timpani + friendly broadside cannon salvos on downbeats!
          hits('X..xX.x.X..xX.xx', { X: 1.0, x: 0.68 }, ({ time, chord, step }, vel) => {
            voices.timpani(time, step === 8 || step === 12 ? chord.fifth : chord.bass, vel, 0.5);
          }),
          hits('....X...x...X.xx', { X: 0.72, x: 0.48 }, ({ time }, vel) => {
            voices.fieldSnare(time, vel);
          }),
          spiccatoPattern('Xxx.Xxx.Xxx.Xxxx', 0, 0.95),
          fn(({ barInSection, step, time, chord }) => {
            if (step === 0) {
              voices.broadsideSalvo(time, 0.88);
              voices.strings(time, chord.pad, BAR_SEC * 1.08, 0.95, 2050);
              voices.lowBrass(time, chord.bass + 12, BAR_SEC * 0.95, 0.92);
              voices.lowBrass(time, chord.fifth + 12, BAR_SEC * 0.55, 0.72);
            }
            // Heroic broadside horn fanfare call
            if (step === 0 && barInSection % 2 === 0) {
              voices.horn(time, chord.pad[2], SIXTEENTH * 6, 0.88);
            }
            if (step === 6 && barInSection % 2 === 0) {
              voices.horn(time, chord.pad[3], SIXTEENTH * 6, 0.92);
            }
            if (step === 12 && barInSection % 2 === 1) {
              voices.horn(time, chord.pad[1] + 12, SIXTEENTH * 4, 0.8);
            }
          }),
        ],
      },

      // SECTION 2: Eye of the Battle (bars 11..12) — drops to near silence!
      {
        fromBar: 11,
        name: 'eye',
        tracks: [
          oneShot(0, 0, ({ time }) => {
            voices.cymbal(time, 0.45, 1.8);
          }),
          fn(({ barInSection, step, time, chord }) => {
            // Whisper-soft high suspended strings only
            if (step === 0) {
              voices.highStrings(time, [chord.pad[2] + 12, chord.pad[3] + 12], BAR_SEC * 1.25, 0.78);
            }
            // Distant heartbeat timpani taps
            if (step === 0 || step === 10) {
              voices.timpani(time, chord.bass, 0.24, 0.65);
            }
            // Dramatic swelling snare & cymbal into bar 13 slam!
            if (barInSection === 1 && step === 8) {
              voices.cymbal(time, 0.95, SIXTEENTH * 8, true);
            }
            if (barInSection === 1 && step >= 12) {
              voices.fieldSnare(time, 0.35 + (step - 12) * 0.18);
            }
          }),
        ],
      },

      // SECTION 3: Enemy Warship Belly Run (bars 13..17) — slam back in!
      {
        fromBar: 13,
        name: 'belly',
        tracks: [
          oneShot(0, 0, ({ time }) => voices.cymbal(time, 0.95, 1.4)),
          hits('X.x.X.x.X.xxX.xx', { X: 1.0, x: 0.7 }, ({ time, chord, step }, vel) => {
            voices.timpani(time, step % 8 === 4 ? chord.fifth : chord.bass, vel, 0.42);
          }),
          hits('....X..x....X.xx', { X: 0.78, x: 0.52 }, ({ time }, vel) => {
            voices.fieldSnare(time, vel);
          }),
          spiccatoPattern('XxxxXxxxXxxxXxxx', 0, 0.92),
          fn(({ barInSection, step, time, chord }) => {
            if (step === 0) {
              voices.strings(time, chord.pad, BAR_SEC * 1.05, 0.9, 1950);
              voices.lowBrass(time, chord.bass + 12, BAR_SEC * 0.65, 0.98);
            }
            // Menacing Phrygian brass stabs
            if (step === 8 || step === 12) {
              voices.lowBrass(time, chord.bass + 12, SIXTEENTH * 3.5, 0.85);
            }
            if (barInSection === 4 && step === 6) {
              voices.cymbal(time, 0.9, SIXTEENTH * 10, true);
            }
          }),
        ],
      },

      // SECTION 4: Enemy Flagship Phase 1 — Shield Pass (bars 18..22)
      {
        fromBar: 18,
        name: 'shieldPass',
        tracks: [
          oneShot(0, 0, ({ time }) => {
            voices.cymbal(time, 1.0, 1.6);
            voices.lowBrass(time, 38 + 12, BAR_SEC * 1.4, 1.05);
          }),
          hits('X..xX..xX..xX.xx', { X: 1.0, x: 0.74 }, ({ time, chord, step }, vel) => {
            voices.timpani(time, step === 8 ? chord.fifth : chord.bass, vel, 0.46);
          }),
          hits('..x.X..x..x.X.xx', { X: 0.76, x: 0.48 }, ({ time }, vel) => {
            voices.fieldSnare(time, vel);
          }),
          spiccatoPattern('X.xxX.xxX.xxXxxx', 0, 1.0),
          fn(({ barInSection, step, time, chord }) => {
            if (step === 0) {
              voices.strings(time, chord.pad, BAR_SEC * 1.08, 0.95, 2100);
              voices.lowBrass(time, chord.bass + 12, BAR_SEC * 0.85, 0.96);
            }
            // Imperial brass motif
            if (step === 0) voices.horn(time, chord.pad[1], SIXTEENTH * 5, 0.84);
            if (step === 6) voices.horn(time, chord.pad[2], SIXTEENTH * 4, 0.88);
            if (step === 10 && barInSection % 2 === 1) voices.horn(time, chord.pad[3], SIXTEENTH * 6, 0.92);
          }),
        ],
      },

      // SECTION 5: Turnaround & Trench Dive (bars 22..27)
      {
        fromBar: 22,
        name: 'turnaround',
        tracks: [
          oneShot(0, 0, ({ time }) => voices.cymbal(time, 0.92, 1.4)),
          oneShot(3, 0, ({ time }) => voices.cymbal(time, 0.98, 1.5)), // Trench dive drop at bar 25!
          hits('X.x.X.x.X.x.Xxxx', { X: 1.0, x: 0.72 }, ({ time, chord, step }, vel) => {
            voices.timpani(time, step % 4 === 2 ? chord.fifth : chord.bass, vel, 0.38);
          }),
          hits('x.x.X.x.x.x.Xxxx', { X: 0.8, x: 0.5 }, ({ time }, vel) => {
            voices.fieldSnare(time, vel);
          }),
          spiccatoPattern('XxxxXxxxXxxxXxxx', 1, 0.82),
          fn(({ barInSection, step, time, chord }) => {
            if (step === 0) {
              voices.strings(time, chord.pad, BAR_SEC * 1.05, 0.95, 2250);
              voices.lowBrass(time, chord.bass + 12, BAR_SEC * 0.75, 0.92);
              voices.horn(time, chord.pad[2], SIXTEENTH * 6, 0.88);
            }
            if (step === 8) {
              voices.horn(time, chord.pad[3], SIXTEENTH * 6, 0.94);
            }
            if (barInSection === 5 && step === 4) {
              voices.cymbal(time, 1.0, SIXTEENTH * 12, true);
            }
          }),
        ],
      },

      // SECTION 6: Victory Pull-Out (bars 28..32) — Glorious D Major Victory Theme!
      {
        fromBar: 28,
        name: 'victory',
        tracks: [
          oneShot(0, 0, ({ time }) => {
            voices.cymbal(time, 1.0, 2.2);
          }),
          oneShot(2, 0, ({ time }) => {
            voices.cymbal(time, 0.95, 2.5);
          }),
          // Stately heroic timpani cadence
          hits('X.......X...X.x.', { X: 0.95, x: 0.65 }, ({ time, chord, step }, vel) => {
            voices.timpani(time, step === 8 ? chord.fifth : chord.bass, vel, 0.72);
          }),
          fn(({ barInSection, step, time, chord }) => {
            if (step === 0) {
              voices.strings(time, chord.pad, BAR_SEC * 1.25, 1.05, 2400);
              voices.highStrings(time, [chord.pad[2] + 12, chord.pad[3] + 12], BAR_SEC * 1.25, 0.68);
              voices.lowBrass(time, chord.bass + 12, BAR_SEC * 1.0, 0.88);
            }
            // Soaring Space Opera Victory Brass Fanfare across 4 bars (bars 28..31):
            // Bar 28 (Bb): A4 -> Bb4 -> D5
            // Bar 29 (C):  E5 -> G5 -> E5
            // Bar 30 (D):  F#5 -> A5
            // Bar 31 (D):  Heroic full-brass D Major resolution!
            if (barInSection === 0) {
              if (step === 0) voices.horn(time, 69, SIXTEENTH * 6, 0.95);
              if (step === 6) voices.horn(time, 70, SIXTEENTH * 4, 0.92);
              if (step === 10) voices.horn(time, 74, SIXTEENTH * 6, 0.98);
            } else if (barInSection === 1) {
              if (step === 0) voices.horn(time, 76, SIXTEENTH * 6, 0.96);
              if (step === 6) voices.horn(time, 79, SIXTEENTH * 6, 1.0);
              if (step === 12) voices.horn(time, 76, SIXTEENTH * 4, 0.9);
            } else if (barInSection === 2) {
              if (step === 0) {
                voices.horn(time, 78, SIXTEENTH * 10, 1.02);
                voices.horn(time, 74, SIXTEENTH * 10, 0.85);
              }
              if (step === 10) {
                voices.horn(time, 81, SIXTEENTH * 6, 1.02);
              }
            } else if (barInSection === 3) {
              if (step === 0) {
                voices.horn(time, 74, BAR_SEC * 1.1, 1.0);
                voices.horn(time, 78, BAR_SEC * 1.1, 0.96);
                voices.horn(time, 69, BAR_SEC * 1.1, 0.86);
              }
              if (step === 12) {
                voices.timpani(time, 38, 1.0, 1.25);
              }
            }
          }),
        ],
      },
    ],
  });

  function scheduleStep({ index, time, mode, position }: BeatLevelAudioStep) {
    if (mode === 'ambient') {
      // Attract screen: warm, distant fleet-staging hum & occasional horn swell
      if (index % 32 === 0) {
        const chord = HEROIC_CHORDS[Math.floor(index / 32) % HEROIC_CHORDS.length];
        voices.strings(time, chord.pad, BAR_SEC * 2.1, 0.58, 1250);
      }
      if (index % 64 === 0) {
        const chord = HEROIC_CHORDS[Math.floor(index / 32) % HEROIC_CHORDS.length];
        voices.timpani(time, chord.bass, 0.25, 0.7);
      }
      return;
    }

    const bar = Math.floor(position / STEPS_PER_BAR);
    if (position % STEPS_PER_BAR === 0) arrangement.recordSectionStart(time, bar);
    arrangement.schedule(position, time);
  }

  // ---- Player action audio (transport-quantized, live harmony) -------------

  function currentMix() {
    const context = runtime.context();
    if (!context) return null;
    const t = score.quantizePlayerAction(context.currentTime + 0.005);
    const pos = score.arrangementPositionAt(t);
    return { context, t, pos, chord: score.chordAt(pos), lead: score.leadSetAt(pos), mix: score.sectionMixAt(pos) };
  }

  bus.on('lock', ({ lockCount }) => {
    const state = currentMix();
    const out = sfxDestination();
    if (!state || !out) return;
    const { context, t, lead, mix } = state;
    const midi = lead[Math.min(lead.length - 1, Math.max(0, lockCount - 1))];
    for (const [sectionIndex, weight] of score.sectionLayers(mix)) {
      const voiceCfg = SECTION_VOICES[sectionIndex].lock;
      lockVoice.play({
        context,
        time: t,
        midi,
        oscillator: voiceCfg.oscillator,
        cutoff: voiceCfg.cutoff,
        gainValue: voiceCfg.gain,
        lockCount,
        weight,
        destination: out,
        sends: voices.playerSends(0.18 * weight),
      });
    }
  });

  bus.on('fire', ({ volleySize, indexInVolley }) => {
    // Emit one punchy cannon burst per volley (or staggered micro-echo on 4+ locks)
    if ((indexInVolley ?? 0) > 0 && (indexInVolley ?? 0) % 2 !== 0) return;
    const state = currentMix();
    const out = sfxDestination();
    if (!state || !out) return;
    const { context, t, chord, mix } = state;
    const fireTime = t + (indexInVolley ?? 0) * 0.018;
    const cfg = SECTION_VOICES[mix.to].fire;
    const cutoff = lerp(SECTION_VOICES[mix.from].fire.cutoff, cfg.cutoff, mix.t);
    fireVoice.play({
      context,
      time: fireTime,
      midi: chord.pad[0] + 12,
      cutoff,
      volleySize,
      destination: out,
      sends: voices.playerSends(0.14),
    });
    voices.noiseHit(fireTime, cfg.noise * (0.8 + volleySize * 0.12), 0.06, 'bandpass', 2400, out);
  });

  bus.on('hit', ({ lethal, hitStageCount, hitPointsRemaining }) => {
    if (lethal) return;
    const state = currentMix();
    const out = sfxDestination();
    if (!state || !out) return;
    const { context, t, chord } = state;
    bossHits += 1;
    const intensity = Math.min(1.3, 0.72 + bossHits * 0.07 + (hitStageCount > 1 ? 0.2 : 0));
    const midi = chord.pad[Math.min(chord.pad.length - 1, Math.max(0, 3 - hitPointsRemaining))] + 12;
    bossHitVoice.play({
      context,
      time: t,
      midi,
      brightness: 1200 + bossHits * 180,
      vel: intensity,
      destination: out,
      sends: voices.playerSends(0.28),
    });
    voices.noiseHit(t, 0.14 * intensity, 0.11, 'bandpass', 1100, out);
  });

  bus.on('stage', () => {
    const state = currentMix();
    const out = sfxDestination();
    if (!state || !out) return;
    const { context, t, chord } = state;
    voices.bossDetonation(t, 0.85);
    voices.horn(t + 0.04, chord.pad[3] + 12, 0.45, 0.9);
  });

  bus.on('kill', () => {
    const context = runtime.context();
    const out = sfxDestination();
    if (!context || !out) return;
    const { time, midi } = score.nextKill(context.currentTime + 0.005);
    const pos = score.arrangementPositionAt(time);
    const mix = score.sectionMixAt(pos);
    for (const [sectionIndex, weight] of score.sectionLayers(mix)) {
      voices.playerSoloist(time, midi, SECTION_VOICES[sectionIndex].kill, weight);
    }
    voices.noiseHit(time, 0.075, 0.07, 'bandpass', 1650, out);
  });

  bus.on('bossphase', ({ phase }) => {
    const context = runtime.context();
    const mix = runtime.mix();
    if (!context) return;
    const t = context.currentTime + 0.02;
    if (phase === 'exposed') {
      // Flagship shields collapse! Brief orchestral breath into shield detonation
      mix?.duckAt(t, 0.35, 0.45);
      voices.bossDetonation(t, 1.05);
      voices.cymbal(t + 0.05, 0.88, 1.6);
    } else if (phase === 'destroyed') {
      victoryTriggered = true;
      // Switch player soloist timbre immediately to glorious Victory voice!
      score.overrideSection(6);
      mix?.duckAt(t, 0.22, 0.75);
      voices.bossDetonation(t, 1.35);
      voices.cymbal(t + 0.08, 1.0, 2.2);
      // Immediate victory horn flourish leading into the bar 29..32 victory theme
      voices.horn(t + 0.18, 69, 0.48, 0.95);
      voices.horn(t + 0.42, 74, 0.72, 1.02);
      voices.horn(t + 0.76, 78, 1.25, 1.05);
    }
  });

  bus.on('reject', () => {
    const context = runtime.context();
    const out = sfxDestination();
    if (!context || !out) return;
    const t = context.currentTime + 0.005;
    rejectVoice.play({ context, time: t, frequency: 146.8, destination: out });
    voices.noiseHit(t, 0.12, 0.09, 'bandpass', 620, out);
  });

  bus.on('playerhit', () => {
    const context = runtime.context();
    const out = sfxDestination();
    if (!context || !out) return;
    const t = context.currentTime + 0.005;
    hullImpactVoice.play({ context, time: t, frequency: 110, destination: out });
    voices.noiseHit(t, 0.28, 0.24, 'lowpass', 580, out);
  });

  return {
    audio: runtime.audio,
    traceRun: runtime.traceRun,
  };
}
