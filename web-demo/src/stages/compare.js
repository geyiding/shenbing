// 品相对照（美术基准台）：
//   剑 / 刀 —— 同一把坯，凡铁 → 神兵五档并排。遮住印章也应能一眼排出高下：
//             凡铁 乌黑起皮、歪；良兵 灰白哑光；利器 磨亮显纹；宝器 镜面（只反光不发光，灯带在剑身上映成锐利亮线）；
//             神兵 镜面 + 异象（唯一会发光、脱离现实的一档）
//   神兵谱 —— 六种神兵异象并排：剑气 / 煞气 / 寒气 / 星辉 / 雷霆 / 炎煞
import * as THREE from 'three';
import { h } from '../core/ui.js';
import { makeScene, lights, toScreen, distFor, placeCamera, pick } from './kit.js';
import { Weapon, finalizeWeapon } from '../blade/weapon.js';
import { makePreset, PRESET_FIT } from '../blade/presets.js';
import { GRADES, auraById } from '../blade/data.js';
import { auraFor } from '../blade/quality.js';
import { Radiance } from '../fx/aura.js';
import { makeContactShadow } from '../env.js';

const S = {};
const GAP = 10;

// 神兵谱：每种异象一把（兵器 / 钢 / 结构 / 灵纹）
const SHOWCASE = [
  { aura: 'jianqi', weapon: 'jian', steel: 'guan', struct: 'huawen', rune: 'none', fit: { guard: 'gold', grip: 'ray', pommel: 'jade', tassel: 'gold', inscription: '白虹' } },
  { aura: 'sha', weapon: 'dao', steel: 'bin', struct: 'bailian', rune: 'none', fit: { guard: 'iron', grip: 'black', pommel: 'iron', tassel: 'red', inscription: '饮血' } },
  { aura: 'frost', weapon: 'jian', steel: 'han', struct: 'bailian', rune: 'frost', fit: { guard: 'jade', grip: 'ray', pommel: 'jade', tassel: 'indigo', inscription: '北冥' } },
  { aura: 'star', weapon: 'jian', steel: 'yun', struct: 'huawen', rune: 'none', fit: { guard: 'jade', grip: 'teal', pommel: 'jade', tassel: 'indigo', inscription: '星垂' } },
  { aura: 'thunder', weapon: 'dao', steel: 'yun', struct: 'bailian', rune: 'thunder', fit: { guard: 'bronze', grip: 'black', pommel: 'bronze', tassel: 'indigo', inscription: '惊蛰' } },
  { aura: 'fire', weapon: 'dao', steel: 'guan', struct: 'huawen', rune: 'fire', fit: { guard: 'gold', grip: 'red', pommel: 'bronze', tassel: 'red', inscription: '焚天' } },
];

function clear() {
  for (const it of S.items || []) { it.rad.dispose(); S.scene.remove(it.w.group); it.w.dispose(); }
  S.items = [];
  for (const el of S.labels || []) el.remove();
  S.labels = [];
}

function add(b, fit, grade, label, low) {
  const w = new Weapon(b);
  finalizeWeapon(w, fit, grade);
  const i = S.items.length;
  w.group.position.set(0, 36, 0);
  S.scene.add(w.group);
  // 只有神兵挂异象（发光、星芒、剑光）；宝器及以下只靠镜面反光
  const aura = auraFor(b, fit, grade);
  const rad = new Radiance(w, { scene: S.scene, shine: aura ? 1 : 0, aura, power: 1 });
  const el = h('div', { class: 'cmp-label' }, h('span', { class: 's' + (low ? ' low' : '') }, label));
  S.ctx.ui.append(el);
  S.labels.push(el);
  S.items.push({ w, rad, i });
}

function build() {
  clear();
  if (S.mode === 'aura') {
    SHOWCASE.forEach((c, i) => {
      const b = makePreset({ weapon: c.weapon, steel: c.steel, struct: c.struct, folds: 9, grade: 4, seed: 21 + i * 7, hamon: i % 2 ? 'wild' : 'wave' });
      add(b, { ...PRESET_FIT[4], ...c.fit, rune: c.rune, aura: c.aura, scabbard: 'ray' }, 4, auraById(c.aura).name);
    });
  } else {
    const dao = S.mode === 'dao';
    for (let g = 0; g < 5; g++) {
      const steel = ['chao', 'guan', 'guan', 'bin', dao ? 'bin' : 'han'][g];
      const struct = ['mono', 'mono', 'bailian', 'bailian', dao ? 'bailian' : 'huawen'][g];
      const b = makePreset({ weapon: S.mode, steel, struct, folds: [0, 0, 5, 9, 9][g], grade: g, seed: 11, hamon: g >= 2 ? 'wave' : 'straight' });
      const fit = { ...PRESET_FIT[g], inscription: g >= 3 ? (dao ? '断岳' : '秋水') : '' };
      if (dao && g === 4) fit.rune = 'none';          // 刀的神兵：无灵纹 → 本性"煞气"
      add(b, fit, g, GRADES[g].name, GRADES[g].low);
    }
  }
  const n = S.items.length;
  S.items.forEach((it) => { it.x = (it.i - (n - 1) / 2) * GAP; it.w.group.position.x = it.x; });
  S.place();
}

