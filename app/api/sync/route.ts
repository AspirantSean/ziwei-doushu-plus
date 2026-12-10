import { claimRecord, createRecord, getRecord, updateRecord } from '@/lib/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 用户数据的云同步：用 8 位找回码存取，不需要账号密码。
 *
 *   POST /api/sync              body: { data }            → 新建，返回 { code }
 *   POST /api/sync              body: { code, data }      → 更新，返回 { code }
 *   GET  /api/sync?code=XXXX    → 取回 { code, data, updatedAt }
 *
 * data 是用户浏览器里存的那几样（命盘历史、起名历史、收藏）的打包，服务端只当 JSON 存，不解析内容。
 *
 * 记录按邀请码归属（x-invite 请求头，门卫校验后写入）：一个人只能取回、覆盖自己上传的记录，
 * 别人的找回码即使知道了也没用。升级前上传的旧记录没有归属，谁第一个凭找回码来取就归谁。
 * 门卫没启用时（本地开发）不区分归属，和以前一样。
 */

const MAX_BYTES = 2 * 1024 * 1024; // 单条备份上限 2 MB

/** 当前请求属于哪个邀请码。门卫没启用时为空 */
function ownerOf(req: Request): string {
  const v = req.headers.get('x-invite') ?? '';
  return /^[A-Z0-9]{6,12}$/.test(v) ? v : '';
}

/** 这条记录存不存在、当前这个人能不能动它。返回 null 表示不能（不区分「不存在」和「不是你的」） */
function accessible(code: string, owner: string): boolean {
  const rec = getRecord(code);
  if (!rec) return false;
  if (!owner) return true;
  if (rec.owner === '') {
    claimRecord(code, owner);
    return true;
  }
  return rec.owner === owner;
}

const NOT_FOUND = { error: '找回码不存在，请核对后重试' };

export async function POST(req: Request) {
  const owner = ownerOf(req);
  let body: { code?: unknown; data?: unknown };
  try {
    const text = await req.text();
    if (text.length > MAX_BYTES) return Response.json({ error: '备份数据过大（上限 2 MB）' }, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: '请求体不是合法的 JSON' }, { status: 400 });
  }
  if (body.data === undefined || body.data === null || typeof body.data !== 'object') {
    return Response.json({ error: '缺少备份数据' }, { status: 400 });
  }

  if (typeof body.code === 'string' && body.code.trim()) {
    const code = body.code.trim().toUpperCase();
    if (!accessible(code, owner)) return Response.json(NOT_FOUND, { status: 404 });
    updateRecord(code, body.data);
    return Response.json({ code });
  }
  return Response.json({ code: createRecord(body.data, owner) });
}

export async function GET(req: Request) {
  const owner = ownerOf(req);
  const code = new URL(req.url).searchParams.get('code')?.trim().toUpperCase() ?? '';
  if (!code) return Response.json({ error: '缺少找回码' }, { status: 400 });
  if (!accessible(code, owner)) return Response.json(NOT_FOUND, { status: 404 });
  const rec = getRecord(code);
  if (!rec) return Response.json(NOT_FOUND, { status: 404 });
  return Response.json({ code, data: rec.data, updatedAt: rec.updatedAt });
}
