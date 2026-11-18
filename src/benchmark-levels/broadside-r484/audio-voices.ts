import { defineInstruments, type MixBus } from '../../engine/audio-kit';
import type { AudioTraceSink } from '../../engine/audio-trace';
import { midiToFreq } from '../../engine/music';

// The pit orchestra, built from oscillators and noise: string sections
// (sustained, tremolo, and spiccato), horns and trumpets with a blown
// filter attack, low brass, timpani, field drum, cymbals, glockenspiel,
// harp, and the flank's guns. Leaves only — what is played, when, and how
// loud is audio.ts.

export type BroadsideVoiceEnvironment = {
  trace?: AudioTraceSink;
  context(): AudioContext | null;
  mix(): MixBus | null;
};

export type Rumble = {
  /** Fade the engine bed toward a level over `seconds`, starting at `time`. */
  setLevel(level: number, time: number, seconds: number): void;
};

/** A low engine bed under everything; the eye of the battle pulls it almost to nothing. */
export function installRumble(context: AudioContext, mix: MixBus): Rumble | null {
  if (!mix.noiseBuffer) return null;
  const source = context.createBufferSource();
  source.buffer = mix.noiseBuffer;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 110;
  filter.Q.value = 0.7;
  const gain = context.createGain();
  gain.gain.value = 0.05;
  source.connect(filter).connect(gain).connect(mix.music);
  source.start();
  return {
    setLevel(level, time, seconds) {
      gain.gain.setTargetAtTime(level, time, Math.max(0.02, seconds / 3));
    },
  };
}

