// 剑身贴图烘焙（CPU）：花纹、刃纹、夹钢、缺陷、氧化皮、磨痕 → 合成"金属底色 + 粗糙度/金属度"两张贴图。
// 不写自定义着色器：three.js 用 MeshStandardMaterial 的 map / roughnessMap / metalnessMap，
// UrhoX 用 PBR 材质（底色贴图；粗糙度/金属度贴图见移植说明）。两边吃同一份像素。
//
// 贴图坐标：横向 x ↔ 截面 v（0..1，刃到刃 / 背到刃），纵向 y ↔ 物料坐标 u（站点序号 / (N-1)，剑根 0 → 剑尖 1）。
// 用物料坐标意味着：哪里被锤得更狠，哪里的花纹就被拉得更长 —— 与真实折叠钢一致。
import { WEAPONS, steelById, structById, TEMPER } from './data.js';
import { rng, fbm, vnoise, clamp, smoothstep, lerp } from './noise.js';
import { halfThick } from './geometry.js';

export const TW = 96;
export const TH = 384;

const toS = (x) => { x = x <= 0 ? 0 : x >= 1 ? 1 : x; return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055; };
const S8 = new Uint8Array(4096);
for (let i = 0; i < 4096; i++) S8[i] = Math.round(toS(i / 4095) * 255);
const enc = (x) => S8[x <= 0 ? 0 : x >= 1 ? 4095 : (x * 4095) | 0];

/** 离刃距离（0 = 刃口，1 = 中脊 / 刀背），按截面形制 */
export function edgeDist(section, v) {
  return section === 'diamond' ? 1 - Math.abs(2 * v - 1) : 1 - v;
}

/**
 * 一把剑固定不变的"图层"（锻完即定）：花纹 P、夹钢芯 K、缺陷 D、氧化皮噪声 S、磨痕 G。
 */
