// 作坊道具：长砧、锤、火钳、炉、风箱、水缸、磨石、兵器架。全部程序化生成（UrhoX 侧用同样的盒子 / 车削体搭）。
import * as THREE from 'three';
import { glowSprite } from './particles.js';
import { rng } from '../blade/noise.js';

const cache = new Map();
function canvasTex(key, w, h, draw, repeat = [1, 1], srgb = true) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

export function woodTex() {
  return canvasTex('wood', 256, 256, (g, w, h) => {
    g.fillStyle = '#3d2618'; g.fillRect(0, 0, w, h);
    const R = rng(7);
    for (let i = 0; i < 90; i++) {
      const x = R() * w, a = 0.05 + R() * 0.12;
      g.strokeStyle = `rgba(${R() > 0.5 ? '20,10,5' : '110,70,40'},${a})`;
      g.lineWidth = 1 + R() * 3;
      g.beginPath(); g.moveTo(x, 0);
      for (let y = 0; y <= h; y += 16) g.lineTo(x + Math.sin(y * 0.03 + i) * 4, y);
      g.stroke();
    }
  });
}
function noiseTex(key, base, var_, scale = 1) {
  return canvasTex(key, 128, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const R = rng(key.length * 13);
    for (let i = 0; i < 1400 * scale; i++) {
      const v = (R() - 0.5) * var_;
      g.fillStyle = v > 0 ? `rgba(255,240,220,${v})` : `rgba(0,0,0,${-v})`;
      const r = 0.5 + R() * 2.5;
      g.fillRect(R() * w, R() * h, r, r);
    }
  });
}

export const MAT = {
  iron: () => new THREE.MeshStandardMaterial({ color: 0x2b2826, roughness: 0.42, metalness: 0.85, map: noiseTex('ironN', '#8a8580', 0.35) }),
  ironDark: () => new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 0.6, metalness: 0.7 }),
  wood: () => new THREE.MeshStandardMaterial({ color: 0xb08a6a, roughness: 0.78, metalness: 0, map: woodTex() }),
  stone: () => new THREE.MeshStandardMaterial({ color: 0x6a5a4c, roughness: 0.95, metalness: 0, map: noiseTex('stoneN', '#9a8a7a', 0.5, 2) }),
  clay: () => new THREE.MeshStandardMaterial({ color: 0x6a4a36, roughness: 0.95, metalness: 0, map: noiseTex('clayN', '#a08068', 0.45, 2) }),
};

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

/** 长砧：铁砧面（顶面在 y=0）+ 木墩。沿 Z 方向长 */
export function anvil(len = 86) {
  const g = new THREE.Group();
  const iron = MAT.iron();
  const top = box(13, 5, len, iron, 0, -2.5, 0);
  g.add(top);
  // 砧面磨亮
  const face = new THREE.Mesh(new THREE.PlaneGeometry(12, len - 1), new THREE.MeshStandardMaterial({ color: 0x6d6a66, roughness: 0.28, metalness: 0.95, map: noiseTex('anvilFace', '#bbb6ae', 0.25) }));
  face.rotation.x = -Math.PI / 2; face.position.y = 0.01;
  g.add(face);
  const wood = MAT.wood();
  g.add(box(20, 26, len * 0.9, wood, 0, -18, 0));
  for (const z of [-len * 0.3, len * 0.3]) g.add(box(20.6, 2, 3, MAT.ironDark(), 0, -10, z));
  return g;
}

/** 锤：锤头在原点，锤柄沿 +X 伸出（挥锤时绕柄端旋转） */
export function hammer(big = true) {
  const g = new THREE.Group();
  const s = big ? 1 : 0.68;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(2.4 * s, 2.6 * s, 11 * s, 16), MAT.iron());
  head.rotation.x = Math.PI / 2;
  g.add(head);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.9 * s, 1.1 * s, 46 * s, 10), MAT.wood());
  handle.rotation.z = Math.PI / 2;
  handle.position.x = 23 * s;
  g.add(handle);
  g.userData.len = 46 * s;
  return g;
}

/** 火钳：钳口在原点，钳柄沿 −Z */
export function tongs() {
  const g = new THREE.Group();
  const m = MAT.ironDark();
  for (const sx of [-1, 1]) {
    const arm = box(0.7, 0.7, 42, m, sx * 1.3, 0, -21);
    arm.rotation.y = sx * 0.03;
    g.add(arm);
    g.add(box(0.8, 1.4, 6, m, sx * 0.55, 0, 1.5));
  }
  return g;
}

