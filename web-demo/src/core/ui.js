// 极简 DOM 帮手 + 补间
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const sk in v) { if (sk.startsWith('--')) el.style.setProperty(sk, v[sk]); else el.style[sk] = v[sk]; } }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

export function toast(root, text, cls = '') {
  const t = h('div', { class: 'toast ' + cls }, text);
  root.append(t);
  setTimeout(() => t.remove(), 1800);
}

export const STEP_NAMES = ['备料', '锻打', '淬火', '研磨', '装具', '亮剑'];
export function steps(cur) {
  const el = h('div', { class: 'steps' });
  STEP_NAMES.forEach((n, i) => {
    if (i) el.append(h('span', { class: 'dot' }));
    el.append(h('span', { class: 's' + (i === cur ? ' on' : i < cur ? ' done' : '') }, n));
  });
  return el;
}

export function fmtMoney(n) { return Math.round(n).toLocaleString('en-US'); }

export function modal(root, { title, text, body = null, input = null, ok = '确定', cancel = null, onOk, onCancel }) {
  const inp = input ? h('input', { value: input.value || '', maxlength: input.max || 2, placeholder: input.placeholder || '' }) : null;
  const mask = h('div', { class: 'modal-mask' });
  const close = () => mask.remove();
  const box = h('div', { class: 'modal', onclick: (e) => e.stopPropagation() },
    title ? h('h3', {}, title) : null,
    text ? h('p', {}, text) : null,
    body,
    inp,
    h('div', { class: 'acts' },
      cancel ? h('button', { class: 'btn', onclick: () => { close(); onCancel && onCancel(); } }, cancel) : null,
      ok ? h('button', { class: 'btn primary', onclick: () => { close(); onOk && onOk(inp ? inp.value : undefined); } }, ok) : null,
    ),
  );
  mask.append(box);
  root.append(mask);
  if (inp) setTimeout(() => inp.focus(), 50);
  return close;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const ease = {
  linear: (t) => t,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: (t) => 1 - Math.pow(1 - t, 3),
  in: (t) => t * t * t,
  outBack: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;

// 补间（主循环推进）。tween 返回 Promise；clearTweens 在切环节时清空
const tweens = new Set();
export function tween(dur, fn, easing = ease.inOut) {
  return new Promise((resolve) => {
    const tw = { t: 0, dur, fn, easing, resolve };
    tweens.add(tw);
    fn(easing(0));
  });
}
export function stepTweens(dt) {
  for (const tw of [...tweens]) {
    tw.t += dt;
    const k = Math.min(1, tw.t / tw.dur);
    tw.fn(tw.easing(k));
    if (k >= 1) { tweens.delete(tw); tw.resolve(); }
  }
}
export function clearTweens() { for (const tw of tweens) tw.resolve(); tweens.clear(); }
// 游戏内计时（随主循环推进，切后台不跑）
export function wait(sec) { return tween(sec, () => {}, ease.linear); }
