import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { readTransport, shuffleBody } from '../src/body/transport.ts';

test('the body model survives the trip to the browser bit by bit, at a third of the size', async () => {
  const raw = readFileSync(new URL('../assets/body.bin', import.meta.url)), before = Buffer.from(raw), zipped = gzipSync(shuffleBody(raw), { level: 9 }), t = performance.now();
  const back = await readTransport(zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.length) as ArrayBuffer), ms = performance.now() - t;
  expect(Buffer.compare(Buffer.from(back), Buffer.from(raw))).toBe(0); expect(Buffer.compare(raw, before)).toBe(0); console.log(`${raw.length} -> ${zipped.length} bytes, unpacked in ${ms.toFixed(0)} ms`);
  expect(zipped.length).toBeLessThan(raw.length * 0.36);
});
