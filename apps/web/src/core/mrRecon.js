/* ============================================================================
   MR IMAGE FORMATION — the slice is measured in k-space, not looked up.

   simulateSlice() does to the anatomy what the scanner does:
     1  the slice is sampled finely through its thickness (partial volume is an average of what
        each tissue GIVES, not of what it is), water and fat apart
     2  whatever lies outside the field in the PHASE direction folds back in: the wrap-around; in
        the read direction the receiver's filter cuts it off
     3  the object is Fourier transformed and only the lines the protocol acquires are kept, each
        fast-spin-echo line weighted by the decay at its own echo time (blur), fat displaced along
        the readout by its chemical shift, moving parts given the phase of where they were when
        that line was read (ghosts)
     4  noise goes into k-space, as much as the voxel, the bandwidth and the averages earn
     5  zero-filled to the display matrix and transformed back: Gibbs ringing, blur and the rest
        come out of the arithmetic; nothing is painted on.

   COORDINATES. The patient's, in mm, as DICOM has them: +x left, +y posterior, +z superior. A
   volume's voxel (i, j, k) is at origin + spacing (i, j, k). A slice is { c, r, q, n }: its centre,
   the image's right, the image's down, and the normal.
   ============================================================================ */
import { derive, signalTable, echoAt, snrFactor, T2_NODES, SPIN_ECHO, THREE_D } from './mrSequence.js';
import { GAMMA_MHZ, fatShiftHz, fieldIndex, FAT } from './mrTissue.js';

