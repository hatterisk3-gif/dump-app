#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const SAMPLE_RATE = 44100;
const F0 = 293.665; // D4 (Hz) — pure Just-Intonation anchor
const SWEEP_GAIN_IN_APP = 0.48;
const GLINT_GAIN_IN_APP = 0.40;
const LAUNCH_DURATION_SEC = 4.2;
const SWEEP_START_SEC = LAUNCH_DURATION_SEC * 0.03; // 0.126s
const GLINT_START_SEC = LAUNCH_DURATION_SEC * 0.50; // 2.100s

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
  const duration = 2.03;
  const n = Math.round(duration * SAMPLE_RATE);
  const metal = new Float64Array(n);
  const tone = new Float64Array(n);
  const rng = createRng(0x2026c40e);

  // Layer A: High-Q tuned metallic resonator bank (pure stacked-fifth D-A-E pitches)
  const resonatorSpecs = [
    { mult: 2.0, isE: false },  // D5  (587.33 Hz)
    { mult: 3.0, isE: false },  // A5  (881.00 Hz)
    { mult: 4.0, isE: false },  // D6  (1174.66 Hz)
    { mult: 4.5, isE: true },   // E6  (1321.49 Hz) — fades out before glint F#
    { mult: 6.0, isE: false },  // A6  (1761.99 Hz)
    { mult: 8.0, isE: false },  // D7  (2349.32 Hz)
    { mult: 9.0, isE: true },   // E7  (2642.99 Hz) — fades out before glint F#
    { mult: 12.0, isE: false }, // A7  (3523.98 Hz)
  ];
  const resonators = resonatorSpecs.map((spec) => {
    const bp = new BiquadBandpass(SAMPLE_RATE);
    bp.update(F0 * spec.mult, 22);
    return { bp, isE: spec.isE };
  });
  const bpAirSheen = new BiquadBandpass(SAMPLE_RATE);
  bpAirSheen.update(2400, 1.5);

  // Layer B: Cool silvery 1:1 integer-ratio FM harmonic swell (Dsus2/D5 -> pure D5)
  const fmPartials = [
    { mult: 1.5, weight: 0.14, inStart: 0.08, inEnd: 1.55, outStart: 1.68, outEnd: 2.01, iStart: 0.15, iEnd: 0.15 }, // A4
    { mult: 2.0, weight: 0.22, inStart: 0.20, inEnd: 1.68, outStart: 1.76, outEnd: 2.03, iStart: 0.25, iEnd: 0.45 }, // D5
    { mult: 3.0, weight: 0.25, inStart: 0.42, inEnd: 1.78, outStart: 1.84, outEnd: 2.03, iStart: 0.25, iEnd: 0.55 }, // A5
    { mult: 4.0, weight: 0.22, inStart: 0.78, inEnd: 1.86, outStart: 1.88, outEnd: 2.03, iStart: 0.20, iEnd: 0.55 }, // D6
    { mult: 6.0, weight: 0.13, inStart: 1.15, inEnd: 1.90, outStart: 1.92, outEnd: 2.03, iStart: 0.15, iEnd: 0.40 }, // A6
  ];

  let metalPeak = 0;
  let tonePeak = 0;
  const maxIdx = resonators.length - 1;
  const sigma = 1.05;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;

    // Layer A: Resonant brushed-chrome metallic glide emerging from darkness
    const noise = rng() * 2 - 1;
    const spotPos = clamp(t / 1.88, 0, 1) * maxIdx;
    const eFade = cosineFadeOut(t, 1.60, 1.94); // clear E before glint F#
    const resEnv = smoothstep(0.0, 0.42, t) * cosineFadeOut(t, 1.76, 2.01);
    let resSum = 0;
    for (let r = 0; r < resonators.length; r++) {
      const dist = r - spotPos;
      let gain = Math.exp(-(dist * dist) / (2 * sigma * sigma));
      if (resonators[r].isE) gain *= eFade;
      resSum += resonators[r].bp.process(noise) * gain;
    }

    if ((i & 3) === 0) {
      const sheenPos = clamp(t / 1.88, 0, 1);
      const sheenFreq = 2400 * Math.pow(6200 / 2400, sheenPos);
      bpAirSheen.update(sheenFreq, 1.5);
    }
    const sheenEnv = smoothstep(0.55, 1.55, t) * cosineFadeOut(t, 1.76, 2.01);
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

  // Prominent metallic sweep (~38% of mix) paired with silvery FM bloom (~62%)
  const buf = new Float64Array(n);
  const metalRatio = 0.38;
  const metalScale = metalPeak > 0 ? metalRatio / metalPeak : 0;
  const toneScale = tonePeak > 0 ? (1 - metalRatio) / tonePeak : 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const edge = cosineFadeIn(t, 0.020) * cosineFadeOut(t, duration - 0.035, duration);
    buf[i] = (metal[i] * metalScale + tone[i] * toneScale) * edge;
  }

  return finalizeBuffer(buf, 0.66, 0x1105c0de);
}

