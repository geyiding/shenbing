// 环境光（金属全靠反射说话）：
//  studio —— 赏兵用：弧形影棚墙（几道宽而软的明暗）+ 镜头前方一圈竖长灯带（镜面剑身上一条条锐利亮线就是它们）、
//             顶部柔光箱、右后冷色轮廓光、正前方一层弱底光、暖色地面反光
//  forge  —— 作坊用：同上但整体暗，低处一大片炉火橘光
// 移植 UrhoX：把这两个场景离线渲染成立方体贴图交给 Zone（见 docs/UrhoX移植说明.md）。
import * as THREE from 'three';

function softTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 128, 0);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.2, 'rgba(255,255,255,1)');
  grd.addColorStop(0.8, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const g2 = g.createLinearGradient(0, 0, 0, 128);
  g2.addColorStop(0, 'rgba(0,0,0,1)'); g2.addColorStop(0.1, 'rgba(0,0,0,0)'); g2.addColorStop(0.9, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = g2; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function softPanel(w, h, color, intensity, pos, look, tex) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
  );
  m.position.set(...pos);
  m.lookAt(...look);
  return m;
}

// 环境里的"灯"（方向 = 从原点看过去）。同一张表也给神兵星芒计算用（fx/aura.js，glint: true 的那几条）。
// 相机在 +Z 一侧，所以灯带摆在镜头前方一圈。
//   pos 位置  size [宽, 高]  col 颜色  k 强度（线性）
// 亮度红线：k ≤ 4.5。镜面映出来是近乎纯白的锐利亮线，但低于泛光阈值（5）—— 凡兵再亮也只是"反光"，不"发光"。
// 发光（溢光）只留给神兵异象和炽铁。
export const ENV_LIGHTS = [
  // 一圈竖长灯带（方位角 −78° … +85°，间隔 25–30°）：镜面剑身每个斜面都会映出一两条锐利的亮线，
  // 剑一转亮线就在斜面上滑；哑光的剑把它们糊成一片匀灰 —— 镜面与否一眼可辨。
  { id: 's1', pos: [-19.6, 3, 4.2], size: [2.2, 36], col: [1.0, 0.93, 0.84], k: 2.4, glint: true },
  { id: 'key', pos: [-10.6, 3, 17.0], size: [2.8, 38], col: [1.0, 0.95, 0.88], k: 4.5, glint: true },
  { id: 's3', pos: [-2.8, 3, 19.8], size: [1.5, 34], col: [1.0, 0.98, 0.95], k: 3.2, glint: true },
  { id: 's4', pos: [7.5, 3, 18.5], size: [2.4, 36], col: [0.9, 0.95, 1.0], k: 3.8, glint: true },
  { id: 's5', pos: [15.8, 3, 12.3], size: [2.0, 34], col: [1.0, 0.97, 0.93], k: 2.6, glint: true },
  { id: 's6', pos: [19.9, 3, 1.7], size: [2.6, 34], col: [0.85, 0.9, 1.0], k: 2.0, glint: true },
  // 顶部柔光箱
  { id: 'top', pos: [0, 22, 3], size: [14, 10], col: [1.0, 0.95, 0.88], k: 2.0 },
  // 右后冷色轮廓光（刃口、刀背的一线亮边）
  { id: 'rim', pos: [17, 3, -7], size: [2.6, 24], col: [0.78, 0.84, 1.0], k: 3.0, glint: true },
  // 正前方一层很弱的底光：灯带之间的缝是深灰而不是死黑
  { id: 'front', pos: [0, 4, 26], size: [44, 26], col: [1.0, 0.94, 0.88], k: 0.1 },
];

