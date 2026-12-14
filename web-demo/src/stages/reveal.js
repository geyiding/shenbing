// 亮剑：拔剑出鞘 → 剑鸣 →（神兵：器灵初醒，灵纹亮起，异象缠身）→ 盖印定品 → 鉴定词、五项属性 → 入架 / 交付 / 出售。
//   这是整条流程里唯一允许"超现实"的时刻，而且只给神兵。宝器及以下：只有镜面反光、剑鸣和一方朱印。
import * as THREE from 'three';
import { h, tween, ease, fmtMoney, toast } from '../core/ui.js';
import { makeScene, lights, placeCamera, distFor } from './kit.js';
import { finalizeWeapon } from '../blade/weapon.js';
import { toJSON } from '../blade/billet.js';
import { appraise, auraFor, judgeOrder } from '../blade/quality.js';
import { WEAPONS, GRADES, auraById, runeById } from '../blade/data.js';
import { Radiance } from '../fx/aura.js';
import { debugSession, sessionWeapon, endSession } from './session.js';
import { SLOTS } from './rack.js';

const S = {};
const DEBUG_FIT = { guard: 'bronze', grip: 'red', pommel: 'bronze', tassel: 'red', scabbard: 'lacquer', rune: 'none', inscription: '' };

export default {
  async enter(ctx) {
    ctx.bg.className = 'bg-studio';
    const ses = debugSession(ctx, 'reveal');
    S.ctx = ctx; S.ses = ses; S.b = ses.b;
    if (ctx.q.get('shot')) window.__S = S;
    const fit = S.fit = { ...DEBUG_FIT, ...(ses.fit || {}) };
    if (ctx.q.get('rune')) fit.rune = ctx.q.get('rune');
    const { scene, camera } = makeScene(ctx, 'studio', 26);
    S.scene = scene; S.camera = camera;
    lights(scene, { key: 1.5, fill: 0.4, rim: 1.0, amb: 0.08 });
    S.res = appraise(S.b, fit);
    S.grade = S.res.grade;
    const w = S.w = sessionWeapon(ctx);
    finalizeWeapon(w, fit, 0);                     // 先不亮：灵纹是否亮，等拔出来再说
    w.group.position.set(0, 0, 0);
    w.group.rotation.set(0, 0, 0);
    scene.add(w.group);
    S.L = w.mesh.L;
    S.hilt = w.hiltLength || 20;
    S.sc = w.makeScabbard(fit);
    scene.add(S.sc);
    S.aura = auraFor(S.b, fit, S.grade);
    S.rad = null;
    S.cam = { y: (S.L - S.hilt) / 2, vis: (S.L + S.hilt) * 1.5 };
    S.camGoal = { ...S.cam };
    S.phase = 'sheathed';
    S.t = 0; S.spin = 0;
    this.buildUI(ctx);
    if (ctx.q.get('auto')) setTimeout(() => this.draw(), 50);
  },

  buildUI(ctx) {
    S.title = h('div', { class: 'title', style: { top: '40px' } }, h('div', { class: 'h' }, '亮 剑'), h('div', { class: 'sub' }, WEAPONS[S.b.weapon].full + (S.fit.inscription ? ` ·「${S.fit.inscription}」` : '')));
    S.drawBtn = h('button', { class: 'btn primary', style: { position: 'absolute', left: '50%', bottom: '48px', transform: 'translateX(-50%)', minWidth: '180px' }, onclick: () => this.draw() }, '出 鞘');
    ctx.ui.append(S.title, S.drawBtn);
  },

  async draw() {
    if (S.phase !== 'sheathed') return;
    S.phase = 'drawing';
    S.drawBtn.remove();
    S.title.style.transition = 'opacity 0.4s'; S.title.style.opacity = '0';
    const ctx = S.ctx, w = S.w;
    ctx.audio.sfx.draw();
    // 鞘不动，剑往上拔；拔出后鞘落下淡出
    const up = S.L + 4;
    await tween(0.95, (k) => { w.group.position.y = up * k; }, ease.inOut);
    const sc = S.sc;
    sc.traverse((o) => { if (o.material) { o.material.transparent = true; } });
    tween(0.6, (k) => { sc.position.y = -40 * k * k; sc.traverse((o) => { if (o.material) o.material.opacity = 1 - k; }); }).then(() => { S.scene.remove(sc); });
    await tween(0.7, (k) => { w.group.position.y = up * (1 - k); }, ease.out);
    ctx.audio.sfx.ring(Math.min(1, S.res.Q));
    S.phase = 'drawn';
    // 神兵：器灵初醒 —— 灵纹亮、异象起（全流程唯一发光的时刻）
    if (S.grade >= 4) {
      await tween(0.35, () => {});
      ctx.audio.sfx.shimmer();
      if (runeById(S.fit.rune).col) {
        await tween(0.9, (k) => w.setRune(S.fit.rune, 1, 2.2 * k));
        ctx.audio.sfx.rune();
      }
      S.rad = new Radiance(w, { scene: S.scene, shine: 1, aura: S.aura, power: 1, level: 0 });
      await tween(1.6, (k) => { S.rad.level = k; });
      if (S.res.unique) {
        const ban = h('div', { class: 'unique-banner' }, '传世', h('small', {}, `「${S.res.name}」`));
        ctx.ui.append(ban);
        requestAnimationFrame(() => ban.classList.add('go'));
        setTimeout(() => ban.remove(), 3400);
        await tween(1.2, () => {});
      }
    } else await tween(0.5, () => {});
    this.verdict();
  },

  verdict() {
    const ctx = S.ctx, res = S.res, st = ctx.store.state;
    S.phase = 'verdict';
    // 镜头上移：下面放鉴定
    S.camGoal = { y: (S.L - S.hilt) / 2, vis: (S.L + S.hilt) / 0.42, shift: 0.19 };
    // 印
    const gname = res.unique ? '传世' : GRADES[res.grade].name;
    const seal = h('div', { class: 'seal' + (res.grade <= 1 && !res.unique ? ' low' : ''), style: { left: '78%', top: '96px', width: '76px', height: '76px', marginLeft: '-38px', fontSize: '32px' } }, gname[0], h('br'), gname[1]);
    ctx.ui.append(seal);
    setTimeout(() => { seal.classList.add('stamp'); ctx.audio.sfx.stamp(); ctx.audio.buzz(20); }, 250);
    // 鉴定
    const order = S.ses.order;
    const jo = judgeOrder(order, res, S.b.weapon);
    const want = new Set(order ? order.want : []);
    const nm = (res.unique ? `「${res.name}」` : S.fit.inscription ? `「${S.fit.inscription}」` : '') + WEAPONS[S.b.weapon].full;
    const aura = S.aura ? auraById(S.aura) : null;
    const attrs = h('div', { class: 'attrs' }, ...Object.entries(res.attrs).map(([k, v]) => h('div', { class: want.has(k) ? 'want' : '' }, k, h('b', {}, String(v)), h('i', { style: { '--v': v + '%' } }))));
    const slot = this.freeSlot();
    const acts = h('div', { class: 'acts' });
    if (order && jo && jo.ok) {
      // 委托价不低于市价的一成二（熟客、名声另算）；差了点意思打七折
      const pay = Math.round(Math.max(order.pay, res.price * 1.2) * (jo.partial ? 0.7 : 1) / 10) * 10;
      acts.append(h('button', { class: 'btn primary', onclick: () => this.finish('deliver', pay) }, `交付 ${fmtMoney(pay)}文`));
    }
    acts.append(h('button', { class: 'btn', disabled: slot < 0, onclick: () => this.finish('rack') }, slot < 0 ? '架满了' : '入架'));
    acts.append(h('button', { class: 'btn', onclick: () => this.finish('sell', res.price) }, `出售 ${fmtMoney(res.price)}文`));
    const v = h('div', { class: 'verdict' },
      h('div', { class: 'nm' }, nm, res.unique ? h('span', { class: 'uniq-tag' }, '孤品') : null),
      h('div', { class: 'tx' }, res.text + (aura ? `　异象：${aura.name}——${aura.desc}。` : '')),
      attrs,
      jo ? h('div', { class: 'say' }, `${order.name}：「${jo.line}」`) : null,
      acts,
    );
    ctx.ui.append(v);
    requestAnimationFrame(() => requestAnimationFrame(() => v.classList.add('show')));
    void st;
  },

  freeSlot() {
    const used = new Set(S.ctx.store.state.weapons.filter((x) => x.slot != null).map((x) => x.slot));
    for (let i = 0; i < SLOTS; i++) if (!used.has(i)) return i;
    return -1;
  },

  finish(how, money = 0) {
    const ctx = S.ctx, st = ctx.store.state, res = S.res;
    if (how === 'rack') {
      const slot = this.freeSlot();
      if (slot < 0) { toast(ctx.ui, '兵器架满了', 'warn'); return; }
      st.weapons.push({
        id: 'w' + Date.now().toString(36), slot, billet: toJSON(S.b), fit: { ...S.fit },
        res: { attrs: res.attrs, Q: res.Q, grade: res.grade, gradeName: res.gradeName, unique: res.unique, name: res.name, text: res.text, price: res.price, facts: res.facts },
        date: `第 ${st.forged} 炉`, no: st.forged, name: res.unique ? res.name : (S.fit.inscription || ''),
      });
      ctx.audio.sfx.snap();
    } else {
      st.money += money;
      if (how === 'deliver') st.orderIdx = (st.orderIdx || 0) + 1;
      ctx.audio.sfx.coins();
    }
    ctx.store.save();
    endSession(ctx);
    ctx.goto('rack');
  },

  update(dt, t) {
    S.t += dt;
    const w = S.w;
    if (S.phase === 'drawn' || S.phase === 'verdict') {
      S.spin += dt;
      w.group.rotation.y = Math.sin(S.spin * 0.5) * 0.34 + 0.12;
    }
    w.update(dt, t);
    if (S.rad) { w.runeGlow(1.8 + 0.6 * Math.sin(S.t * 2)); S.rad.update(dt, t, S.camera); }
    const g = S.camGoal, k = Math.min(1, dt * 2.5);
    S.cam.y += (g.y - S.cam.y) * k;
    S.cam.vis += (g.vis - S.cam.vis) * k;
    S.cam.shift = (S.cam.shift || 0) + ((g.shift || 0) - (S.cam.shift || 0)) * k;
    const aspect = S.ctx.w / S.ctx.h;
    const vis = Math.max(S.cam.vis, 30 / aspect);
    placeCamera(S.camera, new THREE.Vector3(0, S.cam.y - S.cam.shift * vis, 0), distFor(vis, S.camera.fov), 0.03);
  },

  resize(w, h2) { S.camera.aspect = w / h2; S.camera.updateProjectionMatrix(); },
  get scene() { return S.scene; },
  get camera() { return S.camera; },
  exit() {
    if (S.rad) { S.rad.dispose(); S.rad = null; }
    if (S.w) S.scene.remove(S.w.group);
  },
};
