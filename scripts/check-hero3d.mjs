// 无头验证首页 Hero 实时 3D：模块挂载 + 滑杆联动 + 反质子切换
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
              'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => {
  try { return !!fsStatSync(p); } catch { return false; }
});
import { statSync as fsStatSync } from 'node:fs';
if (!EDGE) { console.error('NO_EDGE'); process.exit(1); }

const PORT = process.env.QX_PORT || 8080;
const port = 9333;
const edge = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${port}`, '--no-first-run', '--disable-gpu',
  '--user-data-dir=' + process.env.TEMP + '/edge-hero3d-' + Date.now(), 'about:blank'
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

await send('Page.enable');
await send('Page.navigate', { url: 'http://localhost:' + PORT + '/' });
await sleep(3500);

const checks = [];
const canvas = await ev(`!!document.querySelector('#hero-stage canvas')`);
checks.push(['3D canvas 已挂载', canvas]);

const r0 = await ev(`document.getElementById('oR').textContent`);
const t0 = await ev(`document.getElementById('oT').textContent`);
checks.push([`初始读数 r=${r0} T=${t0}`, /cm/.test(r0) && /ns/.test(t0)]);

await ev(`const ib=document.getElementById('iB'); ib.value='1'; ib.dispatchEvent(new Event('input'));`);
const r1 = await ev(`document.getElementById('oB').textContent`);
const t1 = await ev(`document.getElementById('oT').textContent`);
checks.push([`调 B=1 后读数 oB=${r1} oT=${t1}`, r1 === '1.00 T' && t1 !== t0]);

await ev(`const iv=document.getElementById('iv'); iv.value='5'; iv.dispatchEvent(new Event('input'));`);
const v1 = await ev(`document.getElementById('ov').textContent`);
const r2 = await ev(`document.getElementById('oR').textContent`);
checks.push([`调 v=5 后读数 ov=${v1} oR=${r2}`, v1.includes('5.0×10⁶') && parseFloat(r2) > parseFloat(r0)]);

await ev(`document.querySelector('#sg button[data-q="-1"]').click();`);
const qOn = await ev(`document.querySelector('#sg button[data-q="-1"]').classList.contains('on')`);
checks.push(['反质子切换生效', qOn]);

let pass = 0;
for (const [name, ok] of checks) { console.log((ok ? 'PASS' : 'FAIL') + '  ' + name); if (ok) pass++; }
console.log(`${pass}/${checks.length} passed`);
ws.close(); edge.kill();
process.exit(pass === checks.length ? 0 : 1);
