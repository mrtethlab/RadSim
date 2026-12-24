/* Light to reflect, for the rooms' models: a soft studio, one per renderer (a texture made by one
   renderer means nothing to another, and the animations have their own). */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const made = new WeakMap();
export function environment(renderer) {
  if (!renderer) return null;
  if (!made.has(renderer)) {
    const g = new THREE.PMREMGenerator(renderer);
    made.set(renderer, g.fromScene(new RoomEnvironment(), 0.04).texture);
    g.dispose();
  }
  return made.get(renderer);
}

/* A machine drawn to carry its own light in a dark bay takes the room's instead, with something to reflect. */
export function dress(renderer, ...groups) {
  const env = environment(renderer);
  for (const g of groups) g.traverse((o) => { const m = o.material; if (!m || !m.isMeshStandardMaterial || m.userData.dressed) return; m.userData.dressed = true; m.envMap = env; m.envMapIntensity = m.metalness > 0.4 ? 0.95 : 0.45; if (!m.emissiveMap && m.emissiveIntensity === 1 && m.emissive.getHex()) m.emissiveIntensity = 0.1; if (m.emissiveMap) m.color.setHex(0x0c0c0c); else m.color.multiplyScalar(0.94); m.needsUpdate = true; });
}
