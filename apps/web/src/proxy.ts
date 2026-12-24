import { NextResponse, type NextRequest } from 'next/server';

const dev = process.env.NODE_ENV === 'development';
/** Content Security Policy with a fresh nonce per page. Pictures may come from any shop, scripts only from us. */
export function proxy(req: NextRequest) {
  // Opened as 127.0.0.1, for example. The login and the development server only accept the address in APP_URL.
  // Not a normal redirect, because Next.js shortens that to a path on the same address.
  const home = new URL(process.env.APP_URL ?? 'http://localhost:3000'), host = req.headers.get('host') ?? '';
  if (home.protocol === 'http:' && host !== home.host && /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host)) return new NextResponse(null, { headers: { refresh: `0;url=${new URL(req.nextUrl.pathname + req.nextUrl.search, home)}` } });
  const nonce = btoa(crypto.randomUUID());
  const csp = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`, "style-src 'self' 'unsafe-inline'", `img-src 'self' blob: data: https:${process.env.BODYID_DEMO === '0' ? '' : ` ${process.env.DEMO_NORRVIK_URL ?? 'http://localhost:4001'} ${process.env.DEMO_KIOSK_URL ?? 'http://localhost:4002'}`}`,
    "font-src 'self'", `connect-src 'self' blob: data:${dev ? ' ws: wss:' : ''}`, "worker-src 'self' blob:", "media-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ');
  const headers = new Headers(req.headers); headers.set('x-nonce', nonce); headers.set('content-security-policy', csp); headers.set('x-path', req.nextUrl.pathname + req.nextUrl.search);
  const res = NextResponse.next({ request: { headers } }); res.headers.set('content-security-policy', csp);
  // Set here and not in next.config.ts, where the address of the moment of building would be used.
  if (process.env.APP_URL?.startsWith('https://')) res.headers.set('strict-transport-security', 'max-age=31536000');
  return res;
}
export const config = { matcher: [{ source: '/((?!api|_next/static|_next/image|img/|widget.js|favicon.ico|icon|apple-icon|manifest.webmanifest|\\.well-known).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }] }] };
