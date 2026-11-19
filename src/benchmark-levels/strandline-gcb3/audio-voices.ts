import {
  defineInstruments,
  playBufferSourceVoice,
  type MixBus,
} from '../../engine/audio-kit';
import { noiseHit as noiseHitSpec, voice } from '../../engine/audio-voices';
import type { AudioTraceSink } from '../../engine/audio-trace';

export type StrandlineVoiceEnv = {
  trace?: AudioTraceSink;
  context(): AudioContext | null;
  mix(): MixBus | null;
};

export function createStrandlineVoices(env: StrandlineVoiceEnv) {
  const musicDest = () => env.mix()?.music ?? env.mix()?.master ?? null;

  const noiseSpec = noiseHitSpec({
    filterType: 'bandpass',
    frequency: 1200,
    velocity: 1,
    decay: 0.06,
  });

  function noiseHit(
    time: number,
    vel: number,
    decay: number,
    filterType: BiquadFilterType,
    frequency: number,
    destination: AudioNode,
  ) {
    const context = env.context();
    const buffer = env.mix()?.noiseBuffer;
    if (!context || !buffer) return;
    noiseSpec.play({
      context,
      buffer,
      time,
      velocity: vel,
      decay,
      filterType,
      frequency,
      destination,
      loopStart: Math.random() * 0.5,
      offset: Math.random() * 1.4,
    });
  }

  // Deep buoyant jellyfish-bell sub-pulse (warmer, rounder than a club kick).
  const subPulseVoice = voice<{ vel: number; pitchStart: number; pitchEnd: number; decay: number }>({
    oscillators: [{ type: 'sine' }],
    duration: ({ decay }) => decay,
    stopPadding: 0.04,
    frequencyAutomation: (time, _freq, { pitchEnd, decay }) => [
      { type: 'exponentialRamp', value: pitchEnd, time: time + decay * 0.65 },
    ],
    gainAutomation: (time, _gain, { vel, decay }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.44 * vel, time: time + 0.008 },
      { type: 'exponentialRamp', value: 0.001, time: time + decay },
    ],
  });

  // Underwater sunlit ocean pad (warm saw + pure triangle harmonic, lowpass swell).
  const padVoice = voice<{ duration: number; cutoff: number; vel: number }>({
    oscillators: [
      { type: 'triangle', gain: 0.68 },
      { type: 'sawtooth', gain: 0.32, detune: 8 },
    ],
    duration: ({ duration }) => duration,
    stopPadding: 0.12,
    filter: {
      type: 'lowpass',
      Q: 1.2,
      frequencyAutomation: (time, { duration, cutoff }) => [
        { type: 'set', value: cutoff * 0.72, time },
        { type: 'linearRamp', value: cutoff * 1.22, time: time + duration * 0.48 },
        { type: 'linearRamp', value: cutoff * 0.78, time: time + duration },
      ],
    },
    gainAutomation: (time, gain, { duration, vel }) => [
      { type: 'set', value: 0.0005, time },
      { type: 'linearRamp', value: 0.042 * vel * gain, time: time + Math.min(0.85, duration * 0.25) },
      { type: 'set', value: 0.042 * vel * gain, time: time + Math.max(0.9, duration - 0.75) },
      { type: 'linearRamp', value: 0.0005, time: time + duration },
    ],
  });

  // Resonant aquatic marimba/kalimba bass (warm sine + filtered triangle transient).
  const currentBassVoice = voice<{ vel: number; cutoff: number; decay: number }>({
    oscillators: [
      { type: 'sine', gain: 0.78 },
      { type: 'triangle', octave: 1, gain: 0.26 },
    ],
    duration: ({ decay }) => decay,
    stopPadding: 0.04,
    filter: {
      type: 'lowpass',
      Q: 2.8,
      frequencyAutomation: (time, { cutoff, decay }) => [
        { type: 'set', value: cutoff, time },
        { type: 'exponentialRamp', value: Math.max(180, cutoff * 0.32), time: time + decay * 0.85 },
      ],
    },
    gainAutomation: (time, gain, { vel, decay }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.26 * vel * gain, time: time + 0.007 },
      { type: 'exponentialRamp', value: 0.001, time: time + decay },
    ],
  });

  // Bioluminescent kelp-harp / water-kalimba arpeggio (middle register, leaves high lead open).
  const kelpHarpVoice = voice<{ vel: number; cutoff: number }>({
    oscillators: [
      { type: 'triangle', gain: 0.76 },
      { type: 'sine', octave: 1, gain: 0.24 },
    ],
    duration: 0.26,
    stopPadding: 0.04,
    filter: { type: 'lowpass', cutoff: ({ cutoff }) => cutoff },
    gainAutomation: (time, gain, { vel }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.13 * vel * gain, time: time + 0.005 },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.25 },
    ],
  });

  // Crystalline underwater droplet chime (for ambient, Act 1 sparse pulse, and serene finale).
  const dropletVoice = voice<{ vel: number; decay: number }>({
    oscillators: [
      { type: 'sine', gain: 0.82 },
      { type: 'sine', frequencyRatio: 2.004, gain: 0.18 },
    ],
    duration: ({ decay }) => decay,
    stopPadding: 0.05,
    gainAutomation: (time, gain, { vel, decay }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.11 * vel * gain, time: time + 0.006 },
      { type: 'exponentialRamp', value: 0.001, time: time + decay },
    ],
  });

  // Aquatic hollow-wood / bubble-rim percussion.
  const waterRimVoice = voice<{ vel: number }>({
    oscillators: [{ type: 'triangle' }],
    duration: 0.065,
    stopPadding: 0.02,
    frequencyAutomation: (time) => [
      { type: 'exponentialRamp', value: 520, time: time + 0.045 },
    ],
    filter: { type: 'bandpass', frequency: 1450, Q: 3.4 },
    gainAutomation: (time, _gain, { vel }) => [
      { type: 'set', value: 0.18 * vel, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.062 },
    ],
  });

  const instruments = defineInstruments(
    { trace: env.trace, context: env.context },
    {
      subPulse(context, time, vel, tight = false) {
        const mix = env.mix();
        const output = musicDest();
        if (!mix || !output) return;
        subPulseVoice.play({
          context,
          time,
          frequency: tight ? 132 : 108,
          pitchStart: tight ? 132 : 108,
          pitchEnd: tight ? 42 : 38,
          decay: tight ? 0.22 : 0.36,
          vel,
          destination: output,
        });
        if (tight) {
          noiseHit(time, 0.05 * vel, 0.012, 'bandpass', 920, output);
        }
        mix.duckAt(time, tight ? 0.56 : 0.72, tight ? 0.24 : 0.34);
      },

      waterRim(context, time, vel) {
        const mix = env.mix();
        const output = musicDest();
        if (!mix || !output) return;
        waterRimVoice.play({
          context,
          time,
          frequency: 980,
          vel,
          destination: output,
          sends: mix.delaySend ? [{ destination: mix.delaySend, gain: 0.22 }] : undefined,
        });
        noiseHit(time, 0.085 * vel, 0.045, 'bandpass', 2400, output);
      },

      tideHat(_context, time, vel, open = false) {
        const duck = env.mix()?.duck;
        if (!duck) return;
        noiseHit(time, vel, open ? 0.16 : 0.036, 'highpass', open ? 5600 : 6800, duck);
      },

      currentBass(context, time, midi, vel, cutoff = 720, decay = 0.34) {
        const mix = env.mix();
        if (!mix?.duck) return;
        currentBassVoice.play({
          context,
          time,
          midi,
          vel,
          cutoff,
          decay,
          destination: mix.duck,
        });
      },

      oceanPad(context, time, midis, duration, cutoff = 720, vel = 1) {
        const mix = env.mix();
        if (!mix?.duck) return;
        const sends = [
          ...(mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.42 }] : []),
          ...(mix.delaySend ? [{ destination: mix.delaySend, gain: 0.18 }] : []),
        ];
        for (const midi of midis) {
          padVoice.play({
            context,
            time,
            midi,
            duration,
            cutoff,
            vel,
            destination: mix.duck,
            sends,
          });
        }
      },

      kelpHarp(context, time, midi, vel, cutoff = 2400) {
        const mix = env.mix();
        if (!mix?.duck) return;
        const sends = [
          ...(mix.delaySend ? [{ destination: mix.delaySend, gain: 0.44 }] : []),
          ...(mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.28 }] : []),
        ];
        kelpHarpVoice.play({
          context,
          time,
          midi,
          vel,
          cutoff,
          destination: mix.duck,
          sends,
        });
      },

      droplet(context, time, midi, vel, decay = 0.55) {
        const mix = env.mix();
        if (!mix?.duck) return;
        const sends = [
          ...(mix.delaySend ? [{ destination: mix.delaySend, gain: 0.5 }] : []),
          ...(mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.38 }] : []),
        ];
        dropletVoice.play({
          context,
          time,
          midi,
          vel,
          decay,
          destination: mix.duck,
          sends,
        });
      },

      oceanSwell(context, time, duration) {
        const output = musicDest();
        const buffer = env.mix()?.noiseBuffer;
        if (!output || !buffer) return;
        playBufferSourceVoice({
          context,
          buffer,
          time,
          stopTime: time + duration + 0.15,
          loop: true,
          filter: {
            type: 'bandpass',
            Q: 1.6,
            frequencyAutomation: [
              { type: 'set', value: 240, time },
              { type: 'exponentialRamp', value: 3600, time: time + duration },
            ],
          },
          gainAutomation: [
            { type: 'set', value: 0.001, time },
            { type: 'exponentialRamp', value: 0.11, time: time + duration * 0.92 },
            { type: 'linearRamp', value: 0.0005, time: time + duration + 0.08 },
          ],
          destination: output,
        });
      },
    },
    {
      subPulse: ['vel', 'tight'],
      waterRim: ['vel'],
      tideHat: ['vel', 'open'],
      currentBass: ['midi', 'vel', 'cutoff', 'decay'],
      oceanPad: ['midis', 'duration', 'cutoff', 'vel'],
      kelpHarp: ['midi', 'vel', 'cutoff'],
      droplet: ['midi', 'vel', 'decay'],
      oceanSwell: ['duration'],
    },
  );

  return {
    ...instruments,
    noiseHit,
  };
}
