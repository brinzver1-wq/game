import { describe, expect, it } from 'vitest';
import { cutFor, fitReport, misfit, type FitProduct } from '../src/index.ts';
import { JEANS, man, solver, TEE } from './helpers.ts';

describe('size recommendation', () => {
  it('picks the size whose ease matches the design', () => {
    const r = fitReport(TEE, man);
    expect(r.recommended).toBe('M');
    expect(r.basis).toBe('garment');
    expect(r.confidence).toBeGreaterThan(0.4);
    const chest = r.sizes[1].zones.find((z) => z.key === 'chest')!;
    expect(chest).toMatchObject({ garment: 110, body: 100, ease: 10, verdict: 'good' });
  });
  it('moves with the body and with the preference', () => {
    const big = solver.solve({ block: 'male', heightCm: 186, weightKg: 100, measurements: { chest: 112, waist: 100, hips: 108 } });
    const order = TEE.sizes.map((s) => s.label);
    expect(order.indexOf(fitReport(TEE, big).recommended!)).toBeGreaterThan(order.indexOf(fitReport(TEE, man).recommended!));
    expect(order.indexOf(fitReport(TEE, man, 'oversized').recommended!)).toBeGreaterThan(order.indexOf(fitReport(TEE, man, 'slim').recommended!));
  });
  it('is less confident about estimated measurements than about measured ones', () => {
    const guess = solver.solve({ block: 'male', heightCm: 180, weightKg: 80 }), v = guess.measurements;
    const measured = solver.solve({ block: 'male', heightCm: 180, weightKg: 80, measurements: { chest: v.chest.value, waist: v.waist.value, hips: v.hips.value, shoulder: v.shoulder.value } });
    expect(fitReport(TEE, measured).recommended).toBe(fitReport(TEE, guess).recommended);
    expect(fitReport(TEE, measured).confidence).toBeGreaterThan(fitReport(TEE, guess).confidence);
  });
  it('marks trousers that cannot be closed as not wearable', () => {
    const r = fitReport(JEANS, man);
    expect(r.recommended).toBe('32');
    expect(r.sizes[0].wearable).toBe(false);
    expect(r.sizes[0].zones.find((z) => z.key === 'waist')!.verdict).toBe('too-tight');
  });
  it('uses body ranges when garment measurements are missing, and says so', () => {
    const p: FitProduct = { category: 'sweater', fit: 'regular', fabric: 'knit', sizes: [{ label: 'S', body: { chest: [84, 92] } }, { label: 'M', body: { chest: [93, 101] } }, { label: 'L', body: { chest: [102, 110] } }] };
    const r = fitReport(p, man);
    expect(r).toMatchObject({ recommended: 'M', basis: 'body-chart' });
    expect(r.notes.join(' ')).toMatch(/assumption/);
    expect(cutFor(p, p.sizes[1]).assumed).toContain('chest');
  });
  it('tells how far the best size of a product is from fitting', () => {
    const child = { ...TEE, sizes: TEE.sizes.map((s, i) => ({ label: s.label, garment: { chest: 36 + i * 2, length: 50, shoulder: 32, sleeve: 15 } })) };
    expect(misfit(TEE, man)).toBeLessThan(0.5);
    expect(misfit(child, man)).toBeGreaterThan(4);
    expect(misfit({ ...JEANS, sizes: JEANS.sizes.slice(0, 1) }, man)).toBe(Infinity); // cannot be closed
    expect(misfit({ ...TEE, sizes: [{ label: 'One size' }] }, man)).toBe(0); // nothing known, so nothing against it
  });
  it('refuses to guess without any size data or for categories without sizing support', () => {
    expect(fitReport({ ...TEE, sizes: [{ label: 'One size' }] }, man).recommended).toBeNull();
    expect(fitReport({ ...TEE, category: 'bag' }, man).recommended).toBeNull();
  });
});
