// 合成音效：全部 WebAudio 现场合成（UrhoX 移植时离线渲染成 WAV，见移植说明）。
let ctx = null, master = null, noiseBuf = null;
let enabled = true;

export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = enabled ? 0.8 : 0;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12; comp.ratio.value = 4;
  master.connect(comp); comp.connect(ctx.destination);
  const len = ctx.sampleRate * 2;
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w * 0.6 + b * 3.0; }
}
export function isEnabled() { return enabled; }
export function setEnabled(v) { enabled = v; if (master) master.gain.value = v ? 0.8 : 0; if (!v) stopLoops(); }
const ok = () => ctx && enabled;

function noise(dur, { type = 'bandpass', freq = 1000, q = 1, gain = 0.3, attack = 0.005, release = null, f2 = null, when = 0 } = {}) {
  if (!ok()) return;
  const t = ctx.currentTime + when;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (f2) f.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + (release ?? dur));
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t, Math.random()); src.stop(t + (release ?? dur) + 0.05);
}
function tone(freq, dur, { type = 'sine', gain = 0.2, attack = 0.004, f2 = null, when = 0 } = {}) {
  if (!ok()) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

// ---------------- 循环底噪 ----------------
let loops = {};
function loop(name, build) {
  if (!ok()) return null;
  if (!loops[name]) loops[name] = build();
  return loops[name];
}
export function stopLoops() {
  for (const k in loops) { try { loops[k].stop(); } catch (e) { /* */ } }
  loops = {};
}
function noiseLoop(type, freq, q = 0.8) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = 0;
  src.connect(f); f.connect(g); g.connect(master); src.start(0, Math.random());
  return { g, f, stop: () => src.stop() };
}
/** 炉火：level 0..1 */
export function fire(level) {
  const L = loop('fire', () => noiseLoop('lowpass', 300, 0.6));
  if (!L) return;
  L.g.gain.setTargetAtTime(0.04 + 0.22 * level, ctx.currentTime, 0.15);
  L.f.frequency.setTargetAtTime(260 + 900 * level, ctx.currentTime, 0.2);
  if (Math.random() < 0.05 + 0.2 * level) noise(0.03, { freq: 2000 + Math.random() * 3000, q: 5, gain: 0.03 + 0.05 * level });
}
/** 风箱：on 时一呼一吸 */
export function bellows(on) {
  const L = loop('bellows', () => noiseLoop('bandpass', 500, 0.7));
  if (!L) return;
  const t = ctx.currentTime;
  L.g.gain.setTargetAtTime(on ? 0.16 + 0.1 * Math.sin(t * 7) : 0, t, on ? 0.06 : 0.12);
  L.f.frequency.setTargetAtTime(on ? 420 + 200 * Math.sin(t * 7) : 300, t, 0.05);
}
/** 研磨：level 0..1（手速），grit 0..3 粗到细 */
export function grind(level, grit = 0) {
  const L = loop('grind', () => {
    const a = noiseLoop('bandpass', 1500, 1.2);
    return a;
  });
  if (!L) return;
  L.g.gain.setTargetAtTime(0.28 * level * (1 - grit * 0.18), ctx.currentTime, 0.04);
  L.f.frequency.setTargetAtTime(900 + grit * 900 + level * 600, ctx.currentTime, 0.05);
}
/** 淬火沸腾：level 0..1 */
export function boil(level) {
  const L = loop('boil', () => noiseLoop('highpass', 1800, 0.5));
  if (!L) return;
  L.g.gain.setTargetAtTime(0.35 * level, ctx.currentTime, 0.08);
  L.f.frequency.setTargetAtTime(1400 + 1600 * level, ctx.currentTime, 0.1);
  if (level > 0.05 && Math.random() < level * 0.5) tone(300 + Math.random() * 500, 0.05, { gain: 0.04 * level, f2: 900 });
}

