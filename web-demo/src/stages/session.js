// 一炉的会话：从"备料"到"亮剑"共用同一块坯料（b）和同一个 3D 兵器（w）。
// ?stage=xxx 直跳调试时，按该环节需要的前置状态造一块现成坯（见 debugSession）。
import { createBillet, finishShape } from '../blade/billet.js';
import { makePreset } from '../blade/presets.js';
import { quench as doQuench } from '../blade/quality.js';
import { Weapon } from '../blade/weapon.js';
import { ORDERS, steelById, structById } from '../blade/data.js';

export function startSession(ctx, { order = null, weapon, steel, struct, cost = 0 }) {
  endSession(ctx);
  const seed = (Date.now() % 100000) + Math.floor(Math.random() * 1000);
  ctx.session = { order, weapon, steel, struct, seed, cost, b: createBillet({ weapon, steel, struct, seed }), w: null, fit: null, medium: 'water' };
  return ctx.session;
}

export function endSession(ctx) {
  const s = ctx.session;
  if (s && s.w && !s.keepWeapon) s.w.dispose();
  ctx.session = null;
}

/** 本炉的 3D 兵器（没有就按坯料建一个） */
export function sessionWeapon(ctx) {
  const s = ctx.session;
  if (!s.w) s.w = new Weapon(s.b, { withTang: true });
  return s.w;
}

/** 调试直跳：按环节造前置状态 */
export function debugSession(ctx, stage) {
  if (ctx.session) return ctx.session;
  const q = ctx.q;
  const weapon = q.get('w') === 'dao' ? 'dao' : 'jian';
  const steel = q.get('steel') || 'guan';
  const struct = q.get('struct') || 'bailian';
  const order = q.get('order') != null ? ORDERS[Number(q.get('order')) % ORDERS.length] : null;
  const cost = steelById(steel).price + structById(struct).price;
  if (stage === 'forge') return startSession(ctx, { order, weapon, steel, struct, cost });
  // 之后的环节：用预置坯（形状已成），再按环节补齐 淬火 / 回火 / 研磨
  const s = startSession(ctx, { order, weapon, steel, struct, cost });
  const b = makePreset({ weapon, steel, struct, folds: struct === 'mono' ? 0 : 7, grade: 3, seed: s.seed });
  b.quench = null; b.temper = null; b.polish = null; b.clay = false; b.sori = 0;
  b.hamon.fill(0.34);
  finishShape(b);
  s.b = b;
  if (stage === 'quench') return s;
  b.clay = true;
  for (let i = 0; i < b.N; i++) b.hamon[i] = 0.34 + 0.07 * Math.sin(i / (b.N - 1) * 22 + s.seed);
  doQuench(b, 'water', 815, 2.6);
  b.temper = 3;
  if (stage === 'polish') return s;
  b.polish = { finish: 4, uniform: 0.95, etched: true, etch: 0.3, sharpen: 1 };
  return s;
}
