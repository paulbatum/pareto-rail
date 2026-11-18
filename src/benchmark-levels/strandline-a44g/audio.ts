import type { EventBus } from '../../events';
import { createBeatLevelAudio, defineInstruments } from '../../engine/audio-kit';
import { voice, noiseHit } from '../../engine/audio-voices';
import { createScore } from '../../engine/score';
import { createArrangement, fn } from '../../engine/arrangement';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { BPM, duration, time } from './gameplay';

const harmony = [
  { bass: 38, pad: [50, 57, 64, 65], arp: [69, 72, 76, 77] }, // Dm9
  { bass: 34, pad: [50, 53, 57, 64], arp: [65, 69, 72, 76] }, // Bbmaj7(#11)
  { bass: 41, pad: [48, 55, 57, 64], arp: [67, 69, 72, 76] }, // Fmaj9
  { bass: 36, pad: [48, 55, 62, 65], arp: [67, 72, 74, 77] }, // Csus
];
type Chord = (typeof harmony)[number];
const clearChord = { bass: 38, pad: [50, 57, 62, 66], arp: [69, 74, 76, 78] };
const step = time.stepSeconds;
const bead = voice({
  oscillators: [
    { type: 'sine' },
    { type: 'sine', frequencyRatio: 2.006, gain: 0.28 },
    { type: 'sine', frequencyRatio: 3.98, gain: 0.08 },
  ],
  duration: 0.74,
  envelope: { attack: 0.008, decay: 0.74 },
});
const bowed = voice<{ span: number }>({
  oscillators: [
    { type: 'sine' },
    { type: 'triangle', detune: -4, gain: 0.34 },
    { type: 'sine', octave: 1, detune: 4, gain: 0.13 },
  ],
  duration: (s) => s.span,
  envelope: { attack: (s) => s.span * 0.31, decay: (s) => s.span },
  filter: { type: 'lowpass', cutoff: 1450 },
});
const heart = voice({
  oscillators: [{ type: 'sine' }, { type: 'triangle', gain: 0.1 }],
  duration: 0.56,
  frequencyAutomation: (t, hz) => [
    { type: 'set', value: hz * 1.65, time: t },
    { type: 'exponentialRamp', value: hz, time: t + 0.075 },
  ],
  envelope: { attack: 0.009, decay: 0.51 },
});
const sand = noiseHit({ filterType: 'bandpass', frequency: 3400, decay: 0.095 });
const knock = voice({
  oscillators: [{ type: 'triangle' }, { type: 'sine', frequencyRatio: 2.67, gain: 0.28 }],
  duration: 0.17,
  envelope: { attack: 0.004, decay: 0.16 },
});

