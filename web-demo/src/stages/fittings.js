// 装具：格（护手）/ 柄 / 首 / 穗 / 鞘 / 铭（错金两字）/ 灵纹（玄幻）。点选即换，镜头跟着推到那个部件。
//   装具只加"衡、华、灵"，救不了一把坏刃；钱花在哪，鉴定词会说。
//   灵纹此时只是刻进钢里的错银线 —— 不亮。亮剑后若成神兵，器灵醒来，灵纹才会发光（只有神兵发光）。
import * as THREE from 'three';
import { h, modal, toast, fmtMoney } from '../core/ui.js';
import { makeScene, lights, topbar, placeCamera, distFor, hint } from './kit.js';
import { finalizeWeapon } from '../blade/weapon.js';
import { FITTINGS, RUNES, runeById } from '../blade/data.js';
import { nameSuggestions } from '../blade/quality.js';
import { debugSession, sessionWeapon } from './session.js';

const S = {};
const INSCRIBE_PRICE = 30;
const TABS = [
  { id: 'guard', name: '格', focus: 'hilt' },
  { id: 'grip', name: '柄', focus: 'hilt' },
  { id: 'pommel', name: '首', focus: 'hilt' },
  { id: 'tassel', name: '穗', focus: 'hilt' },
  { id: 'scabbard', name: '鞘', focus: 'all' },
  { id: 'inscription', name: '铭', focus: 'root' },
  { id: 'rune', name: '灵纹', focus: 'rune' },
];
const DEFAULT_FIT = { guard: 'iron', grip: 'black', pommel: 'iron', tassel: 'none', scabbard: 'wood', rune: 'none', inscription: '' };

export function fitCost(fit) {
  let c = 0;
  for (const k of ['guard', 'grip', 'pommel', 'tassel', 'scabbard']) { const o = FITTINGS[k].find((x) => x.id === fit[k]); c += o ? o.price : 0; }
  c += runeById(fit.rune).price || 0;
  if (fit.inscription) c += INSCRIBE_PRICE;
  return c;
}

