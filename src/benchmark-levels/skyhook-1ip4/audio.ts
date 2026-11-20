import { createArrangement, fn, hits, oneShot } from '../../engine/arrangement';
import { createBeatLevelAudio } from '../../engine/audio-kit';
import { createAudioTraceHarness, type AudioTraceSink } from '../../engine/audio-trace';
import { createScore } from '../../engine/score';
import type { EventBus } from '../../events';
import { createInstruments, createStereoBed } from './audio-voices';
import { BARS, BPM, DURATION, TIME, TOTAL_GRIP } from './timing';

const CHORDS = [
  { bass: 38, pad: [50, 57, 60, 64], arp: [62, 65, 69, 72, 76] },
  { bass: 34, pad: [46, 53, 57, 60], arp: [58, 62, 65, 69, 72] },
  { bass: 41, pad: [48, 53, 55, 60], arp: [60, 65, 67, 69, 72] },
  { bass: 36, pad: [48, 50, 55, 58], arp: [60, 62, 65, 67, 70] },
];
type Chord = typeof CHORDS[number];
const DOCK_CHORD: Chord = { bass: 38, pad: [50, 57, 62, 64], arp: [62, 66, 69, 73, 76] };

const SECTIONS = [
  { index: 'weather', fromBar: BARS.weather },
  { index: 'breakout', fromBar: BARS.breakout, crossfadeBars: 1 },
  { index: 'rarefied', fromBar: BARS.rarefied, crossfadeBars: 2 },
  { index: 'orbit', fromBar: BARS.orbit },
  { index: 'contact', fromBar: BARS.contact },
  { index: 'approach', fromBar: BARS.approach, crossfadeBars: .5 },
] as const;
type Section = typeof SECTIONS[number]['index'];
const KILL_LANES: Record<Section, number[]> = {
  weather: [0, 1, 2, 4, 5, 7, 4, 3, 0, 2, 3, 5, 7, 8, 5, 2],
  breakout: [2, 4, 5, 7, 8, 9, 7, 5, 4, 5, 6, 8, 7, 5, 4, 2],
  rarefied: [2, 4, 6, 5, 7, 9, 8, 7, 2, 4, 6, 5, 4, 2, 1, 0],
  orbit: [4, 5, 7, 8, 7, 6, 4, 2],
  contact: [1, 2, 3, 5, 4, 6, 7, 8, 2, 3, 4, 6, 5, 7, 8, 9],
  approach: [4, 2, 1, 0],
};