/* ---- the transform: radix 2, in place, on split arrays ---- */
const plans = new Map();
function plan(n) {
  if (plans.has(n)) return plans.get(n);
  const rev = new Uint32Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  let bits = 0; while (1 << bits < n) bits++;
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; }
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  const p = { rev, cos, sin }; plans.set(n, p); return p;
}
export function fft(re, im, inverse = false) {
  const n = re.length, { rev, cos, sin } = plan(n), sg = inverse ? 1 : -1;
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, st = n / len;
    for (let i = 0; i < n; i += len) for (let k = 0, t = 0; k < h; k++, t += st) {
      const wr = cos[t], wi = sg * sin[t], a = i + k, b = a + h;
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}
const pow2 = (v) => { let n = 16; while (n < v) n <<= 1; return n; };

/* ---- seeded noise: the same scan, the same grain ---- */
export function gaussian(seed) {
  let a = seed >>> 0, spare = null;
  const u = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => {
    if (spare !== null) { const s = spare; spare = null; return s; }
    const r = Math.sqrt(-2 * Math.log(1 - u())), th = 2 * Math.PI * u();
    spare = r * Math.sin(th); return r * Math.cos(th);
  };
}

/* ---- the receive coils: how strongly each point is heard ----------------------------------------
   A coil hears what is close to it. An array round the head or knee is loudest at the skin and
   falls toward the middle; a spine array hears the back and fades into the belly; the trunk needs
   one in front and one behind. `normalize` (the scanner's prescan normalise) divides the profile
   out again, which evens the brightness and leaves the noise where the signal was weak. */
export function coilSensitivity(coil) {
  if (!coil) return () => 1;
  const { kind, c = [0, 0, 0], R = 130, L = 130, back = 100, front = -100 } = coil;
  const edge = (z) => { const u = (Math.abs(z - c[2]) - L) / 22; return u > 6 ? 0.02 : 0.02 + 0.98 / (1 + Math.exp(u)); };
  if (kind === 'head' || kind === 'knee') {
    const lam = kind === 'head' ? 34 : 30, base = kind === 'head' ? 0.74 : 0.82;
    return (x, y, z) => { const rho = Math.hypot(x - c[0], y - c[1]); return edge(z) * (base + 0.75 * Math.exp(-Math.max(0, R - rho) / lam)); };
  }
  if (kind === 'spine') return (x, y, z) => edge(z) * (0.05 + 1.35 * Math.exp(-Math.max(0, back - y) / 72) * Math.exp(-(((x - c[0]) / 190) ** 2)));
  if (kind === 'body') return (x, y, z) => edge(z) * (0.10 + 0.85 * (Math.exp(-Math.max(0, back - y) / 95) + Math.exp(-Math.max(0, y - front) / 95)));
  return () => 0.35;                                                    // the magnet's own body coil: even, and far away
}
// how loud each is, in SNR for a unit of signal, 1 mm3 and 1 s of readout at 3 T (snrFactor)
export const COIL_GAIN = { head: 118, knee: 135, spine: 92, body: 70, none: 26 };

/* ---- the field: how far off it is at a point, ppm (a small map a model carries) ---- */
function fieldAt(b0map) {
  if (!b0map) return () => 0;
  const { data, dims: [nx, ny, nz], spacing: s, origin: o, scale } = b0map;
  return (x, y, z) => {
    const fx = Math.max(0, Math.min(nx - 1.001, (x - o[0]) / s[0])), fy = Math.max(0, Math.min(ny - 1.001, (y - o[1]) / s[1])),
      fz = Math.max(0, Math.min(nz - 1.001, (z - o[2]) / s[2]));
    const i = fx | 0, j = fy | 0, k = fz | 0, a = fx - i, b = fy - j, c = fz - k, q = (k * ny + j) * nx + i, Y = nx, Z = nx * ny;
    const l = (m) => data[m] * (1 - a) + data[m + 1] * a;
    return scale * ((l(q) * (1 - b) + l(q + Y) * b) * (1 - c) + (l(q + Z) * (1 - b) + l(q + Y + Z) * b) * c);
  };
}

/* ONE SLICE.
   vol    { data: Uint8Array of codes, dims, spacing, origin, codes, b0map }
   geom   { c, r, q, n } (unit vectors), phase: 'r' | 'q', the image axis the phase encoding runs on
   opt    { cp, coil, seed, noise (1), motion: { resp mm, y0, y1 }, pulse, sats: [{ c, n, thk }], out }
   Returns { images: [Float32Array], n: display matrix, px mm, k: a thumbnail of k-space, sigma } */
export function simulateSlice(vol, geom, p, b0, opt = {}) {
  const d = opt.d || derive(p, b0), T = opt.table || signalTable(p, b0, vol.codes, { cp: opt.cp || 0, d });
  const K = T.K, nk = d.nx, ny = d.ny, fovR = p.fov, fovP = d.fovPhase * (1 + (p.phOS || 0));
  const phaseOnR = geom.phase === 'r';
  const rd = phaseOnR ? geom.q : geom.r, ph = phaseOnR ? geom.r : geom.q, { c, n } = geom;
  const NR = pow2(nk * 1.3), NP = pow2(ny * 1.3);
  const dr = fovR / NR, dp = fovP / NP;
  const { data, dims: [vx, vy, vz], spacing: vs, origin: vo } = vol;
  const thkSub = Math.max(1, Math.min(9, Math.round(p.thk / Math.min(...vs))));
  const epi = p.type === 'epi', bn = epi ? (p.b || [0]).length : 1;
  const maps = epi ? T.dw : null;
  const gre = !SPIN_ECHO.has(p.type) && p.type !== 'trufi';
  const sens = coilSensitivity(opt.coil), field = fieldAt(vol.b0map), hasField = !!vol.b0map;
  const hz = GAMMA_MHZ * b0, fatHz = fatShiftHz(b0);
  const sup = { none: 0, fs: 0.95, spair: 0.97, we: 0.95 }[p.fatsat] ?? 0;
  const mov = opt.motion && opt.motion.resp ? opt.motion : null, pulse = opt.pulse || 0;
  // the images to transform: K water nodes (or one a b-value), fat, and what moves / pulsates
  const nW = epi ? bn : K, nImg = nW + 1 + (mov || pulse ? 2 : 0), size = NP * NR;
  const img = Array.from({ length: nImg + (nImg & 1) }, () => new Float32Array(size));
  const iF = nW, iM = nW + 1, iA = nW + 2;

  // ---- 1, 2: sample the object, folding the phase direction
  // how far the volume reaches along the phase axis from the slice's centre
  let lo = Infinity, hi = -Infinity;
  for (let q = 0; q < 8; q++) {
    const P = [vo[0] + (q & 1 ? vx - 1 : 0) * vs[0], vo[1] + (q & 2 ? vy - 1 : 0) * vs[1], vo[2] + (q & 4 ? vz - 1 : 0) * vs[2]];
    const s = (P[0] - c[0]) * ph[0] + (P[1] - c[1]) * ph[1] + (P[2] - c[2]) * ph[2]; lo = Math.min(lo, s); hi = Math.max(hi, s);
  }
  const j0 = Math.max(Math.floor(lo / dp + NP / 2), -2 * NP), j1 = Math.min(Math.ceil(hi / dp + NP / 2), 3 * NP);
  const roll = 6;                                                          // the receive filter's shoulder, fine pixels
  const iv = [1 / vs[0], 1 / vs[1], 1 / vs[2]], Y = vx, Z = vx * vy;
  const wsub = [], subs = [];
  for (let s = 0; s < thkSub; s++) {
    const u = (s + 0.5) / thkSub - 0.5;                                    // the slice profile: flat, soft at its faces
    subs.push(u * p.thk); wsub.push(THREE_D.has(p.type) || Math.abs(u) < 0.36 ? 1 : 0.62);
  }
  const wsum = wsub.reduce((a, b) => a + b, 0);
  const acc = new Float64Array(nW + 3), water = T.water, fat = T.fat, art = T.art;
  const nodeE = K > 1 ? T2_NODES.map((t) => Math.exp(-d.teEff / t)) : null;
  const rowUsed = new Uint8Array(NP);
  for (let jj = j0; jj < j1; jj++) {
    const j = ((jj % NP) + NP) % NP, sp = (jj + 0.5 - NP / 2) * dp;
    const bx = c[0] + sp * ph[0], by = c[1] + sp * ph[1], bz = c[2] + sp * ph[2];
    for (let i = 0; i < NR; i++) {
      const sr = (i + 0.5 - NR / 2) * dr, x = bx + sr * rd[0], y = by + sr * rd[1], z = bz + sr * rd[2];
      let any = false; acc.fill(0);
      for (let s = 0; s < thkSub; s++) {
        const u = subs[s], gx = (x + u * n[0] - vo[0]) * iv[0], gy = (y + u * n[1] - vo[1]) * iv[1], gz = (z + u * n[2] - vo[2]) * iv[2];
        if (!(gx >= 0 && gy >= 0 && gz >= 0 && gx < vx - 1 && gy < vy - 1 && gz < vz - 1)) continue;
        const i0 = gx | 0, k0 = gy | 0, l0 = gz | 0, fx = gx - i0, fy = gy - k0, fz = gz - l0, o = l0 * Z + k0 * Y + i0;
        // trilinear in what the voxels GIVE
        for (let q = 0; q < 8; q++) {
          const w = (q & 1 ? fx : 1 - fx) * (q & 2 ? fy : 1 - fy) * (q & 4 ? fz : 1 - fz); if (w < 0.004) continue;
          const code = data[o + (q & 1) + (q & 2 ? Y : 0) + (q & 4 ? Z : 0)]; if (!code) continue;
          any = true; const g = w * wsub[s];
          if (epi) { for (let b = 0; b < bn; b++) acc[b] += g * maps[b][code]; }
          else { const t = code * K; for (let k = 0; k < K; k++) acc[k] += g * water[t + k]; }
          acc[iF] += g * fat[code]; if (pulse) acc[nW + 2] += g * art[code];
        }
      }
      if (!any) continue;
      let g = sens(x, y, z) / wsum;
      const e = Math.min(i, NR - 1 - i); if (e < roll) g *= (e + 0.5) / roll;
      if (opt.sats) for (const b of opt.sats) if (Math.abs((x - b.c[0]) * b.n[0] + (y - b.c[1]) * b.n[1] + (z - b.c[2]) * b.n[2]) < b.thk / 2) g *= 0.05;
      let fs = 1 - sup, ws = 1, off = 0;
      if (hasField && (gre || sup)) {
        off = field(x, y, z) * hz;
        // a chemically selective pulse finds fat by its frequency: where the field is off it misses
        // the fat, and far enough off it takes the water instead
        if (sup) { const w = p.fatsat === 'spair' ? 230 : 190; fs = 1 - sup * Math.exp(-((off / w) ** 4)); ws = 1 - sup * Math.exp(-(((off + fatHz) / w) ** 4)); }
        if (gre) {                                                        // and across a thick slice the spins fan out
          const h = p.thk / 2, df = (field(x + h * n[0], y + h * n[1], z + h * n[2]) - field(x - h * n[0], y - h * n[1], z - h * n[2])) * hz * p.te / 1000;
          const a = Math.PI * df; ws *= Math.abs(a) < 1e-3 ? 1 : Math.abs(Math.sin(a) / a);
        }
      }
      if (epi) {
        // the slow phase axis takes the off-resonance as distance: the signal is set down where the
        // scanner will think it came from, shared between the two rows it falls across
        const at = jj + off / d.bwPhase * NP / ny, a0 = Math.floor(at), f1 = at - a0;
        for (const [t, w] of [[a0, 1 - f1], [a0 + 1, f1]]) {
          const jw = ((t % NP) + NP) % NP, m = jw * NR + i; rowUsed[jw] = 1;
          for (let k = 0; k < nW; k++) img[k][m] += acc[k] * g * ws * w;
          img[iF][m] += acc[iF] * g * fs * w;
        }
        continue;
      }
      const m = j * NR + i; rowUsed[j] = 1;
      let tot = 0;
      for (let k = 0; k < nW; k++) { const v = acc[k] * g * ws; img[k][m] += v; tot += K > 1 ? v * nodeE[k] : v; }
      const fv = acc[iF] * g * fs; img[iF][m] += fv; tot += fv;
      if (mov) { const u = (y - mov.y0) / (mov.y1 - mov.y0); if (u < 1) img[iM][m] += tot * (u <= 0 ? 1 : 1 - u); }
      if (pulse && acc[nW + 2]) img[iA][m] += tot * Math.min(1, acc[nW + 2] / wsum);
    }
  }

  // ---- 3: forward transform, two real images at a time; keep the central nk columns, ny lines
  const hk = nk >> 1, hy = ny >> 1, spec = [];
  const re = new Float64Array(NR), im = new Float64Array(NR), cr = new Float64Array(NP), ci = new Float64Array(NP);
  const norm = 1 / size;
  for (let a = 0; a < img.length; a += 2) {
    const A = img[a], B = img[a + 1], FR = new Float32Array(NP * (nk + 1)), FI = new Float32Array(NP * (nk + 1));
    for (let j = 0; j < NP; j++) {
      if (!rowUsed[j]) continue;
      const o = j * NR; for (let i = 0; i < NR; i++) { re[i] = A[o + i]; im[i] = B[o + i]; }
      fft(re, im);
      for (let k = -hk; k <= hk; k++) { const s = ((k % NR) + NR) % NR, t = j * (nk + 1) + k + hk; FR[t] = re[s]; FI[t] = im[s]; }
    }
    for (let k = 0; k <= nk; k++) {
      for (let j = 0; j < NP; j++) { cr[j] = FR[j * (nk + 1) + k]; ci[j] = FI[j * (nk + 1) + k]; }
      fft(cr, ci);
      for (let j = 0; j < NP; j++) { FR[j * (nk + 1) + k] = cr[j]; FI[j * (nk + 1) + k] = ci[j]; }
    }
    // unpack: A(k) = (F(k) + conj F(-k)) / 2, B(k) = (F(k) - conj F(-k)) / 2i
    for (const isB of [false, true]) {
      if (a + (isB ? 1 : 0) >= nImg) break;
      const SR = new Float32Array(ny * nk), SI = new Float32Array(ny * nk);
      for (let y = -hy; y < hy; y++) for (let x = -hk; x < hk; x++) {
        const s = (((y % NP) + NP) % NP) * (nk + 1) + x + hk, m = (((-y % NP) + NP) % NP) * (nk + 1) - x + hk, t = (y + hy) * nk + x + hk;
        if (!isB) { SR[t] = (FR[s] + FR[m]) * 0.5 * norm; SI[t] = (FI[s] - FI[m]) * 0.5 * norm; }
        else { SR[t] = (FI[s] + FI[m]) * 0.5 * norm; SI[t] = (FR[m] - FR[s]) * 0.5 * norm; }
      }
      spec.push([SR, SI]);
    }
  }

  // ---- 3, 4: the lines as they are read
  const sigma = (opt.noise ?? 1) / ((COIL_GAIN[opt.coil?.kind] || COIL_GAIN.none) * snrFactor(p, b0, d));
  const sk = sigma / Math.sqrt(nk * ny), rnd = gaussian(opt.seed || 1);
  const fShift = epi ? 0 : -fatHz / p.bw;                                 // fat's displacement along the read axis, pixels
  const fPhase = SPIN_ECHO.has(p.type) || epi ? 0 : -2 * Math.PI * fatHz * p.te / 1000;   // and its phase against water at the echo
  const n2 = opt.out || (nk > 256 ? 512 : nk > 128 ? 512 : 256), images = [];
  const pxOut = Math.max(fovR, d.fovPhase) / n2;
  const wk = new Float64Array(K);
  let thumb = null;
  for (let b = 0; b < bn; b++) {
    const KR = new Float32Array(ny * nk), KI = new Float32Array(ny * nk);
    for (let y = -hy; y < hy; y++) {
      const kn = y / hy; let fW = 1;
      if (K > 1) {
        const t = echoAt(kn, d) * d.esp; for (let k = 0; k < K; k++) wk[k] = Math.exp(-t / T2_NODES[k]);
        fW = Math.exp(-(t - d.teEff) / FAT.t2fse[fieldIndex(b0)]);
      } else wk[0] = epi ? Math.exp(-(y * (d.esp / d.pat)) / 60) : 1;       // T2* over the EPI train
      const mvp = mov ? 2 * Math.PI * y / fovP * mov.resp * respiration(y + hy, d, p) * Math.abs(ph[1]) : 0;
      const art1 = pulse ? pulse * Math.sin(2 * Math.PI * (y + hy) * p.tr / 830) : 0;
      const dcM = Math.cos(mvp) - 1, dsM = -Math.sin(mvp);
      for (let x = -hk; x < hk; x++) {
        const m = (y + hy) * nk + x + hk; let r = 0, q = 0;
        if (epi) { r = spec[b][0][m] * wk[0]; q = spec[b][1][m] * wk[0]; } else for (let k = 0; k < K; k++) { r += spec[k][0][m] * wk[k]; q += spec[k][1][m] * wk[k]; }
        const a = fPhase - 2 * Math.PI * x * fShift / nk + (epi ? -2 * Math.PI * y * (-fatHz / d.bwPhase) / ny : 0), ca = Math.cos(a) * fW, sa = Math.sin(a) * fW;
        r += spec[iF][0][m] * ca - spec[iF][1][m] * sa; q += spec[iF][0][m] * sa + spec[iF][1][m] * ca;
        if (mov) { r += spec[iM][0][m] * dcM - spec[iM][1][m] * dsM; q += spec[iM][0][m] * dsM + spec[iM][1][m] * dcM; }
        if (pulse) { r += spec[iA][0][m] * art1; q += spec[iA][1][m] * art1; }
        KR[m] = r + sk * rnd(); KI[m] = q + sk * rnd();
      }
    }
    if (!thumb) thumb = kThumb(KR, KI, nk, ny);
    images.push(inverse(KR, KI, { nk, ny, NR, NP, n2, fovR, fovP, pxOut, phaseOnR, filter: p.filter !== false }));
  }
  // ---- the coil's shading, evened out where the console asks for it
  if (p.normalize && opt.coil) {
    for (let j = 0; j < n2; j++) for (let i = 0; i < n2; i++) {
      const u = (i + 0.5 - n2 / 2) * pxOut, v = (j + 0.5 - n2 / 2) * pxOut;
      const s = sens(c[0] + u * geom.r[0] + v * geom.q[0], c[1] + u * geom.r[1] + v * geom.q[1], c[2] + u * geom.r[2] + v * geom.q[2]);
      const g = 1 / Math.max(0.16, s); for (const im2 of images) im2[j * n2 + i] *= g;
    }
  }
  return { images, n: n2, px: pxOut, k: thumb, sigma, d };
}

// where the chest wall is as line `l` is read, -1..1: a breath every 4 s, sampled once a TR
function respiration(l, d, p) {
  const t = p.type === 'tse' ? Math.floor(l / d.etl * 1) * p.tr + (l % d.etl) * d.esp : l * p.tr;
  const u = Math.sin(2 * Math.PI * t / 4100 + 0.6); return u * Math.abs(u) ** 0.3;
}

/* k-space to the display matrix: zero-filled, apodised gently at the corners (the scanner's raw
   filter), transformed, and laid out square with the phase axis on whichever image axis it was. */
function inverse(KR, KI, { nk, ny, NR, NP, n2, fovR, fovP, pxOut, phaseOnR, filter }) {
  const NX = pow2(Math.max(n2 >> 1, nk)), NXo = Math.max(NX, pow2(fovR / pxOut * 0.99)), NY = Math.max(pow2(ny), pow2(fovP / pxOut * 0.99));
  const hk = nk >> 1, hy = ny >> 1, IR = new Float32Array(ny * NXo), II = new Float32Array(ny * NXo);
  const re = new Float64Array(NXo), im = new Float64Array(NXo), cr = new Float64Array(NY), ci = new Float64Array(NY);
  for (let y = 0; y < ny; y++) {
    re.fill(0); im.fill(0);
    for (let x = -hk; x < hk; x++) {
      let w = 1; if (filter) { const r = Math.hypot(x / hk, (y - hy) / hy); w = r < 0.85 ? 1 : r < 1.25 ? 0.5 + 0.5 * Math.cos(Math.PI * (r - 0.85) / 0.4) : 0; }
      const s = (x + NXo) % NXo; re[s] = KR[y * nk + x + hk] * w; im[s] = KI[y * nk + x + hk] * w;
    }
    fft(re, im, true); IR.set(re, y * NXo); II.set(im, y * NXo);
  }
  const mag = new Float32Array(NXo * NY);
  for (let x = 0; x < NXo; x++) {
    cr.fill(0); ci.fill(0);
    for (let y = -hy; y < hy; y++) { const s = (y + NY) % NY; cr[s] = IR[(y + hy) * NXo + x]; ci[s] = II[(y + hy) * NXo + x]; }
    fft(cr, ci, true); for (let y = 0; y < NY; y++) mag[y * NXo + x] = Math.hypot(cr[y], ci[y]);
  }
  const out = new Float32Array(n2 * n2), sR = NXo * pxOut / fovR, sP = NY * pxOut / fovP;
  const cub = (t) => { const a = Math.abs(t); return a < 1 ? 1.5 * a * a * a - 2.5 * a * a + 1 : a < 2 ? -0.5 * a * a * a + 2.5 * a * a - 4 * a + 2 : 0; };
  const direct = Math.abs(sR - 1) < 1e-6 && Math.abs(sP - 1) < 1e-6 && NXo === NR && NY === NP;
  for (let j = 0; j < n2; j++) for (let i = 0; i < n2; i++) {
    const a = phaseOnR ? j : i, b = phaseOnR ? i : j;                       // read, phase indices on the display
    // (sample i of the object sat at (i + 1/2 - NR/2) of its own pitch: the half goes back in here)
    const x = (a + 0.5 - n2 / 2) * sR + NXo / 2 - 0.5 * NXo / NR, y = (b + 0.5 - n2 / 2) * sP + NY / 2 - 0.5 * NY / NP;
    if (x < -0.5 || y < -0.5 || x > NXo - 0.5 || y > NY - 0.5) continue;
    if (direct) { out[j * n2 + i] = mag[Math.round(y) * NXo + Math.round(x)]; continue; }
    const x0 = Math.floor(x), y0 = Math.floor(y); let s = 0;
    for (let q = -1; q <= 2; q++) { const wy = cub(y - y0 - q); if (!wy) continue; const yy = Math.max(0, Math.min(NY - 1, y0 + q)) * NXo;
      for (let r = -1; r <= 2; r++) s += wy * cub(x - x0 - r) * mag[yy + Math.max(0, Math.min(NXo - 1, x0 + r))]; }
    out[j * n2 + i] = s > 0 ? s : 0;
  }
  return out;
}

// a 128-wide picture of k-space, log magnitude, for the console's raw-data window
function kThumb(KR, KI, nk, ny) {
  const N = 128, out = new Uint8Array(N * N); let mx = 0; const v = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const m = Math.min(ny - 1, (j * ny / N) | 0) * nk + Math.min(nk - 1, (i * nk / N) | 0), a = Math.log1p(Math.hypot(KR[m], KI[m]) * 2e6); v[j * N + i] = a; mx = Math.max(mx, a);
  }
  for (let i = 0; i < v.length; i++) out[i] = 255 * v[i] / (mx || 1);
  return out;
}

/* The three standard planes, as images are hung: axial and coronal with the patient's right on the
   viewer's left, sagittal with the front on the left. tilt: degrees about the image's horizontal. */
export function planeOf(orient, c, tilt = 0, turn = 0) {
  const B = { ax: [[1, 0, 0], [0, 1, 0]], cor: [[1, 0, 0], [0, 0, -1]], sag: [[0, 1, 0], [0, 0, -1]] }[orient];
  let r = B[0], q = B[1]; const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let n = cr(r, q);
  const rot = (v, k, a) => { const co = Math.cos(a), s = Math.sin(a), dt = (v[0] * k[0] + v[1] * k[1] + v[2] * k[2]) * (1 - co), x = cr(k, v); return [v[0] * co + x[0] * s + k[0] * dt, v[1] * co + x[1] * s + k[1] * dt, v[2] * co + x[2] * s + k[2] * dt]; };
  if (tilt) { const a = tilt * Math.PI / 180; q = rot(q, r, a); n = rot(n, r, a); }
  if (turn) { const a = turn * Math.PI / 180; r = rot(r, q, a); n = rot(n, q, a); }
  return { c, r, q, n };
}
