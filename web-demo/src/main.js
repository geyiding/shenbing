// 我在武侠世界卖兵器 · 兵器锻造 Demo
// 兵器架 → 接单备料 → 锻打（炼 / 成型）→ 淬火（覆土 / 加热 / 入水 / 回火）→ 研磨（磨 / 显纹 / 开刃）→ 装具 → 亮剑
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import './style.css';
import { buildEnv } from './env.js';
import { stepTweens, clearTweens, sleep } from './core/ui.js';
import * as audio from './core/audio.js';
import * as store from './core/store.js';

import rack from './stages/rack.js';
import prep from './stages/prep.js';
import forge from './stages/forge.js';
import quench from './stages/quench.js';
import polish from './stages/polish.js';
import fittings from './stages/fittings.js';
import reveal from './stages/reveal.js';
import viewer from './stages/viewer.js';
import compare from './stages/compare.js';

const STAGES = { rack, prep, forge, quench, polish, fittings, reveal, viewer, compare };

const app = document.getElementById('app');
const canvas = document.getElementById('gl');
const ui = document.getElementById('ui');
const bg = document.getElementById('bg');
const cover = document.getElementById('cover');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: /shot=1/.test(location.search) });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
// 与 UrhoX 一致：ACES 色调映射（ciqi 网页版用 Neutral、引擎用 ACES，移植时对不上，这里一开始就统一）
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.setClearColor(0x000000, 0);

// 泛光：UrhoX 默认渲染管线自带 BloomHDR（线性 HDR → 泛光 → ACES），这里用 UnrealBloomPass 对齐。
// 阈值定在 5（线性亮度）：环境灯带 k ≤ 4.5，所以镜面兵器映出的光再亮也不溢光 —— 凡兵不发光；
// 只有神兵异象（剑芒、刃光、星芒、电蛇…）和炽铁用 > 5 的亮度，才会晕开。?bloom=0 关闭。
const bloomOn = ctxQ('bloom') !== '0';
let composer = null, renderPass = null, bloomPass = null;
if (bloomOn) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt);
  renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
  bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.65, 0.45, 5.0);
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
}
function ctxQ(k) { return new URLSearchParams(location.search).get(k); }

const ctx = {
  renderer, ui, bg, app,
  env: { studio: buildEnv(renderer, 'studio'), forge: buildEnv(renderer, 'forge') },
  w: 1, h: 1,
  session: null,
  store,
  audio,
  goto,
  stage: null,
  stageName: '',
  q: new URLSearchParams(location.search),
  bloom: bloomPass,
  render(scene, camera) {
    if (!composer) { renderer.render(scene, camera); return; }
    renderPass.scene = scene; renderPass.camera = camera;
    composer.render();
  },
};
window.__ctx = ctx;
if (/shot=1/.test(location.search)) window.THREE = THREE;   // 调试截图脚本用

function resize() {
  const r = app.getBoundingClientRect();
  ctx.w = Math.max(1, r.width); ctx.h = Math.max(1, r.height);
  renderer.setSize(ctx.w, ctx.h, false);
  if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(ctx.w, ctx.h); }
  if (ctx.stage && ctx.stage.resize) ctx.stage.resize(ctx.w, ctx.h);
}
window.addEventListener('resize', resize);

let busy = false;
async function goto(name, data = {}, { fade = true } = {}) {
  if (busy) return;
  busy = true;
  if (fade && ctx.stage) { cover.classList.add('on'); await sleep(380); }
  if (ctx.stage && ctx.stage.exit) ctx.stage.exit();
  clearTweens();
  audio.stopLoops();
  ui.innerHTML = '';
  bg.className = '';
  const st = STAGES[name];
  ctx.stage = null;
  ctx.stageName = name;
  resize();
  await st.enter(ctx, data);
  ctx.stage = st;
  if (st.resize) st.resize(ctx.w, ctx.h);
  cover.classList.remove('on');
  busy = false;
}

// ---------------- 输入 ----------------
function local(e) {
  const r = app.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top, nx: ((e.clientX - r.left) / r.width) * 2 - 1, ny: -((e.clientY - r.top) / r.height) * 2 + 1, id: e.pointerId, t: performance.now() / 1000 };
}
let activePointer = null;
app.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (e.target.closest('button, .card, .btn, .tabs, .menu, .modal, input, .iconbtn, .chip, .order, .pass')) return;
  activePointer = e.pointerId;
  try { app.setPointerCapture(e.pointerId); } catch (err) { /* */ }
  ctx.stage && ctx.stage.down && ctx.stage.down(local(e));
});
app.addEventListener('pointermove', (e) => {
  if (activePointer !== e.pointerId) { ctx.stage && ctx.stage.hover && ctx.stage.hover(local(e)); return; }
  ctx.stage && ctx.stage.move && ctx.stage.move(local(e));
});
const up = (e) => {
  if (activePointer !== e.pointerId) return;
  activePointer = null;
  ctx.stage && ctx.stage.up && ctx.stage.up(local(e));
};
app.addEventListener('pointerup', up);
app.addEventListener('pointercancel', up);
for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, () => audio.unlock(), { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) audio.stopLoops(); });

// ---------------- 主循环 ----------------
let last = performance.now();
let simSpeed = Number(ctx.q.get('speed') || 1);
const manual = ctx.q.get('manual') === '1';   // 截图脚本：只靠 __step 推进，主循环只跑一帧
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000) * simSpeed;
  last = now;
  stepTweens(dt);
  const st = ctx.stage;
  if (st) {
    st.update && st.update(dt, now / 1000);
    if (st.scene && st.camera) ctx.render(st.scene, st.camera);
    else renderer.clear();
  }
  if (!manual) requestAnimationFrame(frame);
}
// 调试：手动推进（无头截图时 rAF 不可靠）
window.__step = (sec = 0.1, n = 1) => {
  for (let i = 0; i < n; i++) { stepTweens(sec); ctx.stage && ctx.stage.update && ctx.stage.update(sec, performance.now() / 1000); }
  if (ctx.stage && ctx.stage.scene) ctx.render(ctx.stage.scene, ctx.stage.camera);
};

store.load();
resize();
async function fontsReady() {
  try {
    await Promise.race([
      Promise.all(['400 16px "CGP Serif"', '600 16px "CGP Serif"', '400 16px "CGP Brush"'].map((f) => document.fonts.load(f, '兵剑'))),
      sleep(2500),
    ]);
  } catch (e) { /* 系统字兜底 */ }
}
const startStage = STAGES[ctx.q.get('stage')] ? ctx.q.get('stage') : 'rack';
fontsReady().then(() => goto(startStage, {}, { fade: false })).then(() => requestAnimationFrame(frame));
