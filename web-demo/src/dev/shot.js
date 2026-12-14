// 截图工具（无头 Chromium）：node src/dev/shot.js <输出.png> "<URL 参数>" [等待秒] [脚本]
// 例：node src/dev/shot.js /tmp/a.png "stage=compare" 2
// 脚本参数是一段在页面里执行的 JS（可调用 window.__ctx / window.__step）
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const [, , out = '/tmp/shot.png', query = '', waitS = '2', script = '', W = '390', H = '844', DPR = '1'] = process.argv;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const url = 'file://' + root + '/index.html?shot=1&' + query;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: Number(W), height: Number(H) }, deviceScaleFactor: Number(DPR) });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); else if (process.env.LOG) console.log('log:', m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + e.stack));
await page.goto(url);
await page.waitForTimeout(Number(waitS) * 1000);
if (script) {
  try { const r = await page.evaluate(script); if (r !== undefined) console.log('script ->', JSON.stringify(r)); } catch (e) { errors.push('script: ' + e.message); }
  await page.waitForTimeout(600);
}
await page.screenshot({ path: out });
console.log('saved', out);
if (errors.length) console.log(errors.slice(0, 20).join('\n'));
await browser.close();
