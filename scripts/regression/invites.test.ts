/**
 * 一人一个邀请码：数据层、门卫（proxy.ts）、额度键、找回码同步的归属、管理接口鉴权、浏览器存储分格。
 * 运行：node_modules\.bin\tsx scripts/regression/invites.test.ts
 * 说明：全程用内存数据库，不碰真实数据；门卫的缓存是真等 5 秒过去再验证的，所以要跑二十秒左右。
 */
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { proxy } from '../../proxy';
import { POST as syncPOST, GET as syncGET } from '../../app/api/sync/route';
import { DELETE, GET, PATCH, POST } from '../../app/api/admin/invites/route';
import { GET as statusGET } from '../../app/api/invite/status/route';
import { userKeyFrom } from '../../lib/ai/quota';
import { closeDb, createRecord, get, getRecord, incrementUsage } from '../../lib/server/db';
import {
  checkInvite, createInvite, deleteInvite, getInvite, hasAnyInvite, listInvites, renameInvite, setInviteDisabled,
} from '../../lib/server/invites';
import { resetStorageOwner, skey, storageOwner, USER_KEYS } from '../../lib/storage';

// 用内存库：不碰真实数据
process.env.SQLITE_PATH = ':memory:';
delete process.env.ADMIN_PASSWORD;
delete process.env.INVITE_CODE;

const CODE_SHAPE = /^[A-Z0-9]{8}$/;
const json = (res: Response) => res.json() as Promise<Record<string, any>>;
type Init = ConstructorParameters<typeof NextRequest>[1];
const post = (fn: (r: Request) => Promise<Response>, body: unknown, headers: Record<string, string> = {}) =>
  fn(new Request('http://localhost/api/x', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));
/** 门卫的缓存时间是 5 秒；要验证「缓存过期之后」的行为，就得真等它过去 */
const cacheExpires = () => new Promise<void>(r => setTimeout(r, 5_200));

