import type { EventBus } from '../../events';
import { createBeatLevelAudio, type BeatLevelAudioStep } from '../../engine/audio-kit';
import { createArrangement, fn, hits, oneShot } from '../../engine/arrangement';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { createScore, lerp, type SectionMix } from '../../engine/score';
import {
  createSkyhookVoices,
  installSkyhookAirBed,
  type SkyhookAirBed,
  type SkyhookFireTimbre,
  type SkyhookPlayerTimbre,
} from './audio-voices';
import {
  SKYHOOK_BARS,
  SKYHOOK_BPM,
  SKYHOOK_DURATION,
  SKYHOOK_SCORE_SECTIONS,
  SKYHOOK_STEPS_PER_BAR,
  SKYHOOK_TIME,
  type SkyhookSectionIndex,
} from './timing';

// SKYHOOK score: 128 BPM, 32 bars = 60.0s.
// Scored the way the air behaves as you climb:
//   0–8   Troposphere  — wide, airy, full pad + wind bed + full pulse + shimmering arp
//   8–16  Cloud Break  — lifts through the deck, sheds dense hats/brushes, rises brighter
//  16–20  Mesosphere   — pad and air bed vanish; sparse dry pulse & high glass pings
//  20–28  The Derrick  — vacuum steel-conducted rhythm (mechanical tether strides)
//  28–32  Docking      — barely there -> soft pressurized latch chime -> quiet, docked.

const SIXTEENTH = SKYHOOK_TIME.stepSeconds;
const STEPS_PER_BAR = SKYHOOK_STEPS_PER_BAR;

type Chord = {
  bass: number;
  pad: number[];
  arp: number[];
};

// Lower-altitude wide airy D Dorian / sunlit lift: Dm9 — BbMaj7#11 — C6/9 — Am9
const AIR_CHORDS: Chord[] = [
  { bass: 38, pad: [50, 53, 57, 60, 64], arp: [62, 65, 69, 72] }, // Dm9
  { bass: 34, pad: [46, 50, 53, 57, 64], arp: [62, 65, 69, 74] }, // BbMaj7#11
  { bass: 36, pad: [48, 52, 55, 57, 62], arp: [64, 67, 69, 74] }, // C6/9
  { bass: 33, pad: [45, 48, 52, 55, 59], arp: [64, 67, 71, 76] }, // Am9
];

// High-orbit vacuum / boss tension: Dm(add9) — EbMaj7 — Dm(add9) — A5
const VACUUM_CHORDS: Chord[] = [
  { bass: 38, pad: [50, 57, 64], arp: [62, 69, 74, 76] },         // Dm(add9)
  { bass: 39, pad: [51, 58, 62], arp: [63, 67, 70, 74] },         // EbMaj7
  { bass: 38, pad: [50, 57, 64], arp: [62, 69, 74, 76] },         // Dm(add9)
  { bass: 33, pad: [45, 52, 57], arp: [64, 69, 72, 76] },         // A5
];

// Docking resolution: pure serene Dmaj9
const DOCK_CHORDS: Chord[] = [
  { bass: 38, pad: [50, 57, 64, 66], arp: [62, 66, 69, 76] },     // Dmaj9
];

const KILL_LANES: Record<SkyhookSectionIndex, number[]> = {
  // Troposphere: sweeping ascending wind arches
  0: [
    0, 1, 2, 3, 4, 3, 2, 1,
    2, 3, 4, 5, 6, 5, 4, 3,
    1, 2, 3, 4, 5, 6, 7, 6,
    5, 4, 3, 4, 5, 6, 7, 4,
  ],
  // Cloud break & stratosphere: sunlit upward leaps
  1: [
    2, 4, 3, 5, 4, 6, 5, 7,
    6, 4, 5, 3, 4, 6, 7, 5,
    3, 5, 4, 6, 5, 7, 6, 4,
    5, 6, 7, 6, 5, 4, 6, 7,
  ],
  // Mesosphere: crisp high-orbit telemetry fragments
  2: [
    4, 6, 5, 7, 3, 5, 4, 6,
    7, 5, 6, 4, 5, 3, 4, 2,
    4, 5, 7, 6, 5, 7, 4, 6,
    7, 6, 5, 4, 6, 7, 5, 4,
  ],
  // Boss (The Derrick): stark mechanical climbing intervals
  3: [
    0, 3, 2, 5, 4, 7, 6, 5,
    4, 2, 3, 1, 4, 6, 5, 7,
    6, 4, 5, 3, 4, 2, 3, 0,
    4, 5, 6, 7, 6, 7, 5, 4,
  ],
  // Docking: quiet resolved harmonics
  4: [
    0, 2, 4, 6, 7, 6, 4, 2,
    0, 2, 4, 6, 7, 6, 4, 2,
    0, 2, 4, 6, 7, 6, 4, 2,
    0, 2, 4, 6, 7, 6, 4, 2,
  ],
};

