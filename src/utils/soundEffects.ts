import type { SoundEffect } from '../../shared/bookConfig';
import { createBrownNoiseBuffer, createPinkNoiseBuffer, createWhiteBurstBuffer } from './noise';

// One-shot sound effects, synthesized so there are no samples to license or
// download. Each schedules itself at `time` and returns when it ends. They work
// the same in live playback and in an offline export render, and are pitched
// to sit under narration: slow attacks, soft tops, and low levels.

type Builder = (ctx: BaseAudioContext, output: AudioNode, time: number) => number;

const SILENT = 0.0001;

/** A gain node that fades in, holds, and fades out again. */
function envelope(
  ctx: BaseAudioContext,
  output: AudioNode,
  time: number,
  { attack, hold = 0, release, level }: { attack: number; hold?: number; release: number; level: number }
): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(SILENT, time);
  gain.gain.linearRampToValueAtTime(level, time + attack);
  gain.gain.setValueAtTime(level, time + attack + hold);
  gain.gain.exponentialRampToValueAtTime(SILENT, time + attack + hold + release);
  gain.connect(output);
  return gain;
}

function tone(
  ctx: BaseAudioContext,
  output: AudioNode,
  time: number,
  seconds: number,
  frequency: number,
  type: OscillatorType = 'sine'
): OscillatorNode {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, time);
  osc.connect(output);
  osc.start(time);
  osc.stop(time + seconds);
  return osc;
}

/** Plays a noise buffer through a filter, which is returned so it can be swept. */
function filteredNoise(
  ctx: BaseAudioContext,
  output: AudioNode,
  time: number,
  buffer: AudioBuffer,
  type: BiquadFilterType,
  frequency: number,
  q = 0.7
): BiquadFilterNode {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(frequency, time);
  filter.Q.value = q;
  source.connect(filter);
  filter.connect(output);
  source.start(time);
  return filter;
}

const starCollapse: Builder = (ctx, output, time) => {
  const low = envelope(ctx, output, time, { attack: 1.6, hold: 0.2, release: 5, level: 0.11 });
  const sub = tone(ctx, low, time, 7, 92);
  sub.frequency.exponentialRampToValueAtTime(44, time + 1.7);
  tone(ctx, low, time, 7, 66).frequency.exponentialRampToValueAtTime(55, time + 5);

  const wash = envelope(ctx, output, time + 1.2, { attack: 0.6, hold: 0.3, release: 4.6, level: 0.34 });
  const sweep = filteredNoise(ctx, wash, time + 1.2, createPinkNoiseBuffer(ctx, 5.6, 0.1), 'lowpass', 180);
  sweep.frequency.exponentialRampToValueAtTime(2600, time + 2);
  sweep.frequency.exponentialRampToValueAtTime(160, time + 6.4);

  const light = envelope(ctx, output, time + 1.6, { attack: 0.8, release: 4, level: 0.008 });
  for (const f of [880, 1318.5, 1760.8]) tone(ctx, light, time + 1.6, 4.8, f);
  return time + 7;
};

const machineHum: Builder = (ctx, output, time) => {
  const seconds = 6;
  const gain = envelope(ctx, output, time, { attack: 1, hold: 2.6, release: 2.4, level: 0.07 });
  // Mains hum with enough upper harmonics to be heard on small speakers
  [[50, 0.8], [100, 0.7], [150, 0.3], [200, 0.28], [300, 0.12], [400, 0.06]].forEach(([frequency, level]) => {
    const partial = ctx.createGain();
    partial.gain.value = level;
    partial.connect(gain);
    tone(ctx, partial, time, seconds, frequency);
  });
  // The uneven labour of a failing motor
  const labour = ctx.createGain();
  labour.gain.setValueAtTime(0.022, time);
  labour.gain.linearRampToValueAtTime(0, time + 3.6);
  labour.connect(gain.gain);
  tone(ctx, labour, time, seconds, 3.1);
  return time + seconds;
};

