// 淬火：覆土 → 加热（看火色、磁石试火）→ 入水（按住，看准时机拎出）→ 回火（看氧化色）。
//   覆土线决定刃纹（硬刃软身）；入水温度决定能淬多硬；在水里待多久决定硬透与否、会不会裂；
//   回火色越往后越韧、越软。裂不裂是确定的：风险累计到 1 才裂（随机只做加法），裂了鉴定词会说清原因。
import * as THREE from 'three';
import { h, tween, ease, clamp } from '../core/ui.js';
import { makeScene, lights, topbar, hint, floatWord, toScreen, rayPlaneY, heatGauge, placeCamera, distFor, meter } from './kit.js';
import { anvil as anvilProp, vat as vatProp, tongs as tongsProp } from '../fx/props.js';
import { Puffs } from '../fx/particles.js';
import { FurnaceRig } from './furnace.js';
import { heatStep, avgTemp, length } from '../blade/billet.js';
import { bakeHamon } from '../blade/bake.js';
import { WEAPONS, QUENCH, TEMPER, HEAT_ZONES, CURIE_T, heatName, steelById } from '../blade/data.js';
import { quench as doQuench } from '../blade/quality.js';
import { fbm, clamp as cl } from '../blade/noise.js';
import { edgeDist } from '../blade/bake.js';
import { debugSession, sessionWeapon } from './session.js';

const S = {};
const ROOT_Z = 8;
const FURN = new THREE.Vector3(0, -4, -178);
const VAT = new THREE.Vector3(70, -10, -40);

const HAMON = [
  { id: 'straight', name: '直刃', f: () => 0.3 },
  { id: 'wave', name: '湾刃', f: (s, seed) => 0.33 + 0.08 * Math.sin(s * 22 + seed) },
  { id: 'wild', name: '乱刃', f: (s, seed) => 0.32 + 0.14 * (fbm(s * 9, 0.3, seed, 3) - 0.5) + 0.05 * Math.sin(s * 40) },
  { id: 'none', name: '不覆土', f: null },
];

