import { defineInstruments, playNoiseHit, type BeatLevelAudioRuntime } from '../../engine/audio-kit';
import { midiToFreq } from '../../engine/music';
import type { AudioTraceSink } from '../../engine/audio-trace';
import { voice } from '../../engine/audio-voices';

type Chair = 'horn' | 'strings' | 'cello';
const partials: Record<Chair, number[]> = {
  horn: [1, 0.83, 0.77, 0.76, 0.48, 0.32, 0.24, 0.13, 0.1, 0.08, 0.04],
  strings: [1, 0.49, 0.59, 0.39, 0.37, 0.25, 0.29, 0.16, 0.19, 0.13, 0.12, 0.14, 0.07, 0.08, 0.04],
  cello: [1, 0.72, 0.52, 0.27, 0.34, 0.22, 0.15, 0.18, 0.1, 0.08, 0.07],
};
const celesta = voice({
  oscillators: [{ type: 'sine' }, { type: 'sine', frequencyRatio: 2.998, gain: 0.18 }],
  envelope: { attack: 0.004, decay: 0.34 },
  duration: 0.36,
});
export function orchestra(runtime: BeatLevelAudioRuntime, trace?: AudioTraceSink) {
  const waves = new Map<Chair, PeriodicWave>();
  function bowed(
    ctx: AudioContext,
    t: number,
    midi: number,
    len: number,
    level: number,
    chair: Chair,
    pan: number,
  ) {
    const mix = runtime.mix()!;
    if (!waves.has(chair)) {
      const imag = Float32Array.from([0, ...partials[chair]]);
      waves.set(chair, ctx.createPeriodicWave(new Float32Array(imag.length), imag));
    }
    const gain = ctx.createGain(),
      filter = ctx.createBiquadFilter(),
      seat = ctx.createStereoPanner();
    const brass = chair === 'horn',
      short = len < 0.4,
      attack = Math.min(len * 0.23, brass ? 0.082 : 0.16);
    const freq = midiToFreq(midi);
    filter.type = 'lowpass';
    filter.Q.value = brass ? 0.82 : 0.39;
    filter.frequency.setValueAtTime(freq * (brass ? 2.2 : 3.7), t);
    filter.frequency.exponentialRampToValueAtTime(Math.min(6300, freq * (brass ? 7.2 : 9)), t + attack);
    filter.frequency.exponentialRampToValueAtTime(Math.min(4700, freq * (brass ? 3.7 : 5.7)), t + len);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(level, t + attack);
    gain.gain.linearRampToValueAtTime(level * (short ? 0.53 : 0.8), t + len * 0.72);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.08);
    seat.pan.value = pan;
    filter.connect(gain);
    gain.connect(seat);
    seat.connect(mix.duck);
    if (mix.reverbSend) seat.connect(mix.reverbSend);
    const vib = ctx.createOscillator(),
      depth = ctx.createGain();
    vib.frequency.value = brass ? 4.6 : 5.65;
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(short ? 1.1 : brass ? 4.3 : 8.5, t + len * 0.76);
    vib.connect(depth);
    vib.start(t);
    vib.stop(t + len + 0.1);
    for (const det of chair === 'strings' ? [-5, 4] : [0]) {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(waves.get(chair)!);
      osc.frequency.value = freq;
      osc.detune.setValueAtTime(det - (brass ? 14 : 4), t);
      osc.detune.linearRampToValueAtTime(det, t + attack);
      depth.connect(osc.detune);
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + len + 0.1);
    }
    vib.onended = () => {
      vib.disconnect();
      depth.disconnect();
      filter.disconnect();
      gain.disconnect();
      seat.disconnect();
    };
  }
  return defineInstruments(
    { context: runtime.context, trace },
    {
      horns(ctx, t, n: number, len: number, v: number) {
        bowed(ctx, t, n, len, v * 0.2, 'horn', 0.14);
      },
      violins(ctx, t, n: number, len: number, v: number) {
        bowed(ctx, t, n, len, v * 0.064, 'strings', -0.38);
      },
      cellos(ctx, t, n: number, len: number, v: number) {
        bowed(ctx, t, n, len, v * 0.17, 'cello', -0.15);
      },
      timpani(ctx, t, n: number, v: number) {
        const mix = runtime.mix()!,
          base = midiToFreq(n);
        for (const [ratio, g, decay] of [
          [1, 0.43, 0.72],
          [1.5, 0.17, 0.42],
          [1.99, 0.094, 0.3],
          [2.46, 0.06, 0.23],
        ]) {
          const o = ctx.createOscillator(),
            a = ctx.createGain();
          o.frequency.setValueAtTime(base * ratio * 1.24, t);
          o.frequency.exponentialRampToValueAtTime(base * ratio, t + 0.075);
          a.gain.setValueAtTime(0.0001, t);
          a.gain.linearRampToValueAtTime(g * v, t + 0.009);
          a.gain.exponentialRampToValueAtTime(0.0001, t + decay);
          o.connect(a);
          a.connect(mix.duck);
          if (mix.reverbSend) a.connect(mix.reverbSend);
          o.start(t);
          o.stop(t + decay + 0.01);
        }
        if (mix.noiseBuffer)
          playNoiseHit({
            context: ctx,
            buffer: mix.noiseBuffer,
            time: t,
            velocity: v * 0.18,
            decay: 0.043,
            frequency: 740,
            filterType: 'bandpass',
            destination: mix.duck,
          });
      },
      cymbal(ctx, t, v: number, decay: number) {
        const mix = runtime.mix()!;
        if (mix.noiseBuffer)
          playNoiseHit({
            context: ctx,
            buffer: mix.noiseBuffer,
            time: t,
            velocity: v * 0.18,
            decay,
            filterType: 'highpass',
            frequency: 5200,
            destination: mix.duck,
          });
      },
      signal(ctx, t, n: number, v: number) {
        celesta.play({ context: ctx, time: t, midi: n, gain: v * 0.28, destination: runtime.mix()!.sfx });
      },
      railgun(ctx, t, n: number, v: number) {
        const mix = runtime.mix()!;
        const o = ctx.createOscillator(),
          a = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(midiToFreq(n) * 2.99, t);
        o.frequency.exponentialRampToValueAtTime(midiToFreq(n) * 0.5, t + 0.115);
        a.gain.setValueAtTime(v * 0.25, t);
        a.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
        o.connect(a);
        a.connect(mix.sfx);
        o.start(t);
        o.stop(t + 0.2);
      },
    },
  );
}
