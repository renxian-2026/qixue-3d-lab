// 启学三维 · 账号/班级逻辑级 E2E（Node stub 环境，无需浏览器）
import { readFileSync } from 'node:fs'

const store = new Map()
const localStorageStub = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  get length() { return store.size },
  key: (i) => [...store.keys()][i] ?? null,
}
const els = new Map()
function fakeEl(id) {
  if (!els.has(id)) {
    els.set(id, {
      id, value: '', textContent: '', innerHTML: '', style: {}, dataset: { nav: '' },
      classList: { _s: new Set(), toggle(c, f) { f ? this._s.add(c) : this._s.delete(c) }, add(c) { this._s.add(c) }, remove(c) { this._s.delete(c) }, contains(c) { return this._s.has(c) } },
      dispatchEvent() {}, appendChild() {}, setAttribute() {}, click() {},
    })
  }
  return els.get(id)
}
const documentStub = {
  getElementById: (id) => fakeEl(id),
  querySelectorAll: () => [],
  createElement: () => fakeEl('_tmp' + Math.random()),
  createElementNS: () => fakeEl('_ns' + Math.random()),
  body: fakeEl('_body'),
}
const windowStub = { scrollTo() {}, addEventListener() {}, location: { hash: '' } }

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf-8')
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
const inline = scripts.join('\n')
if (!inline.includes('doLogin')) { console.error('FATAL: inline script not found'); process.exit(1) }

const fn = new Function('localStorage', 'document', 'window', 'location', 'navigator', 'setInterval', 'setTimeout', 'alert', 'confirm', 'prompt', 'Blob', 'URL', inline +
  '\n;return {ensureSeed, doLogin, doRegister, doChangePw, setAuthRole, showView, logout, createClass, joinClass, leaveClass, removeStudent, renameClass, regenCode, dissolveClass, classDB, usersDB, currentUser, setSession, setAuthRoleFake:0, getLoginErr:()=>document.getElementById("login-err").textContent, getJoinErr:()=>document.getElementById("join-err").textContent, renderChrome, renderClasses, renderTeacher, renderRecords, showViewRaw:showView};')

