import type { EventBus } from '../../events';
import { createBeatLevelAudio, type BeatLevelAudioStep } from '../../engine/audio-kit';
import { createArrangement, fn, hits, oneShot } from '../../engine/arrangement';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { createScore, lerp, type SectionMix } from '../../engine/score';
import { createStrandlineVoices, type GlassTone } from './audio-voices';
import { storyFor } from './story';
import {
  STRANDLINE_BARS,
  STRANDLINE_BPM,
  STRANDLINE_DURATION,
  STRANDLINE_SCORE_SECTIONS,
  STRANDLINE_STEPS_PER_BAR,
  STRANDLINE_TIME,
  type StrandlineSection,
} from './timing';

// THE STRANDLINE SCORE — 112 BPM in D, 28 bars = the 60-second run.
//
// The pulse is the animal's own: the bell contracts on the bar line. It starts
// as one soft thump a bar in murky water and gains a beat, a bass, a glass
// arpeggio, a groove — and the water itself clears (a low-pass in front of the
// whole music bus opens with the jellyfish's vitality, which the player earns
// by killing parasites). The infestation is a sour minor second and a
// lopsided second heartbeat; at the crown the home chord sits on a rotten
// bass note (D over B♭) and the two hearts fight. Kill the parent and the
// B♭ falls away: D major, a slow pulse, the animal's voice finishing the
// phrase it has been trying to sing all level.
//
// Player actions are notes in this score. Locks climb the live chord's lead
// set, shots are soft droplets, and kills walk a written melodic lane, so a
// six-lock volley plays a run that settles like a ritardando.

const SIXTEENTH = STRANDLINE_TIME.stepSeconds;
const THIRTYSECOND = SIXTEENTH / 2;
const STEPS = STRANDLINE_STEPS_PER_BAR;
const BAR = SIXTEENTH * STEPS;
const KILL_LANE_STEPS = 32;

type Chord = {
  name: string;
  bass: number;
  pad: number[];
  arp: number[];
  /** Eight ascending tones the player's instrument plays from. */
  lead: number[];
  /** Root of the sour minor second while this chord is infested. */
  sour: number;
};

const PENTA_D = [69, 71, 74, 76, 78, 81, 83, 86];
const LYD_G = [69, 71, 73, 74, 78, 81, 83, 85];

const D_ADD9: Chord = { name: 'Dadd9', bass: 38, pad: [50, 57, 64, 66], arp: [62, 66, 69, 76], lead: PENTA_D, sour: 51 };
const B_MIN11: Chord = { name: 'Bm11', bass: 35, pad: [47, 54, 62, 64], arp: [59, 62, 66, 69], lead: PENTA_D, sour: 48 };
const G_LYD: Chord = { name: 'Gmaj7#11', bass: 43, pad: [55, 59, 62, 66], arp: [62, 66, 71, 73], lead: LYD_G, sour: 56 };
const A_69: Chord = { name: 'A6/9', bass: 33, pad: [52, 57, 59, 66], arp: [61, 64, 69, 71], lead: [69, 71, 73, 76, 78, 81, 83, 85], sour: 58 };
const D_OVER_FS: Chord = { name: 'D/F#', bass: 42, pad: [54, 57, 62, 64], arp: [62, 66, 69, 74], lead: PENTA_D, sour: 51 };
const E_MIN9: Chord = { name: 'Em9', bass: 40, pad: [52, 59, 62, 66], arp: [64, 67, 71, 74], lead: [67, 69, 71, 74, 76, 79, 81, 83], sour: 53 };
// The crown: the home triad with the parasite in the bass.
const B_MIN9: Chord = { name: 'Bm9', bass: 35, pad: [47, 54, 61, 62], arp: [59, 62, 66, 73], lead: [66, 69, 71, 73, 74, 78, 81, 83], sour: 46 };
const D_OVER_BB: Chord = { name: 'D/Bb', bass: 34, pad: [46, 57, 62, 66], arp: [62, 66, 69, 74], lead: [69, 70, 74, 78, 81, 82, 86, 90], sour: 45 };
const A_SUS_B9: Chord = { name: 'A7sus(b9)', bass: 33, pad: [52, 55, 58, 62], arp: [62, 64, 67, 70], lead: [69, 70, 74, 76, 79, 81, 82, 86], sour: 46 };
// Release: home, clean.
const D_MAJ9: Chord = { name: 'Dmaj9', bass: 38, pad: [50, 57, 61, 66], arp: [62, 66, 69, 73], lead: PENTA_D, sour: 0 };
const G_OVER_D: Chord = { name: 'G/D', bass: 38, pad: [50, 55, 59, 66], arp: [62, 67, 71, 74], lead: LYD_G, sour: 0 };

// One chord per bar, written out: the whole harmonic script of the run.
const BAR_CHORDS: Chord[] = [
  D_ADD9, D_ADD9, B_MIN11, B_MIN11, // drift
  D_ADD9, D_ADD9, G_LYD, A_69, // strands
  G_LYD, G_LYD, A_69, // vista
  B_MIN11, G_LYD, D_OVER_FS, A_69, // thicket
  E_MIN9, // emergence
  B_MIN9, B_MIN9, D_OVER_BB, D_OVER_BB, B_MIN9, B_MIN9, D_OVER_BB, D_OVER_BB, // the parent
  A_SUS_B9, A_SUS_B9, // last chance
  D_OVER_BB, D_OVER_BB, // lost: it never resolves
];
const RELEASE_CHORDS: Chord[] = [D_MAJ9, D_MAJ9, G_OVER_D, G_OVER_D];
const AMBIENT_CHORDS: Chord[] = [D_ADD9, D_ADD9, B_MIN11, B_MIN11];

