import 'server-only';
import { z } from 'zod';
import { auth } from './auth.ts';
import { env } from './env.ts';
import { clean } from './log.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
export const notFound = (what = 'This') => new ApiError(404, 'not_found', `${what} does not exist, or you do not have access to it.`);
export const json = (data: unknown, init?: ResponseInit) => Response.json(data, init);

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;
/** Turns thrown errors into clean JSON answers and never leaks internals. */
export function route<C = unknown>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try { return await fn(req, ctx); } catch (e) {
      if (e instanceof ApiError) return json({ error: { code: e.code, message: e.message } }, { status: e.status });
      if (e instanceof z.ZodError) { const i = e.issues[0]; return json({ error: { code: 'invalid_input', message: i ? `${i.path.join('.') || 'Input'}: ${i.message}` : 'Invalid input', issues: e.issues.slice(0, 20).map((q) => ({ path: q.path.join('.'), message: q.message })) } }, { status: 400 }); }
      console.error(`[api] ${req.method} ${new URL(req.url).pathname}`, clean(e));
      return json({ error: { code: 'internal', message: 'Something went wrong on our side. Please try again.' } }, { status: 500 });
    }
  };
}
export async function input<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try { raw = await req.json(); } catch { throw new ApiError(400, 'invalid_json', 'The request body is not valid JSON.'); }
  return schema.parse(raw);
}

export interface CurrentUser { id: string; name: string; email: string; /** Looking around with a demo body, without an account. */ guest: boolean; /** Signed up, but has not entered the code from the email yet. */ unconfirmed: boolean }
export const toUser = (u: { id: string; name: string; email: string; isAnonymous?: boolean | null; confirmBy?: Date | null }): CurrentUser => ({ id: u.id, name: u.name, email: u.email, guest: !!u.isAnonymous, unconfirmed: !!u.confirmBy });
/** Checks the session cookie. Requests that change something must also come from our own pages (CSRF protection). */
export async function requireUser(req: Request): Promise<CurrentUser> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.get('origin');
    if (!origin || (origin !== new URL(env.appUrl).origin && origin !== new URL(req.url).origin)) throw new ApiError(403, 'bad_origin', 'This request did not come from BODY ID.');
  }
  const s = await (await auth()).api.getSession({ headers: req.headers });
  if (!s) throw new ApiError(401, 'signed_out', 'Please log in first.');
  const u = toUser(s.user); if (u.unconfirmed && !new URL(req.url).pathname.startsWith('/api/app/confirm')) throw new ApiError(403, 'email_unconfirmed', 'Please confirm your email address first.');
  return u;
}

const hits = new Map<string, number[]>();
/** Sliding window in memory. Good for one server; use a shared store when running several. */
export function limit(key: string, max: number, seconds: number): void {
  if (process.env.BODYID_RATE_LIMIT === '0') return;
  const now = Date.now(), list = (hits.get(key) ?? []).filter((q) => q > now - seconds * 1000);
  if (list.length >= max) throw new ApiError(429, 'too_many_requests', 'Too many requests. Please wait a moment.');
  list.push(now); hits.set(key, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || v[v.length - 1] < now - 3_600_000) hits.delete(k);
}
