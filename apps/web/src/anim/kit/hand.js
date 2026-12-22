import * as THREE from 'three';

const D = Math.PI / 180;

/* ---------------------------------------------------------------- a gloved hand
   Built of capsules, jointed: its frame at the wrist, +z toward the fingers, +y the back of the
   hand, +x the thumb's side for a right hand (side 1; -1 a left). pose({ f: [[mcp, pip, dip] x 4],
   thumb: [abd, mcp, ip] }) in degrees, flexion toward the palm. tip(i) the pad of finger i (0
   index .. 3 little, 4 the thumb). A cuffed sleeve runs back from the wrist. */
export function gloveHand(mat, sleeveMat, side = 1) {   // sleeveMat null: no sleeve
  const g = new THREE.Group();
  const inner = new THREE.Group(); inner.scale.x = side; g.add(inner);
  const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), mat);
  palm.scale.set(4.0, 1.35, 5.0); palm.position.set(0.1, 0, 4.4); inner.add(palm);
  const heel = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat);
  heel.scale.set(3.2, 1.6, 2.4); heel.position.set(0.3, -0.2, 1.6); inner.add(heel);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.2, 3, 24), mat);
  cuff.scale.set(1, 1, 0.62); cuff.rotation.x = Math.PI / 2; cuff.position.set(0.2, 0, -0.6); inner.add(cuff);
  if (sleeveMat) {
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.2, 22, 24), sleeveMat);
  sleeve.scale.set(1, 1, 0.75); sleeve.rotation.x = Math.PI / 2; sleeve.position.set(0.2, 0, -12.5); inner.add(sleeve);
  }
  const fingers = [];
  const FD = [[2.5, 8.2, 0.82, [4.2, 2.5, 2.0]], [0.75, 8.6, 0.85, [4.6, 2.9, 2.2]], [-1.0, 8.3, 0.8, [4.3, 2.7, 2.1]], [-2.6, 7.6, 0.7, [3.3, 2.0, 1.8]]];
  const chain = (parent, r, lens) => {
    const joints = [];
    let at = parent;
    for (let i = 0; i < lens.length; i++) {
      const j = new THREE.Group(); at.add(j); joints.push(j);
      const L = lens[i], rr = r * (1 - i * 0.07);
      const seg = new THREE.Mesh(new THREE.CapsuleGeometry(rr, Math.max(0.01, L - rr * 1.2), 6, 14), mat);
      seg.rotation.x = Math.PI / 2; seg.position.z = L / 2; seg.scale.set(1, 1, 0.86); j.add(seg);
      const nxt = new THREE.Group(); nxt.position.z = L; j.add(nxt);
      at = nxt;
    }
    const tip = new THREE.Object3D(); tip.position.set(0, -r * 0.55, -r * 0.35); at.add(tip);
    return { joints, tip };
  };
  for (const [x, z, r, lens] of FD) {
    const base = new THREE.Group(); base.position.set(x, 0.1, z); inner.add(base);
    fingers.push(chain(base, r, lens));
  }
  const tb = new THREE.Group(); tb.position.set(2.9, -0.6, 2.4); inner.add(tb);
  const thumb = chain(tb, 1.0, [3.6, 3.0, 2.5]);
  function pose({ f = [[10, 15, 8], [10, 15, 8], [12, 18, 10], [14, 20, 10]], thumb: th = [40, 10, 10], spread = 0 } = {}) {
    fingers.forEach((fg, i) => {
      fg.joints.forEach((j, k) => { j.rotation.set(f[i][k] * D, k === 0 ? (1.5 - i) * spread * D : 0, 0); });
    });
    // the thumb: out from the palm (abduction), then curled across it
    // (rolled first so its pad faces the fingers, then bent toward the palm, then swung out)
    thumb.joints[0].rotation.order = 'YXZ';
    thumb.joints[0].rotation.set(18 * D, (28 + th[0] * 0.5) * D, -65 * D);
    thumb.joints[1].rotation.set(th[1] * D, 0, 0);
    thumb.joints[2].rotation.set(th[2] * D, 0, 0);
  }
  pose();
  const tip = (i) => (i === 4 ? thumb.tip : fingers[i].tip);
  /* Put the hand so the pad of finger i lands on `at`, its frame turned so +z (toward the
     fingers) points along `fwd` and +y (the back) along `up`. */
  function place(i, at, fwd, up) {
    const z = new THREE.Vector3(...fwd).normalize();
    const y0 = new THREE.Vector3(...up);
    const x = new THREE.Vector3().crossVectors(y0, z).normalize();
    const y = new THREE.Vector3().crossVectors(z, x).normalize();
    g.matrixAutoUpdate = true;
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    g.position.set(0, 0, 0); g.updateMatrixWorld(true);
    const p = new THREE.Vector3(); tip(i).getWorldPosition(p);
    const parentInv = g.parent ? new THREE.Matrix4().copy(g.parent.matrixWorld).invert() : new THREE.Matrix4();
    const want = new THREE.Vector3(...at).applyMatrix4(parentInv), have = p.applyMatrix4(parentInv);
    g.position.copy(want.sub(have));
    g.updateMatrixWorld(true);
  }
  return { group: g, pose, place, tip };
}
