/* ============================================================================
   A SITE'S OWN COORDINATES ON THE SKIN (the IV room and its film)

   `a` cm along the limb (toward the heart), `l` cm across it (lateral on the arm, radial on the hand), on
   the skin. On a limb `l` is arc length round it, so a vein on the side of the forearm sits on its side.
   The skin itself is found by a caster (core/skinField.js). Pure numbers: no three.js. Units: cm; the
   features' radii and depths mm, as data/iv.json has them.
   ============================================================================ */
export const v3 = { add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; } };

export const STEP = 0.2;             // cm between a path's points
/* A path as a vessel runs: through every point the data gives, curving between them, and wandering a
   millimetre from side to side where those are far apart (seed: which way). Points STEP apart. */
export function vesselPath(path, seed = 0, wander = 0.09) {
  const n = path.length, at = (i) => (i < 0 ? [2 * path[0][0] - path[1][0], 2 * path[0][1] - path[1][1]] : i >= n ? [2 * path[n - 1][0] - path[n - 2][0], 2 * path[n - 1][1] - path[n - 2][1]] : path[i]);
  const fine = [];
  for (let i = 0; i < n - 1; i++) {
    const p = [at(i - 1), at(i), at(i + 1), at(i + 2)], k = [0]; for (let j = 0; j < 3; j++) k.push(k[j] + Math.max(1e-3, Math.sqrt(Math.hypot(p[j + 1][0] - p[j][0], p[j + 1][1] - p[j][1]))));
    const L = Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]), nx = -(p[2][1] - p[1][1]) / (L || 1), ny = (p[2][0] - p[1][0]) / (L || 1), waves = Math.max(1, Math.round(L / 3.4)), w = wander * Math.min(1, L / 4), m = Math.max(8, Math.ceil(L / 0.05));
    for (let j = 0; j < m; j++) {
      const u = j / m, t = k[1] + (k[2] - k[1]) * u, mix = (A, B, a, b) => [0, 1].map((q) => ((b - t) * A[q] + (t - a) * B[q]) / (b - a));
      const a1 = mix(p[0], p[1], k[0], k[1]), a2 = mix(p[1], p[2], k[1], k[2]), a3 = mix(p[2], p[3], k[2], k[3]), b1 = mix(a1, a2, k[0], k[2]), b2 = mix(a2, a3, k[1], k[3]), c = mix(b1, b2, k[1], k[2]);
      const s = w * (Math.sin(2 * Math.PI * waves * u + seed) - Math.sin(seed)) * Math.sin(Math.PI * u) ** 0.5 * 0.75;
      fine.push([c[0] + nx * s, c[1] + ny * s]);
    }
  }
  fine.push(path[n - 1].slice());
  const out = [fine[0]]; let gone = 0;
  for (let i = 1; i < fine.length; i++) {
    const a = fine[i - 1], b = fine[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let from = 0; while (gone + d - from >= STEP) { from += STEP - gone; gone = 0; out.push([a[0] + (b[0] - a[0]) * from / d, a[1] + (b[1] - a[1]) * from / d]); } gone += d - from;
  }
  const last = out[out.length - 1], end = fine[fine.length - 1]; if (Math.hypot(last[0] - end[0], last[1] - end[1]) > STEP / 2 || out.length < 2) out.push(end); else out[out.length - 1] = end;
  return out;
}

/* Distance (cm) from (a, l) to a feature's path, where on it, and its direction there; across: signed, to the
   left of the way the blood flows (toward +l for a vein running up the arm). */
export function nearest(f, a, l) {
  let best = { d: Infinity, i: 0 };
  for (let i = 0; i < f.pts.length; i++) { const d = Math.hypot(f.pts[i][0] - a, f.pts[i][1] - l); if (d < best.d) best = { d, i }; }
  const i0 = Math.max(0, best.i - 2), i1 = Math.min(f.pts.length - 1, best.i + 2);
  const t = [f.pts[i1][0] - f.pts[i0][0], f.pts[i1][1] - f.pts[i0][1]], tl = Math.hypot(...t) || 1, tan = [t[0] / tl, t[1] / tl], dp = [a - f.pts[best.i][0], l - f.pts[best.i][1]];
  return { dist: best.d, at: f.pts[best.i], tan, across: -dp[0] * tan[1] + dp[1] * tan[0], i: best.i };
}
export const minDist = (pts, a, l) => (pts && pts.length ? Math.min(...pts.map((p) => Math.hypot(p[0] - a, p[1] - l))) : Infinity);

