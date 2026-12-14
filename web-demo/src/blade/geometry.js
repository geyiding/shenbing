// 网格生成（纯数组：positions / normals / uvs / indices）。three.js 侧用 toBufferGeometry 包一层；
// UrhoX 侧按 indices 展开成三角形列表喂给 CustomGeometry（与 ciqi 的车削网格同一套路）。
//
// 剑身局部坐标：Y = 沿长（剑根 0 → 剑尖 L），X = 横向（刃到刃），Z = 厚度（正面 +Z）。
// 截面：剑 = 菱形中脊（脊线处硬边）；刀 = 平背 + 单面开刃（"镐线"处硬边）。坯条阶段是圆角方条，随 bevel 过渡到成品截面。
import { WEAPONS } from './data.js';
import { stationX } from './billet.js';
import { clamp, smoothstep } from './noise.js';

export const PANELS = {
  diamond: [0, 0.5, 1],
  spine: [0, 0.42, 1],
};
const SUB = 8;                 // 每块面横向细分（微凸斜面要够细，镜面映像才连贯）

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
function resample(arr, n, M, out) {
  for (let r = 0; r < M; r++) {
    const f = r / (M - 1) * (n - 1);
    const i = Math.min(n - 2, Math.floor(f)), t = f - i;
    out[r] = catmull(arr[Math.max(0, i - 1)], arr[i], arr[i + 1], arr[Math.min(n - 1, i + 2)], t);
  }
  return out;
}

/** 截面半厚（正面 z）。v ∈ [0,1] 横向；t 厚；e 刃厚；bev 起刃程度；ratio = t/w（坯条圆角用） */
export function halfThick(section, v, t, e, bev, ratio) {
  const d = Math.min(v, 1 - v);
  const rho = clamp(0.5 * ratio, 0.04, 0.5);
  const q = Math.min(1, d / rho);
  const zBar = (t / 2) * Math.sqrt(Math.max(0, 1 - (1 - q) * (1 - q)));
  let zF;
  if (section === 'diamond') {
    const k = 1 - Math.abs(2 * v - 1);
    // 两从（斜面）微凸（蛤刃）：法线从脊到刃转过约 13°，镜面才映得出一片完整的景（窗棂），而不是一块平光
    zF = e / 2 + (t / 2 - e / 2) * Math.pow(k, 0.66);
  } else {
    const sh = 0.42;
    const zs = (t / 2) * 0.9;
    if (v <= sh) zF = (t / 2) * (1 - 0.1 * v / sh);
    else zF = e / 2 + (zs - e / 2) * Math.pow((1 - v) / (1 - sh), 0.72);
  }
  return zBar + (zF - zBar) * bev;
}

/**
 * 剑身网格。opts:
 *  trim    0..1 研磨修形（超出图样的部分磨掉，刃线收到图样）
 *  sharpen 0..1 开刃（刃厚趋于 0.03cm）
 *  M       沿长行数
 */
