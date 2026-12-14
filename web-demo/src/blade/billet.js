// 坯料模型 —— 一把兵器的"唯一真身"（锻打改它，存档存它，重建靠它）。纯数据 + 纯函数。
//
// 沿长度方向 N 个"站点"（物料坐标：站点 i 永远是同一块铁，锻打时它被拉长、压薄、展宽）。
// 每站：宽 w、厚 t、温度 T、裂 crack、起刃程度 bevel；相邻两站之间的段长 seg。
// 一锤下去：局部变薄；体积守恒地分给"展宽"与"拔长"。展宽的份额 α 随该处离目标宽度的差距自动调整
// （差得多 → 多展宽；够宽了 → 多拔长；太宽 → 角部被砸回去）。这让玩家只需"哪里不够敲哪里"。
import { WEAPONS, steelById, structById, BURN_T } from './data.js';
import { clamp, smoothstep } from './noise.js';

export const N = 40;

export const HAMMERS = {
  big: { id: 'big', name: '大锤', K: 0.24, R: 3.8, raise: 0.6 },
  small: { id: 'small', name: '小锤', K: 0.11, R: 2.0, raise: 0.3 },
};

export function createBillet({ weapon = 'jian', steel = 'chao', struct = 'mono', seed = 1 } = {}) {
  const bp = WEAPONS[weapon];
  const st = structById(struct);
  const sl = steelById(steel);
  const b = {
    v: 1,
    weapon, steel, struct, seed,
    phase: st.folds[1] > 0 ? 'fold' : 'shape',
    N,
    seg: new Float64Array(N - 1).fill(bp.bar.len / (N - 1)),
    w: new Float64Array(N).fill(bp.bar.w),
    t: new Float64Array(N).fill(bp.bar.t),
    T: new Float64Array(N).fill(25),
    crack: new Float64Array(N),
    bevel: new Float64Array(N),
    curve: new Float64Array(N),
    hamon: new Float64Array(N).fill(0.34),
    // 炼
    folds: 0, layers: st.dual ? 2 : 1, weldNeed: 0, coreIn: !st.core,
    impurity: 1 - sl.purity, carbon: sl.carbon, weldFlaw: 0, burn: 0,
    hits: 0, coldHits: 0, tipDone: false,
    // 淬 / 回火 / 研磨 / 装具（后续环节填写）
    clay: false, quench: null, temper: null, sori: 0, polish: null,
  };
  return b;
}

export function length(b) { let L = 0; for (let i = 0; i < b.N - 1; i++) L += b.seg[i]; return L; }
export function stationX(b, out = new Float64Array(b.N)) {
  out[0] = 0;
  for (let i = 1; i < b.N; i++) out[i] = out[i - 1] + b.seg[i - 1];
  return out;
}
export function targetW(b, x) { const bp = WEAPONS[b.weapon]; return x > bp.L ? 0 : bp.W(x / bp.L); }
export function targetT(b, x) { const bp = WEAPONS[b.weapon]; return bp.T(Math.min(1, x / bp.L)); }
export function avgTemp(b, from = 0, to = b.N) { let s = 0; for (let i = from; i < to; i++) s += b.T[i]; return s / (to - from); }

// 金属在该温度下的可塑性（0..1）。冷锻几乎砸不动，还会积累裂纹。
export function plasticity(T) {
  if (T < 600) return 0.12;
  if (T < 760) return 0.12 + 0.5 * (T - 600) / 160;
  if (T < 1000) return 0.62 + 0.38 * (T - 760) / 240;
  return 1;
}

const xs = new Float64Array(N);

/**
 * 一锤。x：落点（厘米，自剑根量起）；hammer：HAMMERS 之一；S：力道 0.3~1。
 * 返回这锤的反馈，供画面 / 音效 / 提示使用。
 */
