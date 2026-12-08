/* 检查线上 app.js / index.html 是否包含最新修复关键字 */
import { statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
              'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => {
  try { return !!statSync(p); } catch { return false; }
});
const URL_ = process.env.GUEST_URL || 'https://qixue3d-guest.app.workbuddy.host/?sharecode=IA535LBJM2';
const port = 9377;
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-ck2-' + Date.now(), 'about:blank'], { stdio: 'ignore' });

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
await send('Page.navigate', { url: URL_ });
await sleep(4000);
const expr = [
  '(async()=>{',
  '  const opt = { cache: "no-store" };',
  '  const t = await (await fetch("app.js", opt)).text();',
  '  const i = await (await fetch("index.html", opt)).text();',
  '  return JSON.stringify({',
  '    appHasVeilTimer: t.indexOf("veilTimer") > -1,',
  '    appHas25s: t.indexOf("25000") > -1,',
  '    cssHasVeil: i.indexOf("exp-loader.veil") > -1,',
  '    cssCanvasAbs: i.indexOf(".demo-stage .demo-canvas") > -1,',
  '    appLen: t.length',
  '  });',
  '})()'
].join('\n');
console.log('线上文件内容:', await ev(expr));
ws.close(); edge.kill();
process.exit(0);
