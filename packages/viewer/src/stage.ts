import * as THREE from 'three';

/** Photo-studio lighting built from emissive panels, so no HDR file has to be downloaded. */
export function studioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  s.background = new THREE.Color('#989896');
  const panel = (w: number, h: number, x: number, y: number, z: number, k: number, tint = '#ffffff') => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  panel(7, 9, -7, 4, 5, 4.6, '#fffaf3');
  panel(4, 9, 8, 2, 3, 1.9, '#f5f8ff');
  panel(9, 3, 0, 9, 0, 3.4);
  panel(3, 9, 6, 3, -7, 4.2, '#f9fbff');
  panel(3, 9, -7, 3, -6, 2.4, '#fffdf9');
  panel(20, 20, 0, -7, 0, 0.8, '#e2e1de');
  panel(12, 6, 1, -3, 9, 1.5); // low front fill, so trousers are as readable as tops
  const gen = new THREE.PMREMGenerator(renderer);
  const tex = gen.fromScene(s, 0.02).texture;
  gen.dispose();
  return tex;
}

/**
 * Khronos PBR Neutral without its first step. That step subtracts the 4 % mirror reflection of glossy materials, which
 * makes matt fabric too dark and too saturated. Without it a front-lit fabric shows the colour the shop specified.
 */
const FABRIC_TONE = /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure; float peak = max( color.r, max( color.g, color.b ) ); if ( peak < 0.76 ) return color;
  float d = 0.24, p = 1.0 - d * d / ( peak + d - 0.76 ); color *= p / peak; return mix( color, vec3( p ), 1.0 - 1.0 / ( 0.15 * ( peak - p ) + 1.0 ) );
}`;
export function configureRenderer(r: THREE.WebGLRenderer) {
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(/vec3 CustomToneMapping\( vec3 color \) \{ return color; \}/, FABRIC_TONE);
  r.toneMapping = THREE.CustomToneMapping;
  r.toneMappingExposure = 1.07;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.VSMShadowMap;
  r.outputColorSpace = THREE.SRGBColorSpace;
}

/** Key and rim lights plus a floor that only shows the contact shadow. Units are centimetres. */
export function addStudio(scene: THREE.Scene, env: THREE.Texture, shadowSize = 2048) {
  scene.environment = env;
  scene.environmentIntensity = 0.62;
  const key = new THREE.DirectionalLight('#fff9f1', 1.75);
  key.position.set(-120, 420, 210); key.target.position.set(0, 90, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(key.shadow.camera, { left: -110, right: 110, top: 130, bottom: -130, near: 60, far: 700 });
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.35; key.shadow.intensity = 0.62;
  // The blur is what costs time, so a smaller map gets a smaller blur of the same width on the floor.
  key.shadow.radius = 9 * shadowSize / 2048; key.shadow.blurSamples = Math.max(8, 16 * shadowSize / 2048);
  const rim = new THREE.DirectionalLight('#f4f8ff', 0.8);
  rim.position.set(200, 210, -240);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(260, 64), new THREE.ShadowMaterial({ opacity: 0.13 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(key, key.target, rim, floor);
  return { key, rim, floor };
}
