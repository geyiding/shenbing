// 宝光与神兵异象。
//
//   new Radiance(weapon, { scene, shine, aura, power })
// 只给神兵用。凡兵（到宝器为止）不发光：它们的"亮"全靠镜面真实反射环境灯带（env.js），不加任何光效。
//
//     shine 0..1  神光：
//                  · 星芒：刃口一圈"微斜面"，每帧算它的反射方向有没有落进环境灯带（env.js 的 ENV_LIGHTS），落进就闪
//                  · 剑光：一道斜光从剑根扫到剑尖（同一份剑身网格 + 加色材质 + 贴图偏移动画）
//     aura  id    神兵异象（data.js 的 AURAS）：
//                  · 剑芒：剑身轮廓外一圈加色光边，剑尖吐出一截光舌，呼吸起伏
//                  · 刃口自发光：刃线 + 按异象类型的暗纹（煞气的血脉、星辉的星点、炎煞的刃纹火线…）
//                  · 兵气粒子：煞气（黑红烟雾缠锋）、寒气（霜雾下坠 + 冰晶闪）、星辉（星屑绕身）、
//                    雷霆（电蛇沿刃游走）、炎煞（刃吐火舌）、风灵（青气回旋）、剑气（金白光尘上升）
//     level 0..1  整体强度（亮剑时从 0 推到 1，"器灵初醒"）
//
// 移植 UrhoX：只用了 加色精灵（BillboardSet）、加色无光照网格（CustomGeometry + 顶点色 Unlit/Additive 技术）、
// 线段（CustomGeometry LINE_LIST）、贴图 UV 偏移动画（材质 UOffset/VOffset 参数）。
// 光晕外溢靠引擎自带的 BloomHDR；网页版用 UnrealBloomPass 对齐（main.js）。
// 亮度约定：这里的发光一律用 > 5 的线性亮度（越过泛光阈值），环境反光一律 ≤ 4.5 —— 神兵发光，凡兵只反光。
import * as THREE from 'three';
import { auraById } from '../blade/data.js';
import { TW, TH } from '../blade/bake.js';
import { ENV_LIGHTS } from '../env.js';
import { softSpriteTexture } from './particles.js';
import { smoothstep } from '../blade/noise.js';

// ---------------------------------------------------------------------------
// 贴图（画布生成，缓存）
// ---------------------------------------------------------------------------
let _star = null, _band = null, _wisp = null;
/** 四芒星（星芒、冰晶、星屑） */
export function starTexture() {
  if (_star) return _star;
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.globalCompositeOperation = 'lighter';
  const core = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.22);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = core; g.fillRect(0, 0, S, S);
  const ray = (len, th, a) => {
    g.save(); g.translate(S / 2, S / 2); g.rotate(a);
    const gr = g.createLinearGradient(-len, 0, len, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.95)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(-len, 0); g.lineTo(0, -th); g.lineTo(len, 0); g.lineTo(0, th); g.closePath(); g.fill();
    g.restore();
  };
  ray(S / 2, 2.6, 0); ray(S / 2, 2.6, Math.PI / 2);
  ray(S * 0.22, 1.4, Math.PI / 4); ray(S * 0.22, 1.4, -Math.PI / 4);
  _star = new THREE.CanvasTexture(c);
  return _star;
}
/** 剑光：一道窄亮带（纵向），两端全黑，夹边取样 */
function bandTexture() {
  if (_band) return _band;
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#000');
  gr.addColorStop(0.36, '#000');
  gr.addColorStop(0.46, '#2a2a2a');
  gr.addColorStop(0.5, '#fff');
  gr.addColorStop(0.54, '#2a2a2a');
  gr.addColorStop(0.64, '#000');
  gr.addColorStop(1, '#000');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  _band = new THREE.CanvasTexture(c);
  _band.wrapS = _band.wrapT = THREE.ClampToEdgeWrapping;
  return _band;
}
/** 烟缕：几团偏心软斑叠成的不规则烟 */
function wispTexture() {
  if (_wisp) return _wisp;
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  let seed = 7;
  const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < 9; k++) {
    const x = S / 2 + (R() - 0.5) * S * 0.4, y = S / 2 + (R() - 0.5) * S * 0.4, r = S * (0.14 + R() * 0.2);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${0.35 + R() * 0.25})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  }
  // 外圈压暗，免得方块边
  g.globalCompositeOperation = 'destination-in';
  const m = g.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S / 2);
  m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = m; g.fillRect(0, 0, S, S);
  _wisp = new THREE.CanvasTexture(c);
  return _wisp;
}

