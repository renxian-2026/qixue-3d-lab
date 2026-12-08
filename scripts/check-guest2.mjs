/* 游客版 v2 验证：实拍区已删 / 54 课网格+筛选+查看器 / 演示区本地实验
   用法：GUEST_URL=http://localhost:8099/index.html node scripts/check-guest2.mjs */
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
const port = 9359;
const edge = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-guest2-' + Date.now(), 'about:blank'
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

/* ① 实拍区已删除 */
const gone = await ev(`!document.querySelector('.nb-shots') && !/教学两端闭环/.test(document.body.textContent)`);
ok('① 「一套平台教学两端闭环」实拍区已删除', gone);

/* ② 课程网格 54 门 + 封面加载 */
await ev(`document.getElementById('library').scrollIntoView({block:'start'})`);
await sleep(2500);
const grid = await ev(`({
  n: document.querySelectorAll('#course-grid .course-card').length,
  imgs: [...document.querySelectorAll('#course-grid .course-card img')].slice(0,8).filter(i=>i.complete&&i.naturalWidth>0).length,
  coverUrl: document.querySelector('#course-grid .course-card img')?.getAttribute('src')
})`);
ok('② 课程网格渲染 54 张卡片', grid.n === 54, String(grid.n));
ok('③ 封面图正常加载（前 8 张）', grid.imgs === 8, JSON.stringify(grid));
await shot('guest2-01-grid.png');

/* ④ 学科筛选 */
await ev(`document.querySelector('#subj-filter [data-sub="chem"]').click()`);
await sleep(400);
const chemN = await ev(`document.querySelectorAll('#course-grid .course-card').length`);
await ev(`document.querySelector('#subj-filter [data-sub="all"]').click()`);
await sleep(300);
ok('④ 化学筛选 = 25 门', chemN === 25, String(chemN));

/* ⑤ 查看器打开课件 */
await ev(`document.querySelector('#course-grid .course-card').click()`);
await sleep(2500);
const vw = await ev(`({
  on: document.getElementById('viewer').classList.contains('on'),
  src: document.getElementById('viewer-frame').src,
  title: document.getElementById('viewer-title').textContent,
  bodyLocked: document.body.style.overflow === 'hidden'
})`);
ok('⑤ 点击卡片打开查看器', vw.on && vw.bodyLocked, JSON.stringify(vw));
ok('⑥ 查看器 iframe 加载本地课件', vw.src.indexOf('/courses/') > -1 && vw.src.slice(-5) === '.html', vw.src.slice(0, 90));
ok('⑦ 查看器标题 = 课件名', vw.title.length > 2, vw.title);
await shot('guest2-02-viewer.png');
await ev(`closeViewer()`);
await sleep(400);
const vwClosed = await ev(`!document.getElementById('viewer').classList.contains('on') && document.body.style.overflow === ''`);
ok('⑧ 查看器可关闭（含 body 解锁）', vwClosed);

/* ⑨ 演示区：科学 = 本地太阳系 3D canvas */
await ev(`document.getElementById('demo-card').scrollIntoView({block:'center'})`);
await sleep(3500);
const demoSci = await ev(`({
  canvas: !!document.querySelector('#demo-stage canvas'),
  frameHidden: document.getElementById('demo-frame').style.display === 'none',
  barShown: document.getElementById('demo-bar').style.display !== 'none',
  sideBtns: document.querySelectorAll('#demo-side button').length
})`);
ok('⑨ 科学页签 = 太阳系 3D canvas（非外网 iframe）', demoSci.canvas && demoSci.frameHidden && demoSci.barShown, JSON.stringify(demoSci));
ok('⑩ 太阳系行星侧栏 9 个按钮', demoSci.sideBtns === 9, String(demoSci.sideBtns));

/* ⑪ 播放/速度控制 */
const pb0 = await ev(`document.getElementById('demo-play').textContent`);
await ev(`document.getElementById('demo-play').click()`);
await sleep(200);
const pb1 = await ev(`document.getElementById('demo-play').textContent`);
await ev(`document.getElementById('demo-play').click()`);
ok('⑪ 播放/暂停按钮切换', pb0 !== pb1, pb0 + '→' + pb1);

/* ⑫ 物理/化学/生物 = 本地课件 iframe */
await ev(`document.querySelector('#demo-tabs [data-demo="phys"]').click()`);
await sleep(6000);
const demoPhys = await ev(`({
  src: document.getElementById('demo-frame').src,
  shown: document.getElementById('demo-frame').style.display === 'block',
  stageHidden: document.getElementById('demo-stage').style.display === 'none',
  loaderGone: document.getElementById('exp-loader').classList.contains('hidden'),
  sideN: document.querySelectorAll('#demo-side button').length
})`);
ok('⑫ 物理页签 = 本地课件 iframe + loader 淡出', demoPhys.shown && demoPhys.stageHidden && demoPhys.loaderGone && demoPhys.src.indexOf('/courses/') > -1, JSON.stringify(demoPhys));
ok('⑬ 物理侧栏 6 门课程可切换', demoPhys.sideN === 6, String(demoPhys.sideN));
await shot('guest2-03-demo-phys.png');
await ev(`document.querySelector('#demo-tabs [data-demo="chem"]').click()`);
await sleep(2000);
const demoChem = await ev(`document.getElementById('demo-frame').src`);
ok('⑭ 化学页签切换本地课件', demoChem.indexOf('/courses/') > -1, demoChem.slice(0, 90));
await ev(`document.querySelector('#demo-tabs [data-demo="sci"]').click()`);
await sleep(800);
const backSci = await ev(`({ canvas: !!document.querySelector('#demo-stage canvas'), frameCleared: !document.getElementById('demo-frame').getAttribute('src') })`);
ok('⑮ 切回科学恢复太阳系且 iframe 已清空', backSci.canvas && backSci.frameCleared, JSON.stringify(backSci));

/* ⑯ 课件墙点击打开查看器 */
await ev(`document.getElementById('nb-wall').scrollIntoView({block:'center'})`);
await sleep(1200);
const wallCnt = await ev(`document.getElementById('nb-wall-count2').textContent`);
await ev(`document.querySelector('.nb-wall-chip').click()`);
await sleep(1800);
const wallOpen = await ev(`(function(){ var s = document.getElementById('viewer-frame').src || ''; return document.getElementById('viewer').classList.contains('on') && s.indexOf('/courses/') > -1 && s.slice(-5) === '.html'; })()`);
ok('⑯ 课件墙 chip 点击直接打开课件', wallOpen && wallCnt === '54', 'count=' + wallCnt);
await ev(`closeViewer()`);

/* ⑰ 无页面异常 */
ok('⑰ 无页面运行时异常', errors.length === 0, errors.slice(0, 2).join(' | '));

/* ⑱ 移动端无溢出 */
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await ev(`window.scrollTo(0,0)`);
await sleep(1200);
const noOverflow = await ev(`document.documentElement.scrollWidth <= 392`);
ok('⑱ 移动端无横向溢出', noOverflow);
await shot('guest2-04-mobile.png');

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
edge.kill();
process.exit(fail ? 1 : 0);
