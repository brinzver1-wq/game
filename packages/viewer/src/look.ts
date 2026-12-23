import * as THREE from 'three';
import { decodeHidden, readGlb, type FabricName, type GarmentExtras, type GarmentLook, type LookExtras } from '@bodyid/engine';
import { paintAtlas } from './atlas.ts';
import { garmentMaterial, type GarmentMaterial, type ViewMode } from './fabric.ts';

export interface WornItem { id: string; look: GarmentLook; fabric: FabricName; shoe?: { upper: string; sole?: string; laces?: string; leather?: boolean } }

/** The clothes of one finished try-on, built from the GLB the server returns plus the look of each product. */
export class LookView {
  readonly group = new THREE.Group();
  sole = 0;
  hidden: Uint8Array | undefined;
  private readonly mats: GarmentMaterial[] = [];
  private readonly trash: { dispose(): void }[] = [];
  static async load(file: ArrayBuffer, items: WornItem[], verts: number, o: { resolution?: number; anisotropy?: number } = {}): Promise<LookView> {
    const v = new LookView(), { meshes, extras } = readGlb(file), e = extras as unknown as LookExtras, size = o.resolution ?? 1536;
    v.sole = e.sole; v.hidden = decodeHidden(e.hidden, verts);
    for (const m of meshes) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3)); g.setIndex(new THREE.BufferAttribute(m.index, 1)); v.trash.push(g);
      if (m.name.startsWith('shoes:')) {
        const part = m.name.slice(6), shoe = items.find((i) => i.shoe)?.shoe ?? { upper: '#e9e6df' }, col = part === 'upper' ? shoe.upper : part === 'sole' ? shoe.sole ?? '#f3f1ea' : shoe.laces ?? '#ffffff';
        const mat = new THREE.MeshPhysicalMaterial({ color: col, roughness: part === 'upper' ? (shoe.leather ? 0.38 : 0.7) : 0.75, clearcoat: part === 'upper' && shoe.leather ? 0.3 : 0, clearcoatRoughness: 0.4, side: THREE.DoubleSide }); v.trash.push(mat);
        const mesh = new THREE.Mesh(g, mat); mesh.castShadow = mesh.receiveShadow = true; v.group.add(mesh); continue;
      }
      const item = items.find((i) => i.id === m.name); if (!item) continue;
      const { panels } = m.extras as unknown as GarmentExtras, n = m.pos.length / 3;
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
  dispose() { for (const t of this.trash) t.dispose(); this.group.removeFromParent(); }
}
