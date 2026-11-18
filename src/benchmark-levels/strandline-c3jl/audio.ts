import type { EventBus } from '../../events';
import { createArrangement, fn, hits, oneShot } from '../../engine/arrangement';
import { createBeatLevelAudio } from '../../engine/audio-kit';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { createScore } from '../../engine/score';
import { createVoices } from './audio-voices';
import { BARS, BPM, DURATION, SECTION_NAMES, TIME } from './timing';

type Chord = { root: number; pad: number[]; arp: number[] };
const em: Chord = { root: 28, pad: [52, 55, 59, 66], arp: [67, 71, 74, 78] };
const c: Chord = { root: 36, pad: [48, 55, 59, 64], arp: [67, 72, 76, 78] };
const g: Chord = { root: 31, pad: [50, 55, 59, 69], arp: [67, 71, 74, 81] };
const d: Chord = { root: 38, pad: [50, 54, 57, 64], arp: [66, 69, 74, 76] };
const crown: Chord = { root: 28, pad: [47, 52, 55, 62], arp: [64, 67, 71, 74] };
const shade: Chord = { root: 29, pad: [48, 53, 57, 62], arp: [65, 69, 72, 74] };
const open: Chord = { root: 28, pad: [47, 52, 56, 66], arp: [68, 71, 76, 78] };
const lanes = {
  drift: [0, 1, 2, 1, 3, 2, 1, 0, 1, 2, 3, 4, 2, 3, 2, 1],
  weave: [1, 3, 2, 4, 3, 2, 0, 3, 4, 5, 4, 2, 3, 1, 2, 0],
  broadside: [0, 2, 3, 5, 6, 4, 3, 2, 1, 3, 4, 6, 5, 4, 2, 3],
  return: [1, 3, 4, 2, 4, 5, 3, 1, 2, 4, 5, 6, 4, 3, 2, 0],
  crown: [0, 2, 1, 3, 1, 2, 3, 4, 3, 2, 4, 5, 2, 3, 1, 0],
  coda: [0, 1, 3, 2, 1, 2, 3, 4],
};
type Section = keyof typeof lanes;
const shift: Record<Section, number> = { drift: 0.46, weave: 0.67, broadside: 0.93, return: 0.83, crown: 0.60, coda: 0.70 };

export function createAudio(bus: EventBus) {
  return makeAudio(bus).audio;
}

export const traceStrandlineAudio = createAudioTraceHarness({
  level: 'strandline-c3jl', bpm: BPM, stepSeconds: TIME.stepSeconds, defaultSeconds: DURATION, createAudio: makeAudio,
});