export default {
  async enter(ctx) {
    ctx.bg.className = 'bg-forge';
    const ses = debugSession(ctx, 'quench');
    S.ctx = ctx; S.ses = ses; S.b = ses.b; S.bp = WEAPONS[S.b.weapon];
    if (ctx.q.get('shot')) window.__S = S;
    const { scene, camera } = makeScene(ctx, 'forge', 30);
    S.scene = scene; S.camera = camera;
    lights(scene, { key: 1.2, fill: 0.3, rim: 0.7, amb: 0.07, warm: 0.6 });
    const anv = anvilProp(92); anv.position.set(0, 0, ROOT_Z - 40); scene.add(anv);
    S.rig = new FurnaceRig(scene, FURN);
    const medium = steelById(S.b.steel).id === 'han' ? 'spring' : ses.medium || 'water';
    S.medium = medium;
    S.vat = vatProp(medium);
    S.vat.position.copy(VAT);
    S.vat.scale.set(1.15, 2, 1.15);                    // 淬火缸要深：整把剑能竖着没进去
    S.waterY = VAT.y - 3 * 2;
    scene.add(S.vat);
    S.steam = new Puffs(50, { color: 0xdfe6ea });
    scene.add(S.steam.obj);
    S.tongs = tongsProp(); S.tongs.rotation.y = Math.PI; scene.add(S.tongs);
    const w = sessionWeapon(ctx);
    S.w = w;
    w.rebuild({ trim: 0, sharpen: 0 });
    // 刚锻完：黑皮；淬前先粗磨一遍（覆土要看得见刃线）
    w.setSurface({ pp: null, finish: 1.15, uneven: 0.4, etch: 0, sharpen: 0, clay: false, temper: -1, temperFilm: 0, scaleDark: 1, inscription: null, rune: null, hard: 0 });
    w.group.rotation.set(-Math.PI / 2, 0, 0);
    w.group.position.set(0, 1, ROOT_Z);
    scene.add(w.group);
    S.b.T.fill(25);
    S.phase = 'clay';
    S.camT = new THREE.Vector3(0, 0, ROOT_Z - 18); S.camE = 1.25; S.camVis = 130;   // 剑偏上，下面留给覆土面板
    S.t = 0;
    this.applyHamon('wave');
    this.buildUI(ctx);
  },

  buildUI(ctx) {
    topbar(ctx, 2);
    S.hint = hint(ctx, 66);
    S.gauge = heatGauge(ctx, HEAT_ZONES.quench);
    S.gauge.el.style.display = 'none';
    // 覆土 & 介质
    S.panel = h('div', { class: 'fit-panel' });
    const hc = h('div', { class: 'chips' });
    S.hChips = HAMON.map((o) => { const c = h('span', { class: 'chip', onclick: () => { this.applyHamon(o.id); ctx.audio.sfx.click(); } }, o.name); hc.append(c); return c; });
    const mc = h('div', { class: 'chips' });
    const own = steelById(S.b.steel).id;
    S.mChips = QUENCH.map((q) => {
      const lock = q.unlock && q.unlock !== own;
      const c = h('span', { class: 'chip' + (lock ? ' lock' : ''), onclick: () => { if (lock) { floatWord(ctx, ctx.w / 2, ctx.h * 0.6, '此泉只认寒铁', 'dim'); return; } S.medium = q.id; this.refreshChips(); ctx.audio.sfx.click(); } }, q.name, h('small', {}, q.desc));
      mc.append(c); return c;
    });
    S.panel.append(
      h('div', { class: 'sec-h' }, h('span', { class: 't' }, '覆土'), h('span', { class: 'n' }, '在剑身上拖动，改刃线')), hc,
      h('div', { class: 'sec-h' }, h('span', { class: 't' }, '淬液')), mc,
      h('div', { class: 'row' }, h('button', { class: 'btn primary grow', style: { flex: '1 1 0' }, onclick: () => this.toHeat() }, '入 炉')),
    );
    ctx.ui.append(S.panel);
    this.refreshChips();
    // 加热 / 入水 / 回火 的操作
    S.round = h('button', { class: 'roundbtn', style: { display: 'none' } }, '鼓风');
    const hold = (on) => this.hold(on);
    S.round.addEventListener('pointerdown', (e) => { e.preventDefault(); hold(true); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) S.round.addEventListener(ev, () => hold(false));
    S.btnMag = h('button', { class: 'btn small', onclick: () => this.magnet() }, '磁石');
    S.btnOut = h('button', { class: 'btn small ember', onclick: () => this.toVat() }, '出炉淬火');
    S.btnNext = h('button', { class: 'btn small ember', onclick: () => this.finish() }, '定');
    S.ctrl = h('div', { class: 'ctrl-row', style: { display: 'none' } },
      h('div', { class: 'l' }, S.btnMag), S.round, h('div', { class: 'r' }, S.btnOut, S.btnNext));
    ctx.ui.append(S.ctrl);
    // 入水计时条
    S.boil = h('div', { class: 'boilbar', style: { display: 'none' } });
    S.boilM = meter('在水里', '0.0 秒');
    S.boilOpt = h('div', { class: 'opt' });
    S.boilM.el.querySelector('.bar2').append(S.boilOpt);
    S.boil.append(S.boilM.el);
    ctx.ui.append(S.boil);
    // 回火色条
    S.strip = h('div', { class: 'temper-strip', style: { display: 'none' } });
    S.stripEls = TEMPER.map((t, i) => {
      const d = h('div', { style: { '--c': `rgb(${t.col.map((v) => Math.round(Math.pow(v, 1 / 2.2) * 255)).join(',')})` } }, t.name, h('span', { class: 'tip' }, i === 0 ? '最硬' : i === TEMPER.length - 1 ? '最韧' : ''));
      S.strip.append(d); return d;
    });
    ctx.ui.append(S.strip);
    S.hint.set('先覆土：刃口薄、刀身厚，淬后刃硬身韧', '', '刃线也就是日后的刃纹');
  },

  refreshChips() {
    S.hChips.forEach((c, i) => c.classList.toggle('on', HAMON[i].id === S.hamon));
    S.mChips.forEach((c, i) => c.classList.toggle('on', QUENCH[i].id === S.medium));
  },

  applyHamon(id) {
    S.hamon = id;
    const b = S.b, o = HAMON.find((x) => x.id === id);
    b.clay = !!o.f;
    if (o.f) for (let i = 0; i < b.N; i++) { const s = i / (b.N - 1); b.hamon[i] = cl(o.f(s, b.seed % 7) * (s > 0.9 ? 1 - (s - 0.9) * 3 : 1), 0.12, 0.62); }
    this.bakeClay();
    if (S.hChips) this.refreshChips();
  },
  bakeClay() {
    bakeHamon(S.b, S.w.layers);
    S.w.setSurface({ clay: S.b.clay });
  },

  // 拖动画刃线
  down(p) { if (S.phase === 'clay') { S.drag = true; this.paint(p); } },
  move(p) { if (S.drag) this.paint(p); },
  up() { if (S.drag) { S.drag = false; this.bakeClay(); } },
  paint(p) {
    const b = S.b, m = S.w.mesh;
    const pt = rayPlaneY(S.camera, p, 1);
    if (!pt) return;
    const x = ROOT_Z - pt.z;
    const L = length(b);
    if (x < 0 || x > L) return;
    let r = 0;
    while (r < m.rows - 1 && m.Y[r + 1] < x) r++;
    const v = (pt.x - m.rowL[r]) / Math.max(0.1, m.rowW[r]);
    if (v < -0.3 || v > 1.3) return;
    const e = edgeDist(S.bp.section, cl(v, 0, 1));
    const val = cl(e, 0.12, 0.62);
    const si = x / L * (b.N - 1);
    for (let i = 0; i < b.N; i++) {
      const g = Math.exp(-((i - si) ** 2) / 2.2);
      b.hamon[i] += (val - b.hamon[i]) * g * 0.6;
    }
    b.clay = true;
    S.hamon = 'custom';
    this.refreshChips();
    const now = performance.now();
    if (!S.lastBake || now - S.lastBake > 60) { S.lastBake = now; this.bakeClay(); }
  },

  // ---------------- 加热 ----------------
  async toHeat() {
    S.panel.style.display = 'none';
    S.ctrl.style.display = '';
    S.round.style.display = '';
    S.gauge.el.style.display = '';
    show(S.btnNext, false);
    S.phase = 'moving';
    S.ctx.audio.sfx.coalIn();
    const from = S.w.group.position.clone(), to = new THREE.Vector3(FURN.x, FURN.y + 1.5, FURN.z + 30);
    const c0 = S.camT.clone();
    const e0 = S.camE, v0 = S.camVis;
    await tween(0.8, (k) => { S.w.group.position.lerpVectors(from, to, k); S.camT.lerpVectors(c0, new THREE.Vector3(FURN.x, FURN.y + 2, FURN.z + 12), k); S.camE = e0 + (0.76 - e0) * k; S.camVis = v0 + (150 - v0) * k; });
    S.w.setSurface({ finish: 0.15, uneven: 0 });                     // 入火即起一层氧化皮：火色看得更真
    S.phase = 'heat';
    S.hint.set('文火慢烧，到樱红转橘就出炉', '', '刃口刚好不吸磁石时最好；鼓风会烧得太快');
  },
  magnet() {
    const Te = edgeT();
    const stick = Te < CURIE_T;
    S.ctx.audio.sfx.magnet(stick);
    floatWord(S.ctx, S.ctx.w / 2, S.ctx.h * 0.42, stick ? '还吸——火候未到' : '不吸了——可以淬', stick ? 'dim' : '');
  },
  hold(on) {
    if (S.phase === 'heat') { S.bellows = on; S.round.classList.toggle('held', on); }
    else if (S.phase === 'vat') { if (on) this.plunge(); else this.lift(); }
    else if (S.phase === 'temper') { S.heating = on; S.round.classList.toggle('held', on); }
  },

  // ---------------- 入水 ----------------
  async toVat() {
    if (S.phase !== 'heat') return;
    S.phase = 'moving';
    S.bellows = false; S.round.classList.remove('held');
    show(S.btnOut, false); show(S.btnMag, false);
    const w = S.w;
    const from = w.group.position.clone();
    const r0 = w.group.rotation.x;
    const top = new THREE.Vector3(VAT.x, VAT.y + 10 + length(S.b), VAT.z);
    const c0 = S.camT.clone(), e0 = S.camE, v0 = S.camVis;
    await tween(0.9, (k) => {
      w.group.position.lerpVectors(from, top, k);
      w.group.rotation.x = r0 + (-Math.PI - r0) * k;         // 剑尖朝下
      S.camT.lerpVectors(c0, new THREE.Vector3(VAT.x, VAT.y + 30, VAT.z), k);
      S.camE = e0 + (0.4 - e0) * k; S.camVis = v0 + (165 - v0) * k;
    });
    S.Tin = edgeT();
    S.atVat = true;
    S.phase = 'vat';
    S.round.textContent = '入水'; S.round.append(h('small', {}, '按住，松手拎出'));
    S.round.classList.add('water');
    const md = QUENCH.find((q) => q.id === S.medium);
    S.boil.style.display = '';
    const maxT = 6;
    S.boilOpt.style.left = (md.optLift[0] / maxT * 100) + '%';
    S.boilOpt.style.width = ((Math.min(maxT, md.optLift[1]) - md.optLift[0]) / maxT * 100) + '%';
    S.hint.set(`刃口约 ${Math.round(S.Tin)}℃（${heatName(S.Tin)}）`, '', '按住入水，看准时机松手');
  },
  plunge() {
    if (S.phase !== 'vat' || S.inWater) return;
    S.inWater = true; S.inT = 0;
    S.ctx.audio.sfx.plunge(S.medium === 'oil');
    S.steam.emit(new THREE.Vector3(VAT.x, S.waterY + 1, VAT.z), 14, { speed: 40, up: 60, life: 1.6, size: [10, 40], alpha: 0.5, spread: 8 });
    S.round.classList.add('held');
  },
  async lift() {
    if (S.phase !== 'vat' || !S.inWater) return;
    S.inWater = false;
    S.phase = 'moving';
    S.round.classList.remove('held');
    S.ctx.audio.boil(0);
    const q = doQuench(S.b, S.medium, S.Tin, S.inT);
    S.w.rebuild();
    if (q.cracked) S.w.rebake();
    const scr = { x: S.ctx.w / 2, y: S.ctx.h * 0.38 };
    if (q.cracked) {
      S.ctx.audio.sfx.crack();
      floatWord(S.ctx, scr.x, scr.y, '淬裂了……', 'warn');
      S.hint.set('一声脆响。裂了。', 'warn', reasonOf(q));
    } else if (q.close) {
      S.ctx.audio.sfx.near();
      floatWord(S.ctx, scr.x, scr.y, '好险', '');
      S.hint.set('听见一声细响……没裂', '', `硬度 ${Math.round(q.hard * 100)}`);
    } else {
      floatWord(S.ctx, scr.x, scr.y, q.hard > 0.85 ? '淬透了' : q.hard > 0.6 ? '成了' : '偏软', q.hard > 0.6 ? '' : 'dim');
      S.hint.set(q.hard > 0.85 ? '刃口淬透' : '淬过了', q.hard > 0.85 ? 'good' : '', `硬度 ${Math.round(q.hard * 100)}`);
    }
    S.boil.style.display = 'none';
    await tween(1.4, () => {});
    S.atVat = false;
    this.toTemper();
  },

  // ---------------- 回火 ----------------
  async toTemper() {
    const w = S.w;
    const from = w.group.position.clone(), r0 = w.group.rotation.x;
    const c0 = S.camT.clone(), e0 = S.camE, v0 = S.camVis;
    await tween(0.9, (k) => {
      w.group.position.lerpVectors(from, new THREE.Vector3(0, 1, ROOT_Z), k);
      w.group.rotation.x = r0 + (-Math.PI / 2 - r0) * k;
      S.camT.lerpVectors(c0, new THREE.Vector3(0, 0, ROOT_Z - 36), k);
      S.camE = e0 + (1.2 - e0) * k; S.camVis = v0 + (106 - v0) * k;
    });
    // 淬后：去掉覆土、擦亮一条看回火色
    w.setSurface({ clay: false, finish: 1.7, uneven: 0.2, hard: S.b.quench.hard, temper: 0, temperFilm: 1 });
    S.tIdx = 0; S.tAcc = 0;
    S.phase = 'temper';
    S.round.classList.remove('water');
    S.round.textContent = '回火'; S.round.append(h('small', {}, '按住加热'));
    S.strip.style.display = '';
    S.gauge.el.style.display = 'none';
    show(S.btnNext, true);
    this.markTemper();
    S.hint.set('回火：颜色从淡黄走到天青', '', '越往后越韧、越软；看准了就"定"');
  },
  markTemper() {
    S.stripEls.forEach((d, i) => d.classList.toggle('on', i === S.tIdx));
    S.w.setSurface({ temper: S.tIdx });
  },
  async finish() {
    if (S.phase !== 'temper') return;
    S.phase = 'moving';
    S.b.temper = S.tIdx;
    S.ctx.audio.sfx.click();
    await tween(0.4, () => {});
    S.ctx.goto('polish');
  },

  update(dt) {
    S.t += dt;
    const b = S.b, w = S.w;
    const fT = S.rig.update(dt, S.bellows && S.phase === 'heat', S.ctx.audio);
    if (S.phase === 'heat') heatStep(b, dt * 0.3, true, fT);          // 淬火前是文火慢烧：烧得匀，也给人看火色的时间
    else if (S.inWater) {
      S.inT += dt;
      const k = S.medium === 'oil' ? 0.9 : 2.2;
      for (let i = 0; i < b.N; i++) b.T[i] = 25 + (b.T[i] - 25) * Math.exp(-dt * k);
    } else heatStep(b, dt, false, 0);
    w.setHeat(b.T, 0.75);
    // 入水：剑身下沉
    if (S.atVat) {
      const L = length(b);
      const target = S.inWater ? S.waterY + L * 0.12 : VAT.y + 10 + L;
      w.group.position.y += (target - w.group.position.y) * Math.min(1, dt * 10);
    }
    if (S.inWater) {
      const md = QUENCH.find((q) => q.id === S.medium);
      const maxT = 6;
      const inWin = S.inT >= md.optLift[0] && S.inT <= md.optLift[1];
      S.boilM.set(S.inT / maxT, S.inT.toFixed(1) + ' 秒', S.inT > md.optLift[1]);
      const heat = Math.max(0, avgTemp(b) - 100) / 700;
      S.ctx.audio.boil(Math.min(1, 0.2 + heat));
      if (Math.random() < dt * (8 + 40 * heat)) S.steam.emit(new THREE.Vector3(VAT.x + (Math.random() - 0.5) * 30, S.waterY + 1, VAT.z + (Math.random() - 0.5) * 30), 1, { speed: 12, up: 26 + 20 * heat, life: 2.2, size: [10, 34], alpha: 0.22 * (0.3 + heat), spread: 6 });
      if (inWin && !S.saidWin) { S.saidWin = true; S.hint.set('水声变了——现在！', 'good', '松手拎出'); }
      if (S.inT > md.optLift[1] + 0.6 && !S.saidOver) { S.saidOver = true; S.hint.set('待太久了', 'warn', '越久越容易裂'); }
    }
    S.steam.update(dt);
    // 回火
    if (S.phase === 'temper' && S.heating) {
      S.tAcc += dt;
      if (S.tAcc > 0.7 && S.tIdx < TEMPER.length - 1) { S.tAcc = 0; S.tIdx++; this.markTemper(); S.ctx.audio.sfx.click(); }
    }
    // 火钳跟着剑柄
    const g = w.group;
    const up = new THREE.Vector3(0, -1, 0).applyEuler(g.rotation).multiplyScalar(S.bp.tang + 1);
    S.tongs.position.copy(g.position).add(up);
    S.tongs.rotation.set(g.rotation.x + Math.PI / 2, Math.PI, 0);
    // 温度
    if (S.phase !== 'temper') { const Te = edgeT(); S.gauge.set(Te, Te > 450 ? heatName(Te) : Math.round(Te) + '℃'); }
    if (S.phase === 'heat') {
      const Te = edgeT();
      if (Te > 900 && !S.saidHot) { S.saidHot = true; S.hint.set('过了樱红——太热会淬出粗晶、易裂', 'warn', '出炉晾一晾，或者就这样赌一把'); }
    }
    // 相机
    const aspect = S.ctx.w / S.ctx.h;
    placeCamera(S.camera, S.camT, distFor(Math.max(S.camVis, (S.camVis * 0.42) / aspect), S.camera.fov), S.camE);
    // 覆土阶段的轻微呼吸，让人知道可拖
    void clamp; void ease; void toScreen;
  },

  resize(w, h2) { S.camera.aspect = w / h2; S.camera.updateProjectionMatrix(); },
  get scene() { return S.scene; },
  get camera() { return S.camera; },
  exit() { S.bellows = false; S.ctx.audio.boil(0); if (S.w) S.scene.remove(S.w.group); },
};

function edgeT() {
  // 刃口（薄处）比平均热；取前 80% 的均温略加
  const b = S.b;
  return avgTemp(b, 2, Math.floor(b.N * 0.85)) + 10;
}
function show(el, on) { el.style.display = on ? '' : 'none'; }
function reasonOf(q) {
  if (q.notes.includes('overheat')) return '入水时太热，晶粒粗了';
  if (q.notes.includes('overhold')) return '在水里待太久';
  return '锻打时留下的暗伤、或刃口太薄';
}
