/** Escapes everything by default. Only strings wrapped in `raw` are trusted. */
export class Raw { readonly s: string; constructor(s: string) { this.s = s; } }
export const raw = (s: string) => new Raw(s);
const esc = (v: unknown): string => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(esc).join('') : v === null || v === undefined || v === false ? '' : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`));
export const html = (t: TemplateStringsArray, ...v: unknown[]): Raw => new Raw(t.reduce((s, p, i) => s + p + (i < v.length ? esc(v[i]) : ''), ''));
/** JSON that is safe inside a <script> block. */
export const json = (v: unknown) => new Raw(JSON.stringify(v).replace(/</g, '\\u003c'));
