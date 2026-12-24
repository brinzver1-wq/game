import type { BodyInput } from '@bodyid/engine/body/solve';
import type { AvatarLook } from '@bodyid/viewer/look-types';
/** Ready-made bodies for people who only want to look around. Invented, not modelled on a real person. */
export const DEMO_BODIES = {
  ida: { name: 'Ida', input: { block: 'female', heightCm: 169, weightKg: 62 }, avatar: { skin: '#cf9b78', hair: '#4b2f1e', hairStyle: 'bun', eyes: '#5b4330' } },
  theo: { name: 'Theo', input: { block: 'male', heightCm: 183, weightKg: 79 }, avatar: { skin: '#744629', hair: '#141110', hairStyle: 'crop', eyes: '#3f2a1c' } },
  mara: { name: 'Mara', input: { block: 'female', heightCm: 164, weightKg: 84 }, avatar: { skin: '#e2b595', hair: '#8c3b1e', hairStyle: 'bob', eyes: '#4f6b52' } },
} as const satisfies Record<string, { name: string; input: BodyInput; avatar: AvatarLook }>;
export type DemoBody = keyof typeof DEMO_BODIES;
