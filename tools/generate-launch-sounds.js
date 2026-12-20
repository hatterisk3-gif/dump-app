#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const SAMPLE_RATE = 44100;
const F0 = 293.665; // D4 (Hz) — pure Just-Intonation anchor
const SWEEP_GAIN_IN_APP = 0.46;
const GLINT_GAIN_IN_APP = 0.42;
const LAUNCH_DURATION_SEC = 4.2;
const SWEEP_START_SEC = LAUNCH_DURATION_SEC * 0.02; // 0.084s
const GLINT_START_SEC = LAUNCH_DURATION_SEC * 0.32; // 1.344s

const OUT_DIR = path.join(__dirname, '..', 'android-dump', 'res', 'raw');

// Deterministic PRNG (Mulberry32) so generated WAV assets are reproducible.
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(x, min, max) {
  return x < min ? min : x > max ? max : x;
}

function smoothstep(edge0, edge1, x) {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function cosineFadeIn(t, dur) {
  if (t <= 0) return 0;
  if (t >= dur) return 1;
  return 0.5 - 0.5 * Math.cos((Math.PI * t) / dur);
}

function cosineFadeOut(t, start, end) {
  if (t <= start) return 1;
  if (t >= end) return 0;
  return 0.5 + 0.5 * Math.cos((Math.PI * (t - start)) / (end - start));
}

// Constant 0 dB peak gain 2-pole biquad bandpass filter (RBJ Audio EQ Cookbook).
class BiquadBandpass {
  constructor(sr) {
    this.sr = sr;
    this.x1 = 0;
    this.x2 = 0;
    this.y1 = 0;
    this.y2 = 0;
    this.b0 = 0;
    this.b1 = 0;
    this.b2 = 0;
    this.a1 = 0;
    this.a2 = 0;
    this.update(1000, 1.5);
  }

  update(freq, q) {
    const f = clamp(freq, 20, this.sr * 0.45);
    const w0 = (2 * Math.PI * f) / this.sr;
    const cosW = Math.cos(w0);
    const sinW = Math.sin(w0);
    const alpha = sinW / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b1 = 0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * cosW) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x) {
    const y =
      this.b0 * x +
      this.b1 * this.x1 +
      this.b2 * this.x2 -
      this.a1 * this.y1 -
      this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

function generateSweep() {
  const duration = 1.28;
  const n = Math.round(duration * SAMPLE_RATE);
  const metal = new Float64Array(n);
  const tone = new Float64Array(n);
  const rng = createRng(0x2026c40e);

  // Layer A: High-Q tuned metallic resonator bank (pure octaves & fifths only; no E6/E7)
  const resonatorSpecs = [2, 3, 4, 6, 8, 12]; // D5, A5, D6, A6, D7, A7
  const resonators = resonatorSpecs.map((mult) => {
    const bp = new BiquadBandpass(SAMPLE_RATE);
    bp.update(F0 * mult, 30);
    return bp;
  });
  const bpAirSheen = new BiquadBandpass(SAMPLE_RATE);
  bpAirSheen.update(2800, 1.8);

  // Layer B: Clean high-register silvery 1:1 FM swell (pure D-A octaves & fifths)
  const fmPartials = [
    { mult: 2, weight: 0.14, inStart: 0.04, inEnd: 0.95, outStart: 1.04, outEnd: 1.26, iStart: 0.15, iEnd: 0.25 }, // D5
    { mult: 3, weight: 0.20, inStart: 0.12, inEnd: 1.04, outStart: 1.10, outEnd: 1.27, iStart: 0.15, iEnd: 0.30 }, // A5
    { mult: 4, weight: 0.28, inStart: 0.26, inEnd: 1.12, outStart: 1.14, outEnd: 1.28, iStart: 0.15, iEnd: 0.35 }, // D6
    { mult: 6, weight: 0.24, inStart: 0.48, inEnd: 1.16, outStart: 1.18, outEnd: 1.28, iStart: 0.10, iEnd: 0.30 }, // A6
    { mult: 8, weight: 0.14, inStart: 0.74, inEnd: 1.18, outStart: 1.20, outEnd: 1.28, iStart: 0.05, iEnd: 0.20 }, // D7
  ];

  let metalPeak = 0;
  let tonePeak = 0;
  const maxIdx = resonators.length - 1;
  const sigma = 1.05;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;

    // Layer A: Silky high-Q brushed-chrome metallic glide
    const noise = rng() * 2 - 1;
    const spotPos = clamp(t / 1.15, 0, 1) * maxIdx;
    const resEnv = smoothstep(0.0, 0.25, t) * cosineFadeOut(t, 1.05, 1.24);
    let resSum = 0;
    for (let r = 0; r < resonators.length; r++) {
      const dist = r - spotPos;
      const gain = Math.exp(-(dist * dist) / (2 * sigma * sigma));
      resSum += resonators[r].process(noise) * gain;
    }

    if ((i & 3) === 0) {
      const sheenPos = clamp(t / 1.15, 0, 1);
      const sheenFreq = 2800 * Math.pow(6800 / 2800, sheenPos);
      bpAirSheen.update(sheenFreq, 1.8);
    }
    const sheenEnv = smoothstep(0.30, 0.95, t) * cosineFadeOut(t, 1.05, 1.24);
    const sheenVal = bpAirSheen.process(noise) * sheenEnv;

    const mVal = resSum * resEnv * 0.90 + sheenVal * 0.10;
    metal[i] = mVal;
    if (Math.abs(mVal) > metalPeak) metalPeak = Math.abs(mVal);

    // Layer B: Cool silvery 1:1 FM harmonic swell
    let tVal = 0;
    for (let p = 0; p < fmPartials.length; p++) {
      const part = fmPartials[p];
      const w = 2 * Math.PI * (F0 * part.mult);
      const env =
        smoothstep(part.inStart, part.inEnd, t) *
        cosineFadeOut(t, part.outStart, part.outEnd);
      const prog = smoothstep(part.inStart, part.inEnd, t);
      const modIdx = part.iStart + (part.iEnd - part.iStart) * prog;
      tVal += part.weight * env * Math.sin(w * t + modIdx * Math.sin(w * t));
    }
    tone[i] = tVal;
    if (Math.abs(tVal) > tonePeak) tonePeak = Math.abs(tVal);
  }

  // Cleaner, silkier ratio (24% metallic resonance / 76% pure silvery FM bloom)
  const buf = new Float64Array(n);
  const metalRatio = 0.24;
  const metalScale = metalPeak > 0 ? metalRatio / metalPeak : 0;
  const toneScale = tonePeak > 0 ? (1 - metalRatio) / tonePeak : 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const edge = cosineFadeIn(t, 0.015) * cosineFadeOut(t, duration - 0.030, duration);
    buf[i] = (metal[i] * metalScale + tone[i] * toneScale) * edge;
  }

  return finalizeBuffer(buf, 0.62, 0x1105c0de);
}

