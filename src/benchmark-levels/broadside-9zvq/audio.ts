import type { EventBus } from '../../events';
import { createBeatLevelAudio } from '../../engine/audio-kit';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { createArrangement, fn } from '../../engine/arrangement';
import { createScore } from '../../engine/score';
import { BPM, DURATION, musicTime, sections } from './gameplay';
import { orchestra } from './orchestra';

const stepSeconds = musicTime.stepSeconds;
function harmony(root: number, major: boolean) {
  return { root, third: major ? 4 : 3, arp: [root + 24, root + 24 + (major ? 4 : 3), root + 31, root + 38] };
}
const dm = harmony(38, false),
  bb = harmony(34, true),
  f = harmony(41, true),
  a = harmony(33, true);
const gm = harmony(43, false),
  c = harmony(36, true),
  eb = harmony(39, true),
  d = harmony(38, true);
const chords = [
  dm,
  bb,
  f,
  a,
  dm,
  c,
  bb,
  gm,
  dm,
  bb,
  f,
  a,
  gm,
  eb,
  a,
  dm,
  bb,
  gm,
  eb,
  dm,
  a,
  bb,
  c,
  a,
  dm,
  eb,
  gm,
  a,
  d,
  d,
];
type Chord = typeof dm;
function music(bus: EventBus, trace?: AudioTraceSink) {
  const score = createScore({
    bpm: BPM,
    stepsPerBar: 16,
    chords,
    sections: [
      { index: 0, fromBar: 0 },
      { index: 1, fromBar: 11 },
      { index: 2, fromBar: 17 },
      { index: 3, fromBar: 28 },
    ],
    killLanes: {
      0: [0, 1, 2, 3, 2, 1, 2, 4, 3, 4, 5, 4, 2, 1, 2, 3],
      1: [4, 2, 1, 0, 1, 2, 4, 5, 4, 3, 2, 4, 2, 1, 2, 3],
      2: [0, 2, 1, 2, 3, 2, 4, 5, 4, 3, 4, 2, 1, 2, 3, 4],
      3: [0, 1, 2, 4, 5, 4, 3, 2],
    },
  });
  let victory = false;
  const runtime = createBeatLevelAudio({
    bus,
    trace,
    bpm: BPM,
    stepSeconds,
    stepsPerBar: 16,
    score,
    runAlignment: 'step',
    volumeScale: 0.87,
    mix: {
      reverb: { seconds: 2.2, decay: 3.3, level: 0.24 },
      noiseSeconds: 1.2,
      compressor: { threshold: -17, ratio: 3.2, attack: 0.012, release: 0.24 },
    },
    onRunStart() {
      victory = false;
    },
    onStep({ position, time, mode, step, bar }) {
      if (mode === 'ambient') {
        if (step === 0 && bar % 2 === 0) {
          v.horns(time, 50, 2.7, 0.38);
          v.violins(time + 0.16, 57, 3.1, 0.32);
        }
        if (step === 12 && bar % 4 === 1) v.signal(time, 69, 0.2);
        return;
      }
      if (step === 0) arrangement.recordSectionStart(time, bar);
      arrangement.schedule(position, time);
    },
    onDispose() {
      for (const off of listeners) off();
    },
  });
  const v = orchestra(runtime, trace);
  // A fifth, a falling third and a suspension are the pilot's leitmotif.
  // Each entry is a sixteenth-note onset, scale interval and length in beats.
  const calls = [
    [
      [0, 0, 1.45],
      [6, 7, 0.4],
      [8, 12, 1.78],
    ],
    [
      [0, 7, 1.3],
      [6, 4, 0.42],
      [8, 2, 1.35],
      [14, 0, 0.46],
    ],
    [
      [0, 7, 1.75],
      [8, 12, 0.7],
      [12, 7, 0.85],
    ],
    [
      [0, 4, 1.3],
      [6, 2, 0.48],
      [8, 0, 1.8],
    ],
  ];
  const arrangement = createArrangement<Chord>({
    chordAt: score.chordAt,
    stepsPerBar: 16,
    trace,
    emitSections: true,
    sections: sections.map((section, index) => ({
      name: section.name,
      fromBar: section.time / 2,
      tracks: [
        fn<Chord>(({ bar, barInSection, step, time, chord }) => {
          const { root, third } = chord;
          if (index === 4) {
            if (step === 0 && barInSection === 0) v.violins(time, 69, 2.9, 0.23);
            if (step === 8 && barInSection === 1) v.cellos(time, 45, 0.9, 0.28);
            return;
          }
          if (index === 8) {
            if (victory || trace) {
              if (step === 0) {
                v.timpani(time, 38, 0.87);
                for (const n of [50, 57, 66]) v.violins(time, n, 1.92, 0.56);
                v.horns(time, barInSection ? 62 : 57, barInSection ? 1.9 : 0.65, 0.96);
              }
              if (!barInSection && (step === 6 || step === 8 || step === 12))
                v.horns(time, step === 6 ? 62 : step === 8 ? 66 : 69, step === 6 ? 0.2 : 0.46, 0.98);
              if (!barInSection && step === 0) v.cymbal(time, 0.8, 1.48);
            } else if (step === 0) {
              v.cellos(time, 38, 1.85, 0.6);
              v.horns(time, barInSection ? 50 : 53, 1.7, 0.48);
            }
            return;
          }
          const charge = index === 2 || index === 6 || index === 7;
          const push = 0.6 + Math.min(0.38, barInSection * 0.09) + (charge ? 0.11 : 0);
          if (step === 0) {
            v.cellos(time, root, charge ? 0.7 : 1.55, push);
            v.violins(time + 0.019, root + 19, 1.81, (index === 0 ? 0.45 : 0.63) * push);
            v.violins(time + 0.047, root + 12 + third, 1.73, 0.46 * push);
          }
          const strokes = charge ? [0, 2, 4, 7, 8, 10, 12, 14] : [0, 3, 6, 8, 12, 14];
          if (strokes.includes(step)) {
            const sequence = [0, 7, 12, 7, third, 7, 12, 7];
            v.cellos(
              time + 0.008,
              root + 12 + sequence[strokes.indexOf(step)],
              charge ? 0.15 : 0.195,
              (step % 4 === 0 ? 0.75 : 0.47) * push,
            );
            if (index === 7 && step % 2 === 0)
              v.violins(time + 0.015, root + 24 + (step % 4 === 0 ? third : 7), 0.135, 0.42);
          }
          const line = calls[bar % 4];
          for (const [on, interval, beats] of line) {
            if (on !== step) continue;
            const n = root + 12 + (interval === 4 ? third : interval);
            v.horns(time, n, beats * 0.49, push);
            if (charge && step % 8 === 0) v.horns(time + 0.035, n - 12, beats * 0.4, push * 0.48);
          }
          if (step === 0 || (step === 10 && bar % 2 === 0) || (charge && step === 8))
            v.timpani(time, root + (step === 10 ? 7 : 0), step === 0 ? 0.85 : 0.53);
          if ((bar === 5 || bar === 10 || bar === 16 || bar === 23 || bar === 27) && step >= 12) {
            v.timpani(time, root + 7, 0.29 + (step - 12) * 0.12);
          }
          if (barInSection === 0 && step === 0) v.cymbal(time, index === 0 ? 0.36 : 0.71, 1.02);
        }),
      ],
    })),
  });
  function action(fn: (t: number, p: number) => void) {
    const ctx = runtime.context();
    if (!ctx) return;
    const t = score.quantizePlayerAction(ctx.currentTime + 0.004);
    fn(t, score.arrangementPositionAt(t));
  }
  const kinds = new Map<number, string>();
  const listeners = [
    bus.on('runstart', () => kinds.clear()),
    bus.on('spawn', ({ enemyId, kind }) => kinds.set(enemyId, kind)),
    bus.on('miss', ({ enemyId }) => kinds.delete(enemyId)),
    bus.on('lock', ({ lockCount }) =>
      action((t, p) => v.signal(t, score.leadSetAt(p)[(lockCount - 1) % 6] + 12, 0.47)),
    ),
    bus.on('fire', ({ volleySize, indexInVolley }) =>
      action((t, p) => {
        v.railgun(t, score.chordAt(p).root + 19, 0.62);
        if (volleySize === 6 && indexInVolley === 0) {
          v.timpani(t, score.chordAt(p).root, 1.05);
          runtime.mix()?.duckAt(t, 0.68, 0.22);
        }
      }),
    ),
    bus.on('hit', ({ enemyId }) =>
      action((t, p) => {
        const n = score.chordAt(p).root;
        if (kinds.get(enemyId) === 'generator' || kinds.get(enemyId) === 'reactor') {
          v.timpani(t, n, 1.03);
          v.signal(t, n + 31, 0.81);
        } else v.railgun(t, n + 7, 0.4);
      }),
    ),
    bus.on('kill', ({ enemyId, letter }) => {
      kinds.delete(enemyId);
      const ctx = runtime.context();
      if (!ctx) return;
      const note = score.nextKill(ctx.currentTime + 0.008);
      v.signal(note.time, note.midi + 12, letter ? 0.44 : 0.86);
    }),
    bus.on('stage', () =>
      action((t, p) => {
        const n = score.chordAt(p).root;
        v.railgun(t, n + 24, 0.92);
        v.signal(t + 0.125, n + 43, 0.89);
      }),
    ),
    bus.on('reject', () =>
      action((t, p) => {
        const n = score.chordAt(p).root;
        v.railgun(t, n + 14, 0.86);
        v.railgun(t + 0.084, n + 12, 0.74);
      }),
    ),
    bus.on('playerhit', () =>
      action((t, p) => {
        v.timpani(t, score.chordAt(p).root - 5, 1);
        v.cymbal(t, 0.61, 0.22);
      }),
    ),
    bus.on('bossphase', ({ phase }) => {
      if (phase === 'destroyed') victory = true;
      action((t, p) => {
        const n = score.chordAt(p).root;
        if (phase === 'summoned') v.horns(t, n, 0.87, 0.94);
        if (phase === 'exposed') {
          v.cymbal(t, 0.84, 0.85);
          [0, 7, 12].forEach((q, i) => v.signal(t + i * 0.09, n + 24 + q, 0.85));
        }
        if (phase === 'destroyed') {
          runtime.mix()?.duckAt(t, 0.16, 0.74);
          v.railgun(t, 26, 1.26);
          v.cymbal(t + 0.15, 1.05, 1.3);
          [50, 57, 62].forEach((q, i) => v.horns(t + 0.28 + i * 0.125, q, 0.74, 0.82));
        }
      });
    }),
  ];
  return runtime;
}
export const createAudio = (bus: EventBus) => music(bus).audio;
export const traceBroadsideAudio = createAudioTraceHarness({
  level: 'broadside-9zvq',
  bpm: BPM,
  stepSeconds,
  defaultSeconds: DURATION,
  createAudio: music,
});
