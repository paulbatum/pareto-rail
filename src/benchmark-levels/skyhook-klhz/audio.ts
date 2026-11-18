import type { EventBus } from '../../events';
import { createBeatLevelAudio, defineInstruments } from '../../engine/audio-kit';
import { createArrangement, fn, hits, oneShot } from '../../engine/arrangement';
import { voice, noiseHit } from '../../engine/audio-voices';
import { createScore } from '../../engine/score';
import { BPM, TIME } from './gameplay';

// Open ninths over a moving pedal. The cable figure persists after the
// weather, bass drum, and finally the resonant body of the car fall away.
const harmony = [
  { bass: 38, arp: [62, 64, 69, 73] },
  { bass: 35, arp: [59, 62, 66, 69] },
  { bass: 31, arp: [59, 62, 66, 69] },
  { bass: 33, arp: [61, 64, 69, 71] },
];
type Chord = (typeof harmony)[number];
const lane = [0, 1, 2, 3, 2, 1, 4, 3, 2, 4, 5, 4, 3, 2, 1, 2];
const string = voice({
  oscillators: [
    { type: 'sine' },
    { type: 'triangle', detune: -6, gain: 0.32 },
    { type: 'sine', frequencyRatio: 2.005, gain: 0.17 },
  ],
  gainAutomation: (t, g, c: { duration: number }) => [
    { type: 'set', value: 0.0001, time: t },
    { type: 'linearRamp', value: g, time: t + Math.min(0.61, c.duration * 0.27) },
    { type: 'exponentialRamp', value: 0.0001, time: t + c.duration },
  ],
});
const tine = voice({
  oscillators: [
    { type: 'sine' },
    { type: 'sine', frequencyRatio: 2.72, gain: 0.18 },
    { type: 'triangle', frequencyRatio: 2, gain: 0.1 },
  ],
  gainAutomation: (t, g, c: { duration: number }) => [
    { type: 'set', value: 0.0001, time: t },
    { type: 'linearRamp', value: g, time: t + 0.004 },
    { type: 'exponentialRamp', value: 0.0001, time: t + c.duration },
  ],
});
const knock = voice({
  oscillators: [{ type: 'sine' }, { type: 'triangle', gain: 0.2 }],
  frequencyAutomation: (t, f) => [
    { type: 'set', value: f * 1.78, time: t },
    { type: 'exponentialRamp', value: f, time: t + 0.048 },
  ],
  stopPadding: 0.015,
});
const air = noiseHit({ filterType: 'bandpass', frequency: 1800, decay: 0.27 });

