export const money = (p: { amount: number; currency: string } | null) => (p ? new Intl.NumberFormat('en-IE', { style: 'currency', currency: p.currency, minimumFractionDigits: p.amount % 1 ? 2 : 0 }).format(p.amount) : null);
export const day = (iso: string | Date) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
export const cm = (v: number) => `${Math.round(v * 10) / 10}`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Only addresses inside this app, so a crafted link cannot send someone elsewhere after signing in. */
export const safeNext = (v: string | string[] | undefined | null, fallback = '/continue') => (typeof v === 'string' && /^\/(?![/\\])[\w\-./?=&%]*$/.test(v) ? v : fallback);
