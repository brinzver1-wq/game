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
  panel(20, 20, 0, -7, 0, 0.7, '#dcdad6');
  const gen = new THREE.PMREMGenerator(renderer);
  const tex = gen.fromScene(s, 0.02).texture;
  gen.dispose();
  return tex;
}

export function configureRenderer(r: THREE.WebGLRenderer) {
  // Khronos PBR Neutral: made for product pages, keeps fabric colours close to their real value.
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = 1;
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
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.35; key.shadow.radius = 9; key.shadow.blurSamples = 16; key.shadow.intensity = 0.62;
  const rim = new THREE.DirectionalLight('#f4f8ff', 0.8);
  rim.position.set(200, 210, -240);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(260, 64), new THREE.ShadowMaterial({ opacity: 0.13 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(key, key.target, rim, floor);
  return { key, rim, floor };
}