export function makeLayers(b) {
  const bp = WEAPONS[b.weapon];
  const st = steelById(b.steel), sr = structById(b.struct);
  const n = TW * TH;
  const P = new Float32Array(n), K = new Float32Array(n), D = new Float32Array(n), S = new Float32Array(n), G = new Float32Array(n), E = new Float32Array(n);
  const seed = b.seed | 0;
  const folds = b.folds || 0;
  // 可见层数（受贴图分辨率限制，折叠越多越细密，十折后趋于"满纹"）
  const Lvis = sr.folds[1] > 0 ? Math.min(11, 1.6 + 1.2 * folds) : 1.2;
  let contrast;
  if (st.pattern === 'wootz' || st.pattern === 'meteor' || st.pattern === 'frost') contrast = st.contrast;
  else if (b.struct === 'mono') contrast = 0.08;
  else if (b.struct === 'huawen') contrast = Math.min(1, st.contrast * 1.9 + 0.15);
  else contrast = st.contrast * 0.75;
  // 折得太少（层粗）纹也"粗"：对比略高但不细；折得多 → 细密
  const amp = 0.20 + 0.06 * Math.max(0, 6 - folds) / 6;
  const fu = 2.2 + folds * 0.25, fv = 3.0;
  for (let y = 0; y < TH; y++) {
    const u = (y + 0.5) / TH;
    const coreW = 0.34 + 0.07 * (fbm(u * 7, 0.5, seed + 7, 2) - 0.5);
    for (let x = 0; x < TW; x++) {
      const v = (x + 0.5) / TW;
      const i = y * TW + x;
      const de = edgeDist(bp.section, v);
      E[i] = de;
      // 表面切到的"层高"：截面越斜，层线越密
      const z = halfThick(bp.section, v, 1, 0.04, 1, 0.2) * 2;
      let p;
      const wob = fbm(u * fu, v * fv, seed, 3) - 0.5;
      if (st.pattern === 'wootz') {
        // 镔铁：碳化物聚成的"水纹"，圆转回旋
        const w = fbm(u * 5.5 + 0.8 * fbm(u * 3, v * 2, seed + 3, 2), v * 2.2, seed + 11, 4);
        const band = (w * 9 + z * 1.5) % 1;
        p = smoothstep(0.32, 0.5, band) * (1 - smoothstep(0.62, 0.8, band));
        if (vnoise(u * 900, v * 160, seed + 5) > 0.93) p = Math.min(1, p + 0.5);
      } else if (st.pattern === 'meteor') {
        // 陨铁：镍层亮带 + 维斯台登交叉纹（按晶胞随机取向）
        const t = z * Math.max(4, Lvis) + amp * 2.2 * wob;
        const band = t - Math.floor(t);
        const tri = 1 - Math.abs(2 * band - 1);
        p = smoothstep(0.55, 0.85, tri);
        const cu = Math.floor(u * 14), cv = Math.floor(v * 3.5);
        const ang = vnoise(cu, cv, seed + 17) * Math.PI;
        const q = (u * 260 * Math.cos(ang) + v * 60 * Math.sin(ang));
        const hatch = Math.pow(Math.abs(Math.sin(q)), 10);
        p = Math.max(p * 0.85, hatch * 0.55);
        if (vnoise(u * 1400, v * 240, seed + 9) > 0.965) p = 1;
      } else if (st.pattern === 'frost') {
        // 寒铁：冰裂般的晶脉
        const r1 = 1 - Math.abs(2 * fbm(u * 9, v * 3.5, seed + 21, 4) - 1);
        const r2 = 1 - Math.abs(2 * fbm(u * 18 + 3, v * 6, seed + 23, 3) - 1);
        p = Math.pow(r1, 6) * 0.9 + Math.pow(r2, 8) * 0.5;
        if (folds > 0) { const t = z * Lvis + amp * 2 * wob; p = Math.max(p, 0.35 * (1 - Math.abs(2 * (t - Math.floor(t)) - 1))); }
      } else {
        // 折叠钢：层线 + 木纹般的扰动
        const t = z * Lvis + amp * 2 * wob + 0.08 * (fbm(u * 24, v * 9, seed + 2, 2) - 0.5);
        const band = t - Math.floor(t);
        const tri = 1 - Math.abs(2 * band - 1);
        p = smoothstep(0.35, 0.75, tri);
      }
      // 夹钢：刃口一带露出整块好钢（无纹、偏亮）
      let core = 0;
      if (sr.core) core = smoothstep(coreW + 0.035, coreW - 0.035, de);
      K[i] = core;
      P[i] = 0.5 + (p - 0.5) * contrast * (1 - 0.85 * core);
      // 氧化皮、磨痕
      S[i] = fbm(u * 46, v * 7, seed + 31, 3);
      G[i] = fbm(u * 2.5, v * 140, seed + 37, 2);
    }
  }
  // ---- 缺陷：夹杂（杂质，折叠越多越少）、夹灰（锻接不良）、烧损麻点、裂纹 ----
  const R = rng(seed * 7 + 3);
  const stamp = (u0, v0, lu, lv, amt) => {
    const y0 = Math.max(0, Math.floor((u0 - lu) * TH)), y1 = Math.min(TH - 1, Math.ceil((u0 + lu) * TH));
    const x0 = Math.max(0, Math.floor((v0 - lv) * TW)), x1 = Math.min(TW - 1, Math.ceil((v0 + lv) * TW));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const du = ((y + 0.5) / TH - u0) / lu, dv = ((x + 0.5) / TW - v0) / lv;
      const d = du * du + dv * dv;
      if (d < 1) { const i = y * TW + x; D[i] = Math.max(D[i], amt * (1 - d)); }
    }
  };
  const nInc = Math.round((b.impurity || 0) * 70);
  for (let k = 0; k < nInc; k++) stamp(0.04 + R() * 0.9, 0.08 + R() * 0.84, 0.006 + R() * 0.03, 0.004 + R() * 0.005, 0.55 + R() * 0.35);
  const nWeld = Math.round(Math.min(1, b.weldFlaw || 0) * 9);
  for (let k = 0; k < nWeld; k++) stamp(0.1 + R() * 0.75, 0.15 + R() * 0.7, 0.05 + R() * 0.12, 0.004, 0.75);
  const nPit = Math.round(Math.min(1, b.burn || 0) * 260);
  for (let k = 0; k < nPit; k++) stamp(R(), R(), 0.004, 0.012, 0.6 + R() * 0.3);
  // 锻打冷裂：裂纹从刃口向内
  for (let i = 0; i < b.N; i++) {
    if (b.crack[i] > 1) crackLine(D, i / (b.N - 1), bp.section, R, 0.18 + Math.min(0.3, b.crack[i] * 0.08));
  }
  if (b.quench && b.quench.cracked) crackLine(D, b.quench.crackAt, bp.section, R, 0.55);
  return { P, K, D, S, G, E, H: new Float32Array(n).fill(1), section: bp.section, tint: st.tint, glow: st.glow || null, contrast };
}