/** 炉：砖砌炉膛，炉口朝 +Z。返回 { group, coals, light, glow, mouth } */
export function furnace() {
  const g = new THREE.Group();
  const clay = MAT.clay();
  // 炉体：截顶的方台 + 拱形炉口
  const body = new THREE.Mesh(new THREE.CylinderGeometry(34, 42, 40, 8, 1), clay);
  body.rotation.y = Math.PI / 8;
  body.position.y = -20;
  g.add(body);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(24, 4, 8, 24), clay);
  lip.rotation.x = Math.PI / 2; lip.position.y = 0;
  g.add(lip);
  // 炭床
  const coals = new THREE.Group();
  const R = rng(5);
  const coalMats = [];
  for (let i = 0; i < 4; i++) coalMats.push(new THREE.MeshStandardMaterial({ color: 0x111010, roughness: 0.9, metalness: 0, emissive: new THREE.Color(1, 0.3, 0.05), emissiveIntensity: 0.6 + i * 0.4 }));
  for (let i = 0; i < 90; i++) {
    const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 21;
    const c = new THREE.Mesh(new THREE.DodecahedronGeometry(2 + R() * 2.4, 0), coalMats[(R() * 4) | 0]);
    c.position.set(Math.cos(a) * r, -3 + R() * 3 - r * 0.05, Math.sin(a) * r);
    c.rotation.set(R() * 3, R() * 3, R() * 3);
    coals.add(c);
  }
  g.add(coals);
  const light = new THREE.PointLight(0xff7a30, 0, 160, 1.6);
  light.position.set(0, 30, 6);
  g.add(light);
  const glow = glowSprite(0xff6a20, 70);
  glow.position.set(0, 6, 0);
  g.add(glow);
  return { group: g, coals, coalMats, light, glow };
}

/** 木风箱（推拉式）：箱体 + 拉杆。pump(k) k∈[0,1] 拉杆位置 */
export function bellows() {
  const g = new THREE.Group();
  const wood = MAT.wood();
  g.add(box(18, 22, 52, wood, 0, 11, 0));
  const rod = new THREE.Group();
  const r1 = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 30, 8), MAT.ironDark());
  r1.rotation.x = Math.PI / 2; r1.position.set(0, 0, 15);
  rod.add(r1);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 16, 8), wood);
  handle.rotation.z = Math.PI / 2; handle.position.set(0, 0, 30);
  rod.add(handle);
  rod.position.set(0, 14, 26);
  g.add(rod);
  g.userData.rod = rod;
  return g;
}

/** 水缸（淬火）：缸口在 y=0，水面略低 */
export function vat(kind = 'water') {
  const g = new THREE.Group();
  const pts = [];
  for (let i = 0; i <= 12; i++) { const f = i / 12; pts.push(new THREE.Vector2(26 + 8 * Math.sin(f * Math.PI) - 6 * f, -f * 46)); }
  const shell = new THREE.Mesh(new THREE.LatheGeometry(pts.reverse(), 40), new THREE.MeshStandardMaterial({ color: 0x2a201a, roughness: 0.35, metalness: 0, side: THREE.DoubleSide, map: noiseTex('vatN', '#6a5a4a', 0.3) }));
  g.add(shell);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(26, 1.6, 10, 40), shell.material);
  rim.rotation.x = Math.PI / 2;
  g.add(rim);
  const water = new THREE.Mesh(new THREE.CircleGeometry(25.5, 48), new THREE.MeshStandardMaterial({
    color: kind === 'oil' ? 0x2a1a06 : kind === 'spring' ? 0x0a1a24 : 0x0a1012, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.72, depthWrite: false,
  }));
  water.rotation.x = -Math.PI / 2; water.position.y = -3;
  g.add(water);
  g.userData.water = water;
  return g;
}

/** 磨石：长方石块（研磨用），中心在原点，长边沿 X */
export function whetstone(col = 0x6b5d50) {
  const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.92, metalness: 0, map: noiseTex('whet' + col, '#b0a090', 0.4, 2) });
  const g = new THREE.Group();
  g.add(box(16, 3.2, 5.5, m));
  return g;
}

/** 兵器架：横梁 + 竖向插槽，n 个位置，间距 gap（X 方向），兵器立放剑尖朝上 */
export function rack(n = 6, gap = 9, height = 104) {
  const g = new THREE.Group();
  const wood = MAT.wood();
  const W = n * gap + 8;
  g.add(box(W, 5, 14, wood, 0, 2.5, 0));                  // 底座
  g.add(box(W, 3, 4, wood, 0, 40, -4));                    // 中梁（靠背）
  g.add(box(W, 3, 4, wood, 0, height - 6, -4));            // 顶梁
  for (const x of [-W / 2 + 2, W / 2 - 2]) g.add(box(4, height, 4, wood, x, height / 2, -4));
  const dark = MAT.ironDark();
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * gap;
    g.add(box(4.4, 1.2, 3.2, dark, x, 5.6, 1));            // 托座
  }
  return g;
}
