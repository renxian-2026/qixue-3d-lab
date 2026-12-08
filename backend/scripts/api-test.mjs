/* 启学三维 · 后端 API 全流程测试（node backend/scripts/api-test.mjs，需后端已启动在 8080） */
const BASE = 'http://127.0.0.1:8080';
let pass = 0, fail = 0;
const T = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('✅ ' + name + (extra ? '  ' + extra : '')); }
  else { fail++; console.log('❌ ' + name + (extra ? '  ' + extra : '')); }
};
async function req(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, json: j };
}

(async () => {
  /* 1 健康检查 */
  const h = await req('GET', '/api/health');
  T('健康检查', h.json?.ok === true && h.json?.db === 'up');

  /* 2 未注册账号 */
  const nf = await req('POST', '/api/auth/login', { role: 'student', account: '999000000001', password: 'Qixue@2026' });
  T('未注册学号被拒绝', nf.json?.error?.includes('尚未注册'));

  /* 3 学生错误密码 */
  const wp = await req('POST', '/api/auth/login', { role: 'student', account: '202400000001', password: 'wrongpw' });
  T('错误密码被拒绝', wp.json?.error?.includes('不正确'));

  /* 4 角色不匹配 */
  const rm = await req('POST', '/api/auth/login', { role: 'teacher', account: '202400000001', password: 'Qixue@2026' });
  T('学生账号走教师端被拒绝', rm.json?.error?.includes('不是教师'));

  /* 5 学生首次登录 → 强制改密 */
  const s1 = await req('POST', '/api/auth/login', { role: 'student', account: '202400000001', password: 'Qixue@2026' });
  T('学生首次登录返回 mustChange', s1.json?.status === 'mustChange' && !!s1.json?.token);
  const sTok = s1.json?.token;

  /* 6 未登录访问受保护接口 → 401 */
  const noauth = await req('GET', '/api/records/me');
  T('无 token 访问返回 401', noauth.status === 401);

  /* 7 学生改密 */
  const cp = await req('POST', '/api/auth/change-password', { newPassword: 'Demo@2026abc' }, sTok);
  T('学生修改密码成功', cp.json?.ok === true);
  const oldTok = await req('GET', '/api/auth/me', null, sTok);
  T('改密后旧会话失效(401)', oldTok.status === 401);
  const oldPw = await req('POST', '/api/auth/login', { role: 'student', account: '202400000001', password: 'Qixue@2026' });
  T('旧密码不再可登录', oldPw.json?.error?.includes('不正确'));
  const s2 = await req('POST', '/api/auth/login', { role: 'student', account: '202400000001', password: 'Demo@2026abc' });
  T('新密码登录成功且不再强制改密', s2.json?.status === 'ok' && s2.json?.user?.mustChange === false);
  const sTok2 = s2.json?.token;

  /* 8 教师首次登录 → 强制改密 */
  const t1 = await req('POST', '/api/auth/login', { role: 'teacher', account: '13900000000', password: 'Qixue@2026' });
  T('教师首次登录返回 mustChange', t1.json?.status === 'mustChange');
  await req('POST', '/api/auth/change-password', { newPassword: 'Demo@2026t' }, t1.json?.token);
  const t2 = await req('POST', '/api/auth/login', { role: 'teacher', account: '13900000000', password: 'Demo@2026t' });
  T('教师新密码登录', t2.json?.status === 'ok');
  const tTok = t2.json?.token;

  /* 9 教师创建班级 */
  const cc = await req('POST', '/api/classes', { name: '高二（3）班 · 物理兴趣班' }, tTok);
  const code = cc.json?.class?.code;
  const cid = cc.json?.class?.id;
  T('创建班级并生成 6 位邀请码', cc.json?.ok === true && /^[A-Z2-9]{6}$/.test(code || ''), 'code=' + code);

  /* 10 学生加入班级 */
  const bad = await req('POST', '/api/classes/join', { code: 'XXXXXX' }, sTok2);
  T('无效邀请码被拒绝', bad.json?.error?.includes('不存在'));
  const join = await req('POST', '/api/classes/join', { code: (code || '').toLowerCase() }, sTok2);
  T('学生凭邀请码加入（大小写不敏感）', join.json?.ok === true);
  const dup = await req('POST', '/api/classes/join', { code: code }, sTok2);
  T('重复加入被拒绝', dup.json?.error?.includes('已在该班级'));

  /* 11 学生上报学习记录 */
  const b1 = await req('POST', '/api/records/beat', { slug: 'haber', title: '合成氨工业 · 3D 互动课件', visits: 1, seconds: 0 }, sTok2);
  T('记录打开课件', b1.json?.ok === true);
  const b2 = await req('POST', '/api/records/beat', { slug: 'haber', title: '合成氨工业 · 3D 互动课件', visits: 0, seconds: 300 }, sTok2);
  T('心跳上报 300 秒', b2.json?.ok === true);
  const b3 = await req('POST', '/api/records/beat', { slug: 'river', title: '河流地貌 · 3D 互动课件', visits: 2, seconds: 120 }, sTok2);
  T('上报第二门课', b3.json?.ok === true);
  const mine = await req('GET', '/api/records/me', null, sTok2);
  const haber = (mine.json?.courses || []).find((c) => c.slug === 'haber');
  T('我的记录聚合正确', mine.json?.courses?.length === 2 && haber?.seconds === 300 && haber?.visits === 1,
    'haber: visits=' + haber?.visits + ' seconds=' + haber?.seconds);

  /* 12 教师查看花名册与学情 */
  const cls = await req('GET', '/api/classes', null, tTok);
  const roster = cls.json?.classes?.find((c) => c.id === cid)?.members || [];
  T('花名册包含学生', roster.length === 1 && roster[0].account === '202400000001');
  const stats = await req('GET', '/api/records/teacher/stats', null, tTok);
  const stu = stats.json?.students?.find((x) => x.account === '202400000001');
  T('学情聚合学生时长 420 秒', stu?.seconds === 420, 'seconds=' + stu?.seconds);
  T('学情聚合课程维度', stats.json?.courses?.length === 2 && stats.json?.courses?.[0]?.learners === 1);

  /* 13 学生越权访问教师接口 */
  const forbid = await req('GET', '/api/records/teacher/stats', null, sTok2);
  T('学生访问学情接口被拒', forbid.status === 500 || forbid.status === 403);

  /* 14 重置邀请码 → 旧码失效 */
  const rc = await req('POST', `/api/classes/${cid}/code/reset`, {}, tTok);
  T('重置邀请码', /^[A-Z2-9]{6}$/.test(rc.json?.code || '') && rc.json?.code !== code);
  const sReg = await req('POST', '/api/auth/register', { role: 'student', account: '022300240143', name: '李同学', password: 'Demo@2026abc' });
  T('注册新学生', sReg.json?.ok === true);
  const s3 = await req('POST', '/api/auth/login', { role: 'student', account: '022300240143', password: 'Demo@2026abc' });
  const oldCode = await req('POST', '/api/classes/join', { code: code }, s3.json?.token);
  T('旧邀请码已失效', oldCode.json?.error?.includes('不存在'));
  const newCode = await req('POST', '/api/classes/join', { code: rc.json?.code }, s3.json?.token);
  T('新邀请码可加入', newCode.json?.ok === true);

  /* 15 移出学生 / 学生自助退班 */
  const out1 = await req('DELETE', `/api/classes/${cid}/members/${s3.json?.user?.uid}`, null, tTok);
  T('教师移出学生', out1.json?.ok === true);
  const cls2 = await req('GET', '/api/classes', null, tTok);
  T('花名册人数回到 1', cls2.json?.classes?.find((c) => c.id === cid)?.members?.length === 1);
  const leave = await req('DELETE', `/api/classes/${cid}/members/me`, null, sTok2);
  T('学生自助退出班级', leave.json?.ok === true);
  const rejoin = await req('POST', '/api/classes/join', { code: rc.json?.code }, sTok2);
  T('退出后可重新加入', rejoin.json?.ok === true);

  /* 16 重命名与解散 */
  const rn = await req('PUT', `/api/classes/${cid}`, { name: '高三（1）班 · 冲刺班' }, tTok);
  T('重命名班级', rn.json?.ok === true);
  const dm = await req('DELETE', `/api/classes/${cid}`, null, tTok);
  T('解散班级', dm.json?.ok === true);
  const cls3 = await req('GET', '/api/classes', null, tTok);
  T('解散后班级消失', !(cls3.json?.classes || []).some((c) => c.id === cid));

  /* 17 清空我的记录 */
  const clr = await req('DELETE', '/api/records/me', null, sTok2);
  const mine2 = await req('GET', '/api/records/me', null, sTok2);
  T('清空学习记录', clr.json?.ok === true && mine2.json?.courses?.length === 0);

  console.log(`\n结果：通过 ${pass} / 失败 ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('EXCEPTION', e); process.exit(2); });