export function buildBlade(b, opts = {}) {
  const bp = WEAPONS[b.weapon];
  const section = bp.section;
  const trim = opts.trim || 0, sharpen = opts.sharpen || 0;
  const M = opts.M || 2 * (b.N - 1) + 1;
  const n = b.N;
  const xs = stationX(b);
  const L = xs[n - 1];
  const R = (a) => resample(a, n, M, new Float64Array(M));
  const Y = R(xs), W = R(b.w), T = R(b.t), BV = R(b.bevel), CV = R(b.curve);
  const Leff = Math.min(L, bp.L);
  const panels = PANELS[section];
  // 横向采样（含硬边处的重复列）
  const cols = [];
  for (let p = 0; p < panels.length - 1; p++) {
    for (let k = 0; k <= SUB; k++) cols.push({ v: panels[p] + (panels[p + 1] - panels[p]) * k / SUB, panel: p });
  }
  const C = cols.length;
  // 每行的左右边、厚、刃厚
  const rowL = new Float64Array(M), rowW = new Float64Array(M), rowT = new Float64Array(M), rowE = new Float64Array(M), rowB = new Float64Array(M);
  let anchor = 0;
  for (let r = 0; r < M; r++) {
    const s = Y[r] / Leff;
    let w = Math.max(0, W[r]);
    if (trim > 0) {
      const Wt = s >= 1 ? 0 : bp.W(clamp(s, 0, 1));
      w = w + (Math.min(w, Wt) - w) * trim;
    }
    const t = Math.max(0.05, T[r]);
    const bev = clamp(BV[r] + (1 - BV[r]) * trim, 0, 1);
    const eBlunt = Math.max(0.1, t * 0.4);
    const e = eBlunt + (0.03 - eBlunt) * sharpen * bev;
    const sori = (b.sori || 0) * Math.pow(clamp(Y[r] / bp.L, 0, 1), 2);
    const c = -(CV[r] + sori);
    let left;
    if (section === 'spine') {
      // 刀：刀背一线贯通，刀尖由刃口一侧收上来
      if (s < 0.84 || r === 0) anchor = w;
      const wa = s < 0.84 ? w : Math.max(w, anchor * (1 - 0.15 * clamp((s - 0.84) / 0.16, 0, 1)));
      left = c - wa / 2;
    } else left = c - w / 2;
    rowL[r] = left; rowW[r] = w; rowT[r] = t; rowE[r] = Math.min(e, t); rowB[r] = bev;
  }

  const pos = [], nor = [], uv = [], idx = [];
  const P = (x, y, z) => { pos.push(x, y, z); };
  // 两面（正 +Z、背 −Z）各一张 M×C 网格
  const faceStart = [];
  for (const side of [1, -1]) {
    faceStart.push(pos.length / 3);
    for (let r = 0; r < M; r++) {
      const ratio = rowT[r] / Math.max(0.05, rowW[r]);
      for (let k = 0; k < C; k++) {
        const v = cols[k].v;
        const x = rowL[r] + v * rowW[r];
        const z = side * halfThick(section, v, rowT[r], rowE[r], rowB[r], ratio);
        P(x, Y[r], z);
        uv.push(v, r / (M - 1));
      }
    }
  }
  // 法线：网格内中心差分，不跨硬边
  for (let f = 0; f < 2; f++) {
    const base = faceStart[f], side = f === 0 ? 1 : -1;
    for (let r = 0; r < M; r++) {
      for (let k = 0; k < C; k++) {
        const i0 = base + r * C + k;
        const rA = Math.max(0, r - 1), rB = Math.min(M - 1, r + 1);
        let kA = k - 1, kB = k + 1;
        if (kA < 0 || cols[kA].panel !== cols[k].panel || (k > 0 && cols[k - 1].v === cols[k].v)) kA = k;
        if (kB >= C || cols[kB].panel !== cols[k].panel || (k < C - 1 && cols[k + 1].v === cols[k].v)) kB = k;
        const a = (base + rA * C + k) * 3, bb = (base + rB * C + k) * 3;
        const c = (base + r * C + kA) * 3, d = (base + r * C + kB) * 3;
        const dux = pos[bb] - pos[a], duy = pos[bb + 1] - pos[a + 1], duz = pos[bb + 2] - pos[a + 2];
        const dvx = pos[d] - pos[c], dvy = pos[d + 1] - pos[c + 1], dvz = pos[d + 2] - pos[c + 2];
        let nx = duy * dvz - duz * dvy, ny = duz * dvx - dux * dvz, nz = dux * dvy - duy * dvx;
        if (nz * side < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const l = Math.hypot(nx, ny, nz);
        if (l < 1e-9) { nx = 0; ny = 0; nz = side; } else { nx /= l; ny /= l; nz /= l; }
        nor.push(nx, ny, nz);
        void i0;
      }
    }
    for (let r = 0; r < M - 1; r++) {
      for (let k = 0; k < C - 1; k++) {
        if (cols[k].v === cols[k + 1].v) continue;
        const a = base + r * C + k, b1 = a + 1, c = a + C, d = c + 1;
        if (side > 0) idx.push(a, b1, d, a, d, c); else idx.push(a, d, b1, a, c, d);
      }
    }
  }
  // 两侧窄边（刃 / 刀背）：连接正背两面的边缘列
  for (const k of [0, C - 1]) {
    const base = pos.length / 3;
    const sx = k === 0 ? -1 : 1;
    for (let r = 0; r < M; r++) {
      for (const f of [0, 1]) {
        const j = (faceStart[f] + r * C + k) * 3;
        pos.push(pos[j], pos[j + 1], pos[j + 2]);
        nor.push(sx, 0, 0);
        uv.push(k === 0 ? 0 : 1, r / (M - 1));
      }
    }
    for (let r = 0; r < M - 1; r++) {
      const a = base + r * 2, bF = a + 1, c = a + 2, d = a + 3;
      if (sx < 0) idx.push(a, c, bF, bF, c, d); else idx.push(a, bF, c, bF, d, c);
    }
  }
  // 两端封口
  for (const r of [0, M - 1]) {
    const base = pos.length / 3;
    const ny = r === 0 ? -1 : 1;
    let cx = 0;
    for (let k = 0; k < C; k++) cx += pos[(faceStart[0] + r * C + k) * 3];
    cx /= C;
    pos.push(cx, Y[r], 0); nor.push(0, ny, 0); uv.push(0.5, r / (M - 1));
    const ring = [];
    for (let k = 0; k < C; k++) ring.push(faceStart[0] + r * C + k);
    for (let k = C - 1; k >= 0; k--) ring.push(faceStart[1] + r * C + k);
    const rb = pos.length / 3;
    for (const j of ring) { pos.push(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]); nor.push(0, ny, 0); uv.push(uv[j * 2], uv[j * 2 + 1]); }
    for (let q = 0; q < ring.length; q++) {
      const a = rb + q, c = rb + (q + 1) % ring.length;
      if (ny < 0) idx.push(base, c, a); else idx.push(base, a, c);
    }
  }
  return { positions: pos, normals: nor, uvs: uv, indices: idx, rows: M, cols: C, rowL, rowW, Y, L };
}

