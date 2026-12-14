// 粒子：火星（拉丝线段，加色）、蒸汽 / 烟（精灵池）、光晕。
// UrhoX 对应：火星 = BillboardSet（FC_DIRECTION 拉长）+ Particle 材质；蒸汽 = BillboardSet 半透明。
import * as THREE from 'three';

let softTex = null;
export function softSpriteTexture() {
  if (softTex) return softTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  softTex = new THREE.CanvasTexture(c);
  return softTex;
}

/** 火星：每颗是一小段沿速度方向拉长的线（加色混合，颜色越暗越"灭"） */
export class Sparks {
  constructor(max = 160) {
    this.max = max;
    this.pos = new Float32Array(max * 6);
    this.col = new Float32Array(max * 6);
    this.p = [];
    for (let i = 0; i < max; i++) this.p.push({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, max: 1, r: 1, g: 0.5, b: 0.1, drag: 0.6, grav: 300 });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.obj = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.obj.frustumCulled = false;
    this.obj.renderOrder = 5;
    this.next = 0;
  }
  /** at: Vector3；dir：主方向（单位向量）；n：颗数 */
  emit(at, n, { speed = 120, spread = 1, dir = null, life = 0.7, color = [1, 0.55, 0.12], grav = 260, drag = 0.8, jitter = 0.5 } = {}) {
    for (let k = 0; k < n; k++) {
      const q = this.p[this.next]; this.next = (this.next + 1) % this.max;
      const a = Math.random() * Math.PI * 2, el = Math.random() * spread;
      let dx = Math.cos(a) * Math.sin(el), dz = Math.sin(a) * Math.sin(el), dy = Math.cos(el);
      if (dir) { dx = dir.x + dx * spread; dy = dir.y + dy * spread * 0.4; dz = dir.z + dz * spread; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; }
      const sp = speed * (0.4 + Math.random() * 0.9);
      q.x = at.x + (Math.random() - 0.5) * jitter; q.y = at.y; q.z = at.z + (Math.random() - 0.5) * jitter;
      q.vx = dx * sp; q.vy = dy * sp; q.vz = dz * sp;
      q.max = q.life = life * (0.5 + Math.random() * 0.8);
      q.r = color[0]; q.g = color[1] * (0.7 + Math.random() * 0.5); q.b = color[2];
      q.grav = grav; q.drag = drag;
    }
  }
  update(dt) {
    const P = this.pos, C = this.col;
    for (let i = 0; i < this.max; i++) {
      const q = this.p[i], o = i * 6;
      if (q.life <= 0) { C[o] = C[o + 1] = C[o + 2] = C[o + 3] = C[o + 4] = C[o + 5] = 0; P[o] = P[o + 3] = q.x; P[o + 1] = P[o + 4] = q.y; P[o + 2] = P[o + 5] = q.z; continue; }
      q.life -= dt;
      const dragK = Math.exp(-q.drag * dt);
      q.vx *= dragK; q.vy = q.vy * dragK - q.grav * dt; q.vz *= dragK;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const k = Math.max(0, q.life / q.max);
      const tail = 0.018 + 0.02 * k;
      P[o] = q.x; P[o + 1] = q.y; P[o + 2] = q.z;
      P[o + 3] = q.x - q.vx * tail; P[o + 4] = q.y - q.vy * tail; P[o + 5] = q.z - q.vz * tail;
      const br = k * k * 3;
      C[o] = q.r * br; C[o + 1] = q.g * br * (0.4 + 0.6 * k); C[o + 2] = q.b * br * k;
      C[o + 3] = C[o] * 0.15; C[o + 4] = C[o + 1] * 0.1; C[o + 5] = 0;
    }
    this.obj.geometry.attributes.position.needsUpdate = true;
    this.obj.geometry.attributes.color.needsUpdate = true;
  }
}

/** 精灵池：蒸汽、烟、尘、炉口热浪 */
export class Puffs {
  constructor(max = 40, { additive = false, color = 0xffffff } = {}) {
    this.obj = new THREE.Group();
    this.list = [];
    for (let i = 0; i < max; i++) {
      const m = new THREE.SpriteMaterial({ map: softSpriteTexture(), color, transparent: true, opacity: 0, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: !additive });
      const s = new THREE.Sprite(m);
      s.visible = false;
      this.obj.add(s);
      this.list.push({ s, life: 0, max: 1, vx: 0, vy: 0, vz: 0, s0: 1, s1: 3, a: 0.5 });
    }
    this.next = 0;
  }
  emit(at, n, { speed = 20, up = 30, life = 1.6, size = [2, 8], alpha = 0.5, spread = 1, color = null } = {}) {
    for (let k = 0; k < n; k++) {
      const q = this.list[this.next]; this.next = (this.next + 1) % this.list.length;
      q.s.position.set(at.x + (Math.random() - 0.5) * spread * 2, at.y, at.z + (Math.random() - 0.5) * spread * 2);
      q.vx = (Math.random() - 0.5) * speed; q.vz = (Math.random() - 0.5) * speed; q.vy = up * (0.6 + Math.random() * 0.6);
      q.max = q.life = life * (0.6 + Math.random() * 0.6);
      q.s0 = size[0]; q.s1 = size[1]; q.a = alpha;
      if (color) q.s.material.color.set(color);
      q.s.visible = true;
    }
  }
  update(dt) {
    for (const q of this.list) {
      if (q.life <= 0) { q.s.visible = false; continue; }
      q.life -= dt;
      const k = 1 - Math.max(0, q.life / q.max);
      q.s.position.x += q.vx * dt; q.s.position.y += q.vy * dt; q.s.position.z += q.vz * dt;
      q.vx *= 0.98; q.vz *= 0.98;
      const sc = q.s0 + (q.s1 - q.s0) * Math.sqrt(k);
      q.s.scale.set(sc, sc, 1);
      q.s.material.opacity = q.a * Math.sin(Math.min(1, k * 1.2) * Math.PI) ;
    }
  }
}

/** 加色光晕（假辉光：炽铁、炉口、灵光） */
export function glowSprite(color = 0xff7a2a, size = 10) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softSpriteTexture(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 1 }));
  s.scale.set(size, size, 1);
  return s;
}
