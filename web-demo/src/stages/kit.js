// 各环节共用：场景 / 相机 / 灯光、顶栏、火色尺、提示、飘字、射线。
import * as THREE from 'three';
import { h, steps, fmtMoney } from '../core/ui.js';
import { HEAT } from '../blade/data.js';

export function makeScene(ctx, env = 'studio', fov = 30) {
  const scene = new THREE.Scene();
  scene.environment = ctx.env[env];
  const camera = new THREE.PerspectiveCamera(fov, ctx.w / ctx.h, 1, 4000);
  return { scene, camera };
}

export function lights(scene, { key = 2.2, fill = 0.5, rim = 1.0, amb = 0.12, warm = 1 } = {}) {
  const k = new THREE.DirectionalLight(new THREE.Color(1, 0.94 * warm + (1 - warm), 0.86 * warm + (1 - warm)), key);
  k.position.set(-60, 120, 80);
  scene.add(k);
  const f = new THREE.DirectionalLight(0xffe6cc, fill);
  f.position.set(80, 40, 100);
  scene.add(f);
  const r = new THREE.DirectionalLight(0xc8d8ff, rim);
  r.position.set(60, 60, -120);
  scene.add(r);
  scene.add(new THREE.AmbientLight(0xfff1e0, amb));
  return { key: k, fill: f, rim: r };
}

export function topbar(ctx, step, { right = null } = {}) {
  const bar = h('div', { class: 'topbar' },
    step >= 0 ? steps(step) : h('span'),
    right || h('div', { class: 'money' }, h('b', {}, fmtMoney(ctx.store.state.money)), '文'),
  );
  ctx.ui.append(bar);
  return bar;
}

export function hint(ctx, top) {
  const el = h('div', { class: 'hint', style: top != null ? { top: top + 'px' } : { bottom: '150px' } });
  ctx.ui.append(el);
  let last = '';
  return {
    el,
    set(text, cls = '', sub = '') {
      const key = text + cls + sub;
      if (key === last) return;
      last = key;
      el.className = 'hint ' + cls;
      el.innerHTML = '';
      el.append(text);
      if (sub) el.append(h('small', {}, sub));
    },
  };
}

export function floatWord(ctx, x, y, text, cls = '') {
  const el = h('div', { class: 'floatword ' + cls, style: { left: x + 'px', top: y + 'px' } }, text);
  ctx.ui.append(el);
  setTimeout(() => el.remove(), 950);
}

export function tapMark(ctx, x, y) {
  const el = h('div', { class: 'tapmark', style: { left: x + 'px', top: y + 'px' } });
  ctx.ui.append(el);
  setTimeout(() => el.remove(), 500);
}

/** 世界坐标 → 屏幕像素 */
const _v = new THREE.Vector3();
export function toScreen(ctx, camera, p) {
  _v.copy(p).project(camera);
  return { x: (_v.x * 0.5 + 0.5) * ctx.w, y: (-_v.y * 0.5 + 0.5) * ctx.h, z: _v.z };
}

const ray = new THREE.Raycaster();
const _n = new THREE.Vector2();
export function pick(camera, p, objects) {
  _n.set(p.nx, p.ny);
  ray.setFromCamera(_n, camera);
  return ray.intersectObjects(objects, true)[0] || null;
}
export function rayPlaneY(camera, p, y0) {
  _n.set(p.nx, p.ny);
  ray.setFromCamera(_n, camera);
  const o = ray.ray.origin, d = ray.ray.direction;
  if (Math.abs(d.y) < 1e-6) return null;
  const t = (y0 - o.y) / d.y;
  return new THREE.Vector3(o.x + d.x * t, y0, o.z + d.z * t);
}

/** 火色尺：竖条，标出甜区与当前温度。范围 450~1400℃ */
export function heatGauge(ctx, zone) {
  const T0 = 450, T1 = 1400, H = 250;
  const yOf = (T) => H * (1 - (Math.min(T1, Math.max(T0, T)) - T0) / (T1 - T0));
  const bar = h('div', { class: 'bar' });
  const zoneEl = h('div', { class: 'zone' });
  const mk = h('div', { class: 'mk' });
  const now = h('div', { class: 'now' });
  bar.append(zoneEl, mk);
  const el = h('div', { class: 'gauge' }, bar, now);
  for (const t of [HEAT[2], HEAT[4], HEAT[6], HEAT[8]]) el.append(h('div', { class: 'lb', style: { top: yOf(t.t) + 'px' } }, t.name));
  ctx.ui.append(el);
  const g = {
    el,
    setZone(z) {
      if (!z) { zoneEl.style.display = 'none'; return; }
      zoneEl.style.display = '';
      zoneEl.style.top = yOf(z[1]) + 'px';
      zoneEl.style.height = (yOf(z[0]) - yOf(z[1])) + 'px';
    },
    set(T, name) {
      mk.style.top = yOf(T) + 'px';
      now.style.top = yOf(T) + 'px';
      now.textContent = name || '';
    },
  };
  g.setZone(zone);
  return g;
}

export function meter(label, right = '') {
  const fill = h('div', { class: 'fill', style: { width: '0%' } });
  const r = h('span', {}, right);
  const el = h('div', { class: 'meter' }, h('div', { class: 'lab2' }, h('span', {}, label), r), h('div', { class: 'bar2' }, fill));
  return { el, set(v, txt, warn) { fill.style.width = Math.round(Math.max(0, Math.min(1, v)) * 100) + '%'; if (txt != null) r.textContent = txt; fill.classList.toggle('warn', !!warn); } };
}

export function caption(ctx, text, sub = '') {
  const el = h('div', { class: 'caption' }, text, sub ? h('small', {}, sub) : null);
  ctx.ui.append(el);
  requestAnimationFrame(() => el.classList.add('on'));
  return { el, hide() { el.classList.remove('on'); setTimeout(() => el.remove(), 450); } };
}

/** 摆相机：看向 target，仰角 elev（弧度），方位 az（弧度，0 = 从 +Z 看），距离 d */
export function placeCamera(camera, target, d, elev, az = 0) {
  camera.position.set(target.x + d * Math.cos(elev) * Math.sin(az), target.y + d * Math.sin(elev), target.z + d * Math.cos(elev) * Math.cos(az));
  camera.lookAt(target);
}
export function distFor(visH, fov) { return visH / 2 / Math.tan((fov * Math.PI) / 360); }