export function createAudio(bus: EventBus) {
  const sections = [
    { index: 'rain', fromBar: 0 },
    { index: 'break', fromBar: 7 },
    { index: 'edge', fromBar: 15 },
    { index: 'derrick', fromBar: 22 },
    { index: 'capture', fromBar: 29 },
  ];
  const score = createScore({
    bpm: BPM,
    stepsPerBar: 16,
    chords: harmony,
    barsPerChord: 2,
    sections,
    leadSet: (c) => [...c.arp.map((n) => n + 12), ...c.arp.map((n) => n + 24)],
    killLanes: {
      rain: lane,
      break: [1, 2, 3, 5, 4, 3, 2, 4],
      edge: [3, 2, 1, 4, 3, 1, 0, 2],
      derrick: [0, 1, 2, 4, 1, 2, 4, 5],
      capture: lane,
    },
  });
  let docked = false,
    boss = -1;
  const runtime = createBeatLevelAudio({
    bus,
    score,
    stepSeconds: TIME.stepSeconds,
    runAlignment: 'step',
    volumeScale: 0.82,
    mix: {
      compressor: { threshold: -17, ratio: 3.5 },
      noiseSeconds: 2,
      reverb: { seconds: 2.6, decay: 2.4, level: 0.22 },
    },
    onStep({ mode, time, position, step, bar }) {
      if (mode === 'run') arrangement.schedule(position, time);
      else if (!docked && step === 0 && bar % 2 === 0) {
        inst.bow(time, 50, 0.12, 2.9, -0.55);
        inst.bow(time + 0.45, 57, 0.07, 2.3, 0.5);
      }
    },
    onRunStart() {
      docked = false;
      boss = -1;
    },
    onRunEnd() {
      docked = true;
    },
  });
  const inst = defineInstruments(
    { context: runtime.context },
    {
      bow(ctx, t, n: number, level: number, dur: number, pan: number) {
        const mix = runtime.mix();
        if (!mix) return;
        const stereo = ctx.createStereoPanner();
        stereo.pan.value = pan;
        stereo.connect(mix.duck);
        if (mix.reverbSend) stereo.connect(mix.reverbSend);
        const result = string.play({
          context: ctx,
          time: t,
          midi: n,
          duration: dur,
          velocity: level,
          destination: stereo,
        });
        result[0].oscillator.addEventListener('ended', () => stereo.disconnect(), { once: true });
      },
      tine(ctx, t, n: number, amount: number, dur: number, player: boolean) {
        const mix = runtime.mix();
        if (!mix) return;
        tine.play({
          context: ctx,
          time: t,
          midi: n,
          duration: dur,
          velocity: amount,
          destination: player ? mix.sfx : mix.duck,
        });
      },
      thud(ctx, t, n: number, g: number, dur: number, player: boolean) {
        const mix = runtime.mix();
        if (!mix) return;
        knock.play({
          context: ctx,
          time: t,
          midi: n,
          duration: dur,
          velocity: g,
          destination: player ? mix.sfx : mix.duck,
        });
      },
      breath(ctx, t, g: number, hz: number, dur: number, player: boolean) {
        const mix = runtime.mix();
        if (!mix?.noiseBuffer) return;
        air.play({
          context: ctx,
          time: t,
          buffer: mix.noiseBuffer,
          frequency: hz,
          velocity: g,
          decay: dur,
          offset: (t * 0.23) % 1,
          destination: player ? mix.sfx : mix.duck,
        });
      },
    },
  );
  const pad = fn<Chord>(({ time, step, chord }) => {
    if (step === 0) {
      inst.bow(time, chord.arp[0] - 12, 0.129, 2.54, -0.78);
      inst.bow(time + 0.11, chord.arp[2] - 12, 0.088, 2.7, 0.78);
    }
    if (step === 8) inst.bow(time, chord.arp[1] - 12, 0.07, 1.72, 0.38);
  });
  const wind = hits<Chord>('x..s..s.x.s..s..', { x: 0.145, s: 0.065 }, ({ time, step }, g) =>
    inst.breath(time, g, step === 0 ? 940 : 2300, step === 0 ? 0.61 : 0.105, false),
  );
  const drive = hits<Chord>('O.....o...o..o..', { O: 0.29, o: 0.13 }, ({ time, chord }, g) =>
    inst.thud(time, chord.bass - 2, g, 0.34, false),
  );
  const pulley = fn<Chord>(({ time, step, chord, bar }) => {
    if ([0, 6, 10, 15].includes(step))
      inst.tine(
        time,
        chord.arp[step === 0 ? 0 : step === 6 ? 2 : step === 10 ? 1 : bar % 2 ? 3 : 0] - 12,
        0.102,
        0.65,
        false,
      );
  });
  const high = fn<Chord>(({ time, step, chord, barInSection }) => {
    if (step === 0) inst.bow(time, chord.bass + 12, 0.105 - barInSection * 0.005, 2.9, -0.22);
    if (step === 8 || (step === 14 && barInSection % 2 === 0))
      inst.tine(time, chord.arp[2] - 12, 0.072, 0.91, false);
  });
  const gait = fn<Chord>(({ time, step, chord, barInSection }) => {
    if (!docked && (step === 0 || (step === 9 && barInSection >= 2)))
      inst.thud(time, chord.bass - 5, 0.16, 0.54, false);
    if (step === 6 && barInSection % 2 === 0) inst.tine(time, chord.arp[1], 0.038, 1.36, false);
  });
  const arrangement = createArrangement({
    stepsPerBar: 16,
    chordAt: score.chordAt,
    sections: [
      { name: 'Under weather', fromBar: 0, tracks: [pad, wind, drive, pulley] },
      {
        name: 'Cloudbreak',
        fromBar: 7,
        tracks: [pad, pulley, oneShot<Chord>(0, 0, ({ time }) => inst.breath(time, 0.24, 3200, 1.2, false))],
      },
      { name: 'Thin air', fromBar: 15, tracks: [high] },
      { name: 'Derrick', fromBar: 22, tracks: [gait] },
      {
        name: 'Capture',
        fromBar: 29,
        tracks: [
          oneShot<Chord>(2, 2, ({ time }) => {
            inst.thud(time, 35, 0.14, 0.23, false);
            inst.tine(time + 0.086, 69, 0.047, 0.54, false);
          }),
        ],
      },
    ],
  });
  function action(play: (time: number, c: Chord) => void, immediate = false) {
    const ctx = runtime.context();
    if (!ctx) return;
    const t = immediate ? ctx.currentTime : score.quantizePlayerAction(ctx.currentTime);
    play(t, score.chordAt(score.arrangementPositionAt(t)));
  }
  const off = [
    bus.on('spawn', (e) => {
      if (e.kind === 'derrick') boss = e.enemyId;
    }),
    bus.on('lock', (e) =>
      action((t, c) =>
        inst.tine(t, c.arp[(e.lockCount - 1) % 4] + (e.lockCount > 4 ? 12 : 0), 0.096, 0.155, true),
      ),
    ),
    bus.on('fire', (e) =>
      action((t, c) => {
        inst.thud(t, c.bass + 7, 0.12, 0.18, true);
        if (e.volleySize === 6 && e.indexInVolley === 0) {
          inst.breath(t, 0.21, 790, 0.26, true);
          inst.tine(t, c.arp[0], 0.19, 0.85, true);
        }
      }),
    ),
    bus.on('hit', (e) => {
      if (!e.lethal)
        action((t, c) => {
          const wear = e.enemyId === boss ? (12 - e.hitPointsRemaining) / 12 : 0;
          inst.tine(t, c.arp[Math.floor(wear * 3)] + 12, 0.11 + wear * 0.11, 0.15 + wear * 0.34, true);
          inst.breath(t, 0.085, 1000 + wear * 2100, 0.09, true);
        });
    }),
    bus.on('kill', (e) => {
      if (e.letter) return;
      const ctx = runtime.context();
      if (!ctx) return;
      const k = score.nextKill(ctx.currentTime);
      inst.tine(k.time, k.midi, 0.185, 0.55, true);
      if (e.enemyId === boss) {
        docked = true;
        runtime.mix()?.duckAt(k.time, 0.22, 0.72);
        inst.thud(k.time, 31, 0.35, 1.05, true);
        const c = score.chordAt(score.arrangementPositionAt(k.time));
        [2, 1, 0].forEach((degree, i) =>
          inst.tine(k.time + i * TIME.stepSeconds * 2, c.arp[degree], 0.17 - i * 0.038, 1.45, true),
        );
      }
    }),
    bus.on('playerhit', () =>
      action((t, c) => {
        inst.thud(t, c.bass - 5, 0.29, 0.63, true);
        inst.breath(t, 0.21, 450, 0.41, true);
      }, true),
    ),
    bus.on('miss', (e) => {
      if (!e.letter) action((t, c) => inst.thud(t, c.bass, 0.076, 0.12, true));
    }),
    bus.on('reject', () =>
      action((t, c) => {
        inst.thud(t, c.bass + 12, 0.16, 0.105, true);
        inst.thud(t + 0.096, c.bass + 5, 0.14, 0.14, true);
      }, true),
    ),
  ];
  return {
    ...runtime.audio,
    dispose() {
      off.forEach((f) => f());
      runtime.audio.dispose();
    },
  };
}
