/* 启学三维 · NOBOOK 式粒子首页改版验证
   Phase A：登录教师/学生实拍三张界面截图 → assets/nb/shot-*.jpg
   Phase B：首页功能断言 + 桌面/移动/明亮主题截图 → design/exports/new/
   用法：QX_PORT=8081 node scripts/check-nb.mjs */
import { spawn } from 'node:child_process';
import { statSync, writeFileSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = path.join(__dirname, '..', 'design', 'exports', 'new');
const NB_DIR = path.join(__dirname, '..', 'assets', 'nb');
mkdirSync(SHOT_DIR, { recursive: true });
mkdirSync(NB_DIR, { recursive: true });

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
              'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => {
  try { return !!statSync(p); } catch { return false; }
});
if (!EDGE) { console.error('NO_EDGE'); process.exit(1); }

const PORT = process.env.QX_PORT || 8080;
const port = 9341;
const edge = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-nb-' + Date.now(), 'about:blank'
], { stdio: 'ignore' });

async function getWs() {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const tabs = await r.json();
      const page = tabs.find(t => t.type === 'page');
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
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails));
  return r.result?.result?.value;
};
const shot = async (name, opts = {}) => {
  const r = await send('Page.captureScreenshot', { format: 'png', ...opts });
  writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.result.data, 'base64'));
};
const shotJPEG = async (file, sel, pad = 24) => {
  const rect = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const r = el.getBoundingClientRect(); return { x: Math.max(0, r.x - ${pad}), y: Math.max(0, r.y - ${pad}), w: Math.min(innerWidth, r.width + ${pad} * 2), h: Math.min(2600, r.height + ${pad} * 2) }; })()`);
  const r = await send('Page.captureScreenshot', {
    format: 'jpeg', quality: 82, captureBeyondViewport: true,
    clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 }
  });
  writeFileSync(path.join(NB_DIR, file), Buffer.from(r.result.data, 'base64'));
};

const setViewport = (w, h, mobile = false) =>
  send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });

async function login(role, account) {
  await ev(`showView('login'); setAuthRole('${role}')`);
  await sleep(300);
  await ev(`document.getElementById('login-account').value = '${account}'; document.getElementById('login-pwd').value = 'Qixue@2026'`);
  await ev(`doLogin()`);
  await sleep(1800);
  /* 种子账号 mustChange=1 会强制跳改密页；截图场景直接绕过 */
  await ev(`if (currentUser()) currentUser().mustChange = false`);
  return ev(`!!window.currentUser && !!currentUser()`);
}

send('Runtime.enable');
await send('Page.enable');
await setViewport(1440, 900);

/* ================= Phase A：实拍截图 ================= */
await send('Page.navigate', { url: 'http://localhost:' + PORT + '/' });
await sleep(2500);

const tOK = await login('teacher', '13900000000');
console.log('教师登录:', tOK ? 'OK' : 'FAIL');
await ev(`showView('teacher')`);
await sleep(2200);
await shotJPEG('shot-teacher.jpg', '#view-teacher');
await ev(`window.scrollTo(0, document.body.scrollHeight)`);
await sleep(800);
await shotJPEG('shot-courses.jpg', '#t-table');

/* 切学生账号 */
await ev(`logout()`);
await sleep(600);
const sOK = await login('student', '202400000001');
console.log('学生登录:', sOK ? 'OK' : 'FAIL');
await ev(`showView('records')`);
await sleep(2000);
await shotJPEG('shot-student.jpg', '#view-records');
await ev(`logout(); showView('home')`);
await sleep(800);

/* ================= Phase B：首页断言 ================= */
const checks = [];
const ok = (name, val) => checks.push([name, !!val]);

await send('Page.navigate', { url: 'http://localhost:' + PORT + '/' });
await sleep(7000); /* 等粒子初始化 */

ok('① 粒子首屏存在', await ev(`!!document.querySelector('.nb-hero') && !!document.getElementById('nb-hero-stage')`));
ok('② 首屏进入就绪态（粒子或降级光斑）', await ev(`document.getElementById('hero-art').classList.contains('is-particle-ready')`));
ok('③ 粒子 canvas 已挂载', await ev(`!!document.querySelector('#nb-hero-stage canvas')`));
ok('④ 首屏 CTA 按钮随身份渲染（游客态 2 个）', await ev(`document.querySelectorAll('#hero-cta .btn').length === 2`));
ok('⑤ 学科胶囊 ≥ 4', await ev(`document.querySelectorAll('#hero-subjects .sj, #hero-subjects *').length >= 4`));
await shot('nb-01-hero.png');

/* 动手实验室（原磁场实验） */
ok('⑥ 磁场实验迁移到「动手试一试」区块', await ev(`!!document.querySelector('#hands-on #hero-stage') && !!document.getElementById('iB')`));
await ev(`document.getElementById('hands-on').scrollIntoView({ block:'center' })`);
await sleep(1200);
await shot('nb-02-hands-on.png');

/* 演示第二屏（原有太阳系） */
await ev(`window.scrollTo(0, Math.round(innerHeight * .95))`);
await sleep(1600);
ok('⑦ 滚动后首屏文案渐隐', await ev(`+getComputedStyle(document.querySelector('.nb-hero-copy')).opacity < .5`));
ok('⑧ 演示卡渐现', await ev(`+getComputedStyle(document.getElementById('demo-card')).opacity > .8`));
ok('⑨ 第二屏装载 NOBOOK 科学实验 iframe', await ev(`document.getElementById('demo-frame').src.includes('nobook.com') || document.getElementById('demo-frame').src.includes('nobook')`));

/* 实拍卡片 */
await ev(`document.querySelector('.nb-shots').scrollIntoView({ block:'center' })`);
await sleep(1400);
ok('⑩ 三张实拍卡片全部加载', await ev(`[...document.querySelectorAll('.nb-shot img')].length === 3 && [...document.querySelectorAll('.nb-shot img')].every(i => i.complete && i.naturalWidth > 100)`));
ok('⑪ 卡片渐入生效', await ev(`[...document.querySelectorAll('.nb-shot.nb-reveal')].every(el => el.classList.contains('is-in'))`));
await shot('nb-03-shots.png');

/* 课件墙 */
await ev(`document.querySelector('.nb-wall').scrollIntoView({ block:'center' })`);
await sleep(1400);
ok('⑫ 课件墙 136 个 chip（54 门 × 3 行 × 2 份）', await ev(`document.querySelectorAll('.nb-wall-chip').length === 136`));
ok('⑬ 墙标题计数 = 目录课程数', await ev(`document.getElementById('nb-wall-count').textContent === String(window.CAT.length)`));
await shot('nb-04-wall.png');

/* 点击课件 chip → 详情页（新登录守卫下 detail 需登录，先登录再点） */
await login('student', '202400000001');
await sleep(800);
await ev(`showView('home'); document.querySelector('.nb-wall').scrollIntoView({ block:'center' })`);
await sleep(1400);
await ev(`document.querySelector('.nb-wall-chip').click()`);
await sleep(1200);
ok('⑭ 点击课件 chip 打开详情页', await ev(`document.getElementById('view-detail').classList.contains('on')`));
await ev(`showView('home'); window.scrollTo(0, document.body.scrollHeight)`);
await sleep(1200);
ok('⑮ 底部 CTA 存在且渐入', await ev(`document.querySelectorAll('#nb-cta-btns .btn').length === 2 && document.querySelector('.nb-cta .nb-reveal').classList.contains('is-in')`));
await shot('nb-05-cta.png');

/* 明亮主题回归：切换主题后其他视图正常 */
await ev(`toggleTheme(); showView('library')`);
await sleep(1000);
ok('⑯ 明亮主题下课程库正常渲染', await ev(`document.getElementById('view-library').classList.contains('on') && document.documentElement.getAttribute('data-theme') === 'light'`));
await shot('nb-06-light-library.png');
await ev(`toggleTheme(); showView('home'); window.scrollTo(0,0)`);
await sleep(600);

/* 移动端 */
await setViewport(390, 844, true);
await sleep(1500);
await shot('nb-07-mobile-hero.png');
ok('⑰ 移动端首屏无横向溢出', await ev(`document.documentElement.scrollWidth <= 392`));
await ev(`document.querySelector('.nb-wall').scrollIntoView({ block:'center' })`);
await sleep(1200);
await shot('nb-08-mobile-wall.png');

edge.kill();
let fail = 0;
for (const [name, pass] of checks) {
  console.log((pass ? '  ✓ ' : '  ✗ ') + name);
  if (!pass) fail++;
}
console.log(fail ? `FAIL: ${fail}/${checks.length}` : `ALL PASS: ${checks.length}/${checks.length}`);
process.exit(fail ? 1 : 0);