export function createBroadsideVoices(environment: BroadsideVoiceEnvironment) {
  const music = () => environment.mix()?.duck ?? environment.mix()?.music ?? null;
  const sfx = () => environment.mix()?.sfx ?? null;
  const hall = () => environment.mix()?.reverbSend ?? null;

  function send(context: AudioContext, node: AudioNode, amount: number) {
    const reverb = hall();
    if (!reverb || amount <= 0) return;
    const gain = context.createGain();
    gain.gain.value = amount;
    node.connect(gain).connect(reverb);
  }

  function noise(
    context: AudioContext,
    time: number,
    level: number,
    decay: number,
    type: BiquadFilterType,
    frequency: number,
    destination: AudioNode,
    options: { attack?: number; reverb?: number; q?: number } = {},
  ) {
    const buffer = environment.mix()?.noiseBuffer;
    if (!buffer || level <= 0) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    if (options.q !== undefined) filter.Q.value = options.q;
    const gain = context.createGain();
    const attack = options.attack ?? 0;
    if (attack > 0) {
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(level, time + attack);
    } else {
      gain.gain.setValueAtTime(level, time);
    }
    gain.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay);
    source.connect(filter).connect(gain).connect(destination);
    if (options.reverb) send(context, gain, options.reverb);
    source.start(time, Math.random() * 1.2);
    source.stop(time + attack + decay + 0.05);
  }

  // One blown note: a saw (plus a little square for body) through a low-pass
  // that opens with the attack, the way a brass player's tone brightens as
  // the note speaks. `bright` 0 is a stopped horn, 1 a trumpet at full cry.
  function blown(
    context: AudioContext,
    time: number,
    midi: number,
    duration: number,
    level: number,
    bright: number,
    destination: AudioNode,
    reverb: number,
  ) {
    const frequency = midiToFreq(midi);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.1 + bright * 1.4;
    const peak = Math.min(9000, frequency * (2.2 + bright * 5.5) + 300);
    const body = Math.min(7000, frequency * (1.5 + bright * 3.2) + 200);
    const attack = 0.018 + (1 - bright) * 0.03;
    filter.frequency.setValueAtTime(frequency * 0.9, time);
    filter.frequency.exponentialRampToValueAtTime(peak, time + attack + 0.02);
    filter.frequency.exponentialRampToValueAtTime(body, time + Math.min(duration, attack + 0.16));
    const gain = context.createGain();
    const release = Math.min(0.14, duration * 0.4);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(level, time + attack);
    gain.gain.setValueAtTime(level * 0.86, time + Math.max(attack, duration - release));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.03);
    for (const [type, detune, weight] of [['sawtooth', -5, 1], ['sawtooth', 6, 0.8], ['square', 0, 0.22]] as const) {
      const osc = context.createOscillator();
      osc.type = type;
      osc.frequency.value = frequency;
      osc.detune.value = detune;
      const voice = context.createGain();
      voice.gain.value = weight;
      // A slow vibrato that only arrives on held notes.
      if (duration > 0.42) {
        const lfo = context.createOscillator();
        lfo.frequency.value = 5.4;
        const depth = context.createGain();
        depth.gain.setValueAtTime(0, time);
        depth.gain.linearRampToValueAtTime(frequency * 0.006, time + 0.4);
        lfo.connect(depth).connect(osc.frequency);
        lfo.start(time);
        lfo.stop(time + duration + 0.1);
      }
      osc.connect(voice).connect(filter);
      osc.start(time);
      osc.stop(time + duration + 0.08);
    }
    filter.connect(gain).connect(destination);
    send(context, gain, reverb);
  }

  // A string section on one pitch: detuned saws, bowed in rather than struck.
  function bowed(
    context: AudioContext,
    time: number,
    midi: number,
    duration: number,
    level: number,
    bright: number,
    tremolo: boolean,
    destination: AudioNode,
    reverb: number,
  ) {
    const frequency = midiToFreq(midi);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(8000, 700 + bright * 3400 + frequency * 1.5);
    filter.Q.value = 0.6;
    const gain = context.createGain();
    const attack = Math.min(0.22, duration * 0.3);
    const release = Math.min(0.3, duration * 0.35);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(level, time + attack);
    gain.gain.setValueAtTime(level, time + Math.max(attack, duration - release));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.05);
    let output: AudioNode = gain;
    if (tremolo) {
      // Bowed tremolo: the section shivers at a sixteenth-ish rate.
      const shiver = context.createGain();
      shiver.gain.value = 0.62;
      const lfo = context.createOscillator();
      lfo.type = 'triangle';
      lfo.frequency.value = 12.5 + (midi % 5) * 0.4;
      const depth = context.createGain();
      depth.gain.value = 0.38;
      lfo.connect(depth).connect(shiver.gain);
      lfo.start(time);
      lfo.stop(time + duration + 0.1);
      gain.connect(shiver);
      output = shiver;
    }
    for (const detune of [-11, 3, 12]) {
      const osc = context.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = frequency;
      osc.detune.value = detune + Math.sin(midi * 3.7 + detune) * 3;
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + duration + 0.1);
    }
    filter.connect(gain);
    output.connect(destination);
    send(context, output, reverb);
  }

  function struck(
    context: AudioContext,
    time: number,
    partials: ReadonlyArray<readonly [ratio: number, level: number, decay: number]>,
    frequency: number,
    level: number,
    destination: AudioNode,
    reverb: number,
    type: OscillatorType = 'sine',
  ) {
    const bus = context.createGain();
    bus.gain.value = 1;
    for (const [ratio, weight, decay] of partials) {
      const osc = context.createOscillator();
      osc.type = type;
      osc.frequency.value = frequency * ratio;
      const gain = context.createGain();
      gain.gain.setValueAtTime(level * weight, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);
      osc.connect(gain).connect(bus);
      osc.start(time);
      osc.stop(time + decay + 0.03);
    }
    bus.connect(destination);
    send(context, bus, reverb);
  }

  const instruments = defineInstruments({ trace: environment.trace, context: environment.context }, {
    // ---- strings ----
    strings(context, time, midis: number[], duration: number, vel: number, bright: number, tremolo: boolean) {
      const output = music();
      if (!output) return;
      const level = (0.03 * vel) / Math.sqrt(Math.max(1, midis.length) / 3);
      for (const midi of midis) bowed(context, time, midi, duration, level, bright, tremolo, output, 0.5);
    },

    spiccato(context, time, midi: number, vel: number) {
      const output = music();
      if (!output) return;
      const frequency = midiToFreq(midi);
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(7000, 1400 + frequency * 5), time);
      filter.frequency.exponentialRampToValueAtTime(Math.max(300, frequency * 1.6), time + 0.09);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(0.085 * vel, time + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.13);
      for (const detune of [-9, 8]) {
        const osc = context.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = frequency;
        osc.detune.value = detune;
        osc.connect(filter);
        osc.start(time);
        osc.stop(time + 0.16);
      }
      filter.connect(gain).connect(output);
      send(context, gain, 0.22);
      noise(context, time, 0.012 * vel, 0.02, 'bandpass', 2600, output);
    },

    // ---- brass ----
    horn(context, time, midi: number, duration: number, vel: number) {
      const output = music();
      if (!output) return;
      blown(context, time, midi, duration, 0.085 * vel, 0.32 + vel * 0.14, output, 0.5);
    },

    trumpet(context, time, midi: number, duration: number, vel: number) {
      const output = music();
      if (!output) return;
      blown(context, time, midi, duration, 0.06 * vel, 0.72 + vel * 0.2, output, 0.42);
    },

    lowBrass(context, time, midi: number, duration: number, vel: number) {
      const output = music();
      if (!output) return;
      blown(context, time, midi, duration, 0.11 * vel, 0.2 + vel * 0.22, output, 0.35);
      blown(context, time, midi - 12, duration, 0.07 * vel, 0.12, output, 0.2);
    },

    // ---- percussion ----
    timpani(context, time, midi: number, vel: number) {
      const output = music();
      if (!output) return;
      const frequency = midiToFreq(midi);
      const osc = context.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequency * 1.55, time);
      osc.frequency.exponentialRampToValueAtTime(frequency, time + 0.045);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.34 * vel, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.5 + vel * 0.4);
      osc.connect(gain).connect(output);
      send(context, gain, 0.3);
      osc.start(time);
      osc.stop(time + 1.0);
      struck(context, time, [[1.5, 0.3, 0.22], [2.0, 0.16, 0.14]], frequency, 0.3 * vel, output, 0.2, 'triangle');
      noise(context, time, 0.11 * vel, 0.05, 'lowpass', 520, output);
    },

    bassDrum(context, time, vel: number) {
      const output = music();
      if (!output) return;
      const osc = context.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92, time);
      osc.frequency.exponentialRampToValueAtTime(36, time + 0.16);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.5 * vel, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.75);
      osc.connect(gain).connect(output);
      send(context, gain, 0.25);
      osc.start(time);
      osc.stop(time + 0.8);
      noise(context, time, 0.16 * vel, 0.12, 'lowpass', 260, output);
    },

    snare(context, time, vel: number) {
      const output = music();
      if (!output) return;
      noise(context, time, 0.11 * vel, 0.085, 'bandpass', 2100, output, { reverb: 0.25, q: 0.8 });
      noise(context, time, 0.05 * vel, 0.035, 'highpass', 5400, output);
      struck(context, time, [[1, 1, 0.06], [1.6, 0.5, 0.04]], 196, 0.07 * vel, output, 0, 'triangle');
    },

    cymbal(context, time, vel: number) {
      const output = music();
      if (!output) return;
      noise(context, time, 0.1 * vel, 1.5, 'highpass', 4800, output, { reverb: 0.5 });
      noise(context, time, 0.06 * vel, 0.9, 'bandpass', 8200, output, { q: 0.7 });
    },

    /** Suspended-cymbal roll: swells for `duration`, then cuts. */
    swell(context, time, duration: number, vel: number) {
      const output = music();
      if (!output) return;
      noise(context, time, 0.11 * vel, 0.12, 'highpass', 3600, output, { attack: duration, reverb: 0.5 });
      noise(context, time, 0.05 * vel, 0.1, 'bandpass', 900, output, { attack: duration, q: 0.6 });
    },

    // ---- colour ----
    glock(context, time, midi: number, vel: number) {
      const output = music();
      if (!output) return;
      struck(context, time, [[1, 1, 0.7], [2.76, 0.42, 0.35], [5.4, 0.2, 0.16]], midiToFreq(midi), 0.06 * vel, output, 0.5);
    },

    harp(context, time, midi: number, vel: number) {
      const output = music();
      if (!output) return;
      struck(context, time, [[1, 1, 0.8], [2, 0.4, 0.4], [3, 0.16, 0.2]], midiToFreq(midi), 0.07 * vel, output, 0.4, 'triangle');
    },

    // ---- the flank's guns ----
    cannon(context, time, vel: number) {
      const output = music();
      const mix = environment.mix();
      if (!output || !mix) return;
      const osc = context.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(150, time);
      osc.frequency.exponentialRampToValueAtTime(32, time + 0.3);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.5 * vel, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.6);
      osc.connect(gain).connect(mix.music);
      send(context, gain, 0.4);
      osc.start(time);
      osc.stop(time + 0.65);
      noise(context, time, 0.2 * vel, 0.3, 'lowpass', 1400, mix.music, { reverb: 0.5 });
      noise(context, time, 0.1 * vel, 0.05, 'highpass', 3000, mix.music);
      if (vel > 0.8) mix.duckAt(time, 0.6, 0.3);
    },
  });

  // ---- the player's instruments: on the SFX bus, into the same hall ----

  /** Staccato trumpet: the soloist's voice for kills. */
  function soloBrass(time: number, midi: number, duration: number, level: number, bright: number, reverb: number) {
    const context = environment.context();
    const output = sfx();
    if (!context || !output) return;
    blown(context, time, midi, duration, level, bright, output, reverb);
  }

  /** Bell family for the soloist: glockenspiel when `ring` is short, celesta/tubular as it lengthens. */
  function soloBell(time: number, midi: number, level: number, ring: number, reverb: number) {
    const context = environment.context();
    const output = sfx();
    if (!context || !output) return;
    struck(context, time, [[1, 1, ring], [2.76, 0.4, ring * 0.5], [5.4, 0.18, ring * 0.25]], midiToFreq(midi), level, output, reverb);
  }

  /** Harp/pizzicato pluck: locks. */
  function soloPluck(time: number, midi: number, level: number, reverb: number) {
    const context = environment.context();
    const output = sfx();
    if (!context || !output) return;
    struck(context, time, [[1, 1, 0.32], [2, 0.5, 0.16], [4, 0.14, 0.07]], midiToFreq(midi), level, output, reverb, 'triangle');
  }

  function soloNoise(time: number, level: number, decay: number, type: BiquadFilterType, frequency: number, reverb = 0) {
    const context = environment.context();
    const output = sfx();
    if (!context || !output) return;
    noise(context, time, level, decay, type, frequency, output, { reverb });
  }

  /** A drum on the SFX bus: timpani weight for the player's big moments. */
  function soloDrum(time: number, midi: number, level: number) {
    const context = environment.context();
    const output = sfx();
    if (!context || !output) return;
    const frequency = midiToFreq(midi);
    const osc = context.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency * 1.5, time);
    osc.frequency.exponentialRampToValueAtTime(frequency, time + 0.04);
    const gain = context.createGain();
    gain.gain.setValueAtTime(level, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.55);
    osc.connect(gain).connect(output);
    send(context, gain, 0.3);
    osc.start(time);
    osc.stop(time + 0.6);
  }

  return { ...instruments, soloBrass, soloBell, soloPluck, soloNoise, soloDrum };
}

export type BroadsideVoices = ReturnType<typeof createBroadsideVoices>;
