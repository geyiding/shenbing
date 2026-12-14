// 判定：淬火结果、回火、研磨 → 五项属性（锋 韧 衡 灵 华）→ 品级、鉴定词、名字、估价。纯函数。
// 原则（沿用《出孤品了》）：随机只做加法，不做毁灭性减法；致命失误一定在鉴定词里说清原因。
import { WEAPONS, steelById, structById, quenchById, TEMPER, GRADES, GRADE_CUT, FITTINGS, runeById, UNIQUE_NAME, auraById } from './data.js';
import { rng, clamp } from './noise.js';
import { shapeMetrics } from './billet.js';

// ---------------------------------------------------------------------------
// 淬火
// ---------------------------------------------------------------------------
/** 入水温度 → 能淬多硬（0..1）、过热程度 */
export function hardenByTemp(T) {
  if (T < 650) return { h: 0.05, over: 0 };
  if (T < 730) return { h: 0.05 + 0.45 * (T - 650) / 80, over: 0 };
  if (T < 770) return { h: 0.5 + 0.5 * (T - 730) / 40, over: 0 };
  if (T <= 870) return { h: 1, over: 0 };
  return { h: 1, over: clamp((T - 870) / 90, 0, 2) };
}

/**
 * 淬火结算。T：入水时刃口温度；hold：在水（油）里待了几秒。
 * 返回 { hard, brittle, risk, cracked, crackAt, close, notes[] }，并写入 b.quench / b.sori
 */
export function quench(b, mediumId, T, hold) {
  const md = quenchById(mediumId);
  const sl = steelById(b.steel);
  const m = shapeMetrics(b);
  const { h, over } = hardenByTemp(T);
  const [a, z] = md.optLift;
  const holdK = hold >= a ? 1 : 0.45 + 0.55 * hold / a;
  const overhold = Math.max(0, hold - z);
  const carbonK = clamp((b.carbon - 0.25) / 0.6, 0.2, 1.1);
  const hard = clamp(h * holdK * (0.62 + 0.38 * md.severity) * carbonK, 0, 1.05);
  let crackMax = 0;
  for (let i = 0; i < b.N; i++) crackMax = Math.max(crackMax, b.crack[i]);
  let risk = md.risk * (1 + 1.1 * over) * (b.clay ? 0.62 : 1)
    + 3.2 * m.thin + 0.22 * Math.min(2, crackMax) + 0.2 * overhold * md.severity
    + (b.carbon > 0.95 ? 0.12 : 0) + 2.2 * m.rough;
  if (sl.noCrack) risk *= 0.25;
  const cracked = risk >= 1;
  // 裂在哪：最薄 / 最冷锻过的地方
  let at = 0.5, worst = -1;
  for (let i = 2; i < b.N - 2; i++) { const s = b.crack[i] + (0.6 - b.t[i]); if (s > worst) { worst = s; at = i / (b.N - 1); } }
  const notes = [];
  if (h < 0.5) notes.push('cold');
  if (over > 0.3) notes.push('overheat');
  if (holdK < 0.85) notes.push('early');
  if (overhold > 0.8) notes.push('overhold');
  const q = { medium: mediumId, T: Math.round(T), hold: Math.round(hold * 10) / 10, hard, brittle: over, risk, cracked, crackAt: at, close: !cracked && risk > 0.72, notes };
  b.quench = q;
  if (WEAPONS[b.weapon].section === 'spine') b.sori = (b.clay ? 1.3 : 0.5) * hard;
  return q;
}

// ---------------------------------------------------------------------------
// 属性
// ---------------------------------------------------------------------------
function hamonStats(b) {
  let mean = 0, varr = 0, wig = 0;
  for (let i = 0; i < b.N; i++) mean += b.hamon[i];
  mean /= b.N;
  for (let i = 0; i < b.N; i++) varr += (b.hamon[i] - mean) ** 2;
  for (let i = 1; i < b.N; i++) wig += Math.abs(b.hamon[i] - b.hamon[i - 1]);
  return { mean, std: Math.sqrt(varr / b.N), wig: wig / (b.N - 1) };
}

export function hamonName(b) {
  if (!b.clay) return '';
  const h = hamonStats(b);
  if (h.std < 0.02) return '直刃';
  if (h.wig < 0.03) return '湾刃';
  if (h.wig < 0.06) return '波纹刃';
  return '乱刃';
}

