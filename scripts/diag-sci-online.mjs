/* 线上科学页签最终验证：等页面稳定 → 滚动触发 → 观察 load/veil/fallback 三条路径 */
import { statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
              'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => {
  try { return !!statSync(p); } catch { return false; }
});
const URL_ = process.env.GUEST_URL || 'https://qixue3d-guest.app.workbuddy.host/?sharecode=IA535LBJM2';
const port = 9379;
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-final-' + Date.now(), 'about:blank'], { stdio: 'ignore' });

let ws = new WebSocket(await (async () => {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const p = (await r.json()).find(t => t.type === 'page');
      if (p) return p.webSocketDebuggerUrl;
    } catch {}
    await sleep(300);
  }
  throw new Error('no CDP');
})());
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
  return r.result?.result?.value;
};
await send('Page.enable');

/* 首次访问（可能经历反代会话刷新） */
await send('Page.navigate', { url: URL_ });
await sleep(8000);   /* 等重定向/刷新尘埃落定 */

/* 记录文档指纹，若后续变化说明发生了刷新 */
const stamp1 = await ev('document.title + "|" + performance.now().toFixed(0)');
await ev("document.getElementById('demo-tabs').scrollIntoView({block:'center'})");
console.log('已滚动到演示区，文档指纹:', stamp1.slice(0, 40));

for (let t = 2; t <= 24; t += 2) {
  await sleep(2000);
  const st = await ev([
    '(function(){',
    '  var f = document.getElementById("demo-frame");',
    '  var l = document.getElementById("exp-loader");',
    '  return JSON.stringify({',
    '    on: f.classList.contains("on"),',
    '    loaderCls: l.className.replace("exp-loader","").trim(),',
    '    src: (f.src || "").indexOf("nobook") > -1 ? "nobook-set" : "empty"',
    '  });',
    '})()'
  ].join('\n'));
  const o = JSON.parse(st);
  const stampNow = await ev('document.title + "|" + performance.now().toFixed(0)');
  const refreshed = stampNow.split("|")[0] !== stamp1.split("|")[0] ? " [文档已刷新!]" : "";
  console.log(`t=${String(t).padStart(2)}s iframeOn=${o.on} loader=[${o.loaderCls}] src=${o.src}${refreshed}`);
  if (o.on && o.loaderCls.indexOf('hidden') > -1) { console.log('>>> NOBOOK 正常淡入 ✓'); break; }
  if (o.on && o.loaderCls.indexOf('veil') > -1) { console.log('>>> 乐观淡入生效（veil，底部有切换按钮）✓'); break; }
}
ws.close(); edge.kill();
process.exit(0);
