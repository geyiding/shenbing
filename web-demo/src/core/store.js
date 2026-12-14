// 存档：钱、铺号、兵器架。兵器只存"重建它所需的最小数据"（坯料 JSON + 装具 + 判定），读档时重建 3D。
const KEY = 'shenbing.forge.v1';

export const state = {
  money: 3000,
  shop: '',          // 铺号（两字），铭在每把兵器的剑根
  forged: 0,         // 第几炉
  orderIdx: 0,
  weapons: [],       // { id, billet, fit, res, date, no }
  seen: {},
};

export function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.v === 1) Object.assign(state, s.data);
  } catch (e) { /* ignore */ }
}
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ v: 1, data: state })); } catch (e) { /* ignore */ }
}
export function reset() {
  state.money = 3000; state.shop = ''; state.forged = 0; state.orderIdx = 0; state.weapons = []; state.seen = {};
  save();
}