const hummedLullaby: Builder = (ctx, output, time) => {
  // An original phrase, nearly a quarter-tone flat and drifting between notes
  const notes = [
    { frequency: 164.8, seconds: 0.72, cents: -38 },
    { frequency: 146.8, seconds: 0.5, cents: -52 },
    { frequency: 130.8, seconds: 0.95, cents: -44 },
    { frequency: 146.8, seconds: 0.55, cents: -30 },
    { frequency: 123.5, seconds: 1.3, cents: -58 },
  ];
  const total = notes.reduce((sum, note) => sum + note.seconds, 0);

  const mouth = ctx.createBiquadFilter();
  mouth.type = 'lowpass';
  mouth.frequency.value = 430;
  mouth.Q.value = 1.1;
  const nose = ctx.createBiquadFilter();
  nose.type = 'peaking';
  nose.frequency.value = 260;
  nose.gain.value = 5;
  mouth.connect(nose);

  const phrase = envelope(ctx, output, time, { attack: 0.18, hold: total - 0.7, release: 0.7, level: 0.065 });
  nose.connect(phrase);

  const voice = tone(ctx, mouth, time, total + 0.2, notes[0].frequency, 'sawtooth');
  const chest = ctx.createGain();
  chest.gain.value = 0.55;
  chest.connect(phrase);
  const body = tone(ctx, chest, time, total + 0.2, notes[0].frequency / 2);

  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 4.6;
  const vibratoDepth = ctx.createGain();
  vibratoDepth.gain.value = 11;
  vibrato.connect(vibratoDepth);
  vibratoDepth.connect(voice.detune);
  vibrato.start(time);
  vibrato.stop(time + total + 0.2);

  let t = time;
  for (const { frequency, seconds, cents } of notes) {
    const pitch = frequency * 2 ** (cents / 1200);
    voice.frequency.setTargetAtTime(pitch, t, 0.05);
    body.frequency.setTargetAtTime(pitch / 2, t, 0.05);
    t += seconds;
  }

  const breath = envelope(ctx, output, time, { attack: 0.3, hold: total - 1.1, release: 0.8, level: 0.05 });
  filteredNoise(ctx, breath, time, createPinkNoiseBuffer(ctx, total, 0.05), 'bandpass', 900, 0.8);
  return time + total + 0.2;
};

const signalPulse: Builder = (ctx, output, time) => {
  const count = 4;
  for (let i = 0; i < count; i++) {
    const t = time + i * 1.05;
    const gain = envelope(ctx, output, t, { attack: 0.03, hold: 0.12, release: 0.3, level: 0.035 });
    tone(ctx, gain, t, 0.5, 587.3);
    tone(ctx, gain, t, 0.5, 293.7);
  }
  return time + count * 1.05;
};

const distantRumble: Builder = (ctx, output, time) => {
  const seconds = 5;
  const gain = envelope(ctx, output, time, { attack: 1.6, hold: 0.4, release: 3, level: 0.9 });
  filteredNoise(ctx, gain, time, createBrownNoiseBuffer(ctx, seconds, 1), 'lowpass', 170);
  const groan = envelope(ctx, output, time + 0.4, { attack: 1.4, release: 2.8, level: 0.07 });
  tone(ctx, groan, time + 0.4, 4.3, 74, 'triangle').frequency.linearRampToValueAtTime(58, time + 4.4);
  return time + seconds;
};

const staticBurst: Builder = (ctx, output, time) => {
  const gain = envelope(ctx, output, time, { attack: 0.02, hold: 0.7, release: 1.7, level: 0.085 });
  const noise = filteredNoise(ctx, gain, time, createWhiteBurstBuffer(ctx, 2.5), 'bandpass', 2400, 0.4);
  noise.frequency.exponentialRampToValueAtTime(700, time + 2.4);
  return time + 2.5;
};

const glassShimmer: Builder = (ctx, output, time) => {
  // Inharmonic partials, each cracking a moment after the last
  [1870, 2630, 3310, 4170, 5230].forEach((frequency, i) => {
    const t = time + i * 0.055 + Math.random() * 0.04;
    const gain = envelope(ctx, output, t, { attack: 0.004, release: 1.5 - i * 0.18, level: 0.036 / (1 + i * 0.35) });
    tone(ctx, gain, t, 1.6, frequency);
  });
  const crack = envelope(ctx, output, time, { attack: 0.003, release: 0.12, level: 0.04 });
  filteredNoise(ctx, crack, time, createWhiteBurstBuffer(ctx, 0.15), 'highpass', 2600);
  return time + 2;
};

const powerDown: Builder = (ctx, output, time) => {
  const gain = envelope(ctx, output, time, { attack: 0.05, hold: 0.3, release: 2.2, level: 0.05 });
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.setValueAtTime(900, time);
  lowpass.frequency.exponentialRampToValueAtTime(120, time + 2.2);
  lowpass.connect(gain);
  tone(ctx, lowpass, time, 2.6, 220, 'triangle').frequency.exponentialRampToValueAtTime(42, time + 2.3);
  tone(ctx, lowpass, time, 2.6, 331, 'triangle').frequency.exponentialRampToValueAtTime(63, time + 2.5);
  return time + 2.6;
};

