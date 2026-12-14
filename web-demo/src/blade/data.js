// 数据表：兵器、钢材、结构、淬火、回火、装具、品级。纯数据，不依赖 three.js（UrhoX 移植时逐表翻成 Lua）。
// 单位：长度厘米、温度摄氏度、价格"文"。

// ---------------------------------------------------------------------------
// 兵器（图样）。W/T 是目标宽、厚随 s（0 = 剑根，1 = 剑尖）的函数，C 是中线横向偏移（刀的弧度）。
// section：截面形制 —— diamond 菱形（剑，中脊双刃）/ spine 单刃有背（刀）
// ---------------------------------------------------------------------------
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

export const WEAPONS = {
  jian: {
    id: 'jian', name: '剑', full: '青锋长剑', edges: 2, section: 'diamond',
    L: 68, tang: 15, grip: 17,
    // 剑身微收，剑尖如圭（近尖处 8% 收成锋）
    W(s) {
      const base = 3.55 - 0.65 * s;
      if (s < 0.9) return base;
      const k = (s - 0.9) / 0.1;
      return base * Math.sqrt(Math.max(0, 1 - k * k));
    },
    T(s) { return 0.72 - 0.30 * s; },
    C() { return 0; },
    bar: { len: 26, w: 2.6, t: 2.0 },
    desc: '双刃直身，中起脊线。君子之器，重轻灵。',
  },
  dao: {
    id: 'dao', name: '刀', full: '雁翎长刀', edges: 1, section: 'spine',
    L: 70, tang: 16, grip: 19,
    // 雁翎刀：近尖处略宽，刀尖由刃口一侧斜收（单刃）
    W(s) {
      const base = 3.3 + 0.45 * smooth(0.2, 0.82, s);
      if (s < 0.86) return base;
      const k = (s - 0.86) / 0.14;
      return base * Math.max(0, 1 - Math.pow(k, 1.7));
    },
    T(s) { return 0.80 - 0.34 * s; },
    // 刀身后段平直，前段向刀背一侧上挑（单位厘米；正值 = 刀背方向）
    C(s) { return 2.2 * s * s; },
    bar: { len: 27, w: 2.5, t: 2.1 },
    desc: '单刃厚背，刀头上挑。劈砍沉雄，重势。',
  },
};

// ---------------------------------------------------------------------------
// 钢材：古法炼钢 + 现代钢材的影子 + 玄幻材料。
// carbon 含碳（决定能淬多硬）、purity 纯净（决定韧与夹杂）、spirit 灵性
// tint 冷钢底色（线性 RGB，作为金属 F0）、cap 品级上限（0..4 对应 凡铁..神兵）
// pattern：纹理类型；modern：现代原型（给美术/策划参考，不在游戏里出现）
// ---------------------------------------------------------------------------
export const STEELS = [
  { id: 'chao', name: '炒钢', price: 80, carbon: 0.55, purity: 0.42, spirit: 0, cap: 2, pattern: 'fold',
    tint: [0.52, 0.53, 0.55], contrast: 0.30, desc: '炒炼生铁而成，碳匀价廉', modern: '中碳钢（1045 一类）' },
  { id: 'guan', name: '灌钢', price: 180, carbon: 0.82, purity: 0.58, spirit: 0, cap: 3, pattern: 'fold',
    tint: [0.56, 0.57, 0.59], contrast: 0.42, desc: '生熟相灌，硬而能韧', modern: '高碳工具钢（1095 / T10）' },
  { id: 'bin', name: '镔铁', price: 420, carbon: 1.05, purity: 0.70, spirit: 0.1, cap: 4, pattern: 'wootz',
    tint: [0.55, 0.55, 0.56], contrast: 0.75, desc: '西域贡铁，面起螺旋水纹', modern: '乌兹钢（坩埚钢）' },
  { id: 'han', name: '北冥寒铁', price: 900, carbon: 0.88, purity: 0.80, spirit: 0.55, cap: 4, pattern: 'frost', element: '冰',
    tint: [0.55, 0.60, 0.66], contrast: 0.5, glow: [0.35, 0.65, 1.0], noCrack: true, desc: '极北冰渊所出，淬之不裂', modern: '（玄幻）不锈 / 粉末钢的"永不生锈、极稳"' },
  { id: 'yun', name: '天外陨铁', price: 1500, carbon: 0.72, purity: 0.66, spirit: 0.8, cap: 4, pattern: 'meteor', element: '星',
    tint: [0.60, 0.60, 0.62], contrast: 0.9, glow: [0.75, 0.7, 1.0], desc: '流星坠地所得，含星辉之气', modern: '铁镍陨石（维斯台登纹）' },
];
export const steelById = (id) => STEELS.find((s) => s.id === id) || STEELS[0];