function generateGlint() {
  const duration = 2.06;
  const n = Math.round(duration * SAMPLE_RATE);
  const strike = new Float64Array(n);
  const bell = new Float64Array(n);
  const rng = createRng(0x3308f1a7);

  // Layer A: Crisp steel-edge flash transient (high-Q D-Major sparkle resonators)
  const strikeMults = [8, 10, 12, 16]; // D7, F#7, A7, D8
  const strikeFilters = strikeMults.map((mult) => {
    const bp = new BiquadBandpass(SAMPLE_RATE);
    bp.update(F0 * mult, 26);
    return bp;
  });

  // Layer B: Extended pure integer-harmonic D Major FM chrome bell core
  const bellVoices = [
    { freq: F0 * 2, weight: 0.12, tau: 1.05, fmIdx: 0, fmTau: 0.04 },         // D5 (lean body)
    { freq: F0 * 3, weight: 0.24, tau: 1.15, fmIdx: 0.95, fmTau: 0.065 },     // A5 -> A5, A6, E7, A7
    { freq: F0 * 4, weight: 0.34, tau: 1.25, fmIdx: 1.15, fmTau: 0.070 },     // D6 -> D6, D7, A7, D8
    { freq: F0 * 4 + 1.6, weight: 0.10, tau: 1.20, fmIdx: 0, fmTau: 0.04 },   // Liquid chrome shimmer (1.6 Hz)
    { freq: F0 * 5, weight: 0.24, tau: 1.05, fmIdx: 0.65, fmTau: 0.045 },     // F#6 -> F#6, F#7
    { freq: F0 * 6, weight: 0.20, tau: 0.92, fmIdx: 0, fmTau: 0.04 },         // A6
    { freq: F0 * 6 - 1.4, weight: 0.06, tau: 0.88, fmIdx: 0, fmTau: 0.04 },   // Liquid chrome shimmer (1.4 Hz)
    { freq: F0 * 8, weight: 0.14, tau: 0.55, fmIdx: 0, fmTau: 0.04 },         // D7
    { freq: F0 * 10, weight: 0.09, tau: 0.36, fmIdx: 0, fmTau: 0.04 },        // F#7
    { freq: F0 * 12, weight: 0.06, tau: 0.24, fmIdx: 0, fmTau: 0.04 },        // A7
    { freq: F0 * 16, weight: 0.035, tau: 0.13, fmIdx: 0, fmTau: 0.04 },       // D8
  ];

  let strikePeak = 0;
  let bellPeak = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const attack = cosineFadeIn(t, 0.0012);
    // Smooth gradual 1.80s fade-out (glint t = 0.26s -> 2.06s, launch 2.36s -> 4.16s)
    const fadeOut = Math.pow(cosineFadeOut(t, 0.26, duration), 1.35);

    // Layer A: Steel-edge flash noise through high-Q sparkle resonators
    const noise = rng() * 2 - 1;
    let sSum = 0;
    for (let f = 0; f < strikeFilters.length; f++) {
      sSum += strikeFilters[f].process(noise);
    }
    const sVal = sSum * Math.exp(-t / 0.028) * attack * fadeOut;
    strike[i] = sVal;
    if (Math.abs(sVal) > strikePeak) strikePeak = Math.abs(sVal);

    // Layer B: Integer-ratio 1:1 FM chrome bell core
    let bVal = 0;
    for (let v = 0; v < bellVoices.length; v++) {
      const voice = bellVoices[v];
      const w = 2 * Math.PI * voice.freq;
      const env = Math.exp(-t / voice.tau);
      if (voice.fmIdx > 0) {
        const modIdx = voice.fmIdx * Math.exp(-t / voice.fmTau);
        bVal += voice.weight * env * Math.sin(w * t + modIdx * Math.sin(w * t));
      } else {
        bVal += voice.weight * env * Math.sin(w * t);
      }
    }
    bVal *= attack * fadeOut;
    bell[i] = bVal;
    if (Math.abs(bVal) > bellPeak) bellPeak = Math.abs(bVal);
  }

  // Crisp ~20% transient sparkle layered over ~80% FM chrome bell body
  const buf = new Float64Array(n);
  const strikeRatio = 0.20;
  const strikeScale = strikePeak > 0 ? strikeRatio / strikePeak : 0;
  const bellScale = bellPeak > 0 ? (1 - strikeRatio) / bellPeak : 0;
  for (let i = 0; i < n; i++) {
    buf[i] = strike[i] * strikeScale + bell[i] * bellScale;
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

  // Final 1.80-second RMS envelope (9 buckets of 0.2s from 2.36s -> 4.16s)
  const fadeStartSec = GLINT_START_SEC + 0.26;
  const bucketSamples = Math.round(0.2 * SAMPLE_RATE);
  const fadeRms = [];
  for (let b = 0; b < 9; b++) {
    const start = Math.round(fadeStartSec * SAMPLE_RATE) + b * bucketSamples;
    const end = Math.min(mixLen, start + bucketSamples);
    let sumSq = 0;
    const count = Math.max(1, end - start);
    for (let i = start; i < end; i++) sumSq += mix[i] * mix[i];
    fadeRms.push({
      range: `${(fadeStartSec + b * 0.2).toFixed(2)}-${(fadeStartSec + (b + 1) * 0.2).toFixed(2)}s`,
      rms: +Math.sqrt(sumSq / count).toFixed(5),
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
  console.log('Final 1.80s RMS fade-out envelope:');
  for (const row of fadeRms) console.log(`  ${row.range}: rms=${row.rms}`);
}

main();
