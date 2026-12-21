"""The MR head: the Colin27 atlas (0.5 mm labels and T1, T2, PD scans of one man, averaged from
27, 12 and 12 acquisitions) as MR tissue codes, with the neck of a CT subject joined on below it.

SOURCE  Colin 27 Average Brain, Stereotaxic Registration Model, 2008 high resolution
        Copyright (C) 1993-2009 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological
        Institute, McGill University. Permission to use, copy, modify, and distribute ... for any
        purpose and without fee is hereby granted, provided that the above copyright notice appear in
        all copies.  https://www.bic.mni.mcgill.ca/ServicesAtlases/Colin27Highres
        Holmes et al. 1998 (JCAT 22:324); Aubert-Broche et al. 2006 (NeuroImage 32:138)

WHY THE SCANS AS WELL AS THE LABELS. The atlas's discrete labels say cortex or white matter, one or
the other. The scans show what lies between: the folia of the cerebellum, a thalamus that is neither,
a brainstem with its tracts. A gradient echo's signal is linear in the share of each tissue in a
voxel, so the T1 scan, scaled between the medians of pure CSF, grey and white, IS the mixture. Outside
the brain the same goes for muscle and fat. The relaxation times then come from the tissue table, not
from the scan, so every other contrast is computed.

    .venv/Scripts/python -m app.build_mr_brain
"""
from __future__ import annotations

import os

import nibabel as nib
import numpy as np
from scipy import ndimage as ndi

from .mr_common import CHI, CODE, downsample, fieldmap, largest, ramp, soft_axis, write

DATA = os.path.join(os.path.dirname(__file__), '..', 'data')
SRC = os.path.join(DATA, 'colin27', 'x')
SP = 0.7                                                  # output spacing, mm
ORIGIN = (-90.25, -126.25, -72.25)                        # RAS mm of voxel (0, 0, 0)


def load():
    L = np.rint(np.asanyarray(nib.load(os.path.join(SRC, 'colin27_cls_tal_hires.nii')).dataobj)).astype(np.uint8)
    v = {}
    for k in ('t1', 't2', 'pd'):
        a = np.asanyarray(nib.load(os.path.join(SRC, f'colin27_{k}_tal_hires.nii')).dataobj).astype(np.float32)
        a /= np.median(a[L == 3])                          # white matter = 1 on each
        v[k] = a.transpose(2, 1, 0)
    return L.transpose(2, 1, 0), v                         # [z, y, x], RAS


