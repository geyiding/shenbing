// 数值模拟：用"贪心玩家"把坯敲成型，看要几锤、几次回炉，用于调 K / R / 冷却速率。
import * as B from '../blade/billet.js';
import { WEAPONS } from '../blade/data.js';

function play(weapon, policy = 'greedy', verbose = false) {
  const b = B.createBillet({ weapon, steel: 'guan', struct: 'mono' });
  b.T.fill(1150);
  const bp = WEAPONS[weapon];
  let time = 0, reheats = 0, hits = 0;
  const xs = new Float64Array(b.N);
  for (let step = 0; step < 400; step++) {
    const m = B.shapeMetrics(b);
    if (m.fill > 0.97 || hits > 300) break;
    if (B.avgTemp(b) < 880) { // 回炉
      let t = 0; while (B.avgTemp(b) < 1120 && t < 30) { B.heatStep(b, 0.1, true, 1250); t += 0.1; }
      time += t + 2; reheats++;
    }
    B.stationX(b, xs);
    // 找最缺的位置
    let bx = 0, bd = -1e9;
    const L = B.length(b);
    for (let k = 0; k < 50; k++) {
      const x = (k + 0.5) / 50 * Math.min(L, bp.L * 1.02);
      const W = B.targetW(b, x), w = B.sampleAt(b, b.w, x, xs);
      const t = B.sampleAt(b, b.t, x, xs), Tt = B.targetT(b, x);
      let d = (W - w) / Math.max(0.3, W) + 0.5 * (t - Tt) / Tt;
      if (x > L - 3) d += 0.4 * (1 - L / bp.L) * 3;
      if (d > bd) { bd = d; bx = x; }
    }
    const big = m.fill < 0.85;
    const hm = big ? B.HAMMERS.big : B.HAMMERS.small;
    B.hit(b, bx, hm, 0.9);
    B.heatStep(b, hm.raise + 0.05, false, 0);
    time += hm.raise + 0.05; hits++;
  }
  const m = B.shapeMetrics(b);
  console.log(weapon, 'hits', hits, 'reheats', reheats, 'time', time.toFixed(0) + 's', 'L', m.L.toFixed(1), 'fill', m.fill.toFixed(3), 'over', m.over.toFixed(3), 'rough', m.rough.toFixed(3), 'thin', m.thin.toFixed(3), 'thick', m.thick.toFixed(3), 'form', m.form.toFixed(3));
  if (verbose) {
    B.stationX(b, xs);
    for (let i = 0; i < b.N; i += 3) console.log(i, xs[i].toFixed(1), 'w', b.w[i].toFixed(2), '/', B.targetW(b, xs[i]).toFixed(2), 't', b.t[i].toFixed(2), '/', B.targetT(b, xs[i]).toFixed(2));
  }
}
play('jian', 'greedy', true);
play('dao');
// 冷却曲线
const b = B.createBillet({ weapon: 'jian' }); b.T.fill(1150);
let t = 0; while (B.avgTemp(b) > 800) { B.heatStep(b, 0.1, false, 0); t += 0.1; }
console.log('bar cool 1150->800', t.toFixed(1) + 's');
b.t.fill(0.6); b.T.fill(1150); t = 0; while (B.avgTemp(b) > 800) { B.heatStep(b, 0.1, false, 0); t += 0.1; }
console.log('blade cool 1150->800', t.toFixed(1) + 's');
b.t.fill(2.0); b.T.fill(25); t = 0; let f = 980; while (B.avgTemp(b) < 1150 && t < 60) { f = B.furnaceStep(f, 0.1, true); B.heatStep(b, 0.1, true, f); t += 0.1; }
console.log('bar heat 25->1150 with bellows', t.toFixed(1) + 's, furnace', f.toFixed(0));
