import { defineInstruments, playBufferSourceVoice, playOscillatorVoice, type MixBus } from '../../engine/audio-kit';
import { noiseHit as noiseHitSpec, voice } from '../../engine/audio-voices';
import type { AudioTraceSink } from '../../engine/audio-trace';
import { midiToFreq } from '../../engine/music';

// Strandline's kit is water and glass. Nothing has a hard edge: the pulse is
// a soft pressure thump with a breath of pushed water in front of it, the
// pads swell in rather than strike, and everything bright is a struck-glass
// sine with a partial or two. The one ugly thing in the kit is the parasite:
// a detuned minor-second buzz and a lopsided lub-dub of a heart.

export type GlassTone = {
  oscillator: OscillatorType;
  decay: number;
  cutoff: number;
  gain: number;
  /** Semitones the note starts below pitch before blipping up (negative: starts above and falls): the droplet. */
  chirp: number;
  /** Level of the glassy upper partial. */
  partial: number;
  delay: number;
  reverb: number;
};

export type StrandVoiceEnvironment = {
  trace?: AudioTraceSink;
  context(): AudioContext | null;
  mix(): MixBus | null;
  /** Music destination: the water-clarity filter in front of the music bus. */
  music(): AudioNode | null;
};

export function createStrandlineVoices(environment: StrandVoiceEnvironment) {
  const musicOut = () => environment.music() ?? environment.mix()?.music ?? null;
  const sfxOut = () => environment.mix()?.sfx ?? environment.mix()?.master ?? null;

  const noiseHitVoice = noiseHitSpec({ filterType: 'highpass', frequency: 1000, velocity: 1, decay: 0.05 });

  function noiseHit(time: number, vel: number, decay: number, filterType: BiquadFilterType, frequency: number, destination: AudioNode) {
    const context = environment.context();
    const buffer = environment.mix()?.noiseBuffer;
    if (!context || !buffer) return;
    noiseHitVoice.play({ context, buffer, time, velocity: vel, decay, filterType, frequency, destination, offset: Math.random() * 1.5 });
  }

  function sends(delay: number, reverb: number) {
    const mix = environment.mix();
    const result: Array<{ destination: AudioNode; gain: number }> = [];
    if (mix?.delaySend && delay > 0) result.push({ destination: mix.delaySend, gain: delay });
    if (mix?.reverbSend && reverb > 0) result.push({ destination: mix.reverbSend, gain: reverb });
    return result;
  }

  // ---- music voices ----------------------------------------------------------

  const pulseBody = voice<{ vel: number; low: number }>({
    oscillators: [{ type: 'sine' }],
    duration: 0.46,
    stopPadding: 0.04,
    frequencyAutomation: (time, _frequency, { low }) => [{ type: 'exponentialRamp', value: low, time: time + 0.17 }],
    gainAutomation: (time, _gain, { vel }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'exponentialRamp', value: 0.55 * vel, time: time + 0.014 },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.46 },
    ],
  });

  const heartBody = voice<{ vel: number }>({
    oscillators: [{ type: 'triangle' }, { type: 'sine', frequencyRatio: 0.5, gain: 0.8 }],
    duration: 0.2,
    stopPadding: 0.03,
    frequencyAutomation: (time, frequency) => [{ type: 'exponentialRamp', value: frequency * 0.62, time: time + 0.11 }],
    filter: { type: 'lowpass', cutoff: 420, Q: 3 },
    gainAutomation: (time, gain, { vel }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'exponentialRamp', value: 0.27 * vel * gain, time: time + 0.008 },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.2 },
    ],
  });

  const subTone = voice<{ vel: number; length: number }>({
    oscillators: [{ type: 'sine' }],
    duration: ({ length }) => length,
    stopPadding: 0.06,
    gainAutomation: (time, _gain, { vel, length }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'exponentialRamp', value: 0.3 * vel, time: time + 0.03 },
      { type: 'exponentialRamp', value: 0.001, time: time + length },
    ],
  });

  const bassTone = voice<{ vel: number; length: number; cutoff: number }>({
    oscillators: [{ type: 'triangle', gain: 0.8 }, { type: 'sine', octave: -1, gain: 0.6 }],
    duration: ({ length }) => length,
    stopPadding: 0.05,
    filter: {
      type: 'lowpass',
      Q: 1.2,
      cutoff: ({ cutoff }) => cutoff,
      frequencyAutomation: (time, { cutoff, length }) => [{ type: 'exponentialRamp', value: Math.max(120, cutoff * 0.4), time: time + length }],
    },
    gainAutomation: (time, gain, { vel, length }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'exponentialRamp', value: 0.26 * vel * gain, time: time + 0.02 },
      { type: 'exponentialRamp', value: 0.001, time: time + length },
    ],
  });

  // Pad: every note swells in and out; two oscillators a few cents apart.
  const padTone = voice<{ vel: number; length: number; cutoff: number }>({
    oscillators: [
      { type: 'triangle', gain: 0.55, detune: -6 },
      { type: 'sine', gain: 0.6, detune: 7 },
      { type: 'sawtooth', gain: 0.12, detune: 3 },
    ],
    duration: ({ length }) => length,
    stopPadding: 0.1,
    filter: { type: 'lowpass', Q: 0.6, cutoff: ({ cutoff }) => cutoff },
    gainAutomation: (time, gain, { vel, length }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'linearRamp', value: 0.042 * vel * gain, time: time + length * 0.38 },
      { type: 'linearRamp', value: 0.032 * vel * gain, time: time + length * 0.7 },
      { type: 'linearRamp', value: 0.0001, time: time + length },
    ],
  });

  // Pluck: the photophore arpeggio. A soft sine droplet with a glass partial.
  const pluckTone = voice<{ vel: number; cutoff: number; decay: number }>({
    oscillators: [{ type: 'sine', gain: 0.8 }, { type: 'triangle', gain: 0.32 }, { type: 'sine', octave: 1, gain: 0.14 }],
    duration: ({ decay }) => decay,
    stopPadding: 0.03,
    filter: { type: 'lowpass', cutoff: ({ cutoff }) => cutoff },
    gainAutomation: (time, gain, { vel, decay }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'exponentialRamp', value: 0.1 * vel * gain, time: time + 0.006 },
      { type: 'exponentialRamp', value: 0.001, time: time + decay },
    ],
  });

  // Chime: struck glass. Inharmonic upper partial, long tail.
  const chimeTone = voice<{ vel: number; decay: number }>({
    oscillators: [
      { type: 'sine', gain: 1 },
      { type: 'sine', frequencyRatio: 2.76, gain: 0.22 },
      { type: 'sine', frequencyRatio: 5.4, gain: 0.07 },
    ],
    duration: ({ decay }) => decay,
    stopPadding: 0.05,
    gainAutomation: (time, gain, { vel, decay }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'exponentialRamp', value: 0.085 * vel * gain, time: time + 0.004 },
      { type: 'exponentialRamp', value: 0.001, time: time + decay },
    ],
  });

  // Sour: the infestation. Fed two notes a semitone apart, it beats and buzzes.
  const sourTone = voice<{ vel: number; length: number }>({
    oscillators: [{ type: 'sawtooth', gain: 0.6, detune: -9 }, { type: 'square', gain: 0.3, detune: 11 }],
    duration: ({ length }) => length,
    stopPadding: 0.1,
    filter: { type: 'bandpass', Q: 2.6, frequency: 640 },
    gainAutomation: (time, gain, { vel, length }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'linearRamp', value: 0.05 * vel * gain, time: time + length * 0.3 },
      { type: 'linearRamp', value: 0.035 * vel * gain, time: time + length * 0.8 },
      { type: 'linearRamp', value: 0.0001, time: time + length },
    ],
  });

  const bubbleTone = voice<{ vel: number }>({
    oscillators: [{ type: 'sine' }],
    duration: 0.085,
    stopPadding: 0.02,
    frequencyAutomation: (time, frequency) => [{ type: 'exponentialRamp', value: frequency * 1.9, time: time + 0.07 }],
    gainAutomation: (time, _gain, { vel }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'exponentialRamp', value: 0.05 * vel, time: time + 0.012 },
      { type: 'exponentialRamp', value: 0.001, time: time + 0.085 },
    ],
  });

  const boomTone = voice<{ vel: number }>({
    oscillators: [{ type: 'sine' }],
    duration: 1.3,
    stopPadding: 0.1,
    frequencyAutomation: (time) => [{ type: 'exponentialRamp', value: 30, time: time + 0.7 }],
    gainAutomation: (time, _gain, { vel }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'exponentialRamp', value: 0.62 * vel, time: time + 0.02 },
      { type: 'exponentialRamp', value: 0.001, time: time + 1.3 },
    ],
  });

  const instruments = defineInstruments(environment, {
    /** The bell's contraction: pushed water, then the pressure thump. */
    pulse(context, time: number, vel: number) {
      const output = musicOut();
      const buffer = environment.mix()?.noiseBuffer;
      if (!output) return;
      pulseBody.play({ context, time, frequency: 96, vel, low: 41, destination: output });
      if (buffer) {
        const start = Math.max(context.currentTime, time - 0.14);
        playBufferSourceVoice({
          context,
          buffer,
          time: start,
          stopTime: time + 0.3,
          loop: true,
          filter: {
            type: 'lowpass',
            frequency: 240,
            Q: 0.8,
            frequencyAutomation: [
              { type: 'set', value: 240, time: start },
              { type: 'exponentialRamp', value: 1500, time },
              { type: 'exponentialRamp', value: 300, time: time + 0.26 },
            ],
          },
          gainAutomation: [
            { type: 'set', value: 0.0001, time: start },
            { type: 'exponentialRamp', value: 0.1 * vel, time },
            { type: 'exponentialRamp', value: 0.001, time: time + 0.28 },
          ],
          destination: output,
        });
      }
    },
    /** The parasite's heart: a lopsided, low, slightly rotten thud. */
    heart(context, time: number, vel: number, dub: boolean) {
      const output = musicOut();
      if (!output) return;
      heartBody.play({ context, time, frequency: dub ? 74 : 88, vel: vel * (dub ? 0.7 : 1), destination: output });
      noiseHit(time, 0.05 * vel, 0.05, 'bandpass', dub ? 260 : 340, output);
    },
    sub(context, time: number, midi: number, vel: number, length: number) {
      const output = musicOut();
      if (!output) return;
      subTone.play({ context, time, midi, vel, length, destination: output });
    },
    bass(context, time: number, midi: number, vel: number, length: number, cutoff: number) {
      const output = musicOut();
      if (!output) return;
      bassTone.play({ context, time, midi, vel, length, cutoff, destination: output });
    },
    pad(context, time: number, notes: number[], length: number, vel: number, cutoff: number) {
      const output = musicOut();
      if (!output) return;
      for (const midi of notes) {
        padTone.play({ context, time, midi, vel, length, cutoff, destination: output, sends: sends(0, 0.5) });
      }
    },
    pluck(context, time: number, midi: number, vel: number, cutoff: number, decay: number) {
      const output = musicOut();
      if (!output) return;
      pluckTone.play({ context, time, midi, vel, cutoff, decay, destination: output, sends: sends(0.38, 0.3) });
    },
    chime(context, time: number, midi: number, vel: number, decay: number) {
      const output = musicOut();
      if (!output) return;
      chimeTone.play({ context, time, midi, vel, decay, destination: output, sends: sends(0.42, 0.6) });
    },
    /**
     * The animal's own voice: one long sine that slides into its note and
     * trembles. `bend` is where the slide starts (semitones from pitch);
     * `sourCents` pulls it flat while the infestation has hold of it.
     */
    song(context, time: number, midi: number, length: number, vel: number, bend: number, sourCents: number) {
      const output = musicOut();
      if (!output) return;
      const target = midiToFreq(midi) * 2 ** (sourCents / 1200);
      const from = target * 2 ** (bend / 12);
      for (const [type, level, detune] of [['sine', 0.085, 0], ['triangle', 0.03, 5]] as const) {
        const { oscillator } = playOscillatorVoice({
          context,
          time,
          stopTime: time + length + 0.15,
          oscillatorType: type,
          frequency: from,
          detune,
          frequencyAutomation: [
            { type: 'set', value: from, time },
            { type: 'exponentialRamp', value: target, time: time + Math.min(0.32, length * 0.3) },
          ],
          filter: { type: 'lowpass', frequency: 2600 },
          gainAutomation: [
            { type: 'set', value: 0.0001, time },
            { type: 'linearRamp', value: level * vel, time: time + Math.min(0.22, length * 0.25) },
            { type: 'linearRamp', value: level * vel * 0.8, time: time + length * 0.7 },
            { type: 'linearRamp', value: 0.0001, time: time + length },
          ],
          destination: output,
          sends: sends(0.3, 0.75),
        });
        // Vibrato arrives late, like a held breath giving out.
        const lfo = context.createOscillator();
        const depth = context.createGain();
        lfo.frequency.value = 4.6;
        depth.gain.setValueAtTime(0, time);
        depth.gain.linearRampToValueAtTime(target * 0.007, time + length * 0.6);
        lfo.connect(depth).connect(oscillator.frequency);
        lfo.start(time);
        lfo.stop(time + length + 0.15);
      }
    },
    sour(context, time: number, midi: number, length: number, vel: number) {
      const output = musicOut();
      if (!output) return;
      for (const note of [midi, midi + 1]) {
        sourTone.play({ context, time, midi: note, vel, length, destination: output, sends: sends(0, 0.3) });
      }
    },
    hat(_context, time: number, vel: number, decay: number) {
      const output = musicOut();
      if (!output) return;
      noiseHit(time, vel, decay, 'highpass', 7600, output);
    },
    /** A soft exhale on the off-beat: water drawn back in before the next pulse. */
    hush(context, time: number, vel: number, length: number) {
      const output = musicOut();
      const buffer = environment.mix()?.noiseBuffer;
      if (!output || !buffer) return;
      playBufferSourceVoice({
        context,
        buffer,
        time,
        stopTime: time + length + 0.05,
        loop: true,
        filter: { type: 'bandpass', frequency: 2400, Q: 0.7 },
        gainAutomation: [
          { type: 'set', value: 0.0001, time },
          { type: 'linearRamp', value: 0.035 * vel, time: time + length * 0.75 },
          { type: 'linearRamp', value: 0.0001, time: time + length },
        ],
        destination: output,
      });
    },
    bubble(context, time: number, midi: number, vel: number) {
      const output = musicOut();
      if (!output) return;
      bubbleTone.play({ context, time, midi, vel, destination: output, sends: sends(0.2, 0.35) });
    },
    /** Rising water: a filtered-noise swell into a section change. */
    swell(context, time: number, length: number, vel: number) {
      const output = musicOut();
      const buffer = environment.mix()?.noiseBuffer;
      if (!output || !buffer) return;
      playBufferSourceVoice({
        context,
        buffer,
        time,
        stopTime: time + length + 0.1,
        loop: true,
        filter: {
          type: 'bandpass',
          frequency: 260,
          Q: 1.1,
          frequencyAutomation: [
            { type: 'set', value: 260, time },
            { type: 'exponentialRamp', value: 5200, time: time + length },
          ],
        },
        gainAutomation: [
          { type: 'set', value: 0.0001, time },
          { type: 'exponentialRamp', value: 0.11 * vel, time: time + length * 0.96 },
          { type: 'exponentialRamp', value: 0.0001, time: time + length + 0.06 },
        ],
        destination: output,
      });
    },
    /** The opposite: a wave falling away after an impact. */
    wash(context, time: number, length: number, vel: number) {
      const output = musicOut();
      const buffer = environment.mix()?.noiseBuffer;
      if (!output || !buffer) return;
      playBufferSourceVoice({
        context,
        buffer,
        time,
        stopTime: time + length + 0.1,
        loop: true,
        filter: {
          type: 'lowpass',
          frequency: 6400,
          frequencyAutomation: [
            { type: 'set', value: 6400, time },
            { type: 'exponentialRamp', value: 220, time: time + length },
          ],
        },
        gainAutomation: [
          { type: 'set', value: 0.16 * vel, time },
          { type: 'exponentialRamp', value: 0.0001, time: time + length },
        ],
        destination: output,
      });
    },
    boom(context, time: number, vel: number) {
      const output = musicOut();
      if (!output) return;
      boomTone.play({ context, time, frequency: 118, vel, destination: output });
      noiseHit(time, 0.2 * vel, 0.5, 'lowpass', 500, output);
    },
  });

  // ---- player voices -----------------------------------------------------------

  const glassVoice = voice<{ oscillator: OscillatorType; decay: number; gainValue: number }>({
    oscillators: [{ type: ({ oscillator }) => oscillator, gain: ({ gainValue }) => gainValue }],
    duration: ({ decay }) => decay,
    stopPadding: 0.04,
    filter: { type: 'lowpass', cutoff: ({ decay }) => 1800 + decay * 2000 },
    gainAutomation: (time, gain, { decay }) => [
      { type: 'set', value: 0.0001, time },
      { type: 'exponentialRamp', value: Math.max(0.0002, gain), time: time + 0.004 },
      { type: 'exponentialRamp', value: 0.0005, time: time + decay },
    ],
  });

  const partialVoice = voice<{ decay: number; gainValue: number }>({
    oscillators: [{ type: 'sine', frequencyRatio: 2.76, gain: ({ gainValue }) => gainValue }],
    duration: ({ decay }) => decay * 0.6,
    stopPadding: 0.03,
    envelope: { decay: ({ decay }) => decay * 0.6 },
  });

  /** One note of the player's instrument: a struck-glass droplet. */
  function playerTone(time: number, midi: number, tone: GlassTone, vel: number, weight: number) {
    const context = environment.context();
    const output = sfxOut();
    if (!context || !output) return;
    const frequency = midiToFreq(midi);
    glassVoice.play({
      context,
      time,
      frequency,
      oscillator: tone.oscillator,
      decay: tone.decay,
      gainValue: tone.gain,
      velocity: vel,
      weight,
      cutoff: tone.cutoff,
      frequencyAutomation: tone.chirp !== 0
        ? [
          { type: 'set', value: frequency * 2 ** (-tone.chirp / 12), time },
          { type: 'exponentialRamp', value: frequency, time: time + 0.028 },
        ]
        : undefined,
      destination: output,
      sends: sends(tone.delay, tone.reverb),
    });
    if (tone.partial > 0.01) {
      partialVoice.play({
        context,
        time,
        frequency,
        decay: tone.decay,
        gainValue: tone.gain * tone.partial,
        velocity: vel,
        weight,
        destination: output,
        sends: sends(tone.delay * 0.6, tone.reverb),
      });
    }
  }

  function playerNoise(time: number, vel: number, decay: number, frequency: number, filterType: BiquadFilterType = 'bandpass') {
    const output = sfxOut();
    if (!output) return;
    noiseHit(time, vel, decay, filterType, frequency, output);
  }

  return { ...instruments, noiseHit, sends, playerTone, playerNoise, sfxOut, musicOut };
}

export type StrandlineVoices = ReturnType<typeof createStrandlineVoices>;