// ---------------------------------------------------------------------------
// 精灵池（世界坐标）：每颗有自己的速度、加速度、绕轴旋转、缩放、闪烁
// ---------------------------------------------------------------------------
class Motes {
  constructor(max, { tex, additive = true, order = 3, gain = additive ? 2.4 : 1 }) {
    this.gain = gain;
    this.obj = new THREE.Group();
    this.obj.renderOrder = order;
    this.list = [];
    for (let i = 0; i < max; i++) {
      const m = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
      const s = new THREE.Sprite(m);
      s.visible = false;
      s.renderOrder = order;
      this.obj.add(s);
      this.list.push({ s, life: 0, max: 1, v: new THREE.Vector3(), g: 0, s0: 1, s1: 1, a: 1, spin: 0, tw: 0, ph: 0, swirl: 0, drag: 0 });
    }
    this.next = 0;
  }
  emit(p, { v = [0, 0, 0], jit = 0, grav = 0, life = 1, size = [1, 1], alpha = 1, col = [1, 1, 1], spin = 0, twinkle = 0, swirl = 0, drag = 0 }) {
    const q = this.list[this.next]; this.next = (this.next + 1) % this.list.length;
    q.s.position.copy(p);
    q.v.set(v[0] + (Math.random() - 0.5) * jit, v[1] + (Math.random() - 0.5) * jit * 0.5, v[2] + (Math.random() - 0.5) * jit);
    q.max = q.life = life * (0.75 + Math.random() * 0.5);
    q.s0 = size[0]; q.s1 = size[1]; q.a = alpha; q.g = grav; q.drag = drag;
    q.spin = spin * (Math.random() - 0.5) * 2; q.tw = twinkle; q.ph = Math.random() * 6.28; q.swirl = swirl;
    q.s.material.color.setRGB(col[0] * this.gain, col[1] * this.gain, col[2] * this.gain);
    q.s.material.rotation = Math.random() * 6.28;
    q.s.visible = true;
    return q;
  }
  update(dt, t, axis) {
    for (const q of this.list) {
      if (q.life <= 0) { if (q.s.visible) q.s.visible = false; continue; }
      q.life -= dt;
      const k = 1 - Math.max(0, q.life / q.max);
      const P = q.s.position;
      if (q.drag) q.v.multiplyScalar(Math.exp(-q.drag * dt));
      q.v.y -= q.g * dt;
      P.addScaledVector(q.v, dt);
      if (q.swirl && axis) {
        // 绕剑身竖轴旋转（风灵、星辉、煞气缠锋）
        const dx = P.x - axis.x, dz = P.z - axis.z;
        const r = Math.hypot(dx, dz) || 1;
        P.x += (-dz / r) * q.swirl * dt; P.z += (dx / r) * q.swirl * dt;
      }
      const sc = q.s0 + (q.s1 - q.s0) * Math.sqrt(k);
      q.s.scale.set(sc, sc, 1);
      q.s.material.rotation += q.spin * dt;
      let a = q.a * smoothstep(0, 0.12, k) * (1 - smoothstep(0.55, 1, k));
      if (q.tw) a *= 0.45 + 0.55 * Math.max(0, Math.sin(t * q.tw + q.ph));
      q.s.material.opacity = a;
    }
  }
  dispose() { for (const q of this.list) q.s.material.dispose(); }
}

// ---------------------------------------------------------------------------
// 环境灯 → 角坐标（星芒判定用）
// ---------------------------------------------------------------------------
const GLINT_LIGHTS = ENV_LIGHTS.filter((L) => L.glint).map((L) => {
  const [x, y, z] = L.pos;
  const dist = Math.hypot(x, y, z), hd = Math.hypot(x, z);
  return {
    az: Math.atan2(x, z), el: Math.atan2(y, hd),
    hw: Math.atan(L.size[0] / 2 / dist), hh: Math.atan(L.size[1] / 2 / dist),
    w: L.k / 4.5,
  };
});
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
/** 反射方向 r 落进环境灯的程度（0..~1.5） */
function lightCatch(r) {
  const az = Math.atan2(r.x, r.z), el = Math.asin(Math.max(-1, Math.min(1, r.y)));
  let g = 0;
  for (const L of GLINT_LIGHTS) {
    const da = Math.abs(angDiff(az, L.az));
    const wa = Math.exp(-2.5 * (da / (L.hw + 0.035)) ** 2);
    if (wa < 0.01) continue;
    const de = Math.max(0, Math.abs(el - L.el) - L.hh);
    g += L.w * wa * Math.exp(-((de / 0.06) ** 2));
  }
  return g;
}