function generateGlint() {
  const duration = 2.82;
  const n = Math.round(duration * SAMPLE_RATE);
  const buf = new Float64Array(n);

  // Pure high-register D-Major crystal-silver harmonics (NO white-noise strike, NO clashing FM sidebands).
  // Anchored one octave higher around soaring D7 (2349.32 Hz) for zero muddiness.
  const bellVoices = [
    { freq: F0 * 4, weight: 0.14, tau: 2.60, fmIdx: 0, fmTau: 0.03 },         // D6  (1174.66 Hz)
    { freq: F0 * 6, weight: 0.28, tau: 2.80, fmIdx: 0, fmTau: 0.03 },         // A6  (1761.99 Hz)
    { freq: F0 * 8, weight: 0.44, tau: 3.00, fmIdx: 0.42, fmTau: 0.028 },     // D7  (2349.32 Hz) — primary "ピーン"
    { freq: F0 * 8 + 0.9, weight: 0.05, tau: 2.80, fmIdx: 0, fmTau: 0.03 },   // Gentle liquid silver shimmer
    { freq: F0 * 10, weight: 0.24, tau: 2.30, fmIdx: 0, fmTau: 0.03 },        // F#7 (2936.65 Hz)
    { freq: F0 * 12, weight: 0.20, tau: 1.85, fmIdx: 0, fmTau: 0.03 },        // A7  (3523.98 Hz)
    { freq: F0 * 16, weight: 0.14, tau: 0.80, fmIdx: 0, fmTau: 0.03 },        // D8  (4698.64 Hz)
    { freq: F0 * 20, weight: 0.055, tau: 0.30, fmIdx: 0, fmTau: 0.03 },       // F#8 (5873.30 Hz)
    { freq: F0 * 24, weight: 0.028, tau: 0.12, fmIdx: 0, fmTau: 0.03 },       // A8  (7047.96 Hz)
  ];

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const attack = cosineFadeIn(t, 0.0010);
    // Continuous 2.70s gradual fade-out all the way to the end (launch 1.464s -> 4.164s)
    const fadeOut = Math.pow(cosineFadeOut(t, 0.12, duration), 1.05);

    let val = 0;
    for (let v = 0; v < bellVoices.length; v++) {
      const voice = bellVoices[v];
      const w = 2 * Math.PI * voice.freq;
      const env = Math.exp(-t / voice.tau);
      if (voice.fmIdx > 0) {
        const modIdx = voice.fmIdx * Math.exp(-t / voice.fmTau);
        val += voice.weight * env * Math.sin(w * t + modIdx * Math.sin(w * t));
      } else {
        val += voice.weight * env * Math.sin(w * t);
      }
    }
    buf[i] = val * attack * fadeOut;
  }

  return finalizeBuffer(buf, 0.85, 0x2207c1a5);
}

