import { describe, expect, test } from 'vitest';
import { findGarment } from '../src/lib/find-garment.ts';

/** Draws rectangles on a plain background: [x0, y0, x1, y1, grey]. */
function picture(shapes: number[][], bg = 240, w = 200, h = 250) {
  const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) data.set([bg, bg, bg, 255], i * 4);
  for (const [a, b, c, d, v] of shapes) for (let y = b; y < d; y++) for (let x = a; x < c; x++) data.set([v, v, v, 255], (y * w + x) * 4);
  return { data, width: w, height: h };
}
const near = (box: number[] | null, want: number[]) => { expect(box).not.toBeNull(); box!.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThan(0.03)); };
describe('placing the frame on a product picture', () => {
  test('finds the body of a T-shirt and leaves out the sleeves', () => near(findGarment(picture([[60, 30, 140, 220, 40], [20, 40, 180, 90, 40]])), [0.3, 0.12, 0.7, 0.88]));
  test('long sleeves hanging next to the body are left out', () => near(findGarment(picture([[60, 30, 140, 220, 40], [25, 35, 175, 60, 40], [25, 60, 48, 200, 40], [152, 60, 175, 200, 40]])), [0.3, 0.12, 0.7, 0.88]));
  test('pale stripes in the background colour do not break it', () => near(findGarment(picture([[60, 30, 140, 220, 40], ...Array.from({ length: 9 }, (_, i) => [60, 40 + i * 20, 140, 48 + i * 20, 240])])), [0.3, 0.12, 0.7, 0.88]));
  test('trousers use their full width', () => near(findGarment(picture([[60, 20, 140, 90, 30], [55, 90, 95, 235, 30], [105, 90, 145, 235, 30]]), true), [0.275, 0.08, 0.725, 0.94]));
  test('gives up when nothing stands out', () => { expect(findGarment(picture([]))).toBeNull(); expect(findGarment(picture([[0, 6, 200, 244, 90]]))).toBeNull(); });
});
