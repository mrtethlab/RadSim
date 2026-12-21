"""The MR head: the Colin27 atlas (0.5 mm labels and T1, T2, PD scans of one man, averaged from
27, 12 and 12 acquisitions) as MR tissue codes, with the neck of a CT subject joined on below it
(TotalSegmentator s1082, CC BY 4.0, the library's `headneck`).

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

import json
import os

import nibabel as nib
import numpy as np
from scipy import ndimage as ndi

from .mr_common import CHI, CODE, MODELS, downsample, fieldmap, largest, ramp, soft_axis, write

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
    # the pads and the head holder touch the scalp here and there: above the ears the scalp is within 8.5 mm of the skull
    k0 = int((35 - ORIGIN[2]) / SP)
    skull = largest(np.isin(lab, (1, 2, 3, 7, 11))[k0:])
    head[k0:] &= ndi.distance_transform_edt(~ndi.binary_closing(np.pad(skull, 8), iterations=8)[8:-8, 8:-8, 8:-8]) * SP < 8.5
    head = largest(head)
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
    lack = ndi.gaussian_filter(np.where(brain, np.clip(1 - t2 / expect, 0, 1), 0), 1.7)
    deep = brain & (np.abs(X) < 34) & (np.abs(X) > 3) & (Y > -30) & (Y < 16) & (Z > -18) & (Z < 14) & (u > 0.5)
    # pallidum and putamen, and in the midbrain the red nuclei and substantia nigra: not the thalamus
    deep &= ((np.abs(X) > 9) & (Y > -14 - 0.25 * np.abs(X) + 3 * np.sin(Z / 3)) & (Z > -8) & (np.abs(X) - 9 > (-Y - 6) * 0.9)) | ((np.abs(X) < 15) & (Y < -11) & (Y > -27) & (Z < -5))
    iron = deep & (lack > 0.13)
    iron = ndi.binary_opening(ndi.binary_closing(iron, iterations=2), iterations=2)
    out[iron] = (65 + np.clip(np.rint((lack - 0.13) / 0.10 * 3), 0, 3)).astype(np.uint8)[iron]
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


# ---- below the foramen magnum --------------------------------------------------------------------
NECK = 66.0                                                # mm of it
# the same places on both: the foramen magnum and the glabella (CT voxels; atlas mm, LPS)
CTFM, FM, TURN, SCALE = (140.0, 90.0), (41.0, -72.0), np.radians(6.5), 1.047


def neck(codes, origin):
    d = os.path.join(MODELS, 'headneck', 'headneck')
    j = json.load(open(d + '.model.json'))
    k = np.fromfile(d + '.mat.bin', np.uint8).reshape(j['dims'][::-1])
    nz = int(NECK / SP)
    ny, nx = codes.shape[1:]
    z = origin[2] - (nz - np.arange(nz)) * SP
    y, x = origin[1] + np.arange(ny) * SP, origin[0] + np.arange(nx) * SP
    canal = [np.argwhere(k[q, 84:96, 140:175] == 10).mean(0)[1] + 140 for q in range(110, 138)]
    cx = float(np.median(canal))
    bone = np.isin(k, (17, 18))
    # the outline has to meet the head's: how far out each goes, direction by direction, at the seam
    cy = 25.0
    th = np.linspace(-np.pi, np.pi, 361)

    def ct(zq, yq, xq):
        a, u = -(yq - FM[0]), zq - FM[1]
        a, u = (a * np.cos(TURN) - u * np.sin(TURN)) / SCALE, (a * np.sin(TURN) + u * np.cos(TURN)) / SCALE
        return np.stack([CTFM[0] + u / 1.5, CTFM[1] + a / 1.5, cx + xq / SCALE / 1.5])
    rr = np.arange(0, 135, 0.5)
    R, T = np.meshgrid(rr, th)
    yp, xp = cy + R * np.sin(T), R * np.cos(T)
    far = lambda m: rr[m.shape[1] - 1 - np.argmax(m[:, ::-1], 1)]
    h = ndi.map_coordinates((codes[1:4].max(0) > 0).astype(np.float32), [(yp - origin[1]) / SP, (xp - origin[0]) / SP], order=1, mode='nearest') > 0.5
    r1 = far(h)
    r2 = far(ndi.map_coordinates((k > 0).astype(np.float32), ct(np.full_like(yp, origin[2]), yp, xp), order=1) > 0.5)
    ratio = ndi.gaussian_filter1d(np.clip(r1 / r2, 0.7, 1.5), 4, mode='wrap')
    print('neck: midline x', round(cx, 1), 'outline ratio', ratio.min().round(2), ratio.max().round(2))
    Zg, Yg, Xg = np.meshgrid(z, y, x, indexing='ij')
    w = 0.5 + 0.5 * np.cos(np.pi * np.clip((origin[2] - Zg) / 45, 0, 1))
    g = np.interp(np.arctan2(Yg - cy, Xg), th, ratio)
    core = np.clip((np.hypot(Yg - cy, Xg) - 24) / 25, 0, 1)                     # the spine keeps its own size
    g = 1 / (1 + (g - 1) * w * core)
    P = ct(Zg, cy + (Yg - cy) * g, Xg * g)
    soft = lambda m, s=0.7: ndi.map_coordinates(ndi.gaussian_filter(m.astype(np.float32), s), P, order=1)
    body = soft(k > 0, 0.5) > 0.5
    fat, bn = soft(k == 2), soft(bone, 0.5) > 0.5
    near = ndi.map_coordinates(k, P, order=0)
    rng = np.random.default_rng(2)
    grain = ndi.gaussian_filter(rng.standard_normal(body.shape).astype(np.float32), (4, 1.2, 1.2))
    grain /= grain.std()
    out = np.zeros(body.shape, np.uint8)
    out[body] = ramp(132, 32, np.clip(fat * 1.15 + 0.05 * grain * (fat < 0.5), 0.02, 1))[body]
    air = body & (soft(np.isin(k, (0, 1, 47)), 0.5) > 0.5)
    out[body & np.isin(near, (48,))] = CODE['mucosa']
    out[body & (near == 16)] = CODE['cartilage']
    out[body & (near == 10)] = CODE['soft']
    ves = np.isin(near, (29, 30, 35, 36, 37, 38, 39, 43, 44))
    out[body & ves] = CODE['arterial']
    out[body & np.isin(near, (31, 32, 33, 34, 40, 41, 42, 45, 46))] = CODE['venous']
    hard = soft(k == 18, 0.5)
    ed = ndi.distance_transform_edt(bn) * SP
    f = np.clip(1 - hard * 1.2, 0.08, 1)
    out[bn] = ramp(180, 16, np.where(ed < 1.0, np.minimum(f, 0.3), f))[bn]
    # discs: what lies between one body and the next, in front of the canal
    mid = np.abs(Xg) < 10
    col = bn & mid
    gap = ndi.binary_closing(col, structure=np.ones((3, 1, 1)), iterations=5) & ~bn & mid & body
    # the canal: cerebrospinal fluid round the cervical cord, the medulla's continuation
    cc = ct(z, np.full(nz, 41.0), np.zeros(nz))
    yc = []
    for i in range(nz):
        q = np.where((near[i, :, nx // 2 - 3:nx // 2 + 4] == 10).any(1) & (np.abs(y - 41) < 22))[0]
        yc.append(y[q].mean() if len(q) > 5 else np.nan)
    yc = np.array(yc)
    ok = ~np.isnan(yc)
    yc = ndi.gaussian_filter1d(np.interp(z, z[ok], yc[ok]), 8)
    top = codes[0]                                                             # where the medulla comes in
    bs = np.argwhere(largest((top > 24) & (top <= 64) & (np.abs(x)[None] < 14) & (np.abs(y - 41)[:, None] < 16)))
    y1 = y[int(round(bs[:, 0].mean()))]
    t = np.clip((origin[2] - z) / 25, 0, 1)
    yc = y1 * (1 - t) + yc * t
    out[gap & (Yg < yc[:, None, None] - 7)] = 204
    E = lambda a, b: np.hypot(Xg / a, (Yg - yc[:, None, None]) / b)
    sac = (E(11.5, 7.6) < 1) & ~bn & body
    out[(E(12.5, 8.6) < 1) & ~bn & body] = CODE['dura']
    out[sac] = 1
    f = np.clip(0.5 - (E(6.4, 4.1) - 1) * 4.1 / SP, 0, 1)
    inner = (np.abs(np.abs(Xg) - 1.9 - 0.12 * np.abs(Yg - yc[:, None, None])) < 0.9) & (np.abs(Yg - yc[:, None, None]) < 2.4)
    code = np.where(f >= 0.98, np.where(inner, 40, 57), 1 + np.rint(f * 31)).astype(np.uint8)
    out[sac] = code[sac]
    ds = ndi.distance_transform_edt(np.pad(body, ((1, 1), (1, 1), (1, 1)), mode='edge'))[1:-1, 1:-1, 1:-1] * SP
    out[body & (ds < 1.8)] = CODE['skin']
    out[air | ~body] = 0
    # the seam: over the first centimetre and a half one subject turns into the other, in patches
    # the size of the tissue's own detail, so that no line runs across the picture
    deepz = (origin[2] - z)[:, None, None]
    t = np.clip(deepz / 16, 0, 1)
    ext = np.repeat(codes[:1], nz, 0)
    axis = lambda c: (c >= 100) & (c < 164)
    both = axis(ext) & axis(out)
    out[both] = np.rint(ext * (1 - t) + out * t).astype(np.uint8)[both]
    patch = ndi.gaussian_filter(rng.standard_normal(body.shape).astype(np.float32), 2.5)
    patch = np.argsort(np.argsort(patch[::4, ::4, ::4], axis=None)).reshape(patch[::4, ::4, ::4].shape) / patch[::4, ::4, ::4].size
    patch = ndi.zoom(patch, [a / b for a, b in zip(body.shape, patch.shape)], order=1)
    pick = ~both & (patch > np.clip(deepz / 7, 0, 1)) & (E(13, 9) > 1) & (ext > 0) & (out > 0)
    out[pick] = ext[pick]
    o = (origin[0], origin[1], float(z[0]))
    return np.concatenate([out, codes]), o


# ---- in front of the atlas ------------------------------------------------------------------------
def face(codes, origin, front=34.0):
    """The atlas stops 90 mm in front of the commissure, through the nose. The rest of the face is the
    neck's donor again, slid front to back at each height until its outline fits the cut."""
    d = os.path.join(MODELS, 'headneck', 'headneck')
    j = json.load(open(d + '.model.json'))
    k = np.fromfile(d + '.mat.bin', np.uint8).reshape(j['dims'][::-1])
    canal = [np.argwhere(k[q, 84:96, 140:175] == 10).mean(0)[1] + 140 for q in range(110, 138)]
    cx = float(np.median(canal))
    nz, ny, nx = codes.shape
    nf = int(front / SP)
    z, x = origin[2] + np.arange(nz) * SP, origin[0] + np.arange(nx) * SP
    y0 = origin[1]

    def ct(zq, yq, xq):
        a, u = -(yq - FM[0]), zq - FM[1]
        a, u = (a * np.cos(TURN) - u * np.sin(TURN)) / SCALE, (a * np.sin(TURN) + u * np.cos(TURN)) / SCALE
        return np.stack([CTFM[0] + u / 1.5, CTFM[1] + a / 1.5, cx + xq / SCALE / 1.5])
    # filled, so that a nostril is not taken for the outline
    solid = ndi.binary_closing(np.pad(k > 0, 6), iterations=5)[6:-6, 6:-6, 6:-6]
    solid = ndi.gaussian_filter(solid.astype(np.float32), 1.0)
    cut = ndi.binary_fill_holes(ndi.binary_closing(np.pad(codes[:, :3].max(1) > 0, 8), iterations=6)[8:-8, 8:-8])
    dl = np.arange(-24, 26, 1.0)
    Z, X = np.meshgrid(z, x, indexing='ij')
    miss = np.stack([(np.abs((ndi.map_coordinates(solid, ct(Z, np.full_like(Z, y0 + t), X), order=1) > 0.5) ^ cut)).sum(1) for t in dl])
    miss = miss + 0.02 * np.abs(dl)[:, None]
    has = cut.sum(1) > 8
    best = dl[miss.argmin(0)].astype(float)
    best[~has] = np.nan
    ok = ~np.isnan(best)
    best = ndi.gaussian_filter1d(ndi.median_filter(np.interp(z, z[ok], best[ok]), 25), 14)
    print('face: slide', best[ok].min().round(1), best[ok].max().round(1), 'mm; rows cut', int(has.sum()))
    y = y0 - (nf - np.arange(nf)) * SP
    Zg, Yg, Xg = np.meshgrid(z, y, x, indexing='ij')
    P = ct(Zg, Yg + best[:, None, None], Xg)
    soft = lambda m, g=0.7: ndi.map_coordinates(ndi.gaussian_filter(m.astype(np.float32), g), P, order=1)
    # the outline goes from the cut's own to the donor's over 9 mm
    sd = lambda m: (ndi.distance_transform_edt(m) - ndi.distance_transform_edt(~m)) * SP
    s0 = ndi.gaussian_filter(sd(cut), 1.5)
    out3 = ndi.map_coordinates(solid, P, order=1) > 0.5
    s1 = ndi.gaussian_filter(sd(np.pad(out3, ((2, 2), (0, 8), (2, 2)), mode='edge')), 1.2)[2:-2, :-8, 2:-2]
    t = np.clip((y0 - Yg) / 9, 0, 1)
    t = t * t * (3 - 2 * t)
    body = (s0[:, None, :] - 0.55 * (y0 - Yg)) * (1 - t) + s1 * t > 0
    body &= (s1 > -4) | (t < 0.6)
    whole = largest(np.concatenate([body, np.repeat(cut[:, None], 4, 1)], 1))[:, :nf]
    near = ndi.map_coordinates(k, P, order=0)
    rng = np.random.default_rng(3)
    grain = ndi.gaussian_filter(rng.standard_normal(body.shape).astype(np.float32), 1.6)
    grain /= grain.std()
    fat = soft(np.isin(k, (2,)))
    out = np.zeros(body.shape, np.uint8)
    # the lips and the nose: more fat and gland than muscle, streaked
    out[whole] = ramp(132, 32, np.clip(0.45 + 0.5 * fat + 0.09 * grain, 0.05, 0.95))[whole]
    # the septum and the wings: cartilage, inside the nose only
    ds = ndi.distance_transform_edt(np.concatenate([whole, np.repeat(whole[:, -1:], 6, 1)], 1))[:, :nf] * SP
    nose = (np.abs(Xg) < 17) & (Zg > -72) & (Zg < -26)
    out[whole & nose & (np.abs(Xg) < 1.3) & (ds > 2.4)] = CODE['cartilage']
    out[whole & nose & (ds > 2.6) & (ds < 3.7) & (np.abs(Xg) > 2.5)] = CODE['cartilage']
    # the airway: the donor's nostrils, opening downward
    gas = whole & nose & (soft(np.isin(k, (0, 1, 47)), 0.6) > 0.5) & (ds > 1.6) & (np.abs(Xg) > 1.6)
    out[ndi.binary_dilation(gas, iterations=1) & whole & ~gas] = CODE['mucosa']
    teeth = whole & (soft(np.isin(k, (17, 18, 19)), 0.6) > 0.5) & (ds > 3)
    out[teeth] = CODE['cortical']
    out[whole & (ds < 1.7)] = CODE['skin']
    out[gas] = 0
    codes = codes.copy()
    # the cut face itself: the skin the atlas never had
    rim = (codes[:, :3] > 0) & ~np.repeat((sd(cut) > 1.7)[:, None], 3, 1)
    codes[:, :3][rim] = CODE['skin']
    return np.concatenate([out, codes], 1), (origin[0], float(y[0]), origin[2])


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
            'source': 'Colin 27 Average Brain 2008 (MNI); below the skull base: TotalSegmentator dataset s1082, CC BY 4.0',
            'notice': 'Copyright (C) 1993-2009 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, '
                      'McGill University. Permission to use, copy, modify, and distribute this software and its documentation for '
                      'any purpose and without fee is hereby granted, provided that the above copyright notice appear in all copies. '
                      'The authors and McGill University make no representations about the suitability of this software for any '
                      'purpose. It is provided "as is" without express or implied warranty.',
            'landmarks': {'ac': [0, 0, 0], 'nasion': [0, -84, -26], 'foramen': [0, 41, -72]}}
    write('mrbrain', codes, SP, origin, meta, b0, low)


if __name__ == '__main__':
    c, o = main()
    finish(*face(*neck(c, o)))
