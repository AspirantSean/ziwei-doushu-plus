import { NextResponse, type NextRequest } from 'next/server';

/**
 * 邀请码门卫（Q24-A / Q25-C）。
 *
 * 一个固定的邀请码，存在环境变量 INVITE_CODE。没设置时这道门不启用（开发时方便）。
 * 通过方式：网址带 ?invite=XXXX（发给朋友时带上，无感知），或访问 /invite 手动输入。
 * 通过后发一个 httpOnly cookie（一年有效），之后不再打扰。
 *
 * 静态资源、API 本身、邀请页不拦。
 */
const CODE = process.env.INVITE_CODE?.trim();
const COOKIE = 'ziwei_invite';
const PUBLIC_PATHS = ['/invite', '/_next', '/favicon.ico', '/api/'];

export function middleware(req: NextRequest) {
  if (!CODE) return NextResponse.next();

  const { pathname, searchParams } = req.nextUrl;
  if (PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(p))) return NextResponse.next();

  // 已经通过
  if (req.cookies.get(COOKIE)?.value === CODE) return NextResponse.next();

  // 网址带了正确的码：写 cookie 后跳到去掉 invite 参数的地址
  if (searchParams.get('invite')?.trim().toUpperCase() === CODE.toUpperCase()) {
    const url = req.nextUrl.clone();
    url.searchParams.delete('invite');
    const res = NextResponse.redirect(url);
    res.cookies.set(COOKIE, CODE, { path: '/', maxAge: 60 * 60 * 24 * 365, httpOnly: true, sameSite: 'lax' });
    return res;
  }

  // 没通过：去邀请页，带上原来的地址好跳回来
  const to = new URL('/invite', req.url);
  to.searchParams.set('next', pathname + (req.nextUrl.search || ''));
  return NextResponse.redirect(to);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
