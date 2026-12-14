// 研磨：四块石头由粗到细（粗磨 → 中磨 → 细磨 → 拭光），在剑身上来回拖动磨石。
//   每块石头把磨到的地方推向它的"目"（1 / 2 / 3 / 4）。上一道没磨到的地方，细石头只磨得动一点 —— 跳不过去。
//   这一道覆盖到九成自动换下一块；也可以提前换，但会留下没磨到的雾斑（"匀"变差）。
//   粗磨顺带修掉锻打多出的料（轮廓向图样收）。
//   拭光后：显纹（按住上药，越久花纹越黑白分明、镜光越少；轻擦一遍 = 镜里藏纹）→ 开刃（按住）。
// 规矩：磨出来的只是反光（镜面），不发光 —— 发光只属于神兵，在亮剑之后由器灵带出。
import * as THREE from 'three';
import { h, tween, clamp } from '../core/ui.js';
import { makeScene, lights, topbar, hint, floatWord, placeCamera, distFor, meter } from './kit.js';
import { whetstone } from '../fx/props.js';
import { Puffs } from '../fx/particles.js';
import { TW, TH } from '../blade/bake.js';
import { stationX } from '../blade/billet.js';
import { WEAPONS } from '../blade/data.js';
import { fbm } from '../blade/noise.js';
import { debugSession, sessionWeapon } from './session.js';

const S = {};
const STONES = [
  { name: '粗磨', to: 1.25, rate: 0.055, col: 0x5d5046, say: '粗磨：磨掉黑皮，修出轮廓' },
  { name: '中磨', to: 2.2, rate: 0.05, col: 0x86766a, say: '中磨：去掉粗磨的深痕' },
  { name: '细磨', to: 3.15, rate: 0.045, col: 0xb3a795, say: '细磨：刃纹、花纹开始浮现' },
  { name: '拭光', to: 4.0, rate: 0.04, col: 0xd9d2c6, say: '拭光：磨到能照见人影' },
];
const DONE_COVER = 0.92;
const Y0 = 0;                       // 剑根高度（剑身沿 +Y 立着，正面朝镜头）