let pass = 0, fail = 0
function T(name, cond, extra = '') {
  if (cond) { pass++; console.log('  PASS', name) } else { fail++; console.log('  FAIL', name, extra) }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function scenario() {
  const api = fn(localStorageStub, documentStub, windowStub, windowStub.location, { userAgent: 'node' }, () => {}, () => {}, (m) => { throw new Error('alert:' + m) }, () => true, (d) => d, class {}, { createObjectURL: () => '', revokeObjectURL() {} })
  // 环境为全新（无种子）→ ensureSeed 已在脚本里执行
  const users = api.usersDB().users
  T('内置种子账号（教师+学生）', users.length === 2 && users.some(u => u.account === '202400000001') && users.some(u => u.account === '13900000000'))

  // ---- 学生流程 ----
  api.setAuthRole('student')
  fakeEl('login-account').value = '202400000001'
  fakeEl('login-pwd').value = 'wrongpw'
  T('错误密码被拒绝', api.doLogin() === false && api.getLoginErr().includes('不正确'))
  fakeEl('login-pwd').value = 'Qixue@2026'
  T('首次登录返回 mustChange', api.doLogin() === 'mustChange')
  T('强制进入改密视图', documentStub.getElementById('view-changepw').classList.contains('on'))
  fakeEl('cp-new').value = 'Demo@2026abc'; fakeEl('cp-new2').value = 'Demo@2026abc'
  T('修改密码成功', api.doChangePw() === true)
  const su = api.currentUser()
  T('mustChange 已清除且会话建立', su && su.mustChange === false && su.role === 'student')
  T('改密后旧密码失效/新密码生效', (() => {
    api.logout()
    fakeEl('login-pwd').value = 'Qixue@2026'
    const old = api.doLogin() === false
    fakeEl('login-pwd').value = 'Demo@2026abc'
    return old && api.doLogin() === 'ok'
  })())
  // 再登录不应强制改密
  T('改密后再次登录不再强制改密', api.doLogin() === 'ok' && !documentStub.getElementById('view-changepw').classList.contains('on'))
  api.logout()

  // ---- 教师流程 ----
  api.setAuthRole('teacher')
  fakeEl('login-account').value = '13900000000'
  fakeEl('login-pwd').value = 'Qixue@2026'
  T('教师首次登录 mustChange', api.doLogin() === 'mustChange')
  fakeEl('cp-new').value = 'Demo@2026t'; fakeEl('cp-new2').value = 'Demo@2026t'
  T('教师改密成功', api.doChangePw() === true)
  T('教师会话角色正确', api.currentUser().role === 'teacher')

  // ---- 建班 ----
  fakeEl('cls-name').value = '高二（3）班 · 物理班'
  api.createClass()
  const cdb = api.classDB()
  T('班级创建成功且邀请码 6 位', cdb.classes.length === 1 && /^[A-Z2-9]{6}$/.test(cdb.classes[0].code), JSON.stringify(cdb.classes[0] || {}).slice(0, 80))
  const code = cdb.classes[0].code
  api.logout()

  // ---- 学生入班 ----
  api.setAuthRole('student')
  fakeEl('login-account').value = '202400000001'
  fakeEl('login-pwd').value = 'Demo@2026abc'
  api.doLogin()
  fakeEl('join-code').value = code.toLowerCase()
  T('学生凭邀请码加入（大小写不敏感）', api.joinClass() === true)
  fakeEl('join-code').value = 'XXXXXX'
  T('无效邀请码被拒绝', api.joinClass() === false && api.getJoinErr().includes('不存在'))
  fakeEl('join-code').value = code
  T('重复加入被拒绝', api.joinClass() === false && api.getJoinErr().includes('已在该班级'))
  api.logout()

  // ---- 教师管理：花名册 / 移除 / 重命名 / 重置邀请码 ----
  api.setAuthRole('teacher')
  fakeEl('login-account').value = '13900000000'
  fakeEl('login-pwd').value = 'Demo@2026t'
  api.doLogin()
  const c2 = api.classDB().classes[0]
  T('花名册包含学生', (c2.studentUids || []).length === 1 && c2.studentUids[0] === 's:202400000001')
  // 学情看板聚合学生记录
  localStorageStub.setItem('qixue3d_records_s:202400000001', JSON.stringify({ schemaVersion: 1, courses: { haber: { slug: 'haber', title: '合成氨工业', visits: 2, seconds: 420, firstAt: 1, lastAt: 2 } } }))
  api.showView('teacher')
  const tHtml = documentStub.getElementById('t-students').innerHTML + documentStub.getElementById('t-table').innerHTML
  T('学情看板包含该学生与时长(420s→7 分)', tHtml.includes('202400000001') && tHtml.includes('7 分'))
  // 移除学生
  api.removeStudent(c2.id, 's:202400000001')
  T('教师可移除学生', api.classDB().classes[0].studentUids.length === 0)
  // 学生重新加入
  api.logout()
  api.setAuthRole('student')
  fakeEl('login-account').value = '202400000001'
  fakeEl('login-pwd').value = 'Demo@2026abc'
  api.doLogin()
  fakeEl('join-code').value = code
  api.joinClass()
  api.logout()
  api.setAuthRole('teacher')
  fakeEl('login-account').value = '13900000000'
  fakeEl('login-pwd').value = 'Demo@2026t'
  api.doLogin()
  // 重置邀请码后旧码失效
  const oldCode = api.classDB().classes[0].code
  api.regenCode(api.classDB().classes[0].id)
  const nc = api.classDB().classes[0].code
  T('重置邀请码后旧码失效', nc !== oldCode)
  // 注册流：新学生
  api.logout()
  api.setAuthRole('student')
  fakeEl('reg-account').value = '022300240143'
  fakeEl('reg-name').value = '李四'
  fakeEl('reg-pwd').value = 'mypass66'
  fakeEl('reg-pwd2').value = 'mypass66'
  T('新学生注册成功', api.doRegister() === true)
  T('自设密码不强制改密', api.currentUser().mustChange === false)
  // 重复注册
  api.logout()
  fakeEl('reg-pwd2').value = 'mypass66'
  T('重复学号注册被拒', api.doRegister() === false)
  // 访客守卫
  api.logout()
  api.showView('records')
  T('未登录访问记录页被重定向到登录', documentStub.getElementById('view-login').classList.contains('on'))
  // 学生权限守卫：学生不能进教师端
  api.setAuthRole('student')
  fakeEl('login-account').value = '202400000001'
  fakeEl('login-pwd').value = 'Demo@2026abc'
  api.doLogin()
  api.showView('teacher')
  T('学生无法进入教师端', documentStub.getElementById('view-login').classList.contains('on'))

  console.log(`\nRESULT: ${pass} pass, ${fail} fail`)
  process.exit(fail ? 1 : 0)
}
scenario().catch((e) => { console.error('EXCEPTION', e); process.exit(1) })
