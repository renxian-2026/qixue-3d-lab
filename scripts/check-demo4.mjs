/* 第二屏四个 NOBOOK 实验验证：tabs 切换 / iframe src / loader 淡入
   用法：QX_PORT=8081 node scripts/check-demo4.mjs */
import { spawn } from 'node:child_process';
import { statSync, writeFileSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = path.join(__dirname, '..', 'design', 'exports', 'new');
mkdirSync(SHOT_DIR, { recursive: true });

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
              'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => {
  try { return !!statSync(p); } catch { return false; }
});
if (!EDGE) { console.error('NO_EDGE'); process.exit(1); }

const PORT = process.env.QX_PORT || 8080;
const port = 9351;
const edge = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-demo4-' + Date.now(), 'about:blank'
], { stdio: 'ignore' });

async function getWs() {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const page = (await r.json()).find(t => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(300);
  }
  throw new Error('no CDP');
}
let ws = new WebSocket(await getWs());
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval err');
  return r.result?.result?.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.result.data, 'base64'));
};
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `http://localhost:${PORT}/` });
await sleep(3000);

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`); }
}

/* 滚到第二屏触发懒加载（外网课件加载较慢，多等一会） */
await ev(`document.getElementById('demo-card').scrollIntoView({ block: 'center' })`);
await sleep(12000);

const state0 = await ev(`({
  tabs: document.querySelectorAll('#demo-tabs button').length,
  cur: document.querySelector('#demo-tabs button.on').dataset.demo,
  src: document.getElementById('demo-frame').src,
  loaderHidden: document.getElementById('exp-loader').classList.contains('hidden'),
  geoGone: !document.querySelector('#demo-tabs [data-demo="geo"]')
})`);
ok('① 学科 tabs = 4 个（科学/物理/化学/生物，无地理）', state0.tabs === 4 && state0.geoGone, JSON.stringify(state0));
ok('② 默认装载科学实验（nobook 太阳系）', /nobook\.com\/science\/courses\/solar-system/.test(state0.src), state0.src);
ok('③ 装载完成后 loader 淡出', state0.loaderHidden);
await shot('demo4-01-sci.png');

/* 切物理 → 电机拆解实验室 */
await ev(`document.querySelector('#demo-tabs [data-demo="phys"]').click()`);
await sleep(2200);
const s1 = await ev(`({ src: document.getElementById('demo-frame').src, loaderText: document.querySelector('.exp-loader .loader-text').textContent })`);
ok('④ 物理页签装载电机拆解实验室（auto-decompose）', /nobook\.com\/labs\/phy\/index\.html\?auto-decompose=1/.test(s1.src), s1.src);
await sleep(3000);
await shot('demo4-02-phys.png');

/* 切化学 */
await ev(`document.querySelector('#demo-tabs [data-demo="chem"]').click()`);
await sleep(2200);
const s2 = await ev(`({ src: document.getElementById('demo-frame').src, loaderText: document.querySelector('.exp-loader .loader-text').textContent })`);
ok('⑤ 化学页签装载 NOBOOK 化学实验', /OfficialWebsiteExp\/chem/.test(s2.src), s2.src);
await sleep(2500);
await shot('demo4-03-chem.png');

/* 切生物 */
await ev(`document.querySelector('#demo-tabs [data-demo="bio"]').click()`);
await sleep(2200);
const s3 = await ev(`({ src: document.getElementById('demo-frame').src })`);
ok('⑥ 生物页签装载 NOBOOK 生物 3D 资源', /biologyres\/html\/cz\/3d-res/.test(s3.src), s3.src);
await sleep(2500);
await shot('demo4-04-bio.png');

/* 切回科学恢复正常 */
await ev(`document.querySelector('#demo-tabs [data-demo="sci"]').click()`);
await sleep(2200);
const s4 = await ev(`document.getElementById('demo-frame').src`);
ok('⑦ 切回科学实验正常', /solar-system/.test(s4), s4);

/* 移动端截图 */
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await ev(`document.getElementById('demo-card').scrollIntoView({ block: 'center' })`);
await sleep(1500);
const mOverflow = await ev(`document.documentElement.scrollWidth <= 392`);
ok('⑧ 移动端演示卡无横向溢出', mOverflow);
await shot('demo4-05-mobile.png');

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
edge.kill();
process.exit(fail ? 1 : 0);
