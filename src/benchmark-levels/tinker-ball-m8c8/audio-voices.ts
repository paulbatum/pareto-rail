import {
  defineInstruments,
  type MixBus,
} from '../../engine/audio-kit';
import { noiseHit as noiseHitSpec, voice } from '../../engine/audio-voices';
import type { AudioTraceSink } from '../../engine/audio-trace';

export type TinkerVoiceEnvironment = {
  trace?: AudioTraceSink;
  context(): AudioContext | null;
  mix(): MixBus | null;
};

export function createTinkerVoices(environment: TinkerVoiceEnvironment) {
  const musicDestination = () => environment.mix()?.music ?? environment.mix()?.master ?? null;
  const sfxDestination = () => environment.mix()?.sfx ?? environment.mix()?.master ?? null;
  const noiseHitVoice = noiseHitSpec({ filterType: 'bandpass', frequency: 1800, velocity: 1, decay: 0.06 });

  function noiseBurst(
    time: number,
    vel: number,
    decay: number,
    filterType: BiquadFilterType,
    frequency: number,
    destination: AudioNode,
  ) {
    const context = environment.context();
    const noiseBuffer = environment.mix()?.noiseBuffer;
    if (!context || !noiseBuffer) return;
    noiseHitVoice.play({
      context,
      buffer: noiseBuffer,
      time,
      velocity: vel,
      decay,
      filterType,
      frequency,
      destination,
      loopStart: 0.1,
      offset: (time * 1.37) % 1.2,
    });
  }

  // Tight bouncy pop kick
  const kickTone = voice<{ vel: number }>({
    oscillators: [{ type: 'sine' }],
    duration: 0.14,
    stopPadding: 0.03,
    frequencyAutomation: (time) => [{ type: 'exponentialRamp', value: 48, time: time + 0.085 }],
    gainAutomation: (time, _gain, { vel }) => [
      { type: 'set', value: 0.42 * vel, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.14 },
    ],
  });

  // Bouncy rubbery pop synth bass (warm triangle + plucked sawtooth)
  const bassTone = voice<{ vel: number; dur: number }>({
    oscillators: [
      { type: 'sawtooth', gain: 0.7 },
      { type: 'triangle', gain: 0.55 },
    ],
    duration: ({ dur }) => dur,
    stopPadding: 0.03,
    filter: {
      type: 'lowpass',
      Q: 4.5,
      frequencyAutomation: (time, { vel, dur }) => [
        { type: 'set', value: 380 + vel * 1250, time },
        { type: 'exponentialRamp', value: 220, time: time + Math.min(0.18, dur) },
      ],
    },
    gainAutomation: (time, gain, { vel, dur }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.23 * vel * gain, time: time + 0.008 },
      { type: 'exponentialRamp', value: 0.001, time: time + dur },
    ],
  });

  // Clipped reed-organ stab (quirky detuned square + saw through bright reedy filter)
  const reedTone = voice<{ vel: number; dur: number }>({
    oscillators: [
      { type: 'square', gain: 0.52, detune: -5 },
      { type: 'sawtooth', gain: 0.48, detune: 6 },
    ],
    duration: ({ dur }) => dur,
    stopPadding: 0.02,
    filter: {
      type: 'bandpass',
      Q: 1.8,
      frequency: 1750,
    },
    gainAutomation: (time, gain, { vel, dur }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.085 * vel * gain, time: time + 0.006 },
      { type: 'set', value: 0.072 * vel * gain, time: time + Math.max(0.02, dur - 0.022) },
      { type: 'exponentialRamp', value: 0.001, time: time + dur },
    ],
  });

  // Bell-like workshop mallet (celesta / glockenspiel / marimba overtone blend)
  const malletTone = voice<{ vel: number; dur: number }>({
    oscillators: [
      { type: 'sine', gain: 0.78 },
      { type: 'triangle', octave: 1, gain: 0.34 },
      { type: 'sine', frequencyRatio: 2.756, gain: 0.14 },
    ],
    duration: ({ dur }) => dur,
    stopPadding: 0.04,
    filter: { type: 'lowpass', cutoff: 5200 },
    gainAutomation: (time, gain, { vel, dur }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.17 * vel * gain, time: time + 0.004 },
      { type: 'exponentialRamp', value: 0.001, time: time + dur },
    ],
  });

  // Tiny wooden ruler-tap / woodblock workshop percussion
  const woodblockTone = voice<{ vel: number }>({
    oscillators: [
      { type: 'sine', gain: 0.8 },
      { type: 'triangle', frequencyRatio: 1.5, gain: 0.25 },
    ],
    duration: 0.055,
    stopPadding: 0.015,
    frequencyAutomation: (time, freq) => [
      { type: 'set', value: freq * 1.18, time },
      { type: 'exponentialRamp', value: freq, time: time + 0.022 },
    ],
    gainAutomation: (time, gain, { vel }) => [
      { type: 'set', value: 0.18 * vel * gain, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.055 },
    ],
  });

  // Tiny metallic pin-tick / washer-clink percussion
  const pinPingTone = voice<{ vel: number }>({
    oscillators: [
      { type: 'sine', gain: 0.65 },
      { type: 'sine', frequencyRatio: 2.42, gain: 0.35 },
    ],
    duration: 0.045,
    stopPadding: 0.01,
    gainAutomation: (time, gain, { vel }) => [
      { type: 'set', value: 0.11 * vel * gain, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.045 },
    ],
  });

  // Playful upbeat shimmer swell into section changes
  const riserTone = voice<{ dur: number }>({
    oscillators: [{ type: 'triangle', gain: 0.65 }, { type: 'sine', octave: 1, gain: 0.35 }],
    duration: ({ dur }) => dur,
    stopPadding: 0.03,
    frequencyAutomation: (time, freq, { dur }) => [
      { type: 'set', value: freq, time },
      { type: 'exponentialRamp', value: freq * 2.0, time: time + dur },
    ],
    filter: { type: 'bandpass', Q: 2.0, frequency: 1900 },
    gainAutomation: (time, gain, { dur }) => [
      { type: 'set', value: 0.001, time },
      { type: 'exponentialRamp', value: 0.11 * gain, time: time + dur * 0.85 },
      { type: 'exponentialRamp', value: 0.001, time: time + dur },
    ],
  });

  const instruments = defineInstruments({ trace: environment.trace, context: environment.context }, {
    kick(context, time, vel: number) {
      const dest = musicDestination();
      if (!dest) return;
      kickTone.play({ context, time, frequency: 148, vel, destination: dest });
      noiseBurst(time, 0.09 * vel, 0.016, 'highpass', 3200, dest);
    },

    clap(context, time, vel: number) {
      const dest = musicDestination();
      if (!dest) return;
      // Snappy triple-flam pop handclap!
      noiseBurst(time, 0.16 * vel, 0.022, 'bandpass', 1650, dest);
      noiseBurst(time + 0.011, 0.18 * vel, 0.026, 'bandpass', 1950, dest);
      noiseBurst(time + 0.021, 0.2 * vel, 0.095, 'bandpass', 1450, dest);
    },

    woodblock(context, time, freq: number, vel: number) {
      const dest = musicDestination();
      if (!dest) return;
      woodblockTone.play({ context, time, frequency: freq, vel, destination: dest });
    },

    pinTick(context, time, vel: number, bright = false) {
      const dest = musicDestination();
      if (!dest) return;
      noiseBurst(time, 0.075 * vel, bright ? 0.055 : 0.022, 'highpass', bright ? 5800 : 7800, dest);
      if (bright) {
        pinPingTone.play({ context, time, frequency: 2480, vel: vel * 0.7, destination: dest });
      }
    },

    bass(context, time, midi: number, vel: number, dur = 0.2) {
      const dest = musicDestination();
      if (!dest) return;
      bassTone.play({ context, time, midi, vel, dur, destination: dest });
    },

    reedOrgan(context, time, notes: readonly number[], vel: number, dur = 0.13) {
      const dest = musicDestination();
      const mix = environment.mix();
      if (!dest || !mix) return;
      const sends = mix.delaySend ? [{ destination: mix.delaySend, gain: 0.18 }] : undefined;
      for (const midi of notes) {
        reedTone.play({ context, time, midi, vel: vel / Math.sqrt(notes.length), dur, destination: dest, sends });
      }
    },

    mallet(context, time, midi: number, vel: number, dur = 0.28) {
      const dest = musicDestination();
      const mix = environment.mix();
      if (!dest || !mix) return;
      malletTone.play({
        context,
        time,
        midi,
        vel,
        dur,
        destination: dest,
        sends: mix.delaySend ? [{ destination: mix.delaySend, gain: 0.28 }] : undefined,
      });
    },

    riser(context, time, midi: number, dur: number) {
      const dest = musicDestination();
      if (!dest) return;
      riserTone.play({ context, time, midi, dur, destination: dest });
    },
  });

  function playerSends(shimmer: number) {
    const delaySend = environment.mix()?.delaySend;
    return delaySend && shimmer > 0 ? [{ destination: delaySend, gain: shimmer }] : undefined;
  }

  return {
    ...instruments,
    noiseBurst,
    sfxDestination,
    musicDestination,
    playerSends,
  };
}