def main():
    L, v = load()
    zoom = 0.5 / SP
    t1, t2, pd = (ndi.zoom(v[k], zoom, order=1, grid_mode=True, mode='nearest') for k in ('t1', 't2', 'pd'))
    lab = ndi.zoom(L, zoom, order=0, grid_mode=True, mode='nearest')
    nz, ny, nx = lab.shape
    z, y, x = [o + (np.arange(n) + 0.5) * SP - 0.25 for o, n in ((ORIGIN[2], nz), (ORIGIN[1], ny), (ORIGIN[0], nx))]
    Z, Y, X = np.meshgrid(z, y, x, indexing='ij')           # RAS mm
    print('volume', lab.shape)

    # ---- the head: what is not background, in one piece, its cavities filled
    head = (ndi.gaussian_filter(pd, 1) > 0.24) | (ndi.gaussian_filter(t1, 1) > 0.24) | (lab > 0) & (pd > 0.12)
    head = largest(ndi.binary_opening(head, iterations=2))
    head = ndi.binary_closing(np.pad(head, 12, mode='edge'), iterations=10)[12:-12, 12:-12, 12:-12]
    for k in range(nz):
        head[k] = ndi.binary_fill_holes(head[k])
    out = np.zeros(lab.shape, np.uint8)

    # ---- the brain, as a mixture read off the T1 scan
    brain = np.isin(lab, (1, 2, 3)) & head
    ref = {k: float(np.median(t1[ndi.binary_erosion(lab == i, iterations=n)])) for k, i, n in (('csf', 1, 4), ('gm', 2, 1), ('wm', 3, 3))}
    print('T1 references', {k: round(a, 3) for k, a in ref.items()})
    u = np.where(t1 < ref['gm'], 0.5 * (t1 - ref['csf']) / (ref['gm'] - ref['csf']), 0.5 + 0.5 * (t1 - ref['gm']) / (ref['wm'] - ref['gm']))
    out[brain] = ramp(1, 64, np.clip(u, 0, 1))[brain]
    # the iron-rich nuclei: darker on T2 than the mixture they look like on T1
    t2ref = {k: float(np.median(t2[(lab == i) & (np.abs(u - c) < 0.08)])) for k, i, c in (('gm', 2, 0.5), ('wm', 3, 1.0))}
    expect = np.where(u > 0.5, t2ref['gm'] + (t2ref['wm'] - t2ref['gm']) * (np.clip(u, 0, 1) - 0.5) * 2, 9)
    lack = ndi.gaussian_filter(np.where(brain, np.clip(1 - t2 / expect, 0, 1), 0), 1.0)
    deep = brain & (np.abs(X) < 34) & (np.abs(X) > 3) & (Y > -30) & (Y < 16) & (Z > -18) & (Z < 14) & (u > 0.5)
    iron = deep & (lack > 0.10)
    iron = ndi.binary_opening(iron, iterations=1)
    out[iron] = (65 + np.clip(np.rint((lack - 0.10) / 0.10 * 3), 0, 3)).astype(np.uint8)[iron]
    print('iron-rich grey', round(iron.sum() * SP ** 3 / 1000, 1), 'cc')

    # ---- vessels, told apart by where they run (mm, Talairach): the dural sinuses are the thick
    # ones at the back and top; the circle of Willis and its branches sit at the base and in the
    # Sylvian and interhemispheric fissures; what is left on the surface is cortical veins
    ves = (lab == 12) & head
    thick = ndi.binary_dilation(ndi.binary_opening(ves, iterations=3), iterations=3) & ves
    sinus = thick & ((Y < -28) | (Z > 28) | ((np.abs(X) < 7) & (Z > 20)))
    galen = ves & (np.abs(X) < 7) & (Y < -22) & (Y > -62) & (Z > -4) & (Z < 22)
    art = ves & ~sinus & ~galen & (
        ((Z < 2) & (Y > -46) & (np.abs(X) < 62)) | ((np.abs(X) > 20) & (np.abs(X) < 62) & (Z < 26) & (Y > -46) & (Y < 34))
        | ((np.abs(X) < 9) & (Y > -6) & (Z < 58)) | ((np.abs(X) < 34) & (Y < -14) & (Y > -92) & (Z > -20) & (Z < 6)))
    out[ves] = CODE['smallves']
    out[galen | sinus] = CODE['sinus']
    out[art] = CODE['arterial']
    print('arteries', round(art.sum() * SP ** 3 / 1000, 1), 'cc; sinuses', round(sinus.sum() * SP ** 3 / 1000, 1), 'cc')

    # ---- everything else, by what it gives on the three scans
    rest = head & ~brain & ~ves
    dark, mus, fat = 0.13, 0.66, 1.32                       # T1 scan: nothing, muscle, fat
    fdark, ffat = np.clip((t1 - dark) / (mus - dark), 0, 1), np.clip((t1 - mus) / (fat - mus), 0, 1)
    out[rest] = soft_axis(fdark, ffat)[rest]
    nothing = rest & (t1 < 0.24) & (pd < 0.34)
    out[nothing & np.isin(lab, (7, 11))] = CODE['cortical']
    out[nothing & ~np.isin(lab, (7, 11))] = CODE['air']
    # the skull: marrow between its tables shows as fat, in proportion
    bone = rest & np.isin(lab, (7, 11)) & ~nothing
    out[bone] = ramp(164, 16, (t1 - 0.12) / (fat - 0.12))[bone]
    # watery and not fatty: mucosa of the nose, sinuses and mastoids
    wet = rest & (t2 > 1.45) & (t1 < 0.72) & (pd > 0.5)
    out[wet] = CODE['mucosa']
    skinband = head & ~ndi.binary_erosion(np.pad(head, 3, mode='edge'), iterations=2)[3:-3, 3:-3, 3:-3] & (t1 > 0.3) & (Z > -70)
    out[skinband & rest] = CODE['skin']
    out[(lab == 10) & rest & (t1 < 0.7)] = CODE['dura']

    # ---- the eyes: the two bright, round, watery balls in front of the orbits
    ball = ndi.binary_opening(head & (t2 > 2.1) & (t1 < 0.55) & (Y > 30) & (Z < -12) & (np.abs(X) > 15) & (np.abs(X) < 52), iterations=3)
    ball = largest(ball, 2)
    lab2, n = ndi.label(ball)
    for i in range(1, n + 1):
        zc, yc, xc = ndi.center_of_mass(lab2 == i)
        r = ((lab2 == i).sum() * 3 / (4 * np.pi)) ** (1 / 3)
        zz, yy, xx = np.ogrid[:nz, :ny, :nx]
        rr = np.sqrt((zz - zc) ** 2 + (yy - yc) ** 2 + (xx - xc) ** 2)
        out[(rr < r * 1.02) & (t2 > 1.3) & (t1 < 0.62)] = CODE['vitreous']
        lens = (rr < r * 1.10) & (yy > yc + r * 0.35) & (np.sqrt((zz - zc) ** 2 + (xx - xc) ** 2) < r * 0.45) & (t2 < 1.25)
        out[ndi.binary_opening(lens)] = CODE['lens']
        print(f'eye {i}: radius {r * SP:.1f} mm at', round(float(x[int(xc)]), 1), round(float(y[int(yc)]), 1), round(float(z[int(zc)]), 1))
    pit = (np.abs(X) < 7.5) & (Y > -4) & (Y < 9) & (Z > -39) & (Z < -27) & (t1 > 0.5) & (t2 > 0.6) & head & ~ves
    pit = largest(ndi.binary_opening(pit, iterations=1)) if pit.any() else pit
    out[pit] = CODE['pituitary']
    print('pituitary', round(pit.sum() * SP ** 3 / 1000, 2), 'cc')
    out[~head] = 0

    # RAS -> LPS: +x left, +y posterior
    codes = out[:, ::-1, ::-1]
    origin = (-float(x[-1]), -float(y[-1]), float(z[0]))
    np.save(os.path.join(DATA, 'colin27', 'codes_head.npy'), codes)
    np.save(os.path.join(DATA, 'colin27', 'origin.npy'), np.array(origin))
    return codes, origin