const KILL_LANES: Record<StrandlineSection, number[]> = {
  // Drift: slow arches, mostly by step.
  drift: [
    0, 1, 2, 1, 2, 3, 4, 3,
    2, 3, 4, 5, 4, 3, 2, 1,
    0, 2, 1, 3, 2, 4, 3, 5,
    4, 5, 6, 5, 4, 3, 2, 0,
  ],
  // Strands: rising thirds, the forest opening out.
  strands: [
    0, 2, 4, 2, 1, 3, 5, 3,
    2, 4, 6, 4, 3, 5, 7, 5,
    4, 2, 5, 3, 6, 4, 7, 5,
    6, 5, 4, 3, 2, 1, 0, 2,
  ],
  // Vista: all of it up high, where the light is.
  vista: [
    4, 5, 6, 7, 6, 5, 6, 7,
    5, 6, 7, 6, 5, 4, 5, 6,
    7, 6, 5, 4, 5, 6, 7, 5,
    6, 7, 6, 5, 4, 5, 6, 7,
  ],
  // Thicket: broken, leaping, urgent.
  thicket: [
    0, 4, 2, 6, 1, 5, 3, 7,
    4, 0, 5, 1, 6, 2, 7, 3,
    0, 3, 1, 4, 2, 5, 3, 6,
    4, 7, 5, 6, 7, 5, 3, 1,
  ],
  // The parent: tolling descents that keep landing on the rotten note.
  parent: [
    7, 5, 4, 2, 5, 4, 2, 1,
    4, 2, 1, 0, 2, 1, 0, 1,
    6, 5, 3, 2, 5, 3, 2, 1,
    3, 2, 1, 0, 1, 2, 4, 5,
  ],
  // Release: home.
  release: [
    0, 2, 4, 5, 4, 2, 4, 5,
    7, 5, 4, 2, 4, 5, 7, 5,
    4, 2, 0, 2, 4, 5, 4, 2,
    0, 2, 4, 7, 5, 4, 2, 0,
  ],
};

type FireTone = { cutoff: number; gain: number; fall: number; noise: number };

// The player's instrument is one family — struck glass — retuned per section:
// duller and closer in murky water, brighter and longer as it clears.
const PLAYER_VOICES: Record<StrandlineSection, { lock: GlassTone; kill: GlassTone; fire: FireTone }> = {
  drift: {
    lock: { oscillator: 'sine', decay: 0.13, cutoff: 2200, gain: 0.13, chirp: 5, partial: 0.1, delay: 0.16, reverb: 0.3 },
    kill: { oscillator: 'sine', decay: 0.42, cutoff: 2600, gain: 0.17, chirp: 2, partial: 0.2, delay: 0.3, reverb: 0.45 },
    fire: { cutoff: 1500, gain: 0.07, fall: 9, noise: 0.03 },
  },
  strands: {
    lock: { oscillator: 'sine', decay: 0.12, cutoff: 2800, gain: 0.13, chirp: 5, partial: 0.16, delay: 0.16, reverb: 0.26 },
    kill: { oscillator: 'triangle', decay: 0.38, cutoff: 3200, gain: 0.15, chirp: 2, partial: 0.26, delay: 0.3, reverb: 0.4 },
    fire: { cutoff: 1900, gain: 0.07, fall: 9, noise: 0.035 },
  },
  vista: {
    lock: { oscillator: 'sine', decay: 0.16, cutoff: 3600, gain: 0.13, chirp: 7, partial: 0.24, delay: 0.24, reverb: 0.4 },
    kill: { oscillator: 'sine', decay: 0.6, cutoff: 4200, gain: 0.17, chirp: 2, partial: 0.34, delay: 0.4, reverb: 0.6 },
    fire: { cutoff: 2200, gain: 0.06, fall: 12, noise: 0.03 },
  },
  thicket: {
    lock: { oscillator: 'triangle', decay: 0.1, cutoff: 3400, gain: 0.11, chirp: 5, partial: 0.2, delay: 0.14, reverb: 0.2 },
    kill: { oscillator: 'triangle', decay: 0.3, cutoff: 3800, gain: 0.15, chirp: 2, partial: 0.3, delay: 0.26, reverb: 0.32 },
    fire: { cutoff: 2400, gain: 0.07, fall: 8, noise: 0.045 },
  },
  parent: {
    lock: { oscillator: 'triangle', decay: 0.11, cutoff: 2600, gain: 0.12, chirp: 4, partial: 0.14, delay: 0.14, reverb: 0.24 },
    kill: { oscillator: 'triangle', decay: 0.36, cutoff: 3000, gain: 0.16, chirp: 3, partial: 0.24, delay: 0.3, reverb: 0.4 },
    fire: { cutoff: 2000, gain: 0.075, fall: 10, noise: 0.045 },
  },
  release: {
    lock: { oscillator: 'sine', decay: 0.2, cutoff: 3800, gain: 0.11, chirp: 7, partial: 0.24, delay: 0.3, reverb: 0.5 },
    kill: { oscillator: 'sine', decay: 0.7, cutoff: 4400, gain: 0.15, chirp: 2, partial: 0.34, delay: 0.4, reverb: 0.65 },
    fire: { cutoff: 2200, gain: 0.05, fall: 12, noise: 0.02 },
  },
};

// The jellyfish's voice. [step within the two-bar phrase, midi, length in steps, bend]
const SONG_ASK: Array<[number, number, number, number]> = [[0, 78, 6, -2], [6, 76, 4, 0], [10, 81, 14, -3]];
const SONG_ANSWER: Array<[number, number, number, number]> = [[0, 83, 5, 2], [5, 81, 4, 0], [9, 78, 5, 0], [14, 76, 10, 0]];
const SONG_HOME: Array<[number, number, number, number]> = [[0, 78, 6, -2], [6, 76, 4, 0], [10, 74, 18, 0]];

export function createAudio(bus: EventBus) {
  return createStrandlineAudio(bus).audio;
}

export const traceStrandlineAudio = createAudioTraceHarness({
  level: 'strandline-v7t7',
  bpm: STRANDLINE_BPM,
  stepSeconds: SIXTEENTH,
  defaultSeconds: STRANDLINE_DURATION,
  createAudio: createStrandlineAudio,
});

