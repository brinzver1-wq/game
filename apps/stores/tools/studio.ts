/** Runs in the browser that `shoot.ts` starts. Renders one garment without the body, on a transparent background. */
import * as THREE from 'three';
import { addStudio, configureRenderer, LookView, studioEnvironment, type WornItem } from '@bodyid/viewer';

const W = 900, H = 1125, SS = 2;
const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(W * SS, H * SS, false); configureRenderer(r); r.setClearColor(0, 0);
const env = studioEnvironment(r), scene = new THREE.Scene(), studio = addStudio(scene, env, 2048), cam = new THREE.PerspectiveCamera(20, W / H, 10, 4000);
type Shot = { id: string; fabric: WornItem['fabric']; look: WornItem['look']; shoe?: WornItem['shoe']; slot: string; tryOn: string; category: string };

const smooth = (geo: THREE.BufferGeometry) => { geo.computeVertexNormals(); return geo; };
/** The few things the 3D engine does not put on a body yet get a simple hand-made model for their picture. */
function prop(s: Shot): THREE.Group {
  const g = new THREE.Group(), add = (geo: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  if (s.category === 'bag') {
    const mat = new THREE.MeshPhysicalMaterial({ color: s.look.colour, roughness: 0.55, clearcoat: 0.12, clearcoatRoughness: 0.6, side: THREE.DoubleSide }), stitch = new THREE.MeshStandardMaterial({ color: new THREE.Color(s.look.colour).lerp(new THREE.Color('#e8d9bd'), 0.55), roughness: 0.8 });
    const w = 40, h = 32, d = 13, n = 48, m = 30, pos: number[] = [], idx: number[] = [];
    for (let j = 0; j <= m; j++) for (let i = 0; i < n; i++) { const v = j / m, a = (i / n) * Math.PI * 2, sq = (q: number) => Math.sign(q) * Math.abs(q) ** 0.32, open = 1 + v * 0.12, sag = Math.sin(v * Math.PI) * 0.9; pos.push(sq(Math.cos(a)) * (w / 2) * open, v * h - Math.max(0, Math.cos(a * 2)) * v * v * 1.2, sq(Math.sin(a)) * (d / 2 + sag) * (1 - v * 0.25)); }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + ((i + 1) % n); idx.push(a, a + n, b, b, a + n, b + n); }
    const c = pos.length / 3; pos.push(0, 0, 0); for (let i = 0; i < n; i++) idx.push(i, (i + 1) % n, c);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); add(smooth(geo), mat);
    for (const z of [1, -1]) {
      const x = 9.5, path = new THREE.CatmullRomCurve3([[-x, 21, z * 6.2], [-x, 31, z * 5.4], [-x * 0.92, 41, z * 4.4], [-x * 0.5, 50, z * 3.6], [0, 52.5, z * 3.4], [x * 0.5, 50, z * 3.6], [x * 0.92, 41, z * 4.4], [x, 31, z * 5.4], [x, 21, z * 6.2]].map((p) => new THREE.Vector3(...(p as [number, number, number]))));
      const strap = new THREE.Shape(); strap.moveTo(-0.22, -1.1); strap.lineTo(0.22, -1.1); strap.lineTo(0.22, 1.1); strap.lineTo(-0.22, 1.1); strap.closePath(); add(smooth(new THREE.ExtrudeGeometry(strap, { steps: 90, bevelEnabled: false, extrudePath: path })), mat);
      for (const q of [-x, x]) { const rivet = add(new THREE.SphereGeometry(0.42, 16, 12), stitch); rivet.scale.z = 0.4; rivet.position.set(q, 24, z * 6.9); }
    }
  } else {
    const mat = new THREE.MeshPhysicalMaterial({ color: s.look.colour, roughness: 0.95, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(s.look.colour).lerp(new THREE.Color('#ffffff'), 0.25) }), n = 300, m = 60, pos: number[] = [], idx: number[] = [], R = 10.4;
    for (let j = 0; j <= m; j++) for (let i = 0; i < n; i++) {
      const v = j / m, a = (i / n) * Math.PI * 2, cuff = v < 0.3, y = v * 23, dome = v < 0.45 ? 1 : Math.sqrt(Math.max(0, 1 - ((v - 0.45) / 0.55) ** 2.2)), rib = Math.sin(a * 75) * 0.16 * Math.min(1, dome * 1.6), rr = (R + (cuff ? 0.75 : 0) + (v > 0.27 && v < 0.33 ? 0.25 : 0)) * dome + rib;
      pos.push(Math.cos(a) * rr * 0.92, y + Math.sin(a * 2 + 1) * 0.25 * v, Math.sin(a) * rr * 1.06);
    }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + ((i + 1) % n); idx.push(a, a + n, b, b, a + n, b + n); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); add(smooth(geo), mat);
  }
  return g;
}

async function shoot(s: Shot): Promise<string> {
  let group: THREE.Object3D, dispose = () => {};
  if (s.tryOn === 'none') group = prop(s);
  else { const v = await LookView.load(await (await fetch(`/${s.id}.glb`)).arrayBuffer(), [{ id: s.id, look: s.look, fabric: s.fabric, ...(s.shoe && { shoe: s.shoe }) }], 13380, { resolution: 2048, anisotropy: 16 }); group = v.group; dispose = () => v.dispose(); if (s.slot === 'shoes') group.position.y = v.sole; }
  const turn = new THREE.Group(); turn.add(group); scene.add(turn);
  const shoes = s.slot === 'shoes', bag = s.category === 'bag', hat = s.category === 'hat';
  turn.rotation.y = shoes ? -0.72 : bag ? -0.42 : hat ? 0.35 : s.slot === 'bottom' ? -0.12 : -0.2;
  turn.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(turn, true), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const tilt = shoes ? 0.42 : bag ? 0.14 : hat ? 0.05 : 0.03, fill = shoes ? 0.86 : bag || hat ? 0.66 : 0.88, half = Math.tan((cam.fov * Math.PI) / 360);
  const need = Math.max(size.y / fill / (2 * half), size.x / fill / (2 * half * cam.aspect)) + size.z * 0.5;
  cam.position.set(c.x, c.y + Math.sin(tilt) * need, c.z + Math.cos(tilt) * need); cam.lookAt(c); studio.floor.visible = shoes || bag || hat; studio.floor.position.y = shoes || bag || hat ? 0 : -999;
  // Shadows are computed around the object, whatever its size.
  studio.key.target.position.copy(c); studio.key.position.copy(c).add(new THREE.Vector3(-120, 330, 230)); studio.key.target.updateMatrixWorld(); const span = Math.max(size.x, size.y, size.z) * 0.75 + 10; Object.assign(studio.key.shadow.camera, { left: -span, right: span, top: span, bottom: -span }); studio.key.shadow.camera.updateProjectionMatrix();
  r.render(scene, cam); r.render(scene, cam);
  const o = document.createElement('canvas'); o.width = W; o.height = H; const g = o.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(r.domElement, 0, 0, W, H);
  scene.remove(turn); dispose(); return o.toDataURL('image/webp', 0.86);
}
Object.assign(window, { shoot });