// 结构（锻法）：决定要不要折叠、折叠几次合适、有没有夹钢
export const STRUCTURES = [
  { id: 'mono', name: '单钢', folds: [0, 0], ideal: 0, price: 0, desc: '一块钢锻到底，省工省料', tough: 0, beauty: 0 },
  { id: 'bailian', name: '百炼', folds: [3, 12], ideal: 7, price: 60, desc: '反复折叠锻打，去杂成纹', tough: 0.08, beauty: 0.15 },
  { id: 'jia', name: '夹钢', folds: [2, 10], ideal: 5, price: 120, core: true, desc: '熟铁为身、好钢为刃，刚柔相济', tough: 0.18, beauty: 0.12 },
  { id: 'huawen', name: '花纹钢', folds: [4, 12], ideal: 8, price: 160, dual: true, desc: '软硬两钢叠锻，蚀后显纹', tough: 0.1, beauty: 0.35 },
];
export const structById = (id) => STRUCTURES.find((s) => s.id === id) || STRUCTURES[0];

// 淬火介质：severity 急冷程度（越大越硬越易裂），optLift 水淬"拎出"的最佳时刻（秒）
export const QUENCH = [
  { id: 'water', name: '清水', severity: 1.0, risk: 0.55, optLift: [2.0, 3.2], desc: '最硬，也最易淬裂' },
  { id: 'oil', name: '菜籽油', severity: 0.68, risk: 0.18, optLift: [3.5, 99], desc: '稳妥，硬度稍逊' },
  { id: 'spring', name: '寒潭灵泉', severity: 0.95, risk: 0.12, optLift: [2.2, 4.2], desc: '急而不暴，可遇不可求', unlock: 'han' },
];
export const quenchById = (id) => QUENCH.find((q) => q.id === id) || QUENCH[0];

// 回火色（氧化膜颜色随温度）：hard 硬度修正、tough 韧性修正。顺序即加热顺序。
export const TEMPER = [
  { t: 180, name: '未变', col: [0.62, 0.62, 0.62], hard: 0.06, tough: -0.22 },
  { t: 215, name: '淡黄', col: [0.80, 0.72, 0.48], hard: 0.04, tough: -0.08 },
  { t: 240, name: '金黄', col: [0.78, 0.58, 0.24], hard: 0.02, tough: 0.04 },
  { t: 262, name: '古铜', col: [0.58, 0.34, 0.16], hard: 0.0, tough: 0.10 },
  { t: 280, name: '紫', col: [0.40, 0.16, 0.34], hard: -0.04, tough: 0.13 },
  { t: 298, name: '天青', col: [0.14, 0.24, 0.62], hard: -0.1, tough: 0.12 },
  { t: 320, name: '灰蓝', col: [0.30, 0.40, 0.48], hard: -0.22, tough: 0.06 },
];

// 火色尺：温度 → 名称、发光色（线性，已含亮度）。看火是铁匠的第一门功课。
export const HEAT = [
  { t: 450, name: '黑火', col: [0, 0, 0] },
  { t: 560, name: '暗红', col: [0.10, 0.004, 0.0] },
  { t: 680, name: '血红', col: [0.42, 0.028, 0.004] },
  { t: 780, name: '樱红', col: [1.05, 0.11, 0.015] },
  { t: 880, name: '橘红', col: [2.0, 0.42, 0.05] },
  { t: 990, name: '橘黄', col: [3.2, 1.05, 0.16] },
  { t: 1100, name: '金黄', col: [4.4, 2.3, 0.55] },
  { t: 1220, name: '亮黄', col: [5.4, 3.9, 1.6] },
  { t: 1330, name: '白炽', col: [6.2, 5.6, 4.4] },
];
export function heatColor(T, out = [0, 0, 0]) {
  if (T <= HEAT[0].t) { out[0] = out[1] = out[2] = 0; return out; }
  for (let i = 1; i < HEAT.length; i++) {
    if (T <= HEAT[i].t) {
      const a = HEAT[i - 1], b = HEAT[i], k = (T - a.t) / (b.t - a.t);
      out[0] = a.col[0] + (b.col[0] - a.col[0]) * k;
      out[1] = a.col[1] + (b.col[1] - a.col[1]) * k;
      out[2] = a.col[2] + (b.col[2] - a.col[2]) * k;
      return out;
    }
  }
  const c = HEAT[HEAT.length - 1].col; out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; return out;
}
export function heatName(T) {
  let n = HEAT[0].name;
  for (const h of HEAT) if (T >= h.t - 40) n = h.name;
  return n;
}

