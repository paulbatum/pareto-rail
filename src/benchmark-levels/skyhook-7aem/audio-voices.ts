import {
  defineInstruments,
  playBufferSourceVoice,
  playNoiseHit,
  playOscillatorVoice,
  type MixBus,
} from '../../engine/audio-kit';
import type { AudioTraceSink } from '../../engine/audio-trace';
import { voice } from '../../engine/audio-voices';
import { midiToFreq } from '../../engine/music';

export type SkyhookPlayerTimbre = {
  oscillator: OscillatorType;
  decay: number;
  cutoff: number;
  gain: number;
  overtoneGain: number;
  reverb: number;
  delay: number;
};

export type SkyhookFireTimbre = {
  oscillator: OscillatorType;
  cutoff: number;
  gain: number;
  fallSemitones: number;
  airNoise: number;
};

export type SkyhookAirBed = {
  setAirDensity(time: number, density: number, windBoost?: number): void;
  dispose(): void;
};

// Continuous bandpass-filtered atmospheric air bed that thins smoothly as altitude rises
// and vanishes completely in vacuum.
export function installSkyhookAirBed(context: AudioContext, mix: MixBus): SkyhookAirBed {
  if (!mix.noiseBuffer) {
    return { setAirDensity() {}, dispose() {} };
  }
  const source = context.createBufferSource();
  source.buffer = mix.noiseBuffer;
  source.loop = true;

  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 460;
  filter.Q.value = 1.1;

  const gain = context.createGain();
  gain.gain.value = 0.0001;

  source.connect(filter);
  filter.connect(gain);
  gain.connect(mix.music);
  source.start();

  return {
    setAirDensity(time: number, density: number, windBoost = 0) {
      const clamped = Math.max(0, Math.min(1, density));
      const targetGain = clamped <= 0.005 ? 0.0001 : (0.042 * clamped + windBoost * 0.035);
      const targetHz = 320 + clamped * 440 + windBoost * 520;
      gain.gain.setTargetAtTime(targetGain, time, 0.25);
      filter.frequency.setTargetAtTime(targetHz, time, 0.25);
    },
    dispose() {
      try {
        source.stop();
      } catch {
        // already stopped
      }
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    },
  };
}

const tonalVoice = voice<{
  spec: SkyhookPlayerTimbre;
  gainScale: number;
  reverbSend?: AudioNode;
  delaySend?: AudioNode;
}>({
  oscillators: [
    { type: (c) => c.spec.oscillator, gain: (c) => c.spec.gain * c.gainScale },
    { type: 'sine', octave: 1, gain: (c) => c.spec.gain * c.spec.overtoneGain * c.gainScale },
  ],
  filter: {
    type: 'lowpass',
    cutoff: (c) => c.spec.cutoff,
    Q: 1.2,
  },
  envelope: {
    attack: 0.004,
    decay: (c) => c.spec.decay,
  },
  duration: (c) => c.spec.decay,
  stopPadding: 0.03,
  sends(c) {
    const out: Array<{ destination: AudioNode; gain: number }> = [];
    if (c.reverbSend && c.spec.reverb > 0.01) out.push({ destination: c.reverbSend, gain: c.spec.reverb });
    if (c.delaySend && c.spec.delay > 0.01) out.push({ destination: c.delaySend, gain: c.spec.delay });
    return out;
  },
});

const chimeVoice = voice<{ decay: number; cutoff: number; reverbSend?: AudioNode; delaySend?: AudioNode }>({
  oscillators: [
    { type: 'sine', gain: 1 },
    { type: 'triangle', octave: 1, gain: 0.24 },
  ],
  filter: {
    type: 'lowpass',
    cutoff: (c) => c.cutoff,
    Q: 0.9,
  },
  envelope: {
    attack: 0.006,
    decay: (c) => c.decay,
  },
  duration: (c) => c.decay,
  stopPadding: 0.04,
  sends(c) {
    const out: Array<{ destination: AudioNode; gain: number }> = [];
    if (c.reverbSend) out.push({ destination: c.reverbSend, gain: 0.32 });
    if (c.delaySend) out.push({ destination: c.delaySend, gain: 0.26 });
    return out;
  },
});