// Player instrument timbres evolve with altitude: wide & reverberant in air -> crisp & dry in vacuum.
const PLAYER_VOICES: Record<
  SkyhookSectionIndex,
  { lock: SkyhookPlayerTimbre; kill: SkyhookPlayerTimbre; fire: SkyhookFireTimbre }
> = {
  0: {
    lock: { oscillator: 'sine', decay: 0.13, cutoff: 3400, gain: 0.105, overtoneGain: 0.35, reverb: 0.28, delay: 0.16 },
    kill: { oscillator: 'triangle', decay: 0.30, cutoff: 3600, gain: 0.135, overtoneGain: 0.48, reverb: 0.36, delay: 0.24 },
    fire: { oscillator: 'triangle', cutoff: 3200, gain: 0.068, fallSemitones: 10, airNoise: 0.036 },
  },
  1: {
    lock: { oscillator: 'sine', decay: 0.11, cutoff: 4200, gain: 0.10, overtoneGain: 0.42, reverb: 0.22, delay: 0.14 },
    kill: { oscillator: 'triangle', decay: 0.25, cutoff: 4400, gain: 0.13, overtoneGain: 0.55, reverb: 0.28, delay: 0.20 },
    fire: { oscillator: 'triangle', cutoff: 3800, gain: 0.065, fallSemitones: 12, airNoise: 0.022 },
  },
  2: {
    lock: { oscillator: 'triangle', decay: 0.085, cutoff: 4800, gain: 0.085, overtoneGain: 0.28, reverb: 0.10, delay: 0.08 },
    kill: { oscillator: 'sine', decay: 0.19, cutoff: 5000, gain: 0.125, overtoneGain: 0.45, reverb: 0.14, delay: 0.10 },
    fire: { oscillator: 'sine', cutoff: 4200, gain: 0.062, fallSemitones: 9, airNoise: 0.008 },
  },
  3: {
    lock: { oscillator: 'triangle', decay: 0.08, cutoff: 3600, gain: 0.082, overtoneGain: 0.25, reverb: 0.06, delay: 0.04 },
    kill: { oscillator: 'triangle', decay: 0.22, cutoff: 3800, gain: 0.125, overtoneGain: 0.38, reverb: 0.08, delay: 0.04 },
    fire: { oscillator: 'square', cutoff: 2600, gain: 0.048, fallSemitones: 7, airNoise: 0.004 },
  },
  4: {
    lock: { oscillator: 'sine', decay: 0.16, cutoff: 3200, gain: 0.075, overtoneGain: 0.25, reverb: 0.24, delay: 0.08 },
    kill: { oscillator: 'sine', decay: 0.32, cutoff: 3600, gain: 0.10, overtoneGain: 0.35, reverb: 0.30, delay: 0.12 },
    fire: { oscillator: 'sine', cutoff: 3000, gain: 0.05, fallSemitones: 7, airNoise: 0 },
  },
};

export function createAudio(bus: EventBus) {
  return createSkyhookAudio(bus).audio;
}

export const traceSkyhookAudio = createAudioTraceHarness({
  level: 'skyhook-7aem',
  bpm: SKYHOOK_BPM,
  stepSeconds: SIXTEENTH,
  defaultSeconds: SKYHOOK_DURATION,
  createAudio: createSkyhookAudio,
});

