/* THE MRI FILM: magnetic resonance imaging, from the magnet to choosing the scan. Eight chapters
   (films/mri/*.js): the scanner (the magnet and its helium, shims, gradient and radio coils, the
   field that is never off); protons (hydrogen's spin, lining up, precession, resonance, the
   signal); relaxation and the echo (T1, T2, why the signal dies early, the 180, the spin echo, the coils
   on a timeline, TR and TE); locating the signal (one signal from everywhere, slice selection, any
   plane, frequency and phase encoding, the gradients on that timeline, the echo recorded); k-space (filling it, what a point of it is, adding the waves, its
   centre and edges, field of view and wrap, resolution and time, turbo spin echo, echo planar,
   parallel imaging); setting the contrast (weighting, worked live on a slice of the brain; TR and TE at
   the console, their ranges, and slices against TR); kinds of scan, each with its pictures and what it is for (T1 and T2, FLAIR,
   diffusion, susceptibility, gadolinium, fat suppression, the spine, joints, angiography, the
   dynamic liver, in and opposed phase, MRCP, the beating heart, function and chemistry); and which
   scan, when. Its pictures are the app's own simulator's (scripts/build-anim-mri.mjs), disease painted
   into the anatomy as tissue; its sets, the app's MR room and the magnet cut open (mri/sets.js). */
import { lights } from '../kit/stage.js';
import { loadPictures } from './mri/pics.js';
import { buildSets } from './mri/sets.js';
import { hires } from './mri/hires.js';
import { scanner } from './mri/scanner.js';
import { protons, relaxation, contrast } from './mri/spins.js';
import { encoding } from './mri/encode.js';
import { kspace } from './mri/kspace.js';
import { types } from './mri/types.js';
import { which } from './mri/which.js';

export async function build(api) {
  lights(api.scene, { amb: 0.6, key: 0.8 });
  const P = await loadPictures();
  const S = await buildSets(api, P);
  S.P = P; S.H = hires(api);
  if (import.meta.env.DEV) window.__mri = S;
  const chapters = [];
  for (const ch of [scanner, protons, relaxation, encoding, kspace, contrast, types, which]) {
    const c = await ch(api, S);
    if (c?.steps.length) chapters.push(c);
  }
  // matrices current before a frame measures anything on screen (the player renders after it)
  for (const c of chapters) for (const s of c.steps) {
    const f = s.frame;
    if (s.view !== 'pixel') s.frame = (t, dt) => { api.camera.updateMatrixWorld(true); S.room.group.updateMatrixWorld(true); f?.(t, dt); };
  }
  return { title: 'MRI: from the magnet to the picture', chapters };
}
