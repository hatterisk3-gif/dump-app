#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const SAMPLE_RATE = 44100;
const WEB_OUT_DIR = path.join(__dirname, '..', 'sounds');
const ANDROID_OUT_DIR = path.join(__dirname, '..', 'android-dump', 'res', 'raw');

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

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function panGains(pan) {
  const p = clamp(pan, -1, 1);
  const angle = (p + 1) * 0.25 * Math.PI;
  return { l: Math.cos(angle), r: Math.sin(angle) };
}

// RBJ Audio EQ Cookbook 2-pole lowpass filter
class BiquadLowpass {
  constructor(sr) {
    this.sr = sr;
    this.x1 = 0; this.x2 = 0;
    this.y1 = 0; this.y2 = 0;
    this.b0 = 1; this.b1 = 0; this.b2 = 0;
    this.a1 = 0; this.a2 = 0;
    this.update(1000, 0.7071);
  }

  update(freq, q) {
    const f = clamp(freq, 20, this.sr * 0.45);
    const Q = clamp(q, 0.2, 12);
    const w0 = (2 * Math.PI * f) / this.sr;
    const cosW = Math.cos(w0);
    const sinW = Math.sin(w0);
    const alpha = sinW / (2 * Q);
    const a0 = 1 + alpha;
    const oneMinusCos = 1 - cosW;
    this.b0 = (oneMinusCos * 0.5) / a0;
    this.b1 = oneMinusCos / a0;
    this.b2 = this.b0;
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

// RBJ Audio EQ Cookbook 2-pole bandpass filter (0 dB peak gain)
class BiquadBandpass {
  constructor(sr) {
    this.sr = sr;
    this.x1 = 0; this.x2 = 0;
    this.y1 = 0; this.y2 = 0;
    this.b0 = 0; this.b1 = 0; this.b2 = 0;
    this.a1 = 0; this.a2 = 0;
    this.update(1000, 1.5);
  }

  update(freq, q) {
    const f = clamp(freq, 20, this.sr * 0.45);
    const w0 = (2 * Math.PI * f) / this.sr;
    const cosW = Math.cos(w0);
    const sinW = Math.sin(w0);
    const alpha = sinW / (2 * clamp(q, 0.2, 40));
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

class OnePoleLowpass {
  constructor(sr, cutoffHz) {
    this.sr = sr;
    this.z = 0;
    this.a = 0;
    this.setCutoff(cutoffHz);
  }

  setCutoff(cutoffHz) {
    const fc = clamp(cutoffHz, 20, this.sr * 0.45);
    const w = Math.exp((-2 * Math.PI * fc) / this.sr);
    this.a = w;
  }

  process(x) {
    this.z = (1 - this.a) * x + this.a * this.z;
    return this.z;
  }
}

// Lowpass-damped Schroeder/Moorer comb filter for Freeverb-style lush tail
class DampedComb {
  constructor(delaySamples, feedback, damp) {
    this.buf = new Float64Array(delaySamples);
    this.idx = 0;
    this.filterStore = 0;
    this.feedback = feedback;
    this.damp1 = damp;
    this.damp2 = 1 - damp;
  }

  process(input) {
    const output = this.buf[this.idx];
    this.filterStore = output * this.damp2 + this.filterStore * this.damp1;
    this.buf[this.idx] = input + this.filterStore * this.feedback;
    this.idx++;
    if (this.idx >= this.buf.length) this.idx = 0;
    return output;
  }
}

class AllpassDiffuser {
  constructor(delaySamples, feedback) {
    this.buf = new Float64Array(delaySamples);
    this.idx = 0;
    this.feedback = feedback;
  }

  process(input) {
    const bufOut = this.buf[this.idx];
    const output = -input + bufOut;
    this.buf[this.idx] = input + bufOut * this.feedback;
    this.idx++;
    if (this.idx >= this.buf.length) this.idx = 0;
    return output;
  }
}

/**
 * Stereo room/hall reverb:
 * 6 stereo early-reflection taps (11-43ms) + 8 parallel damped combs per channel
 * + 4 series allpass diffusers per channel.
 */
function applyStereoHallReverb(dryL, dryR, opts) {
  const n = dryL.length;
  const wet = opts.wet ?? 0.28;
  const roomSize = opts.roomSize ?? 0.80;
  const damp = opts.damp ?? 0.42;
  const erLevel = opts.earlyLevel ?? 0.16;
  const width = opts.width ?? 0.9;
  const preDelaySamples = Math.round((opts.preDelayMs ?? 12) * SAMPLE_RATE / 1000);
  const inputLpfHz = opts.inputLpfHz ?? 6800;

  const combDelaysL = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const allpassDelaysL = [556, 441, 341, 225];
  const stereoSpread = 23;
  const feedback = clamp(roomSize, 0.35, 0.93);

  const combsL = combDelaysL.map((d) => new DampedComb(d, feedback, damp));
  const combsR = combDelaysL.map((d) => new DampedComb(d + stereoSpread, feedback, damp));
  const allpassL = allpassDelaysL.map((d) => new AllpassDiffuser(d, 0.5));
  const allpassR = allpassDelaysL.map((d) => new AllpassDiffuser(d + stereoSpread, 0.5));

  // 6 stereo early reflection taps (11..43 ms)
  const erTapsL = [
    { d: Math.round(0.0112 * SAMPLE_RATE), g: 0.42 },
    { d: Math.round(0.0178 * SAMPLE_RATE), g: 0.34 },
    { d: Math.round(0.0235 * SAMPLE_RATE), g: 0.28 },
    { d: Math.round(0.0297 * SAMPLE_RATE), g: 0.24 },
    { d: Math.round(0.0361 * SAMPLE_RATE), g: 0.19 },
    { d: Math.round(0.0427 * SAMPLE_RATE), g: 0.15 },
  ];
  const erTapsR = [
    { d: Math.round(0.0126 * SAMPLE_RATE), g: 0.40 },
    { d: Math.round(0.0191 * SAMPLE_RATE), g: 0.33 },
    { d: Math.round(0.0252 * SAMPLE_RATE), g: 0.27 },
    { d: Math.round(0.0319 * SAMPLE_RATE), g: 0.23 },
    { d: Math.round(0.0378 * SAMPLE_RATE), g: 0.18 },
    { d: Math.round(0.0434 * SAMPLE_RATE), g: 0.14 },
  ];

  const preBufL = new Float64Array(Math.max(1, preDelaySamples));
  const preBufR = new Float64Array(Math.max(1, preDelaySamples));
  let preIdx = 0;

  const lpfL = new OnePoleLowpass(SAMPLE_RATE, inputLpfHz);
  const lpfR = new OnePoleLowpass(SAMPLE_RATE, inputLpfHz);
  const erLpfL = new OnePoleLowpass(SAMPLE_RATE, 4800);
  const erLpfR = new OnePoleLowpass(SAMPLE_RATE, 4800);

  const outL = new Float64Array(n);
  const outR = new Float64Array(n);
  const wet1 = wet * (width * 0.5 + 0.5);
  const wet2 = wet * ((1 - width) * 0.5);
  const inputGain = 0.018;

  for (let i = 0; i < n; i++) {
    const dl = dryL[i];
    const dr = dryR[i];

    // Pre-delayed filtered feed for comb bank
    let pdL, pdR;
    if (preDelaySamples > 0) {
      pdL = preBufL[preIdx];
      pdR = preBufR[preIdx];
      preBufL[preIdx] = dl;
      preBufR[preIdx] = dr;
      preIdx++;
      if (preIdx >= preBufL.length) preIdx = 0;
    } else {
      pdL = dl;
      pdR = dr;
    }

    const inMono = (lpfL.process(pdL) + lpfR.process(pdR)) * 0.5 * inputGain;
    const feedL = inMono + lpfL.z * inputGain * 0.25;
    const feedR = inMono + lpfR.z * inputGain * 0.25;

    let sumL = 0;
    let sumR = 0;
    for (let c = 0; c < combsL.length; c++) {
      sumL += combsL[c].process(feedL);
      sumR += combsR[c].process(feedR);
    }

    for (let a = 0; a < allpassL.length; a++) {
      sumL = allpassL[a].process(sumL);
      sumR = allpassR[a].process(sumR);
    }

    // Early reflections
    let erL = 0;
    let erR = 0;
    for (let t = 0; t < erTapsL.length; t++) {
      const idxL = i - erTapsL[t].d;
      if (idxL >= 0) {
        const src = t % 2 === 0 ? dryL[idxL] : dryR[idxL] * 0.85 + dryL[idxL] * 0.15;
        erL += src * erTapsL[t].g;
      }
      const idxR = i - erTapsR[t].d;
      if (idxR >= 0) {
        const src = t % 2 === 0 ? dryR[idxR] : dryL[idxR] * 0.85 + dryR[idxR] * 0.15;
        erR += src * erTapsR[t].g;
      }
    }
    erL = erLpfL.process(erL) * erLevel;
    erR = erLpfR.process(erR) * erLevel;

    outL[i] = dl + sumL * wet1 + sumR * wet2 + erL;
    outR[i] = dr + sumR * wet1 + sumL * wet2 + erR;
  }

  return { l: outL, r: outR };
}

/**
 * 1) Grand Piano Chord (launch_piano_chord.wav, 2.65s)
 * Warm rolled Dmaj9 chord (D3, A3, E4, F#4, A4, C#5, E5)
 * 3-string detuned unison, physical string inharmonicity, hammer position weighting,
 * frequency-dependent harmonic decay, soft felt hammer thump, keyboard L->R panning.
 */
function generatePianoChord() {
  const duration = 2.65;
  const n = Math.round(duration * SAMPLE_RATE);
  const dryL = new Float64Array(n);
  const dryR = new Float64Array(n);
  const rng = createRng(0x10a0c04d);

  const notes = [
    { midi: 50, start: 0.000, vel: 0.72, pan: -0.46 }, // D3
    { midi: 57, start: 0.052, vel: 0.64, pan: -0.28 }, // A3
    { midi: 64, start: 0.106, vel: 0.60, pan: -0.10 }, // E4
    { midi: 66, start: 0.162, vel: 0.68, pan:  0.04 }, // F#4
    { midi: 69, start: 0.220, vel: 0.66, pan:  0.16 }, // A4
    { midi: 73, start: 0.288, vel: 0.70, pan:  0.32 }, // C#5
    { midi: 76, start: 0.365, vel: 0.64, pan:  0.46 }, // E5
  ];

  const B = 0.00022;
  const stringDetunes = [-1.4, 0.0, 1.6]; // cents

  for (const note of notes) {
    const f0 = midiToFreq(note.midi);
    const startIdx = Math.round(note.start * SAMPLE_RATE);
    const pan = panGains(note.pan);
    // Higher notes decay faster; lower notes sustain longer
    const baseTau = clamp(2.15 - (note.midi - 48) * 0.032, 0.95, 2.35);
    // Relative strike position along string (1/7..1/9 typical for grand piano)
    const strikePos = 0.125 + (note.midi - 50) * 0.0008;
    const maxHarmonic = Math.min(12, Math.floor((SAMPLE_RATE * 0.36) / f0));

    // Hammer felt thump filter (warm wood/felt body)
    const feltBp = new BiquadBandpass(SAMPLE_RATE);
    feltBp.update(clamp(160 + (note.midi - 45) * 18, 150, 900), 1.6);

    const harmonics = [];
    for (let k = 1; k <= maxHarmonic; k++) {
      const inharm = Math.sqrt(1 + B * k * k);
      const combWeight = Math.abs(Math.sin(Math.PI * k * strikePos)) + 0.12;
      // Soft felt rolloff on higher partials so tone stays warm and expressive
      const brightRoll = 1 / Math.pow(k, 1.28);
      const amp = (combWeight * brightRoll) * (k === 1 ? 1.15 : 1.0);
      const tau = baseTau / (1 + 0.34 * (k - 1) * Math.sqrt(k));
      const detuneFreqs = stringDetunes.map((cents) => k * f0 * inharm * Math.pow(2, cents / 1200));
      const phases = stringDetunes.map(() => rng() * Math.PI * 2);
      harmonics.push({ amp, tau, detuneFreqs, phases });
    }

    for (let i = startIdx; i < n; i++) {
      const t = (i - startIdx) / SAMPLE_RATE;
      const attack = cosineFadeIn(t, 0.0042);
      let s = 0;

      for (let h = 0; h < harmonics.length; h++) {
        const H = harmonics[h];
        const env = Math.exp(-t / H.tau);
        if (env < 0.0003) continue;
        const w0 = 2 * Math.PI * H.detuneFreqs[0];
        const w1 = 2 * Math.PI * H.detuneFreqs[1];
        const w2 = 2 * Math.PI * H.detuneFreqs[2];
        const unison =
          0.32 * Math.sin(w0 * t + H.phases[0]) +
          0.38 * Math.sin(w1 * t + H.phases[1]) +
          0.30 * Math.sin(w2 * t + H.phases[2]);
        s += H.amp * env * unison;
      }

      // Soft felt hammer knock (first ~16ms)
      if (t < 0.028) {
        const noise = rng() * 2 - 1;
        const feltEnv = Math.exp(-t / 0.0055);
        s += feltBp.process(noise) * feltEnv * 0.14;
      }

      // Gentle pedal release tail near end of file
      const tailFade = cosineFadeOut(i / SAMPLE_RATE, duration - 0.36, duration - 0.02);
      const val = s * attack * note.vel * tailFade * 0.32;
      dryL[i] += val * pan.l;
      dryR[i] += val * pan.r;
    }
  }

  // Slight global warmth LPF to avoid any harsh digital edge
  const toneL = new BiquadLowpass(SAMPLE_RATE);
  const toneR = new BiquadLowpass(SAMPLE_RATE);
  toneL.update(5600, 0.65);
  toneR.update(5600, 0.65);
  for (let i = 0; i < n; i++) {
    dryL[i] = toneL.process(dryL[i]);
    dryR[i] = toneR.process(dryR[i]);
  }

  const rev = applyStereoHallReverb(dryL, dryR, {
    wet: 0.31,
    roomSize: 0.82,
    damp: 0.46,
    earlyLevel: 0.17,
    preDelayMs: 14,
    inputLpfHz: 5200,
    width: 0.92,
  });

  return finalizeStereoBuffer(rev.l, rev.r, 0.84, 0.135, 0.95, duration, 0x20a1b2c3);
}

/**
 * 2) Harp & Celesta Dawn (launch_harp_dawn.wav, 2.55s)
 * True Karplus-Strong fractional-delay plucked string waveguide across Fmaj9
 * (F3, C4, G4, A4, C5, E5, G5, A5, C6), plus soft celesta sparkle on top notes.
 */
function renderKarplusString(freq, lengthSamples, decay, brightness, rng) {
  const exactDelay = SAMPLE_RATE / freq - 0.5;
  const intDelay = Math.max(2, Math.floor(exactDelay));
  const frac = exactDelay - intDelay;
  const bufSize = intDelay + 2;
  const ring = new Float64Array(bufSize);

  // Warm low-passed noise pluck excitation
  const excLp = new OnePoleLowpass(SAMPLE_RATE, clamp(freq * (3.2 + brightness * 4.0), 800, 6200));
  for (let i = 0; i < intDelay + 1; i++) {
    const raw = (rng() * 2 - 1);
    const shape = Math.sin(Math.PI * (i / (intDelay + 1)));
    ring[i] = excLp.process(raw) * (0.4 + 0.6 * shape);
  }
  // Remove DC from excitation
  let sum = 0;
  for (let i = 0; i < intDelay + 1; i++) sum += ring[i];
  const mean = sum / (intDelay + 1);
  for (let i = 0; i < intDelay + 1; i++) ring[i] -= mean;

  const out = new Float64Array(lengthSamples);
  let writeIdx = 0;
  let prevFiltered = 0;
  let lpState = 0;
  const bodyLp = new OnePoleLowpass(SAMPLE_RATE, clamp(freq * 7.0, 2600, 6800));
  const dampCoeff = clamp(0.45 - brightness * 0.16, 0.22, 0.48);

  for (let i = 0; i < lengthSamples; i++) {
    let r0 = writeIdx - intDelay;
    if (r0 < 0) r0 += bufSize;
    let r1 = r0 - 1;
    if (r1 < 0) r1 += bufSize;

    // Linear fractional delay interpolation
    const delayed = ring[r0] * (1 - frac) + ring[r1] * frac;
    // Gentle 2-point + 1-pole loop filter
    lpState = lpState * dampCoeff + delayed * (1 - dampCoeff);
    const avg = (lpState + prevFiltered) * 0.5;
    prevFiltered = lpState;

    const fb = avg * decay;
    ring[writeIdx] = fb;
    writeIdx++;
    if (writeIdx >= bufSize) writeIdx = 0;

    const atk = cosineFadeIn(i / SAMPLE_RATE, 0.0025);
    out[i] = bodyLp.process(delayed) * atk;
  }

  return out;
}

function generateHarpDawn() {
  const duration = 2.55;
  const n = Math.round(duration * SAMPLE_RATE);
  const dryL = new Float64Array(n);
  const dryR = new Float64Array(n);
  const rng = createRng(0x34a8b001);

  const notes = [
    { midi: 53, start: 0.000, vel: 0.62, pan: -0.60, decay: 0.9968, bright: 0.45 }, // F3
    { midi: 60, start: 0.058, vel: 0.58, pan: -0.45, decay: 0.9965, bright: 0.50 }, // C4
    { midi: 67, start: 0.118, vel: 0.58, pan: -0.28, decay: 0.9962, bright: 0.55 }, // G4
    { midi: 69, start: 0.178, vel: 0.60, pan: -0.12, decay: 0.9960, bright: 0.58 }, // A4
    { midi: 72, start: 0.242, vel: 0.62, pan:  0.04, decay: 0.9958, bright: 0.60 }, // C5
    { midi: 76, start: 0.308, vel: 0.60, pan:  0.20, decay: 0.9955, bright: 0.64 }, // E5
    { midi: 79, start: 0.376, vel: 0.62, pan:  0.34, decay: 0.9952, bright: 0.66 }, // G5
    { midi: 81, start: 0.446, vel: 0.60, pan:  0.48, decay: 0.9950, bright: 0.68, celesta: true }, // A5
    { midi: 84, start: 0.518, vel: 0.66, pan:  0.60, decay: 0.9948, bright: 0.72, celesta: true }, // C6
  ];

  for (const note of notes) {
    const startIdx = Math.round(note.start * SAMPLE_RATE);
    const len = n - startIdx;
    const f0 = midiToFreq(note.midi);
    const stringBuf = renderKarplusString(f0, len, note.decay, note.bright, rng);
    const pan = panGains(note.pan);

    for (let j = 0; j < len; j++) {
      const i = startIdx + j;
      const t = j / SAMPLE_RATE;
      const tail = cosineFadeOut(i / SAMPLE_RATE, duration - 0.38, duration - 0.02);
      let s = stringBuf[j] * note.vel * 0.78;

      // Soft celesta harmonic sparkle on top 2 notes
      if (note.celesta) {
        const cAtk = cosineFadeIn(t, 0.004);
        const cBody =
          0.22 * Math.exp(-t / 1.05) * Math.sin(2 * Math.PI * f0 * t) +
          0.07 * Math.exp(-t / 0.45) * Math.sin(2 * Math.PI * f0 * 2.0 * t) +
          0.03 * Math.exp(-t / 0.22) * Math.sin(2 * Math.PI * f0 * 4.0 * t);
        s += cBody * cAtk * note.vel * 0.72;
      }

      s *= tail;
      dryL[i] += s * pan.l;
      dryR[i] += s * pan.r;
    }
  }

  // Gentle wooden soundboard resonance body warmth
  const lpL = new BiquadLowpass(SAMPLE_RATE);
  const lpR = new BiquadLowpass(SAMPLE_RATE);
  lpL.update(6400, 0.65);
  lpR.update(6400, 0.65);
  for (let i = 0; i < n; i++) {
    dryL[i] = lpL.process(dryL[i]);
    dryR[i] = lpR.process(dryR[i]);
  }

  const rev = applyStereoHallReverb(dryL, dryR, {
    wet: 0.34,
    roomSize: 0.84,
    damp: 0.40,
    earlyLevel: 0.16,
    preDelayMs: 16,
    inputLpfHz: 6000,
    width: 0.96,
  });

  return finalizeStereoBuffer(rev.l, rev.r, 0.82, 0.125, 0.95, duration, 0x39c4d102);
}

/**
 * 3) Wood Marimba Jingle (launch_wood_marimba.wav, 2.00s)
 * Physical rosewood marimba bar model: fundamental + 3.985x 2-octave overtone (fast decay)
 * + brief 9.2x wood click + soft yarn mallet band-passed knock.
 * Crisp 4-note rising jingle: C4+G4 -> B4 -> D5 -> G5 (with soft warm C3+G4+D5 landing).
 */
function generateWoodMarimba() {
  const duration = 2.00;
  const n = Math.round(duration * SAMPLE_RATE);
  const dryL = new Float64Array(n);
  const dryR = new Float64Array(n);
  const rng = createRng(0x55b0a22d);

  const hits = [
    // Beat 1: warm C4 + G4 open fifth
    { midi: 60, start: 0.015, vel: 0.68, pan: -0.28, tau: 0.56 }, // C4
    { midi: 67, start: 0.025, vel: 0.60, pan:  0.10, tau: 0.46 }, // G4
    // Beat 2: B4
    { midi: 71, start: 0.165, vel: 0.66, pan: -0.10, tau: 0.44 }, // B4
    // Beat 3: D5
    { midi: 74, start: 0.315, vel: 0.72, pan:  0.16, tau: 0.42 }, // D5
    // Beat 4: G5 bright resolution + soft C3+G4+D5 warm cushion
    { midi: 48, start: 0.475, vel: 0.52, pan: -0.20, tau: 0.82 }, // C3
    { midi: 67, start: 0.482, vel: 0.44, pan: -0.32, tau: 0.66 }, // G4
    { midi: 74, start: 0.488, vel: 0.46, pan:  0.26, tau: 0.62 }, // D5
    { midi: 79, start: 0.480, vel: 0.78, pan:  0.04, tau: 0.64 }, // G5
  ];

  for (const hit of hits) {
    const f0 = midiToFreq(hit.midi);
    const startIdx = Math.round(hit.start * SAMPLE_RATE);
    const pan = panGains(hit.pan);
    const malletBp = new BiquadBandpass(SAMPLE_RATE);
    malletBp.update(clamp(f0 * 2.1, 450, 2600), 2.4);

    const tau2 = hit.tau * 0.24; // 3.985x overtone fades faster
    const tau3 = 0.032;          // 9.2x brief wooden click
    const p1 = rng() * 0.4;
    const p2 = rng() * 0.6;
    const p3 = rng() * 0.8;

    for (let i = startIdx; i < n; i++) {
      const t = (i - startIdx) / SAMPLE_RATE;
      const atk = cosineFadeIn(t, 0.0022);
      const fund = Math.exp(-t / hit.tau) * Math.sin(2 * Math.PI * f0 * t + p1);
      // Resonator tube gives warm slight pitch stability; 3.985x is classic marimba arch tuning
      const over1 = 0.26 * Math.exp(-t / tau2) * Math.sin(2 * Math.PI * (f0 * 3.985) * t + p2);
      const over2 = f0 * 9.2 < SAMPLE_RATE * 0.36
        ? 0.08 * Math.exp(-t / tau3) * Math.sin(2 * Math.PI * (f0 * 9.2) * t + p3)
        : 0;

      // Soft yarn mallet knock
      let mallet = 0;
      if (t < 0.018) {
        const noise = rng() * 2 - 1;
        mallet = malletBp.process(noise) * Math.exp(-t / 0.0038) * 0.26;
      }

      const tail = cosineFadeOut(i / SAMPLE_RATE, duration - 0.26, duration - 0.02);
      const val = (fund + over1 + over2 + mallet) * atk * hit.vel * tail * 0.56;
      dryL[i] += val * pan.l;
      dryR[i] += val * pan.r;
    }
  }

  // Warm rosewood body LPF
  const lpL = new BiquadLowpass(SAMPLE_RATE);
  const lpR = new BiquadLowpass(SAMPLE_RATE);
  lpL.update(4800, 0.707);
  lpR.update(4800, 0.707);
  for (let i = 0; i < n; i++) {
    dryL[i] = lpL.process(dryL[i]);
    dryR[i] = lpR.process(dryR[i]);
  }

  // Tight warm wooden studio room
  const rev = applyStereoHallReverb(dryL, dryR, {
    wet: 0.22,
    roomSize: 0.62,
    damp: 0.52,
    earlyLevel: 0.22,
    preDelayMs: 9,
    inputLpfHz: 4600,
    width: 0.86,
  });

  return finalizeStereoBuffer(rev.l, rev.r, 0.84, 0.135, 0.95, duration, 0x5d11e003);
}

/**
 * 4) Crystal Jingle (launch_crystal_jingle.wav, 2.30s)
 * Clean musical glass-bell chime (partials [1, 2, 3, 4.02] with gentle ±0.9 Hz shimmer,
 * warm rolloff above 5 kHz so never piercing) playing B4 -> E5 -> F#5+B5
 * over a velvety low-passed E-major pad bed (E3+B3+F#4 at ~-15 dB).
 */
function generateCrystalJingle() {
  const duration = 2.30;
  const n = Math.round(duration * SAMPLE_RATE);
  const dryL = new Float64Array(n);
  const dryR = new Float64Array(n);
  const rng = createRng(0x6c79a574);

  // Velvety low-passed E major add9 pad bed
  const padNotes = [
    { midi: 52, pan: -0.35, gain: 0.26 }, // E3
    { midi: 59, pan:  0.30, gain: 0.22 }, // B3
    { midi: 66, pan:  0.00, gain: 0.18 }, // F#4
  ];
  const padL = new Float64Array(n);
  const padR = new Float64Array(n);
  for (const pn of padNotes) {
    const f = midiToFreq(pn.midi);
    const pan = panGains(pn.pan);
    const ph1 = rng() * Math.PI * 2;
    const ph2 = rng() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const env = cosineFadeIn(t, 0.24) * Math.exp(-Math.max(0, t - 0.35) / 1.05) * cosineFadeOut(t, duration - 0.42, duration - 0.02);
      const s = (0.55 * Math.sin(2 * Math.PI * f * t + ph1) + 0.45 * Math.sin(2 * Math.PI * (f * 1.0025) * t + ph2)) * env * pn.gain;
      padL[i] += s * pan.l;
      padR[i] += s * pan.r;
    }
  }
  const padLpL = new BiquadLowpass(SAMPLE_RATE);
  const padLpR = new BiquadLowpass(SAMPLE_RATE);
  padLpL.update(900, 0.7);
  padLpR.update(900, 0.7);
  for (let i = 0; i < n; i++) {
    dryL[i] += padLpL.process(padL[i]) * 0.36;
    dryR[i] += padLpR.process(padR[i]) * 0.36;
  }

  // Clean glass-bell chime cadence: B4 -> E5 -> F#5 + B5
  const bells = [
    { midi: 71, start: 0.020, vel: 0.64, pan: -0.26, tau: 1.05 }, // B4
    { midi: 76, start: 0.195, vel: 0.68, pan:  0.22, tau: 1.15 }, // E5
    { midi: 78, start: 0.385, vel: 0.62, pan: -0.18, tau: 1.25 }, // F#5
    { midi: 83, start: 0.415, vel: 0.72, pan:  0.20, tau: 1.38 }, // B5
  ];
  const partials = [
    { ratio: 1.00, beat: 0.85, weight: 0.76, tauScale: 1.00 },
    { ratio: 2.00, beat: 0.90, weight: 0.28, tauScale: 0.62 },
    { ratio: 3.00, beat: 0.75, weight: 0.11, tauScale: 0.38 },
    { ratio: 4.02, beat: 1.10, weight: 0.055, tauScale: 0.24 },
  ];

  for (const bell of bells) {
    const f0 = midiToFreq(bell.midi);
    const startIdx = Math.round(bell.start * SAMPLE_RATE);
    const pan = panGains(bell.pan);
    const phases = partials.map(() => rng() * Math.PI * 2);

    for (let i = startIdx; i < n; i++) {
      const t = (i - startIdx) / SAMPLE_RATE;
      const atk = cosineFadeIn(t, 0.0055);
      let s = 0;
      for (let p = 0; p < partials.length; p++) {
        const pt = partials[p];
        const f = f0 * pt.ratio;
        if (f > 5400) {
          // Gentle warm rolloff above 5kHz so glass chimes never pierce
          const att = clamp(1 - (f - 5400) / 3600, 0.15, 1);
          const env = Math.exp(-t / (bell.tau * pt.tauScale));
          s += pt.weight * att * env * (0.65 * Math.sin(2 * Math.PI * f * t + phases[p]) + 0.35 * Math.sin(2 * Math.PI * (f + pt.beat) * t + phases[p]));
        } else {
          const env = Math.exp(-t / (bell.tau * pt.tauScale));
          s += pt.weight * env * (0.65 * Math.sin(2 * Math.PI * f * t + phases[p]) + 0.35 * Math.sin(2 * Math.PI * (f + pt.beat) * t + phases[p]));
        }
      }
      const tail = cosineFadeOut(i / SAMPLE_RATE, duration - 0.36, duration - 0.02);
      const val = s * atk * bell.vel * tail * 0.42;
      dryL[i] += val * pan.l;
      dryR[i] += val * pan.r;
    }
  }

  // Smooth warm ceiling above 5 kHz
  const lpL = new BiquadLowpass(SAMPLE_RATE);
  const lpR = new BiquadLowpass(SAMPLE_RATE);
  lpL.update(5100, 0.65);
  lpR.update(5100, 0.65);
  for (let i = 0; i < n; i++) {
    dryL[i] = lpL.process(dryL[i]);
    dryR[i] = lpR.process(dryR[i]);
  }

  const rev = applyStereoHallReverb(dryL, dryR, {
    wet: 0.36,
    roomSize: 0.85,
    damp: 0.38,
    earlyLevel: 0.16,
    preDelayMs: 15,
    inputLpfHz: 5400,
    width: 0.96,
  });

  return finalizeStereoBuffer(rev.l, rev.r, 0.82, 0.130, 0.95, duration, 0x6f9e2004);
}

/**
 * 5) Horizon Swell (launch_horizon_swell.wav, 3.00s)
 * Lush OS-startup inspired orchestral/analog Ebmaj9 chord (Eb2, Bb2, Eb3, G3, Bb3, D4, F4, Bb4)
 * through a time-varying 2-pole resonant LPF sweeping 280 Hz -> 2300 Hz -> 700 Hz,
 * accented by one delicate Bb5 chime at the bloom peak (~0.58s).
 */
function generateHorizonSwell() {
  const duration = 3.00;
  const n = Math.round(duration * SAMPLE_RATE);
  const rawL = new Float64Array(n);
  const rawR = new Float64Array(n);
  const rng = createRng(0x70a120a5);

  const voices = [
    { midi: 39, pan:  0.00, gain: 0.28, sub: true }, // Eb2
    { midi: 46, pan: -0.25, gain: 0.22 },            // Bb2
    { midi: 51, pan:  0.22, gain: 0.20 },            // Eb3
    { midi: 55, pan: -0.42, gain: 0.19 },            // G3
    { midi: 58, pan:  0.40, gain: 0.18 },            // Bb3
    { midi: 62, pan: -0.22, gain: 0.16 },            // D4
    { midi: 65, pan:  0.24, gain: 0.15 },            // F4
    { midi: 70, pan:  0.05, gain: 0.14 },            // Bb4
  ];

  // Band-limited warm saw/triangle blend per voice using additive harmonics (zero aliasing)
  const voiceData = voices.map((v) => {
    const f0 = midiToFreq(v.midi);
    const maxH = Math.min(v.sub ? 6 : 10, Math.floor((SAMPLE_RATE * 0.28) / f0));
    const pan = panGains(v.pan);
    const detunes = v.sub ? [1.0, 1.0015] : [0.9965, 1.0, 1.0038];
    const osc = detunes.map((d) => ({
      f: f0 * d,
      phase: rng() * Math.PI * 2,
      gain: 1 / detunes.length,
    }));
    return { v, maxH, pan, osc };
  });

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    // Swell envelope: blooms up to ~0.58s, settles gently through 3.0s
    const swell =
      smoothstep(0.0, 0.56, t) *
      (0.32 + 0.68 * Math.exp(-Math.max(0, t - 0.56) / 1.15)) *
      cosineFadeOut(t, 2.25, duration - 0.02);

    let l = 0;
    let r = 0;
    for (let vi = 0; vi < voiceData.length; vi++) {
      const vd = voiceData[vi];
      let sample = 0;
      for (let oi = 0; oi < vd.osc.length; oi++) {
        const o = vd.osc[oi];
        const w = 2 * Math.PI * o.f;
        let wave = 0;
        for (let k = 1; k <= vd.maxH; k++) {
          // Warm analog saw/triangle hybrid spectrum (1 / k^1.18)
          wave += Math.sin(w * k * t + o.phase * k) / Math.pow(k, 1.18);
        }
        sample += wave * o.gain;
      }
      sample *= vd.v.gain * 0.55;
      l += sample * vd.pan.l;
      r += sample * vd.pan.r;
    }

    rawL[i] = l * swell;
    rawR[i] = r * swell;
  }

  // Time-varying 2-pole resonant LPF sweeping 280 Hz -> 2300 Hz -> 700 Hz
  const lpfL = new BiquadLowpass(SAMPLE_RATE);
  const lpfR = new BiquadLowpass(SAMPLE_RATE);
  const dryL = new Float64Array(n);
  const dryR = new Float64Array(n);
  const peakTime = 0.58;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    if ((i & 7) === 0) {
      let cutoff;
      if (t <= peakTime) {
        const p = smoothstep(0.0, peakTime, t);
        cutoff = 280 * Math.pow(2300 / 280, p);
      } else {
        const p = smoothstep(peakTime, duration - 0.25, t);
        cutoff = 2300 * Math.pow(700 / 2300, Math.pow(p, 0.85));
      }
      lpfL.update(cutoff, 1.25);
      lpfR.update(cutoff, 1.25);
    }
    dryL[i] = lpfL.process(rawL[i]);
    dryR[i] = lpfR.process(rawR[i]);
  }

  // Delicate Bb5 chime accent right at the bloom peak (0.58s)
  const fChime = midiToFreq(82); // Bb5 (~932.3 Hz)
  const chimeStart = Math.round(0.56 * SAMPLE_RATE);
  for (let i = chimeStart; i < n; i++) {
    const t = (i - chimeStart) / SAMPLE_RATE;
    const atk = cosineFadeIn(t, 0.012);
    const tail = cosineFadeOut(i / SAMPLE_RATE, duration - 0.45, duration - 0.02);
    const c =
      (0.75 * Math.exp(-t / 1.15) * Math.sin(2 * Math.PI * fChime * t) +
        0.18 * Math.exp(-t / 0.55) * Math.sin(2 * Math.PI * fChime * 2.0 * t + 0.4) +
        0.05 * Math.exp(-t / 0.28) * Math.sin(2 * Math.PI * fChime * 3.0 * t + 0.9)) *
      atk * tail * 0.20;
    const pan = panGains(0.08 * Math.sin(t * 1.4));
    dryL[i] += c * pan.l;
    dryR[i] += c * pan.r;
  }

  const rev = applyStereoHallReverb(dryL, dryR, {
    wet: 0.38,
    roomSize: 0.88,
    damp: 0.42,
    earlyLevel: 0.16,
    preDelayMs: 18,
    inputLpfHz: 5600,
    width: 0.98,
  });

  return finalizeStereoBuffer(rev.l, rev.r, 0.84, 0.145, 0.95, duration, 0x73e11005);
}

/**
 * 6) Zen Singing Bowl / Ambient Chime (launch_soft_chime.wav, 2.80s)
 * Deep warm acoustic singing bowl on serene F3 + C4 + A4 interval,
 * 18ms soft felt attack, slow organic 0.7-1.3 Hz beating, warm overtones.
 */
function generateSoftChime() {
  const duration = 2.80;
  const n = Math.round(duration * SAMPLE_RATE);
  const dryL = new Float64Array(n);
  const dryR = new Float64Array(n);
  const rng = createRng(0x88c01234);

  const bowls = [
    {
      midi: 53, start: 0.00, vel: 0.78, pan: -0.18, tau: 2.05,
      modes: [
        { r: 1.000, beat: 0.72, w: 0.95, tScale: 1.00 },
        { r: 2.002, beat: 1.10, w: 0.26, tScale: 0.72 },
        { r: 2.756, beat: 1.28, w: 0.14, tScale: 0.48 },
        { r: 3.980, beat: 0.94, w: 0.06, tScale: 0.32 },
      ],
    }, // F3
    {
      midi: 60, start: 0.14, vel: 0.56, pan: 0.24, tau: 1.90,
      modes: [
        { r: 1.000, beat: 0.88, w: 0.88, tScale: 1.00 },
        { r: 2.004, beat: 1.18, w: 0.20, tScale: 0.65 },
        { r: 3.012, beat: 1.32, w: 0.08, tScale: 0.38 },
      ],
    }, // C4
    {
      midi: 69, start: 0.28, vel: 0.46, pan: 0.02, tau: 1.75,
      modes: [
        { r: 1.000, beat: 0.95, w: 0.86, tScale: 1.00 },
        { r: 2.001, beat: 1.25, w: 0.18, tScale: 0.56 },
        { r: 2.990, beat: 1.05, w: 0.07, tScale: 0.32 },
      ],
    }, // A4
  ];

  for (const bowl of bowls) {
    const f0 = midiToFreq(bowl.midi);
    const startIdx = Math.round(bowl.start * SAMPLE_RATE);
    const pan = panGains(bowl.pan);
    const phases = bowl.modes.map(() => rng() * Math.PI * 2);

    // Subtle soft suede mallet puff
    const malletLp = new OnePoleLowpass(SAMPLE_RATE, 680);

    for (let i = startIdx; i < n; i++) {
      const t = (i - startIdx) / SAMPLE_RATE;
      const atk = cosineFadeIn(t, 0.018);
      const tail = cosineFadeOut(i / SAMPLE_RATE, duration - 0.52, duration - 0.02);

      let sL = 0;
      let sR = 0;
      for (let m = 0; m < bowl.modes.length; m++) {
        const md = bowl.modes[m];
        const f = f0 * md.r;
        const env = Math.exp(-t / (bowl.tau * md.tScale));
        const ph = phases[m];
        // Slight L/R phase offset for organic rotating singing-bowl shimmer
        const o1 = Math.sin(2 * Math.PI * f * t + ph);
        const o2L = Math.sin(2 * Math.PI * (f + md.beat) * t + ph * 1.15);
        const o2R = Math.sin(2 * Math.PI * (f - md.beat * 0.6) * t + ph * 0.85);
        sL += md.w * env * (0.62 * o1 + 0.38 * o2L);
        sR += md.w * env * (0.62 * o1 + 0.38 * o2R);
      }

      if (t < 0.045) {
        const thump = malletLp.process((rng() * 2 - 1) * Math.exp(-t / 0.012)) * 0.14;
        sL += thump;
        sR += thump;
      }

      const scale = atk * bowl.vel * tail * 0.38;
      dryL[i] += (sL * pan.l + sR * (1 - pan.l) * 0.15) * scale;
      dryR[i] += (sR * pan.r + sL * (1 - pan.r) * 0.15) * scale;
    }
  }

  // Calm stereo warmth LPF
  const lpL = new BiquadLowpass(SAMPLE_RATE);
  const lpR = new BiquadLowpass(SAMPLE_RATE);
  lpL.update(4200, 0.65);
  lpR.update(4200, 0.65);
  for (let i = 0; i < n; i++) {
    dryL[i] = lpL.process(dryL[i]);
    dryR[i] = lpR.process(dryR[i]);
  }

  const rev = applyStereoHallReverb(dryL, dryR, {
    wet: 0.34,
    roomSize: 0.85,
    damp: 0.48,
    earlyLevel: 0.15,
    preDelayMs: 14,
    inputLpfHz: 4200,
    width: 0.94,
  });

  return finalizeStereoBuffer(rev.l, rev.r, 0.82, 0.140, 0.95, duration, 0x89f00006);
}

/**
 * Transparent soft knee limiter above `threshold` (0.88) to tame any rare peak without pumping.
 */
function softLimit(x, threshold) {
  const a = Math.abs(x);
  if (a <= threshold) return x;
  const excess = a - threshold;
  const headroom = 1.0 - threshold;
  const compressed = threshold + headroom * Math.tanh(excess / headroom);
  return x < 0 ? -compressed : compressed;
}

/**
 * Shared stereo mastering chain:
 * - DC removal with smooth end fades
 * - RMS loudness balancing capped by peak ceiling
 * - Soft transparent knee limiter above 0.88
 * - Exact zero endpoints on both channels
 * - 1-LSB stereo TPDF dither
 */
function finalizeStereoBuffer(bufL, bufR, targetPeak, targetRms, maxGainBoost, _duration, ditherSeed) {
  const n = bufL.length;
  let sumL = 0;
  let sumR = 0;
  for (let i = 0; i < n; i++) {
    sumL += bufL[i];
    sumR += bufR[i];
  }
  const meanL = sumL / n;
  const meanR = sumR / n;
  const fadeSamples = Math.min(256, Math.floor(n / 8));

  let rmsSqSum = 0;
  let rawPeak = 0;
  for (let i = 0; i < n; i++) {
    const dcW =
      i < fadeSamples
        ? i / fadeSamples
        : i >= n - fadeSamples
          ? (n - 1 - i) / fadeSamples
          : 1;
    bufL[i] -= meanL * dcW;
    bufR[i] -= meanR * dcW;
    if (i === 0 || i === n - 1) {
      bufL[i] = 0;
      bufR[i] = 0;
    }
    const al = Math.abs(bufL[i]);
    const ar = Math.abs(bufR[i]);
    if (al > rawPeak) rawPeak = al;
    if (ar > rawPeak) rawPeak = ar;
    rmsSqSum += bufL[i] * bufL[i] + bufR[i] * bufR[i];
  }

  const rawRms = Math.sqrt(rmsSqSum / (2 * n));
  // Normalize toward targetPeak, gently guided by targetRms for balanced perceived loudness
  const peakScale = rawPeak > 0 ? targetPeak / rawPeak : 1;
  const rmsScale = rawRms > 0 ? (targetRms / rawRms) * (maxGainBoost || 1) : peakScale;
  const scale = Math.min(peakScale * 1.15, Math.max(peakScale * 0.85, rmsScale));

  const rng = createRng(ditherSeed);
  const pcmL = new Int16Array(n);
  const pcmR = new Int16Array(n);

  let finalPeak = 0;
  let finalRmsSq = 0;
  let clipped = 0;
  let badNumbers = 0;

  // Measure post-limiter peak so final peak never exceeds targetPeak + 0.02
  let postPeak = 0;
  const limL = new Float64Array(n);
  const limR = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const sl = softLimit(bufL[i] * scale, 0.88);
    const sr = softLimit(bufR[i] * scale, 0.88);
    limL[i] = sl;
    limR[i] = sr;
    const pl = Math.abs(sl);
    const pr = Math.abs(sr);
    if (pl > postPeak) postPeak = pl;
    if (pr > postPeak) postPeak = pr;
  }
  const safetyScale = postPeak > targetPeak ? targetPeak / postPeak : 1;

  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(limL[i]) || !Number.isFinite(limR[i])) {
      badNumbers++;
      limL[i] = 0;
      limR[i] = 0;
    }
    let ql, qr;
    if (i === 0 || i === n - 1) {
      ql = 0;
      qr = 0;
    } else {
      const fl = limL[i] * safetyScale;
      const fr = limR[i] * safetyScale;
      const dL = rng() - rng();
      const dR = rng() - rng();
      const rawQl = Math.round(fl * 32767 + dL);
      const rawQr = Math.round(fr * 32767 + dR);
      if (rawQl > 32767 || rawQl < -32767 || rawQr > 32767 || rawQr < -32767) clipped++;
      ql = clamp(rawQl, -32767, 32767);
      qr = clamp(rawQr, -32767, 32767);
    }
    pcmL[i] = ql;
    pcmR[i] = qr;
    const nl = ql / 32768;
    const nr = qr / 32768;
    if (Math.abs(nl) > finalPeak) finalPeak = Math.abs(nl);
    if (Math.abs(nr) > finalPeak) finalPeak = Math.abs(nr);
    finalRmsSq += nl * nl + nr * nr;
  }

  const finalRms = Math.sqrt(finalRmsSq / (2 * n));
  return {
    pcmL,
    pcmR,
    stats: {
      channels: 2,
      sampleRate: SAMPLE_RATE,
      frames: n,
      durationSec: +(n / SAMPLE_RATE).toFixed(2),
      peakDb: +(20 * Math.log10(Math.max(1e-9, finalPeak))).toFixed(2),
      rmsDb: +(20 * Math.log10(Math.max(1e-9, finalRms))).toFixed(2),
      bytes: n * 4 + 44,
      clipped,
      badNumbers,
      startEnd: [pcmL[0], pcmR[0], pcmL[n - 1], pcmR[n - 1]],
    },
  };
}