/** 剑茎（藏在柄里；锻打时火钳夹着它） */
export function buildTang(b) {
  const bp = WEAPONS[b.weapon];
  const len = bp.tang;
  const w0 = Math.min(1.6, b.w[0] * 0.5), t0 = Math.min(0.55, b.t[0] * 0.75);
  const c0 = -(b.curve[0] || 0);
  const pts = [];
  for (let i = 0; i <= 4; i++) {
    const f = i / 4;
    pts.push({ y: -f * len, w: w0 * (1 - 0.35 * f), t: t0 * (1 - 0.3 * f), x: c0 + (bp.section === 'spine' ? -0.25 * w0 : 0) });
  }
  return loftRect(pts);
}

/** 矩形截面放样（y 递减），带硬边法线 */
export function loftRect(rows) {
  const pos = [], nor = [], uv = [], idx = [];
  const sides = [
    [[-1, 1], [1, 1], [0, 0, 1]],
    [[1, 1], [1, -1], [1, 0, 0]],
    [[1, -1], [-1, -1], [0, 0, -1]],
    [[-1, -1], [-1, 1], [-1, 0, 0]],
  ];
  for (const [a, c, n] of sides) {
    const base = pos.length / 3;
    rows.forEach((r, i) => {
      for (const p of [a, c]) {
        pos.push(r.x + p[0] * r.w / 2, r.y, p[1] * r.t / 2);
        nor.push(n[0], n[1], n[2]);
        uv.push(p === a ? 0 : 1, i / (rows.length - 1));
      }
    });
    for (let i = 0; i < rows.length - 1; i++) {
      const q = base + i * 2;
      idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
    }
  }
  // 底面
  const last = rows[rows.length - 1], base = pos.length / 3;
  for (const p of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { pos.push(last.x + p[0] * last.w / 2, last.y, p[1] * last.t / 2); nor.push(0, -1, 0); uv.push(0, 0); }
  idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  return { positions: pos, normals: nor, uvs: uv, indices: idx };
}

/** 图样虚线轮廓（剑身平面内，z = 0）：返回 [x,y] 点列（闭合） */
export function ghostOutline(weapon, steps = 64) {
  const bp = WEAPONS[weapon];
  const left = [], right = [];
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const w = bp.W(s), c = -bp.C(s);
    let l = c - w / 2;
    if (bp.section === 'spine') {
      const wb = s < 0.84 ? w : Math.max(w, bp.W(0.84) * (1 - 0.15 * clamp((s - 0.84) / 0.16, 0, 1)));
      l = c - wb / 2;
    }
    left.push([l, s * bp.L]);
    right.push([l + w, s * bp.L]);
  }
  return left.concat(right.reverse());
}

