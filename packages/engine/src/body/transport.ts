/**
 * Lossless transport format of the body model. Neighbouring numbers in it are similar, so storing differences, and all
 * low bytes before all high bytes, lets gzip shrink the file to about a third. Size and layout stay the same.
 */
interface Part { at: number; n: number; comps: number; kind: 'u16' | 'i16' | 'f32' }
interface Meta {
  verts: number; base: number; jointCount: number; jointBase: number;
  tris: { at: number; n: number }; render: { n: number; vert: number; uv: number; tri: number };
  morphs: { n: number; idx: number; d: number; joints: number }[];
}
const MAGIC = 'BIDT';
function parts(m: Meta): Part[] {
  return [
    { at: m.base, n: m.verts, comps: 3, kind: 'f32' }, { at: m.tris.at, n: m.tris.n, comps: 3, kind: 'u16' }, { at: m.render.vert, n: m.render.n, comps: 1, kind: 'u16' }, { at: m.render.uv, n: m.render.n, comps: 2, kind: 'f32' },
    { at: m.render.tri, n: m.tris.n, comps: 3, kind: 'u16' },
    ...m.morphs.flatMap((q): Part[] => [{ at: q.idx, n: q.n, comps: 1, kind: 'u16' }, { at: q.d, n: q.n, comps: 3, kind: 'i16' }]),
  ];
}
function convert(bytes: Uint8Array, start: number, p: Part, pack: boolean) {
  const size = p.kind === 'f32' ? 4 : 2, len = p.n * p.comps * size, from = bytes.slice(start + p.at, start + p.at + len), to = bytes.subarray(start + p.at, start + p.at + len), count = p.n * p.comps;
  if (p.kind === 'f32') { for (let c = 0, q = 0; c < p.comps; c++) for (let i = 0; i < p.n; i++, q++) for (let b = 0; b < 4; b++) { const flat = (i * p.comps + c) * 4 + b, plane = b * count + q; if (pack) to[plane] = from[flat]; else to[flat] = from[plane]; } return; }
  for (let c = 0, q = 0; c < p.comps; c++) {
    let last = 0;
    for (let i = 0; i < p.n; i++, q++) {
      const flat = (i * p.comps + c) * 2;
      if (pack) { const v = from[flat] | (from[flat + 1] << 8), d = ((v - last) << 16) >> 16, z = ((d << 1) ^ (d >> 31)) & 65535; last = v; to[q] = z & 255; to[count + q] = z >> 8; }
      else { const z = from[q] | (from[count + q] << 8), v = (last + ((z >>> 1) ^ -(z & 1))) & 65535; last = v; to[flat] = v & 255; to[flat + 1] = v >> 8; }
    }
  }
}
function run(input: Uint8Array, pack: boolean): Uint8Array {
  // A real copy: `slice` on Node's Buffer would only be a second view of the same memory.
  const bytes = new Uint8Array(input), json = new DataView(bytes.buffer).getUint32(4, true), meta = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + json))) as Meta;
  for (const p of parts(meta)) convert(bytes, 8 + json, p, pack);
  bytes.set(new TextEncoder().encode(pack ? MAGIC : 'BID1'), 0); return bytes;
}
export const shuffleBody = (asset: Uint8Array): Uint8Array => run(asset, true);
/** Browser side: unzips and restores the original bytes. */
export async function readTransport(zipped: ArrayBuffer): Promise<Uint8Array> {
  const plain = new Uint8Array(await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  if (String.fromCharCode(...plain.subarray(0, 4)) !== MAGIC) throw new Error('Unknown body transport'); return run(plain, false);
}
