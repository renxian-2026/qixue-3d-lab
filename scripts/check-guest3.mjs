/* 游客版 v3 验证：NOBOOK 四个原版实验 + 本地兜底 + 54 课网格/查看器
   用法：GUEST_URL=http://localhost:8099/index.html node scripts/check-guest3.mjs */
import { spawn } from 'node:child_process';
import { statSync, writeFileSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..', '游客版');
const SHOT_DIR = path.join(__dirname, '..', 'design', 'exports', 'new');
mkdirSync(SHOT_DIR, { recursive: true });

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
              'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => {
  try { return !!statSync(p); } catch { return false; }
});
if (!EDGE) { console.error('NO_EDGE'); process.exit(1); }

const URL_ = process.env.GUEST_URL || ('file:///' + ROOT.replace(/\\/g, '/') + '/index.html');
const port = 9361;
const edge = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-guest3-' + Date.now(), 'about:blank'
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
await send('Runtime.enable');
const errors = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown')
    errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
};
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: URL_ });
await sleep(6000);

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`); }
}
const demoState = () => ev(`({
  src: document.getElementById('demo-frame').src,
  on: document.getElementById('demo-frame').classList.contains('on'),
  loaderGone: document.getElementById('exp-loader').classList.contains('hidden'),
  altVisible: document.getElementById('exp-loader').classList.contains('slow'),
  barShown: document.getElementById('demo-bar').style.display === 'flex',
  sideShown: document.getElementById('demo-side').style.display === 'flex'
})`);

/* ① 实拍区已删除 */
ok('① 「一套平台教学两端闭环」实拍区已删除', await ev(`!document.querySelector('.nb-shots') && !/教学两端闭环/.test(document.body.textContent)`));

/* ② 课程网格 */
await ev(`document.getElementById('library').scrollIntoView({block:'start'})`);
await sleep(2200);
const grid = await ev(`({
  n: document.querySelectorAll('#course-grid .course-card').length,
  imgs: [...document.querySelectorAll('#course-grid .course-card img')].slice(0,8).filter(i=>i.complete&&i.naturalWidth>0).length
})`);
ok('② 课程网格渲染 54 张卡片', grid.n === 54, String(grid.n));
ok('③ 封面图正常加载（前 8 张）', grid.imgs === 8, JSON.stringify(grid));
await shot('guest3-01-grid.png');

/* ④ 学科筛选 */
await ev(`document.querySelector('#subj-filter [data-sub="chem"]').click()`);
await sleep(400);
const chemN = await ev(`document.querySelectorAll('#course-grid .course-card').length`);
await ev(`document.querySelector('#subj-filter [data-sub="all"]').click()`);
await sleep(300);
ok('④ 化学筛选 = 25 门', chemN === 25, String(chemN));

/* ⑤ 查看器 */
await ev(`document.querySelector('#course-grid .course-card').click()`);
await sleep(2500);
const vw = await ev(`({
  on: document.getElementById('viewer').classList.contains('on'),
  src: document.getElementById('viewer-frame').src,
  title: document.getElementById('viewer-title').textContent,
  locked: document.body.style.overflow === 'hidden'
})`);
ok('⑤ 点击卡片打开查看器', vw.on && vw.locked, JSON.stringify(vw));
ok('⑥ 查看器 iframe 加载本地课件', vw.src.indexOf('/courses/') > -1 && vw.src.slice(-5) === '.html', vw.src.slice(0, 90));
ok('⑦ 查看器标题 = 课件名', vw.title.length > 2, vw.title);
await shot('guest3-02-viewer.png');
await ev(`closeViewer()`);
await sleep(400);
ok('⑧ 查看器可关闭（含 body 解锁）', await ev(`!document.getElementById('viewer').classList.contains('on') && document.body.style.overflow === ''`));

/* ⑨ 科学 = NOBOOK 官方太阳系 */
await ev(`document.getElementById('demo-card').scrollIntoView({block:'center'})`);
await sleep(9000);
let d = await demoState();
ok('⑨ 科学页签 = NOBOOK 官方太阳系 iframe', /solar-system/.test(d.src) && d.on && d.loaderGone, JSON.stringify(d));
ok('⑩ NOBOOK 模式下不显示外挂播放条/侧栏', !d.barShown && !d.sideShown, JSON.stringify(d));
await shot('guest3-03-nobook-sci.png');

/* ⑪ 物理 = 电机拆解 */
await ev(`document.querySelector('#demo-tabs [data-demo="phys"]').click()`);
await sleep(9000);
d = await demoState();
ok('⑪ 物理页签 = NOBOOK 电机拆解实验室', /auto-decompose=1/.test(d.src) && d.on, JSON.stringify(d));
await shot('guest3-04-nobook-phys.png');

/* ⑫ 化学 */
await ev(`document.querySelector('#demo-tabs [data-demo="chem"]').click()`);
await sleep(1500);
const chemSrc = await ev(`document.getElementById('demo-frame').src`);
ok('⑫ 化学页签 = NOBOOK 官方化学实验', /OfficialWebsiteExp\/chem/.test(chemSrc), chemSrc.slice(0, 90));

/* ⑬ 生物 */
await ev(`document.querySelector('#demo-tabs [data-demo="bio"]').click()`);
await sleep(1500);
const bioSrc = await ev(`document.getElementById('demo-frame').src`);
ok('⑬ 生物页签 = NOBOOK 初中生物 3D 资源', /czsw\.nobook\.com/.test(bioSrc) && /3d-res/.test(bioSrc), bioSrc.slice(0, 90));

/* ⑭ 切回科学 */
await ev(`document.querySelector('#demo-tabs [data-demo="sci"]').click()`);
await sleep(1500);
ok('⑭ 切回科学恢复官方太阳系', /solar-system/.test(await ev(`document.getElementById('demo-frame').src`)));

/* ⑮ 手动兜底 → 本地太阳系 3D */
await ev(`document.getElementById('exp-alt').click()`);
await sleep(3000);
const fb = await ev(`({
  canvas: !!document.querySelector('#demo-stage canvas'),
  barShown: document.getElementById('demo-bar').style.display === 'flex',
  planets: document.querySelectorAll('#demo-side button').length,
  loaderGone: document.getElementById('exp-loader').classList.contains('hidden'),
  note: document.getElementById('demo-name').textContent
})`);
ok('⑮ 兜底按钮切换为本地太阳系 3D', fb.canvas && fb.barShown && fb.loaderGone, JSON.stringify(fb));
ok('⑯ 本地太阳系行星侧栏 9 个', fb.planets === 9, String(fb.planets));
await shot('guest3-05-fallback-solar.png');

/* ⑰ 课件墙 */
await ev(`document.getElementById('nb-wall').scrollIntoView({block:'center'})`);
await sleep(1200);
await ev(`document.querySelector('.nb-wall-chip').click()`);
await sleep(1800);
const wallOpen = await ev(`(function(){ var s = document.getElementById('viewer-frame').src || ''; return document.getElementById('viewer').classList.contains('on') && s.indexOf('/courses/') > -1; })()`);
ok('⑰ 课件墙 chip 点击直接打开课件', wallOpen);
await ev(`closeViewer()`);

/* ⑱ 无异常 + 移动端 */
ok('⑱ 无页面运行时异常', errors.length === 0, errors.slice(0, 2).join(' | '));
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await ev(`window.scrollTo(0,0)`);
await sleep(1200);
ok('⑲ 移动端无横向溢出', await ev(`document.documentElement.scrollWidth <= 392`));
await shot('guest3-06-mobile.png');

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
edge.kill();
process.exit(fail ? 1 : 0);
