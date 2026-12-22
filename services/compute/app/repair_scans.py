"""What the other models' scans cut off or lost, put back in their volumes.

    python -m app.repair_scans [arm] [skull] [pediatric]      # writes <name>.mat.bin

- arm (upperextremity): the scan's field ended in a flat cut across the back of the hand, through the fourth
  and fifth metacarpals: a sliver of their palmar cortex is all that was left. The two shafts are set
  along those slivers, between the bases and the heads still there, and the back of the hand over them.
- skull: a hole through the occipital bone in the midline and a few worn patches. The vault's inner and
  outer tables are carried across from the bone round them; false bone in the scalp goes.
- pediatric: the child's head is the head and neck model's donor, scaled, and has its faults: what
  repair_headneck.py put back there is carried over with the same scaling (without the second molars, which
  an eleven-year-old does not have yet).

Each starts from the volume as first shipped (git), so it can be run again. The grids do not change.
"""
from __future__ import annotations

import json
import sys

import numpy as np
from scipy import ndimage as ndi

from app.build_limbs import MODELS
from app.repair_headneck import AIR, BITE, CART, CORT, ENAMEL, FAT, LUNG, MUSCLE, SOFT, TRAB, original, repair

SKIN = 23


def shape_of(name):
    return tuple(json.loads((MODELS / name / f'{name}.model.json').read_text(encoding='utf-8'))['dims'][::-1])


def tube(shape, path):
    """Distance inside (mm = voxels, positive inside) a tube through (x, y, z, r) points."""
    from scipy.interpolate import PchipInterpolator
    p = np.array(path, float)
    t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p[:, :3], axis=0), axis=1))])
    q = PchipInterpolator(t, p)(np.linspace(0, t[-1], 160))
    lo, hi = np.floor(q[:, :3].min(0) - 14).astype(int), np.ceil(q[:, :3].max(0) + 14).astype(int)
    d = np.full(shape, -99, np.float32)
    g = np.stack(np.meshgrid(*[np.arange(max(0, a), b) for a, b in zip(lo, hi)], indexing='ij'), -1).astype(np.float32)
    best = np.full(g.shape[:3], -99, np.float32)
    for a in q:
        best = np.maximum(best, a[3] - np.linalg.norm(g - a[:3], axis=-1))
    d[lo[2]:hi[2], max(0, lo[1]):hi[1], max(0, lo[0]):hi[0]] = best.transpose(2, 1, 0)
    return d


