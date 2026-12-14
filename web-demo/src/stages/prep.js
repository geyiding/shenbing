// 备料（2D 页）：接委托 → 选兵器 / 钢材 / 锻法 → 开炉。
// 这页在正式版里属于"经营"那一侧（2D），Demo 只保留够用的一屏。
import { h, steps, fmtMoney, toast } from '../core/ui.js';
import { ORDERS, STEELS, STRUCTURES, WEAPONS, GRADES } from '../blade/data.js';
import { startSession } from './session.js';

const NAMES = { jian: '剑', dao: '刀' };
const STEEL_CSS = {
  chao: 'linear-gradient(180deg,#77787a,#4a4b4d)',
  guan: 'linear-gradient(180deg,#8d8f93,#55575b)',
  bin: 'repeating-linear-gradient(115deg,#6e6f71 0 5px,#9a9b9d 5px 8px,#5d5e60 8px 13px)',
  han: 'linear-gradient(180deg,#a9c3dc,#5c7690)',
  yun: 'repeating-linear-gradient(60deg,#6b6c70 0 4px,#a6a7ab 4px 6px), linear-gradient(#555,#333)',
};

export default {
  async enter(ctx) {
    ctx.bg.className = 'bg-paper';
    const st = ctx.store.state;
    const S = { orderOn: true, order: ORDERS[st.orderIdx % ORDERS.length], weapon: null, steel: 'guan', struct: 'bailian' };
    S.weapon = S.order.weapon;
    const page = h('div', { class: 'page' });
    const top = h('div', { class: 'topbar' }, steps(0), h('div', { class: 'money' }, h('b', {}, fmtMoney(st.money)), '文'));
    ctx.ui.append(page, top);

    const render = () => {
      page.innerHTML = '';
      // ---- 委托 ----
      const o = S.order;
      const orderCard = h('div', { class: 'order' + (S.orderOn ? '' : ' off'), style: { opacity: S.orderOn ? 1 : 0.45 } },
        h('div', { class: 'who' }, o.who),
        h('div', { class: 'nm' }, o.name),
        h('div', { class: 'pay' }, `酬 ${fmtMoney(o.pay)} 文`),
        h('div', { class: 'tx' }, o.text),
        h('div', { class: 'req' },
          h('span', { class: 'k' }, NAMES[o.weapon]),
          h('span', { class: 'k' }, `至少${GRADES[o.minGrade].name}`),
          ...o.want.map((k) => h('span', {}, `重${k}`)),
        ),
        h('div', { class: 'swap', onclick: () => { st.orderIdx++; ctx.store.save(); S.order = ORDERS[st.orderIdx % ORDERS.length]; if (S.orderOn) S.weapon = S.order.weapon; render(); } }, '换一单 ›'),
      );
      page.append(h('div', { class: 'sec' },
        h('div', { class: 'sec-h' }, h('span', { class: 't' }, '委托'), h('span', { class: 'n', onclick: () => { S.orderOn = !S.orderOn; render(); }, style: { pointerEvents: 'auto', cursor: 'pointer' } }, S.orderOn ? '不接，自己打一把 ›' : '接下这单 ›')),
        orderCard));
      // ---- 兵器 ----
      const wg = h('div', { class: 'grid2' });
      for (const id of ['jian', 'dao']) {
        const locked = S.orderOn && S.order.weapon !== id;
        wg.append(h('div', { class: 'card wpn' + (S.weapon === id ? ' on' : '') + (locked ? ' lock' : ''), onclick: () => { if (locked) { toast(ctx.ui, '委托要的是' + NAMES[S.order.weapon]); return; } S.weapon = id; render(); } },
          sil(id),
          h('div', {}, h('div', { class: 'nm' }, WEAPONS[id].full), h('div', { class: 'ds' }, WEAPONS[id].desc || ''))));
      }
      page.append(h('div', { class: 'sec' }, h('div', { class: 'sec-h' }, h('span', { class: 't' }, '兵器')), wg));
      // ---- 钢材 ----
      const sg = h('div', { class: 'grid2' });
      for (const sl of STEELS) {
        sg.append(h('div', { class: 'card' + (S.steel === sl.id ? ' on' : ''), onclick: () => { S.steel = sl.id; render(); } },
          h('div', { class: 'ingot', style: { background: STEEL_CSS[sl.id] } }),
          h('div', { class: 'tag' }, '上限 ' + GRADES[sl.cap].name),
          h('div', { class: 'nm' }, sl.name),
          h('div', { class: 'ds' }, sl.desc),
          h('div', { class: 'pr' }, fmtMoney(sl.price) + ' 文')));
      }
      page.append(h('div', { class: 'sec' }, h('div', { class: 'sec-h' }, h('span', { class: 't' }, '钢材'), h('span', { class: 'n' }, '料定上限，手艺定成色')), sg));
      // ---- 锻法 ----
      const tg = h('div', { class: 'grid2' });
      for (const sr of STRUCTURES) {
        tg.append(h('div', { class: 'card' + (S.struct === sr.id ? ' on' : ''), onclick: () => { S.struct = sr.id; render(); } },
          h('div', { class: 'nm' }, sr.name),
          h('div', { class: 'ds' }, sr.desc),
          h('div', { class: 'ds', style: { color: 'var(--text-3)' } }, sr.folds[1] ? `折叠 ${sr.folds[0]}–${sr.folds[1]} 次，宜 ${sr.ideal}` : '不折叠'),
          h('div', { class: 'pr' }, sr.price ? `炭火 ${sr.price} 文` : '—')));
      }
      page.append(h('div', { class: 'sec' }, h('div', { class: 'sec-h' }, h('span', { class: 't' }, '锻法')), tg));
      // ---- 合计 ----
      const cost = STEELS.find((x) => x.id === S.steel).price + STRUCTURES.find((x) => x.id === S.struct).price;
      page.append(h('div', { class: 'sumrow' }, h('span', {}, '料钱 + 炭火'), h('span', {}, h('b', {}, fmtMoney(cost)), ' 文')));
      bar.querySelector('.go').disabled = cost > st.money;
      S.cost = cost;
    };
    const bar = h('div', { class: 'bottombar solid' },
      h('button', { class: 'btn ghost', onclick: () => ctx.goto('rack') }, '回兵器架'),
      h('button', { class: 'btn primary grow go', onclick: () => {
        if (S.cost > st.money) { toast(ctx.ui, '钱不够', 'warn'); return; }
        st.money -= S.cost; st.forged++; ctx.store.save();
        startSession(ctx, { order: S.orderOn ? S.order : null, weapon: S.weapon, steel: S.steel, struct: S.struct, cost: S.cost });
        ctx.audio.sfx.coins();
        ctx.goto('forge');
      } }, '开 炉'),
    );
    ctx.ui.append(bar);
    render();
  },
};

/** 兵器剪影（SVG） */
function sil(id) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 34 64');
  svg.setAttribute('class', 'sil');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', id === 'jian'
    ? 'M17 2 L19.5 8 L19.5 44 L14.5 44 L14.5 8 Z M9 44 L25 44 L25 46.5 L9 46.5 Z M15.5 46.5 L18.5 46.5 L18.5 58 L15.5 58 Z M14 58 L20 58 L20 61 L14 61 Z'
    : 'M12 44 L12 10 Q13 3 20 2 Q19 9 19.5 20 L19.5 44 Z M8 44 L24 44 L24 46.5 L8 46.5 Z M14 46.5 L18 46.5 L18 58 L14 58 Z M16 58 m-3 2 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0');
  p.setAttribute('fill', 'rgba(236,228,214,0.75)');
  svg.append(p);
  return svg;
}
