import type { EventBus } from '../../events';
import {
  createBeatLevelAudio,
  type BeatLevelAudioStep,
} from '../../engine/audio-kit';
import { voice } from '../../engine/audio-voices';
import { createArrangement, fn, hits, oneShot } from '../../engine/arrangement';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { createScore, lerp } from '../../engine/score';
import { createTinkerVoices } from './audio-voices';
import {
  TINKER_BALL_BPM,
  TINKER_BALL_DURATION,
  TINKER_BALL_STEPS_PER_BAR,
  TINKER_BALL_TIME,
  TINKER_SCORE_SECTIONS,
  type TinkerSectionIndex,
} from './timing';

const SIXTEENTH = TINKER_BALL_TIME.stepSeconds;
const STEPS_PER_BAR = TINKER_BALL_STEPS_PER_BAR;

// Bright, eccentric D-major workshop pop harmony (1 bar per chord, 8-bar pop cycle)
type TinkerChord = {
  bass: number;
  organ: readonly number[];
  arp: readonly number[];
};

const MAIN_CHORDS: readonly TinkerChord[] = [
  { bass: 38, organ: [62, 66, 69, 73], arp: [74, 78, 81, 85] }, // Dmaj7
  { bass: 35, organ: [59, 62, 66, 69], arp: [71, 74, 78, 81] }, // Bm7
  { bass: 40, organ: [64, 67, 71, 74], arp: [76, 79, 83, 86] }, // Em7
  { bass: 33, organ: [57, 61, 64, 69], arp: [73, 76, 79, 81] }, // A13
  { bass: 43, organ: [67, 71, 74, 78], arp: [74, 78, 79, 83] }, // Gmaj7
  { bass: 42, organ: [66, 69, 73, 76], arp: [73, 76, 78, 81] }, // F#m7
  { bass: 40, organ: [64, 67, 71, 74], arp: [74, 76, 79, 83] }, // Em9
  { bass: 33, organ: [62, 64, 67, 71], arp: [73, 76, 79, 85] }, // A7sus4
];

// Melon-scale joyous pop lift (bars 16–21)
const MELON_CHORDS: readonly TinkerChord[] = [
  { bass: 43, organ: [67, 71, 74, 78], arp: [74, 78, 83, 86] }, // Gmaj7
  { bass: 45, organ: [69, 73, 76, 78], arp: [76, 81, 85, 88] }, // A6
  { bass: 42, organ: [66, 69, 73, 76], arp: [73, 76, 81, 85] }, // F#m7
  { bass: 35, organ: [59, 62, 66, 71], arp: [74, 78, 81, 83] }, // Bm7
  { bass: 40, organ: [64, 67, 71, 74], arp: [76, 79, 83, 86] }, // Em9
  { bass: 33, organ: [61, 64, 67, 71], arp: [73, 76, 81, 85] }, // A13
];

// Central Glue Spill mischievous toy-funk boss cycle (bars 22–29)
const BOSS_CHORDS: readonly TinkerChord[] = [
  { bass: 35, organ: [59, 62, 66, 69], arp: [71, 74, 78, 83] }, // Bm7
  { bass: 43, organ: [67, 71, 74, 78], arp: [74, 79, 83, 86] }, // Gmaj7
  { bass: 40, organ: [64, 67, 71, 74], arp: [76, 79, 83, 86] }, // Em7
  { bass: 42, organ: [66, 70, 73, 76], arp: [73, 78, 82, 85] }, // F#7
];