function buildWavStereo16(pcmL, pcmR, sampleRate) {
  const frames = pcmL.length;
  const dataSize = frames * 4;
  const buf = Buffer.allocUnsafe(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);               // PCM
  buf.writeUInt16LE(2, 22);               // Stereo
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);  // Byte rate
  buf.writeUInt16LE(4, 32);               // Block align
  buf.writeUInt16LE(16, 34);              // Bits per sample
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    buf.writeInt16LE(pcmL[i], offset);
    buf.writeInt16LE(pcmR[i], offset + 2);
    offset += 4;
  }
  return buf;
}

const PRESETS = [
  { id: 'piano_chord', label: 'グランドピアノ', fn: generatePianoChord },
  { id: 'harp_dawn', label: 'ハープ＆チェレスタ', fn: generateHarpDawn },
  { id: 'wood_marimba', label: 'ウッドマリンバ', fn: generateWoodMarimba },
  { id: 'crystal_jingle', label: 'クリスタル・ジングル', fn: generateCrystalJingle },
  { id: 'horizon_swell', label: 'ホライゾン・スウェル', fn: generateHorizonSwell },
  { id: 'soft_chime', label: '禅ベル・アンビエント', fn: generateSoftChime },
];

const LEGACY_ANDROID_FILES = ['chrome_sweep.wav', 'chrome_glint.wav'];

function main() {
  fs.mkdirSync(WEB_OUT_DIR, { recursive: true });
  fs.mkdirSync(ANDROID_OUT_DIR, { recursive: true });

  for (const legacy of LEGACY_ANDROID_FILES) {
    const p = path.join(ANDROID_OUT_DIR, legacy);
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
      console.log('Removed legacy:', p);
    }
  }

  let totalBytes = 0;
  for (const preset of PRESETS) {
    const result = preset.fn();
    const wav = buildWavStereo16(result.pcmL, result.pcmR, SAMPLE_RATE);
    const filename = `launch_${preset.id}.wav`;
    const webPath = path.join(WEB_OUT_DIR, filename);
    const androidPath = path.join(ANDROID_OUT_DIR, filename);
    fs.writeFileSync(webPath, wav);
    fs.writeFileSync(androidPath, wav);
    totalBytes += wav.length;
    console.log(`Generated ${filename} (${preset.label}):`, result.stats);
  }
  console.log(`Total preset audio size (per platform): ${(totalBytes / 1024 / 1024).toFixed(2)} MB (${totalBytes} bytes)`);
}

main();