export function createSkyhookVoices(env: {
  trace?: AudioTraceSink;
  context(): AudioContext | null;
  mix(): MixBus | null;
}) {
  return defineInstruments(env, {
    // Wide airy storm/stratosphere pad that thins cleanly as airDensity drops.
    pad(context, time, notes: readonly number[], duration: number, level: number, airiness: number) {
      const mix = env.mix();
      if (!mix || level <= 0.004) return;
      const perVoice = (0.042 * level) / Math.max(1, notes.length * 0.55);
      const hpHz = 120 + (1 - airiness) * 480;
      const lpHz = 1400 + airiness * 1800;

      for (const midi of notes) {
        const detunes = airiness > 0.45 ? [-7, 7] : [0];
        for (const detune of detunes) {
          playOscillatorVoice({
            context,
            time,
            stopTime: time + duration + 0.15,
            oscillatorType: 'triangle',
            frequency: midiToFreq(midi),
            detune,
            filter: {
              type: 'bandpass',
              frequency: (hpHz + lpHz) * 0.5,
              Q: 0.55 + (1 - airiness) * 0.85,
            },
            gainAutomation: [
              { type: 'set', value: 0.0005, time },
              { type: 'linearRamp', value: perVoice / detunes.length, time: time + Math.min(0.42, duration * 0.28) },
              { type: 'exponentialRamp', value: 0.0005, time: time + duration },
            ],
            destination: mix.duck,
            sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.35 * airiness + 0.12 }] : undefined,
          });
        }
      }
    },

    // Sub-bass pulse: warm and full down low, shorter and drier in thin air.
    bass(context, time, midi: number, duration: number, level: number, warmth: number) {
      const mix = env.mix();
      if (!mix || level <= 0.005) return;
      const freq = midiToFreq(midi);
      playOscillatorVoice({
        context,
        time,
        stopTime: time + duration + 0.04,
        oscillatorType: warmth > 0.4 ? 'triangle' : 'sine',
        frequency: freq,
        filter: { type: 'lowpass', frequency: 260 + warmth * 420, Q: 0.8 },
        gainAutomation: [
          { type: 'set', value: 0.001, time },
          { type: 'linearRamp', value: 0.14 * level, time: time + 0.012 },
          { type: 'exponentialRamp', value: 0.001, time: time + duration },
        ],
        destination: mix.duck,
      });
    },

    // Kick drum: deep airy pulse down low -> dry mechanical steel-conducted thump in vacuum!
    kick(context, time, velocity: number, tightness: number) {
      const mix = env.mix();
      if (!mix) return;
      const decay = 0.24 - tightness * 0.12;
      const startHz = 128 + tightness * 26;
      const endHz = 42 - tightness * 6;
      playOscillatorVoice({
        context,
        time,
        stopTime: time + decay + 0.03,
        oscillatorType: 'sine',
        frequency: startHz,
        frequencyAutomation: [
          { type: 'set', value: startHz, time },
          { type: 'exponentialRamp', value: endHz, time: time + 0.075 },
        ],
        gainAutomation: [
          { type: 'set', value: 0.28 * velocity, time },
          { type: 'exponentialRamp', value: 0.001, time: time + decay },
        ],
        destination: mix.music,
      });
      mix.duckAt(time, 0.22 * velocity * (1 - tightness * 0.5), 0.14);
    },

    // Brushed airy snare down in the weather -> crisp dry rim tick in stratosphere.
    snare(context, time, velocity: number, airiness: number) {
      const mix = env.mix();
      if (!mix) return;
      // Body snap
      playOscillatorVoice({
        context,
        time,
        stopTime: time + 0.1,
        oscillatorType: 'triangle',
        frequency: 210 + (1 - airiness) * 140,
        frequencyAutomation: [
          { type: 'set', value: 230 + (1 - airiness) * 150, time },
          { type: 'exponentialRamp', value: 120, time: time + 0.06 },
        ],
        gainAutomation: [
          { type: 'set', value: 0.08 * velocity, time },
          { type: 'exponentialRamp', value: 0.001, time: time + 0.085 },
        ],
        destination: mix.music,
      });
      if (mix.noiseBuffer && airiness > 0.15) {
        playNoiseHit({
          context,
          buffer: mix.noiseBuffer,
          time,
          velocity: 0.11 * velocity * airiness,
          decay: 0.06 + airiness * 0.12,
          filterType: 'bandpass',
          frequency: 1900 + airiness * 900,
          destination: mix.music,
        });
      }
    },

    // Airy wind-shaker / crisp telemetry hat.
    hat(context, time, velocity: number, open: boolean, airiness: number) {
      const mix = env.mix();
      if (!mix?.noiseBuffer || airiness <= 0.05) return;
      playNoiseHit({
        context,
        buffer: mix.noiseBuffer,
        time,
        velocity: (open ? 0.055 : 0.036) * velocity * airiness,
        decay: open ? 0.13 * airiness : 0.035,
        filterType: 'highpass',
        frequency: 6200 + (1 - airiness) * 2600,
        destination: mix.music,
      });
    },

    // Flowing sky arpeggio / high orbital glass ping.
    arp(context, time, midi: number, velocity: number, decay: number, cutoff: number) {
      const mix = env.mix();
      if (!mix) return;
      chimeVoice.play({
        context,
        time,
        midi,
        gain: 0.082 * velocity,
        decay,
        cutoff,
        destination: mix.duck,
        reverbSend: mix.reverbSend,
        delaySend: mix.delaySend,
      });
    },

    // Structure-borne mechanical tether clang during The Derrick boss fight.
    tetherClang(context, time, midi: number, intensity: number) {
      const mix = env.mix();
      if (!mix) return;
      const base = midiToFreq(midi);
      for (const [ratio, amp, dec] of [[1, 0.11, 0.42], [2.76, 0.045, 0.26], [4.18, 0.02, 0.16]] as const) {
        playOscillatorVoice({
          context,
          time,
          stopTime: time + dec + 0.04,
          oscillatorType: 'triangle',
          frequency: base * ratio,
          filter: { type: 'bandpass', frequency: base * ratio * 1.1, Q: 2.2 },
          gainAutomation: [
            { type: 'set', value: amp * intensity, time },
            { type: 'exponentialRamp', value: 0.001, time: time + dec },
          ],
          destination: mix.music,
          sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.15 }] : undefined,
        });
      }
    },

    // Quiet orbital docking chime / pressurized latch lock.
    dockChime(context, time, notes: readonly number[], level: number) {
      const mix = env.mix();
      if (!mix) return;
      notes.forEach((midi, i) => {
        const at = time + i * 0.055;
        playOscillatorVoice({
          context,
          time: at,
          stopTime: at + 2.4,
          oscillatorType: 'sine',
          frequency: midiToFreq(midi),
          gainAutomation: [
            { type: 'set', value: 0.0005, time: at },
            { type: 'linearRamp', value: 0.055 * level, time: at + 0.04 },
            { type: 'exponentialRamp', value: 0.0005, time: at + 2.3 },
          ],
          destination: mix.music,
          sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.42 }] : undefined,
        });
      });
    },

    // ---- Player musical action voices ----

    playerNote(context, time, midi: number, spec: SkyhookPlayerTimbre, gainScale: number) {
      const mix = env.mix();
      if (!mix) return;
      tonalVoice.play({
        context,
        time,
        midi,
        spec,
        gainScale,
        destination: mix.sfx,
        reverbSend: mix.reverbSend,
        delaySend: mix.delaySend,
      });
    },

    playerFire(context, time, midi: number, spec: SkyhookFireTimbre, weight: number) {
      const mix = env.mix();
      if (!mix) return;
      const startFreq = midiToFreq(midi);
      const endFreq = midiToFreq(midi - spec.fallSemitones);
      playOscillatorVoice({
        context,
        time,
        stopTime: time + 0.16,
        oscillatorType: spec.oscillator,
        frequency: startFreq,
        frequencyAutomation: [
          { type: 'set', value: startFreq, time },
          { type: 'exponentialRamp', value: Math.max(60, endFreq), time: time + 0.12 },
        ],
        filter: { type: 'lowpass', frequency: spec.cutoff, Q: 1.1 },
        gainAutomation: [
          { type: 'set', value: spec.gain * weight, time },
          { type: 'exponentialRamp', value: 0.001, time: time + 0.14 },
        ],
        destination: mix.sfx,
      });
      if (mix.noiseBuffer && spec.airNoise > 0.005) {
        playNoiseHit({
          context,
          buffer: mix.noiseBuffer,
          time,
          velocity: spec.airNoise * weight,
          decay: 0.045,
          filterType: 'bandpass',
          frequency: 2400,
          destination: mix.sfx,
        });
      }
    },

    // Utilitarian avionics "LOCK DENIED" double beep on rejected release.
    rejectBeep(context, time) {
      const mix = env.mix();
      if (!mix) return;
      for (const [offset, freq] of [[0, 310], [0.085, 232]] as const) {
        const at = time + offset;
        playOscillatorVoice({
          context,
          time: at,
          stopTime: at + 0.09,
          oscillatorType: 'square',
          frequency: freq,
          filter: { type: 'bandpass', frequency: 900, Q: 1.4 },
          gainAutomation: [
            { type: 'set', value: 0.075, time: at },
            { type: 'exponentialRamp', value: 0.001, time: at + 0.075 },
          ],
          destination: mix.sfx,
        });
      }
    },

    // Heavy metallic climber-car / hull impact + brief cockpit warning chirp.
    hullImpact(context, time, severe: boolean) {
      const mix = env.mix();
      if (!mix) return;
      const gain = severe ? 0.32 : 0.22;
      playOscillatorVoice({
        context,
        time,
        stopTime: time + (severe ? 0.55 : 0.34),
        oscillatorType: 'triangle',
        frequency: 115,
        frequencyAutomation: [
          { type: 'set', value: 135, time },
          { type: 'exponentialRamp', value: 34, time: time + 0.24 },
        ],
        gainAutomation: [
          { type: 'set', value: gain, time },
          { type: 'exponentialRamp', value: 0.001, time: time + (severe ? 0.5 : 0.3) },
        ],
        destination: mix.sfx,
      });
      if (mix.noiseBuffer) {
        playBufferSourceVoice({
          context,
          buffer: mix.noiseBuffer,
          time,
          stopTime: time + (severe ? 0.4 : 0.22),
          filter: { type: 'bandpass', frequency: 680, Q: 1.1 },
          gainAutomation: [
            { type: 'set', value: severe ? 0.24 : 0.15, time },
            { type: 'exponentialRamp', value: 0.001, time: time + (severe ? 0.38 : 0.2) },
          ],
          destination: mix.sfx,
        });
      }
      // Cockpit alert chirp
      playOscillatorVoice({
        context,
        time: time + 0.06,
        stopTime: time + 0.2,
        oscillatorType: 'square',
        frequency: 880,
        filter: { type: 'bandpass', frequency: 1400, Q: 2.0 },
        gainAutomation: [
          { type: 'set', value: 0.05, time: time + 0.06 },
          { type: 'exponentialRamp', value: 0.001, time: time + 0.18 },
        ],
        destination: mix.sfx,
      });
    },

    // Escalating metallic hammer on The Derrick boss hits.
    bossImpact(context, time, midi: number, progress: number) {
      const mix = env.mix();
      if (!mix) return;
      const freq = midiToFreq(midi);
      const gain = 0.08 + progress * 0.085;
      playOscillatorVoice({
        context,
        time,
        stopTime: time + 0.32,
        oscillatorType: 'sawtooth',
        frequency: freq,
        filter: { type: 'lowpass', frequency: 1200 + progress * 2600, Q: 2.2 },
        gainAutomation: [
          { type: 'set', value: gain, time },
          { type: 'exponentialRamp', value: 0.001, time: time + 0.28 },
        ],
        destination: mix.sfx,
        sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.22 }] : undefined,
      });
      playOscillatorVoice({
        context,
        time,
        stopTime: time + 0.2,
        oscillatorType: 'sine',
        frequency: freq * 2.5,
        gainAutomation: [
          { type: 'set', value: 0.03 + progress * 0.04, time },
          { type: 'exponentialRamp', value: 0.001, time: time + 0.18 },
        ],
        destination: mix.sfx,
      });
    },

    // Boss death: structural collapse rumble + clear high orbital release chord.
    bossFinale(context, time) {
      const mix = env.mix();
      if (!mix) return;
      mix.duckAt(time, 0.65, 0.8);
      // Low structural break
      playOscillatorVoice({
        context,
        time,
        stopTime: time + 1.2,
        oscillatorType: 'triangle',
        frequency: 95,
        frequencyAutomation: [
          { type: 'set', value: 110, time },
          { type: 'exponentialRamp', value: 28, time: time + 0.9 },
        ],
        gainAutomation: [
          { type: 'set', value: 0.28, time },
          { type: 'exponentialRamp', value: 0.001, time: time + 1.15 },
        ],
        destination: mix.sfx,
      });
      // Open Dmaj9 clear-sky release chord
      const chord = [62, 69, 73, 76, 81];
      chord.forEach((midi, idx) => {
        const at = time + 0.14 + idx * 0.045;
        playOscillatorVoice({
          context,
          time: at,
          stopTime: at + 2.2,
          oscillatorType: 'sine',
          frequency: midiToFreq(midi),
          gainAutomation: [
            { type: 'set', value: 0.001, time: at },
            { type: 'linearRamp', value: 0.068, time: at + 0.03 },
            { type: 'exponentialRamp', value: 0.0008, time: at + 2.1 },
          ],
          destination: mix.sfx,
          sends: mix.reverbSend ? [{ destination: mix.reverbSend, gain: 0.45 }] : undefined,
        });
      });
    },
  });
}
