import type { EventBus } from '../../events';
import { createBeatLevelAudio, type BeatLevelAudioStep } from '../../engine/audio-kit';
import { createArrangement, fn, hits, oneShot } from '../../engine/arrangement';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { createScore, type SectionMix } from '../../engine/score';
import { createBroadsideVoices, installRumble, type Rumble } from './audio-voices';
import {
  BROADSIDE_BARS,
  BROADSIDE_BPM,
  BROADSIDE_DURATION,
  BROADSIDE_SCORE_SECTIONS,
  BROADSIDE_STEPS_PER_BAR,
  BROADSIDE_TIME,
} from './timing';

// The Broadside score: space opera for full orchestra, 152 BPM in D minor,
// 38 bars = the 60-second sortie. It is through-composed — one chord per bar,
// no loop — so each push of the run is a new orchestration:
//
//   0–2    Launch: timpani roll and cymbal swell under the catapult, then the
//          horn call on the bar-1 downbeat as it fires.
//   3–10   The hero theme over a galloping string ostinato; trumpets join at 7.
//   11–14  Broadside: the theme lifts to F major, tutti, with the flank's guns
//          written in as percussion on every bar line and half bar.
//   15–18  The carrier's belly: low brass and timpani in a 3+3+2 grind, no
//          tune at all — the player's kills are the only melody.
//   19–21  The eye: near silence. One far horn, a low drone. Whatever the
//          player shoots here plays the hero theme, note by note.
//   22–27  The flagship's own motif (D–E♭–D), field drum, tremolo strings.
//   28–30  The hero theme breaks back in over the escorts.
//   31–35  The trench: straight sixteenths, a bass line climbing a step a bar
//          onto a dominant pedal that will not resolve until the cores do.
//   36–37  The victory theme in D major — or, if the cores sealed, a cadence
//          that falls to B♭ and stops on an open fifth.
//
// The player is the soloist: locks pluck up the live scale, shots tick under
// them, and kills play a written lane in the register the orchestra leaves
// free (A5 and up), on trumpet and bells.

const STEP = BROADSIDE_TIME.stepSeconds;
const BAR = BROADSIDE_TIME.barSeconds;
const STEPS = BROADSIDE_STEPS_PER_BAR;
const B = BROADSIDE_BARS;

type Chord = {
  name: string;
  /** Root in the timpani/bass register. */
  bass: number;
  /** Close triad around C3–A3 for strings and horns. */
  triad: readonly number[];
  /** Eight ascending notes from A5: the soloist's scale over this chord. */
  lead: readonly number[];
};

const Dm: Chord = { name: 'Dm', bass: 38, triad: [50, 53, 57], lead: [81, 84, 86, 89, 91, 93, 96, 98] };
const Bb: Chord = { name: 'Bb', bass: 34, triad: [46, 50, 53], lead: [82, 84, 86, 89, 91, 94, 96, 98] };
const C: Chord = { name: 'C', bass: 36, triad: [48, 52, 55], lead: [79, 81, 84, 86, 88, 91, 93, 96] };
const F: Chord = { name: 'F', bass: 41, triad: [48, 53, 57], lead: [81, 84, 86, 89, 91, 93, 96, 98] };
const Gm: Chord = { name: 'Gm', bass: 43, triad: [46, 50, 55], lead: [82, 84, 86, 89, 91, 94, 96, 98] };
const A: Chord = { name: 'A', bass: 45, triad: [49, 52, 57], lead: [81, 83, 85, 88, 91, 93, 97, 100] };
const Eb: Chord = { name: 'Eb', bass: 39, triad: [46, 51, 55], lead: [82, 84, 87, 89, 91, 94, 96, 99] };
const D: Chord = { name: 'D', bass: 38, triad: [50, 54, 57], lead: [81, 83, 86, 88, 90, 93, 95, 98] };
const G: Chord = { name: 'G', bass: 43, triad: [47, 50, 55], lead: [79, 81, 83, 86, 88, 91, 93, 95] };
const Asus: Chord = { name: 'A5', bass: 45, triad: [45, 52, 57], lead: A.lead };

// One chord per bar, never repeated as a loop.
const BAR_CHORDS: readonly Chord[] = [
  Dm, Bb, C, // launch
  Dm, Bb, F, C, // the gaps: hero theme
  Dm, Bb, Gm, A, // crossfire: theme, second phrase
  F, C, Dm, Bb, // broadside: the lift to F
  Dm, Eb, Dm, A, // the belly
  Dm, Bb, A, // the eye
  Dm, Eb, Dm, Gm, Bb, A, // flagship, first pass
  Gm, Bb, A, // escorts
  Dm, F, Gm, A, A, // the trench: climbing onto the dominant
  Bb, Asus, // finale as written for the loss; a win substitutes D major
];

// Victory harmony counts back from bar 36 so that however early the cores
// die, the cadence still lands on the same two bars.
function victoryChord(bar: number): Chord {
  if (bar >= B.finale) return D;
  const before = B.finale - bar;
  return before === 1 ? A : before === 2 ? G : D;
}

type Note = readonly [step: number, midi: number, steps: number];
type Line = { horn?: readonly Note[]; trumpet?: readonly Note[] };

