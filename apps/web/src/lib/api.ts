/** Calls to our own API from the browser. */
export class ApiFailure extends Error {
  readonly status: number; readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
export async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, o: { base?: string; signal?: AbortSignal } = {}): Promise<T> {
  const form = body instanceof FormData; let r: Response;
  try { r = await fetch(`${o.base ?? '/api/app'}${path}`, { method, signal: o.signal, headers: body !== undefined && !form ? { 'content-type': 'application/json' } : undefined, body: body === undefined ? undefined : form ? body : JSON.stringify(body) }); } catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new ApiFailure(0, 'offline', 'No connection to BODY ID. Check your internet and try again.'); }
  const data = await r.json().catch(() => null) as { error?: { code: string; message: string } } | null;
  if (r.ok) return data as T;
  if (r.status === 401) location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
  throw new ApiFailure(r.status, data?.error?.code ?? 'internal', data?.error?.message ?? 'Something went wrong. Please try again.');
}
export const messageOf = (e: unknown) => (e instanceof ApiFailure ? e.message : 'Something went wrong. Please try again.');
