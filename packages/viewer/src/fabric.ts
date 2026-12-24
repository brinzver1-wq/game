import * as THREE from 'three';
import type { FabricName, GarmentLook } from '@bodyid/engine';

type Surface = NonNullable<GarmentLook['surface']>;
/** kind: weave drawn in the shader. rough / sheen: how light sits on it. relief: strength of the weave. */
const SURFACE: Record<Surface, { kind: number; rough: number; sheen: number; relief: number; coat?: number }> = {
  jersey: { kind: 0, rough: 0.92, sheen: 0.35, relief: 0.35 }, heavyJersey: { kind: 0, rough: 0.94, sheen: 0.4, relief: 0.45 }, rib: { kind: 0, rough: 0.95, sheen: 0.4, relief: 0.5 },
  fleece: { kind: 1, rough: 0.98, sheen: 0.75, relief: 0.5 }, knit: { kind: 2, rough: 0.96, sheen: 0.6, relief: 1.1 }, poplin: { kind: 3, rough: 0.8, sheen: 0.15, relief: 0.25 },
  denim: { kind: 4, rough: 0.9, sheen: 0.1, relief: 0.7 }, twill: { kind: 4, rough: 0.86, sheen: 0.18, relief: 0.4 }, wool: { kind: 1, rough: 0.97, sheen: 0.6, relief: 0.75 },
  nylon: { kind: 3, rough: 0.46, sheen: 0.1, relief: 0.3 }, puffer: { kind: 3, rough: 0.4, sheen: 0.1, relief: 0.25 }, leather: { kind: 5, rough: 0.42, sheen: 0, relief: 0.8, coat: 0.25 },
  satin: { kind: 6, rough: 0.34, sheen: 0.5, relief: 0.1 }, corduroy: { kind: 7, rough: 0.95, sheen: 0.7, relief: 1.2 }, ribbed: { kind: 0, rough: 0.95, sheen: 0.5, relief: 0.4 },
};
const GLSL = /* glsl */ `
float hh(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y); }
/** Height of the weave at a point on the pattern (cm), 0-1. */
float weave(vec2 p){
  if(uKind==0){ vec2 q=p*vec2(7.,5.); float w=abs(fract(q.x)-.5)*2.; return .5+.5*sin((fract(q.y)+w*.5)*6.283)*(1.-w*.5); }
  if(uKind==1) return vn(p*7.)*.55+vn(p*19.)*.45;
  if(uKind==2){ vec2 q=p*vec2(2.,1.6); float w=abs(fract(q.x)-.5)*2.; float s=fract(q.y+w*.55); return smoothstep(0.,.45,s)*smoothstep(1.,.55,s)*(1.-.75*pow(w,4.)); }
  if(uKind==3){ vec2 q=p*11.; return .5+.25*sin(q.x*6.283)*step(.5,fract(q.y*.5))+.25*sin(q.y*6.283); }
  if(uKind==4) return .5+.5*sin((p.x*.9+p.y)*6.283*5.5);
  if(uKind==5) return smoothstep(.25,.75,vn(p*4.5))*.6+vn(p*11.)*.4;
  if(uKind==7) return pow(abs(sin(p.x*3.14159*2.6)),.6);
  return .5;
}`;

export type ViewMode = 'natural' | 'fit';
export function garmentMaterial(look: GarmentLook, fabric: FabricName, maps: { colour: THREE.Texture; bump: THREE.Texture }) {
  const s = SURFACE[look.surface ?? fabric] ?? SURFACE.jersey;
  const uniforms = { uKind: { value: s.kind }, uRelief: { value: s.relief }, uFit: { value: 0 } };
  const m = new THREE.MeshPhysicalMaterial({
    map: maps.colour, bumpMap: maps.bump, bumpScale: 2.4, roughness: s.rough, side: THREE.DoubleSide,
    sheen: s.sheen, sheenRoughness: 0.6, sheenColor: new THREE.Color(look.colour).lerp(new THREE.Color('#ffffff'), 0.12), clearcoat: s.coat ?? 0, clearcoatRoughness: 0.45,
    specularIntensity: s.rough > 0.8 ? 0.25 : 0.6,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cm; attribute vec2 fit; varying vec2 vCm; varying vec2 vFit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCm=cm; vFit=fit;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vCm; varying vec2 vFit; uniform int uKind; uniform float uRelief,uFit;\n${GLSL}`)
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        float px=max(length(dFdx(vCm)),length(dFdy(vCm))); vec2 fr=uKind==2?vec2(.12,.26):uKind==7?vec2(.1,.2):uKind==3?vec2(.014,.036):uKind==4?vec2(.035,.085):uKind==0?vec2(.03,.075):vec2(.05,.16); float fade=1.-smoothstep(fr.x,fr.y,px); float wv=weave(vCm);
        if(uKind==4) diffuseColor.rgb=mix(diffuseColor.rgb,mix(diffuseColor.rgb*.84,diffuseColor.rgb*1.02+vec3(.1,.105,.11)*uRelief,wv),fade*uRelief);
        else diffuseColor.rgb*=mix(1.,.85+.3*wv,fade*min(1.,uRelief));
        diffuseColor.rgb*=.965+.07*vn(vCm*.35);
        if(!gl_FrontFacing) diffuseColor.rgb*=.62;
        if(uFit>.001){
          // Fit map: orange where the fabric is stretched, blue where it stands away from the body.
          float tight=smoothstep(.24,.9,vFit.x), loose=smoothstep(.42,1.,vFit.y)*(1.-tight); vec3 calm=vec3(.80,.80,.77);
          vec3 fm=mix(mix(calm,vec3(.055,.26,.53),loose*.92),vec3(.80,.16,.035),tight); diffuseColor.rgb=mix(diffuseColor.rgb,fm,uFit); }`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        { vec2 dh=vec2(dFdx(wv),dFdy(wv))*fade*uRelief*.55*(1.-uFit*.7); vec3 sx=dFdx(vViewPosition),sy=dFdy(vViewPosition); vec3 r1=cross(sy,normal),r2=cross(normal,sx); float det=dot(sx,r1);
          vec3 gr=sign(det)*(dh.x*r1+dh.y*r2)*.09; normal=normalize(abs(det)*normal-gr); }`);
  };
  return Object.assign(m, { controls: uniforms });
}
export type GarmentMaterial = ReturnType<typeof garmentMaterial>;
