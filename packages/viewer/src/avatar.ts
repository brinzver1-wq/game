import * as THREE from 'three';
import type { BodyAsset } from '@bodyid/engine/body/asset';
import type { BodyMesh } from '@bodyid/engine/body/model';
import { smoothNormals } from '@bodyid/engine/glb';
import { HairView, REACHES, scalpWeight, type Cloth } from './hair.ts';
import { DEFAULT_LOOK, type AvatarLook } from './look-types.ts';

export interface AvatarTextures { skinMasks: THREE.Texture; layerMask: THREE.Texture }

const NOISE = /* glsl */ `
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;

/** Points of a neckline, one per centimetre from the middle. */
export const NECK = 13;
/** Skin with a painted base layer. The avatar is never rendered undressed. */
export function makeSkinMaterial(tex: AvatarTextures, look: AvatarLook) {
  const uniforms = {
    uSkinMasks: { value: tex.skinMasks }, uLayerMask: { value: tex.layerMask },
    uSkin: { value: new THREE.Color(look.skin) }, uBrow: { value: new THREE.Color(look.hair) }, uLayer: { value: new THREE.Color('#d9d8d3') },
    /** Long base layer below and above the tape line, height of that line, and where the long legs end. */
    uLong: { value: new THREE.Vector4(0, 0, 0, 8) },
    /** Neckline of the clothes below and above that line. The base layer ends there, so it does not show in a V-neck. */
    uNeck: { value: new Float32Array(NECK * 2).fill(1e3) },
  };
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.56, sheen: 0.22, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffc2ac'), specularIntensity: 0.5 });
  m.defines = { ...m.defines, USE_UV: '' };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float scalp,leg; varying float vScalp,vLeg; varying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj=position; vScalp=scalp; vLeg=leg;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vScalp,vLeg; varying vec3 vObj; uniform sampler2D uSkinMasks,uLayerMask; uniform vec3 uSkin,uBrow,uLayer; uniform vec4 uLong; uniform float uNeck[${NECK * 2}]; float gLayer;\n${NOISE}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 sm=texture2D(uSkinMasks,vUv).rgb, lm=texture2D(uLayerMask,vUv).rgb;
        float hem=vObj.y-uLong.w, lng=(vObj.y<uLong.z?uLong.x:uLong.y)*smoothstep(.4,.6,vLeg)*smoothstep(-.08,.08,hem);
        float ax=min(abs(vObj.x),${NECK - 1}.-.01); int nk=int(ax)+(vObj.y<uLong.z?0:${NECK});
        gLayer=max(lm.r*(1.-smoothstep(-.06,.06,vObj.y-mix(uNeck[nk],uNeck[nk+1],fract(ax)))),lng); lm.g=max(lm.g*(1.-lng),lng*smoothstep(.12,.03,abs(hem-.9)));
        vec3 skin=uSkin; float lum=dot(skin,vec3(.3,.59,.11)); skin=mix(vec3(lum),skin,.84);
        float mott=vnoise(vObj*.55)*.6+vnoise(vObj*2.3)*.4;
        skin*=mix(vec3(.955,.94,.935),vec3(1.035,1.03,1.02),mott);
        skin=mix(skin,skin*vec3(1.08,.80,.74),sm.g*.62);
        skin=mix(skin,skin*mix(vec3(.80,.50,.48),vec3(.95,.60,.58),lum),sm.r*.8);
        skin=mix(skin,skin*vec3(1.05,.93,.9)+.03,lm.b*.6);
        skin=mix(skin,uBrow*.75,clamp(sm.b*1.15,0.,1.)*.92);
        float hs=smoothstep(.15,.85,vScalp+(vnoise(vObj*9.)-.5)*.5); skin=mix(skin,uBrow*.62+skin*.10,hs*(.72+.2*vnoise(vObj*14.)));
        vec3 fab=uLayer*(.96+.06*vnoise(vObj*vec3(9.,3.,9.))); fab*=1.-lm.g*.2;
        diffuseColor.rgb=mix(skin,fab,gLayer);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor-sm.r*.14+(mott-.5)*.12,.9,gLayer);');
  };
  return Object.assign(m, { look: uniforms });
}

function eyeMaterial(color: string) {
  const uniforms = { uIris: { value: new THREE.Color(color) } };
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.03 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj=normalize(position);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObj; uniform vec3 uIris;\n${NOISE}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 d=normalize(vObj); float a=acos(clamp(d.z,-1.,1.)); float th=atan(d.y,d.x);
        vec3 col=mix(vec3(.80,.77,.745),vec3(.66,.52,.49),smoothstep(.75,1.35,a));
        float fib=vnoise(vec3(cos(th)*9.,sin(th)*9.,a*7.));
        vec3 iris=uIris*(.55+.95*fib)*mix(1.45,.75,smoothstep(.16,.48,a));
        iris*=1.-.7*smoothstep(.42,.5,a);
        col=mix(iris,col,smoothstep(.485,.525,a)); col=mix(vec3(.006),col,smoothstep(.185,.215,a));
        col*=mix(1.,.42,smoothstep(.05,.62,d.y)); diffuseColor.rgb=col;`);
  };
  return Object.assign(m, { look: uniforms });
}

