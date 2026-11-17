import { createArrangement, fn, hits, oneShot } from '../../engine/arrangement';
import { createBeatLevelAudio, defineInstruments } from '../../engine/audio-kit';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { createScore } from '../../engine/score';
import type { EventBus } from '../../events';
import { BPM, bars, duration, music } from './timing';
import { bowed, celesta, cymbal, detonation, discharge, flute, horns, kettledrum, mallet, scatter } from './orchestra';

type Harmony = { bass: number; voicing: readonly number[]; arp: readonly number[] };
const dm = { bass: 38, voicing: [45, 53, 57, 62], arp: [74, 77, 81, 84] };
const bb = { bass: 34, voicing: [46, 53, 58, 62], arp: [74, 77, 79, 82] };
const gm = { bass: 43, voicing: [46, 50, 55, 58], arp: [74, 79, 82, 84] };
const a = { bass: 33, voicing: [45, 52, 57, 61], arp: [73, 76, 79, 81] };
const eb = { bass: 39, voicing: [46, 51, 55, 58], arp: [75, 77, 79, 82] };
const dMaj = { bass: 38, voicing: [45, 54, 57, 62], arp: [74, 78, 81, 86] };

const harmony: Harmony[] = [
  dm, dm, bb, gm, dm, a,
  dm, bb, gm, dm, a,
  gm, eb, dm, a,
  bb, gm, a,
  dm, eb, dm, a,
  gm, bb, a,
  dm, eb, a,
  dMaj, dMaj,
];

const scoreSections = [
  { index: 'deck', fromBar: bars.launch },
  { index: 'merge', fromBar: bars.merge, crossfadeBars: 1 },
  { index: 'broadside', fromBar: bars.broadside },
  { index: 'keel', fromBar: bars.keel, crossfadeBars: 1 },
  { index: 'eye', fromBar: bars.eye },
  { index: 'shield', fromBar: bars.shield },
  { index: 'turn', fromBar: bars.turn, crossfadeBars: 1 },
  { index: 'trench', fromBar: bars.trench },
  { index: 'coda', fromBar: bars.withdrawal },
] as const;
type Section = typeof scoreSections[number]['index'];

const lanes: Record<Section, number[]> = {
  deck: [0, 2, 1, 2, 3, 2, 1, 0],
  merge: [0, 1, 2, 4, 3, 2, 1, 3, 2, 3, 4, 5, 2, 1, 3, 0],
  broadside: [2, 4, 5, 6, 5, 4, 2, 3, 1, 3, 4, 7, 6, 5, 3, 2],
  keel: [2, 1, 0, 3, 0, 2, 3, 4, 2, 0, 1, 2, 4, 3, 1, 0],
  eye: [0, 2, 3, 2, 1, 0, 1, 3],
  shield: [0, 2, 3, 4, 2, 0, 1, 2, 3, 5, 4, 2, 3, 1, 2, 0],
  turn: [0, 2, 1, 2, 3, 4, 2, 6],
  trench: [2, 3, 4, 6, 5, 3, 0, 2, 4, 3, 5, 6, 7, 6, 5, 4],
  coda: [0, 1, 2, 4, 3, 2, 1, 0],
};

type Figure = Array<[step: number, midi: number, span: number]>;
const fanfare: Figure[] = [
  [[0, 57, 5], [6, 62, 3], [10, 65, 6]],
  [[0, 64, 3], [4, 65, 3], [8, 69, 8]],
  [[0, 67, 6], [7, 62, 3], [11, 65, 3]],
  [[0, 62, 8], [10, 57, 2], [13, 61, 3]],
];
const counter: Figure[] = [
  [[2, 53, 5], [8, 57, 3], [12, 62, 4]],
  [[0, 58, 6], [8, 65, 4], [13, 62, 3]],
  [[2, 55, 4], [7, 58, 4], [12, 67, 4]],
  [[0, 61, 6], [9, 64, 2], [12, 69, 4]],
];
const trench: Figure[] = [
  [[0, 50, 3], [4, 57, 3], [8, 62, 4], [13, 65, 3]],
  [[0, 51, 3], [5, 58, 2], [8, 63, 4], [13, 67, 3]],
  [[0, 45, 2], [3, 52, 2], [6, 57, 2], [9, 61, 3], [13, 64, 3]],
];

