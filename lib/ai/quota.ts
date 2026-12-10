/**
 * 免费额度（Q27-A）：每人每天起名 3 次、解读 20 次、解梦 5 次。自带密钥的不计。
 * 解梦另立一个额度：词条页对所有访客开放，引来的人不一定排过盘，
 * AI 的成本要单独封顶，排盘用户也不至于被解梦用光解读次数。
 *
 * 用户键 = 邀请码（x-invite 请求头，由门卫 proxy.ts 校验后写入，客户端伪造的会被去掉）。
 * 一人一个码，所以清浏览器数据、换设备都换不来新的额度。
 * 没有邀请码时（门卫没启用的本地开发、直接调用接口的测试）退化为浏览器 ID，再退化为 IP。
 * 用量存 SQLite（lib/server/db），服务重启不丢。
 */
import { getUsage, incrementUsage } from '@/lib/server/db';

export const QUOTAS = { qiming: 3, interpret: 20, jiemeng: 5 } as const;
export type QuotaKind = keyof typeof QUOTAS;

export interface QuotaState {
  kind: QuotaKind;
  used: number;
  limit: number;
  remaining: number;
}

export function userKeyFrom(req: Request): string {
  const invite = req.headers.get('x-invite');
  if (invite && /^[A-Z0-9]{6,12}$/.test(invite)) return `i:${invite}`;
  const id = req.headers.get('x-user-id');
  if (id && /^[A-Za-z0-9_-]{8,64}$/.test(id)) return `u:${id}`;
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || 'local';
  return `ip:${ip}`;
}

/** 查用量（不计数） */
export function checkQuota(req: Request, kind: QuotaKind): QuotaState {
  const used = getUsage(userKeyFrom(req), kind);
  const limit = QUOTAS[kind];
  return { kind, used, limit, remaining: Math.max(0, limit - used) };
}

/**
 * 先检查，够就计一次；不够返回 null。
 * 自带密钥的请求不计（它们花的是用户自己的钱）。
 */
export function consumeQuota(req: Request, kind: QuotaKind, hasUserKey: boolean): QuotaState | null {
  if (hasUserKey) return { kind, used: 0, limit: QUOTAS[kind], remaining: QUOTAS[kind] };
  const key = userKeyFrom(req);
  const used = getUsage(key, kind);
  if (used >= QUOTAS[kind]) return null;
  const now = incrementUsage(key, kind);
  return { kind, used: now, limit: QUOTAS[kind], remaining: Math.max(0, QUOTAS[kind] - now) };
}

export function quotaMessage(kind: QuotaKind): string {
  if (kind === 'qiming') {
    return '今日免费起名次数已用完（每天 3 次）。可以在「设置」里填入自己的 DeepSeek 密钥继续，或明天再来。';
  }
  if (kind === 'jiemeng') {
    return '今日免费解梦次数已用完（每天 5 次）。可以在「设置」里填入自己的 DeepSeek 密钥继续，或明天再来。';
  }
  return '今日免费解读次数已用完（每天 20 次）。可以在「设置」里填入自己的 DeepSeek 密钥继续，或明天再来。';
}