// Per-section 32-step melodic kill lanes (degrees 0–7 into current chord's 8-note lead set).
// Every chained volley performs a bright, catchy eccentric-pop melody run!
const KILL_LANES: Record<TinkerSectionIndex, readonly number[]> = {
  // Marble hop: bouncy toy-bell arch
  0: [
    0, 2, 1, 3, 2, 4, 3, 2,
    4, 3, 5, 4, 3, 2, 1, 0,
    2, 3, 4, 5, 6, 5, 4, 3,
    4, 5, 6, 7, 5, 4, 3, 2,
  ],
  // Bench stride: exuberant skipping chorus run
  1: [
    0, 3, 2, 5, 4, 6, 5, 3,
    4, 2, 5, 3, 6, 4, 7, 5,
    2, 4, 6, 4, 5, 7, 6, 4,
    3, 5, 7, 6, 5, 4, 2, 1,
  ],
  // Melon sweep: soaring high-octave pop arpeggio cascades
  2: [
    4, 5, 6, 7, 6, 5, 4, 6,
    5, 6, 7, 5, 4, 3, 5, 7,
    6, 4, 7, 5, 6, 7, 5, 4,
    3, 4, 5, 6, 7, 6, 5, 4,
  ],
  // Glue spill boss: dramatic spiky bell-and-organ callouts
  3: [
    7, 5, 6, 4, 7, 6, 5, 3,
    4, 6, 5, 7, 6, 4, 3, 2,
    3, 5, 7, 6, 5, 7, 6, 4,
    5, 6, 7, 4, 5, 6, 7, 7,
  ],
  // Spotless coast: sunny resolving cadence
  4: [
    4, 5, 6, 7, 6, 5, 4, 2,
    3, 4, 5, 6, 5, 4, 3, 2,
    0, 2, 4, 5, 6, 7, 6, 4,
    5, 4, 3, 2, 4, 5, 6, 7,
  ],
};

// D major pentatonic lock scale (rising cleanly per lock 1..6)
const LOCK_SCALE = [74, 76, 78, 81, 83, 86, 88, 90];

// Level-local pickup chime hook so rolling over rescued pieces sings in the live chord
type PickupListener = (scaleTier: number) => void;
let activePickupListener: PickupListener | null = null;

export function notifyTinkerBallPickup(scaleTier: number) {
  activePickupListener?.(scaleTier);
}

export function createAudio(bus: EventBus) {
  return createTinkerBallAudio(bus).audio;
}

export const traceTinkerBallAudio = createAudioTraceHarness({
  level: 'tinker-ball-m8c8',
  bpm: TINKER_BALL_BPM,
  stepSeconds: SIXTEENTH,
  defaultSeconds: TINKER_BALL_DURATION,
  createAudio: createTinkerBallAudio,
});

