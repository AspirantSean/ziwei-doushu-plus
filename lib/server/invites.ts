/**
 * 邀请码：每人一个，存在 SQLite。
 *
 *   门卫（proxy.ts）每次请求问 checkInvite：这个码现在还能不能用
 *   管理接口（app/api/admin/invites）在这里增删改
 *   每日额度按码计（lib/ai/quota.ts），找回码同步的记录按码归属（app/api/sync）
 *
 * 码是 8 位大写字母数字，去掉容易混淆的 0/O、1/I/L，和找回码同一个字符表。
 */
import { all, generateCode, get, run, today } from './db';

export interface InviteRow extends Row {
  code: string;
  name: string;
  disabled: number;
  created_at: number;
  last_used_at: number | null;
}

export interface Invite {
  code: string;
  /** 备注：给谁的 */
  name: string;
  disabled: boolean;
  createdAt: number;
  lastUsedAt: number | null;
  /** 今天各类额度用了多少 */
  today: Record<string, number>;
}

type Row = Record<string, unknown>;

export const QUOTA_KINDS = ['qiming', 'interpret', 'jiemeng'] as const;

export const normalizeCode = (s: string): string => s.trim().toUpperCase();
const CODE_SHAPE = /^[A-Z0-9]{6,12}$/;

export function getInvite(code: string): InviteRow | null {
  return get<InviteRow>('SELECT code, name, disabled, created_at, last_used_at FROM invites WHERE code = ?', normalizeCode(code));
}

/** 这个码现在能不能用：存在，而且没停用。形状不对的直接算不能用，不去查库 */
export function checkInvite(code: string): boolean {
  const c = normalizeCode(code);
  if (!CODE_SHAPE.test(c)) return false;
  const row = getInvite(c);
  return !!row && !row.disabled;
}

export function hasAnyInvite(): boolean {
  return !!get('SELECT 1 FROM invites LIMIT 1');
}

export function createInvite(name: string): InviteRow {
  const clean = name.trim().slice(0, 40);
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateCode();
    if (run('INSERT INTO invites (code, name, created_at) VALUES (?, ?, ?)', code, clean, Date.now()) > 0) {
      return { code, name: clean, disabled: 0, created_at: Date.now(), last_used_at: null };
    }
  }
  throw new Error('生成邀请码失败');
}

export function listInvites(): Invite[] {
  const rows = all<InviteRow>('SELECT code, name, disabled, created_at, last_used_at FROM invites ORDER BY created_at DESC');
  const usage = all<{ user_key: string; kind: string; count: number }>(
    "SELECT user_key, kind, count FROM usage WHERE user_key LIKE 'i:%' AND day = ?",
    today(),
  );
  const byCode = new Map<string, Record<string, number>>();
  for (const u of usage) {
    const code = u.user_key.slice(2);
    (byCode.get(code) ?? byCode.set(code, {}).get(code)!)[u.kind] = u.count;
  }
  return rows.map(r => ({
    code: r.code,
    name: r.name,
    disabled: !!r.disabled,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at ?? null,
    today: byCode.get(r.code) ?? {},
  }));
}

export function setInviteDisabled(code: string, disabled: boolean): boolean {
  return run('UPDATE invites SET disabled = ? WHERE code = ?', disabled ? 1 : 0, normalizeCode(code)) > 0;
}

export function renameInvite(code: string, name: string): boolean {
  return run('UPDATE invites SET name = ? WHERE code = ?', name.trim().slice(0, 40), normalizeCode(code)) > 0;
}

/** 删除一个邀请码。它名下的额度计数和同步过的备份一并删掉，不给别人留下 */
export function deleteInvite(code: string): boolean {
  const c = normalizeCode(code);
  const n = run('DELETE FROM invites WHERE code = ?', c);
  if (n > 0) {
    run('DELETE FROM usage WHERE user_key = ?', `i:${c}`);
    run('DELETE FROM records WHERE owner = ?', c);
  }
  return n > 0;
}

/** 记下「最近一次使用」。门卫每个请求都会经过，所以由调用方节流 */
export function touchInvite(code: string): void {
  run('UPDATE invites SET last_used_at = ? WHERE code = ?', Date.now(), normalizeCode(code));
}
