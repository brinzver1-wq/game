import * as THREE from 'three';
import type { BodyAsset } from '@bodyid/engine/body/asset';
import type { BodyMesh } from '@bodyid/engine/body/model';
import { AvatarView, type AvatarTextures } from './avatar.ts';
import type { Cloth } from './hair.ts';
import type { AvatarLook } from './look-types.ts';
import type { LookView } from './look.ts';

const NEVER = 1e6, NOTHING: Cloth[] = [], ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** One standing body with its clothes. Most screens show one, comparing two looks shows the same body twice. */
export class Figure {
  readonly group = new THREE.Group();
  readonly avatar: AvatarView;
  look: LookView | null = null;
  /** Height of the tape line in cm, while it reveals new clothes or travels during a wait. */
  line: number | null = null;
  /** How far shoes lift the body off the floor at this moment. */
  lift = 0;
  private body: BodyMesh | null = null;
  private leaving: LookView | null = null;
  private waiting = false;
  /** 0 to 1 while new clothes are revealed from the floor upwards. */
  private sweep = 1;
  private readonly stay = new THREE.Plane(new THREE.Vector3(0, -1, 0), NEVER);
  private readonly go = new THREE.Plane(new THREE.Vector3(0, 1, 0), NEVER);
  constructor(asset: BodyAsset, tex: AvatarTextures, look: AvatarLook) { this.avatar = new AvatarView(asset, tex, look); this.group.add(this.avatar.group); }

  /** Clothes are being changed right now. */
  get changing() { return this.sweep < 1; }
  /** The tape line travels up and down while a result is being prepared. */
  get travelling() { return this.waiting && !this.changing; }
  get sole() { return this.look?.sole ?? 0; }
  setBody(body: BodyMesh, o: { hair?: boolean } = {}) { this.body = body; this.avatar.setBody(body, this.look?.hidden, o); }
  wait(on: boolean) { this.waiting = on; if (!on && !this.changing) this.line = null; }
  fit(amount: number) { this.look?.setFit(amount); this.leaving?.setFit(amount); }
  wear(next: LookView | null, fit: number, animate: boolean) {
    this.wait(false); this.leaving?.dispose(); this.leaving = this.look; this.look = next;
    if (next) { next.clip([this.stay]); next.setFit(fit); this.group.add(next.group); } this.leaving?.clip([this.go]);
    this.base(-1e3); this.avatar.hairOver(next?.cloth ?? NOTHING, true);
    // Skin that either look covers stays pulled in until the change is over.
    const a = this.leaving?.hidden, b = next?.hidden, both = a && b ? a.map((v, i) => v | b[i]) : a ?? b;
    if (this.body) this.avatar.setBody(this.body, both, { hair: false });
    this.sweep = 0; if (!animate) this.settle();
  }
  /** Ends a change of clothes at once. */
  settle() {
    this.avatar.showHair(); this.sweep = 1; this.leaving?.dispose(); this.leaving = null; this.stay.constant = NEVER; this.line = null;
    if (this.body) this.avatar.setBody(this.body, this.look?.hidden, { hair: false });
    this.base();
  }
  /** Fits the base layer to the clothes: long where they leave the legs free, so nobody stands there half dressed, and out of sight in a V-neck. */
  private base(line?: number) { const long = (l: LookView | null) => !!l && !l.legs, now = long(this.look); const neck = this.look?.neckline ?? null; if (line === undefined) { this.avatar.longLayer(now); this.avatar.neckline(neck); } else { this.avatar.longLayer(now, long(this.leaving), line - this.lift); this.avatar.neckline(neck, this.leaving?.neckline ?? null); } }
  /** Moves the tape line on. Returns whether the clothes look different now. */
  step(now: number, dt: number, top: number): boolean {
    if (this.travelling) this.line = top * (0.5 - 0.44 * Math.cos(now / 900));
    if (!this.changing) return false;
    this.sweep = Math.min(1, this.sweep + dt / 1.05); const y = -2 + (top + 4) * ease(this.sweep); this.stay.constant = y; this.go.constant = -y; this.line = y; this.base(y); if (this.body && y - this.lift > this.body.landmarks.nape[1]) this.avatar.showHair();
    if (this.sweep === 1) this.settle(); return true;
  }
}
