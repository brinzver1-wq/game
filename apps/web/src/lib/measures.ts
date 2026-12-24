import type { MeasureKey } from '@bodyid/engine/body/measure';
/** Names, instructions and accepted ranges (cm) of every body measurement. Used by the forms and by the server. */
export const MEASURE: Record<MeasureKey, { label: string; how: string; range: [number, number] }> = {
  chest: { label: 'Chest', how: 'Around the fullest part, tape level, arms relaxed.', range: [60, 180] },
  waist: { label: 'Waist', how: 'Around the narrowest part, usually just above the navel. Breathe out normally.', range: [45, 180] },
  hips: { label: 'Hips', how: 'Around the widest part of your bottom, feet together.', range: [60, 190] },
  inseam: { label: 'Inside leg', how: 'From the crotch to the floor without shoes. Hold a book between your legs and measure from its top edge.', range: [55, 108] },
  shoulder: { label: 'Shoulders', how: 'Across the back, from the bone at the end of one shoulder to the other.', range: [28, 65] },
  armLength: { label: 'Arm', how: 'From the end of the shoulder to the wrist bone, arm slightly bent.', range: [42, 82] },
  upperArm: { label: 'Upper arm', how: 'Around the thickest part, arm relaxed.', range: [17, 65] },
  neck: { label: 'Neck', how: 'Around the base, where a shirt collar sits.', range: [25, 60] },
  thigh: { label: 'Thigh', how: 'Around the thickest part, just below the crotch.', range: [35, 100] },
  calf: { label: 'Calf', how: 'Around the thickest part.', range: [22, 65] },
  underbust: { label: 'Under the bust', how: 'Around the ribs, directly under the bust.', range: [55, 160] },
  highHip: { label: 'High hip', how: 'Around the hip bones, about 10 cm below the waist.', range: [55, 185] },
};
export const MAIN: MeasureKey[] = ['chest', 'waist', 'hips', 'inseam'];
export const MORE: MeasureKey[] = ['shoulder', 'armLength', 'upperArm', 'neck', 'thigh', 'calf', 'underbust', 'highHip'];

export type Units = 'metric' | 'imperial';
const round = (v: number, to: number) => Math.round(v / to) * to;
export const length = (cm: number, u: Units) => (u === 'metric' ? `${Math.round(cm * 10) / 10} cm` : `${Math.round((cm / 2.54) * 4) / 4} in`);
export const tall = (cm: number, u: Units) => { if (u === 'metric') return `${Math.round(cm)} cm`; const i = Math.round(cm / 2.54); return `${Math.floor(i / 12)} ft ${i % 12} in`; };
export const weight = (kg: number, u: Units) => (u === 'metric' ? `${Math.round(kg)} kg` : `${Math.round(kg * 2.20462)} lb`);
export const toUnit = (cm: number, u: Units) => (u === 'metric' ? round(cm, 0.1) : round(cm / 2.54, 0.01));
export const fromUnit = (v: number, u: Units) => (u === 'metric' ? v : Math.round(v * 25.4) / 10);

export const SKIN_NAMES = ['Very light', 'Light', 'Light medium', 'Medium', 'Medium dark', 'Dark', 'Very dark', 'Deepest'];
export const HAIR_NAMES = ['Black', 'Dark brown', 'Brown', 'Light brown', 'Dark blonde', 'Blonde', 'Red', 'Grey'];
export const EYES = [{ name: 'Brown', hex: '#5b4330' }, { name: 'Dark brown', hex: '#3f2a1c' }, { name: 'Hazel', hex: '#7a6a3c' }, { name: 'Green', hex: '#4f6b52' }, { name: 'Blue', hex: '#5f7f97' }, { name: 'Grey', hex: '#7b8386' }];
export const FIT_LABEL = { 'as-designed': 'As designed', slim: 'Closer', regular: 'Regular', relaxed: 'Relaxed', oversized: 'Oversized' } as const;