function scoreStrandline(bus: EventBus, trace?: AudioTraceSink) {
  const score = createScore({
    bpm: BPM,
    stepsPerBar: 16,
    chords: harmony,
    barsPerChord: 2,
    sections: [
      { index: 0, fromBar: 0 },
      { index: 1, fromBar: 7 },
      { index: 2, fromBar: 16 },
    ],
    killLanes: {
      0: [0, 1, 2, 1, 0, 2, 3, 1, 2, 3, 4, 2, 3, 2, 1, 0],
      1: [2, 3, 4, 2, 5, 4, 3, 2, 1, 2, 3, 5, 6, 4, 3, 1],
      2: [4, 2, 3, 1, 0, 1, 2, 3, 5, 4, 3, 2, 4, 3, 1, 0],
    },
  });
  let cleared = false,
    restored = 0,
    core = -1;
  const runtime = createBeatLevelAudio({
    bus,
    trace,
    score,
    stepSeconds: step,
    runAlignment: 'step',
    beatNumber: 'position',
    volumeScale: 0.83,
    mix: {
      compressor: { threshold: -18, ratio: 4, attack: 0.009, release: 0.36 },
      delay: { time: step * 3, feedback: 0.32, dampHz: 2450 },
      reverb: { seconds: 3.6, decay: 2.7, level: 0.3 },
      noiseSeconds: 1,
    },
    onRunStart() {
      cleared = false;
      restored = 0;
      core = -1;
    },
    onBeforeBeat(s) {
      if (s.mode === 'run' && !s.step) arrangement.recordSectionStart(s.time, s.bar);
    },
    onStep(s) {
      if (s.mode === 'ambient' || cleared) {
        if (!s.step && s.bar % 2 === 0)
          voices.swell(s.time, cleared ? clearChord.pad : harmony[0].pad, 0.041, 4.9);
        if (s.step === 10 && s.bar % 2 === 1) voices.glass(s.time, cleared ? 78 : 76, 0.035, false);
      } else arrangement.schedule(s.position, s.time);
    },
  });
  const voices = defineInstruments(
    { trace, context: runtime.context },
    {
      swell(ctx, t, notes: readonly number[], gain: number, span: number) {
        const mix = runtime.mix()!;
        for (const [i, midi] of notes.entries())
          bowed.play({
            context: ctx,
            time: t + i * 0.035,
            midi,
            gain,
            span,
            destination: mix.duck,
            sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.35 }] : [],
          });
      },
      glass(ctx, t, midi: number, gain: number, action: boolean) {
        const m = runtime.mix()!;
        bead.play({
          context: ctx,
          time: t,
          midi,
          gain,
          destination: action ? m.sfx : m.duck,
          sends: [
            { destination: m.delaySend!, gain: 0.29 },
            { destination: m.reverbSend!, gain: 0.25 },
          ],
        });
      },
      heart(ctx, t, midi: number, gain: number) {
        heart.play({ context: ctx, time: t, midi, gain, destination: runtime.mix()!.duck });
      },
      shell(ctx, t, midi: number, gain: number, action: boolean) {
        const m = runtime.mix()!;
        knock.play({
          context: ctx,
          time: t,
          midi,
          gain,
          destination: action ? m.sfx : m.duck,
          sends: [{ destination: m.delaySend!, gain: 0.18 }],
        });
      },
      wash(ctx, t, gain: number, freq: number, decay: number, action: boolean) {
        const m = runtime.mix()!;
        sand.play({
          context: ctx,
          time: t,
          buffer: m.noiseBuffer!,
          velocity: gain,
          frequency: freq,
          decay,
          destination: action ? m.sfx : m.duck,
        });
      },
    },
  );
  const sustain = fn<Chord>(({ bar, step: s, time: t, chord }) => {
    if (s === 0 && bar % 2 === 0) voices.swell(t, chord.pad, 0.047, 4.85);
  });
  const pulse = fn<Chord>(({ step: s, time: t, chord, bar }) => {
    if (!s || (s === 9 && bar % 2 === 1)) voices.heart(t, chord.bass, !s ? 0.21 : 0.12);
    if (s === 3 && bar % 2 === 0) voices.heart(t, chord.bass + 12, 0.069);
  });
  const eddies = fn<Chord>(({ step: s, time: t, chord, bar }) => {
    if ([2, 7, 10, 14].includes(s))
      voices.shell(
        t,
        chord.pad[(bar + (s >> 1)) % 4] + (s === 7 ? 12 : 0),
        0.044 + Math.min(1, restored / 20) * 0.031,
        false,
      );
    if (s === 4 || s === 12) voices.wash(t, 0.055, 2300, 0.21, false);
  });
  const lanterns = fn<Chord>(({ step: s, time: t, chord, bar }) => {
    if (s === 0 || s === 6 || (s === 13 && bar % 2))
      voices.glass(
        t,
        chord.arp[(bar + (s >> 1)) % 4] - 12,
        0.045 + Math.min(0.034, restored * 0.0012),
        false,
      );
  });
  const arrangement = createArrangement<Chord>({
    stepsPerBar: 16,
    chordAt: score.chordAt,
    trace,
    emitSections: true,
    sections: [
      { name: 'Sounding', fromBar: 0, tracks: [sustain, pulse] },
      { name: 'Filaments', fromBar: 3, tracks: [sustain, pulse, eddies] },
      {
        name: 'Green moon',
        fromBar: 7,
        tracks: [
          sustain,
          lanterns,
          fn<Chord>(({ time: t, step: s, bar, chord }) => {
            if (!s && bar === 7) voices.swell(t, [...chord.pad, chord.arp[2]], 0.06, 4.65);
          }),
        ],
      },
      { name: 'Slipstream', fromBar: 10, tracks: [sustain, pulse, eddies, lanterns] },
      {
        name: 'At the crown',
        fromBar: 16,
        tracks: [
          pulse,
          fn<Chord>(({ step: s, time: t, bar, chord }) => {
            if (!s && bar % 2 === 0) voices.swell(t, [chord.bass + 12, ...chord.pad.slice(0, 2)], 0.06, 4.6);
            if ([0, 3, 6, 10, 14].includes(s)) voices.shell(t, chord.pad[(s + bar) % 4] - 12, 0.088, false);
            if (s === 7 || s === 15) voices.wash(t, 0.075, 1350 + s * 40, 0.11, false);
          }),
        ],
      },
    ],
  });
  const instant = () => runtime.context()?.currentTime ?? 0;
  function live(t: number) {
    return cleared ? clearChord : score.chordAt(score.arrangementPositionAt(t));
  }
  bus.on('spawn', (e) => {
    if (e.kind === 'parent') core = e.enemyId;
  });
  bus.on('lock', (e) => {
    const t = score.quantizePlayerAction(instant()),
      note = live(t).arp[(e.lockCount - 1) % 4];
    voices.shell(t, note + (e.lockCount > 4 ? 12 : 0), 0.105, true);
  });
  bus.on('fire', (e) => {
    const t = score.quantizePlayerAction(instant()),
      ch = live(t);
    voices.wash(t, 0.046, 2100 + e.volleySize * 170, 0.11, true);
    voices.shell(t, ch.pad[(e.indexInVolley ?? 0) % 4], 0.088, true);
    if (e.volleySize === 6 && !e.indexInVolley) {
      voices.glass(t, ch.arp[0], 0.13, true);
      runtime.mix()?.duckAt(t, 0.68, 0.43);
    }
  });
  bus.on('hit', (e) => {
    const t = score.nextGridTime(instant(), 0.5),
      ch = live(t);
    voices.shell(t, ch.pad[1], e.lethal ? 0.044 : 0.12, true);
    if (e.enemyId === core && !e.lethal)
      voices.glass(t, ch.arp[3 - Math.min(3, e.hitPointsRemaining)] + 12, 0.14, true);
  });
  bus.on('kill', (e) => {
    if (e.letter) return;
    restored++;
    if (e.enemyId === core) {
      cleared = true;
      const t = score.nextGridTime(instant(), 2);
      runtime.mix()?.duckAt(t, 0.15, 1.2);
      voices.swell(t, clearChord.pad, 0.082, 5.8);
      [81, 78, 76, 69, 74].forEach((n, i) => voices.glass(t + i * step * 2, n, 0.14 - i * 0.015, true));
    } else {
      const k = score.nextKill(instant());
      voices.glass(k.time, k.midi, 0.12 + 0.009 * (e.indexInVolley ?? 0), true);
    }
  });
  bus.on('reject', () => {
    const t = score.quantizePlayerAction(instant()),
      ch = live(t);
    voices.wash(t, 0.1, 760, 0.21, true);
    voices.shell(t, ch.pad[1] - 12, 0.13, true);
    voices.shell(t + step, ch.bass, 0.09, true);
  });
  return runtime;
}
export const createAudio = (bus: EventBus) => scoreStrandline(bus).audio;
export const traceStrandlineAudio = createAudioTraceHarness({
  level: 'strandline-a44g',
  bpm: BPM,
  stepSeconds: step,
  defaultSeconds: duration,
  createAudio: scoreStrandline,
});
