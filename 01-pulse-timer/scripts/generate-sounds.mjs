// Script gerador de 7 sons sintéticos (.wav PCM 16-bit mono, 22050 Hz)
// Sem dependências externas — rode com: node scripts/generate-sounds.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_DIR = path.resolve(__dirname, '../assets/sounds');
const SAMPLE_RATE = 22050;

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

function writeWav(filename, samples) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  // Cabeçalho RIFF / WAVE padrão
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  const outPath = path.join(OUTPUT_DIR, filename);
  fs.writeFileSync(outPath, buffer);
  console.log(`Generated ${filename} (${buffer.length} bytes)`);
}

function createBuffer(durationSec) {
  return new Float32Array(Math.floor(SAMPLE_RATE * durationSec));
}

function addTone(buf, startSec, durationSec, freqFn, amp, envFn) {
  const start = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(durationSec * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const freq = typeof freqFn === 'function' ? freqFn(t, durationSec) : freqFn;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = envFn ? envFn(t, durationSec) : 1;
    buf[start + i] += Math.sin(phase) * amp * env;
  }
}

function normalize(buf, peak = 0.88) {
  let max = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > max) max = a;
  }
  if (max > 0) {
    const scale = peak / max;
    for (let i = 0; i < buf.length; i++) {
      buf[i] *= scale;
    }
  }
  return buf;
}

function smoothEnv(attack, duration, decayPower = 1.6) {
  return (t, dur) => {
    const d = dur ?? duration;
    if (t < attack) return t / attack;
    const rel = Math.max(0, 1 - (t - attack) / Math.max(0.001, d - attack));
    return Math.pow(rel, decayPower);
  };
}

// 1. beep-short.wav — Tick curto e nítido de 880 Hz (~90ms) para 3-2-1
{
  const buf = createBuffer(0.11);
  addTone(buf, 0, 0.095, 880, 0.9, (t, d) => {
    if (t < 0.006) return t / 0.006;
    if (t > d - 0.015) return Math.max(0, (d - t) / 0.015);
    return 1;
  });
  addTone(buf, 0, 0.095, 1760, 0.18, smoothEnv(0.005, 0.095, 2.2));
  writeWav('beep_short.wav', normalize(buf, 0.82));
}

// 2. beep-go.wav — Bip duplo ascendente energético (660 Hz -> 990 Hz, ~260ms)
{
  const buf = createBuffer(0.29);
  addTone(buf, 0, 0.1, 660, 0.8, smoothEnv(0.005, 0.1, 1.3));
  addTone(buf, 0, 0.1, 1320, 0.2, smoothEnv(0.005, 0.1, 1.8));
  addTone(buf, 0.115, 0.155, 990, 0.95, smoothEnv(0.005, 0.155, 1.5));
  addTone(buf, 0.115, 0.155, 1980, 0.22, smoothEnv(0.005, 0.155, 2.0));
  writeWav('beep_go.wav', normalize(buf, 0.88));
}

// 3. whistle.wav — Apito de árbitro com trinado (~420ms)
{
  const buf = createBuffer(0.45);
  addTone(
    buf,
    0,
    0.42,
    (t) => 2750 + Math.sin(2 * Math.PI * 28 * t) * 95,
    0.8,
    (t, d) => {
      const trill = 0.72 + 0.28 * Math.sin(2 * Math.PI * 28 * t);
      if (t < 0.015) return (t / 0.015) * trill;
      if (t > d - 0.05) return Math.max(0, (d - t) / 0.05) * trill;
      return trill;
    }
  );
  addTone(
    buf,
    0,
    0.42,
    (t) => 2940 + Math.sin(2 * Math.PI * 31 * t) * 70,
    0.22,
    smoothEnv(0.02, 0.42, 1.4)
  );
  writeWav('whistle.wav', normalize(buf, 0.82));
}

// 4. boxing-bell.wav — Sinos metálicos de boxe com 3 batidas rápidas (~900ms)
{
  const buf = createBuffer(0.95);
  const hits = [0, 0.18, 0.36];
  const partials = [
    { ratio: 1.0, amp: 0.65, decay: 2.2 },
    { ratio: 2.01, amp: 0.45, decay: 2.8 },
    { ratio: 2.74, amp: 0.35, decay: 3.4 },
    { ratio: 4.18, amp: 0.22, decay: 4.2 },
    { ratio: 5.43, amp: 0.14, decay: 5.0 },
  ];
  const base = 740;
  for (const hit of hits) {
    const dur = Math.max(0.25, 0.9 - hit);
    for (const p of partials) {
      addTone(buf, hit, dur, base * p.ratio, p.amp, smoothEnv(0.002, dur, p.decay));
    }
  }
  writeWav('boxing_bell.wav', normalize(buf, 0.9));
}

// 5. gong.wav — Gongo grave e ressonante (~1.4s)
{
  const buf = createBuffer(1.45);
  const partials = [
    { freq: 145, amp: 0.85, decay: 1.8 },
    { freq: 217, amp: 0.5, decay: 2.2 },
    { freq: 294, amp: 0.35, decay: 2.6 },
    { freq: 412, amp: 0.25, decay: 3.0 },
    { freq: 565, amp: 0.16, decay: 3.6 },
    { freq: 790, amp: 0.1, decay: 4.4 },
  ];
  for (const p of partials) {
    addTone(
      buf,
      0,
      1.4,
      (t) => p.freq * (1 + Math.sin(2 * Math.PI * 1.8 * t) * 0.004),
      p.amp,
      smoothEnv(0.012, 1.4, p.decay)
    );
  }
  writeWav('gong.wav', normalize(buf, 0.9));
}

// 6. soft-chime.wav — Sino suave harmônico (tríade de Dó maior) para Pomodoro (~1.1s)
{
  const buf = createBuffer(1.15);
  const notes = [
    { start: 0, freq: 523.25, amp: 0.7 }, // C5
    { start: 0.02, freq: 659.25, amp: 0.45 }, // E5
    { start: 0.04, freq: 783.99, amp: 0.35 }, // G5
    { start: 0.0, freq: 1046.5, amp: 0.2 }, // C6 shimmer
  ];
  for (const n of notes) {
    const dur = 1.1 - n.start;
    addTone(buf, n.start, dur, n.freq, n.amp, smoothEnv(0.015, dur, 2.3));
  }
  writeWav('soft_chime.wav', normalize(buf, 0.8));
}

// 7. finish-fanfare.wav — Arpejo ascendente de conclusão (C5 -> E5 -> G5 -> C6, ~900ms)
{
  const buf = createBuffer(0.95);
  const chord = [
    { start: 0.0, freq: 523.25, dur: 0.28 },
    { start: 0.11, freq: 659.25, dur: 0.3 },
    { start: 0.22, freq: 783.99, dur: 0.34 },
    { start: 0.34, freq: 1046.5, dur: 0.58 },
  ];
  for (const n of chord) {
    addTone(buf, n.start, n.dur, n.freq, 0.65, smoothEnv(0.008, n.dur, 2.0));
    addTone(buf, n.start, n.dur, n.freq * 2, 0.16, smoothEnv(0.008, n.dur, 2.8));
  }
  writeWav('finish_fanfare.wav', normalize(buf, 0.88));
}
