"""The patient on the MR table, as surfaces for the 3D room (nothing is imaged from these).

    body   the VSD whole-body subject (public/models/wholebody), whose scan stops at the shoulders
    head   the outside of the MR head model (mrbrain), smoothed, joined on with a neck
    gown   the body's own outline, 7 mm out, from the neck to the thighs and the elbows
    hair   the scalp's, 4 mm out, above a hairline
    top    a height map of the lot, 2 cm apart, for the blanket the browser drapes over it

Frame: the body's millimetres (+x left, +y posterior, +z superior); the back rests on y = REST.
Run from services/compute (about 20 s):  .venv/Scripts/python -m app.build_mr_patient
Writes public/models/mrpatient/: mrpatient.json and mrpatient.bin.gz (int16 positions at 0.05 mm,
then uint32 triangle indices, part by part).
"""
from __future__ import annotations

import gzip
import json
import os

import numpy as np
from scipy import ndimage as ndi
from skimage import measure

from .mr_common import MODELS

DZ, DY = 928.0, 10.0                                        # the head model's origin, in the body's frame
G = 4.0
REST = 137.0


def sdf(m, sp):
    return (ndi.distance_transform_edt(m) - ndi.distance_transform_edt(~m)).astype(np.float32) * sp


def smax(a, b, k):                                          # a smooth union of two signed distances (inside > 0)
    h = np.clip(0.5 + 0.5 * (a - b) / k, 0, 1)
    return b + (a - b) * h + k * h * (1 - h)


def taubin(v, f, n=12):
    e = np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    e = np.vstack([e, e[:, ::-1]])
    deg = np.bincount(e[:, 0], minlength=len(v)).astype(float)[:, None]
    for i in range(n):
        for lam in (0.5, -0.52):
            s = np.stack([np.bincount(e[:, 0], v[e[:, 1], c], len(v)) for c in range(3)], 1)
            v = v + lam * (s / np.maximum(deg, 1) - v)
    return v


def surface(d, sp, o, keep=None, smooth=10):
    d = np.pad(d, 1, constant_values=-5)
    v, f, _, _ = measure.marching_cubes(d, 0)
    v = v[:, ::-1] * sp + (np.asarray(o) - sp)              # z,y,x -> x,y,z
    v = taubin(v, f, smooth)
    f = f[:, ::-1] if np.linalg.det(np.eye(3)) < 0 else f
    if keep is not None:
        f = f[keep(v)[f].all(1)]
        u = np.unique(f)
        m = np.full(len(v), -1)
        m[u] = np.arange(len(u))
        v, f = v[u], m[f]
    # triangles facing outward
    c = v[f]
    n = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0])
    big = np.abs(n).sum(1).argsort()[-400:]
    idx = np.rint((c[big].mean(1) + 3 * n[big] / np.linalg.norm(n[big], axis=1)[:, None] - np.asarray(o)) / sp).astype(int)[:, ::-1]
    idx = np.clip(idx, 0, np.array(d.shape) - 3)
    if np.mean(d[1:-1, 1:-1, 1:-1][tuple(idx.T)] > 0) > 0.5:
        f = f[:, ::-1]
    return v.astype(np.float32), f.astype(np.uint32)