const engineSwell: Builder = (ctx, output, time) => {
  const seconds = 7;
  const gain = envelope(ctx, output, time, { attack: 3, hold: 0.6, release: 3.4, level: 0.065 });
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.setValueAtTime(140, time);
  lowpass.frequency.linearRampToValueAtTime(520, time + 3.4);
  lowpass.frequency.linearRampToValueAtTime(160, time + seconds);
  lowpass.connect(gain);
  for (const f of [55, 55.7, 82.6]) {
    tone(ctx, lowpass, time, seconds, f, 'sawtooth').frequency.linearRampToValueAtTime(f * 1.34, time + 4);
  }
  return time + seconds;
};

const resonantOm: Builder = (ctx, output, time) => {
  const seconds = 11;
  const gain = envelope(ctx, output, time, { attack: 2.4, hold: 3, release: 5.6, level: 0.045 });
  // The vowel closes from an open "o" to a hummed "m"
  const vowel = ctx.createBiquadFilter();
  vowel.type = 'lowpass';
  vowel.Q.value = 1.6;
  vowel.frequency.setValueAtTime(300, time);
  vowel.frequency.linearRampToValueAtTime(620, time + 2.6);
  vowel.frequency.linearRampToValueAtTime(210, time + 7);
  vowel.connect(gain);
  // Several near-unison voices, like a choir rather than one singer
  for (const f of [68.05, 68.4, 102.2, 136.1, 136.7]) tone(ctx, vowel, time, seconds, f, 'sawtooth');
  tone(ctx, gain, time, seconds, 68.05);
  return time + seconds;
};

const softRelease: Builder = (ctx, output, time) => {
  const seconds = 6;
  const air = envelope(ctx, output, time, { attack: 1.8, hold: 0.4, release: 3.8, level: 0.16 });
  const sweep = filteredNoise(ctx, air, time, createPinkNoiseBuffer(ctx, seconds, 0.07), 'bandpass', 380, 0.9);
  sweep.frequency.exponentialRampToValueAtTime(2300, time + seconds);
  const pad = envelope(ctx, output, time, { attack: 2.2, release: 3.8, level: 0.022 });
  for (const f of [220, 330.4, 440.9]) tone(ctx, pad, time, seconds, f);
  return time + seconds;
};

const heartbeat: Builder = (ctx, output, time) => {
  const beats = 3;
  const thump = (t: number, level: number) => {
    const gain = envelope(ctx, output, t, { attack: 0.015, release: 0.2, level });
    // The second harmonic carries it on speakers with no real bass
    tone(ctx, gain, t, 0.24, 78).frequency.exponentialRampToValueAtTime(46, t + 0.2);
    const upper = envelope(ctx, output, t, { attack: 0.012, release: 0.1, level: level * 0.35 });
    tone(ctx, upper, t, 0.14, 156).frequency.exponentialRampToValueAtTime(96, t + 0.12);
  };
  for (let i = 0; i < beats; i++) {
    // A living heart is not a metronome
    const t = time + i * 1.02 + Math.random() * 0.05;
    thump(t, 0.24);
    thump(t + 0.29, 0.15);
  }
  return time + beats * 1.02 + 0.6;
};

const ceramicTap: Builder = (ctx, output, time) => {
  [[1240, 0.045, 0.16], [2110, 0.016, 0.1], [3480, 0.008, 0.06]].forEach(([frequency, level, release]) => {
    const gain = envelope(ctx, output, time, { attack: 0.002, release, level });
    tone(ctx, gain, time, release + 0.02, frequency);
  });
  const body = envelope(ctx, output, time, { attack: 0.004, release: 0.09, level: 0.07 });
  tone(ctx, body, time, 0.12, 210);
  return time + 0.3;
};

const BUILDERS: Record<SoundEffect, Builder> = {
  'star-collapse': starCollapse,
  'machine-hum': machineHum,
  'hummed-lullaby': hummedLullaby,
  'signal-pulse': signalPulse,
  'distant-rumble': distantRumble,
  'static-burst': staticBurst,
  'glass-shimmer': glassShimmer,
  'power-down': powerDown,
  'engine-swell': engineSwell,
  'resonant-om': resonantOm,
  'soft-release': softRelease,
  heartbeat,
  'ceramic-tap': ceramicTap,
};

/** Schedules an effect and returns the time at which it will have finished. */
export function playSoundEffect(ctx: BaseAudioContext, output: AudioNode, sound: SoundEffect, time: number): number {
  return BUILDERS[sound](ctx, output, time);
}