const WALL_MAX = 1.4;
// 两扇糊纸格窗（方位角 / 仰角，度）。窗棂格约 4.6° × 5.2°：镜面剑身一个斜面只映得出约 18° × 26° 的一小片，
// 正好装下三四格 —— 窗棂的细黑线清清楚楚印在剑上，剑一转就在剑身上滑过去。哑光的剑映不出线，只剩一片灰。
const WINDOWS = [
  { a0: -54, a1: 2, e0: -22, e1: 26, k: 1.3 },
  { a0: 14, a1: 64, e0: -22, e1: 26, k: 0.95 },
];
function studioWall(k) {
  const W = 2048, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const th0 = -2.3, th1 = 2.3, Hh = 70, R = 34;
  const BAR = 0.8, FRAME = 1.8;
  for (let x = 0; x < W; x++) {
    const az = (th0 + (th1 - th0) * (x + 0.5) / W) * 180 / Math.PI;
    // 窗外的墙：极暗，带一点宽而软的起伏
    const wallB = 0.03 + 0.05 * Math.pow(0.5 + 0.5 * Math.cos(az * Math.PI / 60), 2);
    for (let y = 0; y < H; y++) {
      const v = 1 - (y + 0.5) / H;                          // 画布 y 向下，几何 v 向上
      const yy = (v - 0.5) * Hh;
      const el = Math.atan2(yy, R) * 180 / Math.PI;
      let b = wallB;
      for (const w of WINDOWS) {
        if (az < w.a0 || az > w.a1 || el < w.e0 || el > w.e1) continue;
        const da = az - w.a0, de = el - w.e0;
        if (da < FRAME || w.a1 - az < FRAME || de < FRAME || w.e1 - el < FRAME) { b = 0.035; break; }
        const ga = (da - FRAME) % 4.6, ge = (de - FRAME) % 5.2;
        if (ga < BAR || ge < BAR) { b = 0.05; break; }
        // 窗纸：中间亮、边上略暗，上方略亮（天光）
        const cx = (az - (w.a0 + w.a1) / 2) / ((w.a1 - w.a0) / 2), cy = (el - (w.e0 + w.e1) / 2) / ((w.e1 - w.e0) / 2);
        b = w.k * (1 - 0.25 * cx * cx) * (0.85 + 0.15 * cy);
        break;
      }
      b *= 1 - Math.min(1, Math.max(0, (Math.abs(yy) / (Hh / 2) - 0.55) / 0.45));
      const o = (y * W + x) * 4;
      const q = Math.round(Math.min(1, b / WALL_MAX) * 255);
      img.data[o] = q; img.data[o + 1] = Math.round(q * 0.96); img.data[o + 2] = Math.round(q * 0.88); img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;                     // 像素值按线性亮度用
  tex.anisotropy = 4;
  const geo = new THREE.CylinderGeometry(R, R, Hh, 192, 1, true, th0, th1 - th0);
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(WALL_MAX * k, WALL_MAX * k, WALL_MAX * k), side: THREE.DoubleSide });
  const m = new THREE.Mesh(geo, mat);
  m.userData.tex = tex;
  return m;
}

export function buildEnv(renderer, kind = 'studio') {
  const scene = new THREE.Scene();
  const tex = softTexture();
  const forge = kind === 'forge';
  const room = new THREE.Color(forge ? 0x1a120d : 0x16130f);
  const roomGeo = new THREE.SphereGeometry(50, 32, 16);
  const cols = [];
  const pos = roomGeo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50;
    const c = room.clone().multiplyScalar(0.5 + 0.55 * Math.max(0, -y) + 0.3 * Math.max(0, y));
    cols.push(c.r, c.g, c.b);
  }
  roomGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  scene.add(new THREE.Mesh(roomGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

  const k = forge ? 0.45 : 1;
  // 弧形墙（方位角 ±132°，画布贴图）：暗墙上开两扇糊纸格窗。镜面剑身上清清楚楚映出窗棂 —— 一眼就是镜子；
  // 哑光的剑把它们糊成一片中灰。窗纸 ≤ 1.4，远低于泛光阈值。
  scene.add(studioWall(k));
  for (const L of ENV_LIGHTS) {
    scene.add(softPanel(L.size[0], L.size[1], new THREE.Color(...L.col), L.k * k, L.pos, [0, L.pos[1] * 0.3, 0], tex));
  }
  // 地面暖反光
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x6b5240).multiplyScalar(0.3), side: THREE.DoubleSide }));
  floor.position.set(0, -12, 0); floor.lookAt(0, 0, 0);
  scene.add(floor);
  if (forge) {
    // 炉火：低处一大片橘红
    scene.add(softPanel(18, 8, 0xff6a1a, 5.5, [6, -6, -14], [0, 0, 0], tex));
    scene.add(softPanel(8, 4, 0xffb060, 6, [4, -4, -15], [0, 0, 0], tex));
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.006, 0.1, 100, { size: 512 });
  pmrem.dispose();
  scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); if (o.userData.tex) o.userData.tex.dispose(); });
  tex.dispose();
  return rt.texture;
}

// 地面接触阴影
let shadowTex = null;
export function makeContactShadow(rx, ry, opacity = 0.6) {
  if (!shadowTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(0,0,0,0.85)');
    grd.addColorStop(0.4, 'rgba(0,0,0,0.5)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.scale.set(rx * 2, ry * 2, 1);
  m.renderOrder = -1;
  return m;
}