export function hit(b, x, hammer, S) {
  const bp = WEAPONS[b.weapon];
  stationX(b, xs);
  const R = hammer.R, K = hammer.K;
  let plast = 0, gsum = 0, cold = false, burn = false, thin = false, center = 0, best = 1e9;
  for (let i = 0; i < b.N; i++) {
    const d = xs[i] - x;
    if (Math.abs(d) < best) { best = Math.abs(d); center = i; }
    const g = Math.exp(-(d * d) / (R * R));
    if (g < 0.02) continue;
    const T = b.T[i];
    const h = plasticity(T);
    plast += h * g; gsum += g;
    // 冷锻：积累裂纹
    if (T < 720) { b.crack[i] += 0.16 * S * g * (720 - T) / 120; cold = true; }
    if (T > BURN_T) { b.burn += 0.004 * g; burn = true; }
    const dk = K * S * h * g;
    const t0 = b.t[i];
    const t1 = Math.max(0.24, t0 * (1 - dk));
    const ratio = t0 / t1;
    const s = xs[i] / bp.L;
    const W = targetW(b, xs[i]);
    const deficit = W > 0 ? (W - b.w[i]) / W : -1;
    const alpha = clamp(0.12 + 1.0 * deficit, -0.6, 0.75);
    b.t[i] = t1;
    b.w[i] = Math.max(0.2, b.w[i] * Math.pow(ratio, alpha));
    if (i < b.N - 1) b.seg[i] *= Math.pow(ratio, (1 - alpha) * 0.5);
    if (i > 0) b.seg[i - 1] *= Math.pow(ratio, (1 - alpha) * 0.5);
    // 锻打生热一点、砧面吸热一点
    b.T[i] = T + (6 * S - 5) * g;
    const Tt = targetT(b, xs[i]);
    if (t1 < 0.78 * Tt) thin = true;
    // 起刃：越接近目标厚度，截面越接近成品（研磨时再修到位）
    const bar = bp.bar.t;
    b.bevel[i] = Math.max(b.bevel[i], 0.6 * clamp((bar - t1) / Math.max(0.01, bar - Tt), 0, 1));
    b.curve[i] = bp.C(Math.min(1, s)) * smoothstep(0.15, 0.6, b.bevel[i]);
    void s;
  }
  b.hits++;
  if (cold) b.coldHits++;
  return { center, plast: gsum > 0 ? plast / gsum : 0, cold, burn, thin };
}

// ---------------------------------------------------------------------------
// 炼：对折 → 锻接三锤。层数翻倍、杂质减少、碳略降（脱碳）。
// ---------------------------------------------------------------------------
export const FOLD_MIN_T = 950;
export const WELD_GOOD_T = 1080;

export function canFold(b) { return b.phase === 'fold' && b.weldNeed === 0 && avgTemp(b) >= FOLD_MIN_T; }

export function fold(b) {
  for (let i = 0; i < b.N - 1; i++) b.seg[i] *= 0.5;
  for (let i = 0; i < b.N; i++) { b.t[i] *= 2; b.T[i] -= 70; }
  b.weldNeed = 3;
}

/** 锻接一锤（对折后的三锤）。返回 'good' | 'ok' | 'bad' */
export function weldHit(b, S = 1) {
  const T = avgTemp(b);
  const r = Math.pow(2, 1 / 3);
  for (let i = 0; i < b.N - 1; i++) b.seg[i] *= r;
  for (let i = 0; i < b.N; i++) { b.t[i] /= r; b.T[i] -= 8; }
  b.weldNeed--;
  let q;
  if (T >= WELD_GOOD_T && S > 0.6) q = 'good';
  else if (T >= FOLD_MIN_T) { q = 'ok'; b.weldFlaw += 0.05; }
  else { q = 'bad'; b.weldFlaw += 0.22; }
  if (T > BURN_T) b.burn += 0.03;
  if (b.weldNeed === 0) {
    if (b.coreWeld) { b.coreIn = true; b.coreWeld = false; } else {
      b.folds++;
      b.layers *= 2;
      b.impurity *= 0.64;
      b.carbon = Math.max(0.2, b.carbon - 0.012 - 0.04 * Math.max(0, T - BURN_T) / 100);
    }
  }
  b.hits++;
  return q;
}

/** 夹钢：把刃钢夹进折好的熟铁里（之后同样要锻接三锤）。先折身、后夹钢；夹进去之后不再折 */
export function insertCore(b) {
  for (let i = 0; i < b.N; i++) { b.t[i] *= 1.25; b.T[i] -= 40; }
  b.weldNeed = 3;
  b.coreWeld = true;
}

/** 由"炼"转入"成型" */
export function startShaping(b) {
  const bp = WEAPONS[b.weapon];
  // 折叠后长短厚薄有出入：按坯料体积还原成标准坯条，保证成型阶段的手感一致
  const V = bp.bar.len * bp.bar.w * bp.bar.t;
  const L = length(b);
  const tt = V / (L * bp.bar.w);
  for (let i = 0; i < b.N; i++) { b.t[i] = tt; b.w[i] = bp.bar.w; }
  b.phase = 'shape';
}

// ---------------------------------------------------------------------------
// 冷热：炉中趋向炉温（薄处升温快）；出炉后按牛顿冷却 + 辐射（越热掉得越快，越薄掉得越快）
// ---------------------------------------------------------------------------
const tmpT = new Float64Array(N);
export function heatStep(b, dt, inFurnace, furnaceT) {
  for (let i = 0; i < b.N; i++) {
    const t = b.t[i], T = b.T[i];
    if (inFurnace) {
      const k = 0.42 * Math.pow(1.2 / (t + 0.4), 0.7);
      b.T[i] = T + (furnaceT - T) * (1 - Math.exp(-dt * k));
      if (b.T[i] > BURN_T) {
        const over = (b.T[i] - BURN_T) / 60;
        b.burn += dt * 0.012 * over;
        b.carbon = Math.max(0.2, b.carbon - dt * 0.0016 * over);
      }
    } else {
      const k = 0.02 * (1 + T / 1000) * Math.pow(1 / (t + 0.4), 0.6);
      b.T[i] = 25 + (T - 25) * Math.exp(-dt * k);
    }
  }
  // 沿长度方向导热（轻微平滑）
  const D = Math.min(0.45, dt * 2.0);
  for (let i = 0; i < b.N; i++) {
    const a = b.T[Math.max(0, i - 1)], c = b.T[Math.min(b.N - 1, i + 1)];
    tmpT[i] = b.T[i] + D * 0.5 * (a + c - 2 * b.T[i]);
  }
  for (let i = 0; i < b.N; i++) b.T[i] = tmpT[i];
}

