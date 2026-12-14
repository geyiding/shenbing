// 赏兵：兵器架上点一把进来。拖动转着看（镜面转过灯带最见功夫），下方一张档案纸：印、名、鉴定词、来历。
//   神兵照旧带着异象；宝器及以下只有反光。可出售（从架上取下）。
import * as THREE from 'three';
import { h, modal, fmtMoney } from '../core/ui.js';
import { makeScene, lights, placeCamera, distFor } from './kit.js';
import { weaponFor, forget, seedMaster } from './rack.js';
import { auraFor } from '../blade/quality.js';
import { GRADES, WEAPONS, auraById } from '../blade/data.js';
import { Radiance } from '../fx/aura.js';

const S = {};

export default {
  async enter(ctx, data = {}) {
    ctx.bg.className = 'bg-studio';
    const st = ctx.store.state;
    seedMaster(ctx.store);
    const rec = st.weapons.find((x) => x.id === (data.id || ctx.q.get('id'))) || st.weapons[0];
    S.ctx = ctx; S.rec = rec;
    const { scene, camera } = makeScene(ctx, 'studio', 26);
    S.scene = scene; S.camera = camera;
    lights(scene, { key: 1.5, fill: 0.4, rim: 1.0, amb: 0.08 });
    const w = S.w = weaponFor(rec);
    w.group.position.set(0, 0, 0);
    w.group.rotation.set(0, 0.2, 0);
    if (w.tassel) w.tassel.visible = true;
    scene.add(w.group);
    S.L = w.mesh.L; S.hilt = w.hiltLength || 20;
    const aura = auraFor(w.b, rec.fit || {}, rec.res.grade);
    S.rad = aura ? new Radiance(w, { scene, shine: 1, aura, power: 1 }) : null;
    S.rot = 0.2; S.vel = 0; S.drag = null; S.t = 0;
    // 档案纸
    const res = rec.res;
    const gname = res.unique ? '传世' : GRADES[res.grade].name;
    const nm = rec.master ? rec.name : (rec.name ? `「${rec.name}」` : '') + WEAPONS[w.b.weapon].full;
    const facts = res.facts || {};
    const paper = h('div', { class: 'paper' },
      h('div', { class: 'row1' },
        h('div', { class: 'mini-seal' + (res.grade <= 1 && !res.unique ? ' low' : '') }, gname[0]),
        h('div', {}, h('div', { class: 'nm' }, nm), h('div', { class: 'meta' }, `${gname} · ${rec.date || ''}` + (aura ? ` · 异象：${auraById(aura).name}` : '')))),
      h('div', { class: 'tx' }, res.text),
      h('div', { class: 'facts' }, ...Object.entries(res.attrs).map(([k, v]) => h('div', {}, k, h('b', {}, String(v)))),
        ...Object.entries(facts).slice(0, 3).map(([k, v]) => h('div', {}, k, h('b', {}, v)))),
      h('div', { class: 'acts' },
        h('button', { class: 'btn', onclick: () => ctx.goto('rack') }, '放回'),
        rec.master ? null : h('button', { class: 'btn', onclick: () => this.sell() }, `出售 ${fmtMoney(res.price || 0)}文`),
      ),
    );
    ctx.ui.append(paper);
    S.paper = paper;
  },

  sell() {
    const ctx = S.ctx, rec = S.rec, st = ctx.store.state;
    modal(ctx.ui, {
      title: '出售', text: `以 ${fmtMoney(rec.res.price || 0)} 文卖掉这把？卖了就不回来了。`, ok: '卖', cancel: '再想想',
      onOk: () => {
        st.money += rec.res.price || 0;
        st.weapons = st.weapons.filter((x) => x.id !== rec.id);
        ctx.store.save();
        ctx.audio.sfx.coins();
        S.sold = true;
        ctx.goto('rack');
      },
    });
  },

  down(p) { S.drag = { x: p.x, rot: S.rot, t: p.t }; S.vel = 0; },
  move(p) {
    if (!S.drag) return;
    const nr = S.drag.rot + (p.x - S.drag.x) * 0.012;
    S.vel = (nr - S.rot) * 30;
    S.rot = nr;
  },
  up() { S.drag = null; },

  update(dt, t) {
    S.t += dt;
    if (!S.drag) {
      S.rot += S.vel * dt;
      S.vel *= Math.exp(-dt * 2.5);
      if (Math.abs(S.vel) < 0.05) S.rot += Math.sin(S.t * 0.4) * 0.0025;
    }
    const w = S.w;
    w.group.rotation.y = S.rot;
    w.update(dt, t);
    if (S.rad) { w.runeGlow(1.8 + 0.6 * Math.sin(S.t * 2)); S.rad.update(dt, t, S.camera); }
    // 兵器放在档案纸上方
    const paperH = S.paper ? S.paper.offsetHeight + 24 : 300;
    const free = Math.max(0.35, (S.ctx.h - paperH - 30) / S.ctx.h);
    const vis = Math.max((S.L + S.hilt) * 1.06 / free, 28 / (S.ctx.w / S.ctx.h));
    const shift = (30 + (S.ctx.h - paperH - 30) / 2 - S.ctx.h / 2) / S.ctx.h;
    placeCamera(S.camera, new THREE.Vector3(0, (S.L - S.hilt) / 2 + shift * vis, 0), distFor(vis, S.camera.fov), 0.03);
  },

  resize(w, h2) { S.camera.aspect = w / h2; S.camera.updateProjectionMatrix(); },
  get scene() { return S.scene; },
  get camera() { return S.camera; },
  exit() {
    if (S.rad) { S.rad.dispose(); S.rad = null; }
    if (S.w) S.scene.remove(S.w.group);
    if (S.sold && S.rec) forget(S.rec.id);
  },
};
