/* CT FILM: the beams of dual-spectral CT, for its pictures and their test. A tube's spectrum at a kV,
   and what a sheet of tin or gold leaves of it; which of a two-layer detector's layers stops a photon;
   how bright iodine is at each energy, and how fast a scintillator goes dark. Nothing here may load three:
   the tests run without it. */
import { BodyMaterials } from '../../../core/materials.js';
import { tungstenSpectrum } from '../../kit/micro.js';

// mass attenuation (cm2/g, NIST), above the tin's K edge (29 keV); the gold's K edge is at 80.7 keV
const SN = [[30, 41.2], [40, 19.4], [50, 10.7], [60, 6.56], [80, 3.03], [100, 1.68], [150, 0.609]], AU = [[30, 27.5], [40, 13], [50, 7.26], [60, 4.53], [80, 2.19], [80.72, 2.14], [80.73, 8.9], [100, 5.16], [150, 1.86]];
const along = (tab, E) => { const e = Math.max(tab[0][0], Math.min(149.9, E)); let i = 0; while (tab[i + 1][0] <= e) i++; const [[a, u], [b, v]] = [tab[i], tab[i + 1]]; return u * (v / u) ** (Math.log(e / a) / Math.log(b / a)); };
/* The photons at each energy from a tube at kV, through tin and gold (cm). */
export const beam = (kV, { tin = 0, gold = 0 } = {}) => { const f = tungstenSpectrum(kV, 0.6); return (E) => (E > kV ? 0 : f(E) * Math.exp(-along(SN, E) * 7.31 * tin - along(AU, E) * 19.3 * gold)); };
const sum = (f) => { let s = 0; for (let E = 15; E <= 150; E += 0.5) s += f(E); return s; };
export const meanOf = (f) => sum((E) => E * f(E)) / sum(f);
// the share two beams have in common, each taken as one whole: 1 the same, 0 nothing shared
export const shared = (f, g) => { const a = sum(f), b = sum(g); return sum((E) => Math.min(f(E) / a, g(E) / b)); };
// a photon's energy drawn from a beam, by a random number source
export const drawE = (f, r, top) => { for (let k = 0; k < 80; k++) { const E = 22 + r() * (top - 22); if (r() * 1.3 < f(E)) return E; } return 60; };

/* The two-layer detector: the chance that a photon of E keV stops in the thin top layer, and that one
   which got through stops in the thick bottom one (photoelectric: as the cube of the energy). */
export const stops = (E, layer) => 1 - Math.exp(-(layer ? 6 : 1) * (55 / E) ** 3);

// what iodine (per mg/ml), water, and calcium over water take out of a beam at E keV
export const muI = (E) => BodyMaterials.muIodinePerConc(E), muW = (E) => BodyMaterials.muWater(E), muB = (E) => BodyMaterials.muById(18, E) - muW(E);
// both scaled to 300 HU at 65 keV (about a 120 kV beam's mean)
export const hu = (f) => (E) => 300 * (f(E) / muW(E)) / (f(65) / muW(65));
/* How bright iodine is at E keV, against the ordinary picture; and the grey a pixel then has: what is
   left without iodine, and its iodine at that strength (the baked iodine map is 0.56 of the picture's grey). */
export const iodineAt = (E) => hu(muI)(E) / 300;
export const monoGrey = (water, iodine, E) => water + 0.56 * iodine * iodineAt(E);
// the detector's light at time u (in views) with a glow lasting `tau` views: each view's own, and what is left of the one before
export const light = (u, tau, on = 0.7) => { const g = (n) => { const s = u - n; if (s < 0) return 0; const a = n % 2 ? 1 : 0.45; return a * (s < on ? 1 - Math.exp(-s / 0.03) : Math.exp(-(s - on) / tau)); }; let v = 0; for (let n = Math.max(0, Math.floor(u) - 6); n <= u; n++) v += g(n); return v; };
