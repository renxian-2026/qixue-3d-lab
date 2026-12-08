/* ================================================================
   启学三维 · 前端数据层（双模式）
   · online  ：连接 Java(Spring Boot) + MySQL 后端，数据存服务器
   · offline ：后端不可达时回退 localStorage 单机模式
   会话键 qixue3d_session_v1 同时被课件埋点读取（在线上报 / 离线本地）。
================================================================ */
var CAT = window.__QIXUE_CATALOG__ || [];
var SUBJECTS = {
  phys: { name: '物理', en: 'PHYSICS', desc: '从力与运动的因果场，把公式变成看得见的过程。' },
  chem: { name: '化学', en: 'CHEMISTRY', desc: '从分子模型到化学工厂，反应走进塔里看得着。' },
  bio:  { name: '生物', en: 'BIOLOGY', desc: '细胞、分子与神经冲动，看清楚是怎样完成功能。' },
  geo:  { name: '地理', en: 'GEOGRAPHY', desc: '大气运动、大气与地貌，用一块会动的沙盘讲透。' }
};
var DEFAULT_PWD = 'Qixue@2026';

/* ---------- 轻量 SHA-256（离线模式密码摘要用） ---------- */
function sha256(ascii){
  function rr(v,a){return (v>>>a)|(v<<(32-a));}
  var mp=Math.pow, mw=mp(2,32), result='';
  var words=[], bits=ascii.length*8;
  var hash=sha256.h=sha256.h||[], k=sha256.k=sha256.k||[], pc=k.length;
  var comp={};
  for(var cand=2; pc<64; cand++){
    if(!comp[cand]){
      for(var i=0;i<313;i+=cand) comp[i]=cand;
      hash[pc]=(mp(cand,.5)*mw)|0; k[pc++]=(mp(cand,1/3)*mw)|0;
    }
  }
  ascii+='\x80';
  while(ascii.length%64-56) ascii+='\x00';
  for(i=0;i<ascii.length;i++){
    var j=ascii.charCodeAt(i); if(j>>8) return '';
    words[i>>2]|=j<<((3-i)%4)*8;
  }
  words[words.length]=(bits/mw)|0; words[words.length]=bits;
  for(j=0;j<words.length;){
    var w=words.slice(j,j+=16), oldHash=hash.slice(0,8);
    for(i=16;i<64;i++){
      var w15=w[i-15], w2=w[i-2];
      var s0=rr(w15,7)^rr(w15,18)^(w15>>>3), s1=rr(w2,17)^rr(w2,19)^(w2>>>10);
      w[i]=(w[i-16]+s0+w[i-7]+s1)|0;
    }
    var a=hash[0],b=hash[1],c=hash[2],d=hash[3],e=hash[4],f=hash[5],g=hash[6],h=hash[7];
    for(i=0;i<64;i++){
      var S1=rr(e,6)^rr(e,11)^rr(e,25), ch=(e&f)^(~e&g);
      var t1=(h+S1+ch+k[i]+w[i])|0;
      var S0=rr(a,2)^rr(a,13)^rr(a,22), maj=(a&b)^(a&c)^(b&c);
      var t2=(S0+maj)|0;
      h=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;
    }
    hash[0]=(hash[0]+a)|0;hash[1]=(hash[1]+b)|0;hash[2]=(hash[2]+c)|0;hash[3]=(hash[3]+d)|0;
    hash[4]=(hash[4]+e)|0;hash[5]=(hash[5]+f)|0;hash[6]=(hash[6]+g)|0;hash[7]=(hash[7]+h)|0;
  }
  for(i=0;i<8;i++) for(j=3;j+1;j--){
    var b2=(hash[i]>>(j*8))&255;
    result+=((b2>>4).toString(16))+((b2&15).toString(16));
  }
  sha256.h=[];sha256.k=[];
  return result;
}
function hashPwd(pwd){ return sha256('qixue3d$' + unescape(encodeURIComponent(pwd))); }

/* ---------- 存储层（离线模式 + 会话快照） ---------- */
function jget(k, fb){ try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v === null ? fb : v; } catch(e){ return fb; } }
function jset(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }
function usersDB(){ return jget('qixue3d_users_v1', { schemaVersion:1, users:[] }); }
function saveUsers(db){ jset('qixue3d_users_v1', db); }
function session(){ return jget('qixue3d_session_v1', null); }
function setSession(u, token){
  if (!u) { localStorage.removeItem('qixue3d_session_v1'); return; }
  jset('qixue3d_session_v1', { uid:u.uid, role:u.role, account:u.account, name:u.name, mustChange:!!u.mustChange, token:token || null, mode:MODE, ts:Date.now() });
}

var MODE = 'offline';           // 'online' | 'offline'
var TOKEN = null;               // 在线模式会话令牌
var ME = null;                  // 当前用户快照
var PENDING_VIEW = null;        // 未登录被守卫拦截时记住的目标视图，登录成功后跳回
var MY = {};                    // 我的记录（online: slug -> record）
var CLASS_CACHE = [];           // 我的班级（online）
var LAST_STATS = null;          // 教师学情（online，最近一次拉取）
var TEACHER_LIST = null;        // 在线班级列表（渲染用）

function currentUser(){ return ME; }

function displayName(u){ return (u && u.name) ? u.name : (u && u.role === 'teacher' ? '教师 ' + u.account : '学生 ' + (u ? u.account : '')); }
function courseBy(slug){ return CAT.find(function(c){ return c.slug === slug; }); }
function fmtDur(sec){
  sec = Math.round(sec || 0);
  if (sec < 60) return sec + ' 秒';
  var m = Math.floor(sec / 60), s = sec % 60;
  if (m < 60) return m + ' 分' + (s ? ' ' + s + ' 秒' : '');
  return Math.floor(m / 60) + ' 小时 ' + (m % 60) + ' 分';
}
function fmtDate(ts){ return ts ? new Date(ts).toLocaleString('zh-CN', { hour12:false }) : '—'; }

/* ---------- 后端 API ---------- */
async function api(path, opts){
  opts = opts || {};
  var headers = { 'Content-Type':'application/json' };
  if (TOKEN) headers['Authorization'] = 'Bearer ' + TOKEN;
  var r;
  try { r = await fetch(path, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined }); }
  catch(e){ throw new Error('无法连接服务器，请确认后端已启动'); }
  var j = null;
  try { j = await r.json(); } catch(e){}
  if (r.status === 401) { clearLogin(); showView('login'); throw new Error('登录已过期，请重新登录'); }
  if (!r.ok || (j && j.error)) throw new Error((j && j.error) || ('请求失败（' + r.status + '）'));
  return j;
}
function clearLogin(){ TOKEN = null; ME = null; PENDING_VIEW = null; setSession(null); }

/* ---------- 模式检测与模式提示 ---------- */
async function bootMode(){
  try {
    var r = await fetch('/api/health', { cache:'no-store' });
    var j = await r.json();
    if (j && j.ok && j.db === 'up') MODE = 'online';
  } catch(e){}
  var s = session();
  if (s && s.mode === MODE) {
    ME = { uid:s.uid, role:s.role, account:s.account, name:s.name, mustChange:s.mustChange };
    TOKEN = s.token || null;
  } else if (s) {
    localStorage.removeItem('qixue3d_session_v1');   // 模式切换后的残留会话不可用
  }
  /* 在线模式：用服务器最新资料刷新本地会话（姓名改名/修复后无需重新登录） */
  if (MODE === 'online' && TOKEN) {
    try {
      var me = await api('/api/auth/me');
      if (me && me.uid) { ME = me; setSession(me, TOKEN); }
    } catch(e){}
  }
  updateModeNotes();
  await refreshMine();
  renderChrome();
  renderLibrary();
}
function updateModeNotes(){
  var note = document.getElementById('mode-note');
  if (note) note.outerHTML = MODE === 'online'
    ? '<div class="tip" id="mode-note">后端已连接（Java + MySQL）：学生在任意电脑登录，学习数据实时保存到服务器；此处汇总你全部班级成员的学情。</div>'
    : '<div class="note" id="mode-note">当前为离线单机模式（未连接后端）：数据保存在本机浏览器。启动 backend 后刷新本页即可进入多人模式。</div>';
  var sub = document.getElementById('rec-sub');
  if (sub) sub.textContent = MODE === 'online'
    ? '打开任何一门课都会自动记录学习时长与次数，数据实时同步到服务器。'
    : '打开任何一门课都会自动记录学习时长与次数，数据保存在本机浏览器中。';
}

/* ---------- 我的记录缓存 ---------- */
async function refreshMine(){
  if (MODE === 'online' && TOKEN) {
    try {
      var j = await api('/api/records/me');
      MY = {};
      j.courses.forEach(function(r){ MY[r.slug] = r; });
    } catch(e){}
  }
}
function myRecordsFor(u){
  if (MODE === 'online') return MY;
  var d = jget('qixue3d_records_' + u.uid, { schemaVersion:1, courses:{} });
  return (d && d.courses) ? d.courses : {};
}