// ---------------- 单发 ----------------
export const sfx = {
  click() { tone(880, 0.05, { type: 'triangle', gain: 0.04 }); noise(0.03, { freq: 3000, q: 2, gain: 0.03 }); },
  /** 锤击：hot 0..1（越热越闷），S 力道，big 大锤 */
  clang(hot = 0.5, S = 1, big = true) {
    const f0 = (big ? 820 : 1180) * (1 + 0.15 * (1 - hot)) * (0.95 + Math.random() * 0.1);
    const ring = 0.25 + 1.1 * (1 - hot);
    const g = (big ? 0.2 : 0.14) * (0.4 + 0.6 * S);
    [1, 2.71, 5.32, 8.7].forEach((m, i) => tone(f0 * m, ring * (1 - i * 0.18), { gain: g * [1, 0.45, 0.25, 0.12][i] * (0.5 + 0.5 * (1 - hot)) }));
    tone(big ? 120 : 180, 0.16, { gain: g * 1.4, f2: 60 });
    noise(0.07, { type: 'lowpass', freq: 2400, f2: 400, gain: g * 1.6 });
    if (hot > 0.5) noise(0.25, { type: 'highpass', freq: 3500, gain: 0.05 * hot, attack: 0.01 });
  },
  thud() { tone(90, 0.2, { gain: 0.2, f2: 50 }); noise(0.1, { type: 'lowpass', freq: 600, gain: 0.15 }); },
  fold() { noise(0.5, { type: 'bandpass', freq: 600, f2: 300, q: 3, gain: 0.12, attack: 0.05 }); tone(160, 0.4, { type: 'sawtooth', gain: 0.03, f2: 90 }); },
  chisel() { tone(2400, 0.25, { gain: 0.08 }); noise(0.06, { freq: 4000, q: 3, gain: 0.12 }); },
  sizzle() { noise(0.6, { type: 'highpass', freq: 4000, f2: 2500, gain: 0.08, attack: 0.02 }); },
  coalIn() { noise(0.35, { type: 'lowpass', freq: 900, f2: 300, gain: 0.12, attack: 0.02 }); for (let i = 0; i < 4; i++) noise(0.03, { freq: 2500 + Math.random() * 2500, q: 4, gain: 0.05, when: 0.05 + Math.random() * 0.3 }); },
  plunge(oil) {
    if (oil) { noise(1.6, { type: 'lowpass', freq: 900, f2: 250, gain: 0.35, attack: 0.03 }); tone(70, 0.8, { gain: 0.25, f2: 40 }); }
    else { noise(1.3, { type: 'highpass', freq: 2600, f2: 1500, gain: 0.45, attack: 0.01 }); noise(0.4, { type: 'lowpass', freq: 500, gain: 0.25 }); }
  },
  crack() {
    tone(3800, 1.4, { gain: 0.12, attack: 0.001 }); tone(3800 * 2.3, 0.6, { gain: 0.05, attack: 0.001 });
    noise(0.05, { type: 'highpass', freq: 5000, gain: 0.3 });
  },
  near() { tone(2900, 0.5, { gain: 0.05, attack: 0.001 }); },
  magnet(stick) { if (stick) { tone(1400, 0.05, { type: 'square', gain: 0.05 }); noise(0.04, { freq: 2500, q: 4, gain: 0.08 }); } else { noise(0.08, { type: 'lowpass', freq: 600, gain: 0.05 }); } },
  stoneSwap() { tone(260, 0.12, { gain: 0.1, f2: 140 }); noise(0.1, { type: 'lowpass', freq: 1200, gain: 0.12 }); },
  etch() { noise(1.4, { type: 'highpass', freq: 5000, f2: 7000, gain: 0.06, attack: 0.2 }); for (let i = 0; i < 8; i++) tone(2000 + Math.random() * 3000, 0.08, { gain: 0.015, when: Math.random() * 1.2 }); },
  edge() { noise(0.25, { type: 'bandpass', freq: 5200, q: 4, gain: 0.07, attack: 0.02 }); },
  snap() { tone(500, 0.08, { type: 'triangle', gain: 0.12, f2: 300 }); noise(0.05, { type: 'lowpass', freq: 3000, gain: 0.1 }); },
  draw() { noise(0.9, { type: 'bandpass', freq: 3200, f2: 5200, q: 3, gain: 0.12, attack: 0.05 }); },
  /** 剑鸣：q 0..1 品质，越高越清越久 */
  ring(q = 0.8) {
    const f = 1660 + 120 * q;
    const d = 1.2 + 3.6 * q;
    tone(f, d, { gain: 0.09, attack: 0.003 });
    tone(f * 1.003, d, { gain: 0.06, attack: 0.003 });
    tone(f * 2.76, d * 0.5, { gain: 0.03 * q, attack: 0.003 });
    tone(f * 5.4, d * 0.25, { gain: 0.012 * q, attack: 0.003 });
  },
  stamp() { tone(90, 0.22, { gain: 0.4, f2: 50 }); noise(0.08, { type: 'lowpass', freq: 1500, gain: 0.3 }); },
  rune() { [0, 1, 2, 3].forEach((i) => tone(660 * Math.pow(1.335, i), 1.2, { gain: 0.035, when: i * 0.09 })); },
  shimmer() { for (let i = 0; i < 7; i++) tone(1200 + i * 260 + Math.random() * 80, 1.4, { gain: 0.025, when: i * 0.07 }); },
  coins() { for (let i = 0; i < 5; i++) tone(2400 + Math.random() * 1600, 0.12, { type: 'triangle', gain: 0.04, when: i * 0.06 }); },
};

export function buzz(ms = 12) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* */ } }
