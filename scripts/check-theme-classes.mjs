// 验证：主题切换 / 模式徽标 / 学生班级页在线提示
import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
              'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => { try { return !!statSync(p); } catch { return false; } });
if (!EDGE) { console.error('NO_EDGE'); process.exit(1); }

const port = 9334;
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${port}`, '--no-first-run', '--disable-gpu',
  '--user-data-dir=' + process.env.TEMP + '/edge-theme-' + Date.now(), 'about:blank'], { stdio: 'ignore' });

async function getWs() {
  for (let i = 0; i < 30; i++) {
    try {
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const p = tabs.find(t => t.type === 'page');
      if (p) return p.webSocketDebuggerUrl;
    } catch {}
    await sleep(300);
  }
  throw new Error('no CDP');
}
const ws = new WebSocket(await getWs());
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval error');
  return r.result?.result?.value;
};
const shot = async (name) => send('Page.captureScreenshot', { format: 'png' }).then(r => {
  writeFileSync(process.env.TEMP + '/' + name, Buffer.from(r.result.data, 'base64'));
});
import { writeFileSync } from "node:fs";

await send('Page.enable');
await send('Page.navigate', { url: 'http://localhost:8080/' });
await sleep(3000);

const checks = [];
checks.push(['模式徽标=在线模式', await ev(`document.getElementById('mode-badge').textContent`) === '在线模式']);
checks.push(['主题按钮存在', await ev(`!!document.getElementById('theme-btn')`)]);

await shot('theme_dark.png');
checks.push(['默认夜晚主题', await ev(`document.documentElement.getAttribute('data-theme')`) === 'dark']);

await ev(`localStorage.setItem('qixue3d_theme','light'); location.reload();`);
await sleep(2500);
checks.push(['明亮主题生效', await ev(`document.documentElement.getAttribute('data-theme')`) === 'light']);
await shot('theme_light.png');

// 按钮点击来回切换
await ev(`document.getElementById('theme-btn').click()`);
checks.push(['点击切换回夜晚', await ev(`document.documentElement.getAttribute('data-theme')`) === 'dark']);
await ev(`document.getElementById('theme-btn').click()`);
checks.push(['再点切回明亮', await ev(`document.documentElement.getAttribute('data-theme')`) === 'light']);

// 注册并登录测试学生 → 班级页
const reg = await ev(`(async()=>{ try{
  const r = await fetch('/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({role:'student',account:'20250001',name:'测试生',password:'Demo@2026test'})});
  return (await r.json()).error || 'ok';
}catch(e){ return 'ERR:'+e.message } })()`);
checks.push(['注册测试学生(' + reg + ')', reg === 'ok' || reg.includes('已存在')]);

await ev(`showView('login'); document.getElementById('login-account').value='20250001'; document.getElementById('login-pwd').value='Demo@2026test';`);
const lg = await ev(`doLogin()`);
checks.push(['测试学生登录', lg === 'ok']);
await ev(`showView('classes')`);
await sleep(800);
const hasHint = await ev(`document.getElementById('classes-body').innerHTML.includes('在线模式') && document.getElementById('classes-body').innerHTML.includes('邀请码只在')`);
checks.push(['在线班级页含跨模式提示', !!hasHint]);
await shot('classes_online.png');

let pass = 0;
for (const [n, ok] of checks) { console.log((ok ? 'PASS' : 'FAIL') + '  ' + n); if (ok) pass++; }
console.log(pass + '/' + checks.length + ' passed');
ws.close(); edge.kill();
process.exit(pass === checks.length ? 0 : 1);