function crackLine(D, u0, section, R, depth) {
  // 一条折线：自刃口（v≈0 或 1）向内
  const fromRight = section === 'spine' ? true : R() > 0.5;
  let u = u0, v = fromRight ? 0.995 : 0.005;
  const steps = 40;
  for (let k = 0; k < steps; k++) {
    const y = Math.floor(u * TH), x = Math.floor(v * TW);
    for (let dy = -1; dy <= 1; dy++) for (let dx = 0; dx <= 0; dx++) {
      const yy = clamp(y + dy, 0, TH - 1), xx = clamp(x + dx, 0, TW - 1);
      D[yy * TW + xx] = Math.max(D[yy * TW + xx], dy === 0 ? 1 : 0.5);
    }
    v += (fromRight ? -1 : 1) * depth / steps;
    u += (R() - 0.5) * 0.004;
  }
}

/** 刃纹：按覆土线（站点数组 hamon，离刃距离）画出淬硬区 H（1 = 硬，0 = 软）。clay=false 时全淬透，无纹 */
export function bakeHamon(b, L, r0 = 0, r1 = TH) {
  const n = b.N;
  L.hamon = !!b.clay;
  for (let y = r0; y < r1; y++) {
    const u = (y + 0.5) / TH;
    const f = u * (n - 1), i = Math.min(n - 2, Math.floor(f)), k = f - i;
    const h = b.hamon[i] * (1 - k) + b.hamon[i + 1] * k;
    for (let x = 0; x < TW; x++) {
      const j = y * TW + x;
      if (!b.clay) { L.H[j] = 1; continue; }
      const v = (x + 0.5) / TW;
      const mist = 0.07 * (fbm(u * 30, v * 5, b.seed + 41, 3) - 0.5) + 0.03 * (vnoise(u * 160, v * 30, b.seed + 43) - 0.5);
      L.H[j] = smoothstep(h + 0.05, h - 0.035, L.E[j] + mist);
    }
  }
}

