import * as THREE from 'three';
import { decodeHidden, PADDING, readGlb, smoothNormals, type FabricName, type GarmentExtras, type GarmentLook, type LookExtras } from '@bodyid/engine';
import { paintAtlas, QUILT } from './atlas.ts';
import { NECK } from './avatar.ts';
import { garmentMaterial, type GarmentMaterial, type ViewMode } from './fabric.ts';
import type { Cloth } from './hair.ts';

export interface WornItem { id: string; look: GarmentLook; fabric: FabricName; /** Trousers, shorts, skirts and dresses: the legs belong to this piece. */ legs?: boolean; shoe?: { upper: string; sole?: string; laces?: string; leather?: boolean } }

/** Highest point of the front at every centimetre from the middle: the V of a V-neck, the curve of a round one. */
function necklineOf(m: { pos: Float32Array; fit?: Uint8Array }, front: number): number[] {
  const y = new Array<number>(NECK).fill(-Infinity);
  for (let i = 0; i < m.pos.length / 3; i++) if (m.fit![i * 4 + 2] === front) { const x = Math.abs(m.pos[i * 3]); for (let k = Math.max(0, Math.ceil(x - 0.9)); k <= Math.min(NECK - 1, x + 0.9); k++) y[k] = Math.max(y[k], m.pos[i * 3 + 1]); }
  return y;
}

/** The clothes of one finished try-on, built from the GLB the server returns plus the look of each product. */
export class LookView {
  readonly group = new THREE.Group();
  sole = 0;
  /** One of the pieces is made for the legs. */
  legs = false;
  /** Height of the front neckline at every centimetre from the middle. Null when nothing closes over the chest. */
  neckline: number[] | null = null;
  hidden: Uint8Array | undefined;
  /** Everything long hair can fall on. */
  readonly cloth: Cloth[] = [];
  private readonly mats: GarmentMaterial[] = [];
  private readonly trash: { dispose(): void }[] = [];
  static async load(file: ArrayBuffer, items: WornItem[], verts: number, o: { resolution?: number; anisotropy?: number } = {}): Promise<LookView> {
    const v = new LookView(), { meshes, extras } = readGlb(file), e = extras as unknown as LookExtras, size = o.resolution ?? 1536;
    v.sole = e.sole; v.hidden = decodeHidden(e.hidden, verts); v.legs = items.some((i) => i.legs);
    for (const m of meshes) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3)); g.setIndex(new THREE.BufferAttribute(m.index, 1)); v.trash.push(g);
      if (m.name.startsWith('shoes:')) {
        const part = m.name.slice(6), shoe = items.find((i) => i.shoe)?.shoe ?? { upper: '#e9e6df' }, col = part === 'upper' || part === 'accent' ? shoe.upper : part === 'sole' ? shoe.sole ?? '#f3f1ea' : shoe.laces ?? '#ffffff', skin = part === 'upper' || part === 'accent';
        const mat = new THREE.MeshPhysicalMaterial({ color: col, roughness: skin ? (shoe.leather ? 0.38 : 0.7) : 0.75, clearcoat: skin && shoe.leather ? 0.3 : 0, clearcoatRoughness: 0.4, side: THREE.DoubleSide }); v.trash.push(mat);
        const mesh = new THREE.Mesh(g, mat); mesh.castShadow = mesh.receiveShadow = true; v.group.add(mesh); continue;
      }
      const item = items.find((i) => i.id === m.name); if (!item) continue;
      const { panels } = m.extras as unknown as GarmentExtras, n = m.pos.length / 3, closed = panels.findIndex((p) => p.name === 'front' && p.edges.some((e) => e.seam === 'shL')); // a front with shoulder seams, so not a skirt
      if (closed >= 0) v.neckline = necklineOf(m, closed);
      if (item.look.details?.includes('quilted')) {
        // Padding: every chamber between two seams bulges outwards. Where panels are sewn together, both sides take the lower height, or a slit would open.
        const P = m.pos, N = m.normal, puffed = new Float32Array(P), low = new Map<string, number>(), at = (i: number) => `${P[i * 3]},${P[i * 3 + 1]},${P[i * 3 + 2]}`;
        for (let i = 0; i < n; i++) { const pn = panels[m.fit![i * 4 + 2]], soft = pn.part === 'main' && !/leaf|stand/.test(pn.name), h = soft ? PADDING * Math.abs(Math.sin((m.uv![i * 2 + 1] / QUILT) * Math.PI)) ** 0.6 : 0.5; low.set(at(i), Math.min(low.get(at(i)) ?? Infinity, h)); }
        for (let i = 0; i < n; i++) { const h = low.get(at(i))!; for (let e = 0; e < 3; e++) puffed[i * 3 + e] += N[i * 3 + e] * h; }
        P.set(puffed); m.normal.set(smoothNormals(P, m.index)); (g.attributes.position as THREE.BufferAttribute).needsUpdate = (g.attributes.normal as THREE.BufferAttribute).needsUpdate = true;
      }
      const hood = panels.find((p) => p.name === 'hood'); v.cloth.push({ pos: m.pos, top: m.pos.reduce((a, y, i) => (i % 3 === 1 && y > a ? y : a), 0), hood: hood ? [hood.from, hood.to] : null });
      const photo = item.look.photo ? await new THREE.ImageLoader().setCrossOrigin('anonymous').loadAsync(item.look.photo.url).catch(() => undefined) : undefined;
      const a = paintAtlas(panels, item.look, size, photo), uv = new Float32Array(n * 2), fit = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { const [x, y] = a.map(m.fit![i * 4 + 2], m.uv![i * 2], m.uv![i * 2 + 1]); uv[i * 2] = x; uv[i * 2 + 1] = y; fit[i * 2] = m.fit![i * 4] / 255; fit[i * 2 + 1] = m.fit![i * 4 + 1] / 255; }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('cm', new THREE.BufferAttribute(m.uv!, 2)); g.setAttribute('fit', new THREE.BufferAttribute(fit, 2));
      const tex = (c: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = o.anisotropy ?? 8; v.trash.push(t); return t; };
      const mat = garmentMaterial(item.look, item.fabric, { colour: tex(a.colour, true), bump: tex(a.bump, false) }); v.mats.push(mat); v.trash.push(mat);
      const mesh = new THREE.Mesh(g, mat); mesh.name = m.name; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; v.group.add(mesh);
    }
    return v;
  }
  /** 0 = natural fabric, 1 = fit map. Values in between cross-fade. */
  setMode(mode: ViewMode, amount = 1) { for (const m of this.mats) m.controls.uFit.value = mode === 'fit' ? amount : 1 - amount; }
  setFit(amount: number) { for (const m of this.mats) m.controls.uFit.value = amount; }
  /** Cuts the clothes off along planes. Always keep the same number of planes, otherwise every shader is compiled again. */
  clip(planes: THREE.Plane[]) { this.group.traverse((o) => { if (o instanceof THREE.Mesh) { const m = o.material as THREE.Material; m.clippingPlanes = planes; m.clipShadows = true; } }); }
  dispose() { for (const t of this.trash) t.dispose(); this.group.removeFromParent(); }
}
