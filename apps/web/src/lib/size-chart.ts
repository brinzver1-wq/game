import type { GarmentKey } from '@bodyid/engine/product';
import type { MeasureKey } from '@bodyid/engine/body/measure';

export interface ChartRow { label: string; garment?: Partial<Record<GarmentKey, number>>; body?: Partial<Record<MeasureKey, [number, number]>> }
export type ChartKind = 'garment' | 'body';
export interface Chart { kind: ChartKind; columns: string[]; rows: { label: string; cells: string[] }[]; inches: boolean; unknown: string[] }

const G: [RegExp, GarmentKey][] = [[/hem|bottom width|leg opening/, 'hem'], [/sleeve/, 'sleeve'], [/shoulder/, 'shoulder'], [/cuff/, 'cuff'], [/bicep|upper arm/, 'bicep'], [/in(side|ner)? ?(leg|seam)|inseam/, 'inseam'], [/rise/, 'rise'], [/thigh/, 'thigh'], [/knee/, 'knee'], [/chest|bust|pit|width/, 'chest'], [/waist/, 'waist'], [/hip|seat/, 'hip'], [/length/, 'length']];
const B: [RegExp, MeasureKey][] = [[/under ?bust/, 'underbust'], [/high hip/, 'highHip'], [/chest|bust/, 'chest'], [/waist/, 'waist'], [/hip|seat/, 'hips'], [/in(side|ner)? ?(leg|seam)|inseam/, 'inseam'], [/shoulder/, 'shoulder'], [/arm|sleeve/, 'armLength'], [/neck|collar/, 'neck'], [/thigh/, 'thigh'], [/calf/, 'calf']];
export const garmentKey = (h: string): GarmentKey | null => G.find(([r]) => r.test(h.toLowerCase()))?.[1] ?? null;
export const bodyKey = (h: string): MeasureKey | null => B.find(([r]) => r.test(h.toLowerCase()))?.[1] ?? null;
const SIZE = /^(x{0,4}[sl]|x{1,4}-?[sl]|\dx?l|[sml]|m\/l|s\/m|l\/xl|xs\/s|one size|os|\d{2}([/x]\d{2})?|\d{1,2}|w\d{2}(\s?l\d{2})?|(eu|us|uk|it|fr|de)\s?\d{1,2})$/i;
const cells = (line: string) => (line.includes('\t') ? line.split('\t') : line.includes('|') ? line.replace(/^\||\|$/g, '').split('|') : line.includes(';') ? line.split(';') : line.split(/\s{2,}|,(?!\d)/)).map((c) => c.trim());
export const parseCell = (v: string): [number, number] | null => { const n = v.replace(/(\d),(\d)/g, '$1.$2').match(/\d+(?:\.\d+)?(?:\s*\/\s*\d+)?/g)?.map(Number).filter(Number.isFinite); return !n?.length ? null : n.length > 1 && /\d\s*(-|–|—|to|\/)\s*\d/.test(v) ? [Math.min(n[0], n[1]), Math.max(n[0], n[1])] : [n[0], n[0]]; };

/** Reads a size chart copied from a web page: sizes down the side or across the top. Returns null when it is not a chart. */
export function readChart(text: string, kind: ChartKind = 'garment'): Chart | null {
  let grid = text.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim() && !/^[\s|:\-–]+$/.test(l)).map(cells).filter((r) => r.length > 1); if (grid.length < 2) return null;
  const down = grid.slice(1).filter((r) => SIZE.test(r[0])).length, across = grid[0].slice(1).filter((c) => SIZE.test(c)).length;
  if (across > down) grid = grid[0].map((_, i) => grid.map((r) => r[i] ?? '')); if (Math.max(across, down) < 1) return null;
  const head = grid[0], body = grid.slice(1).filter((r) => SIZE.test(r[0])), key = kind === 'garment' ? garmentKey : bodyKey, use = head.map((h, i) => (i ? key(h) : null)), taken = new Set<string>(), keep = use.map((k) => (k && !taken.has(k) ? !!taken.add(k) : false));
  if (!keep.some(Boolean) || !body.length) return null;
  const inches = /\bin(ch(es)?)?\b|["″]/i.test(text) && !/\bcm\b/i.test(text);
  return { kind, inches, columns: use.filter((_, i) => keep[i]) as string[], rows: body.map((r) => ({ label: r[0], cells: r.filter((_, i) => keep[i]) })), unknown: head.filter((_, i) => i && !keep[i]) };
}
/** Shops publish garment widths either laid flat or all the way round. Everything wider than a flat garment can be is a full round. */
const ROUND: Partial<Record<GarmentKey, number>> = { chest: 85, waist: 62, hip: 78, thigh: 46, bicep: 34, hem: 92 };
export function toRows(kind: ChartKind, columns: string[], rows: { label: string; cells: string[] }[], inches: boolean): { sizes: ChartRow[]; halved: string[] } {
  const k = inches ? 2.54 : 1, one = (v: number) => Math.round(v * k * 10) / 10, halved = kind === 'body' ? [] : columns.filter((c) => { const lim = ROUND[c as GarmentKey], v = rows.map((r) => parseCell(r.cells[columns.indexOf(c)] ?? '')).filter((x) => x !== null).map((x) => one((x[0] + x[1]) / 2)).sort((a, b) => a - b); return !!lim && !!v.length && v[v.length >> 1] > lim; });
  return { halved, sizes: rows.filter((r) => r.label.trim()).map((r) => { const e = columns.flatMap((c, i) => { const v = parseCell(r.cells[i] ?? ''); return v ? [[c, kind === 'body' ? (v[0] === v[1] ? [one(v[0]) - 2, one(v[1]) + 2] : v.map(one)) : one((v[0] + v[1]) / 2 / (halved.includes(c) ? 2 : 1))]] : []; }); return { label: r.label.trim(), ...(e.length && { [kind]: Object.fromEntries(e) }) }; }) };
}