export function patternName(b) {
  const sl = steelById(b.steel);
  if (sl.pattern === 'wootz') return '螺旋水纹';
  if (sl.pattern === 'meteor') return '星斑冰裂纹';
  if (sl.pattern === 'frost') return '霜花纹';
  if (b.struct === 'mono') return '';
  if (b.struct === 'jia') return '夹钢线';
  const f = b.folds;
  if (b.struct === 'huawen') return ['行云纹', '流水纹', '松针纹', '羽翎纹'][b.seed % 4];
  return f <= 4 ? '松木纹' : f <= 8 ? '流水纹' : '千层云纹';
}

/** 全部判定：返回 { attrs, Q, grade, unique, name, text, price, facts } */
export function appraise(b, fit = {}) {
  const bp = WEAPONS[b.weapon];
  const sl = steelById(b.steel), sr = structById(b.struct);
  const m = shapeMetrics(b);
  const q = b.quench || { hard: 0.3, brittle: 0, cracked: false, medium: 'water', notes: [] };
  const tp = TEMPER[b.temper == null ? 0 : b.temper];
  const po = b.polish || { finish: 1, uniform: 0.5, etched: false, sharpen: 0 };
  const gd = FITTINGS.guard.find((x) => x.id === fit.guard) || FITTINGS.guard[0];
  const gr = FITTINGS.grip.find((x) => x.id === fit.grip) || FITTINGS.grip[0];
  const pm = FITTINGS.pommel.find((x) => x.id === fit.pommel) || FITTINGS.pommel[0];
  const ts = FITTINGS.tassel.find((x) => x.id === fit.tassel) || FITTINGS.tassel[0];
  const sc = FITTINGS.scabbard.find((x) => x.id === fit.scabbard) || FITTINGS.scabbard[0];
  const rn = runeById(fit.rune);
  const hs = hamonStats(b);
  let crackMax = 0;
  for (let i = 0; i < b.N; i++) crackMax = Math.max(crackMax, b.crack[i]);

  const purity = 1 - b.impurity;
  const hardEff = clamp(q.hard * (1 + tp.hard * 1.5), 0, 1.1);
  const finishN = clamp(po.finish / 4, 0, 1);
  const sharp = clamp(0.1 + 0.55 * hardEff + 0.22 * po.sharpen + 0.1 * finishN * po.uniform, 0, 1);
  const tough = clamp(0.3 + 0.32 * purity + sr.tough + tp.tough + (b.clay ? 0.08 : 0)
    - 0.35 * q.brittle - 0.08 * Math.min(2, crackMax) - 2.5 * m.thin - 0.4 * Math.min(1, b.weldFlaw) - 0.3 * Math.min(1, b.burn)
    - (q.hard > 0.9 && !b.clay && q.medium === 'water' ? 0.08 : 0), 0, 1);
  const bal = clamp(0.2 + 0.62 * m.form + (pm.bal || 0) + (gr.bal || 0) + 0.06 * po.uniform, 0, 1);
  let patB;
  if (sl.pattern === 'fold') patB = b.struct === 'mono' ? 0.05 : clamp(b.folds / Math.max(1, sr.ideal), 0, 1.15) * (b.struct === 'huawen' ? 1 : b.struct === 'jia' ? 0.6 : 0.55);
  else patB = 0.85 + 0.15 * clamp(b.folds / 6, 0, 1);
  patB *= po.etched ? 1 : 0.35;
  const hamB = b.clay && q.hard > 0.5 ? clamp(0.55 + 4 * Math.min(hs.std, 0.08) + (hs.wig > 0.08 ? -0.2 : 0), 0, 1) : 0;
  const fitGrace = (gd.grace || 0) + (gr.grace || 0) + (pm.grace || 0) + (ts.grace || 0) + (sc.grace || 0);
  const beauty = clamp(0.08 + 0.42 * patB + 0.22 * finishN * po.uniform + 0.14 * hamB + fitGrace + (fit.inscription ? 0.04 : 0), 0, 1);
  const spirit = clamp(0.05 + 0.75 * (sl.spirit || 0) + (rn.col ? 0.25 : 0) + (q.medium === 'spring' ? 0.1 : 0) + (gd.spirit || 0) + (pm.jade ? 0.04 : 0), 0, 1);

  let Q = 0.27 * sharp + 0.25 * tough + 0.2 * bal + 0.18 * beauty + 0.1 * spirit;
  // 小幅随机只往上加
  const R = rng((b.seed | 0) * 13 + 5);
  Q += 0.02 * R();
  let gi = 0;
  for (let k = 0; k < GRADE_CUT.length; k++) if (Q >= GRADE_CUT[k]) gi = k + 1;
  const capReasons = [];
  if (gi > sl.cap) { gi = sl.cap; capReasons.push('steel'); }
  if (q.cracked) { gi = 0; capReasons.push('crack'); }
  if (crackMax > 1.5 && gi > 1) { gi = 1; capReasons.push('coldcrack'); }
  if (m.fill < 0.8 && gi > 1) { gi = 1; capReasons.push('shape'); }
  const unique = gi === 4 && !!rn.col && Q >= 0.9 && (sl.pattern !== 'fold' || (b.struct !== 'mono' && b.folds >= 7)) && po.etched;
  const attrs = { 锋: Math.round(sharp * 100), 韧: Math.round(tough * 100), 衡: Math.round(bal * 100), 灵: Math.round(spirit * 100), 华: Math.round(beauty * 100) };
  const name = unique ? weaponName(b, rn) : '';
  const text = appraisalText(b, { gi, attrs, q, m, tp, po, unique, crackMax, capReasons, name });
  const base = [60, 200, 620, 1900, 6400][gi];
  const price = Math.round(base * (0.7 + 0.6 * Q) * (unique ? 3 : 1) / 10) * 10;
  const facts = {
    钢材: sl.name, 锻法: sr.name + (b.folds ? ` · ${b.folds}折` : ''), 层数: b.folds ? String(b.layers) : '—',
    淬火: quenchById(q.medium).name + (q.cracked ? '（裂）' : ''), 回火: tp.name, 刃纹: hamonName(b) || '—', 纹: patternName(b) || '—',
  };
  return { attrs, Q, grade: gi, gradeName: unique ? UNIQUE_NAME : GRADES[gi].name, unique, name, text, price, facts, form: m.form };
}

