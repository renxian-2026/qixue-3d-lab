/* 诊断科学页签：① NOBOOK iframe 是否装载（loader 是否隐藏）② 兜底太阳系 canvas 尺寸
   用法：node scripts/diag-sci.mjs（GUEST_URL 可选，默认 http://127.0.0.1:8099/） */
import { spawn } from 'node:child_process';
import { statSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = path.join(__dirname, '..', 'design', 'exports', 'new');

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
              'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => {
  try { return !!statSync(p); } catch { return false; }
});
if (!EDGE) { console.error('NO_EDGE'); process.exit(1); }

const URL_ = process.env.GUEST_URL || 'http://127.0.0.1:8099/';
const port = 9368;
const edge = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-diag-' + Date.now(), 'about:blank'
], { stdio: 'ignore' });

let ws = new WebSocket(await (async () => {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const page = (await r.json()).find(t => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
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
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval err');
  return r.result?.result?.value;
};
await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: URL_ });
await sleep(2500);
await ev(`document.getElementById('demo-tabs').scrollIntoView({block:'center'})`);
await sleep(1200);

console.log('--- 阶段1: NOBOOK 科学装载状态（轮询 20s） ---');
let loaded = false;
for (let t = 2; t <= 20; t += 2) {
  const st = await ev(`(function(){
    var f = document.getElementById('demo-frame');
    var loader = document.getElementById('exp-loader');
    return JSON.stringify({ src: (f.src||''), on: f.classList.contains('on'), loaderHidden: loader.classList.contains('hidden') });
  })()`);
  const o = JSON.parse(st);
  console.log(`t=${String(t).padStart(2)}s loaderHidden=${o.loaderHidden} iframeOn=${o.on} src=${o.src.slice(0, 70)}`);
  if (o.loaderHidden) { loaded = true; console.log('NOBOOK 已装载 ✓'); break; }
}

console.log('--- 阶段2: 等待 12s 兜底后的渲染状态 ---');
await sleep(loaded ? 0 : 4000);
const diag = await ev(`(function(){
  var stage = document.getElementById('demo-stage');
  var cv = stage && stage.querySelector('canvas');
  var r = cv ? cv.getBoundingClientRect() : null;
  return JSON.stringify({
    stageDisplay: stage ? getComputedStyle(stage).display : null,
    stageBox: stage ? { w: stage.clientWidth, h: stage.clientHeight } : null,
    hasCanvas: !!cv,
    canvasAttr: cv ? { w: cv.width, h: cv.height } : null,
    canvasCss: r ? { w: Math.round(r.width), h: Math.round(r.height) } : null,
    sidebarBtns: document.querySelectorAll('#demo-side button').length,
    name: document.getElementById('demo-name').textContent
  });
})()`);
console.log(diag);

const shot = await send('Page.captureScreenshot', { format: 'png' });
const out = path.join(SHOT_DIR, 'diag-sci.png');
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('截图:', out);
ws.close(); edge.kill();
process.exit(0);
