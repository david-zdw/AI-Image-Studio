// Original two-contact mechanical detent. Run with Node, no audio inputs/dependencies.
const fs = require('node:fs');
const path = require('node:path');
const rate = 48000;
const duration = 0.027;
const frames = Math.round(rate * duration);
const waveform = [];
let state = 0x6a09e667;
let previousNoise = 0;
let smoothNoise = 0;
const ease = x => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));
const ring = (t, freq, decay) => Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / decay);
for (let i = 0; i < frames; i++) {
  const t = i / rate;
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  smoothNoise += 0.54 * ((state / 0x80000000 - 1) - smoothNoise);
  const grain = smoothNoise - previousNoise;
  previousNoise = smoothNoise;
  const impact = ease(t / 0.00065) * (
    0.88 * grain * Math.exp(-t / 0.00215) +
    0.50 * ring(t, 1130, 0.0019) +
    0.24 * ring(t, 2460, 0.00145) +
    0.16 * ring(t, 3580, 0.00095)
  );
  const u = Math.max(0, t - 0.0051);
  const settle = ease(u / 0.0007) * (
    0.32 * grain * Math.exp(-u / 0.00155) +
    0.23 * ring(u, 825, 0.0021) +
    0.19 * ring(u, 1840, 0.0017)
  );
  waveform.push((impact + settle) * ease((frames - 1 - i) / (rate * 0.006)));
}

const peak = Math.max(...waveform.map(Math.abs));
const wav = Buffer.alloc(44 + frames * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(frames * 2, 40);
// Leave headroom for the OS volume curve, but keep the brief contact audible.
waveform.forEach((x, i) => wav.writeInt16LE(Math.round(32767 * 0.46 * x / peak), 44 + i * 2));
const out = path.resolve(__dirname, '../android/app/src/main/res/raw/studio_wheel_detent.wav');
fs.mkdirSync(path.dirname(out), {recursive: true});
fs.writeFileSync(out, wav);