def arm(m):
    out = m.copy()
    # base, shaft, neck, head (x, y, z, radius)
    mc4 = [(50.5, 103.5, 92, 5.2), (49.5, 105, 86, 4.6), (48.2, 104.6, 76, 3.9), (47.2, 101.6, 66, 3.8), (45.8, 94.6, 54, 4.2), (45.2, 91, 48.6, 5.3), (45.2, 88.5, 45.5, 5.6)]
    mc5 = [(62.5, 102.5, 89, 5.0), (62.8, 103.6, 84, 4.4), (63.6, 102.4, 76, 3.8), (64.4, 98, 66, 3.7), (64, 91.6, 56.5, 4.3), (63.2, 87.4, 51.6, 5.2), (62.6, 84.8, 48.6, 5.3)]
    ph4 = [(45.1, 80.2, 36, 4.9), (45.6, 78.2, 34, 4.7), (47.5, 74.5, 30.5, 4.6)]
    bones = [tube(m.shape, b) for b in (mc4, mc5, ph4)]
    # the back of the hand: over the bones, and out from the third knuckle, whose skin the cut also took
    over = [tube(m.shape, [(x, y, z, r + c) for x, y, z, r in b]) for b, c in ((mc4, 4.6), (mc5, 4.6), (ph4, 4.4))]
    mc3 = [(41, 100, 86, 9.5), (37, 98.5, 76, 9), (33.5, 94.5, 66, 9), (30.5, 89, 54, 9.5), (28.5, 84.5, 46, 10.5), (28, 80, 39, 10.5), (30, 71, 31, 10)]
    over.append(tube(m.shape, mc3))
    body = m > 0
    f = np.maximum.reduce(over)
    grown = body | (f > 0)
    box = (slice(20, 112), slice(55, 125), slice(8, 90))
    r = 13                                                  # the webs between the knuckles bridged, then softened
    b = np.pad(grown[box], r + 2, mode='edge')
    closed = ndi.distance_transform_edt(ndi.distance_transform_edt(~b) <= r) > r
    closed = ndi.gaussian_filter(closed.astype(np.float32), 1.6)[(slice(r + 2, -r - 2),) * 3] > 0.5
    zz, yy, xx = np.meshgrid(*[np.arange(s.start, s.stop) for s in box], indexing='ij', sparse=True)
    # only at the back: beyond the cut's own plane (it runs down from the third knuckle to the little finger)
    cut = ndi.distance_transform_edt(~body[box])
    top = body[box].shape[1] - 1 - np.argmax(body[box][:, ::-1], axis=1)
    has = body[box].any(1)
    back = yy - 55 > np.where(has, top, 999)[:, None, :]
    new = (closed | (f[box] > 0)) & ~body[box] & (back | (f[box] > 0)) & (cut < 16)
    whole = body.copy()
    whole[box] |= new
    depth = ndi.distance_transform_edt(whole)
    near = ndi.binary_dilation(whole & ~body, iterations=2)
    out[whole & ~body] = MUSCLE
    out[near & (out == SKIN) & (depth > 1.5)] = MUSCLE
    out[near & np.isin(out, [MUSCLE]) & (depth <= 3.6) & (depth > 1.5)] = FAT
    out[near & (depth <= 1.5) & whole] = SKIN
    for b in bones:
        inner = ndi.gaussian_filter(b, 0.5)
        soft = np.isin(out, [MUSCLE, FAT, SOFT, SKIN, TRAB])
        out[(b > 0) & soft] = CORT
        out[(inner > 1.7)] = TRAB                           # marrow, open in the shafts as in the third's
    return out


