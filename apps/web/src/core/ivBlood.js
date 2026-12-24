/* ============================================================================
   BLOOD IN THE FLUSH — a small fluid simulation of what is in the barrel (iv.js draws it).

   The syringe holds saline. Pulling the plunger back draws blood in through the tip: a thin jet
   that runs up the barrel, curls over on itself, sinks (blood is heavier than saline) and slowly
   mixes in; pushing sends it back out of the same hole.

   One lengthwise section of the barrel, tip wall at x = 0, plunger at x = L, walls at y = 0 and H
   (cm, s). On it: the incompressible Navier-Stokes equations for the liquid and how much of each
   cell is blood, c (0 saline, 1 blood).

   The plunger moves, so the grid moves with it: always nx cells between the tip and the plunger,
   each dx = L/nx wide. Flow through a cell's side is counted relative to that side, and the liquid
   is conserved to rounding: the blood in the barrel is the blood that came in less what went out,
   and saline drawn into saline stays saline (test/ivBlood.test.js).

   Each step: the velocity is carried along by itself (semi-Lagrangian), gravity pulls on the blood,
   viscosity slows it, a little of the swirl the grid loses is put back (vorticity confinement), and
   the pressure makes it divergence-free. That is solved outright, not iterated: a cosine transform
   across the barrel leaves a tridiagonal system along it for each mode. Then the blood is carried by
   second-order fluxes with a limiter, which keep the edge of the jet sharp and never leave 0..1.
   ============================================================================ */

