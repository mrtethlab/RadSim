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
