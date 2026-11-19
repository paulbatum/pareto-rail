import {
  defineInstruments,
  playBufferSourceVoice,
  type MixBus,
} from '../../engine/audio-kit';
import { noiseHit as noiseHitSpec, voice } from '../../engine/audio-voices';
import type { AudioTraceSink } from '../../engine/audio-trace';
import { midiToFreq } from '../../engine/music';

export type BroadsideKillTimbre = {
  oscillator: OscillatorType;
  decay: number;
  cutoff: number;
  gain: number;
  shimmer: number;
  attack: number;
};

export type BroadsideVoiceEnv = {
  trace?: AudioTraceSink;
  context(): AudioContext | null;
  mix(): MixBus | null;
};

export function createBroadsideVoices(env: BroadsideVoiceEnv) {
  const musicDest = () => env.mix()?.music ?? env.mix()?.master ?? null;
  const sfxDest = () => env.mix()?.sfx ?? env.mix()?.master ?? null;

  const rawNoise = noiseHitSpec({ filterType: 'highpass', frequency: 1200, velocity: 1, decay: 0.08 });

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
    rawNoise.play({
      context,
      buffer,
      time,
      velocity: vel,
      decay,
      filterType,
      frequency,
      destination,
      loopStart: Math.random(),
      offset: Math.random() * 1.4,
    });
  }

  // Orchestral timpani: pitched membrane drop + kettle fifth harmonic + felt mallet thump
  const timpaniBody = voice<{ vel: number; decay: number }>({
    oscillators: [
      { type: 'sine', gain: 1.0 },
      { type: 'triangle', frequencyRatio: 1.498, gain: 0.22 },
    ],
    duration: ({ decay }) => decay,
    stopPadding: 0.06,
    frequencyAutomation: (time, freq) => [
      { type: 'set', value: freq * 1.18, time },
      { type: 'exponentialRamp', value: freq, time: time + 0.065 },
      { type: 'exponentialRamp', value: Math.max(28, freq * 0.96), time: time + 0.36 },
    ],
    gainAutomation: (time, gain, { vel, decay }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.44 * vel * gain, time: time + 0.008 },
      { type: 'exponentialRamp', value: 0.001, time: time + decay },
    ],
  });

  // Orchestral low brass (trombones & tubas): detuned saw pair with warm lip-bloom filter
  const lowBrassTone = voice<{ vel: number; duration: number }>({
    oscillators: [
      { type: 'sawtooth', detune: -6, gain: 0.55 },
      { type: 'sawtooth', detune: 6, gain: 0.55 },
      { type: 'triangle', octave: -1, gain: 0.35 },
    ],
    duration: ({ duration }) => duration,
    stopPadding: 0.08,
    filter: {
      type: 'lowpass',
      Q: 1.8,
      frequencyAutomation: (time, { vel, duration }) => [
        { type: 'set', value: 240, time },
        { type: 'exponentialRamp', value: 680 + vel * 900, time: time + Math.min(0.11, duration * 0.35) },
        { type: 'exponentialRamp', value: 420, time: time + duration },
      ],
    },
    gainAutomation: (time, gain, { vel, duration }) => {
      const peak = 0.16 * vel * gain;
      const atk = Math.min(0.06, duration * 0.25);
      const rel = Math.max(time + atk + 0.02, time + duration - 0.12);
      return [
        { type: 'set', value: 0.001, time },
        { type: 'linearRamp', value: peak, time: time + atk },
        { type: 'linearRamp', value: peak * 0.82, time: rel },
        { type: 'exponentialRamp', value: 0.001, time: time + duration },
      ];
    },
  });

  // Heroic French horns & trumpets
  const hornTone = voice<{ vel: number; duration: number }>({
    oscillators: [
      { type: 'sawtooth', detune: -4.5, gain: 0.52 },
      { type: 'sawtooth', detune: 4.5, gain: 0.52 },
      { type: 'triangle', gain: 0.3 },
    ],
    duration: ({ duration }) => duration,
    stopPadding: 0.08,
    filter: {
      type: 'lowpass',
      Q: 2.2,
      frequencyAutomation: (time, { vel, duration }) => [
        { type: 'set', value: 460, time },
        { type: 'exponentialRamp', value: 1400 + vel * 1150, time: time + Math.min(0.085, duration * 0.3) },
        { type: 'exponentialRamp', value: 920, time: time + duration },
      ],
    },
    gainAutomation: (time, gain, { vel, duration }) => {
      const peak = 0.135 * vel * gain;
      const atk = Math.min(0.055, duration * 0.22);
      const rel = Math.max(time + atk + 0.02, time + duration - 0.14);
      return [
        { type: 'set', value: 0.001, time },
        { type: 'linearRamp', value: peak, time: time + atk },
        { type: 'linearRamp', value: peak * 0.85, time: rel },
        { type: 'exponentialRamp', value: 0.001, time: time + duration },
      ];
    },
  });

  // Sustained orchestral string ensemble
  const stringTone = voice<{ vel: number; duration: number; cutoff: number }>({
    oscillators: [
      { type: 'sawtooth', detune: -7, gain: 0.45 },
      { type: 'sawtooth', detune: 7, gain: 0.45 },
      { type: 'triangle', gain: 0.32 },
    ],
    duration: ({ duration }) => duration,
    stopPadding: 0.1,
    filter: {
      type: 'lowpass',
      Q: 0.8,
      frequencyAutomation: (time, { duration, cutoff }) => [
        { type: 'set', value: cutoff * 0.55, time },
        { type: 'linearRamp', value: cutoff, time: time + duration * 0.45 },
        { type: 'linearRamp', value: cutoff * 0.7, time: time + duration },
      ],
    },
    gainAutomation: (time, gain, { vel, duration }) => {
      const peak = 0.042 * vel * gain;
      const atk = Math.min(0.45, duration * 0.32);
      const rel = Math.max(time + atk + 0.05, time + duration - 0.35);
      return [
        { type: 'set', value: 0.0005, time },
        { type: 'linearRamp', value: peak, time: time + atk },
        { type: 'linearRamp', value: peak * 0.9, time: rel },
        { type: 'linearRamp', value: 0.0005, time: time + duration },
      ];
    },
  });

  // Ethereal trembling high violins for the Eye of the Battle near-silence
  const highStringTone = voice<{ vel: number; duration: number }>({
    oscillators: [
      { type: 'sine', detune: -3, gain: 0.65 },
      { type: 'triangle', detune: 3, gain: 0.25 },
    ],
    duration: ({ duration }) => duration,
    stopPadding: 0.1,
    filter: { type: 'lowpass', cutoff: 3200 },
    gainAutomation: (time, gain, { vel, duration }) => {
      const peak = 0.045 * vel * gain;
      const atk = Math.min(0.65, duration * 0.38);
      return [
        { type: 'set', value: 0.0005, time },
        { type: 'linearRamp', value: peak, time: time + atk },
        { type: 'linearRamp', value: 0.0005, time: time + duration },
      ];
    },
  });

  // Urgent bowed spiccato string ostinato
  const spiccatoTone = voice<{ vel: number }>({
    oscillators: [
      { type: 'sawtooth', detune: -4, gain: 0.55 },
      { type: 'triangle', detune: 4, gain: 0.45 },
    ],
    duration: 0.115,
    stopPadding: 0.03,
    filter: {
      type: 'lowpass',
      Q: 1.4,
      cutoff: ({ vel }) => 1250 + vel * 1200,
    },
    gainAutomation: (time, gain, { vel }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: 0.105 * vel * gain, time: time + 0.01 },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.115 },
    ],
  });

  // Snare shell body
  const snareShell = voice<{ vel: number }>({
    oscillators: [{ type: 'triangle', gain: 1 }],
    duration: 0.065,
    stopPadding: 0.02,
    frequencyAutomation: (time) => [
      { type: 'set', value: 235, time },
      { type: 'exponentialRamp', value: 155, time: time + 0.05 },
    ],
    gainAutomation: (time, _gain, { vel }) => [
      { type: 'set', value: 0.14 * vel, time },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.065 },
    ],
  });

  // Player soloist kill voice
  const soloistTone = voice<{ timbre: BroadsideKillTimbre }>({
    oscillators: [
      { type: ({ timbre }) => timbre.oscillator, gain: ({ timbre }) => timbre.gain },
      { type: 'triangle', octave: 1, gain: ({ timbre }) => timbre.gain * 0.24 },
    ],
    duration: ({ timbre }) => timbre.decay,
    stopPadding: 0.06,
    filter: {
      type: 'lowpass',
      Q: 1.6,
      cutoff: ({ timbre }) => timbre.cutoff,
    },
    gainAutomation: (time, gain, { timbre }) => [
      { type: 'set', value: 0.001, time },
      { type: 'linearRamp', value: gain, time: time + timbre.attack },
      { type: 'exponentialRamp', value: 0.001, time: time + timbre.decay },
    ],
  });

  function playerSends(shimmer: number) {
    const mix = env.mix();
    const sends: Array<{ destination: AudioNode; gain: number }> = [];
    if (mix?.delaySend && shimmer > 0) sends.push({ destination: mix.delaySend, gain: shimmer * 0.65 });
    if (mix?.reverbSend && shimmer > 0) sends.push({ destination: mix.reverbSend, gain: shimmer * 0.85 });
    return sends.length > 0 ? sends : undefined;
  }

  function hallSends(reverbGain: number, delayGain = 0) {
    const mix = env.mix();
    const sends: Array<{ destination: AudioNode; gain: number }> = [];
    if (mix?.reverbSend && reverbGain > 0) sends.push({ destination: mix.reverbSend, gain: reverbGain });
    if (mix?.delaySend && delayGain > 0) sends.push({ destination: mix.delaySend, gain: delayGain });
    return sends.length > 0 ? sends : undefined;
  }

  const instruments = defineInstruments({ trace: env.trace, context: env.context }, {
    timpani(context, time: number, midi: number, vel = 0.8, decay = 0.44) {
      const output = musicDest();
      if (!output) return;
      timpaniBody.play({
        context,
        time,
        midi,
        vel,
        decay,
        destination: output,
        sends: hallSends(0.22),
      });
      noiseHit(time, 0.14 * vel, 0.045, 'lowpass', 360, output);
    },

    fieldSnare(context, time: number, vel = 0.65) {
      const output = musicDest();
      if (!output) return;
      snareShell.play({ context, time, frequency: 235, vel, destination: output, sends: hallSends(0.18) });
      noiseHit(time, 0.22 * vel, 0.085, 'highpass', 1800, output);
    },

    cymbal(context, time: number, vel = 0.5, duration = 0.9, swell = false) {
      const mix = env.mix();
      const output = musicDest();
      const buffer = mix?.noiseBuffer;
      if (!output || !buffer) return;
      const peak = 0.14 * vel;
      const atk = swell ? duration * 0.85 : 0.015;
      playBufferSourceVoice({
        context,
        buffer,
        time,
        stopTime: time + duration + 0.06,
        loop: true,
        filter: { type: 'bandpass', frequency: 4400, Q: 0.9 },
        gainAutomation: [
          { type: 'set', value: 0.0008, time },
          { type: 'linearRamp', value: peak, time: time + atk },
          { type: 'exponentialRamp', value: 0.0008, time: time + duration },
        ],
        destination: output,
      });
      if (mix?.reverbSend) {
        playBufferSourceVoice({
          context,
          buffer,
          time,
          stopTime: time + duration + 0.06,
          loop: true,
          filter: { type: 'bandpass', frequency: 4800, Q: 1.0 },
          gainAutomation: [
            { type: 'set', value: 0.0005, time },
            { type: 'linearRamp', value: peak * 0.45, time: time + atk },
            { type: 'exponentialRamp', value: 0.0005, time: time + duration },
          ],
          destination: mix.reverbSend,
        });
      }
    },

    lowBrass(context, time: number, midi: number, duration: number, vel = 0.8) {
      const output = musicDest();
      if (!output) return;
      lowBrassTone.play({
        context,
        time,
        midi,
        vel,
        duration,
        destination: output,
        sends: hallSends(0.32, 0.08),
      });
    },

    horn(context, time: number, midi: number, duration: number, vel = 0.78) {
      const output = musicDest();
      if (!output) return;
      hornTone.play({
        context,
        time,
        midi,
        vel,
        duration,
        destination: output,
        sends: hallSends(0.42, 0.18),
      });
    },

    strings(context, time: number, notes: readonly number[], duration: number, vel = 0.85, cutoff = 1850) {
      const output = musicDest();
      if (!output) return;
      for (const midi of notes) {
        stringTone.play({
          context,
          time,
          midi,
          vel,
          duration,
          cutoff,
          destination: output,
          sends: hallSends(0.38, 0.12),
        });
      }
    },

    highStrings(context, time: number, notes: readonly number[], duration: number, vel = 0.75) {
      const output = musicDest();
      if (!output) return;
      for (const midi of notes) {
        highStringTone.play({
          context,
          time,
          midi,
          vel,
          duration,
          destination: output,
          sends: hallSends(0.55, 0.22),
        });
      }
    },

    spiccato(context, time: number, midi: number, vel = 0.72) {
      const output = musicDest();
      if (!output) return;
      spiccatoTone.play({
        context,
        time,
        midi,
        vel,
        destination: output,
        sends: hallSends(0.24, 0.08),
      });
    },

    broadsideSalvo(context, time: number, vel = 0.85) {
      const mix = env.mix();
      const output = musicDest();
      if (!output) return;
      timpaniBody.play({
        context,
        time,
        frequency: 62,
        vel: vel * 0.9,
        decay: 0.55,
        destination: output,
        sends: hallSends(0.35),
      });
      noiseHit(time, 0.24 * vel, 0.32, 'bandpass', 520, output);
      if (mix?.reverbSend) noiseHit(time + 0.04, 0.14 * vel, 0.24, 'highpass', 1800, mix.reverbSend);
    },

    playerSoloist(context, time: number, midi: number, timbre: BroadsideKillTimbre, weight = 1) {
      const output = sfxDest();
      if (!output) return;
      soloistTone.play({
        context,
        time,
        midi,
        timbre,
        weight,
        destination: output,
        sends: playerSends(timbre.shimmer * weight),
      });
    },

    bossDetonation(context, time: number, magnitude = 1.0) {
      const mix = env.mix();
      const output = sfxDest();
      if (!output) return;
      timpaniBody.play({
        context,
        time,
        frequency: midiToFreq(38),
        vel: 1.15 * magnitude,
        decay: 1.1,
        destination: output,
        sends: hallSends(0.45),
      });
      noiseHit(time, 0.38 * magnitude, 0.75, 'lowpass', 640, output);
      noiseHit(time + 0.06, 0.22 * magnitude, 0.45, 'bandpass', 1450, output);
      if (mix?.reverbSend) noiseHit(time + 0.12, 0.2 * magnitude, 0.85, 'bandpass', 920, mix.reverbSend);
    },
  });

  return {
    ...instruments,
    noiseHit,
    playerSends,
  };
}
