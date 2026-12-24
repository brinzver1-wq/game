/** Runs in the browser that `pictures.ts` starts. Renders one avatar on a transparent background. */
import * as THREE from 'three';
import { BodySolver, parseBodyAsset, type BodyShape } from '@bodyid/engine';
import { addStudio, AvatarView, configureRenderer, LookView, studioEnvironment, type AvatarLook, type WornItem } from '@bodyid/viewer';

type Shot = { name: string; shape: BodyShape; avatar: AvatarLook; dressed: boolean; worn: WornItem[]; w: number; h: number; yaw?: number; range?: [number, number]; fit?: boolean; outline?: boolean };
// Drawn on the processor, where antialiasing leaves pinholes, so more pixels do its work.
const SS = 3, r = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(1); configureRenderer(r); r.setClearColor(0, 0);
const scene = new THREE.Scene(), studio = addStudio(scene, studioEnvironment(r), 2048), cam = new THREE.PerspectiveCamera(14, 1, 10, 4000), L = new THREE.TextureLoader();
const asset = parseBodyAsset(await (await fetch('/body.bin')).arrayBuffer()), solver = new BodySolver(asset), tex = { skinMasks: await L.loadAsync('/skin-masks.webp'), layerMask: await L.loadAsync('/layer-mask.webp') };

async function shoot(s: Shot): Promise<string> {
  const mesh = solver.mesh(s.shape), look = s.dressed ? await LookView.load(await (await fetch(`/${s.name}`)).arrayBuffer(), s.worn, asset.verts, { resolution: 2048, anisotropy: 16 }) : null, avatar = new AvatarView(asset, tex, s.avatar), turn = new THREE.Group();
  if (look) avatar.hairOver(look.cloth); avatar.setBody(mesh, look?.hidden); avatar.longLayer(!!look && !look.legs); avatar.neckline(look?.neckline ?? null); turn.add(avatar.group); if (look) { turn.add(look.group); turn.position.y = look.sole; look.setFit(s.fit ? 1 : 0); } turn.rotation.y = s.yaw ?? 0; scene.add(turn); studio.floor.visible = !s.outline && !s.range;
  // The same distance and scale for everyone, so bodies and sizes can be compared.
  const [lo, hi] = s.range ?? [-7, 187], half = (hi - lo) / 2, d = half / Math.tan((cam.fov * Math.PI) / 360); cam.aspect = s.w / s.h; cam.position.set(0, lo + half + d * 0.035, d); cam.lookAt(0, lo + half, 0); cam.updateProjectionMatrix();
  r.setSize(s.w * SS, s.h * SS, false); r.render(scene, cam); r.render(scene, cam);
  const c = document.createElement('canvas'); c.width = s.w; c.height = s.h; const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high';
  if (s.outline) { // a white line around the pose, for the camera screen
    const m = document.createElement('canvas'); m.width = s.w; m.height = s.h; const q = m.getContext('2d')!; q.imageSmoothingQuality = 'high'; q.drawImage(r.domElement, 0, 0, s.w, s.h); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#fff'; q.fillRect(0, 0, s.w, s.h);
    for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; g.drawImage(m, Math.cos(a) * 5, Math.sin(a) * 5); } g.globalCompositeOperation = 'destination-out'; g.drawImage(m, 0, 0);
  } else g.drawImage(r.domElement, 0, 0, s.w, s.h);
  scene.remove(turn); look?.dispose(); return c.toDataURL('image/webp', 0.88);
}
Object.assign(window, { shoot });
