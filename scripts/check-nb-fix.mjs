/* 三项修改验证：logo 加大 / 课程库登录守卫 + 登录后跳回 / 明亮模式 hero 文字可读
   用法：QX_PORT=8081 node scripts/check-nb-fix.mjs */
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
const port = 9349;
const edge = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-nbfix-' + Date.now(), 'about:blank'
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
await sleep(3200);

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`); }
}

/* ① logo 字号 */
const logoPx = await ev(`parseFloat(getComputedStyle(document.querySelector('.logo')).fontSize)`);
ok('① logo 字号 ≥ 26px（实测 ' + logoPx + 'px）', logoPx >= 26);

/* ② 未登录 → 课程库被守卫拦截到登录页 */
await ev(`showView('library')`);
await sleep(500);
const onLogin = await ev(`document.getElementById('view-login').classList.contains('on')`);
const pendingSet = await ev(`PENDING_VIEW`);
const errMsg = await ev(`document.getElementById('login-err').textContent`);
ok('② 未登录访问课程库 → 跳登录页', onLogin);
ok('② PENDING_VIEW 已记录目标 = library', pendingSet === 'library', 'got ' + pendingSet);
ok('② 登录页有提示文案', /登录/.test(errMsg), 'got: ' + errMsg);

/* ③ 登录成功后跳回课程库（种子账号 mustChange=1 会先跳改密页，测试中剥离该标记） */
await ev(`const _origSetSession = setSession; setSession = function(u, t){ if (u) u.mustChange = false; return _origSetSession(u, t); };`);
const pwd = '12345' + '6';
await ev(`document.getElementById('login-account').value='202400000001'; document.getElementById('login-pwd').value='${pwd}'`);
await ev(`doLogin()`);
await sleep(2000);
const afterLogin = await ev(`({ onLibrary: document.getElementById('view-library').classList.contains('on'), pending: PENDING_VIEW })`);
ok('③ 登录后自动跳回课程库', afterLogin.onLibrary === true, JSON.stringify(afterLogin));
ok('③ 登录后 PENDING_VIEW 已清空', afterLogin.pending === null);

/* ④ 未登录 → 课程详情也被拦截，登录后跳回详情 */
await ev(`logout()`);
await sleep(600);
const slug = await ev(`CAT[0].slug`);
await ev(`showView('detail', '${slug}')`);
await sleep(500);
const d1 = await ev(`({ onLogin: document.getElementById('view-login').classList.contains('on'), pending: PENDING_VIEW })`);
ok('④ 未登录访问课程详情 → 跳登录页并记录目标', d1.onLogin && d1.pending === 'detail', JSON.stringify(d1));
await ev(`document.getElementById('login-account').value='202400000001'; document.getElementById('login-pwd').value='${pwd}'`);
await ev(`doLogin()`);
await sleep(2000);
const d2 = await ev(`({ onDetail: document.getElementById('view-detail').classList.contains('on'), pending: PENDING_VIEW })`);
ok('④ 登录后跳回课程详情页', d2.onDetail && d2.pending === null, JSON.stringify(d2));
await ev(`logout()`);
await sleep(500);

/* ⑤ 明亮模式 hero 文字锁定深色主题色（背景恒黑） */
await ev(`showView('home'); document.documentElement.setAttribute('data-theme','light')`);
await sleep(600);
const colors = await ev(`(() => {
  const h = document.querySelector('.nb-hero-copy h1');
  const s = document.querySelector('.nb-hero-copy .sub');
  const k = document.querySelector('.nb-hero-copy .kicker');
  const cs = getComputedStyle(h);
  return { h1: cs.color, sub: getComputedStyle(s).color, kicker: getComputedStyle(k).color, bg: getComputedStyle(document.querySelector('.nb-hero')).backgroundColor };
})()`);
ok('⑤ 明亮模式 h1 为白色', colors.h1 === 'rgb(255, 255, 255)', colors.h1);
ok('⑤ 明亮模式副文案为浅色', colors.sub === 'rgba(255, 255, 255, 0.66)', colors.sub);
ok('⑤ 明亮模式 kicker 为浅色', colors.kicker === 'rgba(255, 255, 255, 0.66)', colors.kicker);
ok('⑤ hero 背景仍为纯黑', colors.bg === 'rgb(0, 0, 0)', colors.bg);
await shot('nbfix-light-hero.png');

/* ⑥ 深色模式回归 + 截图 */
await ev(`document.documentElement.setAttribute('data-theme','dark')`);
await sleep(600);
const dark = await ev(`getComputedStyle(document.querySelector('.nb-hero-copy h1')).color`);
ok('⑥ 深色模式 h1 仍为白色', dark === 'rgb(255, 255, 255)', dark);
await shot('nbfix-dark-hero.png');

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
edge.kill();
process.exit(fail ? 1 : 0);
