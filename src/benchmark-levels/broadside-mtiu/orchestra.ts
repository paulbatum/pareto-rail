import { voice, noiseHit } from '../../engine/audio-voices';

export const horns = voice<{ swell: number }>({
  oscillators: [
    { type: 'triangle', gain: 1.0 },
    { type: 'sawtooth', gain: 0.53, detune: -4 },
    { type: 'sawtooth', gain: 0.38, detune: 5 },
    { type: 'sine', gain: 0.23, octave: 1 },
  ],
  filter: {
    type: 'lowpass', Q: 0.92,
    frequencyAutomation: (time, { swell }) => [
      { type: 'set', value: 470, time },
      { type: 'exponentialRamp', value: 760 + swell * 1740, time: time + 0.115 },
      { type: 'exponentialRamp', value: 650 + swell * 530, time: time + 0.42 },
    ],
  },
  envelope: { attack: 0.078, decay: 0.17, sustain: 0.66, release: 0.16, attackCurve: 'linear' },
  stopPadding: 0.032,
});

export const bowed = voice<{ bow: number }>({
  oscillators: [
    { type: 'sawtooth', gain: 0.56, detune: -7 },
    { type: 'sawtooth', gain: 0.64, detune: 6 },
    { type: 'triangle', gain: 0.51, detune: 1 },
  ],
  filter: {
    type: 'lowpass', Q: 0.66,
    frequencyAutomation: (time, { bow }) => [
      { type: 'set', value: 380 + bow * 390, time },
      { type: 'exponentialRamp', value: 790 + bow * 2340, time: time + 0.074 },
      { type: 'exponentialRamp', value: 670 + bow * 530, time: time + 0.36 },
    ],
  },
  envelope: {
    attack: ({ bow }) => bow > 0.55 ? 0.026 : 0.23,
    decay: 0.13, sustain: 0.64, release: 0.17, attackCurve: 'linear',
  },
  stopPadding: 0.03,
});

export const flute = voice({
  oscillators: [{ type: 'sine', gain: 1 }, { type: 'triangle', gain: 0.27 }, { type: 'sine', octave: 1, gain: 0.115 }],
  filter: { type: 'lowpass', frequency: 2610, Q: 0.77 },
  envelope: { attack: 0.115, decay: 0.24, sustain: 0.68, release: 0.22, attackCurve: 'linear' },
  stopPadding: 0.03,
});

export const kettledrum = voice({
  oscillators: [
    { type: 'sine', gain: 1 },
    { type: 'sine', gain: 0.32, frequencyRatio: 1.5 },
    { type: 'sine', gain: 0.19, frequencyRatio: 2.13 },
    { type: 'sine', gain: 0.08, frequencyRatio: 2.76 },
  ],
  frequencyAutomation: (time, hz) => [
    { type: 'set', value: hz * 1.17, time },
    { type: 'exponentialRamp', value: hz, time: time + 0.092 },
  ],
  envelope: { attack: 0.007, decay: 0.19, sustain: 0.22, release: 0.19 },
  duration: 0.63,
});

export const mallet = noiseHit({ filterType: 'bandpass', frequency: 1060, decay: 0.115 });
export const cymbal = noiseHit({ filterType: 'highpass', frequency: 4900, decay: 1.3 });
export const detonation = noiseHit({ filterType: 'lowpass', frequency: 720, decay: 0.64 });
export const scatter = noiseHit({ filterType: 'bandpass', frequency: 2400, decay: 0.13 });

export const celesta = voice({
  oscillators: [
    { type: 'triangle', gain: 1 },
    { type: 'sine', gain: 0.45, octave: 1 },
    { type: 'sine', gain: 0.16, frequencyRatio: 3.018 },
  ],
  envelope: { attack: 0.004, decay: 0.18, sustain: 0.14, release: 0.12 },
  duration: 0.28,
});

export const discharge = voice<{ descent: number }>({
  oscillators: [{ type: 'triangle', gain: 0.9 }, { type: 'sine', gain: 0.38, octave: 1 }, { type: 'sawtooth', gain: 0.19 }],
  filter: { type: 'lowpass', frequency: 2460 },
  frequencyAutomation: (time, hz, { descent }) => [
    { type: 'set', value: hz * descent, time },
    { type: 'exponentialRamp', value: hz, time: time + 0.087 },
  ],
  envelope: { attack: 0.004, decay: 0.14, sustain: 0.14, release: 0.13 },
  duration: 0.25,
});