// The written melody, bar by bar. Horns carry it; trumpets double or answer.
// Everything here stays below A5 — above that belongs to the player.
const HERO_A: readonly Note[][] = [
  [[0, 62, 6], [6, 62, 2], [8, 69, 8]],
  [[0, 70, 6], [6, 69, 2], [8, 65, 4], [12, 67, 4]],
  [[0, 69, 6], [6, 69, 2], [8, 72, 8]],
  [[0, 67, 4], [4, 64, 4], [8, 67, 4], [12, 72, 4]],
];
const HERO_B: readonly Note[][] = [
  [[0, 74, 6], [6, 74, 2], [8, 77, 8]],
  [[0, 77, 6], [6, 74, 2], [8, 70, 4], [12, 74, 4]],
  [[0, 74, 6], [6, 72, 2], [8, 70, 8]],
  [[0, 69, 4], [4, 73, 4], [8, 76, 8]],
];
const BROADSIDE_THEME: readonly Note[][] = [
  [[0, 77, 8], [8, 72, 4], [12, 77, 4]],
  [[0, 79, 8], [8, 76, 8]],
  [[0, 77, 6], [6, 76, 2], [8, 74, 8]],
  [[0, 70, 4], [4, 74, 4], [8, 77, 4], [12, 74, 2], [14, 73, 2]],
];
// The flagship: a semitone that leans on the tonic and will not let go.
const FLAGSHIP_MOTIF: readonly Note[][] = [
  [[0, 62, 4], [4, 63, 4], [8, 62, 8]],
  [[0, 67, 4], [4, 65, 4], [8, 63, 8]],
  [[0, 62, 4], [4, 65, 4], [8, 69, 8]],
  [[0, 70, 4], [4, 69, 4], [8, 67, 8]],
  [[0, 65, 6], [6, 62, 2], [8, 58, 8]],
  [[0, 64, 4], [4, 61, 4], [8, 57, 4], [12, 61, 4]],
];
const ESCORT_THEME: readonly Note[][] = [
  [[0, 74, 6], [6, 72, 2], [8, 70, 8]],
  [[0, 77, 6], [6, 74, 2], [8, 70, 4], [12, 74, 4]],
  [[0, 73, 4], [4, 76, 4], [8, 79, 8]],
];
const TRENCH_LINE: readonly Note[][] = [
  [[0, 62, 16]],
  [[0, 65, 16]],
  [[0, 67, 16]],
  [[0, 69, 16]],
  [[0, 69, 8], [8, 73, 8]],
];

const MELODY: Record<number, Line> = {};
const lay = (fromBar: number, bars: readonly Note[][], voice: (notes: readonly Note[]) => Line) => {
  bars.forEach((notes, index) => {
    MELODY[fromBar + index] = voice(notes);
  });
};
const up = (notes: readonly Note[], semitones: number): Note[] => notes.map(([step, midi, steps]) => [step, midi + semitones, steps]);
// Launch: the horn call as the catapult fires, answered a step higher.
MELODY[1] = { horn: [[0, 62, 3], [3, 62, 1], [4, 65, 4], [8, 70, 8]], trumpet: [[8, 74, 8]] };
MELODY[2] = { horn: [[0, 64, 3], [3, 64, 1], [4, 67, 4], [8, 72, 6], [14, 72, 2]], trumpet: [[4, 72, 4], [8, 76, 6], [14, 76, 2]] };
lay(B.gaps, HERO_A, (notes) => ({ horn: notes }));
lay(B.crossfire, HERO_B, (notes) => ({ horn: up(notes, -12), trumpet: notes }));
lay(B.flank, BROADSIDE_THEME, (notes) => ({ horn: up(notes, -12), trumpet: notes }));
lay(B.flagship, FLAGSHIP_MOTIF, (notes) => ({ horn: notes }));
lay(B.escorts, ESCORT_THEME, (notes) => ({ horn: up(notes, -12), trumpet: notes }));
lay(B.trench, TRENCH_LINE, (notes) => ({ horn: notes }));
MELODY[35] = { horn: [[0, 69, 16]], trumpet: [[0, 73, 8], [8, 76, 8]] };
// The eye: one far horn, the theme at a third of its speed.
const EYE_HORN: Record<number, readonly Note[]> = {
  20: [[0, 62, 7], [8, 69, 8]],
  21: [[0, 70, 5], [6, 69, 9]],
};

// Finale as written both ways.
const VICTORY_THEME: Record<number, Line> = {
  // Counted back from bar 36: these play only if the cores die early enough.
  3: { trumpet: [[0, 74, 6], [6, 74, 2], [8, 81, 8]], horn: [[0, 62, 6], [6, 62, 2], [8, 69, 8]] },
  2: { trumpet: [[0, 83, 6], [6, 81, 2], [8, 79, 4], [12, 81, 4]], horn: [[0, 71, 6], [6, 69, 2], [8, 67, 4], [12, 69, 4]] },
  1: { trumpet: [[0, 81, 4], [4, 85, 4], [8, 88, 8]], horn: [[0, 69, 4], [4, 73, 4], [8, 76, 8]] },
};
const VICTORY_FANFARE: Line = {
  trumpet: [[0, 74, 3], [3, 74, 1], [4, 78, 4], [8, 81, 4], [12, 86, 4]],
  horn: [[0, 62, 3], [3, 62, 1], [4, 66, 4], [8, 69, 4], [12, 74, 4]],
};
const DEFEAT_LINE: Record<number, readonly Note[]> = {
  36: [[0, 65, 8], [8, 62, 8]],
  37: [[0, 64, 14]],
};

// ---- the soloist ----

type SectionIndex = 0 | 1 | 2 | 3 | 4 | 5;

// Kill lanes: degrees into the live chord's eight-note lead scale, one per
// sixteenth, two bars long. A chained volley walks consecutive steps, so each
// section's lane is written as the kind of run that section's music wants.
const KILL_LANES: Record<SectionIndex, number[]> = {
  // Launch and the gaps: fanfare arpeggios.
  0: [0, 2, 4, 7, 4, 2, 4, 5, 3, 4, 5, 7, 6, 5, 4, 2, 0, 2, 4, 5, 4, 5, 7, 6, 5, 4, 2, 4, 5, 6, 7, 4],
  // Broadside: high scalar runs, always climbing back to the top.
  1: [4, 5, 6, 7, 6, 5, 6, 7, 5, 6, 7, 6, 5, 4, 5, 7, 3, 4, 5, 6, 7, 6, 5, 4, 5, 6, 7, 5, 6, 7, 6, 7],
  // The belly: low, dark zig-zags — raking fire.
  2: [0, 3, 1, 4, 2, 5, 3, 1, 0, 2, 1, 3, 2, 4, 3, 0, 1, 3, 2, 4, 3, 5, 4, 2, 0, 2, 4, 3, 2, 1, 0, 3],
  // The eye: unused in practice (kills there play the theme by count), kept simple.
  3: [0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 0, 2, 4, 6],
  // Flagship: tolling descents.
  4: [7, 5, 4, 2, 6, 4, 3, 1, 5, 4, 2, 0, 4, 2, 1, 0, 7, 6, 4, 3, 6, 5, 3, 2, 5, 4, 2, 1, 4, 5, 6, 7],
  // The trench: rising sequences, the same shape a step higher each beat.
  5: [0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 6, 4, 5, 6, 7, 5, 6, 7, 6, 4, 5, 6, 7, 7, 6, 7, 7],
};

