import type { EventBus } from '../../events';
import { createArrangement, fn } from '../../engine/arrangement';
import { createBeatLevelAudio, defineInstruments, playNoiseHit } from '../../engine/audio-kit';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { voice } from '../../engine/audio-voices';
import { createScore } from '../../engine/score';
import { BPM, duration, time } from './gameplay';

const chord = (bass: number, third: number, fifth: number, top: number) => ({ bass, notes: [third, fifth, top], arp: [bass + 24, third + 12, fifth + 12, top + 12] });
const changes = [chord(41, 57, 60, 62), chord(38, 54, 57, 60), chord(43, 58, 62, 65), chord(36, 55, 58, 62)];
const middle = [chord(34, 53, 57, 62), chord(35, 53, 56, 62), chord(36, 52, 55, 58), changes[0]];
const sections = [{ index: 0, fromBar: 0 }, { index: 1, fromBar: 10 }, { index: 2, fromBar: 19 }, { index: 3, fromBar: 24 }, { index: 4, fromBar: 30 }];
const tine = voice({ oscillators: [{ type: 'sine' }, { type: 'sine', frequencyRatio: 3.02, gain: .17 }], duration: .27, envelope: { attack: .003, decay: .26 } });
const reed = voice({
  oscillators: [{ type: 'square', gain: .6 }, { type: 'triangle', octave: 1, gain: .45, detune: 5 }],
  filter: { type: 'lowpass', cutoff: 1600 },
  duration: .12,
  envelope: { attack: .012, decay: .105 }
});
const bass = voice({
  oscillators: [{ type: 'triangle' }, { type: 'sine', gain: .5 }],
  duration: .22,
  envelope: { attack: .005, decay: .21 },
  frequencyAutomation: (t, hz) => [{ type: 'set', value: hz * 1.08, time: t }, { type: 'exponentialRamp', value: hz, time: t + .027 }]
});
const thud = voice({
  oscillators: [{ type: 'sine' }],
  duration: .15,
  envelope: { decay: .14 },
  frequencyAutomation: t => [{ type: 'set', value: 148, time: t }, { type: 'exponentialRamp', value: 47, time: t + .083 }]
});
export const traceTinkerBallAudio = createAudioTraceHarness({
  level: 'tinker-ball-l402', bpm: BPM, stepSeconds: time.stepSeconds, defaultSeconds: duration, createAudio: workshopAudio,
});

export function createAudio(bus: EventBus) {
  return workshopAudio(bus).audio;
}