def skull(m):
    """The vault's two tables as distances from the brain's centre, by direction; both carried over the holes."""
    s = 0.6
    ids = np.unique(m)
    grades = ids[ids >= 53]
    bone = np.isin(m, grades)
    c = np.array([232.0, 178.0, 146.0])                     # z, y, x: the middle of the cranial cavity
    n_t, n_p = 260, 520                                     # polar from the top, azimuth
    th = np.linspace(0, np.radians(112), n_t); ph = np.linspace(-np.pi, np.pi, n_p, endpoint=False)
    T, P = np.meshgrid(th, ph, indexing='ij')
    d = np.stack([np.cos(T), np.sin(T) * np.cos(P), np.sin(T) * np.sin(P)], 0)      # azimuth 0: the back
    rr = np.arange(70, 200, 0.5)
    ray = np.zeros(T.shape + (len(rr),), bool)
    for k, r in enumerate(rr):
        i = np.rint(c[:, None, None] + d * r).astype(int)
        ok = ((i >= 0) & (i < np.array(m.shape)[:, None, None])).all(0)
        j = np.where(ok, i, 0)
        ray[..., k] = bone[j[0], j[1], j[2]] & ok
    share = ray.sum(-1) * 0.5
    any_ = ray.any(-1)
    outer = np.where(any_, rr[len(rr) - 1 - np.argmax(ray[..., ::-1], -1)], np.nan)
    inner = np.where(any_, rr[np.argmax(ray, -1)], np.nan)
    # the back and the sides of the vault, away from the sutures' normal thinness: where the bone along the ray is well
    # under what is round it, there is a hole or a worn patch
    med = ndi.median_filter(np.pad(np.nan_to_num(share), ((30, 30), (0, 0)), mode='edge')[::2, ::2], size=(31, 45), mode='wrap')
    med = np.repeat(np.repeat(med, 2, 0), 2, 1)[30:30 + n_t, :n_p]
    look = (T > np.radians(12)) & (T < np.radians(104)) & (np.abs(P) < np.radians(105))
    bad = look & (share < 0.72 * med)
    bad = ndi.binary_opening(bad, iterations=1)
    lab, n = ndi.label(bad)
    size = np.bincount(lab.ravel()); size[0] = 0
    bad = ndi.binary_dilation(size[lab] > 60, iterations=5) & look
    print('skull: directions to mend', int(bad.sum()), 'in', int((size > 60).sum()), 'patches; bone there', round(float(share[bad].mean() * s), 1), 'mm, round them', round(float(med[bad].mean() * s), 1), 'mm')

    def carry(a):
        a = a.copy(); a[bad] = np.nan
        w = np.isfinite(a).astype(np.float32)
        v = np.nan_to_num(a)
        res = None
        for sg in (4, 8, 16, 30):                           # the nearest good bone first, wider where there is none
            g = ndi.gaussian_filter(v * w, sg, mode=('nearest', 'wrap')) / np.maximum(ndi.gaussian_filter(w, sg, mode=('nearest', 'wrap')), 1e-6)
            ok = ndi.gaussian_filter(w, sg, mode=('nearest', 'wrap')) > 0.12
            res = np.where(ok, g, np.nan) if res is None else np.where(np.isfinite(res), res, g)
        return ndi.gaussian_filter(np.where(np.isfinite(a), a, res), 2.0, mode=('nearest', 'wrap'))
    ro, ri = carry(outer), carry(inner)
    zz, yy, xx = np.meshgrid(*[np.arange(k) for k in m.shape], indexing='ij', sparse=True)
    dz, dy, dx = zz - c[0], yy - c[1], xx - c[2]
    R = np.sqrt(dz ** 2 + dy ** 2 + dx ** 2)
    t = np.arccos(np.clip(dz / np.maximum(R, 1), -1, 1)) / th[1]
    p = (np.arctan2(np.broadcast_to(dx, R.shape), np.broadcast_to(dy, R.shape)) + np.pi) / (2 * np.pi) * n_p
    cand = (t < n_t - 1) & (R > 80) & (R < 200)
    ij = np.stack([t[cand], p[cand]])
    hit = ndi.map_coordinates(bad.astype(np.float32), ij, order=0, mode='grid-wrap') > 0.5
    Rc = R[cand]
    inside = hit & (Rc < ndi.map_coordinates(ro, ij, order=1, mode='grid-wrap')) & (Rc > ndi.map_coordinates(ri, ij, order=1, mode='grid-wrap'))
    fill = np.zeros(m.shape, bool)
    fill[cand] = inside
    fill &= ~bone
    out = m.copy()
    # the grade of the bone at the same place by the tables: the nearest bone's
    z0, z1 = [f(np.where(fill.any((1, 2)))[0]) for f in (np.min, np.max)]
    sl = slice(max(0, z0 - 20), z1 + 21)
    i = ndi.distance_transform_edt(~bone[sl], return_distances=False, return_indices=True)
    near = m[sl][tuple(i)]
    mid = int(np.median(m[bone & (zz > 200)]))
    out[sl][fill[sl]] = np.where(near[fill[sl]] >= 53, near[fill[sl]], mid)
    # sheets of false bone in the scalp of the vault (what the head lay on), clear of the skull: scalp
    lab, n = ndi.label(np.isin(out, grades))
    size = np.bincount(lab.ravel()); size[0] = 0
    main = lab == int(size.argmax())
    loose = np.isin(out, grades) & ~main & (zz > 200)
    print('skull: false bone in the scalp', int(loose.sum()), 'voxels')
    out[loose] = FAT
    return out


