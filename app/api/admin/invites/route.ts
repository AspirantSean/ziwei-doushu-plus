import { QUOTAS } from '@/lib/ai/quota';
import { adminAuthResponse, requireAdmin } from '@/lib/server/admin';
import { createInvite, deleteInvite, listInvites, renameInvite, setInviteDisabled } from '@/lib/server/invites';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 邀请码管理。管理页（/admin）用；每次请求带 x-admin-password 请求头（见 lib/server/admin.ts）。
 *
 *   GET                      列出全部邀请码，附今天各类额度的用量
 *   POST      { name }       生成一个新邀请码。name 是备注：给谁的
 *   PATCH     { code, disabled?, name? }   停用 / 恢复 / 改备注
 *   DELETE    { code }       删除（它名下的额度计数和同步过的备份一并删除）
 */

function authorized(req: Request): Response | null {
  try {
    requireAdmin(req);
    return null;
  } catch (e) {
    return adminAuthResponse(e);
  }
}

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const text = await req.text();
    if (text.length > 4_096) return null;
    const b = (await JSON.parse(text)) as unknown;
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  return authorized(req) ?? Response.json({ invites: listInvites(), quotas: QUOTAS });
}

export async function POST(req: Request) {
  const denied = authorized(req);
  if (denied) return denied;
  const body = await readBody(req);
  if (!body || typeof body.name !== 'string' || !body.name.trim()) {
    return Response.json({ error: '请填一个备注（这个名字给谁），好认' }, { status: 400 });
  }
  return Response.json({ invite: createInvite(body.name), invites: listInvites(), quotas: QUOTAS });
}

export async function PATCH(req: Request) {
  const denied = authorized(req);
  if (denied) return denied;
  const body = await readBody(req);
  if (!body || typeof body.code !== 'string') return Response.json({ error: '缺少邀请码' }, { status: 400 });
  let changed = false;
  if (typeof body.disabled === 'boolean') changed = setInviteDisabled(body.code, body.disabled) || changed;
  if (typeof body.name === 'string') changed = renameInvite(body.code, body.name) || changed;
  if (!changed) return Response.json({ error: '邀请码不存在' }, { status: 404 });
  return Response.json({ invites: listInvites(), quotas: QUOTAS });
}

export async function DELETE(req: Request) {
  const denied = authorized(req);
  if (denied) return denied;
  const body = await readBody(req);
  if (!body || typeof body.code !== 'string') return Response.json({ error: '缺少邀请码' }, { status: 400 });
  if (!deleteInvite(body.code)) return Response.json({ error: '邀请码不存在' }, { status: 404 });
  return Response.json({ invites: listInvites(), quotas: QUOTAS });
}