function workshopAudio(bus: EventBus, trace?: AudioTraceSink) {
  const score = createScore({
    bpm: BPM,
    stepsPerBar: 16,
    barsPerChord: 1,
    chords: changes,
    alternateChordSets: [{ fromBar: 10, toBar: 19, chords: middle }, { fromBar: 24, toBar: 30, chords: [changes[2], changes[1], changes[2], changes[3]] }, { fromBar: 30, chords: [changes[3], changes[0]] }],
    sections,
    killLanes: {
      0: [0, 1, 2, 1, 3, 2, 1, 0, 1, 2, 3, 4, 2, 1, 2, 3],
      1: [2, 3, 1, 4, 2, 5, 4, 2, 1, 3, 2, 4, 3, 2, 1, 0],
      2: [3, 2, 0, 1, 3, 5, 2, 4, 3, 1, 2, 4, 6, 5, 3, 2],
      3: [0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 3, 5, 2, 4, 1, 3],
      4: [4, 3, 2, 1, 0, 1, 2, 3]
    }
  });
  let boss = -1;
  const runtime = createBeatLevelAudio({
    bus,
    trace,
    bpm: BPM,
    score,
    stepSeconds: time.stepSeconds,
    beatNumber: 'position',
    volumeScale: .82,
    mix: {
      noiseSeconds: 1,
      compressor: { threshold: -17, ratio: 4, release: .16 },
      delay: { time: time.stepSeconds * 3, feedback: .17, dampHz: 2850, sendGain: .67 }
    },
    onRunStart() { boss = -1; },
    onStep({ position, step, bar, time: t, mode }) {
      if (mode === 'run') {
        if (step === 0) arrangement.recordSectionStart(t, bar);
        arrangement.schedule(position, t);
      } else if (step % 4 === 0) {
        const note = changes[bar % 4];
        voices.mallet(t, note.arp[[0, 2, 1, 3][step / 4]], .094, false);
        if (!step) voices.low(t, note.bass, .1);
      }
    }
  });
  const voices = defineInstruments({ context: runtime.context, trace }, {
    mallet(ctx, t, midi: number, gain: number, player: boolean) {
      const m = runtime.mix()!;
      tine.play({ context: ctx, time: t, midi, gain, destination: player ? m.sfx : m.music, sends: m.delaySend ? [{ destination: m.delaySend, gain: .12 }] : [] });
    },
    chord(ctx, t, notes: number[], gain: number) { for (const midi of notes) reed.play({ context: ctx, time: t, midi, gain, destination: runtime.mix()!.music }); },
    low(ctx, t, midi: number, gain: number) { bass.play({ context: ctx, time: t, midi, gain, destination: runtime.mix()!.music }); },
    drum(ctx, t, gain: number) { thud.play({ context: ctx, time: t, frequency: 85, gain, destination: runtime.mix()!.music }); },
    friction(ctx, t, freq: number, gain: number, decay: number, player: boolean) {
      const m = runtime.mix()!;
      if (m.noiseBuffer) playNoiseHit({
        context: ctx,
        time: t,
        buffer: m.noiseBuffer,
        velocity: gain,
        decay,
        filterType: 'bandpass',
        frequency: freq,
        destination: player ? m.sfx : m.music
      });
    },
  });
  const melody = [0, -1, -1, 2, -1, -1, 1, -1, 3, -1, -1, -1, 2, -1, 1, -1];
  const reply = [-1, -1, 3, -1, 2, -1, -1, 1, -1, -1, 0, -1, -1, 2, -1, -1];
  const arrangement = createArrangement({
    stepsPerBar: 16,
    chordAt: score.chordAt,
    trace, emitSections: true,
    sections: sections.map(({ fromBar, index }) => ({
      fromBar,
      name: ['Button box', 'Bobbins', 'Long measure', 'Pitch pot', 'Coda'][index],
      tracks: [
        fn<typeof changes[number]>(({ step, bar, time: t, chord: c }) => {
          const swing = t + (step % 2 ? .019 : 0), coda = index === 4;
          if (coda && bar >= 31) {
            if (step === 0) {
              voices.low(t, 41, .32);
              voices.chord(t, [53, 57, 60, 62], .044);
            }
            if ([0, 3, 6, 8].includes(step)) voices.mallet(swing, [77, 81, 84, 89][[0, 3, 6, 8].indexOf(step)], .15, false);
            return;
          }
          const heavy = index === 3;
          if (step === 0 || step === 8 || (index > 0 && step === 14 && bar % 2)) voices.drum(t, step === 0 ? .4 : .29);
          if (step === 4 || step === 12) { for (let i = 0; i < 3; i++)voices.friction(t + i * .012, 1400 + 400 * i, .16 - .03 * i, i === 2 ? .084 : .018, false); }
          if (step % 4 === 2 || (step === 15 && bar % 2)) voices.friction(swing, step === 15 ? 4100 : 3100, .072, .037, false);
          const pattern = heavy ? [0, 2, 6, 8, 11, 14] : index === 0 ? [0, 6, 8, 14] : [0, 3, 6, 8, 11, 14];
          if (pattern.includes(step)) voices.low(swing, c.bass + (step === 6 ? 7 : step === 14 ? (bar % 2 ? 11 : 12) : step === 11 ? 12 : 0), step % 8 === 0 ? .26 : .17);
          if ((heavy ? [2, 7, 10, 14] : [2, 6, 10, bar % 2 ? 15 : 13]).includes(step)) voices.chord(swing, c.notes, .036 + (heavy ? .009 : 0));
          const degree = (bar % 2 ? reply : melody)[step];
          if (degree >= 0 && (!heavy || step % 4 === 0)) voices.mallet(swing, c.arp[degree] - (bar % 2 ? 12 : 0), .11, false);
          if (index >= 1 && bar % 4 === 1 && step >= 12) voices.friction(swing, 1100 + step * 100, .09, .026, false);
        })
      ]
    }))
  });
  function action(fn: (t: number, notes: readonly number[]) => void) {
    const ctx = runtime.context();
    if (!ctx) return;
    const t = score.quantizePlayerAction(ctx.currentTime);
    fn(t, score.leadSetAt(score.arrangementPositionAt(t)));
  }
  const off = [
    bus.on('spawn', e => { if (e.kind === 'spill') boss = e.enemyId; }),
    bus.on('lock', e => action((t, notes) => voices.mallet(t, notes[(e.lockCount - 1) % notes.length] + 12, .085, true))),
    bus.on('fire', e => action((t, notes) => {
      voices.friction(t, 2600, .13, .047, true);
      voices.mallet(t, notes[(e.indexInVolley ?? 0) % 4], .068, true);
      if (e.volleySize === 6 && e.indexInVolley === 0) {
        runtime.mix()?.duckAt(t, .76, .26);
        for (let i = 0; i < 4; i++)voices.friction(t + i * .035, 2000 + 550 * i, .14, .04, true);
      }
    })),
    bus.on('hit', e => action((t, notes) => {
      voices.friction(t, 1050, .095, .036, true);
      if (!e.lethal) voices.mallet(t, notes[e.hitStageIndex + 1] + 12, .13 + e.hitStageIndex * .035, true);
    })),
    bus.on('stage', e => action((t, notes) => { for (let i = 0; i < 3; i++)voices.mallet(t + i * time.stepSeconds * .5, notes[i + e.stageIndex], .16, true); })),
    bus.on('kill', e => {
      const ctx = runtime.context();
      if (!ctx) return;
      const k = score.nextKill(ctx.currentTime);
      voices.mallet(k.time, k.midi, .23, true);
      if (e.enemyId === boss) {
        runtime.mix()?.duckAt(k.time, .48, .55);
        [0, 4, 7, 12].forEach((n, i) => voices.mallet(k.time + i * time.stepSeconds, k.midi + n, .19, true));
      }
    }),
    bus.on('bossphase', e => {
      if (e.phase === 'destroyed') action((t, notes) => {
        voices.friction(t, 2800, .27, .067, true);
        voices.mallet(t, notes[0], .24, true);
        voices.mallet(t + time.stepSeconds, notes[2], .17, true);
      });
    }),
    bus.on('reject', () => action((t, notes) => {
      voices.friction(t, 620, .23, .12, true);
      voices.mallet(t, notes[0] - 12, .13, true);
      voices.mallet(t + .075, notes[0] - 17, .12, true);
    }))
  ];
  return {
    traceRun: runtime.traceRun,
    audio: { ...runtime.audio, dispose() {
      off.forEach(f => f());
      runtime.audio.dispose();
    } }
  };
}