export default {
  async enter(ctx) {
    ctx.bg.className = 'bg-studio';
    const { scene, camera } = makeScene(ctx, 'studio', 26);
    S.scene = scene; S.camera = camera; S.ctx = ctx;
    lights(scene, { key: 1.6, fill: 0.4, rim: 0.9, amb: 0.08 });
    const m = ctx.q.get('w');
    S.mode = m === 'dao' ? 'dao' : m === 'aura' ? 'aura' : 'jian';
    S.blind = false;
    S.place = () => this.place();
    const floor = makeContactShadow(34, 6, 0.5); floor.position.y = 0.1; scene.add(floor);
    const tabs = h('div', { class: 'chips', style: { position: 'absolute', left: '0', right: '0', top: '58px' } });
    const chip = (label, fn) => { const c = h('span', { class: 'chip', onclick: () => { fn(); refresh(); } }, label); tabs.append(c); return c; };
    const cj = chip('剑', () => { S.mode = 'jian'; S.focus = -1; build(); });
    const cd = chip('刀', () => { S.mode = 'dao'; S.focus = -1; build(); });
    const ca = chip('神兵谱', () => { S.mode = 'aura'; S.focus = -1; build(); });
    const cb = chip('盲看', () => { S.blind = !S.blind; });
    S.lore = h('div', { class: 'lore', style: { position: 'absolute', left: '0', right: '0', top: '100px' } });
    const refresh = () => {
      cj.classList.toggle('on', S.mode === 'jian'); cd.classList.toggle('on', S.mode === 'dao'); ca.classList.toggle('on', S.mode === 'aura'); cb.classList.toggle('on', S.blind);
      S.lore.textContent = S.mode === 'aura'
        ? '神兵出炉，器灵初醒，各有异象。灵纹定其性，钢材定其骨。'
        : '同一把坯：凡铁 · 良兵 · 利器 · 宝器 · 神兵。遮住印章，也应一眼排出高下。点一把近看。';
    };
    ctx.ui.append(h('div', { class: 'title', style: { top: '18px' } }, h('div', { class: 'h' }, '品相对照')));
    ctx.ui.append(tabs, S.lore);
    ctx.ui.append(h('div', { class: 'bottombar' }, h('button', { class: 'btn', onclick: () => ctx.goto('rack') }, '返回兵器架')));
    S.t = Number(ctx.q.get('t') || 0);
    S.focus = ctx.q.get('focus') == null ? -1 : Number(ctx.q.get('focus'));
    S.cam = null;
    build();
    refresh();
  },
  place() {
    const fov = S.camera.fov;
    const f = S.items[S.focus];
    if (f) {
      // 近看：只看剑身，镜面映出的灯带、刃纹、花纹都看得清
      placeCamera(S.camera, new THREE.Vector3(f.x, 36 + f.w.mesh.L * 0.52, 0), distFor(f.w.mesh.L * 1.12, fov), 0.04);
      return;
    }
    const n = S.items.length || 5;
    const visH = Math.max(150, (n * GAP + 8) / (S.ctx.w / S.ctx.h));
    placeCamera(S.camera, new THREE.Vector3(0, 50, 0), distFor(visH, fov), 0.06);
  },
  resize(w, h2) { S.camera.aspect = w / h2; S.camera.updateProjectionMatrix(); this.place(); },
  update(dt, t) {
    S.t += dt;
    for (const it of S.items) {
      // 缓慢摆动：镜面剑身转过灯带时整面一亮，刃口星芒跟着游走
      it.w.group.rotation.y = Math.sin(S.t * 0.45 + it.i * 0.7) * 0.36 - 0.1;
      it.w.group.visible = S.focus < 0 || it.i === S.focus;
      it.w.update(dt, t);
      it.w.runeGlow(1.6 + 0.6 * Math.sin(S.t * 2));
      it.rad.update(dt, t, S.camera);
    }
    S.labels.forEach((el, i) => {
      const p = toScreen(S.ctx, S.camera, new THREE.Vector3(S.items[i].x, 2, 0));
      el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
      el.style.opacity = S.blind || S.focus >= 0 ? 0 : 1;
    });
  },
  // 点一把：近看；再点：回到并排
  down(p) {
    if (S.focus >= 0) { S.focus = -1; this.place(); return; }
    const hit = pick(S.camera, p, S.items.map((x) => x.w.group));
    if (!hit) return;
    const it = S.items.find((x) => { let o = hit.object; while (o) { if (o === x.w.group) return true; o = o.parent; } return false; });
    if (it) { S.focus = it.i; this.place(); }
  },
  get scene() { return S.scene; },
  get camera() { return S.camera; },
  exit() { clear(); },
};