/* ---------- 导航与视图 ---------- */
var NAV_DEFS = {
  guest:   [['home','首页'], ['library','课程库'], ['about','关于']],
  student: [['home','首页'], ['library','课程库'], ['records','学习记录'], ['classes','我的班级'], ['about','关于']],
  teacher: [['home','首页'], ['library','课程库'], ['teacher','班级学情'], ['classes','班级管理'], ['about','关于']]
};
var ALL_VIEWS = ['home','library','detail','records','me','classes','teacher','login','changepw','about'];
/* ---------- 主题切换（明亮 / 夜晚） ---------- */
function toggleTheme(){
  var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  try { localStorage.setItem('qixue3d_theme', next); } catch(e){}
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', next === 'light' ? '#f5f6f8' : '#050608');
  updateThemeBtn();
  var meView = document.getElementById('view-me');
  if (meView && meView.classList.contains('on')) renderMe();
}
function updateThemeBtn(){
  var b = document.getElementById('theme-btn');
  if (!b) return;
  var light = document.documentElement.getAttribute('data-theme') === 'light';
  b.textContent = light ? '☀️' : '🌙';
  b.title = light ? '当前：明亮主题 · 点击切换为夜晚主题' : '当前：夜晚主题 · 点击切换为明亮主题';
}
/* ---------- 模式徽标（在线 / 离线） ---------- */
function updateModeBadge(){
  var b = document.getElementById('mode-badge');
  if (!b) return;
  var online = MODE === 'online';
  b.textContent = online ? '在线模式' : '离线模式';
  b.className = 'mode-badge ' + MODE;
  b.title = online
    ? '已连接 Java + MySQL 后端：账号、班级、学习数据全员共享，任何电脑登录都一致'
    : '未连接后端：账号、班级、学习数据仅保存在本机浏览器，跨电脑 / 跨浏览器互相看不见。要多人共用请运行「启动系统.bat」';
}
function renderChrome(){
  var u = currentUser();
  var role = u ? u.role : 'guest';
  document.getElementById('nav-links').innerHTML = NAV_DEFS[role].map(function(p){
    return '<a data-nav="' + p[0] + '" onclick="showView(\'' + p[0] + '\')">' + p[1] + '</a>';
  }).join('') + (u ? '' : '<a data-nav="login" onclick="showView(\'login\')">登录</a>');
  document.getElementById('userbox').innerHTML = u
    ? '<div class="userchip" onclick="showView(\'me\')" title="' + displayName(u) + ' · ' + u.account + '">' +
        '<span class="avatar">' + avatarChar(u) + '</span>' +
        '<span class="nm">' + displayName(u) + '</span>' +
        '<span class="rl">' + (u.role === 'teacher' ? '教师' : '学生') + '</span>' +
      '</div>'
    : '';
  var nl = document.getElementById('nav-login');
  if (nl) nl.style.display = u ? 'none' : '';
  /* 首页按钮随身份变化 */
  var cta = document.getElementById('hero-cta');
  if (cta) cta.innerHTML = u
    ? (u.role === 'teacher'
        ? '<a class="btn primary" onclick="showView(\'classes\')">班级管理</a><a class="btn ghost" onclick="showView(\'teacher\')">班级学情</a>'
        : '<a class="btn primary" onclick="showView(\'library\')">进入课程库</a><a class="btn ghost" onclick="showView(\'records\')">我的学习记录</a>')
    : '<a class="btn primary" onclick="showView(\'library\')">免费进入课程库</a><a class="btn ghost" onclick="showView(\'login\')">教师端登录</a>';
  /* 移动端底部 Tab：教师第三项改为「学情」 */
  var third = document.getElementById('tab-third');
  if (third){
    var isT = u && u.role === 'teacher';
    third.dataset.tab = isT ? 'teacher' : 'records';
    third.setAttribute('onclick', "showView('" + (isT ? 'teacher' : (u ? 'records' : 'login')) + "')");
    third.querySelector('span').textContent = isT ? '学情' : '记录';
  }
  updateModeBadge();
  updateThemeBtn();
  renderHeroSubjects();
}
function avatarChar(u){
  var n = displayName(u || {});
  return n ? n.slice(0, 1) : '启';
}
function showView(name, arg){
  var u = currentUser();
  if (u && u.mustChange && name !== 'changepw') name = 'changepw';   // 首次登录强制改密
  if (name === 'changepw' && (!u || !u.mustChange)) name = 'home';
  if (!u && (name === 'records' || name === 'teacher' || name === 'classes' || name === 'me' || name === 'library' || name === 'detail')) {   // 未登录守卫：课程相关页面必须登录
    PENDING_VIEW = name;
    name = 'login';
    loginErr('课程库需要登录后使用，请先登录');
  }
  if (name === 'teacher' && u && u.role !== 'teacher') name = 'login';
  if (name === 'detail') renderDetail(arg);
  if (name === 'classes') renderClasses();
  if (name === 'records') renderRecords();
  if (name === 'me') renderMe();
  if (name === 'teacher') renderTeacher();
  ALL_VIEWS.forEach(function(v){
    var el = document.getElementById('view-' + v);
    if (el) el.classList.toggle('on', v === name);
  });
  document.querySelectorAll('.nav .links a').forEach(function(a){
    a.classList.toggle('on', a.dataset.nav === name || (name === 'detail' && a.dataset.nav === 'library'));
  });
  document.querySelectorAll('.tabbar .tab').forEach(function(t){
    t.classList.toggle('on', t.dataset.tab === name || (name === 'detail' && t.dataset.tab === 'library'));
  });
  document.body.classList.toggle('no-tab', name === 'login' || name === 'changepw' || name === 'detail');
  document.body.classList.toggle('has-cta', name === 'detail');
  window.scrollTo({ top:0, behavior:'auto' });
}
function logout(){
  if (MODE === 'online' && TOKEN) { api('/api/auth/logout', { method:'POST' }).catch(function(){}); }
  clearLogin();
  renderChrome(); showView('home');
}

/* ---------- 登录 / 注册 / 改密 ---------- */
var authRole = 'student';
function setAuthRole(r){
  authRole = r;
  document.getElementById('tab-student').classList.toggle('on', r === 'student');
  document.getElementById('tab-teacher').classList.toggle('on', r === 'teacher');
  document.getElementById('login-account-label').textContent = r === 'student' ? '学号' : '手机号';
  document.getElementById('reg-account-label').textContent = r === 'student' ? '学号' : '手机号';
  document.getElementById('login-account').placeholder = r === 'student' ? '请输入学号' : '请输入手机号';
  document.getElementById('reg-account').placeholder = r === 'student' ? '请设置学号（4-20 位数字或字母）' : '请输入 11 位手机号';
  document.getElementById('login-err').textContent = '';
}
function toggleAuthForm(showReg){
  document.getElementById('form-login').style.display = showReg ? 'none' : 'block';
  document.getElementById('form-register').style.display = showReg ? 'block' : 'none';
  document.getElementById('auth-title').textContent = showReg ? '注册启学三维账号' : '登录启学三维';
  document.getElementById('auth-sub').textContent = showReg ? '学生用学号注册，教师用手机号注册' : '选择身份，使用对应账号进入你的学习空间';
}
function loginErr(msg, ok){
  var e = document.getElementById('login-err');
  e.textContent = msg || '';
  e.classList.toggle('ok', !!ok);
}
async function doLogin(){
  var account = document.getElementById('login-account').value.trim();
  var pwd = document.getElementById('login-pwd').value;
  if (!account || !pwd) { loginErr('请输入账号和密码'); return false; }
  if (MODE === 'online') {
    try {
      var j = await api('/api/auth/login', { method:'POST', body:{ role:authRole, account:account, password:pwd } });
      var u = j.user;
      TOKEN = j.token;
      ME = u;
      setSession(u, j.token);
      migrateVisitorRecords(u);
      await refreshMine();
      loginErr('');
      renderChrome();
      showView(u.mustChange ? 'changepw' : (PENDING_VIEW || 'home'));
      if (!u.mustChange) PENDING_VIEW = null;
      return u.mustChange ? 'mustChange' : 'ok';
    } catch(e) { loginErr(e.message); return false; }
  }
  /* 离线模式 */
  var u = usersDB().users.find(function(x){ return x.role === authRole && x.account === account; });
  if (!u) { loginErr((authRole === 'student' ? '该学号尚未注册' : '该手机号尚未注册')); return false; }
  if (u.passHash !== hashPwd(pwd)) { loginErr('密码不正确，请重试'); return false; }
  loginErr('');
  ME = u;
  setSession(u);
  migrateVisitorRecords(u);
  renderChrome();
  showView(u.mustChange ? 'changepw' : (PENDING_VIEW || 'home'));
  if (!u.mustChange) PENDING_VIEW = null;
  return u.mustChange ? 'mustChange' : 'ok';
}
async function doRegister(){
  var account = document.getElementById('reg-account').value.trim();
  var name = document.getElementById('reg-name').value.trim();
  var p1 = document.getElementById('reg-pwd').value, p2 = document.getElementById('reg-pwd2').value;
  var err = document.getElementById('reg-err');
  if (authRole === 'student' ? !/^[A-Za-z0-9]{4,20}$/.test(account) : !/^1\d{10}$/.test(account)) {
    err.textContent = authRole === 'student' ? '学号需为 4-20 位数字或字母' : '请输入 11 位手机号'; return false;
  }
  if (!name) { err.textContent = '请输入姓名'; return false; }
  if (p1.length < 6) { err.textContent = '密码至少 6 位'; return false; }
  if (p1 !== p2) { err.textContent = '两次输入的密码不一致'; return false; }
  if (MODE === 'online') {
    try {
      await api('/api/auth/register', { method:'POST', body:{ role:authRole, account:account, name:name, password:p1 } });
      /* 注册成功后自动登录 */
      var j = await api('/api/auth/login', { method:'POST', body:{ role:authRole, account:account, password:p1 } });
      TOKEN = j.token; ME = j.user; setSession(j.user, j.token);
      err.textContent = '';
      toggleAuthForm(false);
      await refreshMine();
      renderChrome(); showView('home');
      return true;
    } catch(e) { err.textContent = e.message; return false; }
  }
  if (usersDB().users.find(function(x){ return x.role === authRole && x.account === account; })) {
    err.textContent = '该账号已注册，请直接登录'; return false;
  }
  var db = usersDB();
  var u = { uid: (authRole === 'student' ? 's:' : 't:') + account, role:authRole, account:account, name:name,
            passHash:hashPwd(p1), mustChange:false, createdAt:Date.now() };
  db.users.push(u); saveUsers(db);
  ME = u; setSession(u); err.textContent = '';
  toggleAuthForm(false);
  renderChrome(); showView('home');
  return true;
}
async function doChangePw(){
  var u = currentUser();
  if (!u) { showView('login'); return false; }
  var p1 = document.getElementById('cp-new').value, p2 = document.getElementById('cp-new2').value;
  var err = document.getElementById('cp-err');
  if (p1.length < 6) { err.textContent = '新密码至少 6 位'; return false; }
  if (p1 === DEFAULT_PWD) { err.textContent = '新密码不能与初始密码相同'; return false; }
  if (p1 !== p2) { err.textContent = '两次输入的密码不一致'; return false; }
  if (MODE === 'online') {
    try {
      await api('/api/auth/change-password', { method:'POST', body:{ newPassword:p1 } });
      /* 后端已清除全部会话：回登录页用新密码登录 */
      clearLogin();
      document.getElementById('cp-new').value = ''; document.getElementById('cp-new2').value = '';
      setAuthRole(u.role);
      toggleAuthForm(false);
      renderChrome(); showView('login');
      loginErr('密码修改成功，请使用新密码重新登录', true);
      return true;
    } catch(e) { err.textContent = e.message; return false; }
  }
  var db = usersDB();
  var target = db.users.find(function(x){ return x.uid === u.uid; });
  target.passHash = hashPwd(p1); target.mustChange = false;
  saveUsers(db);
  ME = target; setSession(target); renderChrome();
  err.textContent = '';
  document.getElementById('cp-new').value = ''; document.getElementById('cp-new2').value = '';
  showView('home');
  return true;
}
function migrateVisitorRecords(u){
  var legacy = jget('qixue3d_records_v1', null);
  if (!legacy || !legacy.courses || !Object.keys(legacy.courses).length) return;
  var key = 'qixue3d_records_' + u.uid;
  var mine = jget(key, null);
  if (mine && mine.courses && Object.keys(mine.courses).length) return;   // 已有自己的记录则不迁移
  jset(key, legacy);
}