/** How much each point of the skin belongs to a leg, 0 to 1. */
function legWeight(asset: BodyAsset) {
  const leg = asset.joints.map((j) => /^(thigh|calf|foot|ball)/.test(j.name)), w = new Float32Array(asset.render.n);
  for (let i = 0; i < w.length; i++) { const v = asset.render.vert[i] * 4; let on = 0, all = 0; for (let k = 0; k < 4; k++) { all += asset.skinW[v + k]; if (leg[asset.skinIdx[v + k]]) on += asset.skinW[v + k]; } w[i] = all && on / all; }
  return w;
}

/** Three.js object for a body. Geometry can be updated in place while sliders move. */
export class AvatarView {
  readonly group = new THREE.Group();
  readonly body: THREE.Mesh<THREE.BufferGeometry, ReturnType<typeof makeSkinMaterial>>;
  private readonly eyes: THREE.Mesh[] = [];
  private readonly eyeMat: ReturnType<typeof eyeMaterial>;
  private readonly asset: BodyAsset;
  private readonly hair: HairView;
  private look: AvatarLook;
  private current: BodyMesh | null = null;
  private scalp: Float32Array | null = null;
  private cloth: Cloth[] = [];
  constructor(asset: BodyAsset, tex: AvatarTextures, look: AvatarLook = DEFAULT_LOOK) {
    this.asset = asset; this.look = look;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(asset.render.n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(asset.render.n * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(asset.render.uv, 2));
    g.setAttribute('scalp', new THREE.BufferAttribute(new Float32Array(asset.render.n), 1));
    g.setAttribute('leg', new THREE.BufferAttribute(legWeight(asset), 1));
    g.setIndex(new THREE.BufferAttribute(asset.render.tri, 1));
    this.body = new THREE.Mesh(g, makeSkinMaterial(tex, look));
    this.body.castShadow = this.body.receiveShadow = true;
    this.body.frustumCulled = false;
    this.eyeMat = eyeMaterial(look.eyes);
    for (let i = 0; i < 2; i++) this.eyes.push(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), this.eyeMat));
    this.hair = new HairView(asset); this.hair.setColour(look.hair);
    this.group.add(this.body, ...this.eyes, this.hair.mesh);
  }
  /** The base layer reaches the ankles where nothing else covers the legs. `line`: below it the first value counts, above it the second one. */
  longLayer(below: boolean, above = below, line = 0) { const u = this.body.material.look.uLong.value; u.set(+below, +above, line, u.w); }
  /** Ends the base layer at the neckline of the clothes, but never below the upper chest. */
  neckline(below: number[] | null, above = below) {
    const u = this.body.material.look.uNeck.value, chest = this.current?.loops.bust, least = chest ? Math.max(...Array.from(chest).filter((_, i) => i % 3 === 1)) + 3.5 : 1e3;
    [below, above].forEach((n, i) => { for (let k = 0; k < NECK; k++) u[i * NECK + k] = n ? Math.max(least, n[k] - 3) : 1e3; });
  }
  setLook(look: AvatarLook) {
    this.body.material.look.uSkin.value.set(look.skin);
    this.body.material.look.uBrow.value.set(look.hair);
    this.eyeMat.look.uIris.value.set(look.eyes);
    this.hair.setColour(look.hair);
    const restyle = look.hairStyle !== this.look.hairStyle;
    this.look = look;
    if (restyle) this.restyle();
  }
  /** Rebuilds the hair. Separate from `setBody`, because it is too slow to run on every slider step. */
  restyle(later = false) { if (this.current && this.scalp) this.hair.build(this.current, this.look.hairStyle, this.scalp, this.cloth, later); }
  /** Lets long hair fall over these clothes: at once, or with `later` as soon as `showHair` is called. */
  hairOver(cloth: Cloth[], later = false) { if (cloth === this.cloth) return; this.cloth = cloth; if (REACHES.has(this.look.hairStyle)) this.restyle(later); }
  showHair() { this.hair.show(); }
  setBody(b: BodyMesh, hidden?: Uint8Array, o: { hair?: boolean } = {}) {
    this.current = b; this.body.material.look.uLong.value.w = b.joints.foot_l[1] + 2.5;
    const { render } = this.asset, p = this.body.geometry.attributes.position as THREE.BufferAttribute, nrm = this.body.geometry.attributes.normal as THREE.BufferAttribute;
    const N = smoothNormals(b.pos, b.tris), P = p.array as Float32Array, Q = nrm.array as Float32Array;
    for (let i = 0; i < render.n; i++) {
      const v = render.vert[i] * 3;
      // Skin under clothing is pulled slightly inwards so that it can never poke through the fabric.
      const k = hidden?.[render.vert[i]] ? 0.9 : 0;
      for (let a = 0; a < 3; a++) { P[i * 3 + a] = b.pos[v + a] - N[v + a] * k; Q[i * 3 + a] = N[v + a]; }
    }
    p.needsUpdate = nrm.needsUpdate = true;
    const sc = this.body.geometry.attributes.scalp as THREE.BufferAttribute; this.scalp = scalpWeight(this.asset, b);
    for (let i = 0; i < render.n; i++) (sc.array as Float32Array)[i] = this.scalp[render.vert[i]];
    sc.needsUpdate = true;
    if (o.hair !== false) this.restyle();
    this.body.geometry.computeBoundingSphere();
    ['joint-l-eye', 'joint-r-eye'].forEach((n, i) => {
      const e = b.joints[n];
      this.eyes[i].position.set(e[0], e[1], e[2]);
      this.eyes[i].scale.setScalar(1.205 * (b.height / 172));
      this.eyes[i].rotation.set(0.02, i ? -0.03 : 0.03, 0);
    });
  }
}
