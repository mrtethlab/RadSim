/* The order see-through objects are drawn in, farthest first, without ties decided by rounding.
   three.js sorts them by the depth of their centres to the last bit; two that share a centre (a
   shell and its lining, a vial and its liquid) differ only by rounding, so their order swapped from
   frame to frame and the pair flickered. Here depths within a millionth of a centimetre are the
   same, and the order they were made in decides. (No coarser: two centres a real distance apart
   would swap each time one crossed from one step to the next.) For renderer.setTransparentSort. */
const STEP = 1e6;                                 // per cm (an item's z is its depth along the view, cm)
export function drawOrder(a, b) {
  return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder
    || Math.round(b.z * STEP) - Math.round(a.z * STEP) || a.id - b.id;
}
