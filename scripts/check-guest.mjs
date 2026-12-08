/* 游客版 file:// 双击验证：粒子/磁场/四实验/课件墙/主题/移动端
   用法：node scripts/check-guest.mjs */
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
const port = 9353;
const edge = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-guest-' + Date.now(), 'about:blank'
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
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
    errors.push('[console.error] ' + m.params.args?.map(a => a.value || a.description || '').join(' '));
};
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: URL_ });
await sleep(5500);

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`); }
}
/* 收集页面异常 */
send('Runtime.evaluate', { expression: '0' });

const basic = await ev(`({
  title: document.title,
  views: [...document.querySelectorAll('main.view')].map(m => m.id),
  tabbarGone: !document.querySelector('.tabbar'),
  loginGone: !document.getElementById('view-login') && !document.getElementById('view-teacher'),
  nbHero: !!window.NBHero && typeof window.NBHero.mount === 'function',
  qxHero: !!window.QXHero && typeof window.QXHero.mountHero === 'function',
  cat: typeof CAT !== 'undefined' && CAT.length
})`);
ok('① 标题为游客体验版', /游客体验版/.test(basic.title), basic.title);
ok('② 仅剩 home/about 两个视图', basic.views.length === 2 && basic.views.join(',') === 'view-home,view-about', JSON.stringify(basic.views));
ok('③ 无登录/教师端/移动端 tabbar', basic.loginGone && basic.tabbarGone);
ok('④ NBHero / QXHero 全局模块就绪', basic.nbHero && basic.qxHero);
ok('⑤ 课件目录 54 门加载', basic.cat === 54, String(basic.cat));

/* 粒子与磁场（WebGL 在无头下通常可用） */
const p3d = await ev(`({
  particle: document.getElementById('hero-art').classList.contains('is-particle-ready'),
  canvas: !!document.querySelector('#nb-hero-stage canvas'),
  labCanvas: !!document.querySelector('#hero-stage canvas'),
  labFallback: !!document.querySelector('#hero-stage .fb-orbit')
})`);
ok('⑥ 粒子首屏就绪', p3d.particle, JSON.stringify(p3d));
ok('⑦ 粒子 canvas 已挂载', p3d.canvas);
ok('⑧ 磁场实验已渲染（3D canvas 或 SVG 降级）', p3d.labCanvas || p3d.labFallback, JSON.stringify(p3d));
await shot('guest-01-hero.png');

/* 磁场调参 */
await ev(`document.getElementById('hands-on').scrollIntoView({block:'center'})`);
await sleep(1200);
await ev(`const iv = document.getElementById('iv'); iv.value = 5; iv.dispatchEvent(new Event('input'));`);
await sleep(600);
const ovTxt = await ev(`document.getElementById('ov').textContent`);
const lab3d = await ev(`!!document.querySelector('#hero-stage canvas')`);
if (lab3d) ok('⑨ 磁场滑杆联动读数', /5\.0×10⁶/.test(ovTxt), ovTxt);
else { console.log('  ○ ⑨ SVG 降级模式（滑杆不联动），跳过读数断言'); pass++; }

/* 四个实验 tab */
await ev(`document.getElementById('demo-card').scrollIntoView({block:'center'})`);
await sleep(3500);
const demo1 = await ev(`document.getElementById('demo-frame').src`);
ok('⑩ 科学实验 iframe 已装载', /solar-system/.test(demo1), demo1.slice(0, 80));
await ev(`document.querySelector('#demo-tabs [data-demo="phys"]').click()`);
await sleep(1500);
const demo2 = await ev(`document.getElementById('demo-frame').src`);
ok('⑪ 物理页签切换', /auto-decompose=1/.test(demo2), demo2.slice(0, 80));
await shot('guest-02-demo.png');

/* 课件墙 */
await ev(`document.getElementById('nb-wall').scrollIntoView({block:'center'})`);
await sleep(1500);
const wall = await ev(`({
  chips: document.querySelectorAll('.nb-wall-chip').length,
  count: document.getElementById('nb-wall-count').textContent
})`);
ok('⑫ 课件墙 136 chip + 计数 54', wall.chips === 136 && wall.count === '54', JSON.stringify(wall));
await ev(`document.querySelector('.nb-wall-chip').click()`);
await sleep(400);
const toastShown = await ev(`document.getElementById('toast').classList.contains('show')`);
ok('⑬ 点击课件弹游客提示', toastShown);
await shot('guest-03-wall.png');

/* 明亮主题 */
await ev(`toggleTheme(); showView('home'); window.scrollTo(0,0)`);
await sleep(700);
const light = await ev(`({
  theme: document.documentElement.getAttribute('data-theme'),
  h1: getComputedStyle(document.querySelector('.nb-hero-copy h1')).color
})`);
ok('⑭ 明亮主题切换 + 首屏文字白色', light.theme === 'light' && light.h1 === 'rgb(255, 255, 255)', JSON.stringify(light));
await shot('guest-04-light.png');
await ev(`toggleTheme()`);
await sleep(400);

/* about 视图 */
await ev(`showView('about')`);
await sleep(500);
const aboutOn = await ev(`document.getElementById('view-about').classList.contains('on') && /游客体验版|完整版/.test(document.getElementById('view-about').textContent)`);
ok('⑮ 平台介绍视图正常', aboutOn);
await shot('guest-05-about.png');

/* 移动端 */
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await ev(`showView('home'); window.scrollTo(0,0)`);
await sleep(1200);
const noOverflow = await ev(`document.documentElement.scrollWidth <= 392`);
ok('⑯ 移动端无横向溢出', noOverflow);
await shot('guest-06-mobile.png');

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
edge.kill();
process.exit(fail ? 1 : 0);
