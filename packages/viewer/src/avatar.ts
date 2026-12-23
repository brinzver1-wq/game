import * as THREE from 'three';
import type { BodyAsset } from '@bodyid/engine/body/asset';
import type { BodyMesh } from '@bodyid/engine/body/model';
import { smoothNormals } from '@bodyid/engine/glb';
import { HairView, scalpWeight, type HairStyle } from './hair.ts';

export interface AvatarLook {
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  eyes: string;
}
export const DEFAULT_LOOK: AvatarLook = { skin: '#c68f6d', hair: '#2b1d16', hairStyle: 'short', eyes: '#5b4330' };

export interface AvatarTextures { skinMasks: THREE.Texture; layerMask: THREE.Texture }

const NOISE = /* glsl */ `
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;

/** Skin with a painted base layer. The avatar is never rendered undressed. */
export function makeSkinMaterial(tex: AvatarTextures, look: AvatarLook) {
  const uniforms = {
    uSkinMasks: { value: tex.skinMasks }, uLayerMask: { value: tex.layerMask },
    uSkin: { value: new THREE.Color(look.skin) }, uBrow: { value: new THREE.Color(look.hair) }, uLayer: { value: new THREE.Color('#d9d8d3') },
  };
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.56, sheen: 0.22, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffc2ac'), specularIntensity: 0.5 });
  m.defines = { ...m.defines, USE_UV: '' };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float scalp; varying float vScalp; varying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj=position; vScalp=scalp;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vScalp; varying vec3 vObj; uniform sampler2D uSkinMasks,uLayerMask; uniform vec3 uSkin,uBrow,uLayer; float gLayer;\n${NOISE}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 sm=texture2D(uSkinMasks,vUv).rgb, lm=texture2D(uLayerMask,vUv).rgb; gLayer=lm.r;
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
  constructor(asset: BodyAsset, tex: AvatarTextures, look: AvatarLook = DEFAULT_LOOK) {
    this.asset = asset; this.look = look;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(asset.render.n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(asset.render.n * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(asset.render.uv, 2));
    g.setAttribute('scalp', new THREE.BufferAttribute(new Float32Array(asset.render.n), 1));
    g.setIndex(new THREE.BufferAttribute(asset.render.tri, 1));
    this.body = new THREE.Mesh(g, makeSkinMaterial(tex, look));
    this.body.castShadow = this.body.receiveShadow = true;
    this.body.frustumCulled = false;
    this.eyeMat = eyeMaterial(look.eyes);
    for (let i = 0; i < 2; i++) this.eyes.push(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), this.eyeMat));
    this.hair = new HairView(asset); this.hair.setColour(look.hair);
    this.group.add(this.body, ...this.eyes, this.hair.mesh);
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
  restyle() { if (this.current && this.scalp) this.hair.build(this.current, this.look.hairStyle, this.scalp); }
  setBody(b: BodyMesh, hidden?: Uint8Array, o: { hair?: boolean } = {}) {
    this.current = b;
    const { render } = this.asset, p = this.body.geometry.attributes.position as THREE.BufferAttribute, nrm = this.body.geometry.attributes.normal as THREE.BufferAttribute;
    const N = smoothNormals(b.pos, b.tris), P = p.array as Float32Array, Q = nrm.array as Float32Array;
    for (let i = 0; i < render.n; i++) {
      const v = render.vert[i] * 3;
      // Skin under clothing is pulled slightly inwards so that it can never poke through the fabric.
      const k = hidden?.[render.vert[i]] ? 0.9 : 0;
      for (let a = 0; a < 3; a++) { P[i * 3 + a] = b.pos[v + a] - N[v + a] * k; Q[i * 3 + a] = N[v + a]; }
    }
    p.needsUpdate = nrm.needsUpdate = true;
    const sc = this.body.geometry.attributes.scalp as THREE.BufferAttribute; this.scalp = scalpWeight(b);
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