function makeAudio(bus: EventBus, trace?: AudioTraceSink) {
  const score = createScore({
    bpm: BPM,
    stepsPerBar: TIME.stepsPerBar,
    chords: CHORDS,
    barsPerChord: 2,
    alternateChordSets: [{
      fromBar: BARS.contact, toBar: BARS.approach,
      chords: [CHORDS[0], { bass: 37, pad: [49, 56, 58, 64], arp: [61, 64, 68, 70, 73] }], barsPerChord: 1,
    }, { fromBar: BARS.approach, chords: [DOCK_CHORD] }],
    sections: SECTIONS,
    killLanes: KILL_LANES,
  });
  let stereo: ReturnType<typeof createStereoBed> | undefined;
  let hasRun = false;
  let boss = -1;
  let bossDown = false;
  let lastVolley = -1;

  const runtime = createBeatLevelAudio({
    bus, trace, score,
    stepSeconds: TIME.stepSeconds,
    stepsPerBar: TIME.stepsPerBar,
    beatNumber: 'position',
    scheduleAhead: .12,
    volumeScale: .87,
    mix: {
      compressor: { threshold: -13, knee: 12, ratio: 3.5, attack: .009, release: .24 },
      reverb: { seconds: 2.45, decay: 2.85, level: .31 },
      delay: { time: TIME.stepSeconds * 3, feedback: .24, dampHz: 2250, sendGain: .72 },
      noiseSeconds: 3,
    },
    onPostBuild(context, mix) { stereo = createStereoBed(context, mix.duck); },
    onBeforeBeat({ step, bar, time, mode }) {
      if (step === 0 && mode === 'run') arrangement.recordSectionStart(time, bar);
    },
    onStep({ position, time, mode, step }) {
      if (mode === 'run') arrangement.schedule(position, time);
      else if (!hasRun && step === 0) {
        const chord = CHORDS[Math.floor(position / 32) % CHORDS.length];
        instruments.airChord(time, chord.pad.slice(0, 3), 2.16, .014, .2);
        instruments.wind(time + .11, 2.45, .049, 260, 980, position % 32 === 0 ? -1 : 1);
      }
    },
    onRunStart() {
      hasRun = true;
      boss = -1;
      bossDown = false;
      lastVolley = -1;
    },
  });
  const instruments = createInstruments(runtime, () => stereo, trace);
  const { wind, airChord, feltKey, pressure, tread, ping, motor, grit } = instruments;

  const arrangement = createArrangement<Chord>({
    stepsPerBar: TIME.stepsPerBar,
    chordAt: score.chordAt,
    emitSections: true,
    trace,
    sections: [
      { name: 'In weather', fromBar: BARS.weather, tracks: [
        fn(({ time, step, barInSection, chord }) => {
          if (step === 0) wind(time, 2.65, .118, 330, 1590, barInSection % 2 ? -1 : 1);
          if (step === 6) wind(time, 2.28, .071, 415, 1550, barInSection % 2 ? 1 : -1);
          if (step === 0 && barInSection % 2 === 0) airChord(time, chord.pad, 4.10, .040, .48);
          if (step === 0 || step === 10) pressure(time, chord.bass + (step === 10 ? 7 : 0), step === 0 ? .083 : .051);
        }),
        hits('F.....f.....f...', { F: .044, f: .023 },
          ({ time, chord, step, bar }, gain) => feltKey(time, chord.pad[(step + bar) % chord.pad.length] + 7, gain, step < 7 ? -1 : 1)),
        hits('K.........k...k.', { K: .142, k: .062 }, ({ time, chord }, gain) => tread(time, chord.bass, gain)),
        oneShot(6, 4, ({ time }) => wind(time, 2.05, .155, 610, 3300, -1)),
        oneShot(6, 8, ({ time }) => wind(time, 1.57, .131, 570, 2550, 1)),
      ] },
      { name: 'Cloud break', fromBar: BARS.breakout, tracks: [
        oneShot(0, 0, ({ time, chord }) => {
          airChord(time, [chord.pad[0] - 12, ...chord.pad], 3.55, .070, .83);
          tread(time, chord.bass - 5, .187);
        }),
        fn(({ time, barInSection, step, chord }) => {
          if (step === 0 && barInSection % 2 === 1) airChord(time, chord.pad, 3.89, .035, .64);
          if (step === 3 && barInSection < 4) wind(time, 2.33, .083 - barInSection * .012, 390, 2040, barInSection % 2 ? -1 : 1);
        }),
        hits('F..f..f.F.....f.', { F: .060, f: .033 }, ({ time, chord, step, bar }, gain) => {
          const midi = chord.pad[(Math.floor(step / 3) + bar) % chord.pad.length];
          feltKey(time, midi + (step === 0 ? 12 : 7), gain, step % 2 === 0 ? -1 : 1);
        }),
        hits('P.......p...p...', { P: .083, p: .046 }, ({ time, chord, step }, gain) => pressure(time, chord.bass + (step === 12 ? 12 : 0), gain)),
      ] },
      { name: 'Thin air', fromBar: BARS.rarefied, tracks: [
        fn(({ time, step, barInSection, chord }) => {
          const gain = 1 - barInSection * .17;
          if (step === 0) airChord(time, chord.pad.slice(1, 3), 2.45, .031 * gain, .33);
          if (step === 0 || step === 7) feltKey(time, chord.pad[step === 0 ? 0 : 2] + 12, .060 * gain, step === 0 ? -1 : 1);
          if (step === 10 && barInSection < 2) pressure(time, chord.bass + 7, .035);
        }),
      ] },
      { name: 'Orbital drift', fromBar: BARS.orbit, tracks: [
        oneShot(0, 0, ({ time, chord }) => feltKey(time, chord.pad[2] + 12, .049, -1)),
        oneShot(1, 11, ({ time, chord }) => feltKey(time, chord.pad[1] + 12, .029, 1)),
      ] },
      { name: 'Cable contact', fromBar: BARS.contact, tracks: [
        fn(({ time, step, barInSection, chord }) => {
          if (bossDown) return;
          if (step === 0 || step === 10) tread(time, chord.bass - 5, .052 + barInSection * .011);
          if (step === 0 && barInSection % 2 === 0) airChord(time, chord.pad.slice(0, 2), 2.85, .028, .14);
          if (step === 14 && barInSection > 1) pressure(time, chord.bass + 7, .039);
        }),
        oneShot(0, 0, ({ time, chord }) => {
          pressure(time, chord.bass - 7, .13);
          feltKey(time + .25, chord.pad[0] + 12, .065, -1);
        }),
      ] },
      { name: 'Capture corridor', fromBar: BARS.approach, toBar: BARS.end, tracks: [
        oneShot(0, 2, ({ time }) => { if (bossDown || trace) feltKey(time, 57, .044, -1); }),
        oneShot(1, 0, ({ time }) => { if (bossDown || trace) feltKey(time, 64, .041, 1); }),
        oneShot(2, 0, ({ time }) => { if (bossDown || trace) {
          feltKey(time, 62, .033, -1);
          feltKey(time + .24, 69, .020, 1);
        } }),
      ] },
    ],
  });

  function action(callback: (time: number, position: number, lead: readonly number[]) => void) {
    const context = runtime.context();
    if (!context) return;
    const time = score.quantizePlayerAction(context.currentTime + .009);
    const position = score.arrangementPositionAt(time);
    callback(time, position, score.leadSetAt(position));
  }

  const subscriptions = [
    bus.on('spawn', ({ enemyId, kind }) => {
      if (kind === 'grapnel') boss = enemyId;
      if (kind === 'grapnel' || kind === 'slug') action((time, _position, lead) => {
        if (kind === 'grapnel') motor(time, 'grapnel contact', lead[0] - 24, .158, .67, .82);
        else grit(time, 'slug launch', .11, 2050, .18);
      });
    }),
    bus.on('lock', ({ lockCount }) => action((time, position, lead) => {
      const aboveClouds = score.barAt(position) >= BARS.rarefied;
      ping(time, 'lock pin', lead[Math.min(lockCount - 1, 8)] + (lockCount < 3 ? 12 : 0), .082 + lockCount * .008, aboveClouds ? .17 : .48, .105);
      if (lockCount === 6) ping(time + .031, 'six pins', lead[9], .091, .45, .28);
    })),
    bus.on('unlock', ({ lockCount }) => {
      if (lockCount > 0) action((time, _position, lead) => ping(time, 'undo', lead[0] - 12, .039, .2, .072));
    }),
    bus.on('fire', ({ indexInVolley, volleyId, volleySize }) => action((time, _position, lead) => {
      const full = volleySize === 6;
      const first = volleyId === undefined ? indexInVolley === undefined : lastVolley !== volleyId;
      if (volleyId !== undefined) lastVolley = volleyId;
      motor(time, 'shot relay', lead[(indexInVolley ?? 0) % 5] - 12, full ? .097 : .089, .46, .126);
      if (first) {
        grit(time, 'shot transient', full ? .17 : .109, full ? 1930 : 2480, full ? .137 : .075);
        if (full) runtime.mix()?.duckAt(time, .63, .40);
      }
    })),
    bus.on('hit', ({ enemyId, hitPointsRemaining, lethal, letter }) => {
      if (letter || lethal) return;
      action((time, _position, lead) => {
        if (enemyId === boss) {
          const drive = (TOTAL_GRIP - hitPointsRemaining) / TOTAL_GRIP;
          motor(time, 'loaded grapple', lead[Math.min(8, Math.floor(drive * 9))] - 12, .082 + drive * .099, 1.1 + drive * .64, .22 + drive * .25);
          grit(time, 'tearing metal', .065 + drive * .041, 1320 + drive * 945, .13);
        } else ping(time, 'armor chip', lead[2], .080, .85, .145);
      });
    }),
    bus.on('stage', ({ enemyId }) => {
      if (enemyId !== boss) return;
      action((time, _position, lead) => {
        motor(time, 'grip fracture', lead[0] - 24, .21, .53, .48);
        grit(time, 'grip fracture', .17, 1250, .36);
        runtime.mix()?.duckAt(time, .63, .72);
      });
    }),
    bus.on('kill', ({ enemyId, letter }) => action((time, position, lead) => {
      if (letter) {
        ping(time, 'tile release', lead[4], .075, .36, .15);
        return;
      }
      const note = score.nextKill(time);
      const bite = score.barAt(position) >= BARS.rarefied ? .28 : .63;
      ping(note.time, 'intercept melody', note.midi, .128, bite, .30);
      if (enemyId === boss) {
        bossDown = true;
        runtime.mix()?.duckAt(time, .22, 2.9);
        motor(time, 'grapple released', lead[0] - 24, .235, .40, .98);
        grit(time, 'drive rupture', .231, 740, .56);
        [lead[4], lead[2], lead[0], lead[0] - 12].forEach((midi, index) => {
          ping(note.time + TIME.stepSeconds * (index * 2 + 2), 'terminal cadence', midi, .128 - index * .017, .33, .63);
        });
      }
    })),
    bus.on('miss', ({ letter }) => {
      if (!letter) action((time, _position, lead) => motor(time, 'slip', lead[0] - 12, .038, .61, .175));
    }),
    bus.on('reject', () => action((time, _position, lead) => {
      motor(time, 'interlock reject', lead[0], .113, .63, .18);
      motor(time + .095, 'interlock reject', lead[0] - 12, .101, .60, .17);
    })),
    bus.on('playerhit', () => action((time, _position, lead) => {
      runtime.mix()?.duckAt(time, .47, .68);
      grit(time, 'panel impact', .24, 610, .38);
      motor(time, 'hull alarm', lead[2] - 12, .17, .69, .39);
    })),
  ];
  const audio = {
    ...runtime.audio,
    dispose() {
      subscriptions.forEach((off) => off());
      stereo = undefined;
      runtime.audio.dispose();
    },
  };
  return { ...runtime, audio };
}

export const createAudio = (bus: EventBus) => makeAudio(bus).audio;
export const traceSkyhookAudio = createAudioTraceHarness({
  level: 'skyhook-1ip4', bpm: BPM, stepSeconds: TIME.stepSeconds, defaultSeconds: DURATION, createAudio: makeAudio,
});