function createStrandlineAudio(bus: EventBus, trace?: AudioTraceSink) {
  const story = storyFor(bus);
  let ctx: AudioContext | null = null;
  let waterFilter: BiquadFilterNode | null = null;
  let parentId = -1;
  let parentHits = 0;

  // The ending is not on the clock: it begins when the parent dies (release)
  // or holds past the deadline (lost). Both are arrangement positions, set on
  // the next bar line after the event. The semantic trace assumes a clean run
  // that frees the animal at bar 23.
  let releaseFrom: number | null = trace ? 23 * STEPS : null;
  let lostFrom: number | null = null;
  let ringsDown = 0;
  let bare = false;
  let parentDead = false;
  let runEnded = false;
  let runtimeReady = false;
  const heavyKinds = new Set<number>();
  const DEADLINE_POSITION = STRANDLINE_BARS.deadline * STEPS;

  const liveChord = (position: number, fallback?: Chord): Chord => {
    if (runtimeRef.mode() !== 'run') {
      const loop = releaseFrom !== null ? RELEASE_CHORDS : AMBIENT_CHORDS;
      return loop[Math.floor(position / STEPS) % loop.length];
    }
    if (releaseFrom !== null && position >= releaseFrom) {
      return RELEASE_CHORDS[Math.floor((position - releaseFrom) / STEPS) % RELEASE_CHORDS.length];
    }
    return fallback ?? BAR_CHORDS[Math.min(BAR_CHORDS.length - 1, Math.floor(position / STEPS))];
  };

  const score = createScore<Chord, StrandlineSection>({
    bpm: STRANDLINE_BPM,
    stepsPerBar: STEPS,
    chords: BAR_CHORDS,
    barsPerChord: 1,
    sections: STRANDLINE_SCORE_SECTIONS,
    leadSet: (chord, position) => (runtimeReady ? liveChord(position, chord).lead : chord.lead),
    killLanes: KILL_LANES,
  });

  const runtime = createBeatLevelAudio({
    bus,
    trace,
    stepSeconds: SIXTEENTH,
    volumeScale: 0.82,
    score,
    runAlignment: 'step',
    beatNumber: 'position',
    onBeforeBeat({ step, bar, time, mode }) {
      if (mode === 'run' && step === 0) runArrangement.recordSectionStart(time, bar);
    },
    mix: {
      compressor: { threshold: -17, ratio: 4, attack: 0.006, release: 0.24 },
      delay: { time: SIXTEENTH * 3, feedback: 0.36, dampHz: 2400 },
      reverb: { seconds: 3.4, decay: 2.4, level: 0.5 },
      noiseSeconds: 2,
    },
    onPostBuild(context, mix) {
      ctx = context;
      // The water: one low-pass in front of the whole music bus. Murky at the
      // strand tips; it opens as the animal comes back to life.
      waterFilter = context.createBiquadFilter();
      waterFilter.type = 'lowpass';
      waterFilter.Q.value = 0.5;
      waterFilter.frequency.value = clarityHz(story.state.vitality);
      waterFilter.connect(mix.duck);
    },
    onStep: scheduleStep,
    onRunStart() {
      parentId = -1;
      parentHits = 0;
      releaseFrom = trace ? 23 * STEPS : null;
      lostFrom = null;
      ringsDown = 0;
      bare = false;
      parentDead = false;
      runEnded = false;
      heavyKinds.clear();
      score.clearOverride();
    },
    onRunEnd() {
      runEnded = true;
    },
    onDispose() {
      ctx = null;
      waterFilter = null;
    },
  });
  const runtimeRef = runtime;
  runtimeReady = true;

  const voices = createStrandlineVoices({ trace, context: () => ctx, mix: runtime.mix, music: () => waterFilter });
  const { pulse, heart, sub, bass, pad, pluck, chime, song, sour, hat, hush, bubble, swell, wash, boom, playerTone, playerNoise } = voices;

  function clarityHz(vitality: number) {
    // 0.14 → ~1.5 kHz (murk); 0.7 → ~7 kHz; 1 → wide open.
    return 900 * 2 ** (clamp01(vitality) * 4.3);
  }

  const vitality = () => story.state.vitality;

  // ---- arrangement -----------------------------------------------------------

  const blank = '................';
  const pentaBubble = (position: number, chord: Chord) => chord.arp[(position * 7 + 3) % chord.arp.length] + 24;

  /** Photophore arpeggio: brightness follows how alive the animal is. */
  function arpNote(time: number, midi: number, vel: number, decay: number) {
    const v = vitality();
    pluck(time, midi, vel * (0.6 + v * 0.6), 700 + v * 4200, decay);
    if (v > 0.45) pluck(time + THIRTYSECOND, midi + 12, vel * (v - 0.45) * 0.9, 5200, decay * 0.8);
  }

  function singPhrase(phrase: Array<[number, number, number, number]>, stepInPhrase: number, time: number, octave: number, vel: number, sourCents = 0) {
    for (const [at, midi, length, bend] of phrase) {
      if (at === stepInPhrase) song(time, midi + octave * 12, length * SIXTEENTH, vel, bend, sourCents);
    }
  }

  const ambientArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS,
    chordAt: (position) => liveChord(position),
    sections: [
      {
        name: 'ambient',
        fromBar: 0,
        tracks: [
          hits('P...............................', { P: 1 }, ({ time, chord }) => pad(time, chord.pad, 2 * BAR * 1.06, 0.8, 1500)),
          hits('P...............', { P: 0.55 }, ({ time }, vel) => pulse(time, vel)),
          fn(({ time, step, bar, chord }) => {
            if (step === 10 && bar % 2 === 0) chime(time, chord.arp[bar % 4] + 12, 0.5, 1.6);
            if (step === 6 && bar % 4 === 3) bubble(time, pentaBubble(bar, chord), 0.6);
          }),
        ],
      },
    ],
  });

  // The ending the player earns: D major, a slow warm pulse, the song finished.
  const releaseArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS,
    chordAt: (position) => RELEASE_CHORDS[Math.floor(position / STEPS) % RELEASE_CHORDS.length],
    trace,
    sections: [
      {
        name: 'release',
        fromBar: 0,
        tracks: [
          hits('P...............................', { P: 1 }, ({ time, chord }) => pad(time, chord.pad, 2 * BAR * 1.08, 1.15, 5200)),
          hits('P...............', { P: 0.8 }, ({ time }, vel) => pulse(time, vel)),
          hits('S...............', { S: 0.7 }, ({ time, chord }, vel) => sub(time, chord.bass, vel, BAR * 0.9)),
          hits('....p.....p...p.', { p: 0.55 }, ({ time, step, bar, chord }, vel) => {
            arpNote(time, chord.arp[(step / 2 + bar) % chord.arp.length] + 12, vel, 0.7);
          }),
          fn(({ time, step, bar, barInSection, chord }) => {
            // The whole phrase, at last, and it comes home.
            const phraseStep = (barInSection % 4) * STEPS + step;
            if (barInSection < 4) singPhrase(SONG_HOME, phraseStep, time, 0, 1.15);
            else if (barInSection % 4 === 0 && step === 0) song(time, 74, 12 * SIXTEENTH, 0.8, -2, 0);
            if (step === 12 && bar % 2 === 1) chime(time, chord.lead[4 + (bar % 3)], 0.7, 2.4);
            if (step % 4 === 2 && (bar * 5 + step) % 7 < 2) bubble(time, pentaBubble(bar + step, chord), 0.5);
          }),
        ],
      },
    ],
  });

  // The ending nobody wants: the rotten bass note under a thinning chord.
  const lostArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS,
    chordAt: () => D_OVER_BB,
    trace,
    sections: [
      {
        name: 'lost',
        fromBar: 0,
        tracks: [
          hits('P...............................', { P: 1 }, ({ time, chord }) => pad(time, chord.pad.slice(0, 3), 2 * BAR * 1.05, 0.7, 900)),
          hits('L..d............', { L: 0.9, d: 0.9 }, ({ time }, vel, symbol) => heart(time, vel, symbol === 'd')),
          hits('S...............', { S: 0.8 }, ({ time, chord }, vel) => sour(time, chord.sour, BAR * 1.02, vel)),
          fn(({ time, step, barInSection }) => {
            if (barInSection === 0 && step === 4) song(time, 66, 20 * SIXTEENTH, 0.9, 1, -45);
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
        name: 'drift',
        fromBar: STRANDLINE_BARS.drift,
        tracks: [
          hits('P...............................', { P: 1 }, ({ time, chord }) => pad(time, chord.pad, 2 * BAR * 1.06, 0.9, 1300)),
          hits([
            'P...............', 'P...............', 'P.......p.......', 'P.......p.......',
          ].join(''), { P: 0.75, p: 0.4 }, ({ time }, vel) => pulse(time, vel)),
          fn(({ time, step, bar, chord }) => {
            // A few glass notes hanging in the dark; one syllable of the song.
            if (step === 10 && bar % 2 === 0) chime(time, chord.arp[1] + 12, 0.55, 1.8);
            if (step === 6 && bar >= 2) chime(time, chord.arp[3], 0.4, 1.4);
            if (bar === 2 && step === 0) song(time, 66, 14 * SIXTEENTH, 0.7, -2, 0);
            if (bar === 3 && step === 12) bubble(time, pentaBubble(bar, chord), 0.7);
          }),
          oneShot(3, 8, ({ time }) => swell(time, 8 * SIXTEENTH, 0.5)),
        ],
      },
      {
        name: 'strands',
        fromBar: STRANDLINE_BARS.strands,
        tracks: [
          hits('P...............................', { P: 1 }, ({ time, chord }) => pad(time, chord.pad, 2 * BAR * 1.05, 1, 1700)),
          hits([
            'P.......P.......', 'P.......P.....p.', 'P.......P.......', 'P.......P...p.p.',
          ].join(''), { P: 0.8, p: 0.4 }, ({ time }, vel) => pulse(time, vel)),
          hits('B.......b.......', { B: 0.8, b: 0.5 }, ({ time, chord }, vel) => bass(time, chord.bass, vel, SIXTEENTH * 7, 420)),
          // Eighth-note photophores, rocking up and back.
          hits('a.a.a.a.a.a.a.a.', { a: 0.6 }, ({ time, step, chord }, vel) => {
            const order = [0, 1, 2, 3, 2, 1, 2, 3];
            arpNote(time, chord.arp[order[(step / 2) % order.length]], vel, 0.32);
          }),
          hits([blank, blank, '....h.......h...', '....h.......h.h.'].join(''), { h: 0.035 }, ({ time }, vel) => hat(time, vel, 0.05)),
          fn(({ time, step, barInSection, chord }) => {
            if (step === 12 && barInSection % 2 === 1) chime(time, chord.arp[2] + 12, 0.55, 1.6);
            // Two syllables this time.
            if (barInSection === 2) singPhrase(SONG_ASK.slice(0, 2), step, time, -1, 0.8);
            if ((step === 7 || step === 13) && (barInSection * 3 + step) % 4 === 1) bubble(time, pentaBubble(barInSection + step, chord), 0.6);
          }),
          oneShot(3, 0, ({ time }) => swell(time, 16 * SIXTEENTH, 0.8)),
        ],
      },
      {
        name: 'vista',
        fromBar: STRANDLINE_BARS.vista,
        tracks: [
          // The bloom: everything rhythmic lets go and the chord opens.
          oneShot(0, 0, ({ time, chord }) => {
            boom(time, 0.5);
            wash(time, BAR * 1.4, 0.7);
            pad(time, [...chord.pad, chord.arp[2] + 12, chord.arp[3] + 12], 2 * BAR * 1.1, 1.25, 4200);
            sub(time, chord.bass - 12, 0.9, BAR * 1.8);
          }),
          oneShot(2, 0, ({ time, chord }) => pad(time, chord.pad, BAR * 1.1, 1.05, 3000)),
          hits(['P...............', 'P...............', 'P...p...p.p.pppp'].join(''), { P: 0.75, p: 0.42 }, ({ time }, vel) => pulse(time, vel)),
          // The full question, sung out over open water.
          fn(({ time, step, barInSection }) => {
            if (barInSection < 2) singPhrase(SONG_ASK, barInSection * STEPS + step, time, 0, 1.1);
          }),
          // Slow glass arpeggio climbing through the lydian chord.
          hits('a...a...a...a...', { a: 0.75 }, ({ time, step, barInSection, chord }, vel) => {
            const index = (step / 4 + barInSection * 2) % 8;
            arpNote(time, chord.lead[index] - 12, vel, 0.9);
          }),
          fn(({ time, step, barInSection, chord }) => {
            if (barInSection === 2 && step % 2 === 0) arpNote(time, chord.arp[(step / 2) % 4] + (step >= 8 ? 12 : 0), 0.4 + step * 0.03, 0.25);
            if (barInSection === 2 && step === 0) bass(time, chord.bass, 0.8, SIXTEENTH * 14, 500);
          }),
          oneShot(2, 0, ({ time }) => swell(time, 16 * SIXTEENTH, 0.9)),
        ],
      },
      {
        name: 'thicket',
        fromBar: STRANDLINE_BARS.thicket,
        tracks: [
          oneShot(0, 0, ({ time }) => boom(time, 0.45)),
          hits('P...............................', { P: 1 }, ({ time, chord }) => pad(time, chord.pad, 2 * BAR * 1.04, 0.95, 2100)),
          hits('P...P...P...P...', { P: 0.85 }, ({ time }, vel) => pulse(time, vel)),
          hits('..u...u...u...u.', { u: 0.8 }, ({ time }, vel) => hush(time, vel, SIXTEENTH * 1.8)),
          hits('h.hhh.h.h.hhh.hH', { h: 0.03, H: 0.055 }, ({ time }, vel) => hat(time, vel, 0.035)),
          hits('B..b..b.B..b..b.', { B: 0.85, b: 0.55 }, ({ time, step, chord }, vel) => {
            bass(time, chord.bass + (step === 6 || step === 14 ? 12 : 0), vel, SIXTEENTH * 2.6, 620);
          }),
          // Sixteenths now: the strands are close and bright.
          hits('aaaaaaaaaaaaaaaa', { a: 0.5 }, ({ time, step, chord }, vel) => {
            const order = [0, 2, 1, 3, 2, 0, 3, 1];
            const accent = step % 4 === 0 ? 1.3 : step % 2 === 0 ? 1 : 0.6;
            // (An octave under the player's register: the kills own the top.)
            arpNote(time, chord.arp[order[step % order.length]] - (step % 8 >= 4 ? 0 : 12), vel * accent, 0.2);
          }),
          // The infestation is thick here: the sour second under everything.
          hits('S...............', { S: 0.42 }, ({ time, chord }, vel) => sour(time, chord.sour, BAR * 1.02, vel)),
          fn(({ time, step, barInSection, chord }) => {
            if (step === 12 && barInSection % 2 === 0) chime(time, chord.lead[5], 0.55, 1.3);
            if ((step === 3 || step === 11) && (barInSection + step) % 3 === 0) bubble(time, pentaBubble(barInSection + step, chord), 0.6);
          }),
        ],
      },
      {
        name: 'emergence',
        fromBar: STRANDLINE_BARS.emergence,
        tracks: [
          // The groove drops out as you break into open water under the bell.
          oneShot(0, 0, ({ time, chord }) => {
            wash(time, BAR * 0.9, 0.8);
            pad(time, chord.pad, BAR * 1.05, 1.1, 2400);
            sub(time, chord.bass, 0.8, BAR * 0.95);
            swell(time, 16 * SIXTEENTH, 1.1);
          }),
          hits('L..d....L..d..Ld', { L: 0.5, d: 0.5 }, ({ time, step }, vel, symbol) => heart(time, vel + step * 0.03, symbol === 'd')),
          hits('S...............', { S: 0.7 }, ({ time, chord }, vel) => sour(time, chord.sour, BAR * 1.02, vel)),
          hits('....a...a...a.a.', { a: 0.5 }, ({ time, step, chord }, vel) => arpNote(time, chord.arp[(step / 2) % 4] + 12, vel, 0.4)),
        ],
      },
      {
        name: 'parent',
        fromBar: STRANDLINE_BARS.parent,
        tracks: [
          oneShot(0, 0, ({ time }) => {
            boom(time, 1);
            wash(time, BAR * 0.8, 0.5);
          }),
          hits('P...............................', { P: 1 }, ({ time, chord }) => {
            pad(time, chord.pad, 2 * BAR * 1.04, 0.85 + ringsDown * 0.12, 1200 + ringsDown * 700);
          }),
          // Two hearts. The parasite's lub-dub dominates; every ring that dies
          // back gives the bell's own pulse another beat and takes something
          // from the other. Bare, the parasite's heart races.
          fn(({ time, step }) => {
            if (parentDead) return; // its heart stops the instant it dies
            const parasite = 1 - ringsDown * 0.2;
            if (bare) {
              if (step % 4 === 0) heart(time, 0.75, false);
              else if (step % 4 === 2) heart(time, 0.6, true);
            } else if (step % 8 === 0) heart(time, parasite, false);
            else if (step % 8 === 3) heart(time, parasite, true);

            const own = ringsDown >= 3 ? 'P...P...P...P...' : ringsDown === 2 ? 'P...P...P.......' : ringsDown === 1 ? 'P.......P.......' : 'P...............';
            if (own[step] === 'P') pulse(time, 0.5 + ringsDown * 0.12);
          }),
          hits('B.....b...b.....', { B: 0.95, b: 0.6 }, ({ time, chord }, vel) => {
            if (!parentDead) bass(time, chord.bass, vel, SIXTEENTH * 4.5, 360 + ringsDown * 120);
          }),
          fn(({ time, step, chord }) => {
            if (parentDead) return;
            // The sour second thins as the webbing goes.
            if (step === 0) sour(time, chord.sour, BAR * 1.02, bare ? 0.35 : 1 - ringsDown * 0.24);
            if (step === 8 && !bare) sour(time, chord.sour + 12, BAR * 0.5, 0.4 - ringsDown * 0.1);
          }),
          // The photophores come back a layer at a time.
          fn(({ time, step, chord }) => {
            if (ringsDown === 0) return;
            const every = ringsDown >= 3 || bare ? 1 : 2;
            if (step % every !== 0) return;
            const order = [0, 2, 1, 3, 2, 0, 3, 1];
            const accent = step % 4 === 0 ? 1.2 : 0.75;
            arpNote(time, chord.arp[order[(step / every) % order.length]] - (step % 8 >= 4 ? 0 : 12), 0.45 * accent, 0.22);
          }),
          fn(({ time, step }) => {
            if (ringsDown >= 2 && step % 2 === 0) hat(time, step % 4 === 2 ? 0.045 : 0.025, 0.035);
          }),
          fn(({ time, step, barInSection, bar }) => {
            // The song tries, flat, and breaks off.
            if (barInSection % 4 === 2 && step === 4 && !bare) song(time, 66, 10 * SIXTEENTH, 0.8, 1, -38 + ringsDown * 10);
            // Last chance: the bar before the deadline climbs.
            if (bar === STRANDLINE_BARS.deadline - 1 && step === 0) swell(time, 16 * SIXTEENTH, 1.1);
            if (bar === STRANDLINE_BARS.deadline - 1 && step % 2 === 0 && step >= 8) heart(time, 0.6 + step * 0.03, step % 4 === 2);
          }),
        ],
      },
    ],
  });

  function scheduleStep({ position, time, mode }: BeatLevelAudioStep) {
    if (waterFilter && ctx) {
      const target = releaseFrom !== null && position >= releaseFrom ? 16000 : clarityHz(vitality());
      waterFilter.frequency.setTargetAtTime(mode === 'run' ? target : releaseFrom !== null ? 9000 : 2400, time, 0.5);
    }
    if (mode === 'ambient') {
      if (runEnded && releaseFrom !== null) releaseArrangement.schedule(position >= releaseFrom ? position - releaseFrom : position, time);
      else if (runEnded && lostFrom !== null) lostArrangement.schedule(position >= lostFrom ? position - lostFrom : position, time);
      else ambientArrangement.schedule(position, time);
      return;
    }
    // Past the deadline with the parent still dug in: the ending is the lost one.
    if (releaseFrom === null && lostFrom === null && position >= DEADLINE_POSITION) lostFrom = DEADLINE_POSITION;
    if (releaseFrom !== null && position >= releaseFrom) {
      if (position === releaseFrom && trace) trace.record(time, 'section', { section: 'release', bar: position / STEPS });
      releaseArrangement.schedule(position - releaseFrom, time);
      return;
    }
    if (lostFrom !== null && position >= lostFrom) {
      lostArrangement.schedule(position - lostFrom, time);
      return;
    }
    runArrangement.schedule(position, time);
  }

  // ---- player instruments -------------------------------------------------------

  function positionNow(time: number) {
    return score.arrangementPositionAt(time);
  }

  function sectionMix(position: number): SectionMix<StrandlineSection> {
    if (runtime.mode() !== 'run') {
      const section: StrandlineSection = releaseFrom !== null ? 'release' : 'drift';
      return { from: section, to: section, t: 1 };
    }
    return score.sectionMixAt(position);
  }

  function mixedTone(mix: SectionMix<StrandlineSection>, slot: 'lock' | 'kill'): GlassTone {
    const from = PLAYER_VOICES[mix.from][slot];
    const to = PLAYER_VOICES[mix.to][slot];
    return {
      oscillator: mix.t >= 0.5 ? to.oscillator : from.oscillator,
      decay: lerp(from.decay, to.decay, mix.t),
      cutoff: lerp(from.cutoff, to.cutoff, mix.t),
      gain: lerp(from.gain, to.gain, mix.t),
      chirp: lerp(from.chirp, to.chirp, mix.t),
      partial: lerp(from.partial, to.partial, mix.t),
      delay: lerp(from.delay, to.delay, mix.t),
      reverb: lerp(from.reverb, to.reverb, mix.t),
    };
  }

  function killNote(time: number, position: number, chain: number, heavy: boolean) {
    const mix = sectionMix(position);
    const laneSection = mix.t >= 0.5 ? mix.to : mix.from;
    const lead = liveChord(position).lead;
    const midi = lead[KILL_LANES[laneSection][position % KILL_LANE_STEPS]];
    const vel = Math.min(1.5, 1 + chain * 0.12);
    const tone = mixedTone(mix, 'kill');
    playerTone(time, midi, tone, vel, 1);
    // A chain blooms: later kills in a volley ring an octave up as well.
    if (chain >= 2) playerTone(time, midi + 12, { ...tone, gain: tone.gain * 0.35, chirp: 0 }, vel, 1);
    if (heavy) playerTone(time, midi - 12, { ...tone, gain: tone.gain * 0.7, decay: tone.decay * 1.4 }, 1, 1);
    // The parasite itself: a wet pop under the note.
    playerNoise(time, 0.07, 0.07, 900 + chain * 220, 'bandpass');
    playerNoise(time, 0.025, 0.05, 6400, 'highpass');
  }

  /** Every hit on the parent's core is higher, brighter, and nearer the end. */
  function parentHit(time: number, intensity: number) {
    const position = positionNow(time);
    const chord = liveChord(position);
    const tone = PLAYER_VOICES.parent.kill;
    const degree = Math.min(7, Math.round(intensity * 7));
    playerTone(time, chord.lead[degree], { ...tone, gain: tone.gain * (0.9 + intensity * 0.5), cutoff: 2400 + intensity * 3200 }, 1, 1);
    playerTone(time + THIRTYSECOND, chord.lead[degree] + 7, { ...tone, gain: tone.gain * 0.4, decay: 0.2 }, 1, 1);
    heart(time, 0.9, false);
    playerNoise(time, 0.1 + intensity * 0.08, 0.1, 1400 + intensity * 2600, 'bandpass');
  }

  function freedom(time: number) {
    const mix = runtime.mix();
    mix?.duckAt(time, 0.18, 1.6);
    boom(time, 1.25);
    wash(time, BAR * 1.2, 1);
    // The B♭ drops out from under the chord: D major, spread wide.
    const tone = PLAYER_VOICES.release.kill;
    [50, 57, 62, 66, 69, 74, 78, 81, 86].forEach((midi, index) => {
      playerTone(time + 0.08 + index * SIXTEENTH * 0.5, midi, { ...tone, gain: tone.gain * (0.95 - index * 0.05), decay: 1.4 }, 1, 1);
    });
    chime(time + 0.08 + 5 * SIXTEENTH, 90, 1, 3);
    sub(time + 0.02, 26, 1, BAR);
  }

  // ---- event wiring --------------------------------------------------------------

  bus.on('lock', ({ lockCount }) => {
    if (!ctx) return;
    const time = score.quantizePlayerAction(ctx.currentTime);
    const position = positionNow(time);
    const chord = liveChord(position);
    const mix = sectionMix(position);
    const tone = mixedTone(mix, 'lock');
    const midi = chord.lead[Math.min(7, Math.max(0, lockCount - 1))];
    playerTone(time, midi, tone, 0.85 + lockCount * 0.04, 1);
    playerNoise(time, 0.018, 0.02, 5200, 'highpass');
    if (lockCount >= 6) {
      // The sixth lock closes the chord: an octave on top and the root below.
      playerTone(time + THIRTYSECOND, midi + 12, { ...tone, gain: tone.gain * 0.6, decay: tone.decay * 2 }, 1, 1);
      sub(time, chord.bass + 12, 0.5, 0.3);
    }
  });

  bus.on('unlock', () => {
    if (!ctx) return;
    const time = score.nextGridTime(ctx.currentTime, 0.5);
    const position = positionNow(time);
    const tone = mixedTone(sectionMix(position), 'lock');
    playerTone(time, liveChord(position).bass + 24, { ...tone, gain: tone.gain * 0.3, chirp: 0 }, 1, 1);
  });

  bus.on('fire', ({ indexInVolley }) => {
    if (!ctx) return;
    const output = voices.sfxOut();
    if (!output) return;
    const time = score.quantizePlayerAction(ctx.currentTime);
    const position = positionNow(time);
    const chord = liveChord(position);
    const mix = sectionMix(position);
    const from = PLAYER_VOICES[mix.from].fire;
    const to = PLAYER_VOICES[mix.to].fire;
    // A soft downward droplet from the chord, one per shot.
    const midi = chord.arp[(indexInVolley ?? 0) % chord.arp.length] + 12;
    const fall = lerp(from.fall, to.fall, mix.t);
    playerTone(time, midi - fall, {
      oscillator: 'sine',
      decay: 0.09,
      cutoff: lerp(from.cutoff, to.cutoff, mix.t),
      gain: lerp(from.gain, to.gain, mix.t),
      chirp: -fall,
      partial: 0,
      delay: 0.1,
      reverb: 0.12,
    }, 1, 1);
    playerNoise(time, lerp(from.noise, to.noise, mix.t), 0.035, 2600, 'bandpass');
  });

  bus.on('hit', ({ lethal, enemyId, hitPointsRemaining }) => {
    if (lethal || !ctx) return;
    const time = score.nextGridTime(ctx.currentTime, 0.5);
    if (enemyId === parentId) {
      parentHits += 1;
      parentHit(time, Math.min(1, parentHits / 6));
      return;
    }
    // A sac's membrane splitting: a dull knock and a wet tear, tuned to the chord.
    const position = positionNow(time);
    const chord = liveChord(position);
    const tone = mixedTone(sectionMix(position), 'lock');
    playerTone(time, chord.arp[0] - 12, { ...tone, gain: tone.gain * 0.9, decay: 0.16, chirp: 0, cutoff: 900 }, 1, 1);
    playerTone(time + THIRTYSECOND, chord.arp[2], { ...tone, gain: tone.gain * 0.5 }, 1, 1);
    playerNoise(time, 0.08, 0.09, 1500 + hitPointsRemaining * 200, 'bandpass');
  });

  bus.on('stage', ({ enemyId }) => {
    if (!ctx || enemyId !== parentId) return;
    // Half its grip torn away: it shrieks flat and the chord lurches.
    const time = score.nextGridTime(ctx.currentTime, 1);
    const chord = liveChord(positionNow(time));
    song(time, chord.sour + 24, 0.7, 1.1, 5, -30);
    boom(time, 0.7);
    swell(time + 0.1, 0.7, 0.8);
  });

  bus.on('kill', ({ enemyId, indexInVolley }) => {
    if (!ctx) return;
    const kill = score.nextKill(ctx.currentTime, sectionMix(positionNow(ctx.currentTime)).to);
    if (enemyId === parentId) {
      freedom(kill.time);
      return;
    }
    const position = Math.max(0, kill.step - score.arrangementStart);
    killNote(kill.time, position, indexInVolley ?? 0, heavyKinds.has(enemyId));
    heavyKinds.delete(enemyId);
  });

  bus.on('volley', ({ size, kills }) => {
    if (!ctx || size < 4 || kills < size) return;
    // A clean sweep: the strand answers with a rising flourish on the beat.
    const time = score.nextGridTime(ctx.currentTime, 2);
    const position = positionNow(time);
    const chord = liveChord(position);
    const tone = mixedTone(sectionMix(position), 'kill');
    const degrees = size >= 6 ? [0, 2, 4, 5, 7] : [0, 2, 4, 7];
    degrees.forEach((degree, index) => {
      playerTone(time + index * THIRTYSECOND, chord.lead[degree] + 12, { ...tone, gain: tone.gain * (0.5 - index * 0.04), decay: tone.decay * 1.3 }, 1, 1);
    });
    if (size >= 6) {
      // Full bloom: the chord itself swells underneath.
      pad(time, [chord.pad[1] + 12, chord.pad[2] + 12, chord.pad[3] + 12], BAR * 0.9, 1.2, 5000);
      sub(time, chord.bass, 0.7, 0.6);
    }
  });

  bus.on('reject', () => {
    if (!ctx) return;
    // No: the parasite's own interval, dull and close.
    const time = ctx.currentTime;
    const chord = liveChord(positionNow(time));
    const tone: GlassTone = { oscillator: 'triangle', decay: 0.22, cutoff: 700, gain: 0.15, chirp: 0, partial: 0, delay: 0, reverb: 0.15 };
    playerTone(time, chord.bass + 24, tone, 1, 1);
    playerTone(time, chord.bass + 25, tone, 1, 1);
    playerTone(time + 0.11, chord.bass + 18, { ...tone, gain: 0.11 }, 1, 1);
    playerNoise(time, 0.08, 0.07, 420, 'bandpass');
  });

  bus.on('miss', () => {
    if (!ctx) return;
    // It got away: a small flat sigh, well back in the mix.
    const time = ctx.currentTime;
    const chord = liveChord(positionNow(time));
    playerTone(time, chord.lead[1] - 12, { oscillator: 'sine', decay: 0.2, cutoff: 1200, gain: 0.035, chirp: -3, partial: 0, delay: 0.1, reverb: 0.3 }, 1, 1);
  });

  bus.on('playerhit', () => {
    if (!ctx) return;
    const time = ctx.currentTime;
    const chord = liveChord(positionNow(time));
    // A bite: the hull thuds, the sour second flares, and the water closes in.
    sub(time, chord.bass + 12, 1.2, 0.5);
    heart(time, 1.2, false);
    const tone: GlassTone = { oscillator: 'sawtooth', decay: 0.35, cutoff: 1300, gain: 0.07, chirp: 0, partial: 0, delay: 0.1, reverb: 0.3 };
    playerTone(time, chord.sour + 12, tone, 1, 1);
    playerTone(time, chord.sour + 13, tone, 1, 1);
    playerNoise(time, 0.16, 0.16, 700, 'bandpass');
    if (waterFilter) {
      waterFilter.frequency.cancelScheduledValues(time);
      waterFilter.frequency.setValueAtTime(420, time);
      waterFilter.frequency.setTargetAtTime(clarityHz(vitality()), time + 0.12, 0.35);
    }
  });

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'sac') heavyKinds.add(enemyId);
    if (kind === 'parent') {
      parentId = enemyId;
      parentHits = 0;
    }
    if (!ctx || runtime.mode() !== 'run') return;
    const time = score.nextGridTime(ctx.currentTime, 1);
    const position = positionNow(time);
    const chord = liveChord(position);
    if (kind === 'mite') {
      // A clinger waking on its strand: one dry tick from the sour side.
      playerNoise(time, 0.03, 0.03, 3200, 'bandpass');
      bubble(time, chord.sour + 36, 0.35);
    } else if (kind === 'leech') {
      bubble(time, chord.sour + 24, 0.5);
    } else if (kind === 'sac') {
      sour(time, chord.sour + 12, 0.5, 0.8);
    } else if (kind === 'spore') {
      // Spat: a pitched cough.
      playerNoise(time, 0.07, 0.09, 1100, 'bandpass');
      bubble(time, chord.sour + 19, 0.9);
    }
  });

  bus.on('bossphase', ({ phase }) => {
    if (!ctx) return;
    if (phase === 'summoned') {
      const time = score.nextGridTime(ctx.currentTime, 1);
      sour(time, 46, BAR * 0.8, 0.9);
    }
  });

  // ---- the story channel ------------------------------------------------------------

  // The next bar line the scheduler has not already written past.
  const nextBar = (time: number) => Math.ceil((positionNow(time + 0.25) + 1) / STEPS) * STEPS;

  story.on('pump', ({ count }) => {
    if (!ctx) return;
    // The convulsion: a wet heave, then one rising blip per hatchling.
    const time = score.nextGridTime(ctx.currentTime, 0.5);
    const chord = liveChord(positionNow(time));
    heart(time, 1.2, false);
    playerNoise(time, 0.12, 0.2, 380, 'bandpass');
    for (let index = 0; index < count; index += 1) {
      bubble(time + (index + 1) * THIRTYSECOND, chord.sour + 24 + index * 2, 0.9);
    }
  });

  story.on('websegment', ({ remaining }) => {
    if (!ctx) return;
    // A filament snapping: a thin plucked string falling away.
    const time = score.nextGridTime(ctx.currentTime, 0.5);
    const chord = liveChord(positionNow(time));
    playerTone(time, chord.sour + 36 - remaining, { oscillator: 'sawtooth', decay: 0.16, cutoff: 2600, gain: 0.035, chirp: -6, partial: 0, delay: 0.2, reverb: 0.3 }, 1, 1);
  });

  story.on('ringdead', ({ ringsLeft }) => {
    ringsDown = 3 - ringsLeft;
    if (!ctx) return;
    // A ring of webbing dies back: the lattice lets go with a long fall of
    // noise and the clean chord climbs out from under it.
    const time = score.nextGridTime(ctx.currentTime, 2);
    const chord = liveChord(positionNow(time));
    wash(time, BAR * 0.7, 0.55);
    const tone = PLAYER_VOICES.vista.kill;
    [62, 66, 69, 74, 78, 81].slice(0, 3 + ringsDown).forEach((midi, index) => {
      playerTone(time + index * SIXTEENTH * 0.5, midi, { ...tone, gain: tone.gain * 0.5 }, 1, 1);
    });
    sub(time, chord.bass, 0.7, 0.7);
  });

  story.on('bare', () => {
    bare = true;
    if (!ctx) return;
    const time = score.nextGridTime(ctx.currentTime, 2);
    boom(time, 0.8);
    swell(time, BAR * 0.5, 0.8);
    chime(time, 81, 0.9, 1.6);
    chime(time + SIXTEENTH * 2, 86, 0.9, 1.6);
  });

  story.on('flinch', () => {
    if (!ctx) return;
    playerNoise(ctx.currentTime, 0.1, 0.25, 300, 'bandpass');
  });

  story.on('spit', () => {
    if (!ctx) return;
    heart(ctx.currentTime, 0.9, true);
  });

  story.on('cleansed', () => {
    parentDead = true;
    const time = ctx ? ctx.currentTime : 0;
    releaseFrom = nextBar(time);
    score.overrideSection('release');
  });

  story.on('lost', () => {
    if (lostFrom === null) lostFrom = DEADLINE_POSITION;
    if (!ctx) return;
    // It keeps the crown: everything bright is pulled back under.
    wash(ctx.currentTime, BAR, 0.9);
    song(ctx.currentTime + 0.1, 70, BAR * 0.9, 1, 3, -30);
  });

  return runtime;
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}
