// 锻打：俯看长砧。点哪锤哪，按得越久锤越重（抬得越高）。
//   炼   —— 趁亮黄火"对折"，再锻接三锤（火不够就接不牢 → 夹灰）；夹钢要先把刃钢夹进去
//   成型 —— 照金线图样把坯锤成剑形；大锤走料快、小锤修细处；凉了回炉，拉风箱升温，别烧过
// 火候全凭看颜色：左边火色尺标着这一步的甜区。
import * as THREE from 'three';
import { h, tween, ease, clamp } from '../core/ui.js';
import { makeScene, lights, topbar, hint, floatWord, toScreen, rayPlaneY, heatGauge, meter, placeCamera, distFor } from './kit.js';
import { anvil as anvilProp, hammer as hammerProp, tongs as tongsProp } from '../fx/props.js';
import { Sparks, glowSprite } from '../fx/particles.js';
import { FurnaceRig } from './furnace.js';
import { HAMMERS, hit, canFold, fold, weldHit, insertCore, startShaping, heatStep, shapeMetrics, finishShape, avgTemp, length, stationX, targetW, targetT, sampleAt, FOLD_MIN_T, WELD_GOOD_T } from '../blade/billet.js';
import { WEAPONS, structById, HEAT_ZONES, heatName, heatColor, BURN_T } from '../blade/data.js';
import { ghostOutline } from '../blade/geometry.js';
import { debugSession, sessionWeapon } from './session.js';

const S = {};
const ROOT_Z = 8;                                    // 剑根在砧上的位置；剑身沿 −z 伸出
const FURN = new THREE.Vector3(0, -4, -178);         // 炉在砧的远端
const col = [0, 0, 0];