// ---------------------------------------------------------------------------
// 合成：按当前工序状态，把图层合成"底色 + 粗糙度/金属度"
// st = {
//   pp: Float32Array|null   每像素研磨进度 0..4（null 时用 finish 统一值）
//   finish: 0..4            0 氧化皮 1 粗磨 2 细磨 3 精磨 4 镜面
//   etch: 0..1  显纹        sharpen: 0..1 开刃       hard: 0..1 淬硬是否成功（决定刃纹显不显）
//   clay: bool  覆土层      temper: TEMPER 序号或 -1  scaleDark: 0..1（锻打中的黑皮）
//   inscription: Uint8Array|null  错金铭文遮罩（TW*TH）  rune: Uint8Array|null 灵纹遮罩
// }
// ---------------------------------------------------------------------------
const GOLD = [1.0, 0.72, 0.29];
export function composite(L, st, albedo, orm, r0 = 0, r1 = TH) {
  const tint = L.tint;
  const pp = st.pp;
  const etch = st.etch || 0, sharpen = st.sharpen || 0, hard = st.hard == null ? 1 : st.hard;
  const tc = st.temper != null && st.temper >= 0 ? TEMPER[st.temper].col : null;
  const ins = st.inscription, rune = st.rune;
  for (let y = r0; y < r1; y++) {
    for (let x = 0; x < TW; x++) {
      const i = y * TW + x, o = i * 4;
      let f = pp ? pp[i] : (st.finish || 0) - (st.uneven || 0) * 2.6 * Math.max(0, L.S[i] - 0.42);
      // 研磨推进时用噪声阈值，让氧化皮"一片片"掉，而不是均匀变淡
      const s = L.S[i];
      // 磨到最后一道（f → 4）斑驳消失：成品镜面是整面的，不留"没磨到"的雾斑
      const fl = f - (s - 0.5) * 0.6 * (1 - 0.88 * smoothstep(3.55, 3.95, f));
      // 各层外观
      let r, g, b, rough, metal;
      // 金属（研磨后）
      const p = L.P[i];
      const lvl = clamp(fl - 1, 0, 3);                    // 0 粗磨 … 3 精磨
      const mir = smoothstep(3.4, 3.9, fl);              // 镜面：最后一道"拭光"之后，粗糙度直落到 0.03
      const patVis = clamp(0.1 + 0.2 * Math.max(0, lvl - 1) + 0.85 * etch, 0, 1);
      const pm = (p - 0.5) * patVis;                     // 花纹明暗
      const scratch = (L.G[i] - 0.5) * (1 - lvl / 3) * 0.5;
      // 镜面上花纹不再靠"黑白"表现，而是藏在反光里：亮面里隐约一层水波（底色差小、粗糙度差小）
      let bright = 0.5 + 0.14 * lvl + pm * (1.5 - 1.3 * mir) + scratch + 0.22 * mir;
      rough = 0.68 - 0.16 * lvl + Math.max(0, -pm) * 0.6 * etch + Math.abs(scratch) * 0.3;
      rough = lerp(rough, 0.03 + 0.03 * Math.abs(pm) + 0.05 * Math.max(0, -pm) * etch, mir);
      // 刃纹（淬硬区）：研磨到细处才显，显纹后更明显 —— 发白、略雾
      const H = L.H[i] * hard;
      const hv = clamp((lvl - 1) / 2, 0, 1) * (0.5 + 0.5 * etch);
      if (hard > 0 && L.hamon) {
        // 淬硬区发白、略雾；镜面上收成很薄一层，只在交界留一道白雾线（"匂"）—— 镜光为主，刃纹为辅
        bright += 0.16 * H * hv * (1 - 0.45 * mir);
        rough += (0.1 - 0.06 * mir) * H * hv;
        const edgeBand = 1 - Math.abs(2 * clamp(L.H[i], 0, 1) - 1);  // 刃纹边界的雾带
        bright += 0.08 * edgeBand * hv;
        rough += 0.07 * edgeBand * hv * mir;
      }
      // 夹钢芯：素亮
      bright += 0.06 * L.K[i] * clamp(lvl / 2, 0, 1);
      // 开刃：刃口一线镜光
      const edge = smoothstep(0.07, 0.015, L.E[i]) * sharpen;
      bright += 0.25 * edge;
      rough = lerp(rough, 0.04, edge);
      r = tint[0] * bright; g = tint[1] * bright; b = tint[2] * bright;
      metal = 1;
      // 回火色：氧化膜只在擦亮过的面上显色（研磨时就磨掉了）
      if (tc && st.temperFilm) {
        const k = st.temperFilm * 0.8;
        const lum = (r + g + b) / 3 + 0.05;
        r = lerp(r, tc[0] * lum * 1.6, k); g = lerp(g, tc[1] * lum * 1.6, k); b = lerp(b, tc[2] * lum * 1.6, k);
      }
      // 缺陷
      const d = L.D[i];
      if (d > 0) { const k = 1 - 0.8 * d; r *= k; g *= k; b *= k; rough = lerp(rough, 0.9, d); }
      // 未磨到：氧化皮（黑皮）。回火色只出现在"擦亮过"的面上，这里做成皮上的薄彩
      const ground = smoothstep(0.35, 0.75, fl);
      if (ground < 1) {
        let sr = 0.055 + 0.05 * s, sg = 0.05 + 0.045 * s, sb = 0.048 + 0.04 * s;
        if (tc) { const k = 0.65; sr = lerp(sr, tc[0] * 0.55, k); sg = lerp(sg, tc[1] * 0.55, k); sb = lerp(sb, tc[2] * 0.55, k); }
        const sk = st.scaleDark == null ? 1 : st.scaleDark;
        sr *= sk; sg *= sk; sb *= sk;
        r = lerp(sr, r, ground); g = lerp(sg, g, ground); b = lerp(sb, b, ground);
        rough = lerp(0.78 + 0.1 * s, rough, ground);
        metal = lerp(0.45, 1, ground);
      }
      // 覆土
      // 覆土：灰褐色泥浆，抹得有厚有薄（结块的噪声），边缘一道薄浆
      if (st.clay && L.H[i] < 0.62) {
        const lump = 0.75 + 0.5 * L.S[i] + 0.25 * (L.G[i] - 0.5);
        const k = smoothstep(0.62, 0.38, L.H[i]);
        r = lerp(r, 0.26 * lump, k); g = lerp(g, 0.22 * lump, k); b = lerp(b, 0.17 * lump, k);
        rough = lerp(rough, 0.97, k); metal = lerp(metal, 0, k);
      }
      // 错金铭文
      if (ins && ins[i]) {
        const k = ins[i] / 255 * clamp(fl - 2, 0, 1);
        r = lerp(r, GOLD[0] * 0.85, k); g = lerp(g, GOLD[1] * 0.85, k); b = lerp(b, GOLD[2] * 0.85, k);
        rough = lerp(rough, 0.22, k);
      }
      if (rune && rune[i]) {
        const k = rune[i] / 255;
        r = lerp(r, 0.9, k * 0.4); g = lerp(g, 0.9, k * 0.4); b = lerp(b, 0.92, k * 0.4);
        rough = lerp(rough, 0.3, k);
      }
      albedo[o] = enc(r); albedo[o + 1] = enc(g); albedo[o + 2] = enc(b); albedo[o + 3] = 255;
      orm[o] = 255; orm[o + 1] = clamp(rough, 0.03, 1) * 255; orm[o + 2] = clamp(metal, 0, 1) * 255; orm[o + 3] = 255;
    }
  }
}

