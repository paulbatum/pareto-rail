import { defineInstruments, playBufferSourceVoice, playOscillatorVoice, type MixBus } from '../../engine/audio-kit';
import type { AudioTraceSink } from '../../engine/audio-trace';
import { midiToFreq } from '../../engine/music';

// Leaf: synth voice construction and the level's signal path. Nothing here
// knows what bar it is — the score (audio.ts) decides every note, level and
// automation target.
//
// Signal path: every musical voice enters `musicIn` and passes the "air"
// lowpass before the mix bus; player sounds enter `sfxIn` and pass a gentler
// one. Reverb and delay are the shared mix sends. The score closes the air
// filter and pulls the sends down as the climb leaves the atmosphere, so the
// whole mix — player included — dries out and dulls with altitude.

export type SkyhookBuses = {
  musicIn: GainNode;
  airFilter: BiquadFilterNode;
  sfxIn: GainNode;
  sfxFilter: BiquadFilterNode;
  /** Wind and rain: the weather bed, present only below the cloud deck. */
  stormGain: GainNode;
};

export function createSkyhookBuses(context: AudioContext, mix: MixBus): SkyhookBuses {
  const musicIn = context.createGain();
  const airFilter = context.createBiquadFilter();
  airFilter.type = 'lowpass';
  airFilter.frequency.value = 16000;
  airFilter.Q.value = 0.4;
  musicIn.connect(airFilter).connect(mix.duck);

  const sfxIn = context.createGain();
  const sfxFilter = context.createBiquadFilter();
  sfxFilter.type = 'lowpass';
  sfxFilter.frequency.value = 17000;
  sfxFilter.Q.value = 0.3;
  sfxIn.connect(sfxFilter).connect(mix.sfx);

  const stormGain = context.createGain();
  stormGain.gain.value = 0;
  stormGain.connect(musicIn);
  if (mix.reverbSend) {
    const stormVerb = context.createGain();
    stormVerb.gain.value = 0.35;
    stormGain.connect(stormVerb).connect(mix.reverbSend);
  }

  if (mix.noiseBuffer) {
    // Wind: band-passed noise whose centre and level wander on slow LFOs.
    const wind = context.createBufferSource();
    wind.buffer = mix.noiseBuffer;
    wind.loop = true;
    const windBand = context.createBiquadFilter();
    windBand.type = 'bandpass';
    windBand.frequency.value = 460;
    windBand.Q.value = 0.7;
    const windGain = context.createGain();
    windGain.gain.value = 0.2;
    const gust = context.createOscillator();
    gust.frequency.value = 0.19;
    const gustDepth = context.createGain();
    gustDepth.gain.value = 240;
    gust.connect(gustDepth).connect(windBand.frequency);
    const swell = context.createOscillator();
    swell.frequency.value = 0.31;
    const swellDepth = context.createGain();
    swellDepth.gain.value = 0.08;
    swell.connect(swellDepth).connect(windGain.gain);
    wind.connect(windBand).connect(windGain).connect(stormGain);
    wind.start();
    gust.start();
    swell.start();

    // Rain on the hull: a thin high hiss.
    const rain = context.createBufferSource();
    rain.buffer = mix.noiseBuffer;
    rain.loop = true;
    rain.playbackRate.value = 1.31;
    const rainBand = context.createBiquadFilter();
    rainBand.type = 'highpass';
    rainBand.frequency.value = 5200;
    const rainGain = context.createGain();
    rainGain.gain.value = 0.035;
    rain.connect(rainBand).connect(rainGain).connect(stormGain);
    rain.start();
  }

  return { musicIn, airFilter, sfxIn, sfxFilter, stormGain };
}

export type SkyhookTone = {
  oscillator: OscillatorType;
  decay: number;
  cutoff: number;
  gain: number;
  /** Level of the upper partial that makes a note ring like struck metal. */
  partial: number;
  click: number;
  reverb: number;
  delay: number;
};

export type SkyhookVoiceEnvironment = {
  trace?: AudioTraceSink;
  context(): AudioContext | null;
  mix(): MixBus | null;
  buses(): SkyhookBuses | null;
};

