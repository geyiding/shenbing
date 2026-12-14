// 兵器架（主界面）：打开游戏先看到自己打过的兵器。开炉、品相对照、点兵器进赏兵。
import * as THREE from 'three';
import { h, modal, fmtMoney, toast } from '../core/ui.js';
import { makeScene, lights, toScreen, distFor, placeCamera, pick } from './kit.js';
import { rack as rackProp } from '../fx/props.js';
import { Weapon, finalizeWeapon } from '../blade/weapon.js';
import { fromJSON, toJSON } from '../blade/billet.js';
import { makePreset, PRESET_FIT } from '../blade/presets.js';
import { appraise, auraFor } from '../blade/quality.js';
import { Radiance } from '../fx/aura.js';
import { GRADES } from '../blade/data.js';
import { makeContactShadow } from '../env.js';

export const SLOTS = 6;
const GAP = 9.5;
const S = {};
const cache = new Map();   // 兵器 id → Weapon（进出兵器架不必重烘）

export function weaponFor(rec) {
  let w = cache.get(rec.id);
  if (!w) {
    w = new Weapon(fromJSON(rec.billet));
    finalizeWeapon(w, rec.fit, rec.res ? rec.res.grade : 0);
    cache.set(rec.id, w);
  }
  return w;
}
export function forget(id) { const w = cache.get(id); if (w) { w.dispose(); cache.delete(id); } }

export function seedMaster(store) {
  if (store.state.weapons.length || store.state.seen.master) return;
  const b = makePreset({ weapon: 'dao', steel: 'guan', struct: 'jia', folds: 5, grade: 3, seed: 41, hamon: 'wave', temper: 3 });
  const fit = { ...PRESET_FIT[3], guard: 'bronze', grip: 'black', pommel: 'bronze', tassel: 'red', inscription: '' };
  const res = appraise(b, fit);
  store.state.weapons.push({ id: 'm1', slot: 1, billet: toJSON(b), fit, res: { ...res, text: '师父年轻时打的一把雁翎刀。刀背上还有他的指痕。' }, date: '师父旧作', no: 0, master: true, name: '师父的雁翎刀' });
  store.state.seen.master = true;
  store.save();
}

function slotX(i) { return (i - (SLOTS - 1) / 2) * GAP; }