// 各工序的"火候甜区"（摄氏度）
export const HEAT_ZONES = {
  shape: [900, 1180, '橘红至金黄'],
  weld: [1120, 1280, '金黄至亮黄'],
  quench: [770, 860, '樱红转橘'],
};
export const BURN_T = 1290;      // 过此温度开始烧损（火花四溅、脱碳）
export const CURIE_T = 768;      // 磁石不吸的温度（居里点）

// ---------------------------------------------------------------------------
// 装具：格（护手）、柄、首、穗、鞘。col 为线性 RGB；metal/rough 给 PBR。
// bal 衡、grace 华、spirit 灵 的加成
// ---------------------------------------------------------------------------
export const FITTINGS = {
  guard: [
    { id: 'iron', name: '素铁格', price: 0, col: [0.20, 0.20, 0.21], metal: 1, rough: 0.55, shape: 'plain', grace: 0 },
    { id: 'bronze', name: '云纹铜格', price: 60, col: [0.62, 0.40, 0.20], metal: 1, rough: 0.35, shape: 'cloud', grace: 0.05 },
    { id: 'gold', name: '错金兽面格', price: 220, col: [0.95, 0.70, 0.30], metal: 1, rough: 0.22, shape: 'beast', grace: 0.1 },
    { id: 'jade', name: '灵玉格', price: 480, col: [0.45, 0.72, 0.56], metal: 0, rough: 0.18, shape: 'cloud', jade: true, grace: 0.12, spirit: 0.08 },
  ],
  grip: [
    { id: 'black', name: '黑丝缠柄', price: 0, col: [0.025, 0.022, 0.02], cord: [0.06, 0.05, 0.045], grace: 0 },
    { id: 'red', name: '朱丝缠柄', price: 40, col: [0.05, 0.02, 0.015], cord: [0.42, 0.05, 0.03], grace: 0.03 },
    { id: 'teal', name: '青丝缠柄', price: 40, col: [0.02, 0.03, 0.03], cord: [0.06, 0.18, 0.18], grace: 0.03 },
    { id: 'ray', name: '鲛皮金丝', price: 260, col: [0.72, 0.68, 0.58], cord: [0.80, 0.55, 0.20], skin: true, grace: 0.08, bal: 0.02 },
  ],
  pommel: [
    { id: 'iron', name: '铁首', price: 0, col: [0.20, 0.20, 0.21], metal: 1, rough: 0.5, grace: 0, bal: 0 },
    { id: 'bronze', name: '铜首', price: 40, col: [0.62, 0.40, 0.20], metal: 1, rough: 0.35, grace: 0.03, bal: 0.04 },
    { id: 'jade', name: '白玉首', price: 300, col: [0.82, 0.80, 0.70], metal: 0, rough: 0.2, jade: true, grace: 0.08, bal: 0.03 },
  ],
  tassel: [
    { id: 'none', name: '无穗', price: 0, col: null, grace: 0 },
    { id: 'red', name: '朱红剑穗', price: 20, col: [0.55, 0.04, 0.03], grace: 0.03 },
    { id: 'indigo', name: '黛青剑穗', price: 20, col: [0.04, 0.08, 0.20], grace: 0.03 },
    { id: 'gold', name: '明黄剑穗', price: 60, col: [0.75, 0.50, 0.08], grace: 0.04 },
  ],
  scabbard: [
    { id: 'wood', name: '乌木鞘', price: 0, col: [0.05, 0.035, 0.025], rough: 0.5, metalCol: [0.20, 0.20, 0.21], grace: 0 },
    { id: 'lacquer', name: '朱漆鞘', price: 80, col: [0.30, 0.025, 0.015], rough: 0.18, metalCol: [0.62, 0.40, 0.20], grace: 0.05 },
    { id: 'ray', name: '鲛皮银装鞘', price: 320, col: [0.70, 0.70, 0.66], rough: 0.55, metalCol: [0.90, 0.90, 0.88], skin: true, grace: 0.09 },
  ],
};