/** 炉温：拉风箱趋向 1420℃（白炽，会烧损），不拉回落到约 980℃ */
export function furnaceStep(fT, dt, bellows) {
  const target = bellows ? 1420 : 980;
  const k = bellows ? 0.32 : 0.14;
  return fT + (target - fT) * (1 - Math.exp(-dt * k * 3));
}

// ---------------------------------------------------------------------------
// 成型评估：与图样比对
// ---------------------------------------------------------------------------
export function shapeMetrics(b) {
  const bp = WEAPONS[b.weapon];
  stationX(b, xs);
  const L = length(b);
  let tgtArea = 0, under = 0, over = 0, thin = 0, thick = 0, rough = 0, crack = 0;
  const steps = 60;
  for (let k = 0; k < steps; k++) {
    const x = (k + 0.5) / steps * bp.L;
    const W = bp.W(x / bp.L);
    tgtArea += W;
    const w = x <= L ? sampleAt(b, b.w, x, xs) : 0;
    if (w < W) under += W - w; else over += w - W;
    if (x <= L) {
      const t = sampleAt(b, b.t, x, xs), Tt = bp.T(x / bp.L);
      if (t < 0.8 * Tt) thin += (0.8 * Tt - t) / Tt;
      if (t > 1.3 * Tt) thick += (t - 1.3 * Tt) / Tt;
    } else thick += 0;
  }
  let tm = 0;
  for (let i = 0; i < b.N; i++) tm += b.t[i];
  tm /= b.N;
  for (let i = 1; i < b.N - 1; i++) rough += Math.abs(b.t[i + 1] - 2 * b.t[i] + b.t[i - 1]);
  rough = rough / (b.N - 2) / tm;
  for (let i = 0; i < b.N; i++) crack = Math.max(crack, b.crack[i]);
  const fill = clamp(1 - under / tgtArea, 0, 1);
  const overR = over / tgtArea;
  const thinR = thin / steps, thickR = thick / steps;
  const lenR = L / bp.L;
  const form = clamp(1 - 2.2 * (1 - fill) - 0.35 * Math.max(0, overR - 0.06) - 2.0 * thinR - 0.9 * thickR - 3.0 * rough, 0, 1);
  return { fill, over: overR, thin: thinR, thick: thickR, rough, lenR, crack, form, L };
}

/** 按物理位置 x 取站点数组的线性插值 */
export function sampleAt(b, arr, x, xsIn) {
  const p = xsIn || stationX(b, xs);
  if (x <= 0) return arr[0];
  for (let i = 1; i < b.N; i++) {
    if (x <= p[i]) { const k = (x - p[i - 1]) / Math.max(1e-6, p[i] - p[i - 1]); return arr[i - 1] + (arr[i] - arr[i - 1]) * k; }
  }
  return arr[b.N - 1];
}

/** 成型收尾：收尖、起脊（自动几锤），多出来的料留给研磨去修 */
export function finishShape(b) {
  const bp = WEAPONS[b.weapon];
  stationX(b, xs);
  for (let i = 0; i < b.N; i++) {
    const s = xs[i] / bp.L;
    const W = bp.W(Math.min(1, s));
    if (s > 0.82) b.w[i] = Math.min(b.w[i], W * 1.1 + 0.18 * (1 - smoothstep(0.98, 1.05, s)));
    b.bevel[i] = Math.max(b.bevel[i], 0.72);
    b.curve[i] = bp.C(Math.min(1, s));
  }
  b.tipDone = true;
  b.phase = 'done';
}

// ---------------------------------------------------------------------------
// 序列化（存档只存重建所需）
// ---------------------------------------------------------------------------
const ARR = ['seg', 'w', 't', 'crack', 'bevel', 'curve', 'hamon'];
export function toJSON(b) {
  const o = {};
  for (const k in b) {
    if (k === 'T') continue;
    o[k] = ARR.includes(k) ? Array.from(b[k], (v) => Math.round(v * 1000) / 1000) : b[k];
  }
  return o;
}
export function fromJSON(o) {
  const b = createBillet(o);
  for (const k in o) {
    if (ARR.includes(k)) b[k] = Float64Array.from(o[k]);
    else b[k] = o[k];
  }
  b.T = new Float64Array(b.N).fill(25);
  return b;
}