export default {
  async enter(ctx) {
    ctx.bg.className = 'bg-studio';
    const ses = debugSession(ctx, 'fittings');
    S.ctx = ctx; S.ses = ses; S.b = ses.b;
    if (ctx.q.get('shot')) window.__S = S;
    const { scene, camera } = makeScene(ctx, 'studio', 26);
    S.scene = scene; S.camera = camera;
    lights(scene, { key: 1.5, fill: 0.45, rim: 0.9, amb: 0.1 });
    S.fit = { ...DEFAULT_FIT, ...(ses.fit || {}) };
    if (!ses.fit && ctx.store.state.shop) S.fit.inscription = ctx.store.state.shop;
    const w = sessionWeapon(ctx);
    S.w = w;
    finalizeWeapon(w, S.fit, 0);
    w.group.rotation.set(0, 0.2, 0);
    w.group.position.set(0, 0, 0);
    scene.add(w.group);
    S.L = w.mesh.L;
    S.sc = null;
    S.tab = ctx.q.get('tab') || 'guard';
    S.cam = { y: 0, vis: 100 };
    S.t = 0;
    this.buildUI(ctx);
    this.setTab(S.tab, true);
  },

  buildUI(ctx) {
    topbar(ctx, 4);
    S.hint = hint(ctx, 64);
    S.panel = h('div', { class: 'fit-panel' });
    S.tabsEl = h('div', { class: 'tabs' });
    S.tabEls = TABS.map((t) => { const el = h('span', { class: 't', onclick: () => { this.setTab(t.id); ctx.audio.sfx.click(); } }, t.name); S.tabsEl.append(el); return el; });
    S.chips = h('div', { class: 'chips' });
    S.cost = h('span', { class: 'cost' });
    S.go = h('button', { class: 'btn primary grow', style: { flex: '1 1 0' }, onclick: () => this.done() }, '亮 剑');
    S.panel.append(S.tabsEl, S.chips, h('div', { class: 'row' }, S.cost, S.go));
    ctx.ui.append(S.panel);
    this.refreshCost();
  },

  setTab(id, first = false) {
    S.tab = id;
    S.tabEls.forEach((el, i) => el.classList.toggle('on', TABS[i].id === id));
    const tab = TABS.find((t) => t.id === id);
    S.focus = tab.focus;
    this.showScabbard(id === 'scabbard');
    S.chips.innerHTML = '';
    if (id === 'inscription') this.inscriptionChips();
    else if (id === 'rune') this.runeChips();
    else {
      for (const o of FITTINGS[id]) {
        const c = h('span', { class: 'chip' + (S.fit[id] === o.id ? ' on' : ''), onclick: () => this.pick(id, o.id) }, o.name, h('small', {}, o.price ? o.price + '文' : '—'));
        S.chips.append(c);
      }
    }
    const say = {
      guard: ['格：护手', '铜格添华，灵玉格养灵'], grip: ['柄：缠绳', '鲛皮金丝握得稳，衡也略好'], pommel: ['首：压重', '首重则衡，剑尖不飘'],
      tassel: ['穗：好看', '只添华彩，无关锋刃'], scabbard: ['鞘', '亮剑时从鞘里拔出来'], inscription: ['铭：剑根错金两字', '铭了字，这把剑就有了名分'],
      rune: ['灵纹：刻在剑身上的符', '只是刻线，不会亮——除非它成了神兵'],
    }[id];
    if (!first) S.hint.set(say[0], '', say[1]); else S.hint.set('配装具', '', '点下面的部件换着看');
  },

  pick(kind, id) {
    S.fit[kind] = id;
    S.w.setFittings(S.fit);
    if (kind === 'scabbard') this.showScabbard(true);
    [...S.chips.children].forEach((c, i) => c.classList.toggle('on', FITTINGS[kind][i].id === id));
    S.ctx.audio.sfx.snap();
    this.refreshCost();
  },

  inscriptionChips() {
    const cur = S.fit.inscription;
    const opts = ['', ...new Set([...(S.ctx.store.state.shop ? [S.ctx.store.state.shop] : []), ...nameSuggestions(S.b.seed, 4)])];
    for (const t of opts) {
      S.chips.append(h('span', { class: 'chip' + (cur === t ? ' on' : ''), onclick: () => this.inscribe(t) }, t || '不铭', t ? h('small', {}, INSCRIBE_PRICE + '文') : null));
    }
    S.chips.append(h('span', { class: 'chip', onclick: () => modal(S.ctx.ui, {
      title: '自拟铭文', text: '两个字，错金铭在剑根。', input: { value: cur, max: 2, placeholder: '如：秋水' }, cancel: '算了', ok: '铭',
      onOk: (v) => { v = (v || '').trim().slice(0, 2); if (v) this.inscribe(v, true); },
    }) }, '自拟…'));
  },
  inscribe(t, custom = false) {
    S.fit.inscription = t;
    S.w.setInscription(t);
    S.ctx.audio.sfx.chisel();
    if (custom) this.setTab('inscription'); else [...S.chips.children].forEach((c) => c.classList.toggle('on', c.firstChild && c.firstChild.textContent === (t || '不铭')));
    this.refreshCost();
  },

  runeChips() {
    for (const r of RUNES) {
      S.chips.append(h('span', { class: 'chip' + (S.fit.rune === r.id ? ' on' : ''), onclick: () => this.engrave(r.id) }, r.name, r.price ? h('small', {}, r.price + '文') : null));
    }
  },
  engrave(id) {
    S.fit.rune = id;
    [...S.chips.children].forEach((c, i) => c.classList.toggle('on', RUNES[i].id === id));
    this.refreshCost();
    if (id === 'none') { S.w.setRune('none'); return; }
    S.ctx.audio.sfx.chisel();
    S.engraving = { k: 0 };
  },

  showScabbard(on) {
    if (S.sc) { S.scene.remove(S.sc); S.sc.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); S.sc = null; }
    if (!on) return;
    S.sc = S.w.makeScabbard(S.fit);
    S.sc.position.set(9, 0, -2);
    S.sc.rotation.set(0, 0.2, 0.0);
    S.scene.add(S.sc);
  },

  refreshCost() {
    const c = fitCost(S.fit);
    S.costN = c;
    S.cost.innerHTML = '';
    S.cost.append('装具 ', h('b', {}, fmtMoney(c)), ' 文');
  },

  done() {
    const st = S.ctx.store.state;
    if (S.costN > st.money) { toast(S.ctx.ui, '钱不够，换便宜些的', 'warn'); return; }
    st.money -= S.costN;
    S.ctx.store.save();
    S.ses.fit = { ...S.fit };
    S.ses.cost = (S.ses.cost || 0) + S.costN;
    if (S.costN) S.ctx.audio.sfx.coins();
    S.ctx.goto('reveal');
  },

  update(dt, t) {
    S.t += dt;
    const w = S.w;
    w.group.rotation.y = 0.2 + Math.sin(S.t * 0.4) * 0.35;
    w.update(dt, t);
    if (S.engraving) {
      S.engraving.k = Math.min(1, S.engraving.k + dt * 0.9);
      w.setRune(S.fit.rune, S.engraving.k, 0);
      if (S.engraving.k >= 1) { S.engraving = null; S.ctx.audio.sfx.rune(); }
    }
    // 镜头：按当前部件推近（剑身沿 +Y，柄在 0 以下）
    const hilt = w.hiltLength || 20, L = S.L;
    let y, ext;
    if (S.focus === 'hilt') { y = -hilt * 0.5 + 1; ext = hilt + 12; }
    else if (S.focus === 'root') { y = L * 0.11; ext = 24; }
    else if (S.focus === 'rune') { y = L * 0.25; ext = L * 0.4 + 8; }
    else { y = (L - hilt) * 0.5; ext = (L + hilt) * 1.05; }
    // 下面有装具面板：看的东西放在 110px ~ 面板顶之间
    const aspect = S.ctx.w / S.ctx.h;
    const free = Math.max(0.4, (S.ctx.h - 110 - 205) / S.ctx.h);
    const vis = Math.max(ext / free, (S.focus === 'all' ? 30 : 14) / aspect);
    const shift = ((110 + (S.ctx.h - 205)) / 2 - S.ctx.h / 2) / S.ctx.h;   // 可视区中心相对屏幕中心（向下为正）
    const k = Math.min(1, dt * 4);
    S.cam.y += (y + shift * vis - S.cam.y) * k;
    S.cam.vis += (vis - S.cam.vis) * k;
    placeCamera(S.camera, new THREE.Vector3(S.focus === 'all' && S.sc ? 4.5 : 0, S.cam.y, 0), distFor(S.cam.vis, S.camera.fov), 0.03);
  },

  resize(w, h2) { S.camera.aspect = w / h2; S.camera.updateProjectionMatrix(); },
  get scene() { return S.scene; },
  get camera() { return S.camera; },
  exit() { this.showScabbard(false); if (S.w) S.scene.remove(S.w.group); },
};