// ---------------------------------------------------------------------------
// 鉴定词：先定调，再说长处，最后点短处（致命失误必须说清楚）
// ---------------------------------------------------------------------------
function pick(R, arr) { return arr[Math.floor(R() * arr.length) % arr.length]; }

function appraisalText(b, ctx) {
  const R = rng((b.seed | 0) * 31 + 7);
  const { gi, attrs, q, m, tp, po, unique, crackMax, capReasons } = ctx;
  const out = [];
  const pat = patternName(b), ham = hamonName(b);
  if (q.cracked) {
    out.push(pick(R, ['淬火时"叮"的一声，刃口自此有了一道裂。', '入水太急，刃上崩出一道细裂，再好的钢也救不回来了。']));
    if (q.notes.includes('overheat')) out.push('火色过了樱红，钢已发粗，经不起这一激。');
    else if (q.notes.includes('overhold')) out.push('在水里停得太久——沸声歇了就该拎出来。');
    else if (m.thin > 0.01) out.push('剑身有几处锻得太薄，裂就从那里起。');
    else out.push('下回不妨覆土，或改用油淬。');
    return out.join('');
  }
  const head = [
    ['锻是锻成了，只是寻常。', '一块铁，勉强有了兵器的样子。'],
    ['中规中矩，可堪一用。', '形制端正，是一把老实的兵器。'],
    ['寒光照人，已是一件利器。', '刃口一线雪亮，出鞘便知不俗。'],
    ['通身莹润，堪称宝器。', '光华内敛，细看处处是功夫。'],
    ['神光离合，此兵已通灵性。', '剑鸣清越，久久不绝——是神兵。'],
  ][gi];
  out.push(unique ? `世间只此一件，当名"${ctx.name}"。` : pick(R, head));
  // 长处
  const best = Object.entries(attrs).sort((x, y) => y[1] - x[1])[0][0];
  const praise = {
    锋: ['吹毛可断。', '锋口极利，削铁如泥。'],
    韧: ['弯而能复，久战不卷。', '刚柔相济，砍不卷、摔不断。'],
    衡: ['重心恰在格前三指，挥之如臂使指。', '长短轻重恰到好处。'],
    灵: ['握之隐隐生寒，似有灵性。', '剑身微光流转，非凡铁可比。'],
    华: ['纹理华美，可作镇店之宝。', '一身好纹，赏玩亦宜。'],
  }[best];
  if (gi >= 2) out.push(pick(R, praise));
  if (pat && po.etched) out.push(`身起${pat}${ham ? '，' + ham + '如远山含雾' : ''}。`);
  else if (ham && gi >= 2) out.push(`${ham}一道，隐约可见。`);
  // 短处（最多一条）
  const flaws = [];
  if (capReasons.includes('steel')) flaws.push(`惜乎${steelById(b.steel).name}料性所限，难再更上一层。`);
  if (capReasons.includes('coldcrack') || crackMax > 1) flaws.push('冷锻留下了暗裂，经不起大力劈砍。');
  if (capReasons.includes('shape') || m.fill < 0.85) flaws.push('剑身有几处没锻足，磨出来便凹了进去。');
  if (q.notes.includes('cold')) flaws.push('淬火时火候不到，刃口偏软。');
  else if (q.notes.includes('early')) flaws.push('拎出得早了些，没淬透。');
  if (b.weldFlaw > 0.3) flaws.push('折叠时锻接不牢，身上有几道夹灰。');
  if (b.burn > 0.3) flaws.push('炉火过旺，钢被烧伤，起了麻点。');
  if (b.impurity > 0.35) flaws.push('杂质未尽，身上黑星点点。');
  if (po.uniform < 0.6) flaws.push('研磨不匀，光泽深一块浅一块。');
  if (!po.etched && b.struct !== 'mono') flaws.push('未经显纹，好纹藏在里面没出来。');
  if (tp.tough < 0 && gi >= 1) flaws.push('回火不足，硬则硬矣，只怕易崩。');
  if (q.close) flaws.push('淬火时险些开裂，算是运气好。');
  if (flaws.length) out.push(flaws[0]);
  return out.join('');
}