// In the eye the six cold fighters play the hero theme's first six notes, in
// whatever order and rhythm the player takes them.
const EYE_THEME = [86, 86, 93, 94, 93, 89, 91, 93, 98];

type SoloVoice = {
  /** Trumpet level and brightness for kills; 0 removes the brass entirely. */
  brass: number;
  bright: number;
  /** Bell level and ring time doubling the kill an octave up. */
  bell: number;
  ring: number;
  reverb: number;
  pluck: number;
};

// Per-section voicing for the soloist. Changes land on bar lines where the
// orchestration turns over (see BROADSIDE_SCORE_SECTIONS).
const SOLO: Record<SectionIndex, SoloVoice> = {
  0: { brass: 0.075, bright: 0.72, bell: 0.05, ring: 0.5, reverb: 0.35, pluck: 0.085 },
  1: { brass: 0.085, bright: 0.95, bell: 0.06, ring: 0.6, reverb: 0.4, pluck: 0.08 },
  2: { brass: 0.07, bright: 0.38, bell: 0.055, ring: 0.22, reverb: 0.25, pluck: 0.075 },
  3: { brass: 0, bright: 0.3, bell: 0.13, ring: 1.6, reverb: 0.75, pluck: 0.1 },
  4: { brass: 0.07, bright: 0.6, bell: 0.085, ring: 1.1, reverb: 0.5, pluck: 0.08 },
  5: { brass: 0.085, bright: 1, bell: 0.06, ring: 0.45, reverb: 0.4, pluck: 0.08 },
};

export function createAudio(bus: EventBus) {
  return createBroadsideAudio(bus).audio;
}

export const traceBroadsideAudio = createAudioTraceHarness({
  level: 'broadside-r484',
  bpm: BROADSIDE_BPM,
  stepSeconds: STEP,
  defaultSeconds: BROADSIDE_DURATION,
  createAudio: createBroadsideAudio,
});

