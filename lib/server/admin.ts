/**
 * 管理接口的鉴权：管理密码存在环境变量 ADMIN_PASSWORD，管理页每次请求放在 x-admin-password 请求头里。
 * 密码不落 cookie、不进浏览器存储，关掉标签页就没了。放在自定义请求头里，别的网站也没法借着
 * 已登录的状态偷偷发请求（跨站请求带不上自定义头）。
 */
import { timingSafeEqual } from 'node:crypto';
import { takeRateLimitSlot } from '@/lib/ai/rate-limit';

/** 管理接口出错。status 是 HTTP 状态码，message 直接给管理员看 */
export class AdminAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function adminPassword(): string {
  return (process.env.ADMIN_PASSWORD ?? '').trim();
}

/** 每个来源 IP 每分钟最多答错 10 次 */
const WRONG_PER_MINUTE = 10;

/** 校验管理密码；不对就抛 AdminAuthError */
export function requireAdmin(req: Request): void {
  const expected = adminPassword();
  if (!expected) throw new AdminAuthError('服务端没有配置 ADMIN_PASSWORD，管理功能不可用', 503);

  const given = req.headers.get('x-admin-password') ?? '';
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  const ok = a.length === b.length && timingSafeEqual(a, b);
  if (ok) return;

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  if (!takeRateLimitSlot(`admin-login:${ip}`, WRONG_PER_MINUTE)) {
    throw new AdminAuthError('密码错误次数太多，请一分钟后再试', 429);
  }
  throw new AdminAuthError('管理密码不正确', 401);
}

/** 把鉴权错误变成响应 */
export function adminAuthResponse(e: unknown): Response | null {
  if (e instanceof AdminAuthError) return Response.json({ error: e.message }, { status: e.status });
  return null;
}
