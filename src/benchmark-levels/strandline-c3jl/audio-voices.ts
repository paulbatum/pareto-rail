import { defineInstruments, type BeatLevelAudioRuntime } from '../../engine/audio-kit';
import type { AudioTraceSink } from '../../engine/audio-trace';
import { noiseHit, voice } from '../../engine/audio-voices';

const breath = voice<{ length: number }>({
  oscillators: [
    { type: 'sine', gain: 0.071 },
    { type: 'triangle', gain: 0.026, detune: -6 },
    { type: 'sine', gain: 0.018, frequencyRatio: 2.003, detune: 4 },
  ],
  duration: ({ length }) => length,
  envelope: { attack: ({ length }) => length * 0.27, decay: ({ length }) => length * 0.73 },
  filter: { type: 'lowpass', cutoff: 1300 },
});

const undertow = voice<{ length: number; roughness: number }>({
  oscillators: [{ type: 'sine', gain: 0.25 }, { type: 'triangle', gain: ({ roughness }) => roughness * 0.095 }],
  duration: ({ length }) => length,
  envelope: { attack: 0.019, decay: ({ length }) => length - 0.019 },
  filter: { type: 'lowpass', cutoff: 420 },
});

const heart = voice<{ decay: number }>({
  oscillators: [{ type: 'sine', gain: 0.38 }],
  duration: ({ decay }) => decay,
  envelope: { attack: 0.006, decay: ({ decay }) => decay - 0.006 },
  frequencyAutomation: (time, frequency) => [
    { type: 'set', value: frequency * 2.45, time },
    { type: 'exponentialRamp', value: frequency, time: time + 0.073 },
  ],
});

const pearl = voice<{ length: number; glass: number }>({
  oscillators: [
    { type: 'sine', gain: 0.155 },
    { type: 'sine', gain: ({ glass }) => 0.095 * glass, frequencyRatio: 2.004 },
    { type: 'sine', gain: ({ glass }) => 0.028 * glass, frequencyRatio: 3.012 },
  ],
  duration: ({ length }) => length,
  envelope: { attack: 0.010, decay: ({ length }) => length - 0.010 },
});

const release = voice<{ weight: number }>({
  oscillators: [{ type: 'triangle', gain: 0.115 }, { type: 'sine', octave: -1, gain: ({ weight }) => weight * 0.08 }],
  duration: 0.19,
  envelope: { attack: 0.009, decay: 0.181 },
  frequencyAutomation: (time, frequency) => [
    { type: 'set', value: frequency * 1.41, time },
    { type: 'exponentialRamp', value: frequency, time: time + 0.115 },
  ],
});

const bite = voice<{ length: number; descent: number; cut: number }>({
  oscillators: [
    { type: 'triangle', gain: 0.129 },
    { type: 'sawtooth', gain: 0.046, detune: 8 },
  ],
  duration: ({ length }) => length,
  filter: { type: 'lowpass', cutoff: ({ cut }) => cut, Q: 3 },
  envelope: { attack: 0.013, decay: ({ length }) => length - 0.013 },
  frequencyAutomation: (time, frequency, { length, descent }) => [
    { type: 'set', value: frequency, time },
    { type: 'exponentialRamp', value: frequency * descent, time: time + length * 0.73 },
  ],
});

const sand = noiseHit({ filterType: 'bandpass', frequency: 4800, decay: 0.12 });

export function createVoices(runtime: BeatLevelAudioRuntime, trace?: AudioTraceSink) {
  return defineInstruments({ context: runtime.context, trace }, {
    drift(context, time, notes: readonly number[], length: number, velocity: number) {
      const mix = runtime.mix()!;
      notes.forEach((midi, index) => breath.play({
        context, time: time + index * 0.046, destination: mix.music, midi, length, velocity,
        sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.28 }] : [],
      }));
    },
    sub(context, time, midi: number, velocity: number, length: number, roughness: number) {
      undertow.play({ context, time, destination: runtime.mix()!.music, midi, velocity, length, roughness });
    },
    pulse(context, time, frequency: number, velocity: number, decay: number) {
      heart.play({ context, time, destination: runtime.mix()!.music, frequency, velocity, decay });
    },
    mineral(context, time, midi: number, length: number, velocity: number, glass: number, player: boolean) {
      const mix = runtime.mix()!;
      pearl.play({
        context, time, destination: player ? mix.sfx : mix.music, midi, length, velocity, glass,
        sends: mix.delaySend ? [{ destination: mix.delaySend, gain: player ? 0.24 : 0.34 }] : [],
      });
    },
    silt(context, time, frequency: number, decay: number, velocity: number, player: boolean) {
      const mix = runtime.mix()!;
      if (mix.noiseBuffer) sand.play({
        context, time, buffer: mix.noiseBuffer, destination: player ? mix.sfx : mix.music, frequency, decay, velocity,
      });
    },
    lance(context, time, midi: number, velocity: number, weight: number) {
      release.play({ context, time, destination: runtime.mix()!.sfx, midi, velocity, weight });
    },
    scrape(context, time, midi: number, velocity: number, length: number, descent: number, cut: number) {
      bite.play({ context, time, destination: runtime.mix()!.sfx, midi, velocity, length, descent, cut });
    },
  });
}
