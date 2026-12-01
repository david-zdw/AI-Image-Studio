// Original mechanical detent: spring pawl impact plus two damped tooth contacts.
// Run with Node; no recorded inputs/dependencies.
const fs = require('node:fs');
const path = require('node:path');
const rate = 48000;
const duration = 0.043;
const frames = Math.round(rate * duration);
const waveform = [];
let state = 0x6a09e667;
let bodyNoise = 0;
let drift = 0;
const ease = x => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
const ring = (t, freq, decay) => Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / decay);
for (let i = 0; i < frames; i++) {
  const t = i / rate;
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  bodyNoise += 0.34 * ((state / 0x80000000 - 1) - bodyNoise);
  drift += 0.06 * (bodyNoise - drift);
  const grain = bodyNoise - drift;
  const impact = ease(t / 0.00075) * (
    0.53 * grain * Math.exp(-t / 0.0037) +
    0.45 * ring(t, 980, 0.00375) +
    0.39 * ring(t, 1920, 0.00305) +
    0.24 * ring(t, 3140, 0.00210) +
    0.17 * ring(t, 4240, 0.00135)
  );
  const u = Math.max(0, t - 0.0067);
  const seat = ease(u / 0.0008) * (
    0.40 * grain * Math.exp(-u / 0.0029) +
    0.42 * ring(u, 815, 0.0037) +
    0.34 * ring(u, 1560, 0.0030) +
    0.17 * ring(u, 2810, 0.00185)
  );
  const v = Math.max(0, t - 0.0132);
  const rebound = ease(v / 0.0008) * (
    0.20 * grain * Math.exp(-v / 0.0022) +
    0.19 * ring(v, 1130, 0.0028) +
    0.16 * ring(v, 2300, 0.0021)
  );
  waveform.push((impact + seat + rebound) * ease((frames - 1 - i) / (rate * 0.008)));
}

const peak = Math.max(...waveform.map(Math.abs));
const wav = Buffer.alloc(44 + frames * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(frames * 2, 40);
// Leave headroom for the OS volume curve, but keep the brief contact audible.
waveform.forEach((x, i) => wav.writeInt16LE(Math.round(32767 * 0.76 * x / peak), 44 + i * 2));
const out = path.resolve(__dirname, '../android/app/src/main/res/raw/studio_wheel_detent.wav');
fs.mkdirSync(path.dirname(out), {recursive: true});
fs.writeFileSync(out, wav);