/* ---------- 班级（学习通式：邀请码加入） ---------- */
async function renderClasses(){
  var u = currentUser();
  var box = document.getElementById('classes-body');
  if (!u) { box.innerHTML = '<div class="empty">请先登录</div>'; return; }
  if (MODE === 'online') {
    try {
      var j = await api('/api/classes');
      TEACHER_LIST = j.classes;
      if (u.role === 'teacher') renderTeacherClassesOnline(box, u, j.classes);
      else renderStudentClassesOnline(box, u, j.classes);
    } catch(e) {
      box.innerHTML = '<div class="empty">' + e.message + '</div>';
    }
    return;
  }
  if (u.role === 'teacher') { renderTeacherClassesOffline(box, u); return; }
  renderStudentClassesOffline(box, u);
}

/* —— 在线渲染 —— */
var ONLINE_JOIN_HINT = '<div class="join-hint">💡 邀请码只在<b>在线模式</b>下全校通用。若提示「邀请码不存在」：请确认老师是用 <b>启动系统.bat</b>（在线模式）创建的班级；如果老师用「启动本地预览.bat」开的是<b>离线单机模式</b>，其班级数据只保存在老师那台电脑的浏览器里，在线学生无法加入。</div>';
var OFFLINE_CLASS_WARN = '<div class="cls-warn">⚠️ 当前是<b>离线单机模式</b>：班级数据只保存在本机浏览器。老师和学生必须在<b>同一台电脑、同一浏览器</b>上使用离线模式，才能互相看到班级。跨电脑请统一运行「启动系统.bat」使用在线模式（顶栏显示「在线模式」绿色徽标）。</div>';
function fmtShort(sec){
  sec = Math.round(sec || 0);
  if (sec < 60) return sec + '秒';
  if (sec < 3600) return Math.round(sec / 60) + '分';
  return (sec / 3600).toFixed(1) + 'h';
}
function classPageHead(title, desc){
  return '<div class="page-head"><div class="k">CLASS</div><h2>' + title + '</h2><p>' + desc + '</p></div>';
}
function renderTeacherClassesOnline(box, u, classes){
  var html = classPageHead('班级管理',
    '创建班级后把 6 位邀请码发给学生，学生在「我的班级」输入即可加入；加入后你可以在「班级学情」看到每个人的进度。') + ONLINE_JOIN_HINT;
  html += '<div class="inline-form panel">' +
    '<div class="field" style="max-width:320px;margin:0"><label>班级名称</label><input id="cls-name" placeholder="如：高二（3）班 · 物理兴趣班"></div>' +
    '<button class="btn primary" onclick="createClass()">＋ 创建班级</button></div>';
  if (!classes.length) {
    html += '<div class="panel"><div class="empty">还没有班级 —— 在上面输入名称，点击「创建班级」。</div></div>';
    box.innerHTML = html; return;
  }
  html += '<div class="class-grid">' + classes.map(function(c){
    var members = c.members || [];
    var maxSec = Math.max.apply(null, members.map(function(m){ return m.seconds || 0; }).concat([1]));
    var roster = members.map(function(s){
      var pct = Math.max(3, Math.round((s.seconds || 0) / maxSec * 100));
      return '<div class="stu"><div class="sa">' + String(s.name || s.account || '学').slice(0, 1) + '</div>' +
        '<div class="sn"><b>' + (s.name || '学生 ' + s.account) + '</b><small>' + s.account + ' · 学过 ' + s.courseCount + ' 门</small></div>' +
        '<div class="pbar"><i style="width:' + pct + '%"></i></div><span class="pct">' + fmtShort(s.seconds) + '</span>' +
        '<button class="mini-btn danger" onclick="removeStudent(' + c.id + ',' + s.uid + ')">移出</button></div>';
    }).join('');
    return '<div class="class-card"><div class="head"><div><h3>' + c.name + '</h3>' +
      '<div class="cnt">创建于 ' + fmtDate(c.createdAt && Date.parse(c.createdAt)) + ' · ' + members.length + ' 名学生</div></div>' +
      '<button class="mini-btn" onclick="showView(\'teacher\')">学情 ›</button></div>' +
      '<div class="code-box"><div><div class="lbl">班级邀请码 · 学生端输入加入</div><div class="code">' + c.code + '</div></div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">' +
        '<button class="mini-btn" onclick="copyCode(\'' + c.code + '\')">复制</button>' +
        '<button class="mini-btn" onclick="regenCode(' + c.id + ')">重置</button></div></div>' +
      '<div class="roster">' + (roster || '<div class="empty" style="padding:22px">还没有学生加入，把上面的邀请码发给他们吧</div>') + '</div>' +
      '<div class="ops"><button class="mini-btn" onclick="renameClass(' + c.id + ')">重命名</button>' +
      '<button class="mini-btn danger" onclick="dissolveClass(' + c.id + ')">解散班级</button></div></div>';
  }).join('') + '</div>';
  box.innerHTML = html;
}
function renderStudentClassesOnline(box, u, classes){
  var html = classPageHead('我的班级',
    '向老师索取 6 位邀请码，输入即可加入班级；加入后你的学习记录会同步到老师的班级学情。');
  html += '<div class="inline-form panel">' +
    '<div class="field" style="max-width:260px;margin:0"><label>班级邀请码</label><input id="join-code" placeholder="6 位邀请码" style="letter-spacing:.2em;text-transform:uppercase"></div>' +
    '<button class="btn primary" onclick="joinClass()">加入班级</button>' +
    '<div class="auth-err" id="join-err" style="margin:0;text-align:left;flex-basis:100%"></div>' +
    ONLINE_JOIN_HINT + '</div>';
  if (!classes.length) {
    html += '<div class="panel"><div class="empty">还没有加入任何班级 —— 输入老师提供的邀请码即可加入。</div></div>';
    box.innerHTML = html; return;
  }
  html += '<div class="class-grid">' + classes.map(function(c){
    return '<div class="class-card"><div class="head"><div><h3>' + c.name + '</h3>' +
      '<div class="cnt">授课教师：' + (c.teacherName || '—') + '</div></div>' +
      '<button class="mini-btn danger" onclick="leaveClass(' + c.id + ')">退出班级</button></div>' +
      '<div class="roster"><div style="padding:16px 0;font-size:12.5px;color:var(--dim);line-height:1.8">' +
      '你的学习记录会同步到教师端班级学情看板，老师可以看到你的学习时长与进度。</div></div>' +
      '<div class="ops"><button class="mini-btn" onclick="showView(\'records\')">查看我的记录</button>' +
      '<button class="mini-btn" onclick="showView(\'library\')">去课程库</button></div></div>';
  }).join('') + '</div>';
  box.innerHTML = html;
}
/* —— 在线操作 —— */
async function createClass(){
  var name = document.getElementById('cls-name').value.trim();
  if (!name) { alert('请输入班级名称'); return; }
  if (MODE === 'online') {
    try { await api('/api/classes', { method:'POST', body:{ name:name } }); renderClasses(); }
    catch(e) { alert(e.message); }
    return;
  }
  createClassOffline(name);
}
async function renameClass(cid){
  if (MODE === 'online') {
    var c = (TEACHER_LIST || []).find(function(x){ return x.id === cid; });
    var name = prompt('新的班级名称：', c ? c.name : '');
    if (name === null) return;
    name = name.trim(); if (!name) return;
    try { await api('/api/classes/' + cid, { method:'PUT', body:{ name:name } }); renderClasses(); }
    catch(e) { alert(e.message); }
    return;
  }
  offlineClassOp(cid, function(c){
    var name = prompt('新的班级名称：', c.name);
    if (name === null) return;
    name = name.trim(); if (!name) return;
    c.name = name;
  });
}
async function regenCode(cid){
  if (!confirm('重置邀请码后，旧邀请码将立即失效，确定继续？')) return;
  if (MODE === 'online') {
    try {
      var j = await api('/api/classes/' + cid + '/code/reset', { method:'POST' });
      renderClasses();
      alert('新邀请码：' + j.code);
    } catch(e) { alert(e.message); }
    return;
  }
  offlineClassOp(cid, function(c){ c.code = genCode(); });
}
async function dissolveClass(cid){
  if (!confirm('解散班级将同时移除全部成员关系，确定解散？')) return;
  if (MODE === 'online') {
    try { await api('/api/classes/' + cid, { method:'DELETE' }); renderClasses(); }
    catch(e) { alert(e.message); }
    return;
  }
  var db = offlineClassDB();
  db.classes = db.classes.filter(function(x){ return x.id !== cid; });
  jset('qixue3d_class_v1', db);
  renderClasses();
}
async function removeStudent(cid, uid){
  var s = null;
  if (MODE === 'online') {
    (TEACHER_LIST || []).forEach(function(c){ if (c.id === cid) (c.members || []).forEach(function(m){ if (m.uid === uid) s = m; }); });
  } else {
    var u = usersDB().users.find(function(x){ return x.uid === uid; });
    s = { name: u ? displayName(u) : '该学生' };
  }
  if (!confirm('将「' + (s ? (s.name || s.account) : '该学生') + '」移出班级？')) return;
  if (MODE === 'online') {
    try { await api('/api/classes/' + cid + '/members/' + uid, { method:'DELETE' }); renderClasses(); }
    catch(e) { alert(e.message); }
    return;
  }
  offlineClassOp(cid, function(c){
    c.studentUids = (c.studentUids || []).filter(function(x){ return x !== uid; });
    delete (c.joined || {})[uid];
  });
}
async function joinClass(){
  var code = document.getElementById('join-code').value.trim().toUpperCase();
  var err = document.getElementById('join-err');
  if (!code) { err.textContent = '请输入老师提供的邀请码'; return false; }
  if (MODE === 'online') {
    try {
      await api('/api/classes/join', { method:'POST', body:{ code:code } });
      err.textContent = '';
      renderClasses();
      return true;
    } catch(e) { err.textContent = e.message; return false; }
  }
  return joinClassOffline(code, err);
}
async function leaveClass(cid){
  if (!confirm('确定退出该班级？')) return;
  if (MODE === 'online') {
    try { await api('/api/classes/' + cid + '/members/me', { method:'DELETE' }); renderClasses(); }
    catch(e) { alert(e.message); }
    return;
  }
  var u = currentUser();
  var db = offlineClassDB();
  var c = db.classes.find(function(x){ return x.id === cid; });
  if (!c) return;
  c.studentUids = (c.studentUids || []).filter(function(x){ return x !== u.uid; });
  delete (c.joined || {})[u.uid];
  jset('qixue3d_class_v1', db);
  renderClasses();
}

