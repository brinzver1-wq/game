/**
 * The fitting room: one 3D stage that every screen of the app shares. It owns the canvas, so moving between screens
 * neither loads the body again nor creates a second graphics context.
 */
import * as THREE from 'three';
import { parseBodyAsset, type BodyAsset } from '@bodyid/engine/body/asset';
import type { BodyMesh, BodyShape } from '@bodyid/engine/body/model';
import { BodySolver } from '@bodyid/engine/body/solve';
import { readTransport } from '@bodyid/engine/body/transport';
import { AvatarView } from './avatar.ts';
import { DEFAULT_LOOK, type AvatarLook } from './look-types.ts';
import { LookView, type WornItem } from './look.ts';
import { Overlay, type Callout, type View } from './overlay.ts';
import { addStudio, configureRenderer, studioEnvironment } from './stage.ts';
import { TapeView, type TapeSpot } from './tape.ts';

export type { AvatarLook, Callout, TapeSpot, WornItem };
export interface Insets { top: number; right: number; bottom: number; left: number }
export interface AttachOptions {
  /** `page`: the page scrolls when a finger moves up or down. `full`: the stage keeps every gesture. */
  gestures?: 'page' | 'full' | 'none';
  ruler?: boolean;
  insets?: Partial<Insets>;
}
const FOV = 22, NEVER = 1e6, ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class Studio {
  readonly canvas: HTMLCanvasElement;
  readonly asset: BodyAsset;
  readonly solver: BodySolver;
  /** Called after the person has turned or zoomed the avatar. */
  onView: (() => void) | null = null;
  private readonly r: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera(FOV, 1, 20, 4000);
  private readonly turntable = new THREE.Group();
  private readonly avatar: AvatarView;
  private readonly tapeView = new TapeView();
  private readonly overlay = new Overlay();
  private readonly calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private host: HTMLElement | null = null;
  private opts: AttachOptions = {};
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private size = { w: 0, h: 0 };
  private body: BodyMesh | null = null;
  private look: LookView | null = null;
  private leaving: LookView | null = null;
  private cut = { stay: new THREE.Plane(new THREE.Vector3(0, -1, 0), NEVER), go: new THREE.Plane(new THREE.Vector3(0, 1, 0), NEVER) };
  private sweepAt = 1;
  private waiting = false;
  private view = { yaw: -0.35, zoom: 1, cy: 0, lift: 0, fit: 0 };
  private goal = { yaw: 0, zoom: 1, cy: 0, lift: 0, fit: 0 };
  private spin = 0;
  private raf = 0;
  private last = 0;
  private shadowDirty = true;
  /** The 3D picture has to be drawn again. While only the tape line on top moves, it is not. */
  private stale = true;
  private tickNo = 0;
  private moving = false;
  private slow = 0;
  /** 0 sharp, 1 one pixel per point, 2 about half of that. */
  private level = 0;
  private usual = 0;

  private constructor(asset: BodyAsset, tex: { skinMasks: THREE.Texture; layerMask: THREE.Texture }) {
    this.asset = asset; this.solver = new BodySolver(asset);
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    configureRenderer(this.r); this.r.localClippingEnabled = true; this.r.shadowMap.autoUpdate = false; this.r.setClearColor(0, 0);
    this.canvas = this.r.domElement; Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', outline: 'none', cursor: 'grab' });
    addStudio(this.scene, studioEnvironment(this.r), 1024);
    this.avatar = new AvatarView(asset, tex, DEFAULT_LOOK); this.turntable.add(this.avatar.group, this.tapeView.mesh); this.scene.add(this.turntable);
    this.gestures();
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault()); this.canvas.addEventListener('webglcontextrestored', () => { this.shadowDirty = true; this.invalidate(); });
    new ResizeObserver(() => this.resize()).observe(this.canvas);
  }
  static async create(base: string): Promise<Studio> {
    const probe = document.createElement('canvas'); if (!probe.getContext('webgl2')) throw new Error('webgl-unavailable');
    const L = new THREE.TextureLoader(), get = async (f: string) => { const r = await fetch(`${base}/${f}`); if (!r.ok) throw new Error(`Could not load ${f}`); return r.arrayBuffer(); };
    const [body, skinMasks, layerMask] = await Promise.all([get('body.gz').then(readTransport), L.loadAsync(`${base}/skin-masks.webp`), L.loadAsync(`${base}/layer-mask.webp`)]);
    for (const t of [skinMasks, layerMask]) t.anisotropy = 8;
    return new Studio(parseBodyAsset(body), { skinMasks, layerMask });
  }

  // ---------------------------------------------------------------- mounting
  attach(host: HTMLElement, o: AttachOptions = {}): () => void {
    this.host = host; this.opts = o; this.insets = { top: 0, right: 0, bottom: 0, left: 0, ...o.insets }; this.overlay.ruler = !!o.ruler;
    host.append(this.canvas, this.overlay.canvas); this.touch(); this.resize(); this.reset(); this.tape(null); this.callouts([]); this.fit(false, true); this.busy(false);
    const key = (e: KeyboardEvent) => this.key(e); host.addEventListener('keydown', key);
    return () => { host.removeEventListener('keydown', key); if (this.host !== host) return; this.host = null; this.onView = null; cancelAnimationFrame(this.raf); this.raf = 0; this.canvas.remove(); this.overlay.canvas.remove(); };
  }
  setInsets(i: Partial<Insets>) { this.insets = { ...this.insets, ...i }; this.invalidate(); }
  private touch() { const g = this.opts.gestures ?? 'page'; this.canvas.style.touchAction = g === 'none' ? 'auto' : g === 'page' && this.goal.zoom <= 1.01 ? 'pan-y' : 'none'; this.canvas.style.pointerEvents = g === 'none' ? 'none' : 'auto'; }
  private resize() {
    if (!this.host) return; const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
    if (w !== this.size.w || h !== this.size.h) { this.size = { w, h }; this.r.setPixelRatio(this.ratio()); this.r.setSize(w, h, false); }
    this.stale = true; this.frame(performance.now(), 0);
  }
  /** Slow devices move at a lower resolution and get the sharp picture back as soon as everything stands still. */
  private ratio() { const full = Math.min(devicePixelRatio || 1, 2); return this.level === 2 ? 0.55 : this.level === 1 ? Math.min(full, 1) : full; }

  // ---------------------------------------------------------------- content
  /** Shows a body. `hair: false` while a slider moves; call once more without it when the slider rests. */
  private spot: TapeSpot | null = null;
  setBody(shape: BodyShape, o: { hair?: boolean } = {}): BodyMesh {
    const first = !this.body; this.body = this.solver.mesh(shape); this.avatar.setBody(this.body, this.look?.hidden, o); if (first) this.reset();
    if (this.spot) this.tapeView.show(this.body, this.spot);
    this.shadowDirty = true; this.invalidate(); return this.body;
  }
  setAvatar(look: AvatarLook) { this.avatar.setLook(look); this.shadowDirty = true; this.invalidate(); }
  loadLook(glb: ArrayBuffer, items: WornItem[]): Promise<LookView> { return LookView.load(glb, items, this.asset.verts, { resolution: matchMedia('(pointer: coarse)').matches ? 1536 : 2048, anisotropy: Math.min(8, this.r.capabilities.getMaxAnisotropy()) }); }
  /** Puts clothes on. The new look is revealed from the floor upwards, following the tape line. */
  wear(next: LookView | null, o: { animate?: boolean } = {}) {
    this.busy(false); this.leaving?.dispose(); this.leaving = this.look; this.look = next;
    if (next) { next.clip([this.cut.stay]); next.setFit(this.view.fit); this.turntable.add(next.group); } this.leaving?.clip([this.cut.go]);
    // Skin that either look covers stays pulled in until the change is over.
    const a = this.leaving?.hidden, b = next?.hidden, both = a && b ? a.map((v, i) => v | b[i]) : a ?? b;
    if (this.body) this.avatar.setBody(this.body, both, { hair: false });
    this.goal.lift = next?.sole ?? 0; this.sweepAt = o.animate === false || this.calm ? 1 : 0; if (this.sweepAt === 1) this.settle();
    this.shadowDirty = true; this.invalidate();
  }
  private settle() {
    this.leaving?.dispose(); this.leaving = null; this.cut.stay.constant = NEVER; this.overlay.sweep = null;
    if (this.body) this.avatar.setBody(this.body, this.look?.hidden, { hair: false }); this.shadowDirty = true;
  }
  get dressed() { return !!this.look; }
  /** The tape line travels up and down while a result is being prepared. */
  busy(on: boolean) { this.waiting = on && !this.calm; if (!on && this.sweepAt === 1) this.overlay.sweep = null; this.invalidate(); }
  fit(on: boolean, now = false) { this.goal.fit = on ? 1 : 0; if (now || this.calm) { this.view.fit = this.goal.fit; this.look?.setFit(this.view.fit); } this.invalidate(); }
  callouts(list: Callout[]) { this.overlay.callouts = list; this.invalidate(); }
  /** Lays the tape measure around the body and moves the camera to it. */
  tape(spot: TapeSpot | null) {
    this.spot = spot;
    if (this.body) this.tapeView.show(this.body, spot); if (this.body && spot) { this.goal.zoom = spot === 'inseam' || spot === 'armLength' ? 1.25 : 1.75; this.goal.cy = TapeView.height(this.body, spot) - this.centre(); if (spot === 'shoulder') this.goal.yaw = Math.PI; else if (Math.abs(this.near(0)) > 1) this.turn(0); }
    this.touch(); this.shadowDirty = true; this.invalidate();
  }

  // ---------------------------------------------------------------- camera
  private near(yaw: number) { return Math.atan2(Math.sin(this.view.yaw - yaw), Math.cos(this.view.yaw - yaw)); }
  /** Turns to an angle along the shorter way. 0 = front. */
  turn(yaw: number) { this.spin = 0; this.goal.yaw = this.view.yaw - this.near(yaw); if (this.calm) this.view.yaw = this.goal.yaw; this.shadowDirty = true; this.invalidate(); }
  turnBy(d: number) { this.spin = 0; this.goal.yaw += d; if (this.calm) this.view.yaw = this.goal.yaw; this.shadowDirty = true; this.invalidate(); }
  get facing(): 'front' | 'side' | 'back' { const a = Math.abs(Math.atan2(Math.sin(this.goal.yaw), Math.cos(this.goal.yaw))); return a < 0.6 ? 'front' : a > 2.5 ? 'back' : 'side'; }
  get zoom() { return this.goal.zoom; }
  zoomBy(k: number, atY?: number) {
    const before = this.goal.zoom, z = clamp(before * k, 1, 5), s = this.fitScale();
    // Zoom towards the point under the finger or pointer.
    if (atY !== undefined) { const off = (this.size.h / 2 - atY) / s; this.goal.cy += off / before - off / z; } else if (before === 1 && z > 1) this.goal.cy = (this.body?.height ?? 170) * 0.22;
    this.goal.zoom = z; if (z < 1.02) { this.goal.zoom = 1; this.goal.cy = 0; } this.limitPan(); this.touch(); this.invalidate(); this.onView?.();
  }
  /** Moves close to the head, for choosing hair and skin. */
  portrait() { this.goal.zoom = 3.4; this.goal.cy = (this.body?.height ?? 170) - 19 - this.centre(); this.turn(0.25); this.limitPan(); this.touch(); this.invalidate(); }
  reset() { this.goal.zoom = 1; this.goal.cy = 0; this.touch(); this.invalidate(); }
  private limitPan() { const H = (this.body?.height ?? 172) / 2, free = H * (1 - 1 / this.goal.zoom) + 10; this.goal.cy = this.goal.zoom === 1 ? 0 : clamp(this.goal.cy, -free, free); }
  private centre() { return ((this.body?.height ?? 172) + 5) / 2 - 1; }
  /** Pixels per centimetre that show the whole avatar between the insets. */
  private fitScale() { const { w, h } = this.size, i = this.insets, H = (this.body?.height ?? 172) + this.goal.lift + 5; return Math.max(0.5, Math.min(((h - i.top - i.bottom) * 0.93) / H, (w - i.left - i.right) / 92)); }
  private place() {
    const { w, h } = this.size, i = this.insets, v = this.view, s = this.fitScale() * v.zoom, d = h / s / 2 / Math.tan((FOV * Math.PI) / 360);
    const cy = this.centre() + v.lift / 2 + v.cy + (i.top - i.bottom) / 2 / s, cx = -(i.left - i.right) / 2 / s;
    this.cam.aspect = w / h; this.cam.near = Math.max(10, d - 260); this.cam.far = d + 500; this.cam.position.set(cx, cy + d * 0.035, d); this.cam.lookAt(cx, cy, 0); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    return s;
  }

  // ---------------------------------------------------------------- frames
  invalidate() { this.stale = true; if (this.host && !this.raf) { this.last = performance.now(); this.slow = 0; this.setLevel(this.usual); this.raf = requestAnimationFrame(this.tick); } }
  private readonly tick = (now: number) => {
    this.raf = 0; const gap = now - this.last, start = performance.now(), more = this.frame(now, clamp(gap / 1000, 0.001, 0.05)); this.last = now;
    if (more && !this.moving) { if (this.level) { this.setLevel(0); this.frame(now, 0); } this.raf = requestAnimationFrame(this.tick); } else if (more) {
      // Either the processor or the graphics chip can be the bottleneck; the first shows in the frame itself, the second in the time between frames.
      this.slow = performance.now() - start > 30 || gap > 45 ? this.slow + 1 : Math.max(0, this.slow - 1);
      if (this.slow > 4 && this.level < 2) { this.setLevel(this.level + 1); this.usual = this.level; this.slow = 0; this.frame(now, 0); }
      this.raf = requestAnimationFrame(this.tick);
    } else { if (this.usual && !this.slow) this.usual--; if (this.level) { this.setLevel(0); this.frame(now, 0); } }
  };
  private setLevel(n: number) { if (n === this.level) return; const before = this.ratio(); this.level = n; if (this.ratio() !== before) { this.stale = true; this.r.setPixelRatio(this.ratio()); this.r.setSize(this.size.w, this.size.h, false); } }
  /** Moves everything one step towards its goal and draws. Returns whether there is more to come. */
  private frame(now: number, dt: number): boolean {
    const v = this.view, g = this.goal; let moved = false;
    if (Math.abs(this.spin) > 0.02) { g.yaw += this.spin * dt; v.yaw = g.yaw; this.spin *= Math.exp(-dt * 3.2); moved = true; this.shadowDirty = true; }
    for (const k of ['yaw', 'zoom', 'cy', 'lift', 'fit'] as const) {
      const d = g[k] - v[k], small = { yaw: 0.002, zoom: 0.002, cy: 0.04, lift: 0.02, fit: 0.01 }[k];
      if (Math.abs(d) > small && !(this.calm && k !== 'yaw')) { v[k] += d * (1 - Math.exp(-dt * (k === 'yaw' ? 9 : 10))); moved = true; if (k === 'yaw' || k === 'lift') this.shadowDirty = true; } else v[k] = g[k];
    }
    this.look?.setFit(v.fit); this.leaving?.setFit(v.fit); this.overlay.calloutAlpha = this.sweepAt < 1 ? 0 : v.fit;
    const top = (this.body?.height ?? 172) + v.lift;
    if (this.sweepAt < 1) {
      this.sweepAt = Math.min(1, this.sweepAt + dt / 1.05); const y = -2 + (top + 4) * ease(this.sweepAt); this.cut.stay.constant = y; this.cut.go.constant = -y; this.overlay.sweep = y; moved = true; this.shadowDirty = true;
      if (this.sweepAt === 1) this.settle();
    } else if (this.waiting) this.overlay.sweep = top * (0.5 - 0.44 * Math.cos(now / 900));
    this.moving = moved; const more = moved || (this.sweepAt === 1 && this.waiting);
    if (!this.body || !this.size.w) return more;
    this.turntable.rotation.y = v.yaw; this.turntable.position.y = v.lift;
    const scale = this.place();
    if (this.stale || moved || this.shadowDirty) {
      // While a slow device is busy moving things, two of three frames reuse the last shadow.
      const shadow = this.shadowDirty && (!moved || !this.level || ++this.tickNo % 3 === 0); this.r.shadowMap.needsUpdate = shadow; if (shadow) this.shadowDirty = false;
      this.r.render(this.scene, this.cam); this.stale = false;
    }
    this.overlay.draw(this.viewFor(scale));
    return more;
  }
  private viewFor(scale: number): View {
    const { w, h } = this.size, p = new THREE.Vector3();
    return { w, h, dpr: Math.min(devicePixelRatio || 1, 2), scale, yaw: this.view.yaw, lift: this.view.lift, body: this.body, insets: this.insets, project: (x, y, z) => { p.set(x, y, z).project(this.cam); return [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h]; } };
  }
  /** A still picture of the avatar as it stands now, from the front. */
  snapshot(width = 480, height = 720): string {
    const keep = { size: { ...this.size }, insets: this.insets, view: { ...this.view }, goal: { ...this.goal } }, bg = this.scene.background;
    this.settle(); this.size = { w: width, h: height }; this.insets = { top: 12, right: 0, bottom: 18, left: 0 }; Object.assign(this.view, { yaw: -0.28, zoom: 1, cy: 0, fit: 0, lift: this.goal.lift }); this.goal = { ...this.goal, zoom: 1, cy: 0 };
    this.look?.setFit(0); this.scene.background = new THREE.Color('#e4e4e0'); this.r.setPixelRatio(1); this.r.setSize(width, height, false); this.turntable.rotation.y = this.view.yaw; this.turntable.position.y = this.view.lift; this.place(); this.r.shadowMap.needsUpdate = true; this.r.render(this.scene, this.cam);
    const url = this.canvas.toDataURL('image/webp', 0.86);
    Object.assign(this, { size: keep.size, insets: keep.insets, view: keep.view, goal: keep.goal }); this.stale = true; this.scene.background = bg; this.r.setPixelRatio(this.ratio()); this.r.setSize(this.size.w, this.size.h, false); this.shadowDirty = true; this.frame(performance.now(), 0); return url;
  }

  // ---------------------------------------------------------------- fingers, mouse, keys
  private gestures() {
    const c = this.canvas, down = new Map<number, { x: number; y: number }>(); let speed = 0, at = 0, travelled = 0, tapped = 0, pinch = 0;
    const local = (y: number) => y - c.getBoundingClientRect().top;
    const spread = () => { const [a, b] = [...down.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    c.addEventListener('pointerdown', (e) => { if (e.button) return; c.setPointerCapture(e.pointerId); down.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.spin = speed = 0; travelled = down.size > 1 ? 99 : 0; at = e.timeStamp; if (down.size === 2) pinch = spread(); c.style.cursor = 'grabbing'; });
    c.addEventListener('pointermove', (e) => {
      const p = down.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; travelled += Math.abs(dx) + Math.abs(dy);
      if (down.size === 2) { const s = spread(), mid = [...down.values()].reduce((q, v) => q + v.y / 2, 0); if (pinch) this.zoomBy(s / pinch, local(mid)); pinch = s; this.goal.cy += dy / 2 / this.fitScale() / this.goal.zoom; this.limitPan(); return; }
      if (down.size > 2) return;
      const turn = dx * 0.0095, dt = Math.max(1, e.timeStamp - at) / 1000; at = e.timeStamp; speed = speed * 0.6 + (turn / dt) * 0.4;
      this.goal.yaw += turn; this.view.yaw = this.goal.yaw; if (this.goal.zoom > 1.01) { this.goal.cy += dy / this.fitScale() / this.goal.zoom; this.limitPan(); this.view.cy = this.goal.cy; } this.shadowDirty = true; this.invalidate();
    });
    const end = (e: PointerEvent, cancelled: boolean) => {
      if (!down.delete(e.pointerId)) return; pinch = 0; c.style.cursor = 'grab'; if (down.size) return;
      if (!cancelled && !this.calm && e.timeStamp - at < 60 && Math.abs(speed) > 0.4) this.spin = clamp(speed, -9, 9);
      if (!cancelled && travelled < 8) { if (e.timeStamp - tapped < 320) { this.zoomBy(this.goal.zoom > 1.4 ? 0.01 : 2.3, local(e.clientY)); tapped = 0; } else tapped = e.timeStamp; }
      this.invalidate(); this.onView?.();
    };
    c.addEventListener('pointerup', (e) => end(e, false)); c.addEventListener('pointercancel', (e) => end(e, true));
    c.addEventListener('wheel', (e) => { if (this.opts.gestures !== 'full' && !e.ctrlKey) return; e.preventDefault(); this.zoomBy(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), local(e.clientY)); }, { passive: false });
  }
  private key(e: KeyboardEvent) {
    if (e.target !== e.currentTarget) return;
    const act: Record<string, () => void> = { ArrowLeft: () => this.turnBy(-0.4), ArrowRight: () => this.turnBy(0.4), '+': () => this.zoomBy(1.35), '=': () => this.zoomBy(1.35), '-': () => this.zoomBy(1 / 1.35), '0': () => { this.reset(); this.turn(0); } };
    const f = act[e.key]; if (f) { e.preventDefault(); f(); this.onView?.(); }
  }
}