function finalizeBuffer(buf, targetPeak, ditherSeed) {
  const n = buf.length;

  // Remove DC offset on the interior while preserving exact 0 endpoints.
  let sum = 0;
  for (let i = 0; i < n; i++) sum += buf[i];
  const mean = sum / n;
  const fadeSamples = Math.min(256, Math.floor(n / 8));
  for (let i = 0; i < n; i++) {
    const dcWeight =
      i < fadeSamples
        ? i / fadeSamples
        : i >= n - fadeSamples
          ? (n - 1 - i) / fadeSamples
          : 1;
    buf[i] -= mean * dcWeight;
  }
  buf[0] = 0;
  buf[n - 1] = 0;

  let peak = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(buf[i]);
    if (a > peak) peak = a;
  }
  const scale = peak > 0 ? targetPeak / peak : 0;

  const rng = createRng(ditherSeed);
  const pcm = new Int16Array(n);
  const outFloat = new Float64Array(n);
  let rmsSum = 0;
  let finalPeak = 0;
  let finalSum = 0;

  for (let i = 0; i < n; i++) {
    const s = buf[i] * scale;
    let q;
    if (i === 0 || i === n - 1) {
      q = 0;
    } else {
      // 1-LSB TPDF dither
      const dither = (rng() - rng()) * 1.0;
      q = Math.round(clamp(s * 32767 + dither, -32767, 32767));
    }
    pcm[i] = q;
    const norm = q / 32768;
    outFloat[i] = norm;
    rmsSum += norm * norm;
    finalSum += norm;
    if (Math.abs(norm) > finalPeak) finalPeak = Math.abs(norm);
  }

  return {
    pcm,
    float: outFloat,
    stats: {
      sampleRate: SAMPLE_RATE,
      frames: n,
      durationSec: +(n / SAMPLE_RATE).toFixed(4),
      peak: +finalPeak.toFixed(4),
      peakDb: +(20 * Math.log10(Math.max(1e-9, finalPeak))).toFixed(2),
      rms: +Math.sqrt(rmsSum / n).toFixed(4),
      dcOffset: +(finalSum / n).toExponential(2),
      firstSample: pcm[0],
      lastSample: pcm[n - 1],
    },
  };
}