// ---------------------------------------------------------------------------
// 名字（传世兵器自动得名；也给铭文作建议）
// ---------------------------------------------------------------------------
const NAME_A = ['秋', '寒', '青', '流', '惊', '断', '孤', '照', '听', '凝', '碎', '霜', '烟', '夜', '沧', '素', '疏', '澄', '归', '长', '鸣', '星', '雪', '云'];
const NAME_B = ['水', '霜', '影', '鸿', '光', '星', '云', '雪', '月', '岚', '虹', '川', '汐', '澜', '泓', '弦', '晖', '雨', '烬', '尘'];
const EL_A = { 风: ['疏', '归', '长', '流', '听'], 火: ['赤', '焚', '朱', '烬', '炎'], 冰: ['寒', '霜', '凝', '雪', '澄'], 雷: ['惊', '鸣', '断', '霆', '震'], 星: ['星', '照', '夜', '长', '沧'] };
export function weaponName(b, rn) {
  const R = rng((b.seed | 0) * 101 + 17);
  const el = rn && rn.el ? rn.el : steelById(b.steel).element;
  const A = el && EL_A[el] ? EL_A[el] : NAME_A;
  let a = pick(R, A), c = pick(R, NAME_B);
  if (a === c) c = pick(R, NAME_B);
  return a + c;
}
export function nameSuggestions(seed, n = 4) {
  const R = rng(seed * 7 + 1);
  const out = new Set();
  while (out.size < n) out.add(pick(R, NAME_A) + pick(R, NAME_B));
  return [...out];
}

/** 委托验收：返回 { ok, line } */
export function judgeOrder(order, res, weapon) {
  if (!order) return null;
  if (weapon !== order.weapon) return { ok: false, line: '我要的不是这个……' };
  if (res.grade < order.minGrade) return { ok: false, line: `这……还差些火候。我要的至少是${GRADES[order.minGrade].name}。` };
  const lows = order.want.filter((k) => res.attrs[k] < 55);
  if (lows.length) return { ok: true, partial: true, line: `能用。只是${lows.join('、')}上差了点意思，价钱得打个折。` };
  return { ok: true, line: res.unique ? '这……这是传世之物！多少钱我都认。' : '好！就是它了。' };
}

// ---------------------------------------------------------------------------
// 神兵异象：只有神兵有。灵纹 > 钢材元素 > 兵器性子。fit.aura 可强行指定（如日后"血淬"之类的特殊工艺）。
// ---------------------------------------------------------------------------
const RUNE_AURA = { fire: 'fire', frost: 'frost', thunder: 'thunder', wind: 'wind' };
const ELEM_AURA = { '冰': 'frost', '星': 'star' };
export function auraFor(b, fit = {}, grade = 0) {
  if (grade < 4) return null;
  if (fit.aura && auraById(fit.aura)) return fit.aura;
  if (fit.rune && RUNE_AURA[fit.rune]) return RUNE_AURA[fit.rune];
  const el = steelById(b.steel).element;
  if (el && ELEM_AURA[el]) return ELEM_AURA[el];
  return WEAPONS[b.weapon].section === 'spine' ? 'sha' : 'jianqi';
}
