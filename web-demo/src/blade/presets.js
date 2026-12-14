// 预置兵器：师父旧作（兵器架开局摆着的那把）、品相对照台、调试直跳各环节用的现成坯。纯函数。
import { WEAPONS, steelById, structById } from './data.js';
import { createBillet, stationX } from './billet.js';
import { rng, fbm, clamp } from './noise.js';

// etch：显纹深浅（0..1）。重显纹 = 花纹黑白分明但失去镜光；轻显纹 = 镜面保留、花纹藏在高光里（宝器、神兵走这条）
const POLISH = [
  { finish: 0.95, uniform: 0.3, etched: false, etch: 0, sharpen: 0.0 },
  { finish: 2.6, uniform: 0.72, etched: false, etch: 0, sharpen: 0.45 },
  { finish: 3.4, uniform: 0.86, etched: true, etch: 0.8, sharpen: 0.85 },
  { finish: 4.0, uniform: 0.97, etched: true, etch: 0.28, sharpen: 1.0 },
  { finish: 4.0, uniform: 1.0, etched: true, etch: 0.3, sharpen: 1.0 },
];

/**
 * grade 0..4 只是"想做成什么样"的参数组，实际品级仍由 appraise 判。
 * hamon: 'none' | 'straight' | 'wave' | 'wild'
 */
export function makePreset({ weapon = 'jian', steel = 'guan', struct = 'bailian', folds = 7, grade = 3, seed = 7, hamon = 'wave', medium = 'water', temper = 3 } = {}) {
  const b = createBillet({ weapon, steel, struct, seed });
  const bp = WEAPONS[weapon];
  const R = rng(seed * 3 + grade);
  const sl = steelById(steel), sr = structById(struct);
  const N = b.N;
  const Lk = grade === 0 ? 0.95 : 1.015;
  for (let i = 0; i < N - 1; i++) b.seg[i] = (bp.L * Lk) / (N - 1);
  const xs = stationX(b);
  for (let i = 0; i < N; i++) {
    const s = Math.min(1, xs[i] / bp.L);
    const W = bp.W(Math.min(0.999, s)) || 0.3;
    let w = W * (1.035 + 0.02 * R());
    let t = bp.T(s) * (1.02 + 0.03 * (R() - 0.5));
    if (grade === 0) { w *= 0.86 + 0.16 * fbm(s * 6, 0.5, seed, 2); t *= 0.9 + 0.3 * fbm(s * 5, 2.5, seed, 2); }
    if (grade === 1) w *= 0.97 + 0.05 * fbm(s * 4, 0.5, seed, 2);
    b.w[i] = Math.max(0.3, w);
    b.t[i] = t;
    b.bevel[i] = 0.75;
    b.curve[i] = bp.C(s) + (grade === 0 ? 0.5 * Math.sin(s * 9 + seed) : 0);
  }
  b.phase = 'done';
  b.tipDone = true;
  const f = sr.folds[1] > 0 ? folds : 0;
  b.folds = f;
  b.layers = (sr.dual ? 2 : 1) * Math.pow(2, f);
  b.impurity = (1 - sl.purity) * Math.pow(0.64, f) * (grade === 0 ? 2.2 : grade === 1 ? 1.3 : 1);
  b.weldFlaw = grade === 0 ? 0.45 : grade === 1 ? 0.12 : 0;
  b.burn = grade === 0 ? 0.35 : 0;
  b.carbon = Math.max(0.3, sl.carbon - 0.012 * f);
  if (grade === 0) b.crack[Math.floor(N * 0.55)] = 1.4;
  // 刃纹（覆土线）
  b.clay = hamon !== 'none' && grade >= 1;
  for (let i = 0; i < N; i++) {
    const s = i / (N - 1);
    let hm = 0.34;
    if (hamon === 'wave') hm = 0.34 + 0.07 * Math.sin(s * 22 + seed);
    else if (hamon === 'wild') hm = 0.32 + 0.14 * (fbm(s * 9, 0.3, seed, 3) - 0.5) + 0.05 * Math.sin(s * 40);
    b.hamon[i] = clamp(hm * (s > 0.9 ? 1 - (s - 0.9) * 3 : 1), 0.12, 0.62);
  }
  const hard = [0.45, 0.72, 0.9, 0.98, 1.02][grade];
  b.quench = { medium, T: 820, hold: 2.6, hard, brittle: grade === 0 ? 0.6 : 0, risk: 0.4, cracked: false, crackAt: 0.5, close: false, notes: grade === 0 ? ['cold'] : [] };
  b.temper = grade === 0 ? 0 : temper;
  if (bp.section === 'spine') b.sori = (b.clay ? 1.3 : 0.5) * hard;
  b.polish = { ...POLISH[grade] };
  return b;
}

export const PRESET_FIT = [
  { guard: 'iron', grip: 'black', pommel: 'iron', tassel: 'none', scabbard: 'wood', rune: 'none' },
  { guard: 'iron', grip: 'black', pommel: 'iron', tassel: 'red', scabbard: 'wood', rune: 'none' },
  { guard: 'bronze', grip: 'red', pommel: 'bronze', tassel: 'red', scabbard: 'lacquer', rune: 'none' },
  { guard: 'gold', grip: 'ray', pommel: 'jade', tassel: 'gold', scabbard: 'lacquer', rune: 'none' },
  { guard: 'jade', grip: 'ray', pommel: 'jade', tassel: 'indigo', scabbard: 'ray', rune: 'frost' },
];