export function createBarrel({ nx = 96, ny = 24, H = 1.45, L = 2.75, tip = 0.2, nu = 0.012, D = 0.0035, sink = 16, swirl = 3.5, wobble = 0.35, seed = 1 } = {}) {
  const dy = H / ny, u = new Float64Array((nx + 1) * ny), v = new Float64Array(nx * (ny + 1)), c = new Float64Array(nx * ny);
  const u2 = new Float64Array(u.length), v2 = new Float64Array(v.length), c2 = new Float64Array(c.length), w = new Float64Array(nx * ny), p = new Float64Array(nx * ny);
  const U = (i, j) => i * ny + j, V = (i, j) => i * (ny + 1) + j, C = (i, j) => i * ny + j;
  const S = { nx, ny, H, L, u, v, c, t: 0, inMl: 0 };

  // the hole in the tip: a parabola across it, scaled so that what goes through it is what the plunger moves
  const hole = new Float64Array(ny); let sum = 0;
  for (let j = 0; j < ny; j++) { const y = ((j + 0.5) * dy - H / 2) / (Math.max(tip, 2.2 * dy) / 2); hole[j] = Math.max(0, 1 - y * y); sum += hole[j]; }
  for (let j = 0; j < ny; j++) hole[j] *= ny / sum;

  // cosines across the barrel, and the tridiagonal's fixed parts
  const cosT = new Float64Array(ny * ny), lam = new Float64Array(ny), hat = new Float64Array(nx * ny), cp = new Float64Array(nx), dp = new Float64Array(nx);
  for (let k = 0; k < ny; k++) { lam[k] = (2 - 2 * Math.cos(Math.PI * k / ny)) / (dy * dy); for (let j = 0; j < ny; j++) cosT[k * ny + j] = Math.cos(Math.PI * k * (j + 0.5) / ny); }

  // the pressure whose gradient takes the divergence out of u, v (its own scale: dt is in it)
  function project(dx) {
    for (let i = 0; i < nx; i++) for (let k = 0; k < ny; k++) {
      let s = 0; for (let j = 0; j < ny; j++) s += ((u[U(i + 1, j)] - u[U(i, j)]) / dx + (v[V(i, j + 1)] - v[V(i, j)]) / dy) * cosT[k * ny + j];
      hat[C(i, k)] = s * (k ? 2 : 1) / ny;
    }
    const a = 1 / (dx * dx);
    for (let k = 0; k < ny; k++) {
      if (!k) {                                     // the mean across the barrel: integrated along it
        let q = 0, P = 0; for (let i = 0; i < nx; i++) { const r = hat[C(i, 0)]; hat[C(i, 0)] = P; q += r * dx; P += q * dx; }
        continue;
      }
      for (let i = 0; i < nx; i++) {
        const lo = i ? a : 0, hi = i < nx - 1 ? a : 0, b = -(lo + hi) - lam[k], m = b - lo * (i ? cp[i - 1] : 0);
        cp[i] = hi / m; dp[i] = (hat[C(i, k)] - lo * (i ? dp[i - 1] : 0)) / m;
      }
      for (let i = nx - 1, x = 0; i >= 0; i--) { x = dp[i] - (i < nx - 1 ? cp[i] * x : 0); hat[C(i, k)] = x; }
    }
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { let s = 0; for (let k = 0; k < ny; k++) s += hat[C(i, k)] * cosT[k * ny + j]; p[C(i, j)] = s; }
    for (let i = 1; i < nx; i++) for (let j = 0; j < ny; j++) u[U(i, j)] -= (p[C(i, j)] - p[C(i - 1, j)]) / dx;
    for (let i = 0; i < nx; i++) for (let j = 1; j < ny; j++) v[V(i, j)] -= (p[C(i, j)] - p[C(i, j - 1)]) / dy;
  }
  // what the walls, the tip and the plunger do to the velocity
  function edges(speed) {
    for (let j = 0; j < ny; j++) { u[U(0, j)] = speed * hole[j]; u[U(nx, j)] = speed; }
    for (let i = 0; i < nx; i++) { v[V(i, 0)] = 0; v[V(i, ny)] = 0; }
  }
  const lerp2 = (f, stride, ni, nj, x, y) => {      // bilinear in a grid of ni by nj points
    x = Math.max(0, Math.min(ni - 1, x)); y = Math.max(0, Math.min(nj - 1, y));
    const i = Math.min(ni - 2, x | 0), j = Math.min(nj - 2, y | 0), s = x - i, t = y - j, a = i * stride + j, b = a + stride;
    return (f[a] * (1 - t) + f[a + 1] * t) * (1 - s) + (f[b] * (1 - t) + f[b + 1] * t) * s;
  };
  const uAt = (x, y, dx) => lerp2(u, ny, nx + 1, ny, x / dx, y / dy - 0.5);
  const vAt = (x, y, dx) => lerp2(v, ny + 1, nx, ny + 1, x / dx - 0.5, y / dy);

  function flow(dt, dx0, dx1, speed, gx, gy) {
    // carried along by itself, from the grid as it was to the grid as it is
    for (let i = 0; i <= nx; i++) for (let j = 0; j < ny; j++) { const x = i * dx1, y = (j + 0.5) * dy, a = uAt(x, y, dx0), b = vAt(x, y, dx0); u2[U(i, j)] = uAt(x - a * dt, y - b * dt, dx0); }
    for (let i = 0; i < nx; i++) for (let j = 0; j <= ny; j++) { const x = (i + 0.5) * dx1, y = j * dy, a = uAt(x, y, dx0), b = vAt(x, y, dx0); v2[V(i, j)] = vAt(x - a * dt, y - b * dt, dx0); }
    // the blood's weight, and viscosity (no slip at the walls)
    const kx = Math.min(0.24, nu * dt / (dx1 * dx1)), ky = Math.min(0.24, nu * dt / (dy * dy));
    for (let i = 1; i < nx; i++) for (let j = 0; j < ny; j++) {
      const k = U(i, j), m = u2[k], a = j ? u2[k - 1] : -m, b = j < ny - 1 ? u2[k + 1] : -m;
      u[k] = m + kx * (u2[k - ny] + u2[k + ny] - 2 * m) + ky * (a + b - 2 * m) + dt * gx * sink * 0.5 * (c[C(i, j)] + c[C(i - 1, j)]);
    }
    for (let i = 0; i < nx; i++) for (let j = 1; j < ny; j++) {
      const k = V(i, j), m = v2[k], a = i ? v2[k - ny - 1] : -m, b = i < nx - 1 ? v2[k + ny + 1] : -m;
      v[k] = m + kx * (a + b - 2 * m) + ky * (v2[k - 1] + v2[k + 1] - 2 * m) + dt * gy * sink * 0.5 * (c[C(i, j)] + c[C(i, j - 1)]);
    }
    // the swirl the grid smooths away, given back to the swirls that are there
    if (swirl) {
      for (let i = 1; i < nx - 1; i++) for (let j = 1; j < ny - 1; j++)
        w[C(i, j)] = (v2[V(i + 1, j)] + v2[V(i + 1, j + 1)] - v2[V(i - 1, j)] - v2[V(i - 1, j + 1)]) / (4 * dx1) - (u2[U(i, j + 1)] + u2[U(i + 1, j + 1)] - u2[U(i, j - 1)] - u2[U(i + 1, j - 1)]) / (4 * dy);
      for (let i = 2; i < nx - 2; i++) for (let j = 2; j < ny - 2; j++) {
        const a = (Math.abs(w[C(i + 1, j)]) - Math.abs(w[C(i - 1, j)])) / (2 * dx1), b = (Math.abs(w[C(i, j + 1)]) - Math.abs(w[C(i, j - 1)])) / (2 * dy), n = Math.hypot(a, b) + 1e-3, f = swirl * Math.min(dx1, dy) * w[C(i, j)] * dt / n;
        u[U(i, j)] += 0.5 * f * b; u[U(i + 1, j)] += 0.5 * f * b; v[V(i, j)] -= 0.5 * f * a; v[V(i, j + 1)] -= 0.5 * f * a;
      }
    }
    // a jet is never quite straight: it leans one way and then the other as it comes in
    if (speed > 0.02 && wobble) { const a = wobble * speed * ny / (tip / dy) * (Math.sin(S.t * 5.3 + seed) + 0.6 * Math.sin(S.t * 11.7 + 2 * seed)) * 0.25; for (let i = 0; i < 3; i++) for (let j = 1; j < ny; j++) v[V(i, j)] += a * 0.5 * (hole[j] + hole[j - 1]) / (ny / 4); }
    edges(speed); project(dx1);
  }

  const lim = (a, b) => (a * b <= 0 ? 0 : (a > 0 ? 1 : -1) * Math.min(2 * Math.abs(a), 2 * Math.abs(b), 0.5 * Math.abs(a + b)));   // (monotonized central)
  // the blood through one side, a to b the way it flows, with the cell before and the one after; k: the share of a cell crossed
  const face = (before, up, down, k) => up + 0.5 * (1 - k) * lim(up - before, down - up);
  function carry(dt, dx0, dx1, dxp, speed, inlet) {
    c2.fill(0);
    const V0 = dx0 * dy, V1 = dx1 * dy;
    for (let i = 0; i <= nx; i++) for (let j = 0; j < ny; j++) {
      const q = (u[U(i, j)] - speed * i / nx) * dy * dt; if (!q) continue;          // past a side that is itself moving
      const k = Math.min(1, Math.abs(q) / V0); let f;
      if (q > 0) f = i === 0 ? inlet : i === nx ? 0 : face(i > 1 ? c[C(i - 2, j)] : c[C(0, j)], c[C(i - 1, j)], c[C(i, j)], k);
      else f = i === nx ? 0 : i === 0 ? c[C(0, j)] : face(i < nx - 1 ? c[C(i + 1, j)] : c[C(i, j)], c[C(i, j)], c[C(i - 1, j)], k);
      if (i > 0) c2[C(i - 1, j)] -= q * f; if (i < nx) c2[C(i, j)] += q * f; if (i === 0) S.inMl += q * f;
    }
    for (let i = 0; i < nx; i++) for (let j = 1; j < ny; j++) {
      const q = v[V(i, j)] * dxp * dt; if (!q) continue;
      const k = Math.min(1, Math.abs(q) / V0);
      const f = q > 0 ? face(j > 1 ? c[C(i, j - 2)] : c[C(i, 0)], c[C(i, j - 1)], c[C(i, j)], k) : face(j < ny - 1 ? c[C(i, j + 1)] : c[C(i, j)], c[C(i, j)], c[C(i, j - 1)], k);
      c2[C(i, j - 1)] -= q * f; c2[C(i, j)] += q * f;
    }
    if (D) {                                        // and the slow mixing in
      const kx = D * dt * dy / dx1, ky = D * dt * dx1 / dy;
      for (let i = 1; i < nx; i++) for (let j = 0; j < ny; j++) { const q = kx * (c[C(i - 1, j)] - c[C(i, j)]); c2[C(i - 1, j)] -= q; c2[C(i, j)] += q; }
      for (let i = 0; i < nx; i++) for (let j = 1; j < ny; j++) { const q = ky * (c[C(i, j - 1)] - c[C(i, j)]); c2[C(i, j - 1)] -= q; c2[C(i, j)] += q; }
    }
    for (let k = 0; k < c.length; k++) c[k] = (c[k] * V0 + c2[k]) / V1;
  }

  // the barrel as one mixture: what comes in is spread through it, what goes out goes at its own strength
  function mixed(L0, L1, inlet) {
    const dA = (L1 - L0) * H; if (dA > 0) { for (let k = 0; k < c.length; k++) c[k] = (c[k] * L0 + inlet * (L1 - L0)) / L1; S.inMl += inlet * dA; return; }
    let m = 0; for (const x of c) m += x; S.inMl += dA * m / c.length;
  }
  const SHORT = 0.45, MOST = 90;                    // cm; steps for the blood in one for the liquid

  /* On by dt: the plunger to L cm from the tip, the liquid that comes in `inlet` blood (0..1), gravity
     along the section as [toward the plunger, toward y = H], 1 for all of it. */
  S.step = (dt, Lto = S.L, { inlet = 1, g = [0, -1] } = {}) => {
    Lto = Math.max(0.02, Lto); if (!(dt > 0)) return S;
    // (all but empty there is no room for a flow: what is left is one mixture, that only comes and goes)
    if (Math.min(S.L, Lto) < SHORT) { u.fill(0); v.fill(0); mixed(S.L, Lto, inlet); S.L = Lto; S.t += dt; return S; }
    let left = dt, n = Math.max(1, Math.min(4, Math.ceil(dt / 0.02)));
    const speed = (Lto - S.L) / dt;
    for (; n > 0; n--) {
      const h = left / n, L0 = S.L, L1 = n === 1 ? Lto : L0 + speed * h, dxp = L1 / nx; left -= h;
      flow(h, L0 / nx, dxp, speed, g[0], g[1]);
      // as many steps for the blood as keep it from crossing more than part of a cell in one
      let top = 0;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const q = Math.max(Math.abs(u[U(i, j)] - speed * i / nx), Math.abs(u[U(i + 1, j)] - speed * (i + 1) / nx)) / Math.min(L0, L1) * nx + Math.max(Math.abs(v[V(i, j)]), Math.abs(v[V(i, j + 1)])) / dy; if (q > top) top = q; }
      const m = Math.max(1, Math.ceil(h * top / 0.45));
      if (m > MOST) mixed(L0, L1, inlet); else for (let k = 0; k < m; k++) carry(h / m, (L0 + (L1 - L0) * k / m) / nx, (L0 + (L1 - L0) * (k + 1) / m) / nx, dxp, speed, inlet);
      S.L = L1; S.t += h;
    }
    return S;
  };
  S.reset = (L1 = S.L) => { u.fill(0); v.fill(0); c.fill(0); S.L = L1; S.t = 0; S.inMl = 0; return S; };
  // the blood in the section (cm², its area), how it is spread, and the largest divergence left
  S.blood = () => { let s = 0; for (const x of c) s += x; return s * (S.L / nx) * dy; };
  S.mean = () => { let s = 0, x = 0, y = 0; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const q = c[C(i, j)]; s += q; x += q * (i + 0.5); y += q * (j + 0.5); } return s ? [x / s * S.L / nx, y / s * dy] : [0, H / 2]; };
  S.divergence = () => { const dx = S.L / nx; let m = 0; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) m = Math.max(m, Math.abs((u[U(i + 1, j)] - u[U(i, j)]) / dx + (v[V(i, j + 1)] - v[V(i, j)]) / dy)); return m; };
  // into one channel of a texture nx wide and ny high
  S.paint = (out, channel, stride) => { for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) out[(j * nx + i) * stride + channel] = Math.max(0, Math.min(255, c[C(i, j)] * 255 + 0.5)) | 0; };
  return S;
}