/* —— 离线渲染/操作（localStorage） —— */
function genCode(){
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
  for (var i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}
function offlineClassDB(){ return jget('qixue3d_class_v1', { schemaVersion:1, classes:[] }); }
function renderTeacherClassesOffline(box, u){
  var classes = offlineClassDB().classes.filter(function(c){ return c.teacherUid === u.uid; });
  var html = classPageHead('班级管理',
    '创建班级后把 6 位邀请码发给学生，学生在「我的班级」输入即可加入。') + OFFLINE_CLASS_WARN;
  html += '<div class="inline-form panel">' +
    '<div class="field" style="max-width:320px;margin:0"><label>班级名称</label><input id="cls-name" placeholder="如：高二（3）班 · 物理兴趣班"></div>' +
    '<button class="btn primary" onclick="createClass()">＋ 创建班级</button></div>';
  if (!classes.length) {
    html += '<div class="panel"><div class="empty">还没有班级 —— 上面输入名称，点击「创建班级」。</div></div>';
    box.innerHTML = html; return;
  }
  html += '<div class="class-grid">' + classes.map(function(c){
    var uids = c.studentUids || [];
    var rows = uids.map(function(uid){
      var s = usersDB().users.find(function(x){ return x.uid === uid; });
      var rec = jget('qixue3d_records_' + uid, { courses:{} }).courses || {}, secs = 0, n = 0;
      Object.keys(rec).forEach(function(k){ secs += rec[k].seconds || 0; n++; });
      var name = s ? displayName(s) : '（已注销）';
      var account = s ? s.account : uid.slice(2);
      return { name:name, account:account, secs:secs, n:n };
    });
    var maxSec = Math.max.apply(null, rows.map(function(r){ return r.secs; }).concat([1]));
    var roster = rows.map(function(r, i){
      var pct = Math.max(3, Math.round(r.secs / maxSec * 100));
      return '<div class="stu"><div class="sa">' + String(r.name).slice(0, 1) + '</div>' +
        '<div class="sn"><b>' + r.name + '</b><small>' + r.account + ' · 学过 ' + r.n + ' 门</small></div>' +
        '<div class="pbar"><i style="width:' + pct + '%"></i></div><span class="pct">' + fmtShort(r.secs) + '</span>' +
        '<button class="mini-btn danger" onclick="removeStudent(\'' + c.id + '\',\'' + uids[i] + '\')">移出</button></div>';
    }).join('');
    return '<div class="class-card"><div class="head"><div><h3>' + c.name + '</h3>' +
      '<div class="cnt">创建于 ' + fmtDate(c.createdAt) + ' · ' + uids.length + ' 名学生</div></div>' +
      '<button class="mini-btn" onclick="showView(\'teacher\')">学情 ›</button></div>' +
      '<div class="code-box"><div><div class="lbl">班级邀请码 · 学生端输入加入</div><div class="code">' + c.code + '</div></div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">' +
        '<button class="mini-btn" onclick="copyCode(\'' + c.code + '\')">复制</button>' +
        '<button class="mini-btn" onclick="regenCode(\'' + c.id + '\')">重置</button></div></div>' +
      '<div class="roster">' + (roster || '<div class="empty" style="padding:22px">还没有学生加入，把上面的邀请码发给他们吧</div>') + '</div>' +
      '<div class="ops"><button class="mini-btn" onclick="renameClass(\'' + c.id + '\')">重命名</button>' +
      '<button class="mini-btn danger" onclick="dissolveClass(\'' + c.id + '\')">解散班级</button></div></div>';
  }).join('') + '</div>';
  box.innerHTML = html;
}
function renderStudentClassesOffline(box, u){
  var classes = offlineClassDB().classes.filter(function(c){ return (c.studentUids || []).indexOf(u.uid) >= 0; });
  var html = classPageHead('我的班级',
    '向老师索取 6 位邀请码，输入即可加入班级；加入后你的学习记录会同步到老师的班级学情。') + OFFLINE_CLASS_WARN;
  html += '<div class="inline-form panel">' +
    '<div class="field" style="max-width:260px;margin:0"><label>班级邀请码</label><input id="join-code" placeholder="6 位邀请码" style="letter-spacing:.2em;text-transform:uppercase"></div>' +
    '<button class="btn primary" onclick="joinClass()">加入班级</button>' +
    '<div class="auth-err" id="join-err" style="margin:0;text-align:left;flex-basis:100%"></div></div>';
  if (!classes.length) {
    html += '<div class="panel"><div class="empty">还没有加入任何班级 —— 输入老师提供的邀请码即可加入。</div></div>';
    box.innerHTML = html; return;
  }
  html += '<div class="class-grid">' + classes.map(function(c){
    return '<div class="class-card"><div class="head"><div><h3>' + c.name + '</h3>' +
      '<div class="cnt">授课教师：' + (c.teacherName || '—') + ' · 共 ' + (c.studentUids || []).length + ' 名同学</div></div>' +
      '<button class="mini-btn danger" onclick="leaveClass(\'' + c.id + '\')">退出班级</button></div>' +
      '<div class="roster"><div style="padding:16px 0;font-size:12.5px;color:var(--dim);line-height:1.8">' +
      '你的学习记录会同步到教师端班级学情看板。</div></div>' +
      '<div class="ops"><button class="mini-btn" onclick="showView(\'records\')">查看我的记录</button>' +
      '<button class="mini-btn" onclick="showView(\'library\')">去课程库</button></div></div>';
  }).join('') + '</div>';
  box.innerHTML = html;
}
function createClassOffline(name){
  var u = currentUser();
  var db = offlineClassDB();
  db.classes.push({ id:'c' + Date.now().toString(36) + Math.floor(Math.random()*1e4), name:name, code:genCode(),
                    teacherUid:u.uid, teacherName:displayName(u), createdAt:Date.now(), studentUids:[], joined:{} });
  jset('qixue3d_class_v1', db);
  renderClasses();
}
function joinClassOffline(code, err){
  var u = currentUser();
  var db = offlineClassDB();
  var c = db.classes.find(function(x){ return x.code === code; });
  if (!c) { err.textContent = '邀请码不存在，请核对后重试'; return false; }
  if ((c.studentUids || []).indexOf(u.uid) >= 0) { err.textContent = '你已在该班级中'; return false; }
  c.studentUids = c.studentUids || []; c.joined = c.joined || {};
  c.studentUids.push(u.uid); c.joined[u.uid] = Date.now();
  jset('qixue3d_class_v1', db);
  err.textContent = '';
  renderClasses();
  return true;
}
function offlineClassOp(cid, fn){
  var db = offlineClassDB();
  var c = db.classes.find(function(x){ return x.id === cid; });
  if (!c) return;
  fn(c, db);
  jset('qixue3d_class_v1', db);
  renderClasses();
}

/* ---------- 学情看板（教师端） ---------- */
function renderTeacher(){
  if (MODE === 'online') { renderTeacherOnline(); return; }
  renderTeacherOffline();
}
/* 学科时长分布（橙色进度条） */
function subjectBarsHTML(bySub, maxSub){
  var keys = ['phys','chem','bio','geo'].filter(function(s){ return bySub[s]; });
  if (!keys.length) return '<div class="empty" style="padding:20px">暂无数据</div>';
  return keys.map(function(s){
    var pct = Math.max(2, Math.round(bySub[s] / maxSub * 100));
    return '<div class="subj-bar"><span class="lbl">' + SUBJECTS[s].name + '</span>' +
      '<span class="track"><i class="fill" style="width:' + pct + '%"></i></span>' +
      '<span class="val">' + fmtDur(bySub[s]) + '</span></div>';
  }).join('');
}
function panelTitle(t, extra){
  return '<div class="panel-title"><b>' + t + '</b>' + (extra ? '<span>' + extra + '</span>' : '') + '</div>';
}
function renderTeacherOnline(){
  api('/api/records/teacher/stats').then(function(st){
    LAST_STATS = st;
    var students = st.students, courses = st.courses;
    var totSec = 0, totVisits = 0, courseSet = {}, bySub = {}, maxSub = 1;
    courses.forEach(function(r){
      totSec += r.seconds || 0; totVisits += r.visits || 0;
      courseSet[r.slug] = 1;
      var c = courseBy(r.slug);
      var s = c ? c.subject : 'phys';
      bySub[s] = (bySub[s] || 0) + (r.seconds || 0);
    });
    Object.keys(bySub).forEach(function(s){ maxSub = Math.max(maxSub, bySub[s]); });
    var maxStu = Math.max.apply(null, students.map(function(x){ return x.seconds || 0; }).concat([1]));
    document.getElementById('t-stats').innerHTML =
      stat(totVisits, '学习总人次') + stat(fmtDur(totSec), '总学习时长') + stat(Object.keys(courseSet).length, '覆盖课程数') +
      stat(students.length, '班级学生数');
    var subKeys = ['phys','chem','bio','geo'].filter(function(s){ return bySub[s]; });
    document.getElementById('t-subject').innerHTML = panelTitle('学科时长分布') + subjectBarsHTML(bySub, maxSub);
    document.getElementById('t-students').innerHTML =
      panelTitle('学生学习明细', students.length + ' 人') +
      (students.length ? '<div class="table-wrap"><table><thead><tr><th>学生</th><th>学号</th><th>课程数</th><th style="width:30%">总时长</th><th>最近学习</th></tr></thead><tbody>' +
        students.map(function(r){
          var pct = Math.round((r.seconds || 0) / maxStu * 100);
          return '<tr><td><b>' + (r.name || '学生 ' + r.account) + '</b></td><td>' + r.account + '</td><td>' + r.courseCount + ' 门</td>' +
            '<td><div style="display:flex;align-items:center;gap:10px"><div style="flex:1;height:6px;border-radius:100px;background:rgba(255,255,255,.09);overflow:hidden"><div class="bar" style="width:' + Math.max(pct,3) + '%;height:100%"></div></div><span style="font-size:11.5px;color:var(--dimmer);white-space:nowrap">' + fmtDur(r.seconds) + '</span></div></td>' +
            '<td>' + fmtDate(r.lastAt) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="empty">还没有学生加入你的班级。学生用邀请码加入后，学习记录会自动出现在这里。</div>');
    document.getElementById('t-table').innerHTML = courses.length
      ? panelTitle('课程学习明细', courses.length + ' 门') + '<div class="table-wrap"><table><thead><tr><th>课程</th><th>学科</th><th>学习人数</th><th>时长</th><th>打开次数</th><th>最近学习</th></tr></thead><tbody>' +
        courses.map(function(r){
          var c = courseBy(r.slug);
          return '<tr><td><b>' + (c ? c.title : (r.title || r.slug)) + '</b></td><td>' + (c ? SUBJECTS[c.subject].name : '—') + '</td>' +
            '<td>' + r.learners + ' 人</td><td>' + fmtDur(r.seconds) + '</td><td>' + r.visits + '</td><td>' + fmtDate(r.lastAt) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty">暂无学习数据。</div>';
  }).catch(function(e){
    document.getElementById('t-stats').innerHTML = '';
    document.getElementById('t-students').innerHTML = '<div class="empty">' + e.message + '</div>';
  });
}
function renderTeacherOffline(){
  var out = [], db = usersDB();
  for (var i = 0; i < localStorage.length; i++){
    var k = localStorage.key(i);
    if (k && k.indexOf('qixue3d_records_') === 0 && k !== 'qixue3d_records_v1'){
      var uid = k.slice('qixue3d_records_'.length);
      var u = db.users.find(function(x){ return x.uid === uid; });
      var recs = jget(k, { courses:{} }).courses || {};
      out.push({ uid:uid, user:u || null, name:u ? displayName(u) : '（未知账号）', account:u ? u.account : '—',
                 role:u ? u.role : '?', courses:recs });
    }
  }
  var all = out;
  var totSec = 0, totVisits = 0, courseSet = {}, bySub = {}, maxSub = 1;
  all.forEach(function(r){
    Object.keys(r.courses).forEach(function(slug){
      var rec = r.courses[slug];
      totSec += rec.seconds || 0; totVisits += rec.visits || 0;
      courseSet[slug] = 1;
      var c = courseBy(slug);
      var s = c ? c.subject : 'phys';
      bySub[s] = (bySub[s] || 0) + (rec.seconds || 0);
    });
  });
  Object.keys(bySub).forEach(function(s){ maxSub = Math.max(maxSub, bySub[s]); });
  document.getElementById('t-stats').innerHTML =
    stat(totVisits, '学习总人次') + stat(fmtDur(totSec), '总学习时长') + stat(Object.keys(courseSet).length, '覆盖课程数') +
    stat(all.filter(function(r){ return r.role === 'student'; }).length, '有记录的学生数');
  var subKeys = ['phys','chem','bio','geo'].filter(function(s){ return bySub[s]; });
  document.getElementById('t-subject').innerHTML = panelTitle('学科时长分布') + subjectBarsHTML(bySub, maxSub);
  var students = all.filter(function(r){ return r.role === 'student'; });
  document.getElementById('t-students').innerHTML =
    panelTitle('学生学习明细', students.length + ' 人') +
    (students.length ? '<div class="table-wrap"><table><thead><tr><th>学生</th><th>学号</th><th>课程数</th><th style="width:30%">总时长</th><th>最近学习</th></tr></thead><tbody>' +
      students.map(function(r){
        var secs = 0, n = 0, last = 0;
        Object.keys(r.courses).forEach(function(slug){
          var rec = r.courses[slug];
          secs += rec.seconds || 0; n++; last = Math.max(last, rec.lastAt || 0);
        });
        var maxS = Math.max.apply(null, students.map(function(x){
          return Object.keys(x.courses).reduce(function(a, k){ return a + (x.courses[k].seconds || 0); }, 0);
        }).concat([1]));
        var pct = Math.round(secs / maxS * 100);
        return '<tr><td><b>' + r.name + '</b></td><td>' + r.account + '</td><td>' + n + ' 门</td>' +
          '<td><div style="display:flex;align-items:center;gap:10px"><div style="flex:1;height:6px;border-radius:100px;background:rgba(255,255,255,.09);overflow:hidden"><div class="bar" style="width:' + Math.max(pct,3) + '%;height:100%"></div></div><span style="font-size:11.5px;color:var(--dimmer);white-space:nowrap">' + fmtDur(secs) + '</span></div></td>' +
          '<td>' + fmtDate(last) + '</td></tr>';
      }).join('') + '</tbody></table></div>'
      : '<div class="empty">还没有学生的学习记录。学生登录后打开课程，记录会自动归属到学生名下。</div>');
  var rows = [];
  all.forEach(function(r){
    Object.keys(r.courses).forEach(function(slug){
      var rec = r.courses[slug];
      var c = courseBy(slug);
      rows.push({ who:r.name, title:c ? c.title : (rec.title || slug), subject:c ? SUBJECTS[c.subject].name : '—',
                  seconds:rec.seconds || 0, visits:rec.visits || 0, lastAt:rec.lastAt || 0 });
    });
  });
  document.getElementById('t-table').innerHTML = rows.length
    ? panelTitle('课程学习明细', rows.length + ' 条') + '<div class="table-wrap"><table><thead><tr><th>学习者</th><th>课程</th><th>学科</th><th>时长</th><th>打开次数</th><th>最近学习</th></tr></thead><tbody>' +
      rows.sort(function(a,b){ return b.lastAt - a.lastAt; }).map(function(row){
        return '<tr><td>' + row.who + '</td><td><b>' + row.title + '</b></td><td>' + row.subject + '</td><td>' + fmtDur(row.seconds) + '</td><td>' + row.visits + '</td><td>' + fmtDate(row.lastAt) + '</td></tr>';
      }).join('') + '</tbody></table></div>'
    : '<div class="empty">暂无学习数据。</div>';
}
function stat(v, l){ return '<div class="stat"><div class="v">' + v + '</div><div class="l">' + l + '</div></div>'; }

/* ---------- 我的记录 ---------- */
function myRecordList(u){
  if (MODE === 'online') return Object.keys(MY).map(function(k){ return MY[k]; });
  var d = jget('qixue3d_records_' + u.uid, { schemaVersion:1, courses:{} });
  return Object.keys((d && d.courses) || {}).map(function(k){ return d.courses[k]; });
}
function renderRecords(){
  var u = currentUser();
  if (!u) return;
  if (MODE === 'online') { refreshMine().then(renderRecordsInner); return; }
  renderRecordsInner();
}
function renderRecordsInner(){
  var u = currentUser();
  if (!u) return;
  var list = myRecordList(u);
  var totSec = list.reduce(function(a, r){ return a + (r.seconds || 0); }, 0);
  var totVisits = list.reduce(function(a, r){ return a + (r.visits || 0); }, 0);
  var done = list.filter(function(r){ return (r.seconds || 0) > 60; }).length;
  document.getElementById('rec-stats').innerHTML =
    stat(totSec > 0 ? fmtDur(totSec) : '0', '累计学习时长') + stat(list.length, '学过的课程') +
    stat(done, '完整学完') + stat(totVisits, '打开次数');
  var panel = document.getElementById('rec-panel');
  if (!list.length) {
    panel.innerHTML = '<div class="empty">还没有记录 —— 去<a onclick="showView(\'library\')">课程库</a>挑一门课开始吧。</div>';
    return;
  }
  list.sort(function(a, b){ return (b.lastAt || 0) - (a.lastAt || 0); });
  panel.innerHTML = '<div class="rec-list">' + list.map(function(r){
    var c = courseBy(r.slug) || { title:r.title || r.slug, file:'courses/' + r.slug + '.html', subject:'phys', cover:'' };
    return '<div class="rec-item" onclick="showView(\'detail\',\'' + r.slug + '\')">' +
      (c.cover ? '<img src="' + c.cover + '" alt="" loading="lazy">' : '') +
      '<div class="tx"><b>' + c.title + '</b><small>' + subjName(c.subject) + ' · ' + fmtDate(r.lastAt) + '</small></div>' +
      '<div class="rt"><b>' + fmtDur(r.seconds) + '</b><small>' + (r.visits || 1) + ' 次</small></div></div>';
  }).join('') + '</div>';
}

/* ---------- 我的（个人中心） ---------- */
function renderMe(){
  var u = currentUser();
  var box = document.getElementById('me-body');
  if (!box) return;
  if (!u) { box.innerHTML = '<div class="empty">请先登录</div>'; return; }
  var list = myRecordList(u);
  var totSec = list.reduce(function(a, r){ return a + (r.seconds || 0); }, 0);
  var totVisits = list.reduce(function(a, r){ return a + (r.visits || 0); }, 0);
  var done = list.filter(function(r){ return (r.seconds || 0) > 60; }).length;
  var last = list.slice().sort(function(a, b){ return (b.lastAt || 0) - (a.lastAt || 0); })[0];
  var lastC = last ? courseBy(last.slug) : null;
  var isT = u.role === 'teacher';
  var light = document.documentElement.getAttribute('data-theme') === 'light';
  box.innerHTML =
    '<div class="me-head"><div class="me-ava">' + avatarChar(u) + '</div>' +
      '<div><b>' + displayName(u) + '</b><span class="no">' + (isT ? '教师账号 ' : '学号 ') + u.account + '</span></div>' +
    '</div>' +
    '<div id="me-class-badge"><span class="me-class">🎓 正在读取班级…</span></div>' +
    '<div class="me-stats">' +
      '<div class="it"><b>' + (isT ? list.length : totVisits) + '</b><span>' + (isT ? '覆盖课程' : '实验次数') + '</span></div>' +
      '<div class="it"><b>' + (totSec >= 3600 ? (totSec / 3600).toFixed(1) + 'h' : Math.round(totSec / 60) + 'm') + '</b><span>学习时长</span></div>' +
      '<div class="it"><b>' + done + '</b><span>完成实验</span></div>' +
    '</div>' +
    '<div class="me-panels">' +
      '<div class="m-panel">' +
        '<div class="m-row" onclick="showView(\'' + (isT ? 'classes' : 'classes') + '\')">' +
          '<div class="ri">🏫</div><div class="tx">' + (isT ? '班级管理' : '我的班级') +
          '<small id="me-class-sub">查看班级与邀请码</small></div><span class="chev">›</span></div>' +
        '<div class="m-row" onclick="showView(\'records\')">' +
          '<div class="ri">📊</div><div class="tx">学习记录' +
          '<small>' + (lastC ? '最近：' + lastC.title + ' · ' + fmtDate(last.lastAt) : '还没有学习记录') + '</small></div>' +
          '<span class="chev">›</span></div>' +
      '</div>' +
      '<div class="m-panel">' +
        '<div class="m-row" onclick="toggleTheme()">' +
          '<div class="ri">' + (light ? '☀️' : '🌙') + '</div><div class="tx">外观主题' +
          '<small>当前：' + (light ? '明亮模式' : '夜晚模式') + ' · 点击切换</small></div><span class="chev">›</span></div>' +
        '<div class="m-row" onclick="showView(\'changepw\')">' +
          '<div class="ri">🔑</div><div class="tx">修改密码<small>建议定期更换登录密码</small></div><span class="chev">›</span></div>' +
        '<div class="m-row" onclick="showView(\'about\')">' +
          '<div class="ri">ℹ️</div><div class="tx">关于启学三维<small>v3.0 · CC BY-NC 4.0</small></div><span class="chev">›</span></div>' +
      '</div>' +
    '</div>' +
    '<div class="actions"><button class="btn ghost small" onclick="logout()">退出登录</button></div>';
  /* 班级信息（在线拉接口，离线读本地） */
  function fill(cls){
    var badge = document.getElementById('me-class-badge');
    var sub = document.getElementById('me-class-sub');
    if (!cls || !cls.length){
      if (badge) badge.innerHTML = '<span class="me-class" style="color:var(--dimmer);background:var(--glass);border-color:var(--line)">🎓 暂未加入班级</span>';
      if (sub) sub.textContent = isT ? '创建班级并分享邀请码' : '输入邀请码加入班级';
      return;
    }
    var c = cls[0];
    if (badge) badge.innerHTML = '<span class="me-class">🎓 ' + c.name +
      (isT ? ' · ' + ((c.members || []).length) + ' 名学生' : (c.teacherName ? ' · 班主任 ' + c.teacherName : '')) + '</span>';
    if (sub) sub.textContent = isT
      ? (cls.length + ' 个班级 · 邀请码 ' + (c.code || '—'))
      : ('共 ' + cls.length + ' 个班级 · 邀请码 ' + (c.code || '—'));
  }
  if (MODE === 'online'){
    api('/api/classes').then(function(j){ fill(j.classes); }).catch(function(){ fill([]); });
  } else {
    var db = offlineClassDB();
    fill(db.classes.filter(function(c){
      return u.role === 'teacher' ? c.teacherUid === u.uid : (c.studentUids || []).indexOf(u.uid) >= 0;
    }));
  }
}
function exportRecords(){
  var u = currentUser();
  var d;
  if (MODE === 'online') d = JSON.stringify({ schemaVersion:1, courses:MY });
  else d = u ? JSON.stringify(jget('qixue3d_records_' + u.uid, { schemaVersion:1, courses:{} })) : (localStorage.getItem('qixue3d_records_v1') || '{}');
  download('启学三维-学习记录-' + new Date().toISOString().slice(0,10) + '.json', d, 'application/json');
}
async function clearRecords(){
  var u = currentUser();
  if (!u || !confirm('确定清空「' + displayName(u) + '」的全部学习记录？此操作不可恢复。')) return;
  if (MODE === 'online') {
    try { await api('/api/records/me', { method:'DELETE' }); MY = {}; } catch(e) { alert(e.message); return; }
  } else {
    jset('qixue3d_records_' + u.uid, { schemaVersion:1, courses:{} });
  }
  renderRecords();
}
function exportCSV(){
  var rows = [['学习者','学号','课程','学科','学习时长(秒)','打开次数','最近学习']];
  if (MODE === 'online') {
    if (!LAST_STATS) { alert('学情数据尚未加载'); return; }
    LAST_STATS.students.forEach(function(s){
      rows.push([s.name || ('学生 ' + s.account), s.account, '', '', s.seconds || 0, s.visits || 0,
        s.lastAt ? new Date(s.lastAt).toLocaleString('zh-CN', { hour12:false }) : '']);
    });
    LAST_STATS.courses.forEach(function(r){
      var c = courseBy(r.slug);
      rows.push(['', '', c ? c.title : (r.title || r.slug), c ? SUBJECTS[c.subject].name : '', r.seconds || 0, r.visits || 0,
        r.lastAt ? new Date(r.lastAt).toLocaleString('zh-CN', { hour12:false }) : '']);
    });
  } else {
    var db = usersDB();
    for (var i = 0; i < localStorage.length; i++){
      var k = localStorage.key(i);
      if (k && k.indexOf('qixue3d_records_') === 0 && k !== 'qixue3d_records_v1'){
        var uid = k.slice('qixue3d_records_'.length);
        var u = db.users.find(function(x){ return x.uid === uid; });
        var recs = jget(k, { courses:{} }).courses || {};
        Object.keys(recs).forEach(function(slug){
          var rec = recs[slug], c = courseBy(slug);
          rows.push([u ? displayName(u) : '未知', u ? u.account : '—', c ? c.title : (rec.title || slug),
            c ? SUBJECTS[c.subject].name : '', rec.seconds || 0, rec.visits || 0,
            new Date(rec.lastAt || 0).toLocaleString('zh-CN', { hour12:false })]);
        });
      }
    }
  }
  var csv = '\uFEFF' + rows.map(function(row){ return row.map(function(v){ return '"' + String(v).replace(/"/g,'""') + '"'; }).join(','); }).join('\r\n');
  download('启学三维-学情报表-' + new Date().toISOString().slice(0,10) + '.csv', csv, 'text/csv');
}
function download(filename, content, mime){
  var blob = new Blob([content], { type:mime });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1000);
}

/* ---------- 通用：轻提示 / 复制 ---------- */
var toastTimer = null;
function toast(msg){
  var t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ t.classList.remove('show'); }, 1800);
}
function copyCode(code){
  function done(){ toast('邀请码 ' + code + ' 已复制'); }
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(code).then(done).catch(fallbackCopy);
  } else fallbackCopy();
  function fallbackCopy(){
    var ta = document.createElement('textarea');
    ta.value = code; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch(e){ toast('复制失败，请手动选择邀请码'); }
    document.body.removeChild(ta);
  }
}
function subjClass(s){ return 'stag ' + (s || 'phys'); }
function subjName(s){ return (SUBJECTS[s] && SUBJECTS[s].name) || '综合'; }

/* ---------- 课程库 ---------- */
var curSubject = 'all';
function renderChips(){
  var box = document.getElementById('library-chips');
  if (!box) return;
  var counts = { all: CAT.length };
  CAT.forEach(function(c){ counts[c.subject] = (counts[c.subject] || 0) + 1; });
  var defs = [['all','全部'],['phys','物理'],['chem','化学'],['bio','生物'],['geo','地理']];
  box.innerHTML = defs.map(function(d){
    return '<button class="chip' + (curSubject === d[0] ? ' on' : '') + '" data-subject="' + d[0] +
      '" onclick="filterSubject(\'' + d[0] + '\')">' + d[1] + ' ' + (counts[d[0]] || 0) + '</button>';
  }).join('');
}
function filterSubject(s){
  curSubject = s;
  renderChips();
  renderLibrary();
  if (!document.getElementById('view-library').classList.contains('on')) showView('library');
}
function renderLibrary(){
  renderChips();
  var input = document.getElementById('search-input');
  var kw = (input && input.value || '').trim().toLowerCase();
  var u = currentUser();
  var mine = u ? myRecordsFor(u) : {};
  var list = CAT.filter(function(c){
    if (curSubject !== 'all' && c.subject !== curSubject) return false;
    if (!kw) return true;
    return (c.title + c.type + c.question + (c.textbook || []).join('') + (c.steps || []).join('')).toLowerCase().indexOf(kw) >= 0;
  });
  document.getElementById('library-empty').style.display = list.length ? 'none' : 'block';
  document.getElementById('library-grid').innerHTML = list.map(function(c){ return cardHTML(c, mine[c.slug]); }).join('');
}
function cardHTML(c, r){
  var learned = r && r.seconds > 30;
  var book = (c.textbook && c.textbook[0]) ? c.textbook[0].split(' · ')[0] : '';
  return '<a class="card" onclick="showView(\'detail\',\'' + c.slug + '\')">' +
    '<div class="cov"><img src="' + c.cover + '" alt="' + c.title + '" loading="lazy">' +
    '<span class="tagline"><span class="' + subjClass(c.subject) + '">' + subjName(c.subject) + '</span></span>' +
    '<span class="learned" style="display:' + (learned ? 'block' : 'none') + '">✓ 学过</span></div>' +
    '<div class="body"><h4>' + c.title + '</h4><div class="q">' + (c.question || '') + '</div>' +
    '<div class="meta"><span class="steps">' + (c.steps ? c.steps.length : 0) + ' 个环节</span>' +
    (r ? '<span>学过 ' + fmtDur(r.seconds) + '</span>' : (book ? '<span>' + book + '</span>' : '')) +
    '</div></div></a>';
}

/* ---------- 实验详情 ---------- */
function renderDetail(slug){
  var box = document.getElementById('detail-box');
  if (!box) return;
  var c = courseBy(slug);
  if (!c){
    box.innerHTML = '<div class="wrap" style="padding:80px 0"><div class="empty">课程不存在或已下线。<a onclick="showView(\'library\')">返回课程库</a></div></div>';
    return;
  }
  var u = currentUser();
  var rec = u ? (myRecordsFor(u) || {})[slug] : null;
  var steps = c.steps || [];
  var tb = (c.textbook && c.textbook[0]) ? c.textbook[0] : '';
  var tbParts = tb.split(' · ');
  var bookName = tbParts[0] || '中学教材';
  var chapter = tbParts.slice(1).join(' · ');
  var html = '<div class="detail-cover">' +
      '<img src="' + c.cover + '" alt="' + c.title + '">' +
      '<div class="shade"></div>' +
      '<div class="back-btn" onclick="showView(\'library\')" title="返回课程库">' +
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>' +
      '</div></div>' +
    '<div class="wrap detail-body">' +
      '<h1>' + c.title + '</h1>' +
      '<div class="d-tags">' +
        '<span class="' + subjClass(c.subject) + '">' + subjName(c.subject) + '</span>' +
        '<span class="chip" style="height:26px;font-size:11.5px;cursor:default">高中 · ' + bookName + '</span>' +
        (c.type ? '<span class="chip" style="height:26px;font-size:11.5px;cursor:default">' + c.type + '</span>' : '') +
      '</div>' +
      (c.question ? '<div class="quote">' + c.question + '</div>' : '') +
      '<div class="d-block"><h4>实验环节 · ' + steps.length + ' 步引导</h4><div class="kp-chips">' +
        (steps.length ? steps.map(function(s, i){
          return '<span class="kp' + (i === 0 ? ' hot' : '') + '">' + s + '</span>';
        }).join('') : '<span class="kp">自主探究</span>') +
      '</div></div>' +
      '<div class="d-meta">' +
        '<span>教材 <b>' + bookName + '</b></span>' +
        '<span>环节 <b>' + steps.length + '</b> 步</span>' +
        '<span>形式 <b>实时 3D</b> · 断网可用</span>' +
      '</div>' +
      (chapter ? '<div class="d-block"><h4>对应章节</h4><div class="kp-chips"><span class="kp">' + chapter + '</span></div></div>' : '') +
      (rec ? '<div class="d-block"><h4>你的上次记录</h4><div class="kp-chips">' +
          '<span class="kp hot">' + fmtDate(rec.lastAt) + ' · 学过 ' + fmtDur(rec.seconds) + '</span>' +
          '<span class="kp">打开 ' + (rec.visits || 1) + ' 次</span></div></div>' : '') +
      '<div class="cta-bar">' +
        '<a class="btn primary" href="' + c.file + '" target="_blank" rel="noopener">开始实验</a>' +
        (u ? '<a class="btn ghost" onclick="showView(\'records\')">查看学习记录</a>'
           : '<a class="btn ghost" onclick="showView(\'login\')">登录后记录学习</a>') +
        '<div class="note">免费 · 无需安装 · 支持手机与电脑</div>' +
      '</div>' +
    '</div>';
  box.innerHTML = html;
}

/* ---------- 首页渲染 ---------- */
function renderHeroSubjects(){
  var box = document.getElementById('hero-subjects');
  if (!box) return;
  var counts = {};
  CAT.forEach(function(c){ counts[c.subject] = (counts[c.subject] || 0) + 1; });
  box.innerHTML = ['phys','chem','bio','geo'].map(function(k){
    return '<span class="sj" onclick="filterSubject(\'' + k + '\')">' +
      '<i style="background:var(--c-' + k + ')"></i>' + SUBJECTS[k].name + ' ' + (counts[k] || 0) + ' 门</span>';
  }).join('');
}
(function renderHero(){
  var counts = {};
  CAT.forEach(function(c){ counts[c.subject] = (counts[c.subject] || 0) + 1; });
  var totalSteps = CAT.reduce(function(a, c){ return a + (c.steps ? c.steps.length : 0); }, 0);
  renderHeroSubjects();
  var subjBox = document.getElementById('subject-cards');
  if (subjBox) subjBox.innerHTML = ['phys','chem','bio','geo'].map(function(k){
    var icons = { phys:'⚛️', chem:'🧪', bio:'🧬', geo:'🌍' };
    return '<div class="subject" onclick="filterSubject(\'' + k + '\')">' +
      '<div class="ic">' + icons[k] + '</div>' +
      '<div class="tx"><b>' + SUBJECTS[k].name + '</b><span class="cnt">' + (counts[k] || 0) + ' 门实验</span></div>' +
      '<span class="arrow">›</span></div>';
  }).join('');
  /* 学科图标底色按学科色区分 */
  if (subjBox) [].forEach.call(subjBox.querySelectorAll('.subject'), function(el, i){
    var k = ['phys','chem','bio','geo'][i];
    var rgb = { phys:'122,231,255', chem:'157,139,255', bio:'255,158,216', geo:'255,211,122' }[k];
    el.querySelector('.ic').style.background = 'rgba(' + rgb + ',.1)';
    el.querySelector('.ic').style.borderColor = 'rgba(' + rgb + ',.26)';
  });
  var latest = CAT.slice(-4).reverse();
  var nc = document.getElementById('new-courses');
  if (nc) nc.innerHTML = latest.map(function(c){ return cardHTML(c); }).join('');
  var band = document.getElementById('home-band');
  if (band) band.innerHTML =
    '<div class="it"><b>' + CAT.length + ' 门</b><span>3D 虚拟实验 · 断网可用</span></div>' +
    '<div class="it"><b>6-9 步</b><span>每门课教学环节引导</span></div>' +
    '<div class="it"><b>' + totalSteps + ' 步</b><span>累计教学步骤</span></div>' +
    '<div class="it"><b>100% 免费</b><span>开源本地化 · CC BY-NC 4.0</span></div>';
})();

/* Hero 实时 3D：带电粒子在匀强磁场中的运动
   3D 演示模块复刻自「铜匠实验室 Tongjiang Lab」（assets/hero.js，CC BY-NC 4.0）。
   加载失败（如 file:// 直开）时降级为平面 SVG 动画。 */
(function(){
  var stage = document.getElementById('hero-stage');
  if (!stage) return;
  var started = false;

  function fallback(){
    if (started) return;
    started = true;
    var hint = stage.querySelector('.hint');
    if (hint) hint.textContent = '平面示意模式 · 本机暂时无法渲染实时 3D（释放磁盘空间 / 检查显卡驱动后刷新可恢复）';
    stage.insertAdjacentHTML('beforeend',
      '<svg class="fb-orbit" viewBox="0 0 480 300">' +
      '<circle cx="240" cy="150" r="96" fill="none" stroke="rgba(255,132,19,.32)" stroke-width="1.5" stroke-dasharray="3 6"/>' +
      '<circle cx="240" cy="150" r="96" fill="none" stroke="rgba(255,132,19,.1)" stroke-width="26"/>' +
      '<g id="orbit-anim-fb"></g></svg>');
    var g = document.getElementById('orbit-anim-fb');
    var el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    el.innerHTML = '<circle r="7" fill="#ff8413"/><circle r="14" fill="rgba(255,132,19,.24)"/>' +
      '<line x1="0" y1="0" x2="0" y2="-30" stroke="#ff8413" stroke-width="2"/>';
    g.appendChild(el);
    var t = 0;
    setInterval(function(){
      t += 0.02;
      el.setAttribute('transform', 'translate(' + (240 + 96 * Math.sin(t)) + ',' + (150 - 96 * Math.cos(t)) + ')');
    }, 30);
  }

  function wireHero(mod){
    if (started) return;
    started = true;
    var $ = function(id){ return document.getElementById(id); };
    var f = function(a, i){ return a.toFixed(i); };
    var ctl = mod.mountHero(stage, function(a, s){
      $('oB').textContent = f(s.B, 2) + ' T';
      $('ov').textContent = f(s.v / 1e6, 1) + '×10⁶ m/s';
      $('oR').innerHTML = f(a.r * 100, 1) + '<u>cm</u>' + (a.out ? '<em>超出台面</em>' : '');
      $('oT').innerHTML = f(a.T * 1e9, 0) + '<u>ns</u>';
    });
    $('iB').oninput = function(e){ ctl.set('B', +e.target.value); };
    $('iv').oninput = function(e){ ctl.set('v', +e.target.value * 1e6); };
    $('sg').onclick = function(e){
      var btn = e.target.closest('button');
      if (!btn) return;
      $('sg').querySelectorAll('button').forEach(function(b){ b.classList.toggle('on', b === btn); });
      ctl.set('sign', +btn.dataset.q);
    };
  }

  function kick(){
    /* WebGL 不可用（磁盘满/显卡驱动异常时常导致上下文创建失败）时直接走平面示意 */
    try {
      var probe = document.createElement('canvas');
      var gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) { fallback(); return; }
    } catch(e) { fallback(); return; }
    import('./assets/hero.js')
      .then(function(mod){
        try {
          wireHero(mod);
          /* 渲染过程中上下文丢失（GPU 崩溃等）→ 自动降级为平面示意 */
          var cv = stage.querySelector('canvas');
          if (cv) cv.addEventListener('webglcontextlost', function(ev){ ev.preventDefault(); fallback(); });
        } catch(e) { fallback(); }
      })
      .catch(fallback);
  }
  if ('requestIdleCallback' in window) requestIdleCallback(kick, { timeout: 800 });
  else setTimeout(kick, 200);
})();

/* ---------- 启动 ---------- */
renderChrome();
bootMode();
(function(){
  var NAMES = ['home','library','records','me','classes','teacher','login','changepw','about'];
  function fromHash(){
    var h = (location.hash || '').replace('#', '');
    if (NAMES.indexOf(h) >= 0) showView(h);
  }
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();
/* 顶栏滚动描边 / 移动端样式 */
(function(){
  var nav = document.getElementById('nav');
  function onScroll(){
    if (nav) nav.classList.toggle('scrolled', window.scrollY > 8);
  }
  window.addEventListener('scroll', onScroll, { passive:true });
  onScroll();
})();

/* ============================================================
   首页第二屏「学科演示」：四个在线实验（iframe 嵌入）
   与「重写」项目 ExperimentStage.vue 一致：切学科 = 销毁重建 iframe
   + 装载动画，onLoad 350ms 后淡入，15s 超时兜底。
   ============================================================ */
(function(){
  var tabs = document.getElementById('demo-tabs');
  var frame = document.getElementById('demo-frame');
  var loader = document.getElementById('exp-loader');
  if (!tabs || !frame || !loader) return;

  /* 四个实验地址取自原站打包 JS（与重写项目 SUBJECTS 一致） */
  var SUBJECTS = {
    sci:  { name: '科学', url: 'https://bio-sci-app-res.nobook.com/science/courses/solar-system/v1.2.6/index.html?&annoY=59&menu-threshold=992&tts_enable=0&bgMute=true' },
    phys: { name: '物理', url: 'https://www.nobook.com/labs/phy/index.html?auto-decompose=1' },
    chem: { name: '化学', url: 'https://imgcdn.nobook.com/resource/OfficialWebsiteExp/chem/index.html#/sdk/res-f77ac90f0cd906aec7a5cfbf1b1a9e02?channel=cs&nopostmessage=1&website-bg=1D1D1D' },
    bio:  { name: '生物', url: 'https://czsw.nobook.com/biologyres/html/cz/3d-res/index.html#res-id=3&menu-threshold=992&website-bg=1D1D1D' }
  };

  var cur = 'sci', booted = false, timer = null;
  function clearTimer(){ if (timer){ clearTimeout(timer); timer = null; } }
  function showLoader(key){
    loader.querySelector('.loader-text').textContent = '正在装载 ' + SUBJECTS[key].name + '虚拟实验...';
    loader.classList.remove('hidden'); loader.classList.add('active');
    frame.classList.remove('on');
    clearTimer();
    timer = setTimeout(function(){ loader.classList.add('hidden'); frame.classList.add('on'); }, 15000); /* 超时兜底：load 不来也淡入（外部资源页含挂起子资源，load 可能永不触发但场景已在渲染） */
  }
  function setTab(key, force){
    cur = key;
    tabs.querySelectorAll('button').forEach(function(b){ b.classList.toggle('on', b.dataset.demo === key); });
    showLoader(key);
    frame.src = SUBJECTS[key].url;   /* 每次切换销毁重建，与重写项目一致 */
  }
  frame.addEventListener('load', function(){
    clearTimer();
    timer = setTimeout(function(){ loader.classList.add('hidden'); frame.classList.add('on'); }, 350);
  });
  tabs.addEventListener('click', function(ev){
    var b = ev.target.closest('button[data-demo]');
    if (b && b.dataset.demo !== cur) setTab(b.dataset.demo);
  });

  /* 滚动到附近才装载第一个实验（省流量省内存） */
  function boot(){ if (booted) return; booted = true; setTab('sci'); }
  if ('IntersectionObserver' in window){
    var io = new IntersectionObserver(function(es){
      if (es[0].isIntersecting){ boot(); io.disconnect(); }
    }, { rootMargin: '300px' });
    io.observe(frame);
  } else boot();
})();

/* ============================================================
   首页两屏滚动切换动画：粒子首屏渐隐上移，演示卡渐现放大
   ============================================================ */
(function(){
  var copy = document.querySelector('.nb-hero-copy');
  var art = document.getElementById('hero-art');
  var scrollHint = document.querySelector('.nb-hero-scroll');
  var card = document.getElementById('demo-card');
  var planet = document.getElementById('demo-planet');
  if (!copy || !card) return;
  var ticking = false;
  function update(){
    ticking = false;
    var vh = window.innerHeight || 800;
    var p = Math.max(0, Math.min(1, window.scrollY / (vh * .8)));
    var e = p * p * (3 - 2 * p); /* smoothstep */
    copy.style.opacity = (1 - .82 * e).toFixed(3);
    copy.style.transform = 'translateY(' + (-46 * e).toFixed(1) + 'px)';
    if (art) art.style.transform = 'scale(' + (1 + .08 * e).toFixed(3) + ')';
    if (scrollHint) scrollHint.style.opacity = (1 - e).toFixed(3);
    card.style.opacity = e.toFixed(3);
    card.style.transform = 'translateY(' + (46 * (1 - e)).toFixed(1) + 'px) scale(' + (.95 + .05 * e).toFixed(3) + ')';
    if (planet){
      planet.style.opacity = (e * .9).toFixed(3);
      planet.style.transform = 'translateY(' + (70 - 90 * e).toFixed(1) + 'px)';
    }
  }
  function onScroll(){
    if (!ticking){ ticking = true; requestAnimationFrame(update); }
  }
  window.addEventListener('scroll', onScroll, { passive:true });
  update();
})();

/* ============================================================
   粒子首屏：约 5.5 万粒子 morph（太阳系→磁感线→C60→DNA 双螺旋）
   基于 Three.js 自定义着色器的粒子首屏，
   经 esbuild 打包为 assets/nb-hero.js（内联 three + GLTFLoader）。
   WebGL 不可用时降级为静态光斑；首屏离开视口 / 页面隐藏时销毁实例省 GPU。
   ============================================================ */
(function(){
  var art = document.getElementById('hero-art');
  var stage = document.getElementById('nb-hero-stage');
  if (!art || !stage) return;

  var inst = null, mounting = false, visible = false;

  function markReady(){ art.classList.add('is-particle-ready'); }
  function destroy(){
    if (inst){ try{ inst(); }catch(e){} inst = null; }
  }
  function fallback(){
    destroy();
    art.classList.add('is-fallback');
    markReady();
  }
  function mount(){
    if (inst || mounting) return;
    try {
      var probe = document.createElement('canvas');
      var gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl){ fallback(); return; }
    } catch(e){ fallback(); return; }
    mounting = true;
    import('./assets/nb-hero.js').then(function(mod){
      mounting = false;
      if (!visible || inst) return;
      mod.mount(stage).then(function(destroy){
        inst = destroy;
        markReady();
        var cv = stage.querySelector('canvas');
        if (cv) cv.addEventListener('webglcontextlost', function(ev){ ev.preventDefault(); fallback(); });
      }).catch(fallback);
    }).catch(fallback);
  }

  if ('IntersectionObserver' in window){
    var io = new IntersectionObserver(function(es){
      visible = es[0].isIntersecting;
      if (visible) mount(); else destroy();
    }, { rootMargin: '160px' });
    io.observe(stage);
  } else { visible = true; mount(); }

  document.addEventListener('visibilitychange', function(){
    if (document.hidden) destroy();
    else if (visible && 'IntersectionObserver' in window) mount();
  });
})();

/* ============================================================
   课件墙：全部课件按学科分行滚动，点击直达详情
   ============================================================ */
(function(){
  var box = document.getElementById('nb-wall');
  if (!box) return;
  var colors = { phys:'#7ae7ff', chem:'#9d8bff', bio:'#ff9ed8', geo:'#ffd37a' };
  var by = { phys:[], chem:[], bio:[], geo:[] };
  CAT.forEach(function(c){ (by[c.subject] || (by[c.subject] = [])).push(c); });
  var cnt = document.getElementById('nb-wall-count');
  if (cnt) cnt.textContent = CAT.length;
  var rows = [
    by.phys.concat(by.geo),
    by.chem,
    by.bio.concat(by.geo.slice().reverse())
  ];
  box.innerHTML = rows.map(function(list, ri){
    var chips = list.map(function(c){
      return '<span class="nb-wall-chip" data-slug="' + c.slug + '" role="button" tabindex="0" title="' + c.title + '">' +
        '<i class="d" style="background:' + (colors[c.subject] || '#8a93a6') + '"></i>' + c.title + '</span>';
    }).join('');
    return '<div class="nb-wall-row' + (ri % 2 ? ' rev' : '') + '">' + chips + chips + '</div>';
  }).join('');
  function open(ev){
    var chip = ev.target.closest('.nb-wall-chip');
    if (chip && chip.dataset.slug) showView('detail', chip.dataset.slug);
  }
  box.addEventListener('click', open);
  box.addEventListener('keydown', function(ev){ if (ev.key === 'Enter') open(ev); });
})();

/* ============================================================
   滚动渐入（实拍卡片 / 课件墙标题 / 底部 CTA）
   ============================================================ */
(function(){
  var els = document.querySelectorAll('.nb-reveal');
  if (!els.length) return;
  if (!('IntersectionObserver' in window)){
    [].forEach.call(els, function(el){ el.classList.add('is-in'); });
    return;
  }
  var io = new IntersectionObserver(function(entries){
    entries.forEach(function(en){
      if (en.isIntersecting){ en.target.classList.add('is-in'); io.unobserve(en.target); }
    });
  }, { threshold: .12, rootMargin: '0px 0px -6% 0px' });
  [].forEach.call(els, function(el){ io.observe(el); });
})();
