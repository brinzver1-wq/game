/** Avatar appearance. No three.js import, so the server can use it too. */
export const HAIR_STYLES = ['shaved', 'crop', 'short', 'curly', 'bob', 'long', 'bun'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];
export const HAIR_LABEL: Record<HairStyle, string> = { shaved: 'Shaved', crop: 'Crop', short: 'Short', curly: 'Curly', bob: 'Bob', long: 'Long', bun: 'Bun' };
export interface AvatarLook { skin: string; hair: string; hairStyle: HairStyle; eyes: string }
export const DEFAULT_LOOK: AvatarLook = { skin: '#c68f6d', hair: '#2b1d16', hairStyle: 'short', eyes: '#5b4330' };
export const SKIN_TONES = ['#f0cfb8', '#e2b595', '#cf9b78', '#b57e5b', '#96603f', '#744629', '#54311f', '#3a2218'];
export const HAIR_COLOURS = ['#141110', '#2b1d16', '#4b2f1e', '#7a5232', '#b58a55', '#d9bd88', '#8c3b1e', '#8e8b87'];
export const EYE_COLOURS = ['#3f2a1c', '#5b4330', '#7a6a3a', '#4f6b52', '#4a6c8c', '#6f7d86'];