// ---------------------------------------------------------------------------
// 剑芒：剑身轮廓外一圈光边（剑身平面内）+ 剑尖光舌。顶点色：内缘 1 → 外缘 0
// ---------------------------------------------------------------------------
function haloGeometry(m, width, tipLen) {
  const pos = [], col = [], idx = [];
  const M = m.rows;
  const push = (x, y, c) => { pos.push(x, y, 0); col.push(c, c, c); return pos.length / 3 - 1; };
  let prev = null;
  for (let r = 0; r < M; r++) {
    const s = r / (M - 1);
    const xl = m.rowL[r], xr = m.rowL[r] + m.rowW[r], y = m.Y[r];
    const g = width * (0.45 + 0.55 * s);
    const a = smoothstep(0, 0.1, s);
    // 内缘 1 → 四分之一处 0.28 → 外缘 0：近似指数衰减，贴着刃口一线亮，往外很快淡掉
    const cur = [push(xl, y, a), push(xl - g * 0.25, y, a * 0.28), push(xl - g, y, 0), push(xr, y, a), push(xr + g * 0.25, y, a * 0.28), push(xr + g, y, 0)];
    if (prev) {
      for (const o of [0, 3]) {
        for (let q = 0; q < 2; q++) {
          const p0 = prev[o + q], p1 = prev[o + q + 1], c0 = cur[o + q], c1 = cur[o + q + 1];
          idx.push(p0, p1, c1, p0, c1, c0);
        }
      }
    }
    prev = cur;
  }
  // 剑尖光舌：从尖端向上吐出，越远越细越淡
  const r = M - 1;
  const xt = m.rowL[r] + m.rowW[r] * 0.5, yt = m.Y[r];
  const J = 10;
  let pj = null;
  for (let j = 0; j <= J; j++) {
    const f = j / J;
    const y = yt - 1.5 + (tipLen + 1.5) * f;
    const hw = width * 0.5 * Math.pow(1 - f, 0.8) + 0.05;
    const c = Math.pow(1 - f, 1.6);
    const cj = [push(xt - hw, y, 0), push(xt, y, c), push(xt + hw, y, 0)];
    if (pj) idx.push(pj[0], pj[1], cj[1], pj[0], cj[1], cj[0], pj[1], pj[2], cj[2], pj[1], cj[2], cj[1]);
    pj = cj;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

// 各异象的参数：剑芒宽 / 光舌长 / 呼吸 / 自发光暗纹
const LOOK = {
  jianqi: { halo: 2.2, tip: 16, glow: 2.2, breath: 0.9, veins: 'hamon' },
  sha: { halo: 2.8, tip: 12, glow: 2.6, breath: 0.6, veins: 'pattern' },
  frost: { halo: 2.2, tip: 9, glow: 2.0, breath: 0.5, veins: 'pattern' },
  star: { halo: 2.4, tip: 11, glow: 2.2, breath: 0.7, veins: 'stars' },
  thunder: { halo: 1.9, tip: 10, glow: 2.4, breath: 1.4, veins: 'pattern' },
  fire: { halo: 2.6, tip: 18, glow: 2.6, breath: 2.2, veins: 'hamon' },
  wind: { halo: 2.0, tip: 9, glow: 1.8, breath: 1.0, veins: 'pattern' },
};

export class Radiance {
  constructor(w, { scene, shine = 0, aura = null, power = 1, level = 1 } = {}) {
    this.w = w;
    this.scene = scene;
    this.shine = shine;
    this.power = power;
    this.level = level;
    this.t = Math.random() * 10;
    this.world = new THREE.Group();
    this.local = new THREE.Group();
    scene.add(this.world);
    w.bladeGroup.add(this.local);
    this._mw = new THREE.Matrix4();
    this._nm = new THREE.Matrix3();
    this._v = new THREE.Vector3(); this._n = new THREE.Vector3(); this._p = new THREE.Vector3(); this._r = new THREE.Vector3();
    this.axis = new THREE.Vector3();
    // 剑光
    const bt = bandTexture().clone();
    bt.needsUpdate = true;
    bt.center.set(0.5, 0.5);
    bt.rotation = 0.035;
    this.sweepTex = bt;
    this.sweepMat = new THREE.MeshBasicMaterial({ map: bt, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.sweep = new THREE.Mesh(w.blade.geometry, this.sweepMat);
    this.sweep.renderOrder = 2;
    this.local.add(this.sweep);
    this.sweepT = -Math.random() * 3;
    this.sweepP = 4.2 + Math.random() * 2.4;
    // 星芒
    this.glints = [];
    this.glintGroup = new THREE.Group();
    this.world.add(this.glintGroup);
    this.layoutGlints();
    this.setAura(aura);
  }

  /** 刃口一圈"微斜面"取样点（剑身局部坐标）。剑身重建后要重排 */
  layoutGlints() {
    for (const g of this.glints) { this.glintGroup.remove(g.s); g.s.material.dispose(); }
    this.glints = [];
    const m = this.w.mesh, M = m.rows;
    const spine = this.w.bp.section === 'spine';
    const N = 20;
    for (let j = 0; j < N; j++) {
      const s = 0.07 + 0.9 * ((j + Math.random() * 0.9) / N);
      const r = Math.min(M - 1, Math.round(s * (M - 1)));
      let side = j % 2 ? 1 : -1;
      if (spine && Math.random() < 0.6) side = 1;          // 刀：多在刃口一侧
      const face = (j >> 1) % 2 ? 1 : -1;
      const x = m.rowL[r] + (side > 0 ? m.rowW[r] : 0) - side * 0.12;
      const onSpine = spine && side < 0;
      const beta = ((onSpine ? 58 : 20) + Math.random() * 24) * Math.PI / 180;
      const n = new THREE.Vector3(side * Math.sin(beta), (Math.random() - 0.5) * 0.16, face * Math.cos(beta)).normalize();
      this.addGlint(new THREE.Vector3(x, m.Y[r], face * 0.06), n, 4.5 + Math.random() * 3);
    }
    // 剑尖：两面各一颗，转到某个角度"叮"一下
    const r = M - 1;
    const xt = m.rowL[r] + m.rowW[r] * (spine ? 0.8 : 0.5);
    for (const face of [1, -1]) this.addGlint(new THREE.Vector3(xt, m.Y[r] - 0.4, face * 0.05), new THREE.Vector3(0, 0.62, face * 0.78).normalize(), 9);
  }
  addGlint(p, n, size) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTexture(), color: new THREE.Color(7, 6.6, 6.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
    s.visible = false;
    s.renderOrder = 6;
    this.glintGroup.add(s);
    this.glints.push({ p, n, size, s, ph: Math.random() * 6.28, k: 0 });
  }

  setAura(id, power) {
    if (power != null) this.power = power;
    this.clearAura();
    const A = auraById(id);
    this.aura = A;
    if (!A) return;
    const look = LOOK[A.id];
    this.look = look;
    // 剑芒
    this.haloMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.halo = new THREE.Mesh(haloGeometry(this.w.mesh, look.halo, look.tip), this.haloMat);
    this.halo.renderOrder = 1;
    this.local.add(this.halo);
    // 体积光：一张竖长柔光精灵罩住整把剑
    const L = this.w.mesh.L;
    this.vol = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSpriteTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 1 }));
    this.vol.scale.set(this.w.bp.W(0.3) * (A.id === 'sha' ? 10 : 7), L * 1.25, 1);
    this.vol.position.set(0, L * 0.55, -0.5);
    this.vol.renderOrder = 0;
    this.local.add(this.vol);
    // 刃口自发光
    this.buildGlowMask(look.veins);
    // 粒子
    this.fx = {};
    const add = (name, n, opts) => { const m = new Motes(n, opts); this.world.add(m.obj); this.fx[name] = m; return m; };
    this.acc = {};
    switch (A.id) {
      case 'sha':
        add('smoke', 70, { tex: wispTexture(), additive: false, order: 4 });
        add('wisp', 30, { tex: wispTexture(), additive: true, order: 3 });
        add('mote', 24, { tex: starTexture(), additive: true, order: 5 });
        break;
      case 'frost':
        add('mist', 40, { tex: wispTexture(), additive: true, order: 3 });
        add('mote', 44, { tex: starTexture(), additive: true, order: 5 });
        break;
      case 'star':
        add('neb', 18, { tex: softSpriteTexture(), additive: true, order: 2 });
        add('mote', 70, { tex: starTexture(), additive: true, order: 5 });
        break;
      case 'thunder':
        add('mote', 30, { tex: starTexture(), additive: true, order: 5 });
        add('flash', 8, { tex: softSpriteTexture(), additive: true, order: 4 });
        this.buildArcs();
        break;
      case 'fire':
        add('flame', 70, { tex: softSpriteTexture(), additive: true, order: 3 });
        add('mote', 26, { tex: starTexture(), additive: true, order: 5 });
        add('smoke', 16, { tex: wispTexture(), additive: false, order: 2 });
        break;
      case 'wind':
        add('wisp', 26, { tex: wispTexture(), additive: true, order: 3 });
        add('mote', 50, { tex: starTexture(), additive: true, order: 5 });
        break;
      default: // jianqi
        add('wisp', 16, { tex: wispTexture(), additive: true, order: 3 });
        add('mote', 50, { tex: starTexture(), additive: true, order: 5 });
    }
  }

  clearAura() {
    if (this.halo) { this.local.remove(this.halo); this.halo.geometry.dispose(); this.haloMat.dispose(); this.halo = null; }
    if (this.vol) { this.local.remove(this.vol); this.vol.material.dispose(); this.vol = null; }
    if (this.fx) for (const k in this.fx) { this.world.remove(this.fx[k].obj); this.fx[k].dispose(); }
    this.fx = null;
    if (this.arcs) { this.world.remove(this.arcs); this.arcs.geometry.dispose(); this.arcs.material.dispose(); this.arcs = null; }
    if (this.glowTex) {
      if (this.w.mat.emissiveMap === this.glowTex) { this.w.mat.emissiveMap = null; this.w.mat.emissive.setRGB(0, 0, 0); this.w.mat.needsUpdate = true; }
      this.glowTex.dispose(); this.glowTex = null;
    }
    this.aura = null;
  }

  /** 刃口自发光遮罩：刃线 + 灵纹 + 按异象类型的暗纹 */
  buildGlowMask(veins) {
    const L = this.w.layers, n = TW * TH;
    const data = new Uint8Array(n * 4);
    const rune = this.w.surface.rune;
    for (let i = 0; i < n; i++) {
      let m = smoothstep(0.05, 0.012, L.E[i]) * 0.85;
      if (veins === 'pattern') m = Math.max(m, smoothstep(0.06, 0.0, Math.abs(L.P[i] - 0.5)) * 0.42 * smoothstep(0.05, 0.2, L.E[i]));
      else if (veins === 'hamon') { const h = L.hamon ? L.H[i] : smoothstep(0.42, 0.3, L.E[i]); m = Math.max(m, (1 - Math.abs(2 * h - 1)) * 0.6); }
      else if (veins === 'stars') { const hsh = Math.sin(i * 12.9898) * 43758.5453; if (hsh - Math.floor(hsh) > 0.992) m = Math.max(m, 0.95); }
      if (rune && rune[i]) m = Math.max(m, rune[i] / 255);
      const v = Math.round(m * 255);
      data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
    }
    const t = new THREE.DataTexture(data, TW, TH, THREE.RGBAFormat);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    this.glowTex = t;
    this.w.mat.emissiveMap = t;
    this.w.mat.needsUpdate = true;
  }

  buildArcs() {
    const max = 3 * 16;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 6), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(max * 6), 3));
    this.arcs = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.arcs.frustumCulled = false;
    this.arcs.renderOrder = 6;
    this.world.add(this.arcs);
    this.bolts = [];
    this.boltNext = 0.3;
  }

  /** 剑身剑柄重建后调用 */
  refresh() {
    this.layoutGlints();
    if (this.aura) this.setAura(this.aura.id);
  }

  /** 剑身上随机一点（世界坐标）：edge=true 取刃口 */
  bladePoint(out, edge = false, s0 = 0.06, s1 = 1) {
    const m = this.w.mesh, M = m.rows;
    const r = Math.min(M - 1, Math.floor((s0 + (s1 - s0) * Math.random()) * (M - 1)));
    let v = Math.random();
    if (edge) v = this.w.bp.section === 'spine' ? 1 : (Math.random() < 0.5 ? 0 : 1);
    out.set(m.rowL[r] + v * m.rowW[r], m.Y[r], (Math.random() - 0.5) * 0.4);
    return out.applyMatrix4(this._mw);
  }
  rate(name, perSec, dt, fn) {
    this.acc[name] = (this.acc[name] || 0) + perSec * dt;
    while (this.acc[name] >= 1) { this.acc[name] -= 1; fn(); }
  }

  update(dt, t, camera) {
    this.t += dt;
    const w = this.w;
    w.blade.updateWorldMatrix(true, false);
    this._mw.copy(w.blade.matrixWorld);
    this._nm.getNormalMatrix(this._mw);
    const vis = this.local.visible = this.world.visible = w.group.visible && this.level > 0.001;
    if (!vis) return;
    this.updateGlints(camera);
    this.updateSweep(dt);
    if (this.aura) this.updateAura(dt);
  }

  updateGlints(camera) {
    const sh = this.shine * Math.min(1, this.level * 1.5);
    const cam = camera.getWorldPosition(this._r);
    for (const g of this.glints) {
      let k = 0;
      if (sh > 0.02) {
        const p = this._p.copy(g.p).applyMatrix4(this._mw);
        const n = this._n.copy(g.n).applyMatrix3(this._nm).normalize();
        const v = this._v.copy(cam).sub(p).normalize();
        const nv = n.dot(v);
        if (nv > 0.05) {
          const r = n.multiplyScalar(2 * nv).sub(v);
          k = sh * Math.min(1.6, lightCatch(r)) * (0.85 + 0.15 * Math.sin(this.t * 7 + g.ph));
        }
        // 平滑一点，避免一帧一闪的噪点感
        g.k += (k - g.k) * 0.5;
        if (g.k > 0.02) {
          g.s.position.copy(p).addScaledVector(v, 2.5);
          const sc = g.size * (0.35 + 0.65 * Math.min(1.3, g.k));
          g.s.scale.set(sc, sc, 1);
          g.s.material.opacity = Math.min(1, g.k);
          g.s.material.rotation = g.ph + this.t * 0.3;
        }
      } else g.k = 0;
      g.s.visible = g.k > 0.02;
    }
  }

  updateSweep(dt) {
    const sh = this.shine;
    this.sweepT += dt;
    const ph = (this.sweepT % this.sweepP) / 1.05;     // 每 sweepP 秒扫一次，一次约 1 秒
    const on = sh > 0.05 && this.sweepT > 0 && ph < 1;
    this.sweep.visible = on;
    if (!on) return;
    const p = -0.15 + 1.3 * (ph * ph * (3 - 2 * ph));
    this.sweepTex.offset.y = 0.5 - p;
    const a = Math.sin(ph * Math.PI) * sh * this.level;
    const c = this.aura ? this.aura.col : [1, 0.97, 0.92];
    const k = this.aura ? 5.5 : 2.2;
    this.sweepMat.color.setRGB(c[0] * k * a + 0.4 * a, c[1] * k * a + 0.4 * a, c[2] * k * a + 0.4 * a);
  }

  updateAura(dt) {
    const A = this.aura, L = this.look, c = A.col, t = this.t;
    const lv = this.level * this.power;
    // 呼吸：煞气是心跳，炎煞是火苗乱跳，其余是缓慢起伏
    let br;
    if (A.id === 'sha') { const ph = (t * 0.9) % 1; br = 0.7 + 0.3 * (Math.exp(-(((ph - 0.1) / 0.05) ** 2)) + 0.6 * Math.exp(-(((ph - 0.3) / 0.06) ** 2))); }
    else if (A.id === 'fire') br = 0.8 + 0.12 * Math.sin(t * 13) + 0.08 * Math.sin(t * 31);
    else if (A.id === 'thunder') br = 0.75 + (this.boltFlash || 0) * 0.6;
    else br = 0.82 + 0.18 * Math.sin(t * L.breath * 2);
    const hk = 1.25 * br * lv;
    this.haloMat.color.setRGB(c[0] * hk, c[1] * hk, c[2] * hk);
    const vk = (A.id === 'sha' ? 0.3 : 0.12) * br * lv;
    this.vol.material.color.setRGB(c[0] * vk, c[1] * vk, c[2] * vk);
    const gk = L.glow * 4.2 * br * lv;
    this.w.mat.emissive.setRGB(c[0] * gk, c[1] * gk, c[2] * gk);
    // 竖轴：剑身中线（世界坐标）
    const m = this.w.mesh;
    this.axis.set(0, m.L * 0.5, 0).applyMatrix4(this._mw);
    const fx = this.fx, P = this._p, rate = (n, r, f) => this.rate(n, r * lv, dt, f);
    switch (A.id) {
      case 'sha':
        rate('smoke', 22, () => fx.smoke.emit(this.bladePoint(P, false, 0.05, 1), { v: [0, 7, 0], jit: 7, life: 3.0, size: [4, 15], alpha: 0.72, col: [0.035, 0.0, 0.004], spin: 0.6, swirl: 4 }));
        rate('wisp', 10, () => fx.wisp.emit(this.bladePoint(P, true, 0.1, 1), { v: [0, 9, 0], jit: 6, life: 2.2, size: [3, 11], alpha: 0.24, col: [1.4, 0.06, 0.03], spin: 0.8, swirl: 2 }));
        rate('mote', 6, () => fx.mote.emit(this.bladePoint(P, true, 0.2, 1), { v: [0, 14, 0], jit: 5, life: 1.3, size: [1.0, 0.3], alpha: 1, col: [3.2, 0.35, 0.18], twinkle: 10 }));
        break;
      case 'frost':
        rate('mist', 9, () => fx.mist.emit(this.bladePoint(P, Math.random() < 0.6, 0.12, 1), { v: [0, -7, 0], jit: 8, drag: 0.4, life: 2.6, size: [2.5, 9], alpha: 0.12, col: [0.5, 0.85, 1.25], spin: 0.4 }));
        rate('mote', 18, () => { this.bladePoint(P, false, 0.05, 1); P.x += (Math.random() - 0.5) * 8; P.z += (Math.random() - 0.5) * 8; fx.mote.emit(P, { v: [0, -3, 0], jit: 2.5, life: 1.6, size: [1.1, 0.5], alpha: 1, col: [2.2, 2.8, 3.4], twinkle: 14, spin: 1.5 }); });
        break;
      case 'star':
        rate('neb', 3, () => fx.neb.emit(this.bladePoint(P, false, 0.1, 1), { v: [0, 2, 0], jit: 3, life: 3.6, size: [8, 18], alpha: 0.1, col: [0.55, 0.35, 1.25], swirl: 3 }));
        rate('mote', 22, () => {
          this.bladePoint(P, false, 0.02, 1);
          const a = Math.random() * 6.28, rr = 2.5 + Math.random() * 5;
          P.x += Math.cos(a) * rr; P.z += Math.sin(a) * rr;
          const pal = [[2.6, 2.4, 3.2], [1.5, 1.3, 3.4], [3.2, 2.7, 2.2], [2.0, 1.6, 3.6]][Math.floor(Math.random() * 4)];
          const sz = 0.6 + Math.random() * 1.1;
          fx.mote.emit(P, { v: [0, 3, 0], jit: 1.5, life: 3.2, size: [sz, sz * 0.8], alpha: 1, col: pal, twinkle: 5 + Math.random() * 9, swirl: 5 });
        });
        break;
      case 'thunder':
        this.updateArcs(dt);
        rate('mote', 5, () => fx.mote.emit(this.bladePoint(P, true, 0.1, 1), { v: [0, 6, 0], jit: 14, life: 0.5, size: [1.2, 0.3], alpha: 1, col: [2.4, 2.8, 4.2], twinkle: 20 }));
        break;
      case 'fire':
        rate('flame', 40, () => fx.flame.emit(this.bladePoint(P, true, 0.08, 1), { v: [0, 22, 0], jit: 4, life: 0.75, size: [2.8, 0.5], alpha: 0.6, col: Math.random() < 0.5 ? [2.6, 1.0, 0.25] : [2.2, 0.4, 0.08], spin: 1 }));
        rate('mote', 7, () => fx.mote.emit(this.bladePoint(P, true, 0.1, 1), { v: [0, 26, 0], jit: 8, drag: 0.8, life: 1.3, size: [0.7, 0.2], alpha: 1, col: [3.2, 1.3, 0.3], twinkle: 12 }));
        rate('smoke', 3, () => { this.bladePoint(P, true, 0.6, 1); P.y += 6; fx.smoke.emit(P, { v: [0, 12, 0], jit: 4, life: 2.4, size: [4, 12], alpha: 0.16, col: [0.04, 0.03, 0.03], spin: 0.4 }); });
        break;
      case 'wind':
        rate('wisp', 7, () => fx.wisp.emit(this.bladePoint(P, false, 0.1, 1), { v: [0, 7, 0], jit: 4, life: 1.8, size: [2.5, 8], alpha: 0.2, col: [0.6, 1.4, 0.9], swirl: 12, spin: 2 }));
        rate('mote', 20, () => { this.bladePoint(P, false, 0.05, 1); const a = Math.random() * 6.28, rr = 3 + Math.random() * 5; P.x += Math.cos(a) * rr; P.z += Math.sin(a) * rr; fx.mote.emit(P, { v: [0, 8, 0], jit: 2, life: 1.6, size: [0.9, 0.4], alpha: 1, col: [1.4, 2.8, 1.8], twinkle: 9, swirl: 16 }); });
        break;
      default: // jianqi
        rate('wisp', 4, () => fx.wisp.emit(this.bladePoint(P, true, 0.2, 1), { v: [0, 6, 0], jit: 3, life: 2.2, size: [3, 9], alpha: 0.14, col: [1.2, 1.0, 0.6] }));
        rate('mote', 16, () => fx.mote.emit(this.bladePoint(P, true, 0.05, 1), { v: [0, 11, 0], jit: 3, life: 1.9, size: [1.0, 0.3], alpha: 1, col: [2.6, 2.2, 1.4], twinkle: 9 }));
    }
    for (const k in fx) fx[k].update(dt, t, this.axis);
  }

  /** 雷霆：电蛇。每道是一串折线，0.04 s 重抖一次，活 0.1–0.2 s */
  updateArcs(dt) {
    this.boltNext -= dt;
    this.boltFlash = Math.max(0, (this.boltFlash || 0) - dt * 6);
    if (this.boltNext <= 0) {
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n && this.bolts.length < 3; i++) {
        const s0 = 0.1 + Math.random() * 0.75;
        const a = this.bladePoint(new THREE.Vector3(), true, s0, s0 + 0.02);
        let b;
        if (Math.random() < 0.55) b = this.bladePoint(new THREE.Vector3(), true, s0 + 0.08, Math.min(1, s0 + 0.3));
        else { b = a.clone(); b.x += (Math.random() - 0.5) * 16; b.y += Math.random() * 10; b.z += (Math.random() - 0.5) * 8; }
        this.bolts.push({ a, b, life: 0.1 + Math.random() * 0.12, jit: 0 });
        this.fx.flash.emit(a, { life: 0.18, size: [6, 9], alpha: 0.8, col: [1.4, 1.7, 3.0] });
      }
      this.boltFlash = 1;
      this.boltNext = 0.2 + Math.random() * 0.9;
    }
    const pos = this.arcs.geometry.attributes.position.array, col = this.arcs.geometry.attributes.color.array;
    pos.fill(0); col.fill(0);
    let o = 0;
    this.bolts = this.bolts.filter((B) => (B.life -= dt) > 0);
    for (const B of this.bolts) {
      // 中点位移法：16 段折线
      const pts = [B.a, B.b];
      for (let lvl = 0; lvl < 4; lvl++) {
        const amp = B.a.distanceTo(B.b) * 0.22 / (lvl + 1);
        for (let i = pts.length - 1; i > 0; i--) {
          const m = pts[i - 1].clone().add(pts[i]).multiplyScalar(0.5);
          m.x += (Math.random() - 0.5) * amp; m.y += (Math.random() - 0.5) * amp * 0.6; m.z += (Math.random() - 0.5) * amp;
          pts.splice(i, 0, m);
        }
      }
      const k = Math.min(1, B.life * 10);
      for (let i = 0; i < pts.length - 1 && o < pos.length; i++, o += 6) {
        pos[o] = pts[i].x; pos[o + 1] = pts[i].y; pos[o + 2] = pts[i].z;
        pos[o + 3] = pts[i + 1].x; pos[o + 4] = pts[i + 1].y; pos[o + 5] = pts[i + 1].z;
        col[o] = col[o + 3] = 6 * k; col[o + 1] = col[o + 4] = 7 * k; col[o + 2] = col[o + 5] = 12 * k;
      }
    }
    this.arcs.geometry.attributes.position.needsUpdate = true;
    this.arcs.geometry.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.clearAura();
    for (const g of this.glints) g.s.material.dispose();
    this.sweepMat.dispose(); this.sweepTex.dispose();
    this.scene.remove(this.world);
    this.w.bladeGroup.remove(this.local);
  }
}