// 灵纹（玄幻）：元素、颜色、点阵路径（剑身上的归一化坐标 u 沿长、v 横向）
export const RUNES = [
  { id: 'none', name: '不刻', col: null },
  { id: 'wind', name: '风纹', el: '风', col: [0.55, 1.0, 0.75], price: 120,
    path: [[0.10, 0.5], [0.16, 0.35], [0.22, 0.62], [0.28, 0.38], [0.34, 0.6], [0.40, 0.5]] },
  { id: 'fire', name: '炎纹', el: '火', col: [1.0, 0.45, 0.12], price: 120,
    path: [[0.10, 0.5], [0.17, 0.62], [0.22, 0.44], [0.27, 0.6], [0.30, 0.5], [0.38, 0.52]] },
  { id: 'frost', name: '霜纹', el: '冰', col: [0.45, 0.78, 1.0], price: 120,
    path: [[0.10, 0.5], [0.15, 0.4], [0.20, 0.5], [0.25, 0.6], [0.30, 0.5], [0.36, 0.4], [0.40, 0.5]] },
  { id: 'thunder', name: '雷纹', el: '雷', col: [0.78, 0.66, 1.0], price: 160,
    path: [[0.10, 0.48], [0.16, 0.64], [0.21, 0.40], [0.27, 0.62], [0.32, 0.38], [0.40, 0.52]] },
];
export const runeById = (id) => RUNES.find((r) => r.id === id) || RUNES[0];

// ---------------------------------------------------------------------------
// 品级
// ---------------------------------------------------------------------------
export const GRADES = [
  { id: 'D', name: '凡铁', short: '凡', low: true },
  { id: 'C', name: '良兵', short: '良', low: true },
  { id: 'B', name: '利器', short: '利' },
  { id: 'A', name: '宝器', short: '宝' },
  { id: 'S', name: '神兵', short: '神' },
];
export const UNIQUE_NAME = '传世';
// 神兵异象（兵气）：品级到"神兵"时器灵初醒，周身自带异象。纯数据；画面在 fx/aura.js。
// 来源优先级：玩家刻的灵纹 > 钢材自带的元素 > 兵器本身的性子（刀偏煞、剑偏正）。
//   col  主色（线性，可 > 1 用于发光）    tone 正 / 邪 / 元素（经营侧：正派门派偏好正气，绿林、魔教偏好煞气）
export const AURAS = [
  { id: 'jianqi', name: '剑气', tone: '正', col: [1.0, 0.82, 0.5], desc: '白虹贯日，清光吞吐三寸' },
  { id: 'sha', name: '煞气', tone: '邪', col: [1.0, 0.09, 0.05], desc: '血雾缠锋，未出鞘已叫人胆寒' },
  { id: 'frost', name: '寒气', tone: '冰', col: [0.45, 0.8, 1.0], desc: '霜雾垂落，刃上自生冰花' },
  { id: 'star', name: '星辉', tone: '星', col: [0.62, 0.52, 1.0], desc: '星屑绕身，夜里看得见一条银河' },
  { id: 'thunder', name: '雷霆', tone: '雷', col: [0.62, 0.72, 1.0], desc: '电蛇游走，出鞘有雷鸣' },
  { id: 'fire', name: '炎煞', tone: '火', col: [1.0, 0.42, 0.1], desc: '刃吐火舌，所过草木焦枯' },
  { id: 'wind', name: '风灵', tone: '风', col: [0.5, 1.0, 0.72], desc: '青气回旋，挥之无声' },
];
export const auraById = (id) => AURAS.find((a) => a.id === id) || null;

export const GRADE_CUT = [0.30, 0.50, 0.68, 0.84];   // Q 到品级的分界：<0.30 凡铁 … ≥0.84 神兵

// 委托（Demo 用的几张示例单子；正式版由经营系统生成）
export const ORDERS = [
  { id: 'o1', who: '天枢剑阁 · 外门弟子', name: '沈青梧', weapon: 'jian', want: ['锋', '灵'], minGrade: 2, pay: 900,
    text: '下月剑阁小比，师兄们的剑都比我的好。掌柜的，给我打一柄轻灵些的剑，要快。' },
  { id: 'o2', who: '金鳞镖局 · 镖头', name: '赵铁衣', weapon: 'dao', want: ['韧', '衡'], minGrade: 1, pay: 600,
    text: '走一趟西北，路上不太平。刀要结实，砍不卷、摔不断，花不花的无所谓。' },
  { id: 'o3', who: '万象楼 · 掌眼', name: '苏未晚', weapon: 'jian', want: ['华', '灵'], minGrade: 3, pay: 3200,
    text: '楼里秋拍缺一件压轴。纹要好看，最好……有点来历。' },
];
