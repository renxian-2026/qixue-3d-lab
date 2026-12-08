// 有头浏览器复现：真实 GPU 渲染 3D hero
import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { writeFileSync } from 'node:fs';

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
              'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => { try { return !!statSync(p); } catch { return false; } });
const port = 9335;
const edge = spawn(EDGE, [`--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-headed-' + Date.now(),
  '--window-size=1500,950', 'http://localhost:8080/'], { stdio: 'ignore', detached: false });

await sleep(6000);
// 连 CDP 截图 + 读 console 错误
async function getWs() {
  for (let i = 0; i < 20; i++) {
    try {
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const p = tabs.find(t => t.type === 'page' && t.url.includes('8080'));
      if (p) return p.webSocketDebuggerUrl;
    } catch {}
    await sleep(400);
  }
  throw new Error('no CDP');
}
const ws = new WebSocket(await getWs());
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const logs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.consoleAPICalled' && ['error','warning'].includes(m.params.type))
    logs.push(m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  if (m.method === 'Runtime.exceptionThrown')
    logs.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300));
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

await send('Runtime.enable');
await send('Page.enable');
await sleep(4000);

const info = await ev(`(function(){
  const c = document.querySelector('#hero-stage canvas');
  if (!c) return {canvas:false};
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  return {canvas:true, w:c.width, h:c.height, glContextLost: gl ? gl.isContextLost() : 'no-gl-handle',
          glType: gl ? (c.getContext('webgl2')?'webgl2':'webgl') : 'none'};
})()`);
console.log('canvas info:', JSON.stringify(info));
console.log('console errors:', logs.length ? logs.slice(0,8).join('\n') : '(none)');

const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(process.env.TEMP + '/hero_headed.png', Buffer.from(shot.result.data, 'base64'));
console.log('screenshot saved');
ws.close(); edge.kill();