export default {
  async enter(ctx) {
    ctx.bg.className = 'bg-rack';
    const st = ctx.store.state;
    seedMaster(ctx.store);
    const { scene, camera } = makeScene(ctx, 'studio', 28);
    S.scene = scene; S.camera = camera; S.ctx = ctx;
    lights(scene, { key: 1.7, fill: 0.45, rim: 0.9, amb: 0.1 });
    const lamp = new THREE.PointLight(0xffc488, 900, 240, 1.4);
    lamp.position.set(0, 120, 60);
    scene.add(lamp);
    const r = rackProp(SLOTS, GAP, 112);
    scene.add(r);
    const sh = makeContactShadow(36, 9, 0.55); sh.position.y = 0.05; scene.add(sh);
    S.items = [];
    for (const rec of st.weapons) {
      if (rec.slot == null || rec.slot >= SLOTS) continue;
      const w = weaponFor(rec);
      w.group.position.set(slotX(rec.slot), 6.2 + w.hiltLength, 1);
      w.group.rotation.set(0, -0.35, 0);
      if (w.tassel) w.tassel.visible = false;
      scene.add(w.group);
      // 神兵在架上也压不住异象（只有神兵；宝器及以下只反光）
      const aura = auraFor(w.b, rec.fit || {}, rec.res.grade);
      const rad = aura ? new Radiance(w, { scene, shine: 1, aura, power: 0.7 }) : null;
      S.items.push({ rec, w, rad });
    }
    this.place();

    // ---- UI ----
    const name = st.shop || '无名';
    const title = h('div', { class: 'rack-title' },
      h('div', { class: 'k' }, `${name}铁铺 · 第 ${st.forged} 炉`),
      h('div', { class: 'h', onclick: () => askName(ctx, true) }, '兵器架'),
    );
    const money = h('div', { class: 'money', style: { position: 'absolute', left: '14px', top: 'max(18px, env(safe-area-inset-top))' } }, h('b', {}, fmtMoney(st.money)), '文');
    const menuBtn = h('button', { class: 'iconbtn', style: { position: 'absolute', right: '12px', top: 'max(12px, env(safe-area-inset-top))' }, onclick: () => toggleMenu(ctx) }, '≡');
    ctx.ui.append(title, money, menuBtn);
    S.labels = S.items.map(({ rec }) => {
      const g = rec.res;
      const el = h('div', { class: 'slot-label' }, h('span', { class: 'g' + (g.grade <= 1 && !g.unique ? ' low' : '') }, g.unique ? '传世' : GRADES[g.grade].name), rec.name || (g.name || ''));
      ctx.ui.append(el);
      return el;
    });
    const empty = st.weapons.length <= 1;
    ctx.ui.append(h('div', { class: 'bottombar' },
      h('button', { class: 'btn ghost', onclick: () => ctx.goto('compare') }, '品相对照'),
      h('button', { class: 'btn primary grow' + (empty ? ' pulse' : ''), onclick: () => start(ctx) }, '开 炉'),
    ));
    if (empty) ctx.ui.append(h('div', { class: 'hint', style: { bottom: '92px' } }, '师父留下一座炉、一把刀、三千文。', h('small', {}, '"火不能断。"')));
    if (!st.shop) setTimeout(() => askName(ctx, false), 500);
    S.t = 0;
  },
  place() {
    const fov = S.camera.fov;
    const visH = Math.max(128, (SLOTS * GAP + 14) / (S.ctx.w / S.ctx.h));
    placeCamera(S.camera, new THREE.Vector3(0, 56, 0), distFor(visH, fov), 0.12);
  },
  resize(w, h2) { S.camera.aspect = w / h2; S.camera.updateProjectionMatrix(); this.place(); },
  update(dt, t) {
    S.t += dt;
    S.items.forEach(({ w, rad }, i) => { w.update(dt, t); w.runeGlow(1.5 + 0.5 * Math.sin(S.t * 2 + i)); if (rad) rad.update(dt, t, S.camera); });
    S.items.forEach(({ rec }, i) => {
      const p = toScreen(S.ctx, S.camera, new THREE.Vector3(slotX(rec.slot), 2, 6));
      S.labels[i].style.left = p.x + 'px'; S.labels[i].style.top = p.y + 6 + 'px';
    });
  },
  down(p) {
    const hit = pick(S.camera, p, S.items.map((x) => x.w.group));
    if (!hit) return;
    const it = S.items.find((x) => { let o = hit.object; while (o) { if (o === x.w.group) return true; o = o.parent; } return false; });
    if (it) S.ctx.goto('viewer', { id: it.rec.id });
  },
  get scene() { return S.scene; },
  get camera() { return S.camera; },
  exit() { for (const { w, rad } of S.items) { if (rad) rad.dispose(); S.scene.remove(w.group); if (w.tassel) w.tassel.visible = true; } S.items = []; },
};

function start(ctx) {
  const st = ctx.store.state;
  if (st.weapons.filter((w) => w.slot != null).length >= SLOTS) {
    toast(ctx.ui, '兵器架已满，先卖掉几把', 'warn');
    return;
  }
  ctx.goto('prep');
}

function askName(ctx, edit) {
  const st = ctx.store.state;
  modal(ctx.ui, {
    title: edit ? '改铺号' : '给铁铺起个名',
    text: '两个字。铭在每一把兵器的剑根上，日后江湖人认的就是它。',
    input: { value: st.shop || '', placeholder: '如：拾锋', max: 2 },
    ok: '定了',
    cancel: edit ? '算了' : null,
    onOk: (v) => { st.shop = (v || '').trim().slice(0, 2) || '无名'; ctx.store.save(); ctx.goto('rack', {}, { fade: false }); },
  });
}

function toggleMenu(ctx) {
  const old = ctx.ui.querySelector('.menu');
  if (old) { old.remove(); return; }
  const m = h('div', { class: 'menu' },
    h('div', { onclick: () => { m.remove(); ctx.audio.setEnabled(!ctx.audio.isEnabled()); toast(ctx.ui, ctx.audio.isEnabled() ? '声音：开' : '声音：关'); } }, ctx.audio.isEnabled() ? '关闭声音' : '打开声音'),
    h('div', { onclick: () => { m.remove(); ctx.goto('compare'); } }, '品相对照'),
    h('div', { onclick: () => { m.remove(); modal(ctx.ui, { title: '清空重来', text: '兵器架、钱和铺号都会清空。', ok: '清空', cancel: '算了', onOk: () => { for (const r of ctx.store.state.weapons) forget(r.id); ctx.store.reset(); ctx.goto('rack', {}, { fade: false }); } }); } }, '清空重来'),
  );
  ctx.ui.append(m);
}