export default {
  async enter(ctx) {
    ctx.bg.className = 'bg-forge';
    const ses = debugSession(ctx, 'forge');
    S.ctx = ctx; S.ses = ses; S.b = ses.b;
    S.bp = WEAPONS[S.b.weapon]; S.sr = structById(S.b.struct);
    if (ctx.q.get('shot')) window.__S = S;
    const { scene, camera } = makeScene(ctx, 'forge', 30);
    S.scene = scene; S.camera = camera;
    lights(scene, { key: 1.1, fill: 0.25, rim: 0.7, amb: 0.06, warm: 0.6 });
    // 砧
    const anv = anvilProp(92);
    anv.position.set(0, 0, ROOT_Z - 40);
    scene.add(anv);
    // 炉 + 风箱
    S.rig = new FurnaceRig(scene, FURN);
    // 坯（剑身平躺：局部 +Y → 世界 −Z，正面朝上）
    const w = sessionWeapon(ctx);
    S.w = w;
    w.setSurface({ pp: null, finish: 0, scaleDark: 1, etch: 0, sharpen: 0, clay: false, temper: -1, inscription: null, rune: null });
    w.rebuild({ trim: 0, sharpen: 0 });
    w.group.rotation.set(-Math.PI / 2, 0, 0);
    w.group.position.set(0, 1, ROOT_Z);
    scene.add(w.group);
    S.tongs = tongsProp();
    S.tongs.rotation.y = Math.PI;
    scene.add(S.tongs);
    // 锤：挂在一个绕柄端转动的支点上
    S.hammers = { big: hammerProp(true), small: hammerProp(false) };
    S.pivot = new THREE.Group();
    for (const k in S.hammers) {
      const hm = S.hammers[k];
      hm.rotation.x = -Math.PI / 2;                  // 锤头轴竖直
      hm.position.x = -hm.userData.len;             // 锤头在支点左边一柄远
      hm.visible = k === 'big';
      S.pivot.add(hm);
    }
    scene.add(S.pivot);
    S.hammer = 'big';
    S.swing = -0.9; S.swingT = -0.9;
    // 炽铁的光：照亮砧面
    S.ironLight = new THREE.PointLight(0xff8040, 0, 90, 1.5);
    scene.add(S.ironLight);
    S.ironGlow = glowSprite(0xff7a2a, 40);
    scene.add(S.ironGlow);
    S.sparks = new Sparks(220);
    scene.add(S.sparks.obj);
    // 图样（金线）
    const pts = ghostOutline(S.b.weapon).map(([x, y]) => new THREE.Vector3(x, 0.08, ROOT_Z - y));
    pts.push(pts[0].clone());
    const gg = new THREE.BufferGeometry().setFromPoints(pts);
    S.ghost = new THREE.Line(gg, new THREE.LineDashedMaterial({ color: 0xe8c070, dashSize: 1.6, gapSize: 1.1, transparent: true, opacity: 0.75, depthTest: false }));
    S.ghost.computeLineDistances();
    S.ghost.renderOrder = 9;
    scene.add(S.ghost);

    S.view = 'anvil';
    S.camK = 0;                                     // 0 砧 / 1 炉
    S.inFurnace = false;
    S.bellows = false;
    S.charge = null;
    S.shake = 0;
    S.t = 0;
    S.lastWord = 0;
    S.tmax = 2;
    this.buildUI(ctx);
    this.toFurnace(true);
  },

  buildUI(ctx) {
    topbar(ctx, 1);
    S.gauge = heatGauge(ctx, HEAT_ZONES.shape);
    S.hint = hint(ctx);
    S.info = h('div', { class: 'forge-info' });
    S.big = h('div', { class: 'big' });
    S.lab = h('div', { class: 'lab' });
    S.m1 = meter('成型');
    S.m2 = meter('杂质');
    S.info.append(S.big, S.lab, S.m1.el, S.m2.el);
    ctx.ui.append(S.info);
    // 底部操作
    const hb = (id, label) => h('button', { class: 'btn small' + (S.hammer === id ? ' on' : ''), onclick: () => this.setHammer(id) }, label);
    S.hamBtns = { big: hb('big', '大锤'), small: hb('small', '小锤') };
    S.round = h('button', { class: 'roundbtn' }, '回炉');
    const hold = (on) => { if (S.view === 'furnace') { S.bellows = on; S.round.classList.toggle('held', on); } };
    S.round.addEventListener('pointerdown', (e) => { e.preventDefault(); if (S.view === 'anvil') this.toFurnace(); else hold(true); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) S.round.addEventListener(ev, () => hold(false));
    S.btnFold = h('button', { class: 'btn small', onclick: () => this.doFold() }, '对折');
    S.btnCore = h('button', { class: 'btn small', onclick: () => this.doCore() }, '夹钢');
    S.btnRefine = h('button', { class: 'btn small', onclick: () => this.doRefine() }, '炼成');
    S.btnShape = h('button', { class: 'btn small ember', onclick: () => this.doFinish() }, '成型');
    S.btnOut = h('button', { class: 'btn small ember', onclick: () => this.toAnvil() }, '出炉');
    ctx.ui.append(h('div', { class: 'ctrl-row' },
      h('div', { class: 'l' }, h('div', { class: 'hammers' }, S.hamBtns.big, S.hamBtns.small)),
      S.round,
      h('div', { class: 'r' }, S.btnFold, S.btnCore, S.btnRefine, S.btnShape, S.btnOut),
    ));
    S.chargeEl = h('div', { class: 'charge', style: { display: 'none' } });
    ctx.ui.append(S.chargeEl);
  },

  setHammer(id) {
    S.hammer = id;
    for (const k in S.hammers) { S.hammers[k].visible = k === id; S.hamBtns[k].classList.toggle('on', k === id); }
    S.ctx.audio.sfx.click();
  },

  // ---------------- 砧 ↔ 炉 ----------------
  async toFurnace(instant = false) {
    if (S.view === 'moving') return;
    S.view = 'moving';
    S.charge = null;
    S.ctx.audio.sfx.coalIn();
    const from = S.w.group.position.clone();
    const to = new THREE.Vector3(FURN.x, FURN.y + 1.5, FURN.z + 30);
    const c0 = S.camK;
    await tween(instant ? 0.01 : 0.7, (k) => { S.w.group.position.lerpVectors(from, to, k); S.camK = c0 + (1 - c0) * k; }, ease.inOut);
    S.inFurnace = true;
    S.view = 'furnace';
    S.round.textContent = '鼓风';
    S.round.append(h('small', {}, '按住'));
  },
  async toAnvil() {
    if (S.view !== 'furnace') return;
    S.view = 'moving';
    S.bellows = false; S.round.classList.remove('held');
    S.inFurnace = false;
    const from = S.w.group.position.clone();
    const to = new THREE.Vector3(0, 1, ROOT_Z);
    await tween(0.7, (k) => { S.w.group.position.lerpVectors(from, to, k); S.camK = 1 - k; }, ease.inOut);
    S.view = 'anvil';
    S.round.textContent = '回炉';
  },

  // ---------------- 炼 ----------------
  doFold() {
    const b = S.b;
    if (!canFold(b)) { this.say(avgTemp(b) < FOLD_MIN_T ? '火不够，折不动' : '先把上一折接牢', 'warn'); return; }
    fold(b);
    S.w.rebuild();
    S.ctx.audio.sfx.fold();
    this.say('对折！趁热锻接三锤', '');
    this.burst(new THREE.Vector3(0, 2, ROOT_Z - length(b) * 0.5), 26, 1.2);
  },
  doCore() {
    const b = S.b;
    if (b.coreIn || b.weldNeed > 0) return;
    if (avgTemp(b) < FOLD_MIN_T) { this.say('火不够，夹不进去', 'warn'); return; }
    insertCore(b);
    S.w.rebuild();
    S.ctx.audio.sfx.fold();
    this.say('刃钢夹进去了，锻接三锤', '');
  },
  doRefine() {
    const b = S.b;
    startShaping(b);
    S.w.rebuild();
    S.ctx.audio.sfx.thud();
    this.say('炼成。照金线把它锤成形', 'good');
  },
  async doFinish() {
    const b = S.b;
    const m = shapeMetrics(b);
    if (m.fill < 0.75) { this.say('还差得远，照着金线再锤', 'warn'); return; }
    finishShape(b);
    S.w.rebuild();
    S.ctx.audio.sfx.thud();
    S.view = 'moving';
    this.say('收尖、起脊——成型', 'good');
    await tween(0.9, () => {});
    S.ctx.goto('quench');
  },

  // ---------------- 锤 ----------------
  down(p) {
    if (S.view !== 'anvil') return;
    const b = S.b;
    const pt = rayPlaneY(S.camera, p, 1);
    if (!pt) return;
    const x = ROOT_Z - pt.z;
    const L = length(b);
    if (x < -1.5 || x > L + 2 || Math.abs(pt.x) > 7) return;
    S.charge = { k: 0, t0: performance.now(), x: clamp(x, 0, L), pt, p };
    S.chargeEl.style.display = '';
    S.chargeEl.style.left = p.x + 'px'; S.chargeEl.style.top = p.y + 'px';
  },
  up() {
    if (!S.charge) return;
    const c = S.charge;
    S.charge = null;
    S.chargeEl.style.display = 'none';
    this.strike(c);
  },

  strike(c) {
    const b = S.b, ctx = S.ctx;
    const Sg = 0.35 + 0.65 * c.k;
    const big = S.hammer === 'big';
    const at = new THREE.Vector3(0, 0, ROOT_Z - c.x);
    // 锤落
    S.pivot.position.set(at.x + S.hammers[S.hammer].userData.len, S.tmax + headH(), at.z);
    S.swing = 0; S.swingT = -0.95;
    S.shake = 0.6 + 0.8 * Sg * (big ? 1 : 0.5);
    ctx.audio.buzz(big ? 14 : 8);
    const T = avgTemp(b);
    const hot = clamp((T - 600) / 600, 0, 1);
    const scr = toScreen(ctx, S.camera, at);
    if (b.phase === 'fold' && b.weldNeed > 0) {
      const before = b.folds;
      const q = weldHit(b, Sg);
      S.w.rebuild();
      ctx.audio.sfx.clang(hot, Sg, big);
      this.burst(at, q === 'good' ? 40 : 18, 1.4);
      this.word(scr, q === 'good' ? '接牢' : q === 'ok' ? '勉强' : '没接上！', q === 'bad' ? 'warn' : q === 'ok' ? 'dim' : '');
      if (b.weldNeed === 0) {
        if (b.folds > before) this.say(`第 ${b.folds} 折，${b.layers} 层`, 'good');
        else this.say('刃钢夹牢了', 'good');
      }
      return;
    }
    const r = hit(b, c.x, HAMMERS[S.hammer], Sg);
    S.w.rebuild();
    ctx.audio.sfx.clang(hot, Sg, big);
    this.burst(at, Math.round(4 + 16 * hot * Sg), 1);
    if (r.cold) this.word(scr, '冷锻！', 'warn');
    else if (r.burn) this.word(scr, '过烧', 'warn');
    else if (r.thin) this.word(scr, '太薄了', 'warn');
    else if (r.plast < 0.35) this.word(scr, '火不够', 'dim');
  },

  burst(at, n, sp) {
    if (n <= 0) return;
    heatColor(Math.max(900, avgTemp(S.b)), col);
    const m = Math.max(col[0], 0.01);
    S.sparks.emit(at, n, { speed: 90 * sp, spread: 1.1, life: 0.7, color: [1, Math.min(1, col[1] / m + 0.2), Math.min(1, col[2] / m)], grav: 160, drag: 1.2 });
  },
  word(scr, text, cls) {
    const now = performance.now();
    if (now - S.lastWord < 350) return;
    S.lastWord = now;
    floatWord(S.ctx, scr.x, scr.y - 40, text, cls);
  },
  say(text, cls, sub = '') { S.sayUntil = performance.now() + 2200; S.hint.set(text, cls, sub); },

  // ---------------- 每帧 ----------------
  update(dt) {
    S.t += dt;
    const b = S.b, w = S.w;
    const fT = S.rig.update(dt, S.bellows && S.view === 'furnace', S.ctx.audio);
    heatStep(b, dt, S.inFurnace, fT);
    const Tm = avgTemp(b);
    let Tmax = 0;
    for (let i = 0; i < b.N; i++) Tmax = Math.max(Tmax, b.T[i]);
    w.setHeat(b.T, 0.75);
    // 坯贴在砧面上
    let tmax = 0;
    for (let i = 0; i < b.N; i++) tmax = Math.max(tmax, b.t[i]);
    S.tmax = tmax;
    if (S.view === 'anvil') w.group.position.y = tmax / 2;
    S.tongs.position.set(w.group.position.x, w.group.position.y, w.group.position.z + S.bp.tang + 1);
    // 炽铁光
    heatColor(Tmax, col);
    const gk = Math.min(1, col[0] / 4);
    const L = length(b);
    const mid = new THREE.Vector3(w.group.position.x, w.group.position.y + 2, w.group.position.z - L * 0.5);
    S.ironLight.position.copy(mid).y += 10;
    S.ironLight.intensity = 1800 * gk;
    S.ironLight.color.setRGB(1, 0.4 + 0.4 * gk, 0.15 + 0.3 * gk * gk);
    S.ironGlow.position.copy(mid);
    S.ironGlow.scale.set(14 + 10 * gk, L * 1.1 + 8, 1);
    S.ironGlow.material.opacity = 0.28 * gk;
    // 过烧火花
    if (S.inFurnace && Tmax > BURN_T && Math.random() < dt * 30) S.sparks.emit(mid, 2, { speed: 70, spread: 0.6, life: 0.6, color: [1, 0.95, 0.8], grav: -40, drag: 1 });
    S.sparks.update(dt);
    // 蓄力
    if (S.charge) {
      S.charge.k = clamp((performance.now() - S.charge.t0) / 550, 0, 1);
      const k = S.charge.k;
      S.chargeEl.style.background = `conic-gradient(rgba(255,196,120,0.95) ${k * 360}deg, rgba(255,255,255,0.12) 0)`;
      S.pivot.position.set(S.hammers[S.hammer].userData.len, S.tmax + headH(), ROOT_Z - S.charge.x);
      S.swingT = -0.25 - 0.75 * k;
    } else if (S.swing > -0.06) S.swingT = -0.9;
    S.swing += (S.swingT - S.swing) * Math.min(1, dt * (S.swingT > S.swing ? 40 : 9));
    S.pivot.rotation.z = S.swing;
    S.pivot.visible = S.view === 'anvil';
    // 相机（砧 ↔ 炉）
    const aspect = S.ctx.w / S.ctx.h;
    const tA = new THREE.Vector3(0, 0, ROOT_Z - 36), tF = new THREE.Vector3(FURN.x, FURN.y + 2, FURN.z + 12);
    const tgt = tA.clone().lerp(tF, S.camK);
    const dA = distFor(Math.max(106, 46 / aspect), S.camera.fov), dF = distFor(Math.max(150, 80 / aspect), S.camera.fov);
    placeCamera(S.camera, tgt, dA + (dF - dA) * S.camK, 1.18 - 0.42 * S.camK);
    if (S.shake > 0.01) {
      S.camera.position.x += (Math.random() - 0.5) * S.shake;
      S.camera.position.y += (Math.random() - 0.5) * S.shake;
      S.shake *= Math.exp(-dt * 18);
    }
    this.updateUI(Tm, Tmax, fT);
  },

  updateUI(Tm, Tmax, fT) {
    const b = S.b, sr = S.sr;
    const folding = b.phase === 'fold';
    S.gauge.setZone(folding ? HEAT_ZONES.weld : HEAT_ZONES.shape);
    S.gauge.set(Tm, heatName(Tm));
    S.ghost.visible = b.phase === 'shape' && S.view === 'anvil';
    const m = b.phase === 'shape' ? shapeMetrics(b) : null;
    if (folding) {
      S.big.textContent = String(b.folds);
      S.lab.textContent = `折 · 宜 ${sr.ideal}` + (sr.core ? (b.coreIn ? ' · 已夹钢' : ' · 未夹钢') : '');
      S.m1.el.querySelector('.lab2 span').textContent = '锻接';
      S.m1.set(b.weldNeed ? (3 - b.weldNeed) / 3 : 1, b.weldNeed ? `${3 - b.weldNeed}/3` : '牢');
    } else {
      S.big.textContent = Math.round((m ? m.fill : 0) * 100) + '%';
      S.lab.textContent = '成型';
      S.m1.el.querySelector('.lab2 span').textContent = '形';
      S.m1.set(m ? m.form : 0, m ? Math.round(m.form * 100) + '' : '', m && m.form < 0.5);
    }
    S.m2.set(b.impurity, b.layers > 1 ? `${b.layers} 层` : '', b.impurity > 0.4);
    const inF = S.view === 'furnace', onA = S.view === 'anvil';
    const weldDone = b.weldNeed === 0;
    show(S.btnFold, onA && folding && !(sr.core && b.coreIn) && b.folds < sr.folds[1] && weldDone);
    S.btnFold.disabled = !(Tm >= FOLD_MIN_T);
    show(S.btnCore, onA && folding && sr.core && !b.coreIn && weldDone && b.folds >= Math.min(2, sr.folds[0]));
    show(S.btnRefine, onA && folding && weldDone && b.coreIn && b.folds >= sr.folds[0]);
    show(S.btnShape, onA && b.phase === 'shape');
    S.btnShape.disabled = !(m && m.fill >= 0.75);
    show(S.btnOut, inF);
    show(S.hamBtns.big.parentNode, onA && b.phase === 'shape');
    if (performance.now() < (S.sayUntil || 0)) return;
    // 情境提示
    if (inF) {
      if (Tmax > BURN_T) S.hint.set('白炽了——铁在烧！快出炉', 'warn');
      else if (folding && Tm >= WELD_GOOD_T) S.hint.set('亮黄火，正好锻接', 'good', '出炉');
      else if (!folding && Tm >= HEAT_ZONES.shape[0] + 80) S.hint.set('火候到了', 'good', '出炉');
      else S.hint.set('按住"鼓风"，看火色', '', `炉温 ${Math.round(fT)}℃`);
    } else if (onA) {
      if (folding) {
        if (b.weldNeed > 0) S.hint.set(Tm >= WELD_GOOD_T ? '锻接：在坯上锤三下' : '火不够亮，锻接会夹灰', Tm >= WELD_GOOD_T ? '' : 'warn', `还需 ${b.weldNeed} 锤`);
        else if (sr.core && !b.coreIn && b.folds >= Math.min(2, sr.folds[0])) S.hint.set('该夹钢了', '', '夹进去后锻接三锤');
        else if (b.folds < sr.folds[0]) S.hint.set(Tm >= FOLD_MIN_T ? '趁热对折' : '凉了，回炉', Tm >= FOLD_MIN_T ? '' : 'warn', `${sr.name}至少折 ${sr.folds[0]} 次`);
        else S.hint.set('可以炼成了，也可以再折', '', `折得越多纹越细，但也越脱碳`);
      } else {
        if (Tm < 760) S.hint.set('坯凉了，再锤要裂', 'warn', '回炉');
        else if (m && m.fill >= 0.75) S.hint.set('差不多了，可以成型', 'good', '多出的料研磨时修掉');
        else S.hint.set('照金线锤：按住越久锤越重', '', '宽处用大锤走料，细处换小锤');
      }
    } else S.hint.set('', '');
  },

  /** 调试：自动锻完（截图脚本用；火候作弊直接给足） */
  debugAuto() {
    const b = S.b, sr = S.sr;
    S.inFurnace = false; S.view = 'anvil'; S.camK = 0;
    S.w.group.position.set(0, 1, ROOT_Z);
    while (b.phase === 'fold') {
      b.T.fill(1180);
      if (b.weldNeed > 0) { weldHit(b, 1); continue; }
      if (sr.core && !b.coreIn && b.folds >= Math.min(2, sr.folds[0])) { insertCore(b); continue; }
      if (b.folds < Math.max(sr.folds[0], sr.ideal) && !(sr.core && b.coreIn)) { fold(b); continue; }
      startShaping(b);
    }
    const xs = new Float64Array(b.N);
    const bp = S.bp;
    for (let n = 0; n < 400 && shapeMetrics(b).fill < 0.95; n++) {
      if (avgTemp(b) < 900) b.T.fill(1150);
      stationX(b, xs);
      const L = length(b);
      let bx = 0, bd = -1e9;
      for (let k = 0; k < 50; k++) {
        const x = (k + 0.5) / 50 * Math.min(L, bp.L * 1.02);
        const W = targetW(b, x), w = sampleAt(b, b.w, x, xs);
        const t = sampleAt(b, b.t, x, xs), Tt = targetT(b, x);
        let d = (W - w) / Math.max(0.3, W) + 0.5 * (t - Tt) / Tt;
        if (x > L - 3) d += 0.4 * (1 - L / bp.L) * 3;
        if (d > bd) { bd = d; bx = x; }
      }
      const hm = shapeMetrics(b).fill < 0.85 ? HAMMERS.big : HAMMERS.small;
      hit(b, bx, hm, 0.9);
      heatStep(b, hm.raise + 0.05, false, 0);
    }
    S.w.rebuild();
    return shapeMetrics(b);
  },

  resize(w, h2) { S.camera.aspect = w / h2; S.camera.updateProjectionMatrix(); },
  get scene() { return S.scene; },
  get camera() { return S.camera; },
  exit() {
    S.bellows = false;
    if (S.w) S.scene.remove(S.w.group);
  },
};

function show(el, on) { el.style.display = on ? '' : 'none'; }
function headH() { return 5.5 * (S.hammer === 'big' ? 1 : 0.68); }
