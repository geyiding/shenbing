// three.js 兵器对象：剑身网格（由坯料重建）+ 烘焙贴图 + 装具。
// 局部坐标：剑根在原点，剑尖朝 +Y，剑面朝 ±Z，柄朝 −Y（单位厘米）。
import * as THREE from 'three';
import { WEAPONS, FITTINGS, heatColor, runeById } from './data.js';
import { buildBlade, buildTang, lathe, extrude, torus, transform } from './geometry.js';
import { TW, TH, makeLayers, bakeHamon, composite, placeMask, runeMask } from './bake.js';

export function toGeometry(m, geo) {
  geo = geo || new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(m.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(m.uvs, 2));
  geo.setIndex(m.indices);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

function dataTex(w, h, data, srgb) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const metalMats = new Map();
export function metalMat(col, rough = 0.35, metal = 1, opts = {}) {
  const key = col.join(',') + rough + metal + JSON.stringify(opts);
  if (metalMats.has(key)) return metalMats.get(key);
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(col[0], col[1], col[2]), roughness: rough, metalness: metal, ...opts });
  metalMats.set(key, m);
  return m;
}

// 缠绳贴图（菱形交叉缠法）
const cordCache = new Map();
function cordTexture(base, cord, skin) {
  const key = base.join() + cord.join() + skin;
  if (cordCache.has(key)) return cordCache.get(key);
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  const css = (a, k = 1) => `rgb(${a.map((x) => Math.round(Math.pow(Math.min(1, x * k), 1 / 2.2) * 255)).join(',')})`;
  g.fillStyle = css(base); g.fillRect(0, 0, 128, 256);
  if (skin) {
    // 鲛皮：细密白色颗粒
    for (let i = 0; i < 2200; i++) { g.fillStyle = css(base, 0.7 + Math.random() * 0.5); const r = 1 + Math.random() * 2.2; g.beginPath(); g.arc(Math.random() * 128, Math.random() * 256, r, 0, 7); g.fill(); }
  }
  // 交叉缠绳：每个菱形窗口露出底
  const rows = 8, wcol = 128;
  for (let r = 0; r < rows; r++) {
    const y = r * 32;
    for (const dir of [1, -1]) {
      g.save();
      g.translate(64, y + 16);
      g.rotate(dir * 0.62);
      const grd = g.createLinearGradient(0, -7, 0, 7);
      grd.addColorStop(0, css(cord, 0.45)); grd.addColorStop(0.5, css(cord, 1.15)); grd.addColorStop(1, css(cord, 0.45));
      g.fillStyle = grd;
      g.fillRect(-wcol, -7, wcol * 2, 14);
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
      for (let k = -wcol; k < wcol; k += 4) { g.beginPath(); g.moveTo(k, -7); g.lineTo(k + 3, 7); g.stroke(); }
      g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  cordCache.set(key, t);
  return t;
}

export class Weapon {
  constructor(b, { fit = null, withTang = true } = {}) {
    this.b = b;
    this.bp = WEAPONS[b.weapon];
    this.group = new THREE.Group();
    this.bladeGroup = new THREE.Group();
    this.group.add(this.bladeGroup);
    this.albedo = new Uint8Array(TW * TH * 4);
    this.orm = new Uint8Array(TW * TH * 4);
    this.mapTex = dataTex(TW, TH, this.albedo, true);
    this.ormTex = dataTex(TW, TH, this.orm, false);
    // 炽热：沿长 N 站的发光色（半浮点，可 > 1）
    this.heatData = new Uint16Array(4 * b.N * 4);
    this.heatTex = new THREE.DataTexture(this.heatData, 4, b.N, THREE.RGBAFormat, THREE.HalfFloatType);
    this.heatTex.magFilter = this.heatTex.minFilter = THREE.LinearFilter;
    this.heatTex.needsUpdate = true;
    this.mat = new THREE.MeshStandardMaterial({
      map: this.mapTex, roughnessMap: this.ormTex, metalnessMap: this.ormTex,
      roughness: 1, metalness: 1, emissive: 0xffffff, emissiveMap: this.heatTex, emissiveIntensity: 1, envMapIntensity: 1,
    });
    this.blade = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.blade.castShadow = false;
    this.bladeGroup.add(this.blade);
    if (withTang) {
      this.tangMat = new THREE.MeshStandardMaterial({ color: 0x1a1714, roughness: 0.75, metalness: 0.6, emissive: 0x000000 });
      this.tang = new THREE.Mesh(toGeometry(buildTang(b)), this.tangMat);
      this.bladeGroup.add(this.tang);
    }
    this.fitGroup = new THREE.Group();
    this.group.add(this.fitGroup);
    this.layers = null;
    this.surface = { finish: 0, scaleDark: 1 };
    this.geomOpts = { trim: 0, sharpen: 0 };
    this.layers = makeLayers(b);
    this.refreshSurface();
    this.rebuild();
    this.setHeat(null);
    if (fit) this.setFittings(fit);
  }

  /** 由坯料重建剑身网格 */
  rebuild(opts) {
    if (opts) Object.assign(this.geomOpts, opts);
    const m = buildBlade(this.b, this.geomOpts);
    this.mesh = m;
    const g = this.blade.geometry;
    toGeometry(m, g);
    g.attributes.position.needsUpdate = true;
    return m;
  }

  /** 锻完 / 淬火后：按最终折叠数重做图层，刃纹按覆土线烘 */
  rebake() {
    this.layers = makeLayers(this.b);
    bakeHamon(this.b, this.layers);
    this.refreshSurface();
  }

  setSurface(st, r0 = 0, r1 = TH) {
    Object.assign(this.surface, st);
    this.refreshSurface(r0, r1);
  }
  refreshSurface(r0 = 0, r1 = TH) {
    composite(this.layers, this.surface, this.albedo, this.orm, r0, r1);
    this.mapTex.needsUpdate = true;
    this.ormTex.needsUpdate = true;
  }

  /** 温度数组 → 发光贴图；null = 冷 */
  setHeat(T, gain = 1) {
    const c = [0, 0, 0];
    const H = THREE.DataUtils.toHalfFloat;
    let max = 0;
    for (let i = 0; i < this.b.N; i++) {
      if (T) heatColor(T[i], c); else c[0] = c[1] = c[2] = 0;
      max = Math.max(max, c[0]);
      for (let x = 0; x < 4; x++) {
        const o = (i * 4 + x) * 4;
        // 刃口（贴图两侧）稍暗：边缘降温快
        const k = x === 0 || x === 3 ? 0.82 : 1;
        this.heatData[o] = H(c[0] * k * gain); this.heatData[o + 1] = H(c[1] * k * gain); this.heatData[o + 2] = H(c[2] * k * gain); this.heatData[o + 3] = H(1);
      }
    }
    this.heatTex.needsUpdate = true;
    this.mat.emissiveMap = this.heatTex;
    this.mat.emissive.setRGB(1, 1, 1);
    if (this.tangMat) {
      if (T) { heatColor(T[0] - 120, c); this.tangMat.emissive.setRGB(c[0] * 0.5 * gain, c[1] * 0.5 * gain, c[2] * 0.5 * gain); } else this.tangMat.emissive.setRGB(0, 0, 0);
    }
    return max;
  }

  /** 灵纹：刻线（错银）。intensity > 0 才发光 —— 只有神兵的灵纹会亮（器灵醒了），其余只是刻在钢上的纹 */
  setRune(runeId, progress = 1, intensity = 2.2) {
    const rn = runeById(runeId);
    this.runeLit = !!rn.col && intensity > 0;
    if (!rn.col) { this.mat.emissiveMap = null; this.mat.emissive.setRGB(0, 0, 0); this.mat.needsUpdate = true; this.surface.rune = null; this.refreshSurface(); return; }
    const mask = runeMask(rn.path, progress);
    const data = new Uint8Array(TW * TH * 4);
    for (let i = 0; i < TW * TH; i++) { const v = mask[i]; data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255; }
    if (!this.runeTex) this.runeTex = dataTex(TW, TH, data, false); else { this.runeTex.image.data.set(data); this.runeTex.needsUpdate = true; }
    this.mat.emissiveMap = this.runeTex;
    this.mat.emissive.setRGB(rn.col[0] * intensity, rn.col[1] * intensity, rn.col[2] * intensity);
    this.mat.needsUpdate = true;
    this.surface.rune = mask;
    this.refreshSurface();
  }
  runeGlow(k) {
    const rn = runeById(this.fit && this.fit.rune);
    if (!rn.col || !this.runeLit || this.mat.emissiveMap !== this.runeTex) return;
    this.mat.emissive.setRGB(rn.col[0] * k, rn.col[1] * k, rn.col[2] * k);
  }

  /** 错金铭文（两字，竖排，剑根附近） */
  setInscription(text) {
    if (!text) { this.surface.inscription = null; this.refreshSurface(); return; }
    const w = 64, h = 160;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '600 56px "CGP Serif", "Noto Serif SC", "Songti SC", "SimSun", serif';
    const chars = [...text].slice(0, 2);
    chars.forEach((ch, i) => g.fillText(ch, w / 2, h * (0.27 + 0.48 * i)));
    const img = g.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) gray[i] = img[i * 4];
    const spine = this.bp.section === 'spine';
    this.surface.inscription = placeMask(gray, w, h, 0.05, 0.17, spine ? 0.08 : 0.34, spine ? 0.38 : 0.66);
    this.refreshSurface();
  }

  // -------------------------------------------------------------------------
  // 装具
  // -------------------------------------------------------------------------
  setFittings(fit) {
    this.fit = { ...fit };
    for (const c of [...this.fitGroup.children]) { this.fitGroup.remove(c); c.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
    const bp = this.bp, dao = bp.section === 'spine';
    const F = FITTINGS;
    const gd = F.guard.find((x) => x.id === fit.guard) || F.guard[0];
    const gr = F.grip.find((x) => x.id === fit.grip) || F.grip[0];
    const pm = F.pommel.find((x) => x.id === fit.pommel) || F.pommel[0];
    const ts = F.tassel.find((x) => x.id === fit.tassel) || F.tassel[0];
    const partMat = (p) => p.jade
      ? new THREE.MeshStandardMaterial({ color: new THREE.Color(...p.col), roughness: p.rough, metalness: 0, emissive: new THREE.Color(...p.col).multiplyScalar(0.08) })
      : metalMat(p.col, p.rough, p.metal);
    const cx = -(this.b.curve[0] || 0) + (dao ? -0.15 : 0);
    // 格（护手）
    let gH = 2.0;
    if (dao) {
      const disc = lathe([[0, 0.35], [3.2, 0.35], [3.5, 0.15], [3.5, -0.15], [3.2, -0.35], [0, -0.35]], 40, { hard: true, scaleZ: 0.72 });
      transform(disc, { x: cx, y: -0.4 });
      const m = new THREE.Mesh(toGeometry(disc), partMat(gd));
      this.fitGroup.add(m);
      if (gd.shape !== 'plain') {
        const ring = new THREE.Mesh(toGeometry(torus(3.05, 0.16, 40, 8)), partMat(gd));
        ring.rotation.x = Math.PI / 2;
        const holder = new THREE.Group();
        holder.position.set(cx, -0.4, 0);
        holder.scale.set(1, 1, 0.72);
        holder.add(ring);
        this.fitGroup.add(holder);
      }
      gH = 0.8;
    } else {
      let shape;
      if (gd.shape === 'beast') shape = [[-3.9, -0.9], [-3.3, -0.2], [-1.2, 0.05], [0, 0.35], [1.2, 0.05], [3.3, -0.2], [3.9, -0.9], [3.2, -1.6], [1.2, -2.0], [0, -2.25], [-1.2, -2.0], [-3.2, -1.6]];
      else if (gd.shape === 'cloud') shape = [[-3.7, -0.3], [-3.1, 0.05], [-1.4, 0.05], [0, 0.2], [1.4, 0.05], [3.1, 0.05], [3.7, -0.3], [3.8, -1.0], [3.3, -1.6], [2.6, -1.4], [1.3, -1.9], [0, -2.1], [-1.3, -1.9], [-2.6, -1.4], [-3.3, -1.6], [-3.8, -1.0]];
      else shape = [[-3.2, -0.2], [-2.8, 0.05], [2.8, 0.05], [3.2, -0.2], [3.2, -1.6], [2.8, -1.9], [-2.8, -1.9], [-3.2, -1.6]];
      // 上面按顺时针写的，挤出要逆时针
      const ex = extrude(shape.slice().reverse(), gd.shape === 'beast' ? 2.6 : 2.2, gd.shape === 'beast' ? 0.55 : 0.3);
      transform(ex, { x: cx, y: 0 });
      this.fitGroup.add(new THREE.Mesh(toGeometry(ex), partMat(gd)));
      gH = 2.0;
    }
    // 柄（椭圆截面，微收腰）
    const L = bp.grip;
    const prof = [];
    for (let i = 0; i <= 10; i++) {
      const f = i / 10;
      const r = (dao ? 1.35 : 1.3) * (1 - 0.08 * Math.sin(f * Math.PI)) * (1 + 0.05 * f);
      prof.push([r, -gH - f * L]);
    }
    const grip = lathe([[0, -gH], ...prof, [0, -gH - L]], 28, { scaleZ: 0.78 });
    transform(grip, { x: cx });
    const tex = cordTexture(gr.col, gr.cord, !!gr.skin);
    tex.repeat.set(3, L / 8);
    this.fitGroup.add(new THREE.Mesh(toGeometry(grip), new THREE.MeshStandardMaterial({ map: tex, roughness: gr.skin ? 0.55 : 0.7, metalness: 0 })));
    // 柄箍
    for (const yy of [-gH - 0.25, -gH - L + 0.25]) {
      const band = lathe([[0, 0.3], [1.45, 0.3], [1.5, 0], [1.45, -0.3], [0, -0.3]], 28, { hard: false, scaleZ: 0.8 });
      transform(band, { x: cx, y: yy });
      this.fitGroup.add(new THREE.Mesh(toGeometry(band), partMat(gd.jade ? pm : gd)));
    }
    // 首
    const yP = -gH - L;
    let tasselAnchor;
    if (dao) {
      const ring = torus(2.1, 0.42, 40, 12);
      transform(ring, { x: cx, y: yP - 2.3 });
      this.fitGroup.add(new THREE.Mesh(toGeometry(ring), partMat(pm)));
      tasselAnchor = new THREE.Vector3(cx, yP - 4.3, 0);
    } else {
      const head = lathe([[0, 0], [1.5, 0], [2.1, -0.3], [2.25, -0.75], [2.05, -1.15], [1.2, -1.45], [0, -1.5]], 36, { scaleZ: 0.82 });
      transform(head, { x: cx, y: yP });
      this.fitGroup.add(new THREE.Mesh(toGeometry(head), partMat(pm)));
      tasselAnchor = new THREE.Vector3(cx, yP - 1.5, 0);
    }
    // 穗
    this.tassel = null;
    if (ts.col) {
      const tg = new THREE.Group();
      tg.position.copy(tasselAnchor);
      const silk = new THREE.MeshStandardMaterial({ color: new THREE.Color(...ts.col), roughness: 0.55, metalness: 0 });
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12), silk);
      knot.position.y = -1.6; knot.scale.set(1, 1.25, 1);
      tg.add(knot);
      const cordG = new THREE.CylinderGeometry(0.09, 0.09, 1.6, 6);
      const cord = new THREE.Mesh(cordG, silk); cord.position.y = -0.8; tg.add(cord);
      const strands = new THREE.Group();
      strands.position.y = -2.4;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const len = 9 + Math.random() * 1.5;
        const s = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.04, len, 4), silk);
        s.position.set(Math.cos(a) * 0.45, -len / 2, Math.sin(a) * 0.45);
        s.rotation.z = Math.cos(a) * 0.05; s.rotation.x = Math.sin(a) * 0.05;
        strands.add(s);
      }
      tg.add(strands);
      this.fitGroup.add(tg);
      this.tassel = tg;
    }
    this.hiltLength = gH + L + (dao ? 4.5 : 1.5);
  }

  /** 剑鞘（独立对象，亮剑时用） */
  makeScabbard(fit) {
    const F = FITTINGS.scabbard.find((x) => x.id === fit.scabbard) || FITTINGS.scabbard[0];
    const bp = this.bp;
    const rows = 48, pos = [], nor = [], uv = [], idx = [];
    const ring = 18;
    const len = bp.L + 2;
    for (let r = 0; r <= rows; r++) {
      const s = r / rows;
      const w = Math.max(0.9, bp.W(Math.min(0.97, s)) + 0.9) * (s > 0.96 ? 1 - (s - 0.96) * 6 : 1);
      const th = 1.0 + 0.8 * (1 - s * 0.4);
      const c = -bp.C(s);
      for (let k = 0; k <= ring; k++) {
        const a = (k / ring) * Math.PI * 2;
        const x = c + Math.cos(a) * w / 2, z = Math.sin(a) * th / 2;
        pos.push(x, s * len, z);
        const nx = Math.cos(a) / (w / 2), nz = Math.sin(a) / (th / 2), l = Math.hypot(nx, nz);
        nor.push(nx / l, 0, nz / l);
        uv.push(k / ring, s * 6);
      }
    }
    for (let r = 0; r < rows; r++) for (let k = 0; k < ring; k++) {
      const a = r * (ring + 1) + k, b2 = a + 1, c = a + ring + 1, d = c + 1;
      idx.push(a, c, b2, b2, c, d);
    }
    const g = new THREE.Group();
    let tex = null;
    if (F.skin) tex = cordTexture(F.col, F.col, true);
    const body = new THREE.Mesh(toGeometry({ positions: pos, normals: nor, uvs: uv, indices: idx }), new THREE.MeshStandardMaterial({ color: tex ? 0xffffff : new THREE.Color(...F.col), map: tex, roughness: F.rough, metalness: 0 }));
    g.add(body);
    const mm = metalMat(F.metalCol, 0.3, 1);
    for (const [s0, h] of [[0, 3.2], [0.32, 1.4], [0.92, 5.5]]) {
      const yy = s0 * len;
      const w = bp.W(Math.min(0.97, s0 + 0.01)) + 1.15;
      const band = lathe([[0, h], [w / 2, h], [w / 2 + 0.08, h / 2], [w / 2, 0], [0, 0]], 24, { scaleZ: 0.42 });
      transform(band, { x: -bp.C(s0), y: yy });
      g.add(new THREE.Mesh(toGeometry(band), mm));
    }
    return g;
  }

  update(dt, t) {
    if (this.tassel) {
      this.tassel.rotation.z = Math.sin(t * 1.3) * 0.05;
      this.tassel.rotation.x = Math.sin(t * 0.9 + 1) * 0.04;
    }
  }

  dispose() {
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.mapTex.dispose(); this.ormTex.dispose(); this.heatTex.dispose();
    if (this.runeTex) this.runeTex.dispose();
    this.mat.dispose();
  }
}

/** 成品状态：按坯料里记录的淬火 / 研磨结果和装具，一次性摆成最终样子（兵器架、赏兵、对照用） */
export function finalizeWeapon(w, fit, grade = 0) {
  const b = w.b;
  const po = b.polish || { finish: 2, uniform: 0.7, etched: false, sharpen: 0 };
  const hard = b.quench ? Math.max(0, Math.min(1, (b.quench.hard - 0.45) * 2)) : 0;
  w.layers = makeLayers(b);
  bakeHamon(b, w.layers);
  w.surface = { pp: null, finish: po.finish, uneven: 1 - po.uniform, etch: po.etch == null ? (po.etched ? 1 : 0) : po.etch, sharpen: po.sharpen, hard, clay: false, temper: -1, scaleDark: 1, inscription: null, rune: null };
  w.refreshSurface();
  w.rebuild({ trim: Math.min(1, po.finish), sharpen: po.sharpen });
  w.setHeat(null);
  if (fit) {
    w.setFittings(fit);
    if (fit.inscription) w.setInscription(fit.inscription);
    w.setRune(fit.rune || 'none', 1, grade >= 4 ? 2.2 : 0);
  }
  return w;
}