/** 文字遮罩（错金铭文）：由外部光栅化好的灰度（w×h）贴到剑根附近 */
export function placeMask(src, sw, sh, u0, u1, v0, v1) {
  const m = new Uint8Array(TW * TH);
  const y0 = Math.floor(u0 * TH), y1 = Math.ceil(u1 * TH), x0 = Math.floor(v0 * TW), x1 = Math.ceil(v1 * TW);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    // 文字竖排：贴图 y（沿长）↔ 源图纵向，剑尖朝上，字头朝剑尖
    const sy = Math.floor((1 - (y - y0) / (y1 - y0)) * sh), sx = Math.floor((x - x0) / (x1 - x0) * sw);
    m[y * TW + x] = src[clamp(sy, 0, sh - 1) * sw + clamp(sx, 0, sw - 1)];
  }
  return m;
}

/** 灵纹遮罩：沿点阵路径画发光线（u,v 归一化） */
export function runeMask(path, progress = 1, width = 0.018) {
  const m = new Uint8Array(TW * TH);
  if (!path || path.length < 2) return m;
  const segs = path.length - 1;
  const upto = progress * segs;
  for (let s = 0; s < segs && s < upto; s++) {
    const a = path[s], c = path[s + 1];
    const k1 = Math.min(1, upto - s);
    const steps = 80;
    for (let q = 0; q <= steps * k1; q++) {
      const t = q / steps;
      const u = a[0] + (c[0] - a[0]) * t, v = a[1] + (c[1] - a[1]) * t;
      const cy = u * TH, cx = v * TW;
      const ry = width * TH * 0.5, rx = width * TW * 2.2;
      for (let y = Math.floor(cy - ry - 1); y <= cy + ry + 1; y++) for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) {
        if (y < 0 || y >= TH || x < 0 || x >= TW) continue;
        const d = Math.hypot((y + 0.5 - cy) / ry, (x + 0.5 - cx) / rx);
        if (d < 1) { const i = y * TW + x; m[i] = Math.max(m[i], (1 - d * d) * 255); }
      }
    }
  }
  return m;
}
