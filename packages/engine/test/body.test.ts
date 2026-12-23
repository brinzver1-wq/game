import { describe, expect, it } from 'vitest';
import { asset, solver, woman } from './helpers.ts';
import { MEASURES, measureBody } from '../src/index.ts';

describe('body solver', () => {
  it('reproduces the height exactly and given measurements within a centimetre', () => {
    const given = { chest: 96, waist: 78, hips: 101, inseam: 79 };
    const s = solver.solve({ block: 'female', heightCm: 171, weightKg: 66, measurements: given });
    const mesh = solver.mesh(s.shape), m = measureBody(mesh);
    expect(mesh.height).toBeCloseTo(171, 1);
    for (const [k, v] of Object.entries(given)) expect(Math.abs(m[k as keyof typeof m] - v), k).toBeLessThan(1);
    expect(s.warnings).toEqual([]);
  });
  it('never presents an estimate as a measurement', () => {
    expect(woman.measurements.chest.source).toBe('estimated');
    expect(woman.measurements.chest.plusMinus).toBeGreaterThan(2);
    const s = solver.solve({ block: 'female', heightCm: 168, measurements: { waist: 70 } });
    expect(s.measurements.waist).toMatchObject({ source: 'given' });
    expect(s.weightKg.source).toBe('estimated');
    for (const k of MEASURES) expect(Number.isFinite(s.measurements[k].value)).toBe(true);
  });
  it('gives heavier people larger bodies at the same height', () => {
    const at = (kg: number) => solver.solve({ block: 'male', heightCm: 180, weightKg: kg }).measurements;
    const [a, b, c] = [65, 80, 100].map(at);
    for (const k of ['chest', 'waist', 'hips', 'thigh'] as const) { expect(b[k].value).toBeGreaterThan(a[k].value); expect(c[k].value).toBeGreaterThan(b[k].value); }
  });
  it('warns when measurements contradict each other instead of silently bending the body', () => {
    const s = solver.solve({ block: 'male', heightCm: 175, measurements: { chest: 135, waist: 58, hips: 92 } });
    expect(s.maxErrorCm).toBeGreaterThan(2);
    expect(s.warnings.length).toBeGreaterThan(0);
  });
  it('is deterministic, so a saved profile always gives the same body', () => {
    const again = solver.solve({ block: 'female', heightCm: 168, weightKg: 60 });
    expect(again.shape).toEqual(woman.shape);
    expect(asset.verts).toBe(13380);
  });
});