export function createSkyhookVoices(environment: SkyhookVoiceEnvironment) {
  const music = () => environment.buses()?.musicIn ?? null;
  const sfx = () => environment.buses()?.sfxIn ?? null;
  const sends = (reverb: number, delay: number) => {
    const mix = environment.mix();
    const list: Array<{ destination: AudioNode; gain: number }> = [];
    if (mix?.reverbSend && reverb > 0) list.push({ destination: mix.reverbSend, gain: reverb });
    if (mix?.delaySend && delay > 0) list.push({ destination: mix.delaySend, gain: delay });
    return list;
  };

  function noise(
    context: AudioContext,
    time: number,
    level: number,
    decay: number,
    type: BiquadFilterType,
    frequency: number,
    destination: AudioNode,
    sweepTo?: number,
    attack = 0,
  ) {
    const buffer = environment.mix()?.noiseBuffer;
    if (!buffer) return;
    playBufferSourceVoice({
      context,
      buffer,
      time,
      stopTime: time + attack + decay + 0.05,
      loop: true,
      filter: {
        type,
        frequency,
        Q: type === 'bandpass' ? 1.1 : 0.7,
        frequencyAutomation: sweepTo ? [{ type: 'exponentialRamp', value: sweepTo, time: time + attack + decay }] : undefined,
      },
      gainAutomation: attack > 0
        ? [
            { type: 'set', value: 0.0001, time },
            { type: 'exponentialRamp', value: level, time: time + attack },
            { type: 'exponentialRamp', value: 0.0001, time: time + attack + decay },
          ]
        : [
            { type: 'set', value: level, time },
            { type: 'exponentialRamp', value: 0.0001, time: time + decay },
          ],
      destination,
    });
  }

  const instruments = defineInstruments(environment, {
    kick(context, time, vel: number) {
      const out = music();
      if (!out) return;
      playOscillatorVoice({
        context, time, stopTime: time + 0.3, oscillatorType: 'sine', frequency: 132,
        frequencyAutomation: [{ type: 'exponentialRamp', value: 44, time: time + 0.11 }],
        gainAutomation: [{ type: 'set', value: 0.5 * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + 0.26 }],
        destination: out,
      });
      noise(context, time, 0.05 * vel, 0.02, 'highpass', 2500, out);
    },
    clap(context, time, vel: number) {
      const out = music();
      if (!out) return;
      for (const [offset, level] of [[0, 0.5], [0.011, 0.7], [0.024, 1]] as const) {
        noise(context, time + offset, 0.11 * vel * level, 0.13, 'bandpass', 1500, out);
      }
      const verb = environment.mix()?.reverbSend;
      if (verb) noise(context, time + 0.024, 0.06 * vel, 0.2, 'bandpass', 1700, verb);
    },
    hat(context, time, vel: number, decay: number) {
      const out = music();
      if (out) noise(context, time, vel, decay, 'highpass', 8200, out);
    },
    rim(context, time, vel: number) {
      const out = music();
      if (!out) return;
      playOscillatorVoice({
        context, time, stopTime: time + 0.06, oscillatorType: 'triangle', frequency: 820,
        gainAutomation: [{ type: 'set', value: 0.09 * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + 0.045 }],
        destination: out, sends: sends(0.2, 0.12),
      });
    },
    bass(context, time, midi: number, vel: number, length: number) {
      const out = music();
      if (!out) return;
      const frequency = midiToFreq(midi);
      playOscillatorVoice({
        context, time, stopTime: time + length + 0.05, oscillatorType: 'sawtooth', frequency,
        filter: { type: 'lowpass', frequency: 760, Q: 1.4, frequencyAutomation: [{ type: 'exponentialRamp', value: 190, time: time + length }] },
        gainAutomation: [{ type: 'set', value: 0.0001, time }, { type: 'linearRamp', value: 0.16 * vel, time: time + 0.008 }, { type: 'exponentialRamp', value: 0.001, time: time + length }],
        destination: out,
      });
      playOscillatorVoice({
        context, time, stopTime: time + length + 0.05, oscillatorType: 'sine', frequency,
        gainAutomation: [{ type: 'set', value: 0.0001, time }, { type: 'linearRamp', value: 0.22 * vel, time: time + 0.008 }, { type: 'exponentialRamp', value: 0.001, time: time + length }],
        destination: out,
      });
    },
    pad(context, time, notes: number[], duration: number, vel: number, bright: number) {
      const out = music();
      if (!out) return;
      const attack = Math.min(0.9, duration * 0.3);
      for (const [index, midi] of notes.entries()) {
        for (const detune of [-9, 8]) {
          playOscillatorVoice({
            context, time, stopTime: time + duration + 0.1, oscillatorType: 'sawtooth', frequency: midiToFreq(midi), detune: detune + index * 1.5,
            filter: { type: 'lowpass', frequency: bright, Q: 0.5 },
            gainAutomation: [
              { type: 'set', value: 0.0001, time },
              { type: 'linearRamp', value: 0.022 * vel, time: time + attack },
              { type: 'set', value: 0.022 * vel, time: time + duration * 0.7 },
              { type: 'linearRamp', value: 0.0001, time: time + duration },
            ],
            destination: out, sends: sends(0.55, 0.1),
          });
        }
      }
    },
    glassPad(context, time, notes: number[], duration: number, vel: number) {
      const out = music();
      if (!out) return;
      for (const [index, midi] of notes.entries()) {
        playOscillatorVoice({
          context, time, stopTime: time + duration + 0.1, oscillatorType: index % 2 === 0 ? 'sine' : 'triangle', frequency: midiToFreq(midi), detune: index * 2.5 - 3,
          gainAutomation: [
            { type: 'set', value: 0.0001, time },
            { type: 'linearRamp', value: 0.034 * vel, time: time + Math.min(1.2, duration * 0.35) },
            { type: 'set', value: 0.034 * vel, time: time + duration * 0.6 },
            { type: 'linearRamp', value: 0.0001, time: time + duration },
          ],
          destination: out, sends: sends(0.5, 0),
        });
      }
    },
    arp(context, time, midi: number, vel: number, bright: number) {
      const out = music();
      if (!out) return;
      playOscillatorVoice({
        context, time, stopTime: time + 0.2, oscillatorType: 'triangle', frequency: midiToFreq(midi),
        gainAutomation: [{ type: 'set', value: 0.085 * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + 0.17 }],
        destination: out, sends: sends(0.3, 0.36),
      });
      playOscillatorVoice({
        context, time, stopTime: time + 0.12, oscillatorType: 'square', frequency: midiToFreq(midi),
        filter: { type: 'lowpass', frequency: bright, frequencyAutomation: [{ type: 'exponentialRamp', value: 700, time: time + 0.09 }] },
        gainAutomation: [{ type: 'set', value: 0.03 * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + 0.1 }],
        destination: out, sends: sends(0.12, 0.25),
      });
    },
    bell(context, time, midi: number, vel: number, decay: number) {
      const out = music();
      if (!out) return;
      const frequency = midiToFreq(midi);
      playOscillatorVoice({
        context, time, stopTime: time + decay + 0.05, oscillatorType: 'sine', frequency,
        gainAutomation: [{ type: 'set', value: 0.085 * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + decay }],
        destination: out, sends: sends(0.6, 0.28),
      });
      playOscillatorVoice({
        context, time, stopTime: time + decay * 0.5 + 0.05, oscillatorType: 'sine', frequency: frequency * 2.76,
        gainAutomation: [{ type: 'set', value: 0.022 * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + decay * 0.45 }],
        destination: out, sends: sends(0.5, 0.2),
      });
    },
    pulse(context, time, midi: number, vel: number) {
      const out = music();
      if (!out) return;
      playOscillatorVoice({
        context, time, stopTime: time + 0.34, oscillatorType: 'sine', frequency: midiToFreq(midi),
        gainAutomation: [{ type: 'set', value: 0.0001, time }, { type: 'linearRamp', value: 0.2 * vel, time: time + 0.012 }, { type: 'exponentialRamp', value: 0.001, time: time + 0.3 }],
        destination: out,
      });
    },
    thunder(context, time, vel: number) {
      const out = music();
      if (!out) return;
      // A crack, then the roll coming back off the cloud.
      noise(context, time, 0.2 * vel, 0.18, 'bandpass', 1300, out, 500);
      noise(context, time + 0.05, 0.42 * vel, 2.6, 'lowpass', 260, out, 70);
      const verb = environment.mix()?.reverbSend;
      if (verb) noise(context, time + 0.05, 0.25 * vel, 1.6, 'lowpass', 420, verb, 120);
      playOscillatorVoice({
        context, time, stopTime: time + 1.9, oscillatorType: 'sine', frequency: 58,
        frequencyAutomation: [{ type: 'exponentialRamp', value: 36, time: time + 1.6 }],
        gainAutomation: [{ type: 'set', value: 0.3 * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + 1.8 }],
        destination: out,
      });
    },
    riser(context, time, duration: number, vel: number) {
      const out = music();
      if (out) noise(context, time, 0.16 * vel, 0.08, 'bandpass', 500, out, 6200, duration);
    },
    impact(context, time, vel: number) {
      const out = music();
      if (!out) return;
      playOscillatorVoice({
        context, time, stopTime: time + 1.0, oscillatorType: 'sine', frequency: 96,
        frequencyAutomation: [{ type: 'exponentialRamp', value: 30, time: time + 0.5 }],
        gainAutomation: [{ type: 'set', value: 0.5 * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + 0.9 }],
        destination: out,
      });
      noise(context, time, 0.22 * vel, 0.5, 'lowpass', 2400, out, 300);
    },
    crash(context, time, vel: number) {
      const out = music();
      if (!out) return;
      noise(context, time, 0.14 * vel, 1.7, 'highpass', 4600, out);
      const verb = environment.mix()?.reverbSend;
      if (verb) noise(context, time, 0.08 * vel, 1.2, 'highpass', 5200, verb);
    },
    // The Breaker's step, heard through the tether: all body, no air.
    thud(context, time, midi: number, vel: number) {
      const out = music();
      if (!out) return;
      const frequency = midiToFreq(midi);
      playOscillatorVoice({
        context, time, stopTime: time + 0.5, oscillatorType: 'sine', frequency: frequency * 2,
        frequencyAutomation: [{ type: 'exponentialRamp', value: frequency * 0.5, time: time + 0.16 }],
        gainAutomation: [{ type: 'set', value: 0.62 * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + 0.42 }],
        destination: out,
      });
      noise(context, time, 0.16 * vel, 0.06, 'lowpass', 520, out);
    },
    // The tether itself, struck: a low string with an inharmonic shimmer that sags in pitch.
    twang(context, time, midi: number, duration: number, vel: number) {
      const out = music();
      if (!out) return;
      const frequency = midiToFreq(midi);
      for (const [ratio, level, type] of [[1, 0.2, 'sawtooth'], [2.02, 0.07, 'triangle'], [3.11, 0.035, 'sine']] as const) {
        playOscillatorVoice({
          context, time, stopTime: time + duration + 0.1, oscillatorType: type, frequency: frequency * ratio * 1.04,
          frequencyAutomation: [{ type: 'exponentialRamp', value: frequency * ratio * 0.97, time: time + duration }],
          filter: { type: 'bandpass', frequency: frequency * 5, Q: 3, frequencyAutomation: [{ type: 'exponentialRamp', value: frequency * 1.6, time: time + duration * 0.8 }] },
          gainAutomation: [{ type: 'set', value: level * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + duration }],
          destination: out, sends: sends(0.3, 0),
        });
      }
    },
    drone(context, time, notes: number[], duration: number, vel: number) {
      const out = music();
      if (!out) return;
      for (const [index, midi] of notes.entries()) {
        playOscillatorVoice({
          context, time, stopTime: time + duration + 0.1, oscillatorType: 'sine', frequency: midiToFreq(midi), detune: index % 2 === 0 ? -5 : 6,
          gainAutomation: [
            { type: 'set', value: 0.0001, time },
            { type: 'linearRamp', value: 0.05 * vel, time: time + duration * 0.4 },
            { type: 'linearRamp', value: 0.0001, time: time + duration },
          ],
          destination: out, sends: sends(0.4, 0),
        });
      }
    },
    // Dock clamps closing on the car.
    clunk(context, time, vel: number) {
      const out = music();
      if (!out) return;
      playOscillatorVoice({
        context, time, stopTime: time + 0.3, oscillatorType: 'square', frequency: 92,
        frequencyAutomation: [{ type: 'exponentialRamp', value: 55, time: time + 0.08 }],
        filter: { type: 'lowpass', frequency: 420 },
        gainAutomation: [{ type: 'set', value: 0.3 * vel, time }, { type: 'exponentialRamp', value: 0.001, time: time + 0.24 }],
        destination: out, sends: sends(0.5, 0),
      });
      noise(context, time, 0.1 * vel, 0.05, 'bandpass', 2200, out);
    },
  });

  // ---- player instruments (not traced as arrangement; scheduled live) -------------------

  function playerTone(time: number, midi: number, tone: SkyhookTone, vel: number, weight: number) {
    const context = environment.context();
    const out = sfx();
    if (!context || !out || weight < 0.02) return;
    const frequency = midiToFreq(midi);
    const level = tone.gain * vel * weight;
    playOscillatorVoice({
      context, time, stopTime: time + tone.decay + 0.05, oscillatorType: tone.oscillator, frequency,
      filter: { type: 'lowpass', frequency: tone.cutoff, frequencyAutomation: [{ type: 'exponentialRamp', value: Math.max(400, tone.cutoff * 0.4), time: time + tone.decay }] },
      gainAutomation: [{ type: 'set', value: level, time }, { type: 'exponentialRamp', value: 0.001, time: time + tone.decay }],
      destination: out, sends: sends(tone.reverb, tone.delay),
    });
    if (tone.partial > 0) {
      playOscillatorVoice({
        context, time, stopTime: time + tone.decay * 0.6 + 0.05, oscillatorType: 'sine', frequency: frequency * 2.76,
        gainAutomation: [{ type: 'set', value: level * tone.partial, time }, { type: 'exponentialRamp', value: 0.001, time: time + tone.decay * 0.55 }],
        destination: out, sends: sends(tone.reverb * 0.8, tone.delay * 0.5),
      });
    }
    if (tone.click > 0) noise(context, time, tone.click * vel * weight, 0.018, 'highpass', 5200, out);
  }

  function playerNoise(time: number, level: number, decay: number, type: BiquadFilterType, frequency: number, sweepTo?: number) {
    const context = environment.context();
    const out = sfx();
    if (!context || !out) return;
    noise(context, time, level, decay, type, frequency, out, sweepTo);
  }

  function playerOsc(
    time: number,
    type: OscillatorType,
    fromHz: number,
    toHz: number,
    level: number,
    decay: number,
    cutoff?: number,
    reverb = 0,
  ) {
    const context = environment.context();
    const out = sfx();
    if (!context || !out) return;
    playOscillatorVoice({
      context, time, stopTime: time + decay + 0.04, oscillatorType: type, frequency: fromHz,
      frequencyAutomation: fromHz === toHz ? undefined : [{ type: 'exponentialRamp', value: toHz, time: time + decay * 0.8 }],
      filter: cutoff ? { type: 'lowpass', frequency: cutoff } : undefined,
      gainAutomation: [{ type: 'set', value: level, time }, { type: 'exponentialRamp', value: 0.001, time: time + decay }],
      destination: out, sends: sends(reverb, 0),
    });
  }

  return { ...instruments, playerTone, playerNoise, playerOsc };
}

export type SkyhookVoices = ReturnType<typeof createSkyhookVoices>;