function makeAudio(bus: EventBus, trace?: AudioTraceSink) {
  const score = createScore<Chord, Section>({
    bpm: BPM, stepsPerBar: TIME.stepsPerBar, chords: [em, c, g, d], barsPerChord: 2,
    alternateChordSets: [
      { fromBar: 7, toBar: 10, chords: [g, c, d], barsPerChord: 1 },
      { fromBar: 16, toBar: 22, chords: [crown, shade], barsPerChord: 1 },
      { fromBar: 22, chords: [open] },
    ],
    sections: [
      { index: 'drift', fromBar: BARS.drift }, { index: 'weave', fromBar: BARS.weave, crossfadeBars: 1 },
      { index: 'broadside', fromBar: BARS.broadside, crossfadeBars: 1 }, { index: 'return', fromBar: BARS.return, crossfadeBars: 1 },
      { index: 'crown', fromBar: BARS.crown }, { index: 'coda', fromBar: BARS.coda },
    ],
    killLanes: lanes,
  });
  let parentId = -1;
  let maximum = 0;
  let freed = false;
  let tracedSection = '';
  const runtime = createBeatLevelAudio({
    bus, trace, bpm: BPM, stepSeconds: TIME.stepSeconds, score, runAlignment: 'step', volumeScale: 0.92,
    scheduleAhead: 0.10,
    mix: {
      compressor: { threshold: -19, ratio: 3.7, attack: 0.011, release: 0.31 },
      delay: { time: TIME.beatSeconds * 0.75, feedback: 0.37, dampHz: 2300 },
      reverb: { seconds: 2.3, decay: 2.1, level: 0.34 },
      noiseSeconds: 1.0,
    },
    onStep({ mode, time, position, step, bar }) {
      if (mode === 'ambient') {
        if (step === 0 && bar % 2 === 0) voices.drift(time, [47, 52, 55, 66], 4.5, 0.40);
        if (step === 10 && bar % 2 === 0) voices.mineral(time, 71, 1.6, 0.18, 0.48, false);
        return;
      }
      if (step === 0) {
        const name = arrangement.sectionAt(bar)?.name;
        if (name && name !== tracedSection) {
          tracedSection = name;
          arrangement.recordSectionStart(time, bar);
        }
      }
      arrangement.schedule(position, time);
    },
    onRunStart() {
      parentId = -1;
      maximum = 0;
      freed = false;
      tracedSection = '';
    },
    onDispose() { subscriptions.forEach(off => off()); },
  });
  const voices = createVoices(runtime, trace);
  const washes = (level: number, length: number) => fn<Chord>(({ chord, time, step }) => {
    if (step === 0) voices.drift(time, chord.pad, length, level);
  });
  const kick = (pattern: string, velocity: number) => hits<Chord>(pattern, { K: velocity, k: velocity * 0.51 },
    ({ time, chord }, amount) => voices.pulse(time, 45 + (chord.root % 12) * 1.65, amount, 0.37),
  );
  const bass = (pattern: string, roughness: number) => hits<Chord>(pattern, { B: 0.57, b: 0.34, f: 0.29 },
    ({ time, chord }, amount, symbol) => voices.sub(time, chord.root + (symbol === 'f' ? 7 : 0), amount, symbol === 'B' ? 0.72 : 0.32, roughness),
  );
  const sand = (pattern: string) => hits<Chord>(pattern, { S: 0.135, s: 0.060, h: 0.043 }, ({ time }, velocity, symbol) =>
    voices.silt(time, symbol === 'S' ? 1460 : 4250, symbol === 'S' ? 0.19 : 0.105, velocity, false),
  );
  const plucks = (pattern: string, brightness: number) => hits<Chord>(pattern, { p: 0.27, Q: 0.42, q: 0.28, r: 0.24 },
    ({ time, chord, barInSection }, amount, symbol) => {
      const index = symbol === 'Q' ? 2 : symbol === 'q' ? 1 : symbol === 'r' ? 3 : 0;
      voices.mineral(time, chord.arp[(index + barInSection) % 4] - 12, 0.65 + brightness * 0.43, amount, brightness, false);
    },
  );
  const hatch = (bar: number, step: number, size: number) => oneShot<Chord>(bar, step, ({ time, chord }) => {
    voices.sub(time, chord.root - 5, 0.73, 1.08, 0.82);
    voices.silt(time, 680 + size * 270, 0.42, 0.21, false);
    voices.mineral(time + TIME.stepSeconds, chord.arp[0], 0.85, 0.31, 0.24, false);
  });
  const underWeb = (track: ReturnType<typeof washes>) => fn<Chord>(context => {
    if (!freed) track.run(context);
  });
  const arrangement = createArrangement<Chord>({
    stepsPerBar: TIME.stepsPerBar, chordAt: score.chordAt, trace, emitSections: true,
    sections: [
      { name: SECTION_NAMES.drift, fromBar: BARS.drift, tracks: [
        washes(0.72, 3.25), kick('K.........k.....', 0.37), plucks('......p......q..', 0.33),
        oneShot<Chord>(1, 0, ({ time, chord }) => voices.sub(time, chord.root, 0.31, 1.67, 0.14)),
      ] },
      { name: SECTION_NAMES.weave, fromBar: BARS.weave, tracks: [
        washes(0.74, 2.78), kick('K......k..K.....', 0.56), bass('B.....f...b..f..', 0.22),
        sand('..h.s..s..h.S.s.'), plucks('..p..q.....Q..q.', 0.60),
      ] },
      { name: SECTION_NAMES.broadside, fromBar: BARS.broadside, tracks: [
        washes(0.89, 3.17), kick('K.......k.......', 0.30), bass('B...............', 0.09),
        plucks('Q..q..p..r..q.p.', 0.92),
        oneShot(0, 0, ({ time }) => voices.drift(time, [43, 50, 57, 62], 4.1, 0.55)),
      ] },
      { name: SECTION_NAMES.return, fromBar: BARS.return, tracks: [
        washes(0.76, 2.88), kick('K.....k.K....k..', 0.69), bass('B..b..f.b..b.f..', 0.46),
        sand('.hs.h.S..hs.Shh.'), plucks('..p..Q.q.p..r.q.', 0.84),
      ] },
      { name: SECTION_NAMES.crown, fromBar: BARS.crown, tracks: [
        underWeb(washes(0.62, 2.66)),
        underWeb(kick('K....k....K.K...', 0.65)),
        underWeb(bass('B.....b.B..f..b.', 0.82)),
        underWeb(sand('..s...S...h.S.hs')),
        hatch(0, 8, 0), hatch(2, 0, 1), hatch(3, 8, 2),
      ] },
      { name: SECTION_NAMES.coda, fromBar: BARS.coda, toBar: BARS.end, tracks: [
        oneShot(0, 0, ({ time }) => voices.drift(time, freed || trace ? [40, 47, 52, 56, 66] : [40, 47, 53, 55], 5.9, 0.83)),
        oneShot(0, 6, ({ time }) => voices.mineral(time, freed || trace ? 76 : 65, 2.7, 0.40, 0.66, false)),
        oneShot(1, 2, ({ time }) => voices.mineral(time, freed || trace ? 71 : 64, 2.8, 0.32, 0.51, false)),
      ] },
    ],
  });

  function action() {
    const now = runtime.context()?.currentTime;
    if (now === undefined) return;
    const time = score.quantizePlayerAction(now + 0.020);
    const position = score.arrangementPositionAt(time);
    const chord = runtime.mode() === 'ambient' ? em : score.chordAt(position);
    const mix = score.sectionMixAt(position);
    const brightness = shift[mix.from] * (1 - mix.t) + shift[mix.to] * mix.t;
    return { time, position, chord, brightness };
  }

  const subscriptions = [
    bus.on('spawn', ({ kind, enemyId }) => { if (kind === 'parent') parentId = enemyId; }),
    bus.on('lock', ({ lockCount }) => {
      const a = action();
      if (!a) return;
      const degree = [0, 1, 2, 3, 4, 6][lockCount - 1] ?? 0;
      const midi = a.chord.arp[degree % 4] + (degree >= 4 ? 12 : 0);
      voices.mineral(a.time, midi, 0.14 + lockCount * 0.017, 0.42 + lockCount * 0.026, a.brightness, true);
    }),
    bus.on('unlock', ({ lockCount }) => {
      const a = action();
      if (a && lockCount > 0) voices.mineral(a.time, a.chord.arp[0] - 12, 0.12, 0.15, 0.3, true);
    }),
    bus.on('fire', ({ indexInVolley, volleySize }) => {
      const a = action();
      if (!a) return;
      voices.lance(a.time, a.chord.arp[(indexInVolley ?? 0) % 4] - 12, 0.56 + volleySize * 0.035, volleySize / 6);
      if (volleySize === 6 && indexInVolley === 0) {
        runtime.mix()?.duckAt(a.time, 0.74, 0.28);
        voices.silt(a.time, 2160, 0.19, 0.23, true);
      }
    }),
    bus.on('hit', ({ enemyId, lethal, hitPointsRemaining }) => {
      const a = action();
      if (!a || lethal) return;
      if (enemyId === parentId) {
        maximum = Math.max(maximum, hitPointsRemaining + 1);
        const damage = maximum - hitPointsRemaining;
        voices.scrape(a.time, a.chord.root + 12 + damage * 2, 0.71 + damage * 0.13, 0.25 + damage * 0.034, 0.52, 660 + damage * 310);
        voices.mineral(a.time, a.chord.arp[damage % 4], 0.24, 0.48, 0.77, true);
      }
    }),
    bus.on('kill', ({ letter, enemyId }) => {
      const a = action();
      if (!a || enemyId === parentId) return;
      if (letter) {
        voices.mineral(a.time, a.chord.arp[2], 0.29, 0.34, 0.53, true);
        return;
      }
      const note = score.nextKill(a.time);
      voices.mineral(note.time, note.midi, 0.37 + a.brightness * 0.33, 0.74, a.brightness, true);
      voices.silt(a.time, 2600, 0.13, 0.106, true);
    }),
    bus.on('reject', () => {
      const a = action();
      if (!a) return;
      voices.scrape(a.time, a.chord.root + 27, 1.05, 0.33, 0.62, 1060);
      voices.silt(a.time, 1120, 0.19, 0.21, true);
    }),
    bus.on('bossphase', ({ phase }) => {
      if (phase === 'destroyed') freed = true;
      const a = action();
      if (!a) return;
      if (phase === 'exposed') {
        runtime.mix()?.duckAt(a.time, 0.58, 0.78);
        a.chord.arp.slice(0, 3).forEach((midi, index) => voices.mineral(a.time + TIME.stepSeconds * index, midi, 1.05, 0.62, 0.8, true));
      } else if (phase === 'destroyed') {
        const time = score.nextGridTime(a.time, 2);
        runtime.mix()?.duckAt(time, 0.32, 1.55);
        voices.scrape(time, 40, 1.52, 0.94, 0.51, 1780);
        voices.silt(time, 1320, 0.64, 0.49, true);
        [52, 59, 64, 68, 71, 76].forEach((midi, index) =>
          voices.mineral(time + TIME.stepSeconds * (2 + index * 2), midi, 1.45 + index * 0.17, 0.72 - index * 0.048, 0.68, true),
        );
      }
    }),
  ];
  return runtime;
}