function createSkyhookAudio(bus: EventBus, trace?: AudioTraceSink) {
  let airBed: SkyhookAirBed | null = null;
  let derrickId = -1;
  let derrickKilled = false;
  let derrickHits = 0;

  const score = createScore<Chord, SkyhookSectionIndex>({
    bpm: SKYHOOK_BPM,
    stepsPerBar: STEPS_PER_BAR,
    chords: AIR_CHORDS,
    barsPerChord: 2,
    alternateChordSets: [
      { fromBar: SKYHOOK_BARS.mesosphere, toBar: SKYHOOK_BARS.docking, chords: VACUUM_CHORDS, barsPerChord: 2 },
      { fromBar: SKYHOOK_BARS.docking, chords: DOCK_CHORDS, barsPerChord: 4 },
    ],
    sections: SKYHOOK_SCORE_SECTIONS,
    killLanes: KILL_LANES,
  });

  const runtime = createBeatLevelAudio({
    bus,
    trace,
    stepSeconds: SIXTEENTH,
    volumeScale: 0.85,
    score,
    runAlignment: 'step',
    beatNumber: 'position',
    onBeforeBeat({ step, bar, time, mode }) {
      if (mode === 'run' && step === 0) runArrangement.recordSectionStart(time, bar);
    },
    mix: {
      compressor: { threshold: -16, ratio: 4, attack: 0.005, release: 0.22 },
      delay: { time: SIXTEENTH * 3, feedback: 0.28, dampHz: 2600 },
      reverb: { seconds: 2.6, decay: 2.5, level: 0.48 },
      noiseSeconds: 2.5,
    },
    onPostBuild(context, mix) {
      airBed = installSkyhookAirBed(context, mix);
      airBed.setAirDensity(context.currentTime, 0.72);
    },
    onStep: scheduleStep,
    onRunStart() {
      derrickId = -1;
      derrickKilled = false;
      derrickHits = 0;
      const ctx = runtime.context();
      if (ctx) airBed?.setAirDensity(ctx.currentTime, 0.95);
    },
    onRunEnd() {
      const ctx = runtime.context();
      if (ctx) {
        airBed?.setAirDensity(ctx.currentTime, 0);
        voices.dockChime(ctx.currentTime + 0.08, [62, 69, 74, 78], 0.65);
      }
    },
    onDispose() {
      airBed?.dispose();
      airBed = null;
    },
  });

  const voices = createSkyhookVoices({
    trace,
    context: () => runtime.context(),
    mix: () => runtime.mix(),
  });

  // ---- patterns (every pattern is an exact multiple of 16 steps) ------------

  const padTwoBars = 'P...............................'; // 32 steps
  const bassPulse  = 'B...b...B...b...';                 // 16 steps
  const bassSparse = 'B.......b.......';                 // 16 steps
  const kickFull   = 'K...K...K...K...';                 // 16 steps
  const kickLift   = 'K.....K.K.......';                 // 16 steps
  const kickThin   = 'K.......k.......';                 // 16 steps
  const kickBoss   = 'K.......K.......';                 // 16 steps (Derrick climbing strides!)
  const snareAir   = '....S.......S...';                 // 16 steps
  const snareRim   = '....s.......s...';                 // 16 steps
  const hatWind    = 'h.h.H.h.h.h.H.o.';                 // 16 steps
  const hatLight   = '..h...h...h...h.';                 // 16 steps
  const arpAir     = 'A.a.A.a.A.a.A.a.';                 // 16 steps
  const arpHigh    = 'A...a...A...a...';                 // 16 steps
  const arpSparse  = 'A...........a...';                 // 16 steps

  const ambientArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS_PER_BAR,
    chordAt(position) {
      const barIndex = Math.floor(position / STEPS_PER_BAR);
      return AIR_CHORDS[Math.floor(barIndex / 2) % AIR_CHORDS.length];
    },
    sections: [
      {
        name: 'ambient',
        fromBar: 0,
        tracks: [
          hits(padTwoBars, { P: 0.72 }, ({ time, chord }, v) => {
            voices.pad(time, chord.pad, 32 * SIXTEENTH * 1.05, v, 0.85);
          }),
          hits(arpHigh, { A: 0.42, a: 0.28 }, ({ time, step, chord }, v) => {
            const note = chord.arp[Math.floor(step / 4) % chord.arp.length];
            voices.arp(time, note, v, 0.34, 2400);
          }),
        ],
      },
    ],
  });

  const runArrangement = createArrangement<Chord>({
    stepsPerBar: STEPS_PER_BAR,
    chordAt: score.chordAt,
    trace,
    emitSections: true,
    sections: [
      // Section 0: TROPOSPHERE (Bars 0–8) — Wide, airy, full atmospheric pulse.
      {
        name: 'troposphere',
        fromBar: SKYHOOK_BARS.troposphere,
        tracks: [
          fn(({ time, bar, step }) => {
            if (step === 0) airBed?.setAirDensity(time, 0.95 - (bar / 8) * 0.15, 0.18);
          }),
          hits(padTwoBars, { P: 0.95 }, ({ time, chord }, v) => {
            voices.pad(time, chord.pad, 32 * SIXTEENTH * 1.08, v, 1.0);
          }),
          hits(bassPulse, { B: 0.92, b: 0.62 }, ({ time, chord }, v) => {
            voices.bass(time, chord.bass, SIXTEENTH * 3.2, v, 0.9);
          }),
          hits(kickFull, { K: 0.92 }, ({ time }, v) => voices.kick(time, v, 0.15)),
          hits(snareAir, { S: 0.82 }, ({ time }, v) => voices.snare(time, v, 0.92)),
          hits(hatWind, { h: 0.55, H: 0.82, o: 0.9 }, ({ time }, v, sym) => {
            voices.hat(time, v, sym === 'o', 0.95);
          }),
          hits(arpAir, { A: 0.78, a: 0.5 }, ({ time, step, chord }, v) => {
            const note = chord.arp[Math.floor(step / 2) % chord.arp.length];
            voices.arp(time, note, v, 0.30, 3200);
          }),
        ],
      },

      // Section 1a: CLOUD BREAK (Bars 8–10) — Punching through the deck: kick drops out,
      // wind surges, wide sunlit pad blooms!
      {
        name: 'cloud-break',
        fromBar: SKYHOOK_BARS.cloudBreak,
        tracks: [
          fn(({ time, barInSection, step }) => {
            if (step === 0) airBed?.setAirDensity(time, barInSection === 0 ? 0.85 : 0.52, barInSection === 0 ? 0.8 : 0.2);
          }),
          hits(padTwoBars, { P: 1.0 }, ({ time, chord }, v) => {
            voices.pad(time, chord.pad.map((n) => n + 12), 32 * SIXTEENTH * 1.08, v * 0.82, 0.68);
          }),
          hits(arpHigh, { A: 0.82, a: 0.58 }, ({ time, step, chord }, v) => {
            const note = chord.arp[Math.floor(step / 4) % chord.arp.length] + 12;
            voices.arp(time, note, v, 0.36, 4400);
          }),
          oneShot(1, 12, ({ time }) => voices.kick(time, 0.7, 0.45)),
          oneShot(1, 14, ({ time }) => voices.kick(time, 0.85, 0.5)),
        ],
      },

      // Section 1b: STRATOSPHERE (Bars 10–16) — Sunlit blue -> indigo: layers visibly & audibly thin!
      // Wind-shaker & brushed snare shed; pad thinner & brighter; crisp dry pulse.
      {
        name: 'stratosphere',
        fromBar: SKYHOOK_BARS.stratosphere,
        tracks: [
          fn(({ time, barInSection, step }) => {
            if (step === 0) {
              const air = Math.max(0.05, 0.45 - (barInSection / 6) * 0.4);
              airBed?.setAirDensity(time, air, 0);
            }
          }),
          hits(padTwoBars, { P: 0.56 }, ({ time, barInSection, chord }, v) => {
            const airiness = Math.max(0.2, 0.62 - barInSection * 0.08);
            voices.pad(time, chord.pad.slice(1), 32 * SIXTEENTH * 1.02, v * airiness, airiness);
          }),
          hits(bassSparse, { B: 0.74, b: 0.46 }, ({ time, chord }, v) => {
            voices.bass(time, chord.bass, SIXTEENTH * 2.4, v, 0.45);
          }),
          hits(kickLift, { K: 0.84 }, ({ time }, v) => voices.kick(time, v, 0.55)),
          hits(snareRim, { s: 0.58 }, ({ time }, v) => voices.snare(time, v, 0.25)),
          hits(hatLight, { h: 0.42 }, ({ time }, v) => voices.hat(time, v, false, 0.35)),
          hits(arpHigh, { A: 0.65, a: 0.42 }, ({ time, step, chord }, v) => {
            const note = chord.arp[Math.floor(step / 4) % chord.arp.length] + 12;
            voices.arp(time, note, v, 0.24, 4800);
          }),
        ],
      },

      // Section 2: MESOSPHERE / BLACK SPACE (Bars 16–20) — Pad & air bed GONE.
      // Only a dry tight pulse and sparse crystalline orbital pings remain.
      {
        name: 'mesosphere',
        fromBar: SKYHOOK_BARS.mesosphere,
        tracks: [
          fn(({ time, step }) => {
            if (step === 0) airBed?.setAirDensity(time, 0);
          }),
          hits(bassSparse, { B: 0.55, b: 0.34 }, ({ time, chord }, v) => {
            voices.bass(time, chord.bass, SIXTEENTH * 1.6, v, 0.15);
          }),
          hits(kickThin, { K: 0.72, k: 0.45 }, ({ time }, v) => voices.kick(time, v, 0.82)),
          hits(arpSparse, { A: 0.52, a: 0.32 }, ({ time, step, chord }, v) => {
            const note = chord.arp[Math.floor(step / 4) % chord.arp.length] + 12;
            voices.arp(time, note, v, 0.22, 5200);
          }),
        ],
      },

      // Section 3: BOSS — THE DERRICK (Bars 20–28) — Vacuum steel-conducted rhythm!
      // Once The Derrick dies early, mechanical thumps cease and the sky goes serene.
      {
        name: 'boss',
        fromBar: SKYHOOK_BARS.boss,
        tracks: [
          fn(({ time, step }) => {
            if (step === 0) airBed?.setAirDensity(time, 0);
          }),
          hits(kickBoss, { K: 0.82 }, ({ time }, v) => {
            if (!derrickKilled) voices.kick(time, v, 0.95);
          }),
          hits('........T.......', { T: 0.72 }, ({ time, chord }, v) => {
            if (!derrickKilled) voices.tetherClang(time, chord.bass + 12, v);
          }),
          hits('A...............', { A: 0.38 }, ({ time, chord }, v) => {
            voices.arp(time, chord.arp[0] + 12, v, 0.35, 4200);
          }),
        ],
      },

      // Section 4: ORBITAL DOCKING (Bars 28–32) — Barely there -> soft dock chime -> quiet.
      {
        name: 'docking',
        fromBar: SKYHOOK_BARS.docking,
        tracks: [
          fn(({ time, step }) => {
            if (step === 0) airBed?.setAirDensity(time, 0);
          }),
          oneShot(0, 0, ({ time, chord }) => {
            voices.dockChime(time, [chord.arp[0], chord.arp[2]], 0.55);
          }),
          oneShot(2, 0, ({ time, chord }) => {
            voices.dockChime(time, [chord.arp[1], chord.arp[3]], 0.45);
          }),
          oneShot(3, 4, ({ time }) => {
            // Soft pressurized docking latch lock
            voices.dockChime(time, [62, 69, 76], 0.4);
          }),
        ],
      },
    ],
  });

  function scheduleStep({ index, time, mode }: BeatLevelAudioStep) {
    if (mode === 'ambient') {
      ambientArrangement.schedule(index, time);
      return;
    }
    const position = index - score.arrangementStart;
    if (position < 0) return;
    runArrangement.schedule(position, time);
  }

  function blendPlayerTimbre(
    mix: SectionMix<SkyhookSectionIndex>,
    pick: (index: SkyhookSectionIndex) => SkyhookPlayerTimbre,
  ): SkyhookPlayerTimbre {
    const a = pick(mix.from);
    const b = pick(mix.to);
    const t = mix.t;
    return {
      oscillator: t < 0.5 ? a.oscillator : b.oscillator,
      decay: lerp(a.decay, b.decay, t),
      cutoff: lerp(a.cutoff, b.cutoff, t),
      gain: lerp(a.gain, b.gain, t),
      overtoneGain: lerp(a.overtoneGain, b.overtoneGain, t),
      reverb: lerp(a.reverb, b.reverb, t),
      delay: lerp(a.delay, b.delay, t),
    };
  }

  function blendFireTimbre(mix: SectionMix<SkyhookSectionIndex>): SkyhookFireTimbre {
    const a = PLAYER_VOICES[mix.from].fire;
    const b = PLAYER_VOICES[mix.to].fire;
    const t = mix.t;
    return {
      oscillator: t < 0.5 ? a.oscillator : b.oscillator,
      cutoff: lerp(a.cutoff, b.cutoff, t),
      gain: lerp(a.gain, b.gain, t),
      fallSemitones: lerp(a.fallSemitones, b.fallSemitones, t),
      airNoise: lerp(a.airNoise, b.airNoise, t),
    };
  }

  // ---- Gameplay event audio wiring (quantized to live transport & harmony) ----

  bus.on('spawn', ({ enemyId, kind }) => {
    if (kind === 'derrick') {
      derrickId = enemyId;
      derrickHits = 0;
      const ctx = runtime.context();
      if (ctx) {
        const at = score.nextGridTime(ctx.currentTime, 1);
        voices.tetherClang(at, 38, 1.0);
      }
    }
  });

  bus.on('lock', ({ lockCount }) => {
    const ctx = runtime.context();
    if (!ctx) return;
    const at = score.quantizePlayerAction(ctx.currentTime);
    const pos = score.arrangementPositionAt(at);
    const lead = score.leadSetAt(pos);
    const midi = lead[Math.min(lead.length - 1, Math.max(0, lockCount - 1))] ?? 69;
    const spec = blendPlayerTimbre(score.sectionMixAt(pos), (s) => PLAYER_VOICES[s].lock);
    const boost = lockCount >= 6 ? 1.25 : 0.92 + lockCount * 0.05;
    voices.playerNote(at, midi, spec, boost);
  });

  bus.on('fire', ({ volleySize, indexInVolley }) => {
    const ctx = runtime.context();
    if (!ctx) return;
    const at = score.quantizePlayerAction(ctx.currentTime);
    const pos = score.arrangementPositionAt(at);
    const lead = score.leadSetAt(pos);
    const degree = (indexInVolley ?? 0) % lead.length;
    const midi = lead[degree] ?? 69;
    const spec = blendFireTimbre(score.sectionMixAt(pos));
    voices.playerFire(at, midi, spec, 0.85 + Math.min(6, volleySize) * 0.04);

    // Full 6-lock volley release gets an unmistakable consonant fifth/octave chord chime!
    if (volleySize >= 6 && (indexInVolley ?? 0) === 0) {
      const chordSpec = blendPlayerTimbre(score.sectionMixAt(pos), (s) => PLAYER_VOICES[s].lock);
      voices.playerNote(at, lead[0] ?? 62, chordSpec, 0.95);
      voices.playerNote(at + 0.025, lead[4] ?? 74, chordSpec, 0.85);
    }
  });

  bus.on('hit', ({ enemyId, lethal }) => {
    const ctx = runtime.context();
    if (!ctx || lethal) return;
    const at = score.quantizePlayerAction(ctx.currentTime);
    const pos = score.arrangementPositionAt(at);
    const lead = score.leadSetAt(pos);
    if (enemyId === derrickId) {
      derrickHits += 1;
      const progress = Math.min(1, derrickHits / 11);
      const midi = (lead[Math.min(lead.length - 1, Math.floor(progress * 6))] ?? 62) - 12;
      voices.bossImpact(at, midi, progress);
    } else {
      const spec = blendPlayerTimbre(score.sectionMixAt(pos), (s) => PLAYER_VOICES[s].lock);
      voices.playerNote(at, (lead[1] ?? 65) - 12, spec, 0.78);
    }
  });

  bus.on('stage', ({ enemyId }) => {
    const ctx = runtime.context();
    if (!ctx) return;
    const at = score.nextGridTime(ctx.currentTime, 1);
    voices.tetherClang(at, enemyId === derrickId ? 45 : 50, enemyId === derrickId ? 1.15 : 0.7);
  });

  bus.on('kill', ({ enemyId }) => {
    const ctx = runtime.context();
    if (!ctx) return;
    if (enemyId === derrickId) {
      derrickKilled = true;
      const at = score.nextGridTime(ctx.currentTime, 1);
      voices.bossFinale(at);
      return;
    }
    const lane = score.nextKill(ctx.currentTime);
    const pos = score.arrangementPositionAt(lane.time);
    const spec = blendPlayerTimbre(score.sectionMixAt(pos), (s) => PLAYER_VOICES[s].kill);
    voices.playerNote(lane.time, lane.midi, spec, 1.0);
  });

  bus.on('reject', () => {
    const ctx = runtime.context();
    if (!ctx) return;
    voices.rejectBeep(ctx.currentTime);
  });

  bus.on('playerhit', ({ damage }) => {
    const ctx = runtime.context();
    if (!ctx) return;
    voices.hullImpact(ctx.currentTime, damage >= 2);
  });

  return {
    audio: runtime.audio,
    traceRun: runtime.traceRun,
  };
}