function createTinkerBallAudio(bus: EventBus, trace?: AudioTraceSink) {
  let ctx: AudioContext | null = null;
  let bossHits = 0;
  let lastPickupAt = -1;
  let pickupStep = 0;
  const bossIds = new Set<number>();

  const score = createScore<TinkerChord, TinkerSectionIndex>({
    bpm: TINKER_BALL_BPM,
    stepsPerBar: STEPS_PER_BAR,
    chords: MAIN_CHORDS,
    barsPerChord: 1,
    alternateChordSets: [
      { fromBar: 16, toBar: 22, chords: MELON_CHORDS, barsPerChord: 1 },
      { fromBar: 22, toBar: 30, chords: BOSS_CHORDS, barsPerChord: 1 },
    ],
    sections: TINKER_SCORE_SECTIONS,
    killLanes: KILL_LANES,
  });

  const runtime = createBeatLevelAudio({
    bus,
    trace,
    stepSeconds: SIXTEENTH,
    volumeScale: 0.78,
    score,
    runAlignment: 'bar',
    beatNumber: 'absolute',
    mix: {
      compressor: { threshold: -16, ratio: 4.5, attack: 0.005, release: 0.2 },
      delay: { time: SIXTEENTH * 3, feedback: 0.28, dampHz: 3200 },
      noiseSeconds: 2,
    },
    onPostBuild(context) {
      ctx = context;
    },
    onStep: scheduleStep,
    onRunStart() {
      score.clearOverride();
      bossHits = 0;
      bossIds.clear();
      lastPickupAt = -1;
      pickupStep = 0;
    },
    onRunEnd() {
      score.clearOverride();
      const context = runtime.context();
      if (context) {
        // Gentle sunny Dmaj9 toy-bell cadence on run end
        const t = context.currentTime + 0.06;
        voices.mallet(t, 74, 0.5, 0.9);
        voices.mallet(t + 0.12, 78, 0.45, 0.9);
        voices.mallet(t + 0.24, 81, 0.45, 1.0);
        voices.mallet(t + 0.36, 86, 0.5, 1.2);
      }
    },
    onDispose() {
      if (activePickupListener === handlePickup) activePickupListener = null;
      ctx = null;
    },
  });

  const voices = createTinkerVoices({ trace, context: () => ctx, mix: runtime.mix });
  const sfxDest = () => voices.sfxDestination();

  // ---- Declarative Player Soloist Voices (tuned by perceived loudness!) -----
  const lockMalletVoice = voice<{ lockCount: number }>({
    oscillators: [
      { type: 'triangle', gain: 0.72 },
      { type: 'sine', octave: 1, gain: 0.35 },
    ],
    duration: 0.085,
    stopPadding: 0.02,
    filter: { type: 'lowpass', cutoff: ({ lockCount }) => 2600 + lockCount * 320 },
    envelope: { decay: 0.085 },
  });

  const fireTwangVoice = voice<{ cutoff: number }>({
    oscillators: [
      { type: 'triangle', gain: 0.6 },
      { type: 'square', gain: 0.2 },
    ],
    duration: 0.09,
    stopPadding: 0.02,
    filter: { type: 'bandpass', Q: 2.2, cutoff: ({ cutoff }) => cutoff },
    envelope: { decay: 0.09 },
  });

  // Kill Soloist: glistening bell-like mallet + warm marimba body + clipped reed-organ lift in late acts!
  const killBellVoice = voice<{ decay: number; brightness: number }>({
    oscillators: [
      { type: 'sine', gain: 0.72 },
      { type: 'triangle', octave: 1, gain: 0.36 },
      { type: 'sine', frequencyRatio: 2.756, gain: ({ brightness }) => 0.12 + brightness * 0.1 },
    ],
    duration: ({ decay }) => decay,
    stopPadding: 0.04,
    filter: { type: 'lowpass', cutoff: ({ brightness }) => 3800 + brightness * 2400 },
    gainAutomation: (time, gain, { decay }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.2 * gain, time: time + 0.004 },
      { type: 'exponentialRamp', value: 0.001, time: time + decay },
    ],
  });

  const killOrganAccentVoice = voice<{ decay: number }>({
    oscillators: [
      { type: 'square', gain: 0.45, detune: -4 },
      { type: 'sawtooth', gain: 0.4, detune: 5 },
    ],
    duration: ({ decay }) => decay,
    stopPadding: 0.02,
    filter: { type: 'bandpass', Q: 1.9, frequency: 2100 },
    gainAutomation: (time, gain, { decay }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.075 * gain, time: time + 0.005 },
      { type: 'exponentialRamp', value: 0.001, time: time + decay },
    ],
  });

  const hitTapVoice = voice<{ vel: number; bright: number }>({
    oscillators: [
      { type: 'triangle', gain: 0.75 },
      { type: 'sawtooth', gain: ({ bright }) => 0.15 + bright * 0.25 },
    ],
    duration: 0.11,
    stopPadding: 0.02,
    filter: { type: 'lowpass', cutoff: ({ bright }) => 2200 + bright * 2800 },
    gainAutomation: (time, gain, { vel }) => [
      { type: 'set', value: 0.16 * vel * gain, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.11 },
    ],
  });

  const rejectHonkVoice = voice({
    oscillators: [
      { type: 'square', gain: 0.45 },
      { type: 'sawtooth', detune: 14, gain: 0.35 },
    ],
    duration: 0.19,
    stopPadding: 0.02,
    frequencyAutomation: (time, freq) => [
      { type: 'set', value: freq, time },
      { type: 'exponentialRamp', value: freq * 0.72, time: time + 0.17 },
    ],
    filter: { type: 'bandpass', Q: 3.5, frequency: 980 },
    gainAutomation: (time, gain) => [
      { type: 'set', value: 0.14 * gain, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.19 },
    ],
  });

  const glueHitVoice = voice({
    oscillators: [{ type: 'sawtooth', gain: 0.65 }, { type: 'sine', octave: -1, gain: 0.7 }],
    duration: 0.28,
    stopPadding: 0.03,
    frequencyAutomation: (time, freq) => [
      { type: 'set', value: freq, time },
      { type: 'exponentialRamp', value: Math.max(42, freq * 0.42), time: time + 0.24 },
    ],
    filter: { type: 'lowpass', Q: 5, frequency: 650 },
    gainAutomation: (time, gain) => [
      { type: 'set', value: 0.24 * gain, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.28 },
    ],
  });

  const pickupPlinkVoice = voice({
    oscillators: [
      { type: 'sine', gain: 0.7 },
      { type: 'triangle', octave: 1, gain: 0.3 },
    ],
    duration: 0.075,
    stopPadding: 0.015,
    gainAutomation: (time, gain) => [
      { type: 'set', value: 0.085 * gain, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.075 },
    ],
  });

  // ---- Backing Arrangement (32 bars of bright, eccentric workshop pop!) ----
  const arrangement = createArrangement<TinkerChord>({
    stepsPerBar: STEPS_PER_BAR,
    chordAt: score.chordAt,
    trace,
    emitSections: true,
    sections: [
      // ACT 0: MARBLE HOP (Bars 0–7) — playful minimal workshop groove
      {
        fromBar: 0,
        toBar: 8,
        name: 'marble-hop',
        tracks: [
          hits('X.......X.......', { X: 0.85 }, ({ time }, vel) => voices.kick(time, vel)),
          hits('....C.......C...', { C: 0.75 }, ({ time }, vel) => voices.clap(time, vel)),
          hits('..w...w...w..w..', { w: 0.55 }, ({ time, step }, vel) =>
            voices.woodblock(time, step % 4 === 2 ? 980 : 760, vel)),
          hits('t.t.t.t.t.t.t.T.', { t: 0.45, T: 0.72 }, ({ time }, vel, sym) =>
            voices.pinTick(time, vel, sym === 'T')),
          // Bouncy octave-hopping synth bass
          hits('R..r..O...R..r.o', { R: 0.9, r: 0.6, O: 0.8, o: 0.55 }, ({ time, chord }, vel, sym) => {
            const midi = sym === 'O' || sym === 'o' ? chord.bass + 12 : chord.bass;
            voices.bass(time, midi, vel, 0.17);
          }),
          // Quirky offbeat clipped reed-organ stabs
          hits('......S.......S.', { S: 0.72 }, ({ time, chord }, vel) =>
            voices.reedOrgan(time, chord.organ, vel, 0.11)),
          // Delicate background bell-mallet sparkles (staying gentle below soloist!)
          fn(({ time, step, chord, barInSection }) => {
            if (step === 0 || step === 10) {
              const idx = (barInSection + (step === 10 ? 2 : 0)) % chord.arp.length;
              voices.mallet(time, chord.arp[idx] - 12, 0.42, 0.24);
            }
          }),
          oneShot(7, 12, ({ time }) => voices.riser(time, 62, SIXTEENTH * 4)),
        ],
      },

      // ACT 1: BENCH STRIDE (Bars 8–15) — full quirky workshop pop chorus!
      {
        fromBar: 8,
        toBar: 16,
        name: 'bench-stride',
        tracks: [
          hits('X.....x.X...x...', { X: 0.96, x: 0.65 }, ({ time }, vel) => voices.kick(time, vel)),
          hits('....C.......C..c', { C: 0.9, c: 0.48 }, ({ time }, vel) => voices.clap(time, vel)),
          hits('w.w..W..w.w..W.w', { w: 0.55, W: 0.82 }, ({ time, step }, vel, sym) =>
            voices.woodblock(time, sym === 'W' ? 1120 : step % 2 === 0 ? 840 : 690, vel)),
          hits('t.T.t.T.t.T.t.T.', { t: 0.5, T: 0.75 }, ({ time }, vel, sym) =>
            voices.pinTick(time, vel, sym === 'T')),
          hits('R.o.R.O.R.o.O.r.', { R: 0.95, r: 0.65, O: 0.88, o: 0.62 }, ({ time, chord }, vel, sym) => {
            const midi = sym === 'O' || sym === 'o' ? chord.bass + 12 : chord.bass;
            voices.bass(time, midi, vel, 0.16);
          }),
          // Syncopated clipped reed-organ stabs
          hits('..S...S...s...S.', { S: 0.85, s: 0.58 }, ({ time, chord }, vel) =>
            voices.reedOrgan(time, chord.organ, vel, 0.12)),
          fn(({ time, step, chord }) => {
            if (step === 0 || step === 6 || step === 12) {
              const idx = step === 0 ? 0 : step === 6 ? 2 : 1;
              voices.mallet(time, chord.arp[idx] - 12, 0.48, 0.22);
            }
          }),
          oneShot(7, 12, ({ time }) => voices.riser(time, 67, SIXTEENTH * 4)),
        ],
      },

      // ACT 2: MELON SWEEP (Bars 16–21) — joyous lifted pop euphoria!
      {
        fromBar: 16,
        toBar: 22,
        name: 'melon-sweep',
        tracks: [
          hits('X...x...X...x.x.', { X: 1.0, x: 0.7 }, ({ time }, vel) => voices.kick(time, vel)),
          hits('....C..c....C..c', { C: 0.96, c: 0.54 }, ({ time }, vel) => voices.clap(time, vel)),
          hits('W.w.w.W.w.W.w.W.', { w: 0.62, W: 0.88 }, ({ time, step }, vel, sym) =>
            voices.woodblock(time, sym === 'W' ? 1180 : 880 + (step % 4) * 60, vel)),
          hits('T.t.T.t.T.t.T.T.', { t: 0.55, T: 0.82 }, ({ time }, vel, sym) =>
            voices.pinTick(time, vel, sym === 'T')),
          hits('R.O.r.O.R.O.f.O.', { R: 1.0, r: 0.72, O: 0.92, f: 0.8 }, ({ time, chord }, vel, sym) => {
            const midi = sym === 'O' ? chord.bass + 12 : sym === 'f' ? chord.bass + 7 : chord.bass;
            voices.bass(time, midi, vel, 0.16);
          }),
          hits('S..s..S...S..s..', { S: 0.92, s: 0.62 }, ({ time, chord }, vel) =>
            voices.reedOrgan(time, chord.organ, vel, 0.13)),
          fn(({ time, step, chord }) => {
            if (step % 4 === 2) {
              const idx = ((step - 2) / 4) % chord.arp.length;
              voices.mallet(time, chord.arp[idx] - 12, 0.5, 0.2);
            }
          }),
          // Dramatic workshop fill into Bar 22 Central Glue Spill Boss!
          oneShot(5, 8, ({ time }) => voices.riser(time, 64, SIXTEENTH * 8)),
          oneShot(5, 12, ({ time }) => voices.woodblock(time, 1040, 0.95)),
          oneShot(5, 14, ({ time }) => voices.clap(time, 1.0)),
        ],
      },

      // ACT 3: GLUE SPILL BOSS (Bars 22–29) — eccentric high-energy funk showdown!
      {
        fromBar: 22,
        toBar: 30,
        name: 'glue-spill',
        tracks: [
          hits('X..x..X.X..x..X.', { X: 1.0, x: 0.74 }, ({ time }, vel) => voices.kick(time, vel)),
          hits('....C..c....C.c.', { C: 1.0, c: 0.62 }, ({ time }, vel) => voices.clap(time, vel)),
          hits('W..wW.w.W.w.W.W.', { w: 0.68, W: 0.95 }, ({ time, step }, vel, sym) =>
            voices.woodblock(time, sym === 'W' ? 1240 : 820 + (step % 3) * 90, vel)),
          hits('T.t.T.t.T.T.T.t.', { t: 0.6, T: 0.85 }, ({ time }, vel, sym) =>
            voices.pinTick(time, vel, sym === 'T')),
          hits('R.R.O.r.R.f.O.o.', { R: 1.0, r: 0.74, O: 0.95, o: 0.7, f: 0.84 }, ({ time, chord }, vel, sym) => {
            const midi = sym === 'O' || sym === 'o' ? chord.bass + 12 : sym === 'f' ? chord.bass + 7 : chord.bass;
            voices.bass(time, midi, vel, 0.14);
          }),
          // Insistent clipped reed-organ stabs!
          hits('S.s...S.s.S...S.', { S: 0.96, s: 0.65 }, ({ time, chord }, vel) =>
            voices.reedOrgan(time, chord.organ, vel, 0.11)),
          oneShot(7, 10, ({ time }) => voices.riser(time, 71, SIXTEENTH * 6)),
        ],
      },

      // ACT 4: SPOTLESS COAST (Bars 30–32) — triumphant sparkling victory coast!
      {
        fromBar: 30,
        toBar: 32,
        name: 'spotless-coast',
        tracks: [
          hits('X.......X.......', { X: 0.72 }, ({ time }, vel) => voices.kick(time, vel)),
          hits('....C.......C...', { C: 0.68 }, ({ time }, vel) => voices.clap(time, vel)),
          hits('..w...w...w...w.', { w: 0.5 }, ({ time }, vel) => voices.woodblock(time, 1020, vel)),
          hits('R.......O.......', { R: 0.78, O: 0.68 }, ({ time, chord }, vel, sym) =>
            voices.bass(time, sym === 'O' ? chord.bass + 12 : chord.bass, vel, 0.36)),
          hits('S.......S.......', { S: 0.75 }, ({ time, chord }, vel) =>
            voices.reedOrgan(time, chord.organ, vel, 0.28)),
          fn(({ time, step, chord }) => {
            if (step % 2 === 0) {
              const idx = (step / 2) % chord.arp.length;
              voices.mallet(time, chord.arp[idx], 0.55, 0.34);
            }
          }),
        ],
      },
    ],
  });

  function scheduleStep({ mode, index, position, time }: BeatLevelAudioStep) {
    if (mode !== 'run') {
      // Gentle attract-screen workshop music box (soft bell mallets & tiny wood ticks)
      const step = index % 16;
      const bar = Math.floor(index / 16);
      const chord = MAIN_CHORDS[bar % 4];
      if (step === 0 || step === 6 || step === 10) {
        const idx = step === 0 ? 0 : step === 6 ? 2 : 3;
        voices.mallet(time, chord.arp[idx], 0.38, 0.32);
      }
      if (step === 4 || step === 12) {
        voices.woodblock(time, 880, 0.25);
      }
      return;
    }

    if (position % STEPS_PER_BAR === 0) {
      arrangement.recordSectionStart(time, Math.floor(position / STEPS_PER_BAR));
    }
    arrangement.schedule(position, time);
  }

  // ---- Gameplay Action Audio (quantized to the transport & pitched to live harmony!) ----
  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'spill-core' || kind === 'spill-heart') bossIds.add(enemyId);
  });

  bus.on('lock', ({ lockCount }) => {
    const context = ctx;
    const dest = sfxDest();
    if (!context || !dest) return;
    const t = score.quantizePlayerAction(context.currentTime + 0.005);
    const midi = LOCK_SCALE[Math.min(LOCK_SCALE.length - 1, Math.max(0, lockCount - 1))];
    lockMalletVoice.play({
      context,
      time: t,
      midi,
      lockCount,
      gain: 0.16,
      destination: dest,
      sends: voices.playerSends(0.18),
    });
  });

  bus.on('fire', ({ volleySize, indexInVolley }) => {
    const context = ctx;
    const dest = sfxDest();
    if (!context || !dest) return;
    const t = score.quantizePlayerAction(context.currentTime + 0.004);
    const pos = score.arrangementPositionAt(t);
    const chord = score.chordAt(pos);
    const note = chord.organ[(indexInVolley ?? 0) % chord.organ.length];
    fireTwangVoice.play({
      context,
      time: t,
      midi: note,
      cutoff: 1650 + volleySize * 220,
      gain: 0.14,
      destination: dest,
    });
    voices.noiseBurst(t, 0.04, 0.025, 'highpass', 4200, dest);
  });

  bus.on('hit', ({ enemyId, lethal }) => {
    if (lethal) return;
    const context = ctx;
    const dest = sfxDest();
    if (!context || !dest) return;
    const t = context.currentTime + 0.004;
    const pos = score.arrangementPositionAt(t);
    const chord = score.chordAt(pos);
    const isBoss = bossIds.has(enemyId);
    if (isBoss) bossHits += 1;
    const escalation = isBoss ? Math.min(1, bossHits / 12) : 0;
    const midi = chord.arp[bossHits % chord.arp.length] + (isBoss ? Math.floor(escalation * 5) : 0);
    hitTapVoice.play({
      context,
      time: t,
      midi,
      vel: isBoss ? 0.95 + escalation * 0.35 : 0.72,
      bright: escalation,
      destination: dest,
      sends: voices.playerSends(0.22),
    });
  });

  bus.on('stage', () => {
    const context = ctx;
    const dest = sfxDest();
    if (!context || !dest) return;
    const t = score.nextGridTime(context.currentTime + 0.006, 0.5);
    const chord = score.chordAt(score.arrangementPositionAt(t));
    voices.reedOrgan(t, chord.organ, 0.95, 0.18);
    voices.mallet(t, chord.arp[3], 0.9, 0.4);
    voices.noiseBurst(t, 0.18, 0.09, 'bandpass', 2400, dest);
  });

  bus.on('kill', ({ enemyId, volleyId }) => {
    const context = ctx;
    const dest = sfxDest();
    if (!context || !dest) return;
    const kill = score.nextKill(context.currentTime + 0.004);
    const pos = score.arrangementPositionAt(kill.time);
    const mix = score.sectionMixAt(pos);

    const brightness = lerp(
      mix.from >= 2 ? 0.85 : mix.from === 1 ? 0.5 : 0.25,
      mix.to >= 2 ? 0.85 : mix.to === 1 ? 0.5 : 0.25,
      mix.t,
    );
    const decay = mix.to === 3 ? 0.36 : mix.to >= 2 ? 0.32 : 0.26;
    const isBoss = bossIds.delete(enemyId);

    // Primary melodic kill mallet note (the player is the soloist!)
    killBellVoice.play({
      context,
      time: kill.time,
      midi: kill.midi,
      decay: isBoss ? 0.52 : decay,
      brightness: isBoss ? 1.0 : brightness,
      gain: isBoss ? 1.25 : 1.0,
      destination: dest,
      sends: voices.playerSends(isBoss ? 0.5 : 0.32),
    });

    // Add clipped reed-organ double from Act 2 onward (or on boss kills!)
    if (mix.to >= 2 || isBoss || volleyId !== undefined) {
      const organGain = isBoss ? 1.0 : mix.to >= 2 ? 0.72 : 0.32;
      killOrganAccentVoice.play({
        context,
        time: kill.time,
        midi: kill.midi - 12,
        decay: 0.13,
        gain: organGain,
        destination: dest,
      });
    }

    // Crisp glue-snap pop transient
    voices.noiseBurst(kill.time, isBoss ? 0.22 : 0.08, isBoss ? 0.1 : 0.032, 'bandpass', 2600, dest);
  });

  bus.on('bossphase', ({ phase }) => {
    const context = ctx;
    if (!context) return;
    const t = score.nextGridTime(context.currentTime + 0.01, 1);
    if (phase === 'destroyed') {
      // Celebratory Dmaj9 bell-mallet & reed-organ fanfare as the last glue snaps clean!
      const fanfare = [74, 78, 81, 85, 86];
      for (let i = 0; i < fanfare.length; i += 1) {
        voices.mallet(t + i * SIXTEENTH * 0.5, fanfare[i], 0.9, 0.75);
      }
      voices.reedOrgan(t + SIXTEENTH * 2, [62, 66, 69, 73, 76], 0.95, 0.42);
      voices.clap(t, 1.0);
    } else if (phase === 'exposed') {
      voices.riser(t, 66, SIXTEENTH * 4);
      voices.clap(t, 0.9);
    }
  });

  bus.on('reject', () => {
    const context = ctx;
    const dest = sfxDest();
    if (!context || !dest) return;
    const t = context.currentTime + 0.004;
    rejectHonkVoice.play({ context, time: t, midi: 58, destination: dest });
    voices.noiseBurst(t, 0.1, 0.05, 'bandpass', 1100, dest);
  });

  bus.on('playerhit', () => {
    const context = ctx;
    const dest = sfxDest();
    if (!context || !dest) return;
    const t = context.currentTime + 0.004;
    glueHitVoice.play({ context, time: t, midi: 45, destination: dest });
    voices.noiseBurst(t, 0.22, 0.14, 'lowpass', 720, dest);
  });

  function handlePickup(scaleTier: number) {
    const context = ctx;
    const dest = sfxDest();
    if (!context || !dest) return;
    const now = context.currentTime;
    // Rate-limit to crisp sparkling rolls (~55ms apart) so 10 rescued pieces sing an arpeggio!
    if (now - lastPickupAt < 0.055) return;
    lastPickupAt = now;
    const pos = score.arrangementPositionAt(now);
    const lead = score.leadSetAt(pos);
    const midi = lead[pickupStep % lead.length] - (scaleTier === 2 ? 12 : 0);
    pickupStep += 1;
    pickupPlinkVoice.play({
      context,
      time: now + 0.004,
      midi,
      destination: dest,
      sends: voices.playerSends(0.16),
    });
  }

  activePickupListener = handlePickup;

  return {
    audio: runtime.audio,
    traceRun: runtime.traceRun,
  };
}