export default {
  async enter(ctx) {
    ctx.bg.className = 'bg-studio';
    const ses = debugSession(ctx, 'polish');
    S.ctx = ctx; S.ses = ses; S.b = ses.b; S.bp = WEAPONS[S.b.weapon];
    if (ctx.q.get('shot')) window.__S = S;
    const { scene, camera } = makeScene(ctx, 'studio', 26);
    S.scene = scene; S.camera = camera;
    lights(scene, { key: 1.5, fill: 0.4, rim: 0.9, amb: 0.08 });
    const w = sessionWeapon(ctx);
    S.w = w;
    w.rebake();                                    // 按覆土线烘刃纹、补上淬裂的裂纹
    const b = S.b;
    S.hard = b.quench ? clamp((b.quench.hard - 0.45) * 2, 0, 1) : 0;
    // 淬后一层黑皮（带回火色），微微不匀
    S.pp = new Float32Array(TW * TH);
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) S.pp[y * TW + x] = 0.12 + 0.3 * fbm(x / TW * 3, y / TH * 9, b.seed + 5, 2);
    S.etch = 0; S.sharpen = 0; S.trim = 0;
    w.setSurface({ pp: S.pp, etch: 0, sharpen: 0, hard: S.hard, clay: false, temper: -1, temperFilm: 0, scaleDark: 0.9, inscription: null, rune: null });
    w.rebuild({ trim: 0, sharpen: 0 });
    w.group.rotation.set(0, 0, 0);
    w.group.position.set(0, Y0, 0);
    scene.add(w.group);
    S.L = w.mesh.L;
    // 磨石
    S.stoneObjs = STONES.map((st) => { const s = whetstone(st.col); s.scale.set(0.42, 0.42, 0.42); s.visible = false; scene.add(s); return s; });
    S.slurry = new Puffs(40, { color: 0x8c8376 });
    scene.add(S.slurry.obj);
    S.edgeSpark = new Puffs(30, { additive: true, color: 0xffffff });
    scene.add(S.edgeSpark.obj);
    S.stone = 0;
    S.cover = [0, 0, 0, 0];
    S.phase = 'grind';
    S.t = 0; S.idle = 9;
    S.drag = null;
    this.buildUI(ctx);
    this.setStone(0, true);
  },

  buildUI(ctx) {
    topbar(ctx, 3);
    S.stonesEl = h('div', { class: 'stones' });
    S.stMeters = STONES.map((st) => {
      const m = meter(st.name, '');
      const el = h('div', { class: 'st' }, m.el);
      S.stonesEl.append(el);
      return { el, m };
    });
    ctx.ui.append(S.stonesEl);
    S.hint = hint(ctx, 112);
    S.btnNext = h('button', { class: 'btn small', onclick: () => this.nextStone() }, '换下一块');
    S.round = h('button', { class: 'roundbtn', style: { display: 'none' } }, '显纹');
    S.round.addEventListener('pointerdown', (e) => { e.preventDefault(); this.hold(true); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) S.round.addEventListener(ev, () => this.hold(false));
    S.btnSkip = h('button', { class: 'btn small', style: { display: 'none' }, onclick: () => this.skipEtch() }, '保留镜面');
    S.btnGo = h('button', { class: 'btn small ember', style: { display: 'none' }, onclick: () => this.finish() }, '装具');
    S.ctrl = h('div', { class: 'ctrl-row' }, h('div', { class: 'l' }, S.btnSkip), S.round, h('div', { class: 'r' }, S.btnNext, S.btnGo));
    ctx.ui.append(S.ctrl);
    S.etchM = meter('显纹', '');
    S.etchBox = h('div', { class: 'boilbar', style: { display: 'none', top: '70px' } }, S.etchM.el);
    S.etchZone = h('div', { class: 'opt' });
    S.etchZone.style.left = '20%'; S.etchZone.style.width = '25%';
    S.etchM.el.querySelector('.bar2').append(S.etchZone);
    ctx.ui.append(S.etchBox);
  },

  setStone(i, first = false) {
    S.stone = i;
    S.stoneObjs.forEach((o, k) => { o.visible = false; void k; });
    S.stMeters.forEach((x, k) => { x.el.classList.toggle('on', k === i); x.el.classList.toggle('done', k < i); });
    if (!first) S.ctx.audio.sfx.stoneSwap();
    S.hint.set(STONES[i].say, '', '在剑身上来回拖动磨石');
    S.btnNext.textContent = i < STONES.length - 1 ? '换下一块' : '磨好了';
  },
  nextStone() {
    if (S.phase !== 'grind') return;
    if (S.cover[S.stone] < 0.5) { floatWord(S.ctx, S.ctx.w / 2, S.ctx.h * 0.5, '这一道还没磨开', 'dim'); return; }
    if (S.stone < STONES.length - 1) this.setStone(S.stone + 1);
    else this.toEtch();
  },

  // ---------------- 拖磨 ----------------
  down(p) {
    if (S.phase !== 'grind') return;
    const hit = this.bladeAt(p);
    if (!hit) return;
    S.drag = { last: hit };
    S.idle = 0;
    this.grindAt(hit, 0);
  },
  move(p) {
    if (!S.drag) return;
    const hit = this.bladeAt(p, true);
    if (!hit) return;
    const d = Math.abs(hit.y - S.drag.last.y) + 0.3 * Math.abs(hit.x - S.drag.last.x);
    S.drag.last = hit;
    S.drag.speed = d;
    this.grindAt(hit, Math.min(d, 6));
  },
  up() { if (S.drag) { S.drag = null; S.ctx.audio.grind(0, S.stone); this.commit(); } },

  /** 屏幕 → 剑身平面（z = 0）上的点；loose：拖出剑身也照算（按投影到剑身上） */
  bladeAt(p, loose = false) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(p.nx, p.ny), S.camera);
    const o = ray.ray.origin, dv = ray.ray.direction;
    const t = -o.z / dv.z;
    const x = o.x + dv.x * t, y = o.y + dv.y * t - Y0;
    if (!loose && (y < -1 || y > S.L + 2 || Math.abs(x) > 6)) return null;
    return { x, y: clamp(y, 0, S.L) };
  },

  grindAt(hit, dist) {
    const b = S.b, st = STONES[S.stone];
    const xs = stationX(b);
    // 沿长 → 贴图行（站点按长度插值）
    let i = 0;
    while (i < b.N - 2 && xs[i + 1] < hit.y) i++;
    const f = clamp((hit.y - xs[i]) / Math.max(1e-6, xs[i + 1] - xs[i]), 0, 1);
    const u = (i + f) / (b.N - 1);
    const sig = 3.2 / S.L;                           // 磨石沿长约 ±3 寸
    const y0 = Math.max(0, Math.floor((u - 3 * sig) * TH)), y1 = Math.min(TH, Math.ceil((u + 3 * sig) * TH));
    const k0 = st.rate * dist;
    const prev = S.stone === 0 ? 0 : STONES[S.stone - 1].to;
    const pp = S.pp;
    for (let y = y0; y < y1; y++) {
      const uu = (y + 0.5) / TH;
      const g = Math.exp(-(((uu - u) / sig) ** 2));
      const k = 1 - Math.exp(-k0 * g * 2.2);
      for (let x = 0; x < TW; x++) {
        const j = y * TW + x;
        const v = (x + 0.5) / TW;
        // 磨石中间压得实、两侧略轻（偏向手指那一侧）
        const side = 1 - 0.35 * Math.abs(v - 0.5) * 2;
        const cur = pp[j];
        if (cur >= st.to) continue;
        // 上一道没磨到：细石头只磨得动一点
        const slow = cur < prev - 0.35 ? 0.12 : 1;
        pp[j] = cur + (st.to - cur) * k * side * slow;
      }
    }
    S.w.setSurface({ pp }, y0, y1);
    // 磨石跟手
    const so = S.stoneObjs[S.stone];
    so.visible = true;
    const W = S.w.mesh.rowW[Math.min(S.w.mesh.rows - 1, Math.round(u * (S.w.mesh.rows - 1)))] || 3;
    so.position.set(S.w.mesh.rowL[Math.min(S.w.mesh.rows - 1, Math.round(u * (S.w.mesh.rows - 1)))] + W / 2, Y0 + hit.y, 1.6);
    so.rotation.set(0, 0, Math.sin(S.t * 9) * 0.04);
    if (dist > 0.05) {
      S.ctx.audio.grind(clamp(dist / 2.5, 0.2, 1), S.stone);
      if (S.stone < 3 && Math.random() < 0.25) S.slurry.emit(new THREE.Vector3(so.position.x + (Math.random() - 0.5) * 2, so.position.y - 1, 1.2), 1, { speed: 2, up: -9, life: 0.7, size: [0.5, 0.9], alpha: 0.35, spread: 1 });
    }
    // 粗磨修形：随粗磨覆盖率收边
    if (S.stone === 0) {
      const now = performance.now();
      if (!S.lastTrim || now - S.lastTrim > 120) { S.lastTrim = now; this.measure(); S.trim = clamp(S.cover[0] / DONE_COVER, 0, 1); S.w.rebuild({ trim: S.trim }); }
    }
    S.dirty = true;
  },

  measure() {
    const st = STONES[S.stone];
    let n = 0;
    const pp = S.pp;
    const th = S.stone === 0 ? 0.9 : st.to - 0.12;   // 粗磨：黑皮磨掉就算
    for (let j = 0; j < pp.length; j += 3) if (pp[j] >= th) n++;
    S.cover[S.stone] = n / Math.ceil(pp.length / 3);
    return S.cover[S.stone];
  },
  commit() {
    const c = this.measure();
    if (S.stone === 0) { S.trim = clamp(c / DONE_COVER, 0, 1); S.w.rebuild({ trim: S.trim }); }
    if (c >= DONE_COVER && S.phase === 'grind') {
      floatWord(S.ctx, S.ctx.w / 2, S.ctx.h * 0.45, S.stone < 3 ? STONES[S.stone].name + '好了' : '光可鉴人', '');
      if (S.stone < STONES.length - 1) setTimeout(() => { if (S.phase === 'grind' && S.cover[S.stone] >= DONE_COVER) this.setStone(S.stone + 1); }, 350);
      else this.toEtch();
    }
  },

  // ---------------- 显纹 / 开刃 ----------------
  toEtch() {
    S.phase = 'etch';
    S.stoneObjs.forEach((o) => { o.visible = false; });
    S.stMeters.forEach((x) => { x.el.classList.remove('on'); x.el.classList.add('done'); });
    S.round.style.display = '';
    S.round.textContent = '显纹'; S.round.append(h('small', {}, '按住上药'));
    S.btnSkip.style.display = '';
    S.btnNext.style.display = 'none';
    S.etchBox.style.display = '';
    S.stonesEl.style.display = 'none';
    S.hint.set('上药显纹？', '', '轻擦一遍：镜里藏纹；擦久了：花纹黑白分明，镜光变哑');
    S.idle = 9;
  },
  skipEtch() { if (S.phase === 'etch') this.toEdge(); },
  hold(on) {
    if (S.phase === 'etch') {
      S.etching = on;
      S.round.classList.toggle('held', on);
      if (on) S.ctx.audio.sfx.etch();
      else if (S.etch > 0.02) setTimeout(() => { if (S.phase === 'etch' && !S.etching) this.toEdge(); }, 900);
    } else if (S.phase === 'edge') {
      S.edging = on;
      S.round.classList.toggle('held', on);
    }
  },
  toEdge() {
    S.phase = 'edge';
    S.etching = false;
    S.btnSkip.style.display = 'none';
    S.etchBox.style.display = 'none';
    S.round.classList.remove('held');
    S.round.textContent = '开刃'; S.round.append(h('small', {}, '按住'));
    S.hint.set('开刃：刃口一线', '', S.etch >= 0.2 ? (S.etch > 0.45 ? '花纹黑白分明' : '镜里藏纹') : '纯镜面，不显纹');
  },
  async finish() {
    if (S.phase !== 'done') return;
    S.phase = 'leaving';
    const pp = S.pp;
    let sum = 0, ok = 0;
    const last = STONES[S.stone].to;
    for (let j = 0; j < pp.length; j++) { sum += pp[j]; if (pp[j] >= last - 0.15) ok++; }
    const mean = sum / pp.length;
    const uniform = ok / pp.length;
    const finish = clamp(mean - 1.2 * Math.max(0, S.etch - 0.45), 0, 4);
    S.b.polish = { finish, uniform, etched: S.etch >= 0.2, etch: S.etch, sharpen: S.sharpen };
    S.ctx.audio.sfx.click();
    await tween(0.3, () => {});
    S.ctx.goto('fittings');
  },

  update(dt) {
    S.t += dt;
    const w = S.w;
    if (S.dirty) {
      S.dirty = false;
      const c = S.cover[S.stone];
      S.stMeters[S.stone].m.set(c / DONE_COVER, Math.round(c * 100) + '%');
    }
    if (!S.drag) S.idle += dt;
    // 闲时缓缓转动：镜面转过灯带时一整面亮起 —— 让人看见磨到了几分
    const swayTarget = (S.idle > 0.8 ? Math.sin(S.t * 0.5) * 0.28 : 0) + 0.18;   // 偏一点角度：剑面映着灯带
    w.group.rotation.y += (swayTarget - w.group.rotation.y) * Math.min(1, dt * (S.idle > 0.8 ? 1.2 : 8));
    if (!S.drag && S.phase === 'grind') S.stoneObjs[S.stone].visible = false;
    if (S.phase === 'etch' && S.etching) {
      S.etch = Math.min(1, S.etch + dt * 0.28);
      w.setSurface({ etch: S.etch });
      S.etchM.set(S.etch, S.etch < 0.2 ? '纹未显' : S.etch <= 0.45 ? '镜里藏纹' : '黑白分明', S.etch > 0.45);
    }
    if (S.phase === 'edge' && S.edging) {
      const before = S.sharpen;
      S.sharpen = Math.min(1, S.sharpen + dt * 0.7);
      if (Math.floor(before * 8) !== Math.floor(S.sharpen * 8)) S.ctx.audio.sfx.edge();
      w.setSurface({ sharpen: S.sharpen });
      w.rebuild({ sharpen: S.sharpen });
      // 刃口一线亮点沿刃走
      const yy = Y0 + S.L * (0.1 + 0.85 * ((S.t * 0.9) % 1));
      S.edgeSpark.emit(new THREE.Vector3((Math.random() < 0.5 ? -1 : 1) * 1.8, yy, 1.5), 1, { speed: 2, up: 0, life: 0.35, size: [0.8, 0.1], alpha: 0.9, spread: 0.2 });
      if (S.sharpen >= 1) {
        S.edging = false; S.phase = 'done';
        S.round.classList.remove('held'); S.round.style.display = 'none';
        S.btnGo.style.display = '';
        S.ctx.audio.sfx.ring(0.7);
        S.hint.set('研磨完成', 'good', '去配装具');
      }
    }
    S.slurry.update(dt);
    S.edgeSpark.update(dt);
    // 相机：剑身占满中段（上面留给磨石进度，下面留给按钮）
    const aspect = S.ctx.w / S.ctx.h;
    const visH = Math.max(S.L * 1.55, 16 / aspect);
    placeCamera(S.camera, new THREE.Vector3(0, Y0 + S.L * 0.5 + visH * 0.021, 0), distFor(visH, S.camera.fov), 0.02);
  },

  resize(w, h2) { S.camera.aspect = w / h2; S.camera.updateProjectionMatrix(); },
  get scene() { return S.scene; },
  get camera() { return S.camera; },
  exit() { S.ctx.audio.grind(0, 0); if (S.w) S.scene.remove(S.w.group); },
};
