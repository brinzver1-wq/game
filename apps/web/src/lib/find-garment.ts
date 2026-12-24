export type Box = [left: number, top: number, right: number, bottom: number];
type Pixels = { data: ArrayLike<number>; width: number; height: number };
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** Finds the front of a garment in a picture with a plain background. Returns fractions of the picture, or null when nothing stands out. */
export function findGarment({ data, width: w, height: h }: Pixels, legs = false): Box | null {
  const at = (x: number, y: number) => (y * w + x) * 4, edge: number[][] = [[], [], []], gap = Math.max(2, Math.round(w * 0.025));
  for (let x = 0; x < w; x++) for (const y of [0, 1, h - 2, h - 1]) for (let c = 0; c < 3; c++) edge[c].push(data[at(x, y) + c]);
  for (let y = 0; y < h; y++) for (const x of [0, 1, w - 2, w - 1]) for (let c = 0; c < 3; c++) edge[c].push(data[at(x, y) + c]);
  const bg = edge.map(median), clear = edge[0].length > 0 && data[at(0, 0) + 3] < 40, on = (x: number, y: number) => { const i = at(x, y); return data[i + 3] > 40 && (clear || Math.hypot(data[i] - bg[0], data[i + 1] - bg[1], data[i + 2] - bg[2]) > 30); };
  // Each row becomes a list of filled stretches; small gaps, such as a pale stripe or a button, are closed.
  const rows: { y: number; runs: [number, number][] }[] = []; let filled = 0;
  for (let y = 0; y < h; y++) { const runs: [number, number][] = []; for (let x = 0; x < w; x++) if (on(x, y)) { filled++; const r = runs.at(-1); if (r && x - r[1] <= gap) r[1] = x; else runs.push([x, x]); } const solid = runs.filter(([a, b]) => b - a >= gap); if (solid.length) rows.push({ y, runs: solid }); }
  if (rows.length < h * 0.15 || filled < w * h * 0.04 || filled > w * h * 0.9) return null;
  const top = rows[0].y, bottom = rows.at(-1)!.y, tall = bottom - top, ends = rows.map((r) => [r.runs[0][0], r.runs.at(-1)![1]] as const), centre = median(ends.map(([a, b]) => (a + b) / 2));
  let left: number, right: number;
  if (legs) { left = median(ends.map((e) => e[0]).sort((a, b) => a - b).slice(0, Math.ceil(ends.length / 4))); right = median(ends.map((e) => e[1]).sort((a, b) => b - a).slice(0, Math.ceil(ends.length / 4))); }
  else {
    // Below the arms, the stretch that crosses the middle is the body of the garment without its sleeves.
    const body = rows.filter((r) => r.y > top + tall * 0.55 && r.y < top + tall * 0.92).map((r) => r.runs.find(([a, b]) => a <= centre && b >= centre)).filter((r): r is [number, number] => !!r);
    if (body.length < 3) return null; left = median(body.map((r) => r[0])); right = median(body.map((r) => r[1]));
  }
  if (right - left < w * 0.12) return null;
  const box: Box = [(left + 1) / w, (top + tall * 0.025) / h, right / w, (bottom - tall * 0.012) / h];
  return box.map((v) => Math.min(1, Math.max(0, Math.round(v * 1000) / 1000))) as Box;
}
/** Reads a picture in the browser, small, just to place the frame. Nothing is sent anywhere. */
export async function frameFor(file: Blob, legs: boolean): Promise<Box | null> {
  try { const b = await createImageBitmap(file), w = 200, h = Math.max(20, Math.round((w * b.height) / b.width)), c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(b, 0, 0, w, h); b.close(); return findGarment(g.getImageData(0, 0, w, h), legs); } catch { return null; }
}