def main():
    # ---- the body at 4 mm
    d = os.path.join(MODELS, 'wholebody', 'wholebody')
    j = json.load(open(d + '.model.json', encoding='utf-8'))
    nx, ny, nz = j['dims']
    b = np.fromfile(d + '.mat.bin', np.uint8).reshape(nz, ny, nx) > 0
    b = ndi.binary_fill_holes(b[: nz // 2 * 2, : ny // 2 * 2, : nx // 2 * 2].reshape(nz // 2, 2, ny // 2, 2, nx // 2, 2).mean((1, 3, 5)) > 0.5)
    ox, oy, oz = -(nx - 1), -(ny - 1), -(nz - 1)            # first voxel's centre: the volume is centred on 0
    padz, pady, padx = 72, 14, 14
    b = np.pad(b, ((6, padz), (pady, pady), (padx, padx)))
    o = np.array([ox + 1 - padx * G, oy + 1 - pady * G, oz + 1 - 6 * G])
    z, y, x = (o[c] + np.arange(b.shape[2 - c]) * G for c in (2, 1, 0))
    Z, Y, X = np.meshgrid(z, y, x, indexing='ij')
    top = float(z[np.nonzero(b.any((1, 2)))[0].max()])
    # the scan is cut flat across the shoulders: they slope away from the neck
    body = np.minimum(sdf(b, G), (top + 8 - 0.30 * np.clip(np.abs(X - 2) - 70, 0, None) - 0.0009 * np.clip(np.abs(X - 2) - 130, 0, None) ** 2) - Z)
    body = ndi.gaussian_filter(body, 1.1)

    # ---- the head at 2.4 mm, its own detail smoothed to what a face is at arm's length
    h = os.path.join(MODELS, 'mrbrain', 'mrbrain.mr')
    hj = json.load(open(h + '.json'))
    a = np.frombuffer(gzip.open(h + '.bin.gz').read(), np.uint8).reshape(hj['dims'][::-1]) > 0
    a = ndi.binary_fill_holes(ndi.binary_closing(np.pad(a, 10, mode='edge'), iterations=8))[10:-10, 10:-10, 10:-10]
    s = hj['spacing'][0]
    H = 2.8
    hz, hy, hx = np.arange(-190, 118, H), np.arange(-150, 140, H), np.arange(-112, 113, H)
    Zh, Yh, Xh = np.meshgrid(hz, hy, hx, indexing='ij')
    ho = hj['origin']
    df = ndi.gaussian_filter(sdf(np.pad(a, 40, mode='constant')[:, :, :], s), (2.6 / s, 1.5 / s, 1.9 / s))
    P = [(np.maximum(Zh, ho[2] + 1) - ho[2]) / s + 40, (Yh - ho[1]) / s + 40, (Xh - ho[0]) / s + 40]
    hd = ndi.map_coordinates(df, P, order=1, mode='nearest')
    # the jaw: the donor's is wider than the atlas's skull above it
    t = np.clip((-50 - Zh) / 40, 0, 1)
    hd = hd - 5.5 * t * np.clip((np.abs(Xh) - 45) / 25, 0, 1)
    # what the smoothing and the donor's beard lose: the wings of the nose, the lips, the chin
    ell = lambda c, q: (1 - np.sqrt(((np.abs(Xh) - c[0]) / q[0]) ** 2 + ((Yh - c[1]) / q[1]) ** 2 + ((Zh - c[2]) / q[2]) ** 2)) * min(q)
    for c, q, kk in (((9.5, -87, -77), (8, 12, 7.5), 6), ((0, -93.5, -74.5), (9, 11, 8), 5), ((0, -86, -112), (25, 18, 14), 13), ((26, -62, -112), (24, 30, 13), 16)):
        hd = smax(hd, ell(c, q), kk)
    lip = lambda z0, h, d: d * np.exp(-((Zh - z0) / h) ** 2) * np.exp(-(Xh / 21) ** 4) * (Yh < -60)
    hd = hd + lip(-90.5, 4.0, 1.4) + lip(-99.5, 4.4, 2.0) - lip(-95.0, 2.0, 3.0) - lip(-105.5, 3.4, 1.2)
    # below the model: the neck's last outline carried down, widening into the shoulders
    neck = 60 - np.hypot(Xh / 1.0, (Yh - 34) / 1.0)
    low = np.clip((-128 - Zh) / 26, 0, 1)
    hd = np.where(Zh < -128, hd * (1 - low) + neck * low, hd)
    nk = lambda Zb, Yb, Xb: 58 + 0.30 * np.clip(top + 26 - Zb, 0, 60) - np.hypot(Xb, Yb - DY - 34)
    # the shoulders, on the head's grid, joined with a fillet
    bh = ndi.map_coordinates(body, [(Zh + DZ - o[2]) / G, (Yh + DY - o[1]) / G, (Xh - o[0]) / G], order=1, mode='constant', cval=-200)
    head = smax(hd, np.where(Zh < -90, bh, -200), 22)
    vh, fh = surface(head, H, (hx[0], hy[0], hz[0]), lambda v: v[:, 2] > -186, 8)
    vh += (0, DY, DZ)

    # ---- the hair: over the scalp, above a line from the forehead to the nape
    ears = 26 * np.exp(-((Yh - 12) / 20) ** 2) * (np.abs(Xh) > 45)
    line = 46 - 0.72 * (Yh + 86) + ears
    rng = np.random.default_rng(4)
    nz_ = ndi.gaussian_filter(rng.standard_normal(hd.shape).astype(np.float32), (1.1, 1.1, 0.9))
    hair = np.minimum(hd + 4.2 + 5.5 * nz_, 0.55 * (Zh - line))
    vhr, fhr = surface(hair, H, (hx[0], hy[0], hz[0]), None, 3)
    out = ndi.map_coordinates(hd, [(vhr[:, 2] - hz[0]) / H, (vhr[:, 1] - hy[0]) / H, (vhr[:, 0] - hx[0]) / H], order=1)
    k = (out < -0.4)[fhr].any(1)
    fhr = fhr[k]
    vhr += (0, DY, DZ)

    # ---- the whole outline, and the gown on it
    hb = ndi.map_coordinates(hd, [(Z - DZ - hz[0]) / H, (Y - DY - hy[0]) / H, (X - hx[0]) / H], order=1, mode='constant', cval=-60)
    nb = np.where((Z > top - 40) & (Z < top + 40), nk(Z, Y, X), -200)
    full = smax(smax(body, np.minimum(nb, 60), 30), hb, 16)
    # the arms' bones say where a sleeve ends
    m = np.fromfile(d + '.mat.bin', np.uint8).reshape(nz, ny, nx)
    bone = np.isin(m, (17, 18))
    lb, n = ndi.label(bone[(100 + nz) // 2 - 60:(700 + nz) // 2])
    fore = np.zeros(b.shape, bool)
    zz, yy, xx = np.nonzero(bone)
    zz, yy, xx = zz * 2.0 - (nz - 1), yy * 2.0 - (ny - 1), xx * 2.0 - (nx - 1)
    q = (np.abs(xx) > 200 - 0.02 * zz) & (zz < 485) & (zz > 30) & (yy > -40) | (np.abs(xx) > 160) & (zz < 190) & (zz > 30)
    iz, iy, ix = (np.rint((c - oo) / G).astype(int) for c, oo in ((zz[q], o[2]), (yy[q], o[1]), (xx[q], o[0])))
    fore[iz, iy, ix] = True
    fd = ndi.distance_transform_edt(~fore) * G
    arm = (fd < 46) & (Z < 470)
    torso = ndi.binary_opening((full > 0) & ~arm, iterations=3)
    # cloth hangs: it bridges the belly's fold and the gap between the legs
    R = 62.0
    far = ndi.distance_transform_edt(~torso) * G < R
    hang = ndi.distance_transform_edt(np.pad(far, 1, constant_values=True))[1:-1, 1:-1, 1:-1] * G > R
    torso = torso | (hang & (Z < 520) & (fd > 40))
    tors = np.where(Z > -260, ndi.gaussian_filter(sdf(torso & (Z > -300), G), (2.2, 1.6, 1.6)), -100)
    folds = 1.6 * np.sin(X / 17 + 1.7 * np.sin(Z / 60)) * np.exp(-((Y - 40) / 90) ** 2)
    hem = Z + 225 + 6 * np.sin(X / 38)
    collar = (top + 26 + 0.55 * (Y - DY - 34) * (Y < DY + 34) + 16 * ((Y > DY + 34))) - Z
    gown = np.minimum(np.minimum(tors + 7 + folds, hem), collar + 0.0 * X)
    def coarse(f, sp):
        ax = [np.arange(0, (n - 1) * G, sp) / G for n in f.shape]
        return ndi.map_coordinates(ndi.gaussian_filter(f, 0.4 * sp / G), np.meshgrid(*ax, indexing='ij'), order=1).astype(np.float32)
    rim = lambda v: top + 26 + 0.55 * (v[:, 1] - DY - 34) * (v[:, 1] < DY + 34) + 16 * (v[:, 1] > DY + 34)
    vg, fg = surface(coarse(gown, 8.0), 8.0, o, None, 5)

    # ---- the skin that shows: outside the gown
    inside = lambda v: ndi.map_coordinates(gown, [(v[:, 2] - o[2]) / G, (v[:, 1] - o[1]) / G, (v[:, 0] - o[0]) / G], order=1, mode='constant', cval=-50)
    vb, fb = surface(coarse(full, 5.6), 5.6, o, lambda v: (inside(v) < 3) & (v[:, 2] < 500), 5)
    keep = ((inside(vh) < 4) & (vh[:, 2] > rim(vh) - 9) & ((np.abs(vh[:, 0]) < 72) | (vh[:, 2] > 806)))[fh].all(1)
    fh = fh[keep]

    parts = {'head': (vh, fh), 'hair': (vhr, fhr), 'body': (vb, fb), 'gown': (vg, fg)}
    out, meta, blob = {}, [], []
    for name, (v, f) in parts.items():
        u = np.unique(f)
        mp = np.full(len(v), 0)
        mp[u] = np.arange(len(u))
        v, f = v[u], mp[f].astype(np.uint32)
        meta.append({'name': name, 'verts': int(len(v)), 'tris': int(len(f))})
        blob += [np.rint(v * 20).astype(np.int16).reshape(-1).tobytes(), f.reshape(-1).tobytes()]
        print(name, len(v), 'vertices', v.min(0).round(), v.max(0).round())
    # the height map: how far up (toward -y) the patient comes, over x and z
    solid = np.maximum(full, gown)
    up = np.where((solid > 0).any(1), y[np.argmax(solid > 0, 1)], REST)       # [z, x]
    gx, gz = np.arange(-300, 301, 20.0), np.arange(-800, 1061, 20.0)
    hm = ndi.map_coordinates(ndi.grey_erosion(up, size=(5, 5)), [np.meshgrid((gz - o[2]) / G, (gx - o[0]) / G, indexing='ij')[i] for i in (0, 1)], order=1, mode='constant', cval=REST)
    dst = os.path.join(MODELS, 'mrpatient')
    os.makedirs(dst, exist_ok=True)
    raw = b''.join(blob)
    with open(os.path.join(dst, 'mrpatient.bin.gz'), 'wb') as fp:
        fp.write(gzip.compress(raw, 9, mtime=0))
    json.dump({'name': 'mrpatient', 'source': 'VSD Full Body z045 (CC BY-NC-SA 3.0); head: Colin 27 (MNI) and TotalSegmentator s1082 (CC BY 4.0)',
               'unit': 0.05, 'rest': REST, 'parts': meta, 'top': {'x0': -300, 'z0': -800, 'step': 20, 'nx': len(gx), 'nz': len(gz), 'y': [int(q) for q in hm.reshape(-1)]},
               'places': {'glabella': [0, -88 + DY, 920], 'headcentre': [0, 15 + DY, DZ + 5], 'l3': [0, 20, 355], 'patella': [-118, 15, -200], 'xiphoid': [0, -60, 550], 'liver': [-40, 0, 500], 'ears': [[-80, 25 + DY, DZ - 50], [80, 25 + DY, DZ - 50]], 'hand': [-228, 40, 90]}},
              open(os.path.join(dst, 'mrpatient.json'), 'w'), separators=(',', ':'))
    print('bytes', os.path.getsize(os.path.join(dst, 'mrpatient.bin.gz')))
    if os.environ.get('RADSIM_CHECK'):
        np.savez(os.environ['RADSIM_CHECK'], **{f'{n}_{c}': q for n, (v, f) in parts.items() for c, q in (('v', v), ('f', f))}, hm=hm)


if __name__ == '__main__':
    main()
