import { readFileSync } from 'node:fs';
import { BodySolver, parseBodyAsset, type FitProduct } from '../src/index.ts';

export const asset = parseBodyAsset(readFileSync(new URL('../assets/body.bin', import.meta.url)));
export const solver = new BodySolver(asset);
export const man = solver.solve({ block: 'male', heightCm: 182, weightKg: 78, measurements: { chest: 100, waist: 84, hips: 99 } });
export const woman = solver.solve({ block: 'female', heightCm: 168, weightKg: 60 });

export const TEE: FitProduct = {
  category: 't-shirt', fit: 'regular', fabric: 'jersey', stretchPct: 6,
  sizes: [['S', 50, 69, 44], ['M', 55, 71, 47], ['L', 60, 73, 50], ['XL', 65, 75, 53]].map(([label, chest, length, shoulder]) => ({ label: label as string, garment: { chest: chest as number, length: length as number, shoulder: shoulder as number, sleeve: 21 } })),
};
export const JEANS: FitProduct = {
  category: 'jeans', fit: 'regular', fabric: 'denim', stretchPct: 1,
  sizes: [30, 32, 34, 36].map((w, i) => ({ label: String(w), garment: { waist: 39.5 + i * 2.5, hip: 50.5 + i * 2.5, rise: 27 + i * 0.5, inseam: 81, thigh: 30 + i * 1.3, hem: 19 + i * 0.5 } })),
};