function createBroadsideAudio(bus: EventBus, trace?: AudioTraceSink) {
  let ctx: AudioContext | null = null;
  let rumble: Rumble | null = null;
  // Finale state. `victory` is set the moment the last core dies; from
  // `muteFrom` the written arrangement stops and from `startBar` the victory
  // music plays.
  let victory: { muteFrom: number; startBar: number } | null = null;
  let lastRunWon = false;
  let eyeKills = 0;
  let generatorsDown = 0;
  let generatorIds = new Set<number>();
  let coreIds = new Set<number>();
  let bossDamage = 0;

  const score = createScore<Chord, SectionIndex>({
    bpm: BROADSIDE_BPM,
    stepsPerBar: STEPS,
    chords: BAR_CHORDS,
    barsPerChord: 1,
    sections: BROADSIDE_SCORE_SECTIONS,
    leadSet: (chord) => chord.lead,
    killLanes: KILL_LANES,
  });

  const runtime = createBeatLevelAudio({
    bus,
    trace,
    stepSeconds: STEP,
    volumeScale: 0.85,
    score,
    runAlignment: 'step',
    beatNumber: 'position',
    onBeforeBeat({ step, bar, time, mode }) {
      if (mode === 'run' && step === 0) runArrangement.recordSectionStart(time, bar);
    },
    mix: {
      compressor: { threshold: -14, ratio: 3.5, attack: 0.006, release: 0.24 },
      // A hall, not a room: the orchestra needs the tail.
      reverb: { seconds: 3.0, decay: 2.4, level: 0.55 },
      noiseSeconds: 2,
    },
    onPostBuild(context, mix) {
      ctx = context;
      rumble = installRumble(context, mix);
    },
    onStep: scheduleStep,
    onRunStart() {
      victory = null;
      lastRunWon = false;
      eyeKills = 0;
      generatorsDown = 0;
      bossDamage = 0;
      generatorIds = new Set();
      coreIds = new Set();
    },
    onDispose() {
      ctx = null;
      rumble = null;
    },
  });

  const voices = createBroadsideVoices({ trace, context: () => ctx, mix: runtime.mix });
  const { strings, spiccato, horn, trumpet, lowBrass, timpani, bassDrum, snare, cymbal, swell, glock, harp, cannon } = voices;

  // ---- shared tracks ------------------------------------------------------------------

  /** Whatever the melody table holds for this bar. */
  const melody = (hornVel: number, trumpetVel: number) =>
    fn<Chord>(({ bar, step, time }) => {
      const line = MELODY[bar];
      if (!line) return;
      playLine(line, step, time, hornVel, trumpetVel);
    });

  function playLine(line: Line, step: number, time: number, hornVel: number, trumpetVel: number) {
    for (const [at, midi, steps] of line.horn ?? []) if (at === step) horn(time, midi, steps * STEP * 0.94, hornVel);
    for (const [at, midi, steps] of line.trumpet ?? []) if (at === step) trumpet(time, midi, steps * STEP * 0.92, trumpetVel);
  }

  /** The gallop: eighth and two sixteenths on root and fifth, low strings. */
  const gallop = (vel: number) =>
    hits<Chord>('X.xxx.xxX.xxx.xx', { X: 1, x: 0.62 }, ({ time, step, chord }, weight) => {
      spiccato(time, chord.bass + 12 + (step % 8 >= 4 ? 7 : 0), vel * weight);
    });

  /** Straight sixteenths, octave-rocking: the trench. */
  const drive = (vel: number) =>
    hits<Chord>('XxxxXxxxXxxxXxxx', { X: 1, x: 0.6 }, ({ time, step, chord }, weight) => {
      spiccato(time, chord.bass + 12 + (step % 2 === 1 ? 12 : 0), vel * weight);
    });

  /** A sustained string chord for the whole bar. */
  const pad = (vel: number, bright: number, lift = 12, tremolo = false) =>
    hits<Chord>('P...............', { P: 1 }, ({ time, chord }) => {
      strings(time, chord.triad.map((midi) => midi + lift), BAR * 1.03, vel, bright, tremolo);
    });

  const timpaniTrack = (pattern: string, vel: number) =>
    hits<Chord>(pattern, { R: 1, r: 0.6, F: 0.95, f: 0.55 }, ({ time, chord }, weight, symbol) => {
      timpani(time, chord.bass + (symbol === 'F' || symbol === 'f' ? 7 : 0), vel * weight);
    });

  const snareTrack = (pattern: string, vel: number) =>
    hits<Chord>(pattern, { S: 1, s: 0.55, g: 0.26 }, ({ time }, weight) => snare(time, vel * weight));

  /** A roll that grows across the bar: timpani and field drum together. */
  const roll = (bar: number, fromStep: number, peak: number) =>
    fn<Chord>(({ barInSection, step, time, chord }) => {
      if (barInSection !== bar || step < fromStep) return;
      const t = (step - fromStep + 1) / (STEPS - fromStep);
      timpani(time, chord.bass, peak * (0.2 + t * 0.8));
      snare(time, peak * 0.5 * (0.2 + t * 0.8));
    });

  const crash = (bar: number, vel: number) =>
    oneShot<Chord>(bar, 0, ({ time }) => {
      cymbal(time, vel);
      bassDrum(time, vel);
    });

  const engine = (level: number, seconds: number) =>
    oneShot<Chord>(0, 0, ({ time }) => {
      const context = runtime.context();
      if (context && rumble) rumble.setLevel(level, time, seconds);
    });

  // ---- the arrangement ------------------------------------------------------------------

  const ambientArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS,
    chordAt: (position) => [Dm, Dm, Bb, Dm, Dm, Dm, Gm, A][Math.floor(position / STEPS) % 8],
    sections: [
      {
        // The deck before launch: a held breath. Low strings, a heartbeat on
        // the timpani, the horn trying the first three notes of the theme.
        name: 'deck',
        fromBar: 0,
        tracks: [
          hits('P...............................', { P: 1 }, ({ time, chord }) => strings(time, [chord.bass, chord.bass + 7, chord.triad[0]], BAR * 2.05, 0.55, 0.1, false)),
          hits('R.......r.......', { R: 0.4, r: 0.22 }, ({ time, chord }, vel) => timpani(time, chord.bass, vel)),
          fn(({ bar, step, time }) => {
            if (bar % 4 !== 2) return;
            if (step === 0) horn(time, 62, STEP * 5.6, 0.34);
            if (step === 6) horn(time, 62, STEP * 1.8, 0.3);
            if (step === 8) horn(time, 69, STEP * 8, 0.38);
          }),
          hits('........h.......................', { h: 0.3 }, ({ time, chord }, vel) => harp(time, chord.triad[2] + 12, vel)),
        ],
      },
    ],
  });

  // After a won run the summary sits over D major instead.
  const victoryAmbient = createArrangement<Chord>({
    stepsPerBar: STEPS,
    chordAt: (position) => [D, D, G, D][Math.floor(position / STEPS) % 4],
    sections: [
      {
        name: 'won',
        fromBar: 0,
        tracks: [
          hits('P...............................', { P: 1 }, ({ time, chord }) => strings(time, [chord.bass + 12, ...chord.triad.map((midi) => midi + 12)], BAR * 2.05, 0.6, 0.3, false)),
          hits('h...h...h...h...', { h: 0.3 }, ({ time, step, chord }, vel) => harp(time, chord.triad[(step / 4) % 3] + 24, vel)),
          fn(({ bar, step, time }) => {
            if (bar % 4 !== 0) return;
            if (step === 0) horn(time, 62, STEP * 5.6, 0.36);
            if (step === 6) horn(time, 62, STEP * 1.8, 0.32);
            if (step === 8) horn(time, 69, STEP * 8, 0.4);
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
        // Bar 0: the catapult charges — timpani roll, tremolo basses, a
        // cymbal swell that breaks on bar 1. Bars 1–2: the horn call.
        name: 'launch',
        fromBar: B.launch,
        tracks: [
          engine(0.05, 0.5),
          oneShot(0, 0, ({ time, chord }) => {
            strings(time, [chord.bass, chord.bass + 7, chord.bass + 12], BAR * 1.02, 0.7, 0.15, true);
            swell(time, BAR, 0.75);
          }),
          roll(0, 0, 0.85),
          crash(1, 1),
          oneShot(1, 0, ({ time, chord }) => {
            timpani(time, chord.bass + 12, 1);
            lowBrass(time, chord.bass + 12, STEP * 7, 0.9);
            cannon(time, 0.7);
          }),
          fn(({ barInSection, step, time, chord }) => {
            if (barInSection === 0) return;
            if ('X.xxx.xxX.xxx.xx'[step] !== '.') spiccato(time, chord.bass + 12 + (step % 8 >= 4 ? 7 : 0), step % 8 === 0 ? 0.8 : 0.5);
          }),
          fn(({ barInSection, step, time, chord }) => {
            if (barInSection >= 1 && step === 0) strings(time, chord.triad.map((midi) => midi + 12), BAR * 1.03, 0.75, 0.5, false);
          }),
          melody(0.95, 0.7),
          fn(({ barInSection, step, time, chord }) => {
            if (barInSection === 1 && (step === 8 || step === 12)) timpani(time, chord.bass + 12, 0.6);
            if (barInSection === 2 && step % 4 === 0) timpani(time, chord.bass, 0.55 + step * 0.02);
            if (barInSection === 2 && step === 8) swell(time, STEP * 8, 0.6);
          }),
          fn(({ barInSection, step, time }) => {
            if (barInSection === 2 && step >= 12) snare(time, 0.3 + (step - 12) * 0.15);
          }),
        ],
      },
      {
        // The hero theme, first statement: horns alone over the gallop.
        name: 'gaps',
        fromBar: B.gaps,
        tracks: [
          crash(0, 0.8),
          gallop(0.8),
          pad(0.72, 0.4),
          melody(0.92, 0),
          timpaniTrack('R.......F.......', 0.62),
          snareTrack('....s.......s.gg', 0.5),
          hits('h.......h.......', { h: 0.32 }, ({ time, step, chord }, vel) => harp(time, chord.triad[step === 0 ? 0 : 2] + 12, vel)),
        ],
      },
      {
        // Second phrase: trumpets take the tune an octave over the horns,
        // the strings shiver, the field drum fills in. The last bar is a
        // dominant with a roll into the flank.
        name: 'crossfire',
        fromBar: B.crossfire,
        tracks: [
          crash(0, 0.95),
          gallop(0.95),
          pad(0.8, 0.6, 12, true),
          melody(0.85, 0.8),
          timpaniTrack('R...r...F...r.r.', 0.72),
          snareTrack('S.gg..s.S.gg.sgg', 0.6),
          roll(3, 8, 0.9),
          oneShot(3, 8, ({ time }) => swell(time, STEP * 8, 0.8)),
        ],
      },
      {
        // Broadside: F major, everything playing. The flank's batteries are
        // in the percussion — full salvo on the bar line, one battery on the
        // half bar — exactly where the environment fires them.
        name: 'broadside',
        fromBar: B.flank,
        tracks: [
          engine(0.085, 0.4),
          crash(0, 1),
          crash(2, 0.85),
          hits('C.......c.......', { C: 1, c: 0.62 }, ({ time }, vel) => cannon(time, vel)),
          gallop(1),
          hits('..x...x...x...x.', { x: 0.5 }, ({ time, step, chord }, vel) => spiccato(time, chord.triad[(step >> 2) % 3] + 24, vel)),
          pad(0.95, 0.8, 12, true),
          fn(({ step, time, chord }) => {
            if (step === 0) lowBrass(time, chord.bass + 12, STEP * 6, 0.85);
            if (step === 8) lowBrass(time, chord.bass + 19, STEP * 6, 0.7);
          }),
          melody(0.95, 1),
          timpaniTrack('R.r.F.r.R.r.F.rr', 0.8),
          snareTrack('S.ggS.g.S.ggS.gg', 0.62),
        ],
      },
      {
        // The belly: the theme is gone. Low brass and timpani grind out
        // 3+3+2 under a carrier that fills the sky; col-legno strings tick.
        name: 'belly',
        fromBar: B.belly,
        tracks: [
          engine(0.06, 0.6),
          oneShot(0, 0, ({ time }) => bassDrum(time, 0.9)),
          hits('B..b..b.B..b..b.', { B: 0.95, b: 0.6 }, ({ time, chord }, vel) => lowBrass(time, chord.bass + 12, STEP * 2.2, vel)),
          hits('R..r..r.R..r..r.', { R: 0.75, r: 0.42 }, ({ time, chord }, vel) => timpani(time, chord.bass, vel)),
          hits('.xx.xx.x.xx.xx.x', { x: 0.36 }, ({ time, step, chord }, vel) => spiccato(time, chord.bass + 24 + (step % 3 === 0 ? 1 : 0), vel)),
          pad(0.5, 0.1, 0, true),
          snareTrack('......g.......gs', 0.45),
          roll(3, 10, 0.75),
          oneShot(3, 8, ({ time }) => swell(time, STEP * 8, 0.55)),
        ],
      },
      {
        // The eye: the bar line arrives and the orchestra is simply not
        // there. A low fifth, one far horn, and the room.
        name: 'eye',
        fromBar: B.eye,
        tracks: [
          engine(0.012, 0.25),
          oneShot(0, 0, ({ time }) => {
            bassDrum(time, 0.7);
            strings(time, [38, 45], BAR * 3.02, 0.42, 0.02, false);
          }),
          fn(({ bar, step, time }) => {
            for (const [at, midi, steps] of EYE_HORN[bar] ?? []) if (at === step) horn(time, midi, steps * STEP * 0.96, 0.3);
          }),
          hits('................' + '................' + 'r.......r...r.r.', { r: 0.3 }, ({ time, chord, step }, vel) => timpani(time, chord.bass, vel + step * 0.012)),
          roll(2, 12, 0.7),
          oneShot(2, 8, ({ time }) => swell(time, STEP * 8, 0.65)),
        ],
      },
      {
        // The flagship: its semitone motif in the horns, low brass and
        // timpani under it, field drum, and the strings shivering above.
        name: 'flagship',
        fromBar: B.flagship,
        tracks: [
          engine(0.07, 0.4),
          crash(0, 1),
          hits('B.....b.B..b....', { B: 0.9, b: 0.6 }, ({ time, chord }, vel) => lowBrass(time, chord.bass + 12, STEP * 3, vel)),
          hits('R.....r.R..r..r.', { R: 0.8, r: 0.48 }, ({ time, chord }, vel) => timpani(time, chord.bass, vel)),
          hits('x.xxx.xxx.xxx.xx', { x: 0.5 }, ({ time, step, chord }, vel) => spiccato(time, chord.bass + 12 + (step % 8 === 0 ? 0 : 12), vel * (step % 4 === 0 ? 1.2 : 0.8))),
          pad(0.62, 0.5, 12, true),
          melody(0.95, 0),
          snareTrack('S.ggs.g.S.ggs.gg', 0.5),
          crash(4, 0.7),
          roll(5, 8, 0.85),
        ],
      },
      {
        // Escorts: the hero theme cuts back in — trumpets on top, strings
        // running — while the rail comes about.
        name: 'escorts',
        fromBar: B.escorts,
        tracks: [
          engine(0.085, 0.3),
          crash(0, 1),
          gallop(1),
          hits('xxxxxxxxxxxxxxxx', { x: 0.42 }, ({ time, step, chord }, vel) => spiccato(time, chord.lead[step % 8] - 24, vel * (0.7 + (step % 4 === 0 ? 0.4 : 0)))),
          pad(0.85, 0.75, 12, true),
          melody(0.9, 0.95),
          timpaniTrack('R.r.F.r.R.r.F.rr', 0.78),
          snareTrack('S.ggS.g.S.ggS.gg', 0.6),
          roll(2, 8, 0.95),
          oneShot(2, 8, ({ time }) => swell(time, STEP * 8, 0.85)),
        ],
      },
      {
        // The trench: straight sixteenths and a bass line that climbs a
        // step a bar until it is standing on the dominant, and stays there.
        name: 'trench',
        fromBar: B.trench,
        toBar: B.finale,
        tracks: [
          engine(0.1, 0.3),
          crash(0, 1),
          drive(1),
          fn(({ step, time, chord, barInSection }) => {
            if (step % 4 === 0) lowBrass(time, chord.bass + 12, STEP * 2.6, 0.7 + barInSection * 0.06);
          }),
          fn(({ step, time, chord, barInSection }) => {
            if (step === 0) strings(time, chord.triad.map((midi) => midi + 12 + (barInSection >= 3 ? 12 : 0)), BAR * 1.03, 0.7 + barInSection * 0.08, 0.6 + barInSection * 0.08, true);
          }),
          melody(0.95, 0.9),
          timpaniTrack('R.r.R.r.R.r.R.rr', 0.82),
          snareTrack('S.gsS.gsS.gsSsgs', 0.58),
          crash(3, 0.8),
          roll(4, 0, 1),
          oneShot(4, 0, ({ time }) => swell(time, BAR, 1)),
        ],
      },
    ],
  });

  // The loss: the dominant falls away to B♭ instead of resolving, and the
  // last bar is an open fifth with the timpani walking off.
  function scheduleDefeat(bar: number, step: number, time: number) {
    if (bar === B.finale && step === 0) {
      bassDrum(time, 1);
      timpani(time, Bb.bass, 0.9);
      lowBrass(time, Bb.bass + 12, BAR * 0.9, 0.85);
      strings(time, [46, 50, 53, 58], BAR * 1.02, 0.7, 0.2, true);
      if (ctx && rumble) rumble.setLevel(0.03, time, 1.5);
    }
    if (bar === B.finale + 1 && step === 0) strings(time, [45, 52, 57], BAR * 1.4, 0.5, 0.1, false);
    if (bar === B.finale + 1 && (step === 0 || step === 6 || step === 12)) timpani(time, A.bass - 12, 0.5 - step * 0.025);
    for (const [at, midi, steps] of DEFEAT_LINE[bar] ?? []) if (at === step) horn(time, midi, steps * STEP * 0.95, 0.62);
  }

  // The win: D major. However many bars of the victory theme there is room
  // for, then the fanfare on bar 36 and the last chord and button on 37.
  function scheduleVictory(bar: number, step: number, time: number, startBar: number) {
    const chord = victoryChord(bar);
    if (bar === startBar && step === 0) {
      cymbal(time, 1);
      bassDrum(time, 1);
      if (ctx && rumble) rumble.setLevel(0.05, time, 1);
    }
    if (bar < B.finale + 1) {
      if (step === 0) {
        strings(time, [chord.bass + 12, ...chord.triad.map((midi) => midi + 12), chord.triad[0] + 24], BAR * 1.03, 1, 0.9, true);
        lowBrass(time, chord.bass + 12, STEP * 7, 0.9);
      }
      if (step === 8) lowBrass(time, chord.bass + 19, STEP * 6, 0.75);
      if ('X.xxx.xxX.xxx.xx'[step] !== '.') spiccato(time, chord.bass + 12 + (step % 8 >= 4 ? 7 : 0), step % 8 === 0 ? 1 : 0.62);
      if (step % 4 === 0) timpani(time, chord.bass + (step === 8 ? 7 : 0), step === 0 ? 0.9 : 0.6);
      if ('S.ggS.g.S.ggS.gg'[step] !== '.') snare(time, 'S.ggS.g.S.ggS.gg'[step] === 'S' ? 0.6 : 0.2);
      const line = bar === B.finale ? VICTORY_FANFARE : VICTORY_THEME[B.finale - bar] ?? VICTORY_THEME[3];
      playLine(line, step, time, 1, 1);
      if (bar === B.finale && step === 0) cymbal(time, 0.9);
      return;
    }
    // The last bar: the chord, a roll up into it, and the button.
    if (step === 0) {
      strings(time, [38, 50, 54, 57, 62, 66, 69, 74], STEP * 8.5, 1, 0.95, true);
      for (const midi of [62, 66, 69]) horn(time, midi, STEP * 8, 0.8);
      for (const midi of [74, 78, 81]) trumpet(time, midi, STEP * 8, 0.85);
      lowBrass(time, 50, STEP * 8, 0.9);
    }
    if (step < 8) {
      timpani(time, D.bass, 0.3 + step * 0.09);
      snare(time, 0.14 + step * 0.05);
    }
    if (step === 8) {
      cymbal(time, 1);
      bassDrum(time, 1);
      timpani(time, D.bass, 1);
      strings(time, [38, 50, 54, 57, 62, 66, 69, 74, 78], STEP * 3, 1, 1, false);
      for (const midi of [62, 66, 69, 74]) horn(time, midi, STEP * 2.6, 1);
      for (const midi of [74, 78, 81, 86]) trumpet(time, midi, STEP * 2.6, 1);
      lowBrass(time, 38, STEP * 2.6, 1);
      glock(time, 98, 0.9);
    }
  }

  function scheduleStep({ position, step, bar, time, mode }: BeatLevelAudioStep) {
    if (mode === 'ambient') {
      (lastRunWon ? victoryAmbient : ambientArrangement).schedule(position, time);
      return;
    }
    if (victory && position >= victory.muteFrom) {
      if (bar >= victory.startBar) scheduleVictory(bar, step, time, victory.startBar);
      return;
    }
    if (bar >= B.finale) scheduleDefeat(bar, step, time);
    else runArrangement.schedule(position, time);
  }

  // ---- the soloist ------------------------------------------------------------------------

  const mixed = (mix: SectionMix<SectionIndex>, key: keyof SoloVoice) => SOLO[mix.from][key] + (SOLO[mix.to][key] - SOLO[mix.from][key]) * mix.t;

  bus.on('lock', ({ lockCount }) => {
    if (!ctx) return;
    const time = score.quantizePlayerAction(ctx.currentTime);
    const position = score.arrangementPositionAt(time);
    const mix = score.sectionMixAt(position);
    const lead = score.leadSetAt(position);
    // Locks pluck up the live scale an octave under the kill register.
    const midi = lead[Math.min(7, Math.max(0, lockCount - 1))] - 12;
    voices.soloPluck(time, midi, mixed(mix, 'pluck'), mixed(mix, 'reverb') * 0.6);
    voices.soloNoise(time, 0.018, 0.02, 'highpass', 6500);
    if (lockCount >= 6) {
      // A full battery: the pluck gets its octave and a drum under it.
      voices.soloPluck(time + STEP / 2, midi + 12, mixed(mix, 'pluck') * 0.8, 0.4);
      voices.soloDrum(time, score.chordAt(position).bass, 0.2);
    }
  });

  bus.on('unlock', () => {
    if (!ctx) return;
    const time = score.nextGridTime(ctx.currentTime, 0.5);
    const position = score.arrangementPositionAt(time);
    voices.soloPluck(time, score.chordAt(position).bass + 24, 0.022, 0);
  });

  bus.on('fire', ({ indexInVolley }) => {
    if (!ctx) return;
    const time = score.quantizePlayerAction(ctx.currentTime);
    const position = score.arrangementPositionAt(time);
    const chord = score.chordAt(position);
    // The guns: a dry tick and a low pizzicato, root then fifth — under the tune.
    const index = indexInVolley ?? 0;
    voices.soloPluck(time, chord.bass + 24 + (index % 2 === 1 ? 7 : 0), 0.05, 0.1);
    voices.soloNoise(time, 0.05, 0.028, 'bandpass', 3400);
  });

  function bossToll(time: number, position: number, intensity: number) {
    // Hits on the flagship's own systems toll: a tubular bell that brightens
    // and climbs the scale as the damage adds up.
    const chord = score.chordAt(position);
    const lead = score.leadSetAt(position);
    const degree = Math.min(7, Math.floor(intensity * 8));
    voices.soloBell(time, lead[degree] - 12, 0.09 + intensity * 0.05, 1.3, 0.6);
    voices.soloBell(time, chord.bass + 24, 0.07, 1.6, 0.6);
    voices.soloBrass(time, chord.bass + 24, 0.2, 0.05 + intensity * 0.03, 0.3 + intensity * 0.5, 0.4);
    voices.soloNoise(time, 0.07 + intensity * 0.05, 0.09, 'bandpass', 1800 + intensity * 2600, 0.3);
  }

  bus.on('hit', ({ lethal, enemyId }) => {
    if (lethal || !ctx) return;
    const time = score.nextGridTime(ctx.currentTime, 0.5);
    const position = score.arrangementPositionAt(time);
    if (generatorIds.has(enemyId) || coreIds.has(enemyId)) {
      bossDamage += 1;
      bossToll(time, position, Math.min(1, bossDamage / 16));
      return;
    }
    // Armour on a gunship: an anvil tick on the chord's fifth.
    const chord = score.chordAt(position);
    voices.soloBell(time, chord.triad[2] + 24, 0.05, 0.25, 0.2);
    voices.soloNoise(time, 0.05, 0.04, 'bandpass', 4200);
  });

  bus.on('stage', () => {
    if (!ctx) return;
    // A core layer blows: tam-tam and a low octave, on the eighth.
    const time = score.nextGridTime(ctx.currentTime, 2);
    const chord = score.chordAt(score.arrangementPositionAt(time));
    voices.soloNoise(time, 0.16, 0.5, 'bandpass', 700, 0.6);
    voices.soloDrum(time, chord.bass, 0.3);
    voices.soloBrass(time, chord.bass + 12, 0.34, 0.08, 0.3, 0.4);
  });

  function killNote(time: number, midi: number, mix: SectionMix<SectionIndex>, chain: number) {
    const vel = Math.min(1.4, 1 + chain * 0.1);
    for (const [section, weight] of score.sectionLayers(mix)) {
      if (weight < 0.02) continue;
      const solo = SOLO[section];
      if (solo.brass > 0) voices.soloBrass(time, midi, 0.15, solo.brass * vel * weight, solo.bright, solo.reverb);
      // Bells double the kill at pitch in the eye, an octave up everywhere else.
      voices.soloBell(time, solo.brass > 0 ? midi + 12 : midi, solo.bell * vel * weight, solo.ring, solo.reverb);
    }
  }

  bus.on('kill', ({ enemyId, indexInVolley }) => {
    if (!ctx) return;
    const kill = score.nextKill(ctx.currentTime);
    const position = Math.max(0, kill.step - score.arrangementStart);
    const mix = score.sectionMixAt(position);
    const bar = Math.floor(position / STEPS);

    if (generatorIds.delete(enemyId)) {
      // A generator dies: timpani, cymbal, and a rising trumpet triad — one
      // rung higher for each generator down.
      generatorsDown += 1;
      const lead = score.leadSetAt(position);
      const chord = score.chordAt(position);
      voices.soloDrum(kill.time, chord.bass, 0.42);
      voices.soloNoise(kill.time, 0.12, 1.0, 'highpass', 5000, 0.6);
      [0, 2, 4].forEach((degree, index) => {
        const midi = lead[Math.min(7, degree + generatorsDown - 1)];
        voices.soloBrass(kill.time + index * STEP, midi, 0.22, 0.085, 0.85, 0.5);
        voices.soloBell(kill.time + index * STEP, midi + 12, 0.07, 0.9, 0.5);
      });
      return;
    }
    if (coreIds.delete(enemyId)) {
      const chord = score.chordAt(position);
      voices.soloDrum(kill.time, chord.bass, 0.5);
      voices.soloNoise(kill.time, 0.16, 0.7, 'lowpass', 900, 0.5);
      for (const midi of chord.triad) voices.soloBrass(kill.time, midi + 24, 0.3, 0.07, 0.9, 0.5);
      voices.soloBell(kill.time, kill.midi, 0.1, 1.2, 0.6);
      return;
    }

    if (bar >= B.eye && bar < B.flagship) {
      // In the silence the player has the tune: each kill is the next note
      // of the hero theme, on celesta, in the empty hall.
      const midi = EYE_THEME[Math.min(EYE_THEME.length - 1, eyeKills)];
      eyeKills += 1;
      voices.soloBell(kill.time, midi, 0.14, 1.8, 0.8);
      voices.soloBell(kill.time, midi - 12, 0.05, 1.2, 0.8);
      return;
    }
    killNote(kill.time, kill.midi, mix, indexInVolley ?? 0);
  });

  bus.on('volley', ({ size, kills }) => {
    if (!ctx || size < 4 || kills < size) return;
    // A clean volley is answered by the brass: the live triad, stacked, on the next eighth.
    const time = score.nextGridTime(ctx.currentTime, 2);
    const position = score.arrangementPositionAt(time);
    const bar = Math.floor(position / STEPS);
    if (bar >= B.eye && bar < B.flagship) return;
    const chord = score.chordAt(position);
    const full = size >= 6;
    for (const midi of chord.triad) voices.soloBrass(time, midi + 24, full ? 0.34 : 0.22, full ? 0.07 : 0.05, 0.9, 0.5);
    if (full) {
      voices.soloDrum(time, chord.bass, 0.34);
      voices.soloNoise(time, 0.09, 0.8, 'highpass', 5200, 0.6);
      voices.soloBell(time, score.leadSetAt(position)[7], 0.07, 0.9, 0.6);
    }
  });

  bus.on('reject', () => {
    if (!ctx) return;
    // Refused: a stopped horn bends flat over a dead timpani stroke.
    const time = ctx.currentTime;
    voices.soloBrass(time, 51, 0.16, 0.09, 0.05, 0.1);
    voices.soloBrass(time + 0.015, 50, 0.2, 0.08, 0.05, 0.1);
    voices.soloDrum(time, 26, 0.16);
    voices.soloNoise(time, 0.08, 0.05, 'lowpass', 500);
  });

  bus.on('playerhit', () => {
    if (!ctx) return;
    // The hull takes one: a low brass cluster and the bass drum, straight away.
    const time = ctx.currentTime;
    const chord = score.chordAt(score.arrangementPositionAt(time));
    for (const offset of [0, 1, 6]) voices.soloBrass(time, chord.bass + 12 + offset, 0.42, 0.085, 0.45, 0.3);
    voices.soloDrum(time, 28, 0.5);
    voices.soloNoise(time, 0.22, 0.2, 'lowpass', 700, 0.3);
  });

  bus.on('miss', ({ enemyId }) => {
    if (!ctx || victory) return;
    generatorIds.delete(enemyId);
    if (coreIds.delete(enemyId)) return;
    // Something got past: two soft pizzicato notes falling away.
    const time = score.nextGridTime(ctx.currentTime, 1);
    const chord = score.chordAt(score.arrangementPositionAt(time));
    voices.soloPluck(time, chord.triad[1] + 12, 0.028, 0.2);
    voices.soloPluck(time + STEP, chord.triad[0] + 12, 0.022, 0.2);
  });

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'generator') generatorIds.add(enemyId);
    if (kind === 'core') coreIds.add(enemyId);
    if (!ctx) return;
    if (kind === 'bolt') {
      // Incoming: a short muted-trumpet warning a tritone off the bass.
      const time = score.nextGridTime(ctx.currentTime, 1);
      const chord = score.chordAt(score.arrangementPositionAt(time));
      voices.soloBrass(time, chord.bass + 30, 0.11, 0.045, 0.5, 0.2);
      voices.soloBrass(time + STEP, chord.bass + 30, 0.11, 0.04, 0.5, 0.2);
    }
  });

  bus.on('bossphase', ({ phase }) => {
    if (phase === 'exposed' && ctx) {
      // The shield falls: a long cymbal and the theme's rising fifth, loud.
      const time = score.nextGridTime(ctx.currentTime, 2);
      voices.soloNoise(time, 0.16, 1.8, 'highpass', 4200, 0.7);
      voices.soloDrum(time, 38, 0.5);
      voices.soloBrass(time, 74, 0.26, 0.085, 0.95, 0.5);
      voices.soloBrass(time + STEP * 2, 81, 0.5, 0.09, 1, 0.5);
    }
    if (phase !== 'destroyed') return;
    lastRunWon = true;
    // The last core is gone. Stop the written score where it stands, roll
    // the timpani up to the next bar line, and start the victory there.
    const now = ctx ? ctx.currentTime : 0;
    const position = score.arrangementPositionAt(now);
    const bar = Math.floor(position / STEPS);
    const untilBar = (STEPS - (position % STEPS)) * STEP;
    const startBar = untilBar < 0.3 ? bar + 2 : bar + 1;
    victory = { muteFrom: position + 3, startBar };
    if (!ctx) return;
    const mixBus = runtime.mix();
    const startTime = score.epoch + (score.arrangementStart + startBar * STEPS) * score.stepSeconds;
    const fill = Math.max(0.2, startTime - now);
    mixBus?.duckAt(now, 0.35, Math.min(0.9, fill));
    voices.soloDrum(now, 26, 0.6);
    voices.soloNoise(now, 0.3, 1.2, 'lowpass', 600, 0.6);
    voices.soloNoise(now + 0.02, 0.14, fill, 'highpass', 3800, 0.6);
    const strokes = Math.max(2, Math.round(fill / STEP));
    for (let i = 0; i < strokes; i += 1) {
      const at = now + 0.05 + (i / strokes) * (fill - 0.05);
      voices.soloDrum(at, 45, 0.12 + (i / strokes) * 0.3);
    }
  });

  return runtime;
}