def pediatric(m):
    """repair_headneck's changes in the child's frame, by the similarity that lays the donor's skull on the child's."""
    from scipy.optimize import minimize
    first = original()
    fixed = repair(first, count=6)
    bone_d = ndi.gaussian_filter(np.isin(first, [TRAB, CORT, CART]).astype(np.float32), 1.0)
    head = m[790:]
    bone_c = np.isin(head, [TRAB, CORT, CART])
    zs, ys, xs = np.nonzero(bone_c & (np.arange(790, m.shape[0])[:, None, None] > 812))
    rng = np.random.default_rng(3)
    k = rng.choice(len(zs), 24000, replace=False)
    pts = np.column_stack([xs[k], ys[k], zs[k] + 790]).astype(float)
    zs, ys, xs = np.nonzero(~bone_c[25:])
    k = rng.choice(len(zs), 24000, replace=False)
    off = np.column_stack([xs[k], ys[k], zs[k] + 815]).astype(float)

    def to(q, p):                                           # the child's voxel -> the donor's (the child's y runs the other way)
        s, sx, a, b, tx, ty, tz = q
        x, y, z = (p[:, 0] - 168) * sx, -(p[:, 1] - 90) * s, (p[:, 2] - 859) * s
        ca, sa, cb, sb = np.cos(a), np.sin(a), np.cos(b), np.sin(b)
        y, z = y * ca - z * sa, y * sa + z * ca
        x, z = x * cb - z * sb, x * sb + z * cb
        return np.stack([z + 149 + tz, y + 104 + ty, x + 160.5 + tx])
    best = None
    for flip in (1, -1):
        def cost(q):
            f = lambda p: ndi.map_coordinates(bone_d, to((q[0], q[1] * flip, *q[2:]), p), order=1)
            return f(off).mean() - f(pts).mean()
        r = minimize(cost, [1.13, 1.13, 0, 0, 0, 0, 0], method='Powell', options=dict(maxiter=14, xtol=1e-3, ftol=1e-4),
                     bounds=[(0.95, 1.35), (0.95, 1.35), (-0.4, 0.4), (-0.2, 0.2), (-15, 15), (-15, 15), (-15, 15)])
        print('pediatric: mirrored' if flip < 0 else 'pediatric: as is', 'overlap', round(-r.fun, 3), np.round(r.x, 3))
        if best is None or r.fun < best[0]:
            best = (r.fun, (r.x[0], r.x[1] * flip, *r.x[2:]))
    q = best[1]
    changed = first != fixed
    z = np.arange(805, 925); y = np.arange(0, 110); x = np.arange(100, 240)
    Z, Y, X = np.meshgrid(z, y, x, indexing='ij')
    P = to(q, np.column_stack([X.ravel(), Y.ravel(), Z.ravel()]).astype(float))
    get = lambda v: ndi.map_coordinates(v, P, order=0).reshape(Z.shape)
    ch = get(ndi.binary_dilation(changed & (np.arange(244)[:, None, None] < 175)).astype(np.uint8)) > 0
    # each material blended between the donor's voxels and the strongest taken: picked voxel by voxel, two grids
    # this close in size beat against each other and speckle the marrow
    kinds = np.unique(fixed)
    w = np.stack([ndi.map_coordinates((fixed == k).astype(np.float32), P, order=1) * (1.25 if k in (CORT, ENAMEL) else 1) for k in kinds])
    fx = kinds[w.argmax(0)].reshape(Z.shape)
    out = m.copy()
    part = out[805:925, 0:110, 100:240]
    # inside the child's own skin only
    # (its sinuses are inside: only the air round it is out, the nostrils stopped)
    body = ndi.binary_closing(np.pad(m[800:930] > 0, ((0, 0), (6, 6), (6, 6))), np.ones((1, 3, 3)), iterations=4)[:, 6:-6, 6:-6]
    body = np.stack([ndi.binary_fill_holes(b) for b in body])
    depth = ndi.distance_transform_edt(np.pad(body, ((0, 0), (1, 1), (1, 1))))[5:125, 1:111, 101:241]
    deep = depth > 1.5
    dz, dy = P[0].reshape(Z.shape), P[1].reshape(Z.shape)
    # (the jaws whole: the child's own were filled solid, and a patchwork of the two is neither)
    # (back to the ramus, whose front edge runs down and forward into the body; the ramus is the child's own)
    front = dy > np.interp(dz, [98, 122], [129, 119])
    jaw = (dz > 88) & (dz < 141)
    # only the teeth come from the donor: the jaws keep the child's own outline, theirs filled solid by the scan, with
    # marrow put back inside a shell of cortex and the donor's roots standing in it
    # (behind the last molar the jaws close toward each other, and nothing of the donor's ramus comes in)
    teeth = jaw & front & (np.abs(dz - BITE) < np.interp(dy, [121, 134], [2.0, 7.5])) & ((dy > 133) | ~np.isin(fx, [TRAB, CORT, CART]))
    own = np.isin(part, [TRAB, CORT, CART])
    inner = ndi.distance_transform_edt(own) > 1.8
    root = jaw & front & ~teeth & own & (get(fixed) == CORT) & ch & (np.abs(dz - BITE) < 14)
    part[jaw & inner & ~teeth & ~root & (Y < 90)] = TRAB
    ch = np.where(jaw, teeth, ch)
    use = ch & deep & (fx != AIR) & (part != SKIN) & (fx != SKIN)
    hard = [TRAB, CORT, CART, ENAMEL]
    # its own soft tissues stay where only soft tissue changed (they were cleaned on another grid)
    use &= np.isin(fx, hard) | np.isin(part, hard) | (part == LUNG) | (fx == LUNG)
    # and the thin plates of its brow, nose and orbits that the child's grid dropped
    use |= np.isin(fx, hard) & deep & (dy > 142) & (dz > 134) & (dz < 218) & np.isin(part, [LUNG, FAT, MUSCLE, SOFT])
    part[use] = fx[use]
    print('pediatric:', int(use.sum()), 'voxels taken over')
    # cortex over the marrow the cut laid open
    is_hard = np.isin(part, hard)
    bare = jaw & (part == TRAB) & ndi.binary_dilation(~is_hard)
    part[bare] = CORT
    # the walls of the air sinuses, thinner than this grid's voxels: closed on its own grid
    side = np.abs(X - 169)
    rim = (part == LUNG) & (depth < 2.6) & (side > 9) & (Y < 75) & (Z > 838)
    part[rim] = FAT                                         # (skin half in air, read as lung)
    air = np.isin(part, [AIR, LUNG]) & (depth > 2)
    maxillary = air & (Z >= 842) & (Z <= 873) & (side > 11) & (Y < 72)
    frontal = air & (Z >= 884) & (Z <= 918) & (Y < 55)
    lab, n = ndi.label(maxillary | frontal)
    size = np.bincount(lab.ravel(), minlength=n + 1); size[0] = 0
    cave = size[lab] > 60
    cave = ndi.binary_closing(cave, iterations=1) & (depth > 2)
    wall = ndi.binary_dilation(cave, ndi.generate_binary_structure(3, 2)) & ~cave & ~np.isin(part, hard + [AIR, LUNG, SKIN]) & (depth > 1.5)
    # the front table of the brow, where the sinus came through to the skin
    table = ndi.binary_dilation(cave & frontal, iterations=2) & (depth > 1.5) & (depth <= 3.7) & (Y < 55) & ~np.isin(part, hard + [SKIN])
    part[wall | table] = CORT
    print('pediatric: sinus walls', int(wall.sum()), 'brow', int(table.sum()))
    # crumbs of bone left loose about the jaws
    lab, n = ndi.label(np.isin(part, hard), np.ones((3, 3, 3)))
    size = np.bincount(lab.ravel()); size[0] = 10**9
    part[(size[lab] < 40) & jaw] = MUSCLE
    return out


FIX = {'arm': ('upperextremity', arm), 'skull': ('skull', skull), 'pediatric': ('pediatric', pediatric)}

if __name__ == '__main__':
    for k in sys.argv[1:] or FIX:
        name, f = FIX[k]
        a = original(name, shape_of(name))
        b = f(a)
        b.tofile(MODELS / name / f'{name}.mat.bin')
        print(f'{name}: {int((a != b).sum())} of {a.size} voxels changed')
