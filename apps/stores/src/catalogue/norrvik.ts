/** Norrvik: a fictional shop for quiet essentials. It publishes full garment measurements in centimetres. */
import { grade, LEG, LETTERS, TOP, type Item } from './types.ts';

const ALL = ['spring', 'summer', 'autumn', 'winter'], WARM = ['autumn', 'winter', 'spring'];
export const norrvik: Item[] = [
  {
    id: 'nv-tee-everyday', name: 'Everyday tee', category: 't-shirt', for: 'all', price: 32, fit: 'regular', fabric: 'jersey', formality: 2, styles: ['minimalist', 'casual', 'classic', 'modern'], seasons: ALL,
    blurb: 'A straight tee in dense cotton jersey. The neckline is narrow enough to sit flat under a jacket.', material: '100% organic cotton, 190 g/m²', care: 'Wash at 30°, dry flat',
    colours: [{ name: 'Ecru', hex: '#e8e2d2' }, { name: 'Ink', hex: '#20262f' }, { name: 'Moss', hex: '#646c52' }], sizes: grade(LETTERS, 2, { chest: 52, length: 69, shoulder: 45, sleeve: 21.5 }, TOP), construction: { neck: 'crew', tuckable: true },
  },
  {
    id: 'nv-shirt-poplin', name: 'Poplin shirt', category: 'shirt', for: 'all', price: 79, fit: 'relaxed', fabric: 'poplin', formality: 3.2, styles: ['minimalist', 'smart-casual', 'classic', 'elegant', 'modern'], seasons: ALL,
    blurb: 'Crisp poplin with a soft collar and a single chest pocket. Cut with enough room to layer.', material: '100% cotton poplin', care: 'Wash at 40°, iron damp',
    look: { details: ['placket', 'buttons', 'chest-pocket'] }, construction: { neck: 'collar', tuckable: true },
    colours: [{ name: 'White', hex: '#f3f3ef' }, { name: 'Sky pinstripe', hex: '#dfe7ef', look: { pattern: 'pinstripe', colour2: '#7f9cbd' } }], sizes: grade(LETTERS, 2, { chest: 55, length: 73, shoulder: 45, sleeve: 59.5, bicep: 19, cuff: 12 }, TOP), shot: { size: 'M' },
  },
  {
    id: 'nv-knit-mock', name: 'Merino mock neck', category: 'sweater', for: 'women', price: 98, fit: 'regular', fabric: 'knit', formality: 3, styles: ['minimalist', 'smart-casual', 'elegant', 'classic'], seasons: WARM,
    blurb: 'Fine merino with a low mock neck and ribbed edges. Thin enough to tuck in.', material: '100% merino wool', care: 'Hand wash cold', construction: { neck: 'mock', ribHem: 5, ribCuff: 5, tuckable: true },
    colours: [{ name: 'Oat', hex: '#d5c5a9' }, { name: 'Charcoal', hex: '#3b3e42' }, { name: 'Rust', hex: '#8c4a2f' }], sizes: grade(LETTERS.slice(0, 5), 2, { chest: 50, length: 59, shoulder: 42.5, sleeve: 57, bicep: 17, cuff: 9.5 }, TOP),
  },
  {
    id: 'nv-trouser-wide', name: 'Wide pleat trouser', category: 'trousers', for: 'women', price: 129, fit: 'relaxed', fabric: 'wool', formality: 3.4, styles: ['minimalist', 'smart-casual', 'elegant', 'modern', 'classic'], seasons: WARM,
    blurb: 'High rise, pressed crease and a full leg that falls straight from the hip.', material: '98% wool, 2% elastane', care: 'Dry clean', look: { details: ['crease', 'slant-pockets', 'back-welts'] },
    colours: [{ name: 'Stone', hex: '#b7aa92' }, { name: 'Black', hex: '#1d1d1f' }], sizes: grade(['34', '36', '38', '40', '42', '44'], 2, { waist: 37, hip: 51, rise: 31, inseam: 79, thigh: 34, knee: 29, hem: 27 }, LEG), stretchPct: 3, shot: { tall: 186 },
  },
  {
    id: 'nv-chino-taper', name: 'Tapered chino', category: 'trousers', for: 'men', price: 89, fit: 'regular', fabric: 'twill', formality: 2.8, styles: ['minimalist', 'smart-casual', 'casual', 'classic'], seasons: ALL,
    blurb: 'Mid rise with an easy thigh and a clean taper below the knee.', material: '97% cotton, 3% elastane', care: 'Wash at 30°', look: { details: ['slant-pockets', 'back-welts'] }, stretchPct: 3,
    colours: [{ name: 'Sand', hex: '#c0aa84' }, { name: 'Navy', hex: '#262e40' }, { name: 'Olive', hex: '#565842' }], sizes: grade(['46', '48', '50', '52', '54', '56'], 2, { waist: 43, hip: 53, rise: 28, inseam: 81, thigh: 31.5, knee: 22, hem: 18.5 }, LEG),
  },
  {
    id: 'nv-jean-straight', name: 'Straight jean', category: 'jeans', for: 'all', price: 99, fit: 'regular', fabric: 'denim', formality: 2.2, styles: ['minimalist', 'casual', 'classic', 'modern'], seasons: ALL,
    blurb: 'Rigid 13 oz denim with a straight leg. It softens after a few weeks of wear.', material: '100% cotton denim', care: 'Wash rarely, inside out', look: { details: ['jeans'], thread: '#b98a4a' }, stretchPct: 1.5,
    colours: [{ name: 'Mid blue', hex: '#47648a' }, { name: 'Raw indigo', hex: '#27314a' }], sizes: grade(['26', '28', '30', '32', '34', '36'], 2, { waist: 40, hip: 52, rise: 28, inseam: 80, thigh: 31, knee: 23, hem: 20.5 }, LEG),
  },
  {
    id: 'nv-skirt-satin', name: 'Bias satin skirt', category: 'skirt', for: 'women', price: 85, fit: 'regular', fabric: 'satin', formality: 3.6, styles: ['elegant', 'minimalist', 'smart-casual', 'modern'], seasons: ALL,
    blurb: 'Cut on the bias so it moves with you. Sits high on the waist and ends at mid calf.', material: '100% viscose satin', care: 'Hand wash cold', stretchPct: 3,
    colours: [{ name: 'Champagne', hex: '#d3bf9d' }, { name: 'Ink', hex: '#22262e' }], sizes: grade(['34', '36', '38', '40', '42'], 2, { waist: 36.5, hip: 51, length: 74, hem: 68 }, { ...LEG, hem: 3 }),
  },
  {
    id: 'nv-dress-column', name: 'V-neck column dress', category: 'dress', for: 'women', price: 139, fit: 'regular', fabric: 'heavyJersey', formality: 3.7, styles: ['elegant', 'minimalist', 'modern', 'smart-casual'], seasons: ALL,
    blurb: 'A long line in heavy jersey with a V neck and a short sleeve.', material: '94% viscose, 6% elastane', care: 'Wash at 30°, dry flat', construction: { neck: 'v' }, stretchPct: 12,
    colours: [{ name: 'Bottle green', hex: '#25453a' }, { name: 'Black', hex: '#1c1c1e' }], sizes: grade(LETTERS.slice(0, 5), 2, { chest: 48, waist: 41, length: 114, shoulder: 38, sleeve: 19, hem: 66 }, TOP),
  },
  {
    id: 'nv-coat-wool', name: 'Wool overcoat', category: 'coat', for: 'all', price: 289, fit: 'relaxed', fabric: 'wool', formality: 3.6, styles: ['minimalist', 'elegant', 'classic', 'smart-casual', 'modern'], seasons: ['autumn', 'winter'],
    blurb: 'A straight coat in double-faced wool. Room for a jumper underneath, clean without one.', material: '80% wool, 20% polyamide', care: 'Dry clean', look: { details: ['buttons', 'flap-pockets'] }, construction: { neck: 'collar', open: true },
    colours: [{ name: 'Camel', hex: '#b48a5a' }, { name: 'Charcoal', hex: '#3d4044' }], sizes: grade(LETTERS, 2, { chest: 60, length: 104, shoulder: 47, sleeve: 59.5, bicep: 23, cuff: 15 }, TOP),
  },
  {
    id: 'nv-jacket-field', name: 'Field jacket', category: 'jacket', for: 'men', price: 169, fit: 'regular', fabric: 'twill', formality: 2.3, styles: ['casual', 'classic', 'minimalist', 'modern'], seasons: ['spring', 'autumn'],
    blurb: 'Four pockets, stand collar, dry waxed cotton. Better with age.', material: '100% waxed cotton', care: 'Wipe clean', look: { details: ['zip', 'flap-pockets', 'chest-flaps'] }, construction: { neck: 'stand', open: true },
    colours: [{ name: 'Olive', hex: '#5a5b45' }, { name: 'Tobacco', hex: '#7b5a3a' }], sizes: grade(LETTERS, 2, { chest: 57, length: 72, shoulder: 46.5, sleeve: 60.5, bicep: 21.5, cuff: 13 }, TOP),
  },
  {
    id: 'nv-loafer', name: 'Penny loafer', category: 'shoes', for: 'all', price: 159, fabric: 'leather', formality: 3.6, styles: ['smart-casual', 'elegant', 'classic', 'minimalist', 'modern'], seasons: ALL,
    blurb: 'Polished calf with a slim leather sole.', material: 'Calf leather', care: 'Polish and use shoe trees', construction: { shoe: { style: 'loafer' } },
    colours: [{ name: 'Oxblood', hex: '#4d2222', shoe: { upper: '#4d2222', sole: '#2a211c', leather: true } }, { name: 'Black', hex: '#1b1b1d', shoe: { upper: '#1b1b1d', sole: '#151516', leather: true } }], sizes: ['36', '37', '38', '39', '40', '41', '42', '43', '44', '45'].map((label) => ({ label })),
  },
  {
    id: 'nv-sneaker-court', name: 'Court sneaker', category: 'shoes', for: 'all', price: 119, fabric: 'leather', formality: 2.2, styles: ['minimalist', 'casual', 'modern', 'smart-casual', 'classic'], seasons: ALL,
    blurb: 'A plain leather court shoe on a stitched cupsole.', material: 'Leather upper, rubber sole', care: 'Wipe clean', construction: { shoe: { style: 'sneaker' } },
    colours: [{ name: 'White', hex: '#f1efe8', shoe: { upper: '#f1efe8', sole: '#ebe8df', laces: '#ffffff', leather: true } }, { name: 'Navy', hex: '#2a3244', shoe: { upper: '#2a3244', sole: '#efece4', laces: '#2a3244', leather: true } }], sizes: ['36', '37', '38', '39', '40', '41', '42', '43', '44', '45'].map((label) => ({ label })),
  },
  {
    id: 'nv-tote', name: 'Leather tote', category: 'bag', for: 'all', price: 149, fabric: 'leather', formality: 3, styles: ['minimalist', 'smart-casual', 'classic', 'elegant', 'modern', 'casual'], seasons: ALL,
    blurb: 'Unlined vegetable-tanned leather. Fits a 14 inch laptop.', material: 'Vegetable-tanned leather', care: 'Condition twice a year', colours: [{ name: 'Tan', hex: '#a8713f' }, { name: 'Black', hex: '#222223' }], sizes: [{ label: 'One size' }],
  },
];