def finish(codes, origin):
    low = 4.0
    f = codes
    chi = np.full(f.shape, CHI['tissue'], np.float32)
    chi[(f == CODE['air']) | ((f >= 100) & (f < 104))] = CHI['air']
    chi[(f == CODE['cortical']) | ((f >= 164) & (f < 170))] = CHI['bone']
    chi[(f >= 150) & (f < 164)] = CHI['fat']
    c = downsample(chi, SP, low)
    ins = downsample(((f >= 1) & (f <= 68)).astype(np.float32), SP, low) > 0.6
    b0 = fieldmap(c, low, ins)
    print('field in the brain: 1st to 99th percentile', np.percentile(b0[ins], [1, 50, 99]).round(2), 'ppm')
    meta = {'title': 'Head (MR)', 'exam': 'brain',
            'source': 'Colin 27 Average Brain 2008 (MNI); neck: TotalSegmentator dataset s0913, CC BY 4.0',
            'notice': 'Copyright (C) 1993-2009 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, '
                      'McGill University. Permission to use, copy, modify, and distribute this software and its documentation for '
                      'any purpose and without fee is hereby granted, provided that the above copyright notice appear in all copies. '
                      'The authors and McGill University make no representations about the suitability of this software for any '
                      'purpose. It is provided "as is" without express or implied warranty.',
            'landmarks': {}}
    write('mrbrain', codes, SP, origin, meta, b0, low)


if __name__ == '__main__':
    c, o = main()
    finish(c, o)
