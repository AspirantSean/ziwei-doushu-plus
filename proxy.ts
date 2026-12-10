import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import { checkInvite, hasAnyInvite, normalizeCode, touchInvite } from '@/lib/server/invites';

/**
 * 邀请码门卫。每人一个邀请码（存在 SQLite，由 /admin 管理）。
 *
 * 通过方式不变：网址带 ?invite=XXXX（把链接发给对方，点开即进），或访问 /invite 手动输入。
 * 通过后发一个一年有效的 cookie。和以前的区别：
 *   · 页面和 /api 接口都要过门卫——以前接口不拦，谁都能直接调 AI 接口；
 *   · 码是否有效每次都查库（带 5 秒缓存），所以在管理页停用一个码，最多 5 秒后它就进不来了；
 *   · 校验通过后，把码写进请求头 x-invite 交给后面的接口：每日额度按它计、找回码同步的记录按它归属。
 *     客户端自己带来的 x-invite 一律先去掉，只有这里写进去的才算数。
 *
 * 这个文件用 Next 16 的 proxy 约定，跑在 Node 运行时上，所以能直接读数据库。
 * 不拦的路径：邀请页、管理页、静态资源、管理接口。
 */

const COOKIE = 'ziwei_invite';
const PUBLIC_PATHS = ['/invite', '/admin', '/_next', '/favicon.ico', '/api/admin', '/api/invite'];

/** 查库结果的缓存时间。缓存只是为了少查库；正确性不依赖它 */
const TTL_MS = 5_000;
const codeCache = new Map<string, { ok: boolean; at: number }>();
let gateCache: { on: boolean; at: number } | null = null;
const lastTouch = new Map<string, number>();

/**
 * 门卫要不要启用。下面任意一条成立就启用：
 *   配了管理密码（ADMIN_PASSWORD）；库里已经有邀请码；
 *   旧的环境变量 INVITE_CODE 还在（那个码本身已经作废，留着它只是提醒「这个站点是要设门的」）。
 * 都没有时不设门——本地开发用。
 */
function gateOn(): boolean {
  if (gateCache && Date.now() - gateCache.at < TTL_MS) return gateCache.on;
  const on = !!process.env.ADMIN_PASSWORD?.trim() || !!process.env.INVITE_CODE?.trim() || hasAnyInvite();
  gateCache = { on, at: Date.now() };
  return on;
}

function valid(code: string): boolean {
  if (!code) return false;
  const hit = codeCache.get(code);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.ok;
  const ok = checkInvite(code);
  codeCache.set(code, { ok, at: Date.now() });
  return ok;
}

function isHttps(req: NextRequest): boolean {
  return req.nextUrl.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
}

/**
 * cookie 不设 httpOnly：页面脚本要读它，把每个人的记录按邀请码分开存在浏览器里（lib/storage.ts）。
 * 这个码本来就会出现在发出去的链接里，藏不藏脚本都能读到，没有多大区别。
 */
function setCookie(res: NextResponse, req: NextRequest, code: string): void {
  res.cookies.set(COOKIE, code, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    httpOnly: false,
    sameSite: 'lax',
    secure: isHttps(req),
  });
}

/** 放行，并把可信的邀请码交给后面的接口 */
function pass(req: NextRequest, code: string, event?: NextFetchEvent): NextResponse {
  const headers = new Headers(req.headers);
  headers.delete('x-invite');
  headers.set('x-invite', code);
  // 「最近使用」不必每个请求都写库：同一个码一分钟最多写一次
  const now = Date.now();
  if (now - (lastTouch.get(code) ?? 0) > 60_000) {
    lastTouch.set(code, now);
    event?.waitUntil(Promise.resolve().then(() => touchInvite(code)));
  }
  return NextResponse.next({ request: { headers } });
}

function toInvitePage(req: NextRequest, badCode: boolean): NextResponse {
  const to = new URL('/invite', req.url);
  // 记下原来要去的地址（去掉 invite 参数），通过后跳回去
  const rest = new URLSearchParams(req.nextUrl.search);
  rest.delete('invite');
  const query = rest.toString();
  to.searchParams.set('next', req.nextUrl.pathname + (query ? `?${query}` : ''));
  if (badCode) to.searchParams.set('bad', '1');
  const res = NextResponse.redirect(to);
  res.cookies.delete(COOKIE); // 失效的码不留在浏览器里
  return res;
}

export function proxy(req: NextRequest, event: NextFetchEvent): NextResponse | Response {
  const { pathname, searchParams } = req.nextUrl;

  // 「更换邀请码」：清掉 cookie，回到邀请页。换一个人用这台设备时走这里
  if (pathname === '/invite' && searchParams.get('switch') === '1') {
    const url = req.nextUrl.clone();
    url.searchParams.delete('switch');
    const res = NextResponse.redirect(url);
    res.cookies.delete(COOKIE);
    return res;
  }

  if (PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(p))) return NextResponse.next();
  if (!gateOn()) return NextResponse.next();

  const fromCookie = normalizeCode(req.cookies.get(COOKIE)?.value ?? '');
  const fromLink = normalizeCode(searchParams.get('invite') ?? '');
  const code = valid(fromLink) ? fromLink : valid(fromCookie) ? fromCookie : '';

  if (code) {
    if (fromLink && fromLink !== fromCookie) {
      // 链接里带了一个有效的码（新的，或和 cookie 里的不同）：写进 cookie。
      // 页面请求跳到去掉参数的地址；接口请求直接放行，cookie 随响应写上。
      if (pathname.startsWith('/api/')) {
        const res = pass(req, code, event);
        setCookie(res, req, code);
        return res;
      }
      const url = req.nextUrl.clone();
      url.searchParams.delete('invite');
      const res = NextResponse.redirect(url);
      setCookie(res, req, code);
      return res;
    }
    return pass(req, code, event);
  }

  // 没有有效的码：接口直接拒绝，页面去邀请页
  if (pathname.startsWith('/api/')) {
    return Response.json({ error: '需要有效的邀请码' }, { status: 401 });
  }
  return toInvitePage(req, !!fromLink);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
