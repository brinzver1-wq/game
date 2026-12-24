/** Kiosk 66: a fictional streetwear shop. It only says which body each size is made for, like many shops do. */
import type { Item, Size } from './types.ts';

const ALL = ['spring', 'summer', 'autumn', 'winter'], COLD = ['autumn', 'winter'];
const tops: Size[] = [['S', 84, 92], ['M', 92, 100], ['L', 100, 108], ['XL', 108, 118]].map(([label, a, b]) => ({ label: label as string, body: { chest: [a as number, b as number] } }));
const legs: Size[] = [['S', 70, 78, 88, 95], ['M', 78, 86, 95, 102], ['L', 86, 95, 102, 109], ['XL', 95, 105, 109, 117]].map(([label, a, b, c, d]) => ({ label: label as string, body: { waist: [a as number, b as number], hips: [c as number, d as number] } }));
const feet: Size[] = ['37', '38', '39', '40', '41', '42', '43', '44', '45', '46'].map((label) => ({ label }));
export const kiosk: Item[] = [
  {
    id: 'k66-hoodie-corner', name: 'Corner hoodie', category: 'hoodie', for: 'all', price: 89, fit: 'oversized', fabric: 'fleece', formality: 1.6, styles: ['streetwear', 'oversized', 'casual', 'sport'], seasons: ['autumn', 'winter', 'spring'],
    blurb: 'Boxy, heavy, brushed inside. The hood stands up by itself.', material: '80% cotton, 20% polyester, 450 g/m²', care: 'Cold wash, no dryer', look: { details: ['kangaroo', 'drawstring'] }, construction: { neck: 'hood', ribHem: 6, ribCuff: 6 },
    colours: [{ name: 'Ash', hex: '#a6a6a3', look: { pattern: 'melange', colour2: '#7f7f7d' } }, { name: 'Tomato', hex: '#c5402b' }, { name: 'Black', hex: '#1c1c1d' }], sizes: tops,
  },
  {
    id: 'k66-tee-shutter', name: 'Shutter tee', category: 't-shirt', for: 'all', price: 42, fit: 'oversized', fabric: 'heavyJersey', formality: 1.7, styles: ['streetwear', 'oversized', 'casual'], seasons: ALL,
    blurb: 'Heavy tee, dropped shoulder, opening hours on the chest.', material: '100% cotton, 260 g/m²', care: 'Cold wash inside out', construction: { neck: 'crew' },
    colours: [{ name: 'White', hex: '#efeeea', look: { print: { text: 'KIOSK 66', colour: '#d63a20', size: 5.4, place: 'centre' } } }, { name: 'Black', hex: '#1b1b1c', look: { print: { text: 'KIOSK 66', colour: '#efeeea', size: 5.4, place: 'centre' } } }], sizes: tops,
  },
  {
    id: 'k66-bomber-night', name: 'Night bus bomber', category: 'jacket', for: 'all', price: 139, fit: 'relaxed', fabric: 'nylon', formality: 2, styles: ['streetwear', 'casual', 'modern', 'oversized'], seasons: ['autumn', 'spring', 'winter'],
    blurb: 'Matte nylon, big ribs, a zip that will outlive you.', material: '100% recycled nylon', care: 'Cold wash', look: { details: ['zip', 'welt-pockets'] }, construction: { neck: 'stand', open: true, ribHem: 6, ribCuff: 6 },
    colours: [{ name: 'Olive', hex: '#4e573f', look: { trim: '#3f4733' } }, { name: 'Black', hex: '#202022' }], sizes: tops,
  },
  {
    id: 'k66-puffer-block', name: 'Block puffer', category: 'jacket', for: 'all', price: 189, fit: 'oversized', fabric: 'puffer', formality: 1.7, styles: ['streetwear', 'oversized', 'sport', 'modern'], seasons: ['winter'],
    blurb: 'Short, square and warm down to minus fifteen.', material: 'Recycled shell and filling', care: 'Cold wash, tumble low', look: { details: ['zip', 'quilted'] }, construction: { neck: 'stand', open: true, ribHem: 4, ribCuff: 4 },
    colours: [{ name: 'Cobalt', hex: '#2f4f9e' }, { name: 'Bone', hex: '#d8d2c2' }], sizes: tops,
  },
  {
    id: 'k66-shirt-check', name: 'Check overshirt', category: 'shirt', for: 'all', price: 79, fit: 'oversized', fabric: 'twill', formality: 2, styles: ['streetwear', 'casual', 'oversized', 'classic'], seasons: ['autumn', 'winter', 'spring'],
    blurb: 'Brushed twill check. Shirt on Monday, jacket on Sunday.', material: '100% cotton twill', care: 'Cold wash', look: { details: ['placket', 'buttons', 'chest-pocket'] }, construction: { neck: 'collar' },
    colours: [{ name: 'Red check', hex: '#9c2f2a', look: { pattern: 'check', colour2: '#26221f' } }, { name: 'Green check', hex: '#4a5b45', look: { pattern: 'check', colour2: '#e2dccb' } }], sizes: tops,
  },
  {
    id: 'k66-cargo-bay', name: 'Loading bay cargo', category: 'trousers', for: 'all', price: 99, fit: 'relaxed', fabric: 'twill', formality: 1.8, styles: ['streetwear', 'casual', 'oversized', 'modern'], seasons: ALL,
    blurb: 'Room in the leg, two big pockets, no nonsense.', material: '100% cotton twill', care: 'Cold wash', look: { details: ['slant-pockets', 'patch-pockets'] },
    colours: [{ name: 'Khaki', hex: '#7d765c' }, { name: 'Black', hex: '#212122' }], sizes: legs,
  },
  {
    id: 'k66-jogger-slow', name: 'Slow lane jogger', category: 'trousers', for: 'all', price: 69, fit: 'relaxed', fabric: 'fleece', formality: 1.3, styles: ['streetwear', 'sport', 'casual', 'oversized'], seasons: ['autumn', 'winter', 'spring'],
    blurb: 'Matches the hoodie. Made for the sofa, seen everywhere.', material: '80% cotton, 20% polyester', care: 'Cold wash, no dryer', look: { details: ['slant-pockets', 'drawstring'] }, construction: { elastic: true, ribCuff: 6 },
    colours: [{ name: 'Ash', hex: '#a6a6a3', look: { pattern: 'melange', colour2: '#7f7f7d' } }, { name: 'Black', hex: '#1c1c1d' }], sizes: legs,
  },
  {
    id: 'k66-jean-baggy', name: 'Baggy jean', category: 'jeans', for: 'all', price: 95, fit: 'oversized', fabric: 'denim', formality: 1.8, styles: ['streetwear', 'oversized', 'casual', 'modern'], seasons: ALL,
    blurb: 'Loose from hip to hem. Breaks over the shoe.', material: '100% cotton denim', care: 'Cold wash', look: { details: ['jeans'], thread: '#c9a063' },
    colours: [{ name: 'Light wash', hex: '#8ca5c0' }, { name: 'Washed black', hex: '#333437' }], sizes: legs,
  },
  {
    id: 'k66-short-court', name: 'Half court short', category: 'shorts', for: 'all', price: 49, fit: 'relaxed', fabric: 'nylon', formality: 1.2, styles: ['sport', 'streetwear', 'casual'], seasons: ['spring', 'summer'],
    blurb: 'Above the knee, side pockets, dries fast.', material: '100% recycled nylon', care: 'Cold wash', look: { details: ['slant-pockets'] }, construction: { elastic: true },
    colours: [{ name: 'Tomato', hex: '#c5402b' }, { name: 'Navy', hex: '#27324a' }], sizes: legs,
  },
  {
    id: 'k66-runner-66', name: 'Runner 66', category: 'shoes', for: 'all', price: 129, fabric: 'nylon', formality: 1.6, styles: ['streetwear', 'sport', 'casual', 'oversized', 'modern'], seasons: ALL,
    blurb: 'A late nineties runner with a thick, soft sole.', material: 'Mesh and suede', care: 'Brush clean', construction: { shoe: { style: 'runner' } },
    colours: [{ name: 'Silver', hex: '#c9cbcc', shoe: { upper: '#c9cbcc', sole: '#f1efe9', laces: '#d63a20' } }, { name: 'Black', hex: '#232325', shoe: { upper: '#232325', sole: '#e9e6df', laces: '#232325' } }], sizes: feet,
  },
  {
    id: 'k66-boot-kerb', name: 'Kerb boot', category: 'shoes', for: 'all', price: 169, fabric: 'leather', formality: 2.4, styles: ['streetwear', 'casual', 'modern', 'classic'], seasons: COLD,
    blurb: 'Ankle high, grippy, ready for slush.', material: 'Waxed leather', care: 'Wax before winter', construction: { shoe: { style: 'boot' } },
    colours: [{ name: 'Black', hex: '#1e1e1f', shoe: { upper: '#1e1e1f', sole: '#141415', leather: true } }, { name: 'Tan', hex: '#96653a', shoe: { upper: '#96653a', sole: '#2a211b', leather: true } }], sizes: feet,
  },
  {
    id: 'k66-beanie', name: 'First shift beanie', category: 'hat', for: 'all', price: 25, fabric: 'rib', formality: 1.6, styles: ['streetwear', 'casual', 'sport', 'oversized'], seasons: COLD,
    blurb: 'Ribbed, short, one size.', material: '50% wool, 50% acrylic', care: 'Hand wash', colours: [{ name: 'Tomato', hex: '#c5402b' }, { name: 'Ash', hex: '#8d8d8b' }], sizes: [{ label: 'One size' }],
  },
];