function writeWavMono16(filePath, pcm, sampleRate) {
  const dataSize = pcm.length * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  const data = Buffer.allocUnsafe(dataSize);
  for (let i = 0; i < pcm.length; i++) {
    data.writeInt16LE(pcm[i], i * 2);
  }
  fs.writeFileSync(filePath, Buffer.concat([header, data]));
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const sweep = generateSweep();
  const glint = generateGlint();

  const sweepPath = path.join(OUT_DIR, 'chrome_sweep.wav');
  const glintPath = path.join(OUT_DIR, 'chrome_glint.wav');
  writeWavMono16(sweepPath, sweep.pcm, SAMPLE_RATE);
  writeWavMono16(glintPath, glint.pcm, SAMPLE_RATE);

  // Simulated combined mix matching LaunchOpening.java timeline & gains
  const mixLen = Math.round(LAUNCH_DURATION_SEC * SAMPLE_RATE);
  const mix = new Float64Array(mixLen);
  const sweepOff = Math.round(SWEEP_START_SEC * SAMPLE_RATE);
  const glintOff = Math.round(GLINT_START_SEC * SAMPLE_RATE);
  let mixPeak = 0;
  let mixPeakTime = 0;
  for (let i = 0; i < mixLen; i++) {
    let s = 0;
    if (i >= sweepOff && i - sweepOff < sweep.float.length) {
      s += SWEEP_GAIN_IN_APP * sweep.float[i - sweepOff];
    }
    if (i >= glintOff && i - glintOff < glint.float.length) {
      s += GLINT_GAIN_IN_APP * glint.float[i - glintOff];
    }
    mix[i] = s;
    if (Math.abs(s) > mixPeak) {
      mixPeak = Math.abs(s);
      mixPeakTime = i / SAMPLE_RATE;
    }
  }

  // Continuous 2.70s RMS & dBFS fade-out profile (11 buckets covering 1.464s -> 4.164s)
  const fadeStartSec = GLINT_START_SEC + 0.12;
  const fadeTotalSec = glint.stats.durationSec - 0.12;
  const numBuckets = 11;
  const bucketSec = fadeTotalSec / numBuckets;
  const fadeRms = [];
  for (let b = 0; b < numBuckets; b++) {
    const start = Math.round((fadeStartSec + b * bucketSec) * SAMPLE_RATE);
    const end = Math.min(mixLen, Math.round((fadeStartSec + (b + 1) * bucketSec) * SAMPLE_RATE));
    let sumSq = 0;
    const count = Math.max(1, end - start);
    for (let i = start; i < end; i++) sumSq += mix[i] * mix[i];
    const rms = Math.sqrt(sumSq / count);
    fadeRms.push({
      range: `${(fadeStartSec + b * bucketSec).toFixed(2)}-${(fadeStartSec + (b + 1) * bucketSec).toFixed(2)}s`,
      rms: +rms.toFixed(5),
      db: +(20 * Math.log10(Math.max(1e-9, rms))).toFixed(1),
    });
  }

  console.log('Generated:', sweepPath);
  console.log('  sweep:', sweep.stats, 'bytes:', sweep.pcm.length * 2 + 44);
  console.log('Generated:', glintPath);
  console.log('  glint:', glint.stats, 'bytes:', glint.pcm.length * 2 + 44);
  console.log('Simulated LaunchOpening mix:', {
    launchDurationSec: LAUNCH_DURATION_SEC,
    sweepStartSec: +SWEEP_START_SEC.toFixed(4),
    sweepEndSec: +(SWEEP_START_SEC + sweep.stats.durationSec).toFixed(4),
    glintStartSec: +GLINT_START_SEC.toFixed(4),
    glintEndSec: +(GLINT_START_SEC + glint.stats.durationSec).toFixed(4),
    totalSoundSpanSec: +(GLINT_START_SEC + glint.stats.durationSec - SWEEP_START_SEC).toFixed(4),
    mixPeak: +mixPeak.toFixed(4),
    mixPeakDb: +(20 * Math.log10(Math.max(1e-9, mixPeak))).toFixed(2),
    mixPeakAtSec: +mixPeakTime.toFixed(4),
  });
  console.log('Final 2.70s RMS fade-out envelope:');
  for (const row of fadeRms) console.log(`  ${row.range}: rms=${row.rms} (${row.db} dBFS)`);
}

main();
