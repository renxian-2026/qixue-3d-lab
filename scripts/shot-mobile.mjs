/* 手机端多屏截图：390x844 (iPhone 14) 模拟，滚动截取各区块 */
import { spawn } from 'node:child_process';
import { statSync, writeFileSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'design', 'exports', 'new', 'mobile');
mkdirSync(OUT, { recursive: true });

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
              'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => {
  try { return !!statSync(p); } catch { return false; }
});
const URL_ = process.env.GUEST_URL || 'http://127.0.0.1:8099/';
const port = 9383;
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${port}`, '--no-first-run',
  '--user-data-dir=' + process.env.TEMP + '/edge-m-' + Date.now(), 'about:blank'], { stdio: 'ignore' });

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
await send('Emulation.setDeviceMetricsOverride', {
  width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
  screenWidth: 390, screenHeight: 844
});
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Page.navigate', { url: URL_ });
await sleep(4500);

/* 横向溢出检查 */
const overflow = await ev(`JSON.stringify({
  docW: document.documentElement.scrollWidth,
  winW: innerWidth,
  bodyOverflow: document.body.scrollWidth,
  wide: [...document.querySelectorAll('*')].filter(el => el.getBoundingClientRect().width > innerWidth + 2)
        .slice(0, 8).map(el => el.tagName + '.' + (el.className && String(el.className).slice(0, 30)) + ' w=' + Math.round(el.getBoundingClientRect().width))
})`);
console.log('溢出检查:', overflow);

/* 布局诊断 */
const diag = await ev(`JSON.stringify({
  navLinksVisible: (() => { const n = document.querySelector('.nav .links'); return n ? getComputedStyle(n).display : 'none'; })(),
  navRight: document.querySelector('.nav-r') ? document.querySelector('.nav-r').innerText.trim().slice(0, 40) : '',
  heroH: document.querySelector('.nb-hero') ? Math.round(document.querySelector('.nb-hero').getBoundingClientRect().height) : 0,
  demoStageH: document.querySelector('.demo-stage') ? Math.round(document.querySelector('.demo-stage').getBoundingClientRect().height) : 0,
  courseCols: (() => { const g = document.getElementById('library'); if (!g) return 0;
    const cs = getComputedStyle(g); return cs.gridTemplateColumns.split(' ').length; })(),
  bodyPadBottom: getComputedStyle(document.body).paddingBottom,
  hasTabbar: !!document.querySelector('.tabbar:not([style*="none"])')
})`);
console.log('布局诊断:', diag);

const shots = [
  { name: 'm1-hero.png', y: 0 },
  { name: 'm2-demo.png', sel: '.demo' },
  { name: 'm3-library.png', sel: '#library' },
  { name: 'm4-cta.png', y: 99999 }
];
for (const s of shots) {
  if (s.sel) await ev(`document.querySelector('${s.sel}').scrollIntoView({block:'start'})`);
  else await ev(`scrollTo(0, ${s.y})`);
  await sleep(s.sel ? 2200 : 1200);
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(OUT, s.name), Buffer.from(r.result.data, 'base64'));
  console.log('shot:', s.name);
}
ws.close(); edge.kill();
process.exit(0);
