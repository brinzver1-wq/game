/**
 * Keeps personal data out of the server log. When a query fails, the database library quotes its values in the error:
 * email addresses, measurements, names. The log gets the statement and the reason, never the values.
 */
const strip = (s: string) => s.replace(/\nparams: [\s\S]*?(?=\n\s+at |$)/g, '');
export function clean(v: unknown): unknown {
  if (typeof v === 'string') return strip(v);
  if (!(v instanceof Error)) return v;
  const c = v.cause instanceof Error ? (v.cause as Error & { code?: string }) : null;
  return strip(v.stack ?? v.message) + (c ? `\n    Reason: ${[c.code, c.message.split('\n')[0].replace(/: ".*$/, '')].filter(Boolean).join(' ')}` : '');
}
/** Everything the server prints goes through `clean`, also what the framework and the login library print by themselves. */
export function cleanConsole(): void {
  const g = globalThis as typeof globalThis & { __bodyidLog?: true }; if (g.__bodyidLog) return; g.__bodyidLog = true;
  for (const k of ['error', 'warn', 'log', 'info'] as const) { const print = console[k].bind(console); console[k] = (...a: unknown[]) => print(...a.map(clean)); }
}