// ---------------------------------------------------------------------------
// 通用小几何：车削、挤出、圆环、盒子 —— 装具用
// ---------------------------------------------------------------------------

/** 车削：profile = [[r, y], ...]（自上而下），绕 Y 轴。hard=true 时每段独立法线（棱角分明） */
export function lathe(profile, segs = 32, { hard = false, scaleZ = 1 } = {}) {
  const pos = [], nor = [], uv = [], idx = [];
  const np = profile.length;
  const nr = [], ny = [];
  for (let i = 0; i < np; i++) {
    const a = profile[Math.max(0, i - 1)], c = profile[Math.min(np - 1, i + 1)];
    const tx = c[0] - a[0], ty = c[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    nr.push(-ty / l); ny.push(tx / l);
  }
  const emitRing = (i, n0r, n0y, vcoord) => {
    const base = pos.length / 3;
    for (let k = 0; k <= segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const cs = Math.cos(a), sn = Math.sin(a);
      const p = profile[i];
      pos.push(p[0] * cs, p[1], p[0] * sn * scaleZ);
      const nx = n0r * cs, nz = n0r * sn / scaleZ;
      const l = Math.hypot(nx, n0y, nz) || 1;
      nor.push(nx / l, n0y / l, nz / l);
      uv.push(k / segs, vcoord);
    }
    return base;
  };
  if (!hard) {
    const rings = [];
    for (let i = 0; i < np; i++) rings.push(emitRing(i, nr[i], ny[i], i / (np - 1)));
    for (let i = 0; i < np - 1; i++) for (let k = 0; k < segs; k++) {
      const a = rings[i] + k, b = a + 1, c = rings[i + 1] + k, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  } else {
    for (let i = 0; i < np - 1; i++) {
      const p = profile[i], q = profile[i + 1];
      const tx = q[0] - p[0], ty = q[1] - p[1];
      const l = Math.hypot(tx, ty) || 1;
      const sr = -ty / l, sy = tx / l;
      const r0 = emitRing(i, sr, sy, i / (np - 1)), r1 = emitRing(i + 1, sr, sy, (i + 1) / (np - 1));
      for (let k = 0; k < segs; k++) {
        const a = r0 + k, b = a + 1, c = r1 + k, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
  }
  return { positions: pos, normals: nor, uvs: uv, indices: idx };
}

/**
 * 挤出：shape = [[x, y], ...] 闭合多边形（逆时针），沿 Z 挤出 depth，四周倒角 bevel。
 * 侧面硬边、正背面平面三角扇（形状需为"星形可见"——从质心能看到所有边）。
 */
export function extrude(shape, depth, bevel = 0.15) {
  const pos = [], nor = [], uv = [], idx = [];
  const n = shape.length;
  let cx = 0, cy = 0;
  for (const p of shape) { cx += p[0]; cy += p[1]; }
  cx /= n; cy /= n;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of shape) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  const U = (x) => (x - minX) / Math.max(1e-6, maxX - minX), V = (y) => (y - minY) / Math.max(1e-6, maxY - minY);
  // 内缩后的轮廓（倒角内沿）
  const inner = shape.map((p) => {
    const dx = cx - p[0], dy = cy - p[1], l = Math.hypot(dx, dy) || 1;
    const k = Math.min(bevel, l * 0.4) / l;
    return [p[0] + dx * k, p[1] + dy * k];
  });
  const hz = depth / 2;
  for (const s of [1, -1]) {
    // 平面
    const base = pos.length / 3;
    pos.push(cx, cy, s * hz); nor.push(0, 0, s); uv.push(U(cx), V(cy));
    for (const p of inner) { pos.push(p[0], p[1], s * hz); nor.push(0, 0, s); uv.push(U(p[0]), V(p[1])); }
    for (let i = 0; i < n; i++) {
      const a = base + 1 + i, c = base + 1 + (i + 1) % n;
      if (s > 0) idx.push(base, a, c); else idx.push(base, c, a);
    }
    // 倒角斜面
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p0 = inner[i], p1 = inner[j], q0 = shape[i], q1 = shape[j];
      const ex = q1[0] - q0[0], ey = q1[1] - q0[1], el = Math.hypot(ex, ey) || 1;
      const ox = ey / el, oy = -ex / el;
      const nz = s * 0.8;
      const l = Math.hypot(ox, oy, nz);
      const bb = pos.length / 3;
      const zIn = s * hz, zOut = s * (hz - bevel * 0.8);
      pos.push(p0[0], p0[1], zIn, p1[0], p1[1], zIn, q0[0], q0[1], zOut, q1[0], q1[1], zOut);
      for (let k = 0; k < 4; k++) nor.push(ox / l, oy / l, nz / l);
      uv.push(U(p0[0]), V(p0[1]), U(p1[0]), V(p1[1]), U(q0[0]), V(q0[1]), U(q1[0]), V(q1[1]));
      if (s > 0) idx.push(bb, bb + 2, bb + 1, bb + 1, bb + 2, bb + 3); else idx.push(bb, bb + 1, bb + 2, bb + 1, bb + 3, bb + 2);
    }
  }
  // 侧壁
  const zs = hz - bevel * 0.8;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const q0 = shape[i], q1 = shape[j];
    const ex = q1[0] - q0[0], ey = q1[1] - q0[1], el = Math.hypot(ex, ey) || 1;
    const ox = ey / el, oy = -ex / el;
    const bb = pos.length / 3;
    pos.push(q0[0], q0[1], zs, q1[0], q1[1], zs, q0[0], q0[1], -zs, q1[0], q1[1], -zs);
    for (let k = 0; k < 4; k++) nor.push(ox, oy, 0);
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    idx.push(bb, bb + 2, bb + 1, bb + 1, bb + 2, bb + 3);
  }
  return { positions: pos, normals: nor, uvs: uv, indices: idx };
}

/** 圆环（环首刀的刀环），轴向 Z */
export function torus(R, r, segs = 36, tube = 12) {
  const pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const a = i / segs * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    for (let j = 0; j <= tube; j++) {
      const b = j / tube * Math.PI * 2, cb = Math.cos(b), sb = Math.sin(b);
      pos.push((R + r * cb) * ca, (R + r * cb) * sa, r * sb);
      nor.push(cb * ca, cb * sa, sb);
      uv.push(i / segs, j / tube);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < tube; j++) {
    const a = i * (tube + 1) + j, b = a + tube + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  return { positions: pos, normals: nor, uvs: uv, indices: idx };
}

/** 平移 / 缩放一个网格数组（就地） */
export function transform(m, { x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  for (let i = 0; i < m.positions.length; i += 3) {
    m.positions[i] = m.positions[i] * sx + x;
    m.positions[i + 1] = m.positions[i + 1] * sy + y;
    m.positions[i + 2] = m.positions[i + 2] * sz + z;
  }
  if (sx !== sy || sy !== sz) {
    for (let i = 0; i < m.normals.length; i += 3) {
      const nx = m.normals[i] / sx, ny = m.normals[i + 1] / sy, nz = m.normals[i + 2] / sz;
      const l = Math.hypot(nx, ny, nz) || 1;
      m.normals[i] = nx / l; m.normals[i + 1] = ny / l; m.normals[i + 2] = nz / l;
    }
  }
  return m;
}

export { smoothstep };