export function createAudio(bus: EventBus) { return broadsideAudio(bus).audio; }

export const traceBroadsideAudio = createAudioTraceHarness({
  level: 'broadside-mtiu', bpm: BPM, stepSeconds: music.stepSeconds, defaultSeconds: duration,
  createAudio: broadsideAudio,
});

function broadsideAudio(bus: EventBus, trace?: AudioTraceSink) {
  const score = createScore<Harmony, Section>({
    bpm: BPM, stepsPerBar: music.stepsPerBar, chords: harmony, sections: scoreSections, killLanes: lanes,
  });
  let victory = false;
  let lastHit = -Infinity;
  let ambienceFrom = 0;
  const enemyKinds = new Map<number, string>();
  const targetsHit = new Map<number, number>();
  let hornPan: StereoPannerNode | undefined;
  let stringsPan: StereoPannerNode[] = [];

  const voices = defineInstruments({ trace, context: () => runtime.context() }, {
    brass(context, time, midi: number, span: number, gain: number) {
      const mix = runtime.mix();
      if (!mix) return;
      horns.play({ context, time, midi, duration: span, gain, swell: Math.min(1, gain * 19),
        destination: hornPan ?? mix.duck, sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.32 }] : undefined });
    },
    strings(context, time, midi: number, span: number, gain: number, bow: number) {
      const mix = runtime.mix();
      if (!mix) return;
      bowed.play({ context, time, midi, duration: span, gain, bow,
        destination: stringsPan[midi % 2] ?? mix.duck, sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.22 }] : undefined });
    },
    winds(context, time, midi: number, span: number, gain: number) {
      const mix = runtime.mix();
      if (!mix) return;
      flute.play({ context, time, midi, duration: span, gain, destination: mix.duck,
        sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.51 }] : undefined });
    },
    timpani(context, time, midi: number, gain: number, effect = false) {
      const mix = runtime.mix();
      if (!mix) return;
      const destination = effect ? mix.sfx : mix.duck;
      kettledrum.play({ context, time, midi, gain, destination });
      if (mix.noiseBuffer) mallet.play({ context, buffer: mix.noiseBuffer, time, destination, velocity: gain * 0.38 });
    },
    cymbals(context, time, gain: number) {
      const mix = runtime.mix();
      if (mix?.noiseBuffer) cymbal.play({ context, time, buffer: mix.noiseBuffer, destination: mix.duck, velocity: gain });
    },
    chime(context, time, midi: number, gain: number, span: number) {
      const mix = runtime.mix();
      if (mix) celesta.play({ context, time, midi, gain, duration: span, destination: mix.sfx });
    },
    driver(context, time, midi: number, gain: number, descent: number) {
      const mix = runtime.mix();
      if (mix) discharge.play({ context, time, midi, gain, descent, destination: mix.sfx });
    },
    shatter(context, time, gain: number, heavy: boolean) {
      const mix = runtime.mix();
      if (!mix?.noiseBuffer) return;
      const noise = heavy ? detonation : scatter;
      noise.play({ context, time, buffer: mix.noiseBuffer, velocity: gain, destination: mix.sfx });
    },
  });

  const strings = (gain: number) => fn<Harmony>(({ step, chord, time }) => {
    if (step !== 0) return;
    chord.voicing.forEach((midi, i) => voices.strings(time + i * 0.014, midi, 1.90 - i * 0.057, gain * (1 - i * 0.085), 0.29));
  });
  const cello = (gain: number) => fn<Harmony>(({ step, chord, time, barInSection }) => {
    const figure = barInSection % 2 === 0 ? [0, 3, 6, 8, 10, 13, 14] : [0, 2, 5, 8, 11, 12, 15];
    const note = figure.indexOf(step);
    if (note < 0) return;
    const midi = [chord.bass, chord.bass + 12, chord.voicing[1] - 12, chord.bass, chord.bass + 12, chord.voicing[2] - 12, chord.voicing[1] - 12][note];
    voices.strings(time, midi, note === 0 ? 0.34 : 0.23, gain * (note % 3 === 0 ? 1 : 0.61), 0.88);
  });
  const drum = (pattern: string, intensity: number) => hits<Harmony>(pattern, { X: 1, o: 0.58, r: 0.32 },
    ({ time, chord, step }, vel) => voices.timpani(time, chord.bass + (step % 4 === 0 ? 0 : 5), vel * intensity));
  function line(figures: Figure[], intensity: number, brass: boolean, octave = 0) {
    return fn<Harmony>(({ time, step, barInSection }) => {
      const note = figures[barInSection % figures.length].find(([at]) => step === at);
      if (!note) return;
      const [, midi, span] = note;
      if (brass) {
        voices.brass(time, midi + octave, span * music.stepSeconds, intensity);
        voices.brass(time + 0.019, midi + octave - 12, span * music.stepSeconds, intensity * 0.5);
      } else voices.winds(time, midi + octave, span * music.stepSeconds, intensity);
    });
  }
  const accent = (gain: number) => oneShot<Harmony>(0, 0, ({ time, chord }) => {
    voices.cymbals(time, gain);
    voices.timpani(time, chord.bass - 12, gain * 1.9);
  });

  const arrangement = createArrangement({
    stepsPerBar: music.stepsPerBar, chordAt: score.chordAt, trace, emitSections: true,
    sections: [
      { name: 'Catapult', fromBar: bars.launch, tracks: [
        strings(0.039), line([fanfare[0], counter[1]], 0.076, true), drum('X.......o.......', 0.115),
        oneShot(1, 14, ({ time }) => voices.cymbals(time, 0.062)),
      ] },
      { name: 'Carrier wings', fromBar: bars.merge, tracks: [
        accent(0.09), strings(0.036), cello(0.088), line(counter, 0.075, true),
        drum('X.....o.X....orr' + 'X..o....o..r..rr', 0.162),
        hits<Harmony>('..a.....a...a...' + '....a.....a...a.', { a: 0.044 }, ({ time, chord, step }, gain) => {
          voices.strings(time, chord.voicing[(step / 2 | 0) % 4], 0.22, gain, 0.85);
        }),
      ] },
      { name: 'Friendly broadside', fromBar: bars.broadside, tracks: [
        accent(0.115), strings(0.048), cello(0.104), line(fanfare, 0.112, true),
        line([[[8, 70, 4], [12, 74, 4]], [[11, 77, 4]], [[3, 74, 3], [9, 70, 5]], [[8, 69, 7]]], 0.045, false),
        drum('X..o.o..X..ro.rr' + 'X.....o.X.oo..rr', 0.196),
      ] },
      { name: 'Enemy keel', fromBar: bars.keel, tracks: [
        accent(0.078), strings(0.032), cello(0.115), line(trench, 0.082, true, -5),
        drum('X..X..oo..Xo...r' + 'X..Xo.o.X...orrr', 0.192),
      ] },
      { name: 'The eye', fromBar: bars.eye, tracks: [
        line([[[9, 65, 6]], [[0, 62, 9]], [[9, 61, 6]]], 0.022, false),
        oneShot(1, 0, ({ time }) => voices.strings(time, 50, 1.68, 0.019, 0.1)),
        oneShot(2, 13, ({ time }) => voices.timpani(time, 33, 0.052)),
      ] },
      { name: 'Shield line', fromBar: bars.shield, tracks: [
        accent(0.125), strings(0.057), cello(0.096), line(trench, 0.126, true),
        drum('X.oo..rrX...o.rr' + 'X...o.o.X.oro.rr', 0.21),
      ] },
      { name: 'Come about', fromBar: bars.turn, tracks: [
        strings(0.058), line([counter[0], counter[1], fanfare[1]], 0.105, true),
        line([[[4, 67, 8]], [[2, 65, 6], [12, 69, 4]], [[2, 73, 8]]], 0.047, false),
        drum('X.....o.X.....rr' + 'X.......X.ooorrr', 0.16),
      ] },
      { name: 'Power trench', fromBar: bars.trench, tracks: [
        accent(0.103), strings(0.041), cello(0.128), line(trench, 0.097, true),
        drum('X.o.X.rrX.o.X.rr' + 'X...X.o.X.o.rrrr', 0.21),
        fn<Harmony>(({ time, step, chord }) => {
          if (step % 2 === 1) voices.strings(time, chord.voicing[(step >> 1) % 4], 0.14, 0.040, 1);
        }),
      ] },
      { name: 'Withdrawal', fromBar: bars.withdrawal, toBar: bars.end, tracks: [
        fn(({ time, step, barInSection }) => {
          if (victory || trace) {
            const theme: Figure = barInSection === 0 ? [[0, 62, 7], [8, 69, 3], [12, 74, 4]]
              : [[0, 78, 7], [8, 76, 3], [12, 74, 10]];
            const note = theme.find(([at]) => at === step);
            if (step === 0) {
              voices.timpani(time, barInSection ? 38 : 26, 0.16);
              [38, 50, 57, 62, 66, 69].forEach((midi, i) => voices.strings(time + i * 0.016, midi, 1.93, 0.044, 0.39));
              if (barInSection === 0) voices.cymbals(time, 0.11);
            }
            if (note) {
              voices.brass(time, note[1] - 12, note[2] * music.stepSeconds, 0.142);
              voices.brass(time + 0.018, note[1] - 24, note[2] * music.stepSeconds, 0.078);
              voices.winds(time + 0.032, note[1], note[2] * music.stepSeconds, 0.045);
            }
          } else if (step === 0) {
            voices.strings(time, 38, 1.82, 0.038, 0.12);
            voices.winds(time + 0.13, barInSection ? 65 : 64, 1.61, 0.035);
            voices.timpani(time, 33, 0.084);
          }
        }),
      ] },
    ],
  });

  const runtime = createBeatLevelAudio({
    bus, trace, bpm: BPM, score, stepSeconds: music.stepSeconds,
    beatNumber: 'position',
    mix: {
      noiseSeconds: 2,
      compressor: { threshold: -16, knee: 18, ratio: 3, attack: 0.008, release: 0.21 },
      reverb: { seconds: 1.52, decay: 2.9, level: 0.28 },
    },
    onPostBuild(context, mix) {
      const seat = (pan: number) => {
        const node = context.createStereoPanner();
        node.pan.value = pan;
        node.connect(mix.duck);
        return node;
      };
      hornPan = seat(-0.11);
      stringsPan = [seat(-0.36), seat(0.31)];
    },
    onRunStart() {
      victory = false;
      lastHit = -Infinity;
      enemyKinds.clear();
      targetsHit.clear();
      const context = runtime.context();
      if (context) runtime.mix()?.duckAt(context.currentTime, 1, 0.1);
    },
    onRunEnd() {
      ambienceFrom = runtime.transport().stepIndex + music.stepsPerBar * (victory ? 2 : 1);
    },
    onStep({ index, position, time, mode }) {
      if (mode === 'run') arrangement.schedule(position, time);
      else if (index >= ambienceFrom && (index - ambienceFrom) % 32 === 0) {
        const chord = Math.floor((index - ambienceFrom) / 32) % 2 === 0 ? dm : bb;
        chord.voicing.slice(0, 3).forEach((midi, i) => voices.strings(time + i * 0.15, midi, 3.8, 0.025, 0.15));
        voices.brass(time + 0.75, chord.arp[0] - 24, 1.75, 0.045);
      }
    },
    onDispose() {
      off.forEach((stop) => stop());
      hornPan?.disconnect();
      stringsPan.forEach((seat) => seat.disconnect());
    },
  });

  function action() {
    const context = runtime.context();
    if (!context) return undefined;
    const time = score.quantizePlayerAction(context.currentTime);
    return { time, notes: score.leadSetAt(score.arrangementPositionAt(time)) };
  }

  const off = [
    bus.on('spawn', ({ enemyId, kind }) => { enemyKinds.set(enemyId, kind); }),
    bus.on('miss', ({ enemyId }) => {
      enemyKinds.delete(enemyId);
      targetsHit.delete(enemyId);
    }),
    bus.on('lock', ({ lockCount, letter }) => {
      const cue = action();
      if (!cue) return;
      const notes = letter ? dm.arp : cue.notes;
      voices.chime(cue.time, notes[Math.min(notes.length - 1, lockCount - 1)], lockCount === 6 ? 0.101 : 0.075, 0.20);
    }),
    bus.on('unlock', ({ worldPosition, letter }) => {
      if (letter || worldPosition.lengthSq() < 1) return;
      const cue = action();
      if (cue) voices.chime(cue.time, cue.notes[1] - 12, 0.021, 0.13);
    }),
    bus.on('fire', ({ volleySize, indexInVolley, letter }) => {
      const cue = action();
      if (!cue) return;
      const i = indexInVolley ?? 0;
      voices.driver(cue.time, cue.notes[i % 4] - 24, letter ? 0.025 : 0.052, 1.83);
      if (!letter && i === 0 && volleySize >= 4) voices.shatter(cue.time, volleySize === 6 ? 0.13 : 0.08, false);
    }),
    bus.on('hit', ({ enemyId, lethal, stageCompleted }) => {
      if (lethal) return;
      const cue = action();
      if (!cue) return;
      const count = (targetsHit.get(enemyId) ?? 0) + 1;
      targetsHit.set(enemyId, count);
      const kind = enemyKinds.get(enemyId);
      const heavy = kind === 'generator' || kind === 'reactor';
      voices.driver(cue.time, cue.notes[(count + (heavy ? 1 : 0)) % 6] - 12, 0.07 + (heavy ? count * 0.028 : 0), 1.26);
      if (stageCompleted) voices.timpani(cue.time, 36 + count * 2, 0.11, true);
    }),
    bus.on('kill', ({ enemyId, letter, indexInVolley }) => {
      const kind = enemyKinds.get(enemyId);
      enemyKinds.delete(enemyId);
      targetsHit.delete(enemyId);
      const context = runtime.context();
      if (!context) return;
      if (letter) {
        const cue = action();
        if (cue) voices.chime(cue.time, dm.arp[(indexInVolley ?? 0) % 4], 0.07, 0.3);
        return;
      }
      const note = score.nextKill(context.currentTime);
      const major = kind === 'generator' || kind === 'reactor';
      voices.chime(note.time, note.midi, major ? 0.13 : 0.106, major ? 0.57 : 0.35);
      voices.shatter(context.currentTime, major ? 0.14 : 0.047, major);
    }),
    bus.on('reject', () => {
      const cue = action();
      if (cue) {
        voices.driver(cue.time, 45, 0.10, 1.48);
        voices.driver(cue.time + music.stepSeconds, 41, 0.073, 1.24);
      }
    }),
    bus.on('playerhit', () => {
      const context = runtime.context();
      if (!context || context.currentTime - lastHit < 0.22) return;
      lastHit = context.currentTime;
      voices.timpani(lastHit, 30, 0.24, true);
      voices.shatter(lastHit, 0.21, true);
    }),
    bus.on('bossphase', ({ phase }) => {
      const context = runtime.context();
      if (!context || phase === 'summoned') return;
      const time = score.nextGridTime(context.currentTime, 2);
      const won = phase === 'destroyed';
      victory = won;
      runtime.mix()?.duckAt(time, won ? 0.12 : 0.45, won ? 1.25 : 0.68);
      voices.timpani(time, won ? 26 : 30, won ? 0.26 : 0.18, true);
      voices.shatter(time, won ? 0.32 : 0.18, true);
      const signal = won ? [62, 69, 74, 78, 86] : [81, 77, 74];
      signal.forEach((midi, i) => voices.chime(time + i * music.stepSeconds, midi, 0.089 - i * 0.009, 0.53));
    }),
  ];
  return runtime;
}