async function main(): Promise<void> {
  // ─── 数据层 ──────────────────────────────────────────────
  {
    const a = createInvite(' 张三 ');
    assert.match(a.code, CODE_SHAPE, '邀请码 8 位、大写字母数字');
    assert.equal(a.name, '张三', '备注去掉了首尾空格');
    assert.ok(checkInvite(a.code), '刚生成的码有效');
    assert.ok(checkInvite(a.code.toLowerCase()), '大小写不敏感');
    assert.ok(!checkInvite('NOPE0000'), '不存在的码无效');
    assert.ok(!checkInvite('中文'), '形状不对的码不查库，直接无效');
    assert.ok(hasAnyInvite());

    assert.ok(setInviteDisabled(a.code, true));
    assert.ok(!checkInvite(a.code), '停用后无效');
    assert.equal(getInvite(a.code)?.disabled, 1);
    assert.ok(setInviteDisabled(a.code, false));
    assert.ok(checkInvite(a.code), '恢复后有效');

    assert.ok(renameInvite(a.code, '张三丰'));
    assert.equal(getInvite(a.code)?.name, '张三丰');

    incrementUsage(`i:${a.code}`, 'interpret');
    incrementUsage(`i:${a.code}`, 'interpret');
    incrementUsage(`i:${a.code}`, 'qiming');
    const listed = listInvites();
    assert.equal(listed[0].code, a.code);
    assert.deepEqual(listed[0].today, { interpret: 2, qiming: 1 }, '列表带着今天的用量');

    const rec = createRecord({ hello: 1 }, a.code);
    assert.equal(getRecord(rec)?.owner, a.code, '同步记录记着归属');
    assert.ok(deleteInvite(a.code));
    assert.ok(!getInvite(a.code));
    assert.equal(getRecord(rec), null, '删除邀请码时，它名下的同步备份一并删除');
    assert.equal((get<{ n: number }>('SELECT count(*) AS n FROM usage WHERE user_key = ?', `i:${a.code}`) as { n: number } | null)?.n, 0, '它名下的额度计数一并删除');
    assert.ok(!deleteInvite(a.code), '再删一次：已经没有了');
    assert.ok(!hasAnyInvite());
    console.log('invites data layer ok');
  }

  // ─── 额度键 ──────────────────────────────────────────────
  {
    const withInvite = new Request('http://localhost/', { headers: { 'x-invite': 'ABCD2345', 'x-user-id': 'browser-uuid-1' } });
    assert.equal(userKeyFrom(withInvite), 'i:ABCD2345', '有邀请码就按邀请码计');
    const onlyBrowser = new Request('http://localhost/', { headers: { 'x-user-id': 'browser-uuid-1' } });
    assert.equal(userKeyFrom(onlyBrowser), 'u:browser-uuid-1', '没有邀请码（门卫没启用）退化为浏览器 ID');
    const malformed = new Request('http://localhost/', { headers: { 'x-invite': 'not a code', 'x-user-id': 'browser-uuid-1' } });
    assert.equal(userKeyFrom(malformed), 'u:browser-uuid-1', '形状不对的邀请码头不认');
    console.log('quota key ok');
  }

  // ─── 找回码同步：按归属限定 ───────────────────────────────
  {
    const A = 'AAAAAAAA'; const B = 'BBBBBBBB'; const C = 'CCCCCCCC';
    const made = await json(await post(syncPOST, { data: { n: 1 } }, { 'x-invite': A }));
    assert.ok(made.code, '新建成功');

    const own = await syncGET(new Request(`http://localhost/api/sync?code=${made.code}`, { headers: { 'x-invite': A } }));
    assert.equal(own.status, 200, '本人能取回');
    const other = await syncGET(new Request(`http://localhost/api/sync?code=${made.code}`, { headers: { 'x-invite': B } }));
    assert.equal(other.status, 404, '别人知道了找回码也取不走');
    const overwrite = await post(syncPOST, { code: made.code, data: { n: 2 } }, { 'x-invite': B });
    assert.equal(overwrite.status, 404, '别人也覆盖不了');
    const update = await post(syncPOST, { code: made.code, data: { n: 3 } }, { 'x-invite': A });
    assert.equal(update.status, 200, '本人能更新');
    assert.deepEqual((await json(await syncGET(new Request(`http://localhost/api/sync?code=${made.code}`, { headers: { 'x-invite': A } })))).data, { n: 3 });

    // 升级前上传的旧记录没有归属：谁第一个凭码来取就归谁
    const legacy = createRecord({ old: true });
    const first = await syncGET(new Request(`http://localhost/api/sync?code=${legacy}`, { headers: { 'x-invite': C } }));
    assert.equal(first.status, 200, '旧记录能被取回');
    assert.equal(getRecord(legacy)?.owner, C, '取回的同时认领了它');
    const late = await syncGET(new Request(`http://localhost/api/sync?code=${legacy}`, { headers: { 'x-invite': A } }));
    assert.equal(late.status, 404, '认领之后别人就拿不到了');

    // 门卫没启用（没有 x-invite 头）：不区分归属，和以前一样
    const open = await syncGET(new Request(`http://localhost/api/sync?code=${made.code}`));
    assert.equal(open.status, 200);
    console.log('sync ownership ok');
  }

  // ─── 管理接口鉴权 ────────────────────────────────────────
  {
    const wrongFrom = (n: number) => ({ 'x-forwarded-for': `10.0.0.${n}`, 'x-admin-password': 'wrong' });
    let res = await GET(new Request('http://localhost/api/admin/invites', { headers: wrongFrom(1) }));
    assert.equal(res.status, 503, '没配 ADMIN_PASSWORD：管理功能不可用');
    assert.match((await json(res)).error, /ADMIN_PASSWORD/);

    process.env.ADMIN_PASSWORD = 'correct horse';
    res = await GET(new Request('http://localhost/api/admin/invites', { headers: { 'x-admin-password': 'correct horse', 'x-forwarded-for': '10.0.1.1' } }));
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys((await json(res)).quotas).sort(), ['interpret', 'jiemeng', 'qiming'], '列表带着每日额度');

    for (let i = 0; i < 10; i++) {
      res = await GET(new Request('http://localhost/api/admin/invites', { headers: wrongFrom(2) }));
      assert.equal(res.status, 401, `第 ${i + 1} 次密码错误：401`);
    }
    res = await GET(new Request('http://localhost/api/admin/invites', { headers: wrongFrom(2) }));
    assert.equal(res.status, 429, '同一个 IP 一分钟内错太多次：429');
    res = await GET(new Request('http://localhost/api/admin/invites', { headers: { 'x-forwarded-for': '10.0.2.2', 'x-admin-password': 'Correct Horse' } }));
    assert.equal(res.status, 401, '密码区分大小写');

    const admin = { 'x-admin-password': 'correct horse', 'x-forwarded-for': '10.0.3.3' };
    res = await post(r => POST(r), { name: '' }, admin);
    assert.equal(res.status, 400, '备注不能为空');
    res = await post(r => POST(r), { name: '李四' }, admin);
    assert.equal(res.status, 200);
    const created = (await json(res)).invite.code;

    res = await post(r => PATCH(r), { code: created, disabled: true, name: '李四四' }, admin);
    assert.equal(res.status, 200);
    assert.ok(!checkInvite(created), '管理页停用后，这个码就不能用了');
    assert.equal(getInvite(created)?.name, '李四四');
    res = await post(r => PATCH(r), { code: 'ZZZZZZZZ', disabled: true }, admin);
    assert.equal(res.status, 404, '改一个不存在的码');

    res = await post(r => DELETE(r), { code: created }, admin);
    assert.equal(res.status, 200);
    assert.ok(!getInvite(created));
    res = await post(r => DELETE(r), { code: created }, admin);
    assert.equal(res.status, 404);

    // 没带密码的写操作一律不行
    res = await post(r => POST(r), { name: '坏人' });
    assert.equal(res.status, 401);
    assert.ok(!hasAnyInvite());
    console.log('admin auth ok');
  }

  // ─── 浏览器存储：按邀请码分格 ──────────────────────────────
  {
    const store = new Map<string, string>();
    const g = globalThis as Record<string, unknown>;
    g.localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
    };
    g.document = { cookie: '' };
    resetStorageOwner();

    store.set('ziwei_history', '["旧数据"]');
    store.set('ziwei-theme', 'light');
    assert.equal(storageOwner(), '', '没有 cookie：没有邀请码');
    assert.equal(skey('ziwei_history'), 'ziwei_history', '门卫没启用时键名和以前一样');
    assert.equal(skey('ziwei-theme'), 'ziwei-theme');

    // 甲登录：升级前的旧数据归他
    g.document = { cookie: 'other=x; ziwei_invite=ABCD2345' };
    resetStorageOwner();
    assert.equal(storageOwner(), 'ABCD2345');
    const a = skey('ziwei_history');
    assert.equal(a, 'ziwei_history__ABCD2345');
    assert.equal(store.get(a), '["旧数据"]', '旧数据搬进了甲的格子');
    assert.equal(store.has('ziwei_history'), false, '原来的键删掉了，不会留给下一个人');
    assert.equal(skey('ziwei-theme'), 'ziwei-theme', '设备级的设置不分人');
    store.set(skey('ziwei_qiming_favorites'), '甲的收藏');

    // 乙在同一台设备上登录：看到的是空的，看不到甲的
    g.document = { cookie: 'ziwei_invite=EFGH5678' };
    resetStorageOwner();
    assert.equal(storageOwner(), 'EFGH5678');
    assert.equal(store.get(skey('ziwei_history')), undefined, '乙这里是空的');
    assert.equal(store.get(skey('ziwei_qiming_favorites')), undefined, '乙看不到甲的收藏');
    store.set(skey('ziwei_history'), '乙的记录');

    // 甲再回来：还是他的
    g.document = { cookie: 'ziwei_invite=ABCD2345' };
    resetStorageOwner();
    assert.equal(store.get(skey('ziwei_history')), '["旧数据"]');
    assert.equal(store.get(skey('ziwei_qiming_favorites')), '甲的收藏');

    // 小写的 cookie 不认（门卫写进去的码一定是大写）
    g.document = { cookie: 'ziwei_invite=abcd2345' };
    resetStorageOwner();
    assert.equal(storageOwner(), '');
    for (const k of USER_KEYS) assert.ok(k.startsWith('ziwei_'));
    delete g.document; delete g.localStorage;
    console.log('storage namespace ok');
  }

  // ─── 门卫 ────────────────────────────────────────────────
  {
    // Next 调用门卫时会给一个 event，「最近使用时间」是挂在它的 waitUntil 上异步写的。测试里照样给一个，把那些异步动作收起来
    const pending: Promise<unknown>[] = [];
    const event = { waitUntil: (p: Promise<unknown>) => { pending.push(p); } } as never;
    const call = (path: string, init: Init = {}) => proxy(new NextRequest('http://localhost:3000' + path, init), event);
    const loc = (res: Response) => res.headers.get('location') ?? '';
    const passed = (res: Response) => res.headers.get('x-middleware-next') === '1';

    // 门卫没启用：没有管理密码、没有邀请码、旧的环境变量也删了
    closeDb();
    delete process.env.ADMIN_PASSWORD; delete process.env.INVITE_CODE;
    let res = call('/');
    assert.ok(passed(res), '门卫没启用：页面直接放行');
    res = call('/api/qiming/interpret');
    assert.ok(passed(res), '门卫没启用：接口直接放行');

    // 配了管理密码：门卫启用。这时还没有任何邀请码
    process.env.ADMIN_PASSWORD = 'admin-pw';
    await cacheExpires();
    res = call('/');
    assert.equal(res.status, 307);
    assert.equal(new URL(loc(res)).pathname, '/invite');
    assert.equal(new URL(loc(res)).searchParams.get('next'), '/', '记下原来要去的地址');
    res = call('/jiedu?nm=%E5%BC%A0');
    assert.equal(new URL(loc(res)).searchParams.get('next'), '/jiedu?nm=%E5%BC%A0');
    res = call('/api/qiming/interpret');
    assert.equal(res.status, 401, '接口没有有效的码：401');
    assert.match((await json(res)).error, /邀请码/);
    res = call('/api/sync?code=ABCD2345');
    assert.equal(res.status, 401, '找回码同步的接口也要过门卫');
    for (const p of ['/invite', '/admin', '/api/admin/invites', '/api/invite/status', '/_next/static/chunk.js', '/favicon.ico']) {
      assert.ok(passed(call(p)), `${p} 不拦`);
    }
    const status = await json(await statusGET());
    assert.deepEqual(status, { hasInvites: false, adminConfigured: true }, '邀请页据此提示「还没有生成任何邀请码」');

    // 生成一个邀请码
    const inv = createInvite('王五');
    await cacheExpires(); // 「NOPE」的否定结果和门卫开关都缓存在里面，等它们过期
    res = call(`/?invite=${inv.code}`);
    assert.equal(res.status, 307);
    assert.equal(loc(res), 'http://localhost:3000/', '链接里的码有效：去掉参数跳回原地址');
    const setCookie = res.headers.get('set-cookie') ?? '';
    assert.ok(setCookie.includes(`ziwei_invite=${inv.code}`), '写 cookie');
    assert.ok(!/httponly/i.test(setCookie), 'cookie 不设 httpOnly：页面脚本要读它来分格存数据');
    assert.ok(/samesite=lax/i.test(setCookie));

    // 伪造请求头、没有 cookie：不算
    res = call('/api/qiming/interpret', { headers: { 'x-invite': inv.code } });
    assert.equal(res.status, 401, '客户端自己带的 x-invite 不可信');
    res = call('/', { headers: { 'x-invite': inv.code } });
    assert.equal(res.status, 307, '页面同理');

    // 带着有效的 cookie
    const cookie = `ziwei_invite=${inv.code}`;
    res = call('/', { headers: { cookie } });
    assert.ok(passed(res));
    assert.ok((res.headers.get('x-middleware-override-headers') ?? '').includes('x-invite'), '把邀请码交给后面的接口');
    assert.equal(res.headers.get('x-middleware-request-x-invite'), inv.code);
    res = call('/', { headers: { cookie, 'x-invite': 'BADBADBA' } });
    assert.equal(res.headers.get('x-middleware-request-x-invite'), inv.code, 'cookie 有效时，客户端伪造的同名头被换成真值');
    res = call('/api/qiming/interpret', { headers: { cookie } });
    assert.ok(passed(res), '有有效的 cookie：接口放行');

    // 接口请求的网址里带码：放行并写 cookie
    res = call(`/api/qiming/interpret?invite=${inv.code}`, { method: 'POST' });
    assert.ok(passed(res));
    assert.ok((res.headers.get('set-cookie') ?? '').includes(cookie));

    // 网址里的码无效、但 cookie 里有一个有效的：照常
    res = call('/?invite=NOPE0000', { headers: { cookie } });
    assert.equal(loc(res), 'http://localhost:3000/');
    assert.ok((res.headers.get('set-cookie') ?? '').includes(cookie), 'cookie 里那个有效的码还在');
    res = call('/qiming?invite=NOPE0000');
    assert.equal(res.status, 307);
    assert.equal(new URL(loc(res)).pathname, '/invite');
    assert.equal(new URL(loc(res)).searchParams.get('bad'), '1', '邀请页据此提示「邀请码无效」');
    assert.equal(new URL(loc(res)).searchParams.get('next'), '/qiming', '要去掉的 invite 参数不在 next 里');
    res = call('/', { headers: { cookie: 'ziwei_invite=NOPE0000' } });
    assert.equal(res.status, 307);
    assert.ok(/ziwei_invite=;/.test(res.headers.get('set-cookie') ?? ''), '失效的 cookie 被清掉');

    // 「更换邀请码」
    res = call('/invite?switch=1', { headers: { cookie } });
    assert.equal(res.status, 307);
    assert.equal(loc(res), 'http://localhost:3000/invite');
    assert.ok(/ziwei_invite=;/.test(res.headers.get('set-cookie') ?? ''), 'cookie 被清掉');

    // 停用：缓存过期之后（最多 5 秒）就进不来了
    assert.ok(setInviteDisabled(inv.code, true));
    res = call('/api/qiming/interpret', { headers: { cookie } });
    assert.ok(passed(res), '刚停用的几秒内缓存还有效');
    await cacheExpires();
    res = call('/api/qiming/interpret', { headers: { cookie } });
    assert.equal(res.status, 401, '停用后接口进不来');
    res = call('/', { headers: { cookie } });
    assert.equal(res.status, 307, '停用后页面去邀请页');
    res = call(`/?invite=${inv.code}`);
    assert.equal(new URL(loc(res)).pathname, '/invite', '停用后链接也进不来');
    await Promise.all(pending);
    assert.ok(getInvite(inv.code)?.last_used_at, '记下了最近使用时间');

    // 旧的环境变量还在：即使没有管理密码、删光了邀请码，门卫也保持启用（不会悄悄变成谁都能进）
    deleteInvite(inv.code);
    delete process.env.ADMIN_PASSWORD;
    process.env.INVITE_CODE = 'OLD-CODE';
    await cacheExpires();
    res = call('/');
    assert.equal(res.status, 307, '旧的环境变量在：门卫仍然启用');
    res = call('/?invite=OLD-CODE');
    assert.equal(new URL(loc(res)).pathname, '/invite', '但那个旧码本身已经作废');
    delete process.env.INVITE_CODE;
    console.log('proxy gate ok');
  }

  closeDb();
  console.log('Invite regressions passed');
}

main().catch(e => { console.error(e); process.exitCode = 1; });
