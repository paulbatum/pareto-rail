import { noiseHit, voice } from '../../engine/audio-voices';
import { defineInstruments, playBufferSourceVoice, type BeatLevelAudioRuntime } from '../../engine/audio-kit';
import type { AudioTraceSink } from '../../engine/audio-trace';

const padVoice = voice<{ length: number; soft: number }>({
  oscillators: [{ type: 'sine', gain: .72 }, { type: 'triangle', gain: .26, detune: -8 }, { type: 'sine', octave: 1, gain: .13, detune: 7 }],
  envelope: { attack: .39, decay: .45, sustain: .65, release: .8 },
  filter: { type: 'lowpass', frequency: ({ soft }) => 680 + 1150 * soft },
  duration: ({ length }) => length,
  stopPadding: .04,
});
const felt = voice({
  oscillators: [{ type: 'triangle', gain: .68 }, { type: 'sine', octave: 1, gain: .22, detune: 5 }, { type: 'sine', frequencyRatio: 3, gain: .055 }],
  envelope: { attack: .013, decay: .59 },
  duration: .62,
});
const sub = voice({
  oscillators: [{ type: 'sine' }, { type: 'triangle', octave: 1, gain: .14 }],
  envelope: { attack: .022, decay: .36 },
  duration: .39,
});
const knock = voice({
  oscillators: [{ type: 'sine' }, { type: 'triangle', gain: .11, octave: 1 }],
  envelope: { attack: .005, decay: .22 },
  frequencyAutomation: (time, frequency) => [
    { type: 'set', time, value: frequency * 1.95 },
    { type: 'exponentialRamp', time: time + .10, value: frequency * .66 },
  ],
  duration: .24,
});
const pin = voice<{ length: number; bite: number }>({
  oscillators: [
    { type: 'sine', gain: .82 },
    { type: 'triangle', frequencyRatio: 2, gain: ({ bite }) => .09 + bite * .26 },
    { type: 'sine', frequencyRatio: 3, gain: ({ bite }) => .04 + bite * .14 },
  ],
  envelope: { attack: .004, decay: ({ length }) => length - .007 },
  duration: ({ length }) => length,
});
const servo = voice<{ length: number; sweep: number }>({
  oscillators: [{ type: 'triangle', gain: .76 }, { type: 'sine', frequencyRatio: 1.5, gain: .30 }],
  envelope: { attack: .007, decay: ({ length }) => length - .011 },
  filter: { type: 'lowpass', frequency: 1400 },
  frequencyAutomation: (time, frequency, { length, sweep }) => [
    { type: 'exponentialRamp', time: time + length * .55, value: frequency * sweep },
    { type: 'exponentialRamp', time: time + length, value: frequency * sweep * .87 },
  ],
  duration: ({ length }) => length,
});
const friction = noiseHit({ filterType: 'bandpass', frequency: 1800, decay: .09 });

type StereoBed = { left: StereoPannerNode; right: StereoPannerNode };

export function createStereoBed(context: AudioContext, destination: AudioNode): StereoBed {
  const left = context.createStereoPanner();
  const right = context.createStereoPanner();
  left.pan.value = -.67;
  right.pan.value = .67;
  left.connect(destination);
  right.connect(destination);
  return { left, right };
}

export function createInstruments(runtime: BeatLevelAudioRuntime, bed: () => StereoBed | undefined, trace?: AudioTraceSink) {
  return defineInstruments({ context: runtime.context, trace }, {
    wind(context, time, period: number, strength: number, low: number, high: number, side: number) {
      const mix = runtime.mix();
      if (!mix?.noiseBuffer) return;
      const stereo = bed();
      const destination = (side < 0 ? stereo?.left : stereo?.right) ?? mix.duck;
      playBufferSourceVoice({
        context, time, destination, buffer: mix.noiseBuffer, loop: true, stopTime: time + period,
        filter: { type: 'lowpass', frequency: low, Q: .63, frequencyAutomation: [
          { type: 'set', value: low, time },
          { type: 'linearRamp', value: high, time: time + period * .42 },
          { type: 'linearRamp', value: low, time: time + period },
        ] },
        gainAutomation: [
          { type: 'set', value: .0001, time },
          { type: 'linearRamp', value: strength, time: time + period * .46 },
          { type: 'exponentialRamp', value: .0001, time: time + period },
        ],
      });
    },
    airChord(context, time, pitches: number[], length: number, strength: number, soft: number) {
      const mix = runtime.mix();
      const stereo = bed();
      if (!mix) return;
      pitches.forEach((midi, index) => {
        const destination = (index % 2 === 0 ? stereo?.left : stereo?.right) ?? mix.duck;
        padVoice.play({ context, time: time + index * .013, midi, length, gain: strength, soft, destination,
          sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: .32 }] : [] });
      });
    },
    feltKey(context, time, midi: number, gain: number, side: number) {
      const mix = runtime.mix();
      if (!mix) return;
      const stereo = bed();
      const destination = (side < 0 ? stereo?.left : stereo?.right) ?? mix.duck;
      felt.play({ context, time, midi, gain, destination,
        sends: mix.delaySend ? [{ destination: mix.delaySend, gain: .28 }] : [] });
    },
    pressure(context, time, midi: number, gain: number) {
      const destination = runtime.mix()?.duck;
      if (destination) sub.play({ context, time, midi, gain, destination });
    },
    tread(context, time, midi: number, gain: number) {
      const destination = runtime.mix()?.duck;
      if (destination) knock.play({ context, time, midi, gain, destination });
    },
    ping(context, time, name: string, midi: number, gain: number, bite: number, length: number) {
      const destination = runtime.mix()?.sfx;
      if (destination) pin.play({ context, time, midi, gain, bite, length, destination });
      void name;
    },
    motor(context, time, name: string, midi: number, gain: number, sweep: number, length: number) {
      const destination = runtime.mix()?.sfx;
      if (destination) servo.play({ context, time, midi, gain, sweep, length, destination });
      void name;
    },
    grit(context, time, name: string, velocity: number, frequency: number, decay: number) {
      const mix = runtime.mix();
      if (mix?.noiseBuffer) friction.play({ context, time, velocity, frequency, decay, buffer: mix.noiseBuffer, destination: mix.sfx });
      void name;
    },
  });
}