/* site: one of iv.json's; caster: the skin, in the world; pose: { rot (row by row), center } of the limb's own
   frame in the world, which the site's frame is given in. */
export function buildGeometry(site, siteKey, caster, pose) {
  const fr = site.frame, O = fr.origin, Ax = v3.norm(fr.along), R = pose.rot || [1, 0, 0, 0, 1, 0, 0, 0, 1], C = pose.center || [0, 0, 0];
  let L = v3.norm(v3.sub(fr.lateral, v3.mul(Ax, v3.dot(fr.lateral, Ax)))), N = v3.norm(v3.cross(Ax, L));
  if (v3.dot(N, fr.outward) < 0) N = v3.mul(N, -1);
  L = v3.norm(v3.cross(N, Ax)); if (v3.dot(L, fr.lateral) < 0) L = v3.mul(L, -1);
  const wrap = site.subject !== 'hand';
  const turn = (d) => [R[0] * d[0] + R[1] * d[1] + R[2] * d[2], R[3] * d[0] + R[4] * d[1] + R[5] * d[2], R[6] * d[0] + R[7] * d[1] + R[8] * d[2]];
  const toWorld = (p) => v3.add(turn(p), C);
  const fromWorld = (w) => { const d = v3.sub(w, C); return [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]]; };
  // the skin from a point of the limb's own frame, along a direction of it
  const cast = (p, d) => fromWorld(caster.skinPoint(toWorld(p), turn(d)));
  const centre = (a) => v3.add(O, v3.mul(Ax, a)), rCache = new Map();
  // (measured every half centimetre and evenly between, or what lies on a tapering limb would step sideways)
  const radiusOf = (k) => { if (!rCache.has(k)) { const c = centre(k / 2); rCache.set(k, Math.max(1.2, Math.hypot(...v3.sub(cast(c, N), c)))); } return rCache.get(k); };
  const radiusAt = (a) => { const k = Math.floor(a * 2), u = a * 2 - k, r = radiusOf(k); return u ? r + (radiusOf(k + 1) - r) * u : r; };
  const from = (a, l) => { if (!wrap) return [v3.add(centre(a), v3.add(v3.mul(L, l), v3.mul(N, -1.5))), N]; const phi = l / radiusAt(a); return [centre(a), v3.add(v3.mul(N, Math.cos(phi)), v3.mul(L, Math.sin(phi)))]; };
  // (a hand is not round: its skin is what is met from over its back, on the fingers too; null in a gap)
  // (looked up from a millimetre's grid, each of its points cast once)
  const drops = new Map(), down = turn(v3.mul(N, -1)), above = (a, l) => toWorld(v3.add(centre(a), v3.add(v3.mul(L, l), v3.mul(N, 8)))), node = (i, j) => { const k = i * 4096 + j; let h = drops.get(k); if (h === undefined) { const q = caster.hits(above(i / 10, j / 10), down, 13); drops.set(k, h = q.length > 1 ? q[0] : -1); } return h; };
  const over = (a, l) => {
    const i = Math.floor(a * 10), j = Math.floor(l * 10), u = a * 10 - i, v = l * 10 - j, A = node(i, j), B = node(i + 1, j), E = node(i, j + 1), F = node(i + 1, j + 1); let h = -1;
    if (A > 0 && B > 0 && E > 0 && F > 0 && Math.max(A, B, E, F) - Math.min(A, B, E, F) < 0.6) h = (A * (1 - u) + B * u) * (1 - v) + (E * (1 - u) + F * u) * v; else h = node(Math.round(a * 10), Math.round(l * 10));
    return h > 0 ? v3.add(above(a, l), v3.mul(down, h)) : null;
  };
  const kept = new Map();
  const worldAt = (a, l) => { const k = a.toFixed(3) + ',' + l.toFixed(3); let w = kept.get(k); if (!w) { const [p, d] = from(a, l); w = (!wrap && over(a, l)) || caster.skinPoint(toWorld(p), turn(d)); if (kept.size > 20000) kept.clear(); kept.set(k, w); } return w; };
  // did the search at (a, l) find skin at all (off the limb's edge it returns where it started)
  const foundAt = (a, l) => Math.hypot(...v3.sub(worldAt(a, l), toWorld(from(a, l)[0]))) > 0.05;
  const paramOf = (p) => { const a = v3.dot(v3.sub(p, O), Ax); if (!wrap) return { a, l: v3.dot(v3.sub(p, O), L) }; const v = v3.sub(p, centre(a)); return { a, l: Math.atan2(v3.dot(v, L), v3.dot(v, N)) * radiusAt(a) }; };
  // the outward normal at (a, l), world, from the surface's own tangents
  const normalAt = (a, l) => {
    const p = worldAt(a, l), n = v3.norm(v3.cross(v3.sub(worldAt(a + 0.3, l), worldAt(a - 0.3, l)), v3.sub(worldAt(a, l + 0.3), worldAt(a, l - 0.3))));
    return v3.dot(n, v3.sub(p, toWorld(wrap ? centre(a) : v3.add(centre(a), v3.mul(N, -3))))) < 0 ? v3.mul(n, -1) : n;
  };
  /* Where a line laid from the site comes to rest: it does not hang off the side of a round limb but keeps to the
     top of it, and off a hand along the back of a finger, not down between two. w: a point of it in the world;
     k: 0 where it is held (at the hub), 1 where it lies free. */
  const up = Math.atan2(turn(L)[1], turn(N)[1]);
  /* The one finger it goes along: the highest skin near where its far end comes (lead), followed both ways. */
  let along = null; const height = (a, l) => { const w = over(a, l); return w ? v3.dot(v3.sub(w, C), turn(N)) : -Infinity; };
  const crest = (a, l, reach, pull) => { let best = l, high = -Infinity; for (let d = -reach; d <= reach + 0.01; d += 0.05) { const s = height(a, l + d) - pull * d * d; if (s > high) { high = s; best = l + d; } } return best; };
  const lead = (w) => {
    if (wrap) return; const { l } = paramOf(fromWorld(w)), key = l.toFixed(2); if (along?.key === key) return;
    const p = new Map(), s = crest(-6, l, 1.6, 0.15); p.set(-24, s);
    for (const e of [1, -1]) { let q = s; for (let i = -24 + e; i <= -8 && i >= -56; i += e) { if (height(i / 4, q) === -Infinity) { p.set(i, q); continue; } q += Math.max(-0.12, Math.min(0.12, crest(i / 4, q, 0.35, 0.4) - q)); p.set(i, q); } }
    along = { key, p };
  };
  const lineAt = (a) => { const i = Math.max(-56, Math.min(-8, a * 4)), k = Math.floor(i), u = i - k, x = along.p.get(k), y = along.p.get(k + 1) ?? x; return x + (y - x) * u; };
  const onTop = (w, k = 1) => { if (!(k > 0)) return w; const { a, l } = paramOf(fromWorld(w)); if (!wrap) return along ? over(a, l + k * (lineAt(a) - l)) || w : w; const r = radiusAt(a), top = up * r, most = 0.55 * r, to = top + most * Math.tanh((l - top) / most); return worldAt(a, l + (to - l) * k); };
  const feats = [
    ...site.veins.map((v, i) => { const pts = vesselPath(v.path, 1.3 + i * 2.1), on = (p) => { const n = nearest({ pts }, p[0], p[1]); return n.dist < 0.3 ? n.at : p; }; return { ...v, kind: 'vein', pts, valves: (v.valves || []).map(on), joins: v.joins || [] }; }),
    ...(site.distractors || []).map((d) => ({ ...d, pts: vesselPath(d.path, 0, 0) })),
  ];
  return { site, siteKey, O, Ax, L, N, wrap, centre, worldAt, foundAt, toWorld, fromWorld, turn, paramOf, normalAt, radiusAt, feats, cast, over, lead, onTop };
}

/* A ring round the limb at `a`, for a strap: the middle of the limb there, and directions round it from the
   site's own side. On the hand's flat frame the middle is halfway through, back to front and side to side. */
export function ringAt(G, a) {
  let c = G.centre(a);
  if (!G.wrap) {
    const d = G.fromWorld(G.worldAt(a, 0)), p = G.cast(v3.sub(d, v3.mul(G.N, 0.2)), v3.mul(G.N, -1)); c = v3.mul(v3.add(d, p), 0.5);
    c = v3.mul(v3.add(G.cast(c, G.L), G.cast(c, v3.mul(G.L, -1))), 0.5);
  }
  return { c, at: (phi, along = 0) => { const d = v3.add(v3.mul(G.N, Math.cos(phi)), v3.mul(G.L, Math.sin(phi))); return { p: G.toWorld(G.cast(v3.add(c, v3.mul(G.Ax, along)), d)), d: G.turn(d) }; } };
}
