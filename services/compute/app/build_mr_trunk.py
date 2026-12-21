"""The MR trunk, for the lumbar spine and the abdomen, from one healthy contrast CT.

TotalSegmentator v2 dataset, subject s0913 (29M, neck to pelvis, "no pathology"), CC BY 4.0
(Wasserthal et al., Radiology: Artificial Intelligence 2023; zenodo.org/records/10047292). The bones,
organs, vessels, muscle and fat are the CT's, at the CT's place; its Hounsfield units say how much fat
each voxel of soft tissue holds. What CT cannot show is built inside them:

    discs         between the bodies' endplates, a hydrated nucleus in a dark annulus (a 29-year-old's)
    thecal sac    the CT's own outline of it, to S2, with the cord in it to a conus behind L1, and the
                  cauda equina: each root hanging behind, then coming forward and to the side to leave
                  under its own pedicle, its ganglion in the foramen's fat
    marrow        red, at the density the CT gives, with the basivertebral veins
    kidneys       cortex, columns and pyramids round the sinus
    bile          a fasting gallbladder (this one had eaten) and the common duct

    .venv/Scripts/python -m app.build_mr_trunk            (data/totalseg/s0913, fetched by fetch_totalseg)
"""
from __future__ import annotations

import os

import numpy as np
from scipy import ndimage as ndi

from .mr_common import CHI, CODE, downsample, fieldmap, largest, ramp, write

HERE = os.path.dirname(__file__)
DATA = os.path.join(HERE, '..', 'data', 'totalseg', 's0913')
CTSP, SP = 1.5, 1.0
ZLO, ZHI = 50, 384                                          # CT slices kept: the ischia to mid chest


def load():
    p = os.path.join(DATA, 'ct.npy')
    if not os.path.exists(p):
        import glob
        import nibabel as nib
        n = nib.load(os.path.join(DATA, 'ct.nii.gz'))
        a = np.asanyarray(n.dataobj).astype(np.int16)
        lab, names = np.zeros(a.shape, np.uint8), ['bg']
        for i, f in enumerate(sorted(glob.glob(os.path.join(DATA, 'segmentations', '*.nii.gz'))), 1):
            lab[np.asanyarray(nib.load(f).dataobj) > 0] = i
            names.append(os.path.basename(f)[:-7])
        np.save(p, a), np.save(os.path.join(DATA, 'lab.npy'), lab)
        open(os.path.join(DATA, 'names.txt'), 'w').write('\n'.join(names))
    a, lab = np.load(p), np.load(os.path.join(DATA, 'lab.npy'))
    names = open(os.path.join(DATA, 'names.txt')).read().split('\n')
    # RAS indices -> [z, y, x], x to the LEFT, y to the BACK
    turn = lambda v: v[::-1, ::-1, ZLO:ZHI].transpose(2, 1, 0)
    return turn(a), turn(lab), names


def main():
    hu, lab, names = load()
    ids = lambda *pre: [i for i, n in enumerate(names) if any(n.startswith(p) for p in pre)]
    body = largest(ndi.binary_opening(hu > -250, iterations=2))
    body = np.stack([ndi.binary_fill_holes(s) for s in ndi.binary_dilation(body) & (hu > -300)])
    yy, xx = np.where(body.any(0))
    y0, y1, x0, x1 = yy.min() - 4, yy.max() + 5, xx.min() - 4, xx.max() + 5
    hu, lab, body = hu[:, y0:y1, x0:x1], lab[:, y0:y1, x0:x1], body[:, y0:y1, x0:x1]
    Z = CTSP / SP
    up = lambda a, order=1: ndi.zoom(a, Z, order=order, mode='nearest', grid_mode=True)
    H = up(ndi.median_filter(hu, 3).astype(np.float32))
    shape = H.shape
    B = up(ndi.gaussian_filter(body.astype(np.float32), 0.6)) > 0.5
    print('grid', shape)

    # ---- the CT's labels, smoothed, on the new grid
    best = np.full(shape, 0.42, np.float32)
    G = np.zeros(shape, np.uint8)
    groups = {}

    def group(name, members, sm=0.7):
        m = np.isin(lab, members)
        if not m.any():
            return
        groups[name] = g = len(groups) + 1
        w = np.argwhere(m)
        lo, hi = np.maximum(w.min(0) - 4, 0), np.minimum(w.max(0) + 5, m.shape)
        lo = lo // 2 * 2
        c = tuple(slice(a, b) for a, b in zip(lo, hi))
        f = up(ndi.gaussian_filter(m[c].astype(np.float32), sm))
        o = tuple(slice(int(a * Z), int(a * Z) + s) for a, s in zip(lo, f.shape))
        o = tuple(slice(a.start, min(a.stop, n)) for a, n in zip(o, shape))
        f = f[tuple(slice(0, a.stop - a.start) for a in o)]
        t = f > best[o]
        best[o][t] = f[t]
        G[o][t] = g
    for n, pre in {'liver': ['liver'], 'spleen': ['spleen'], 'kidney': ['kidney_left', 'kidney_right'], 'pancreas': ['pancreas'],
                   'gland': ['adrenal'], 'gallbladder': ['gallbladder'], 'stomach': ['stomach'], 'duodenum': ['duodenum'],
                   'bowel': ['small_bowel'], 'colon': ['colon'], 'bladder': ['urinary_bladder'], 'prostate': ['prostate'],
                   'heart': ['heart', 'atrial'], 'esophagus': ['esophagus'], 'lung': ['lung'], 'artery': ['aorta', 'iliac_artery'],
                   'vein': ['inferior_vena', 'iliac_vena', 'pulmonary_vein', 'superior_vena'], 'portal': ['portal'],
                   'ribs': ['rib_', 'sternum'], 'ccart': ['costal'], 'hips': ['hip_'], 'femur': ['femur_']}.items():
        group(n, ids(*pre), 0.55 if n in ('ribs', 'portal', 'artery', 'vein') else 0.7)
    levels = ['T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'L1', 'L2', 'L3', 'L4', 'L5', 'S1']
    for v in levels[:-1]:
        group('v' + v, ids('vertebrae_' + v), 0.55)
    group('vS1', ids('sacrum', 'vertebrae_S1'), 0.55)
    is_ = lambda n: G == groups[n] if n in groups else np.zeros(shape, bool)
    vert = {v: is_('v' + v) for v in levels}
    vbone = np.isin(G, [groups['v' + v] for v in levels])
    bone = vbone | is_('ribs') | is_('hips') | is_('femur')

    # ---- soft tissue by its Hounsfield units: fat at -95, muscle from +40
    out = ramp(132, 32, np.clip((54 - H) / 148, 0, 1))
    out[H < -190] = ramp(100, 32, np.clip((H + 600) / 420, 0, 1))[H < -190]
    out[H < -550] = 0
    small = (H > 108) & (G == 0) & B
    l2, n2 = ndi.label(small)
    sz = np.bincount(l2.ravel())
    out[small & (sz[l2] > 12) & (sz[l2] < 60000)] = CODE['smallves']
    solid = lambda m: ndi.distance_transform_edt(np.pad(m, 1))[1:-1, 1:-1, 1:-1]

    def crop(m, pad=6):
        w = np.argwhere(m)
        return tuple(slice(max(0, a - pad), min(s, b + pad + 1)) for a, b, s in zip(w.min(0), w.max(0), m.shape))

    # ---- organs
    m = is_('liver')
    out[m] = CODE['liver']
    c = crop(m)
    w = m[c].astype(np.float32)                                # against the liver round it, not the fat outside it
    hp = ndi.gaussian_filter(H[c], 0.9) - ndi.gaussian_filter(H[c] * w, 11) / np.maximum(ndi.gaussian_filter(w, 11), 0.05)
    ves = m[c] & ndi.binary_erosion(m[c], iterations=4) & (hp > 15)
    lv, nv = ndi.label(ves)
    sz = np.bincount(lv.ravel())
    out[c][ves & (sz[lv] > 90)] = CODE['smallves']
    print('liver vessels', round((ves & (sz[lv] > 90)).sum() / m.sum() * 100, 1), '%')
    out[is_('spleen')] = CODE['spleen']
    out[is_('gland')] = CODE['gland']
    m = is_('pancreas')
    out[m & (H > 25)] = CODE['pancreas']
    m = is_('heart')
    hs = ndi.gaussian_filter(H, 1.5)
    out[m] = CODE['heart']
    out[m & (hs > 118)] = CODE['arterial']
    out[is_('esophagus') & (H > -100)] = CODE['gutwall']
    m = is_('lung')
    out[m] = CODE['lung']
    out[m & (H > -250)] = CODE['smallves']
    out[is_('ccart')] = CODE['cartilage']
    out[is_('prostate')] = CODE['gland']
    for n in ('stomach', 'duodenum', 'bowel', 'colon', 'bladder'):
        m = is_(n)
        c = crop(m)
        mc, h = m[c], H[c]
        d = solid(mc)
        o = out[c]
        wall = {'stomach': 3.5, 'bladder': 3.0, 'colon': 2.2}.get(n, 2.2)
        o[mc & (h > -20)] = CODE['gutwall'] if n != 'bladder' else 132
        inner = mc & (d > wall)
        if n == 'bladder':
            o[inner] = CODE['urine']
        elif n == 'stomach':
            o[inner & (h > -150)] = CODE['gastric']
        elif n == 'colon':
            o[inner & (h > -190) & (h < 60)] = CODE['stool']
        else:
            o[inner & (h > -40) & (h < 58)] = CODE['chyme']
    # kidneys: how deep under the capsule, and which side of a column
    m = is_('kidney')
    lk, _ = ndi.label(m)
    rng = np.random.default_rng(5)
    for i in np.argsort(np.bincount(lk.ravel())[1:])[::-1][:2] + 1:
        k = lk == i
        c = crop(k)
        kc = ndi.binary_fill_holes(ndi.binary_closing(k[c], iterations=5))
        h = ndi.gaussian_filter(H[c], 0.7)
        d = solid(kc)
        sinus = kc & (h < 98) & (d > 7)
        sinus = ndi.binary_opening(sinus) & largest(ndi.binary_closing(sinus, iterations=2))
        o = out[c]
        par = k[c] & ~sinus
        o[par] = CODE['kidcortex']
        ds = ndi.distance_transform_edt(~sinus)
        cand = np.argwhere(par & (d > 9) & (d < 12) & (ds > 2))
        rng.shuffle(cand)
        seeds = []
        for p in cand:
            if all(np.linalg.norm(p - q) > 17 for q in seeds):
                seeds.append(p)
        P = np.argwhere(par & (d > 6.5))
        D = np.sort(np.stack([np.linalg.norm(P - s, axis=1) for s in seeds]), 0)
        pyr = P[(D[1] - D[0] > 3.4) & (D[0] < 11)]
        o[tuple(pyr.T)] = CODE['kidmedulla']
        o[sinus] = ramp(132, 32, np.clip((60 - h) / 60, 0.25, 1))[sinus]
        pel = sinus & (h > 28) & (ndi.distance_transform_edt(sinus) > 1.6)
        o[pel] = CODE['urine']
        print('kidney', int(k.sum() / 1000), 'cc, pyramids', len(seeds), 'medulla', round(len(pyr) / par.sum(), 2), 'sinus', int(sinus.sum() / 1000))
    # vessels
    out[is_('artery')] = CODE['arterial']
    out[is_('vein')] = CODE['venous']
    out[is_('portal')] = CODE['venous']
    # bile
    ctr = lambda m: np.array(ndi.center_of_mass(m))
    grid = lambda c: np.meshgrid(*[np.arange(s.start, s.stop, dtype=np.float32) for s in c], indexing='ij')
    gb = is_('gallbladder')
    if gb.any():
        g0 = ctr(largest(gb))
        w = np.argwhere(largest(gb)) - g0
        ax = np.linalg.eigh(np.cov(w.T))[1][:, -1]
        ax *= np.sign(ax[0]) or 1
        c = tuple(slice(max(0, int(q) - 42), min(s, int(q) + 42)) for q, s in zip(g0, shape))
        zz, yg, xg = grid(c)
        rel = np.stack([zz - g0[0], yg - g0[1], xg - g0[2]], -1)
        t = rel @ ax
        rad = np.sqrt(np.maximum((rel ** 2).sum(-1) - t ** 2, 0))
        prof = 13.0 * np.sqrt(np.clip(1 - (t / 31) ** 2, 0, 1)) * (1 - 0.35 * np.clip(t / 31, 0, 1))
        ok = B[c] & ~bone[c] & ~np.isin(out[c], (CODE['arterial'], CODE['venous']))
        out[c][ok & (rad < prof)] = CODE['gutwall']
        out[c][ok & (rad < prof - 1.6)] = CODE['bile']
        neck = g0 + ax * 28
        pv, pan, duo = np.argwhere(is_('portal')), np.argwhere(is_('pancreas')), np.argwhere(is_('duodenum'))
        hilum = pv[np.argmin(pv[:, 2] - pv[:, 0] * 0.6)] + np.array([0, -5, -3])
        head = pan[pan[:, 2] < np.percentile(pan[:, 2], 12)].mean(0) + np.array([0, 4, 0])
        amp = duo[np.argmin(np.linalg.norm(duo - (head + np.array([-14, 2, -6])), axis=1))]
        tube(out, [hilum, hilum * 0.4 + head * 0.6 + np.array([3, 2, 0]), head, amp], 2.6, CODE['bile'], ok=B & ~bone, rim=CODE['gutwall'])
        tube(out, [neck, neck * 0.5 + hilum * 0.5 + np.array([-3, 0, 0]), hilum * 0.6 + head * 0.4], 1.3, CODE['bile'], ok=B & ~bone)
        print('gallbladder at', g0.round(), 'axis', ax.round(2), 'hilum', hilum, 'head', head.round(), 'ampulla', amp)

    # ---- bone: marrow by its density, a cortical edge
    depth = solid(bone)
    f = 1 - np.clip((ndi.gaussian_filter(H, 0.6) - 210) / 820, 0, 0.95)
    f = np.where(depth <= 1.0, np.minimum(f, 0.34), f)
    red = ramp(180, 16, f)
    out[bone] = red[bone]
    m = is_('femur')
    out[m] = ramp(164, 16, f)[m]
    m = is_('ribs') | vbone
    out[m & (H < 20) & (depth > 1)] = 190

    # ================= THE SPINE =================
    sac = np.zeros(shape, np.float32)
    s = up(ndi.gaussian_filter((lab == names.index('spinal_cord')).astype(np.float32), (2.6, 0.8, 0.8)))
    sac[:s.shape[0], :s.shape[1], :s.shape[2]] = s
    zs = np.arange(shape[0])
    cen = np.full((shape[0], 2), np.nan)
    semi = np.full((shape[0], 2), np.nan)
    for z in zs:
        q = np.argwhere(sac[z] > 0.5)
        if len(q) > 20:
            cen[z] = q.mean(0)
            semi[z] = (np.ptp(q[:, 0]) + 1) / 2, (np.ptp(q[:, 1]) + 1) / 2
    have = ~np.isnan(cen[:, 0])
    zsac = int(zs[have].min())
    for arr in (cen, semi):
        for i in (0, 1):
            arr[:, i] = ndi.gaussian_filter1d(np.interp(zs, zs[have], arr[have, i]), 5)
    print('sac from z', zsac, 'semi-axes (AP, TR) at quarters', [semi[int(q)].round(1).tolist() for q in np.linspace(zsac + 10, shape[0] - 5, 5)])
    front = (cen[:, 0] - semi[:, 0])[:, None, None]
    Y = np.arange(shape[1])[None, :, None]
    X = np.arange(shape[2])[None, None, :]
    bodies, cb = {}, {}
    for v in levels:
        b = vert[v] & (Y < front - 0.5)
        if v == 'S1':
            b &= np.arange(shape[0])[:, None, None] > cb['L5'][0] - 42
        b &= np.abs(X - cen[:, 1][:, None, None]) < (30 if v != 'S1' else 27)
        b = largest(ndi.binary_opening(b, iterations=3))
        bodies[v], cb[v] = b, ctr(b)
    print('bodies', {v: cb[v].round().astype(int).tolist() for v in levels})
    # discs
    discs = {}
    for a, b in zip(levels[:-1], levels[1:]):
        t = cb[a] - cb[b]
        t /= np.linalg.norm(t)
        c = crop(bodies[a] | bodies[b], 4)
        A, L = bodies[a][c], bodies[b][c]
        hitA, hitL = np.zeros(A.shape, bool), np.zeros(A.shape, bool)
        for k in range(1, 19):
            sh = np.rint(t * k).astype(int)
            hitA |= np.roll(A, -sh, (0, 1, 2))
            hitL |= np.roll(L, sh, (0, 1, 2))
        dsk = hitA & hitL & ~A & ~L & ~bone[c]
        dsk = ndi.gaussian_filter(dsk.astype(np.float32), 1.0) + 0.0
        solid3 = A | L
        dsk = (dsk > 0.4) & ~solid3 & ~bone[c]
        dsk = largest(dsk)
        dsk |= ndi.binary_dilation(dsk) & ~bone[c] & (sac[c] < 0.35)
        stack = ndi.binary_closing(np.pad(dsk | solid3, 4), iterations=3)[4:-4, 4:-4, 4:-4]
        # depth from the disc's own rim: across the endplates does not count
        flat = ndi.distance_transform_edt(stack, sampling=(3, 1, 1))
        e = flat[dsk]
        em = np.percentile(e, 99)
        w = np.clip((flat / em - 0.24) / 0.30, 0, 1)
        w = w * w * (3 - 2 * w)
        th1 = ndi.distance_transform_edt(~A) - ndi.distance_transform_edt(~L)
        w = w * np.where(np.abs(th1) < 1.2, 0.78, 1.0) * 0.96                 # the fibrous cleft across an adult nucleus
        o = out[c]
        o[dsk] = ramp(196, 16, w)[dsk]
        o[dsk & (flat < 2.0)] = CODE['ligament']
        full = np.zeros(shape, bool)
        full[c] = dsk
        discs[a + b] = full
        print(f'disc {a}/{b}: {dsk.sum() / 1000:.1f} cc, height {np.percentile(ndi.distance_transform_edt(~A)[dsk], 98):.0f} mm')
    # longitudinal ligaments: a dark line down the front and the back of the bodies and discs
    col = np.zeros(shape, bool)
    for q in list(bodies.values()) + list(discs.values()):
        col |= q
    c = crop(col, 8)
    dc = ndi.distance_transform_edt(~ndi.binary_closing(col[c], iterations=4))
    mid = np.abs(X - cen[:, 1][:, None, None])
    rim = (dc > 0) & (dc < 1.5) & ~bone[c]
    lat = np.broadcast_to(mid, shape)[c]
    beh = np.broadcast_to(Y > cb['L3'][1] * 0 + front - 6, shape)[c]
    o = out[c]
    o[rim & (((lat < 13) & ~beh) | ((lat < 7) & beh))] = 104
    # basivertebral veins
    for v in levels[:-1]:
        i = int(round(cb[v][0]))
        for dz in range(-3, 4):
            z = i + dz
            yb = np.where(bodies[v][z, :, int(round(cen[z, 1]))])[0]
            if not len(yb):
                continue
            yb = yb.max()
            for dy in range(0, 9):
                hw = 3.6 * (1 - dy / 10)
                hz = 1.4 * (1 - dy / 10)
                if abs(dz) <= hz:
                    xs = np.arange(int(np.ceil(cen[z, 1] - hw)), int(cen[z, 1] + hw) + 1)
                    out[z, yb - dy, xs] = 215
    # the sac
    c = (slice(0, shape[0]), slice(int(cen[:, 0].min()) - 24, int(cen[:, 0].max()) + 24), slice(int(cen[:, 1].min()) - 34, int(cen[:, 1].max()) + 34))
    sc, o, bc = sac[c], out[c], bone[c]
    inside = (sc > 0.5) & ~bc
    o[(sc > 0.36) & ~inside & ~bc] = CODE['dura']
    o[inside] = CODE['csf']
    yo, xo = c[1].start, c[2].start
    yv, xv = np.mgrid[0:o.shape[1], 0:o.shape[2]].astype(np.float32)
    tip = cb['L1'][0] - 7
    nervy = np.zeros(o.shape, np.float32)                                      # how much of a voxel is nerve
    cordy = np.zeros(o.shape, np.float32)
    grey = np.zeros(o.shape, bool)
    prof_z = [0, 4, 12, 28, 50, 85, 130, 400]
    ax_tr, ax_ap = [0.6, 1.4, 2.8, 4.4, 5.1, 4.3, 4.1, 4.1], [0.6, 1.3, 2.4, 3.6, 4.1, 3.4, 3.3, 3.3]
    cordpos = lambda z: (cen[z, 0] - yo + np.interp(z - tip, [0, 40, 110], [0.8, 0.2, -0.8]), cen[z, 1] - xo)
    for z in range(int(tip), shape[0]):
        cy, cx = cordpos(z)
        a, b = np.interp(z - tip, prof_z, ax_tr), np.interp(z - tip, prof_z, ax_ap)
        rr = np.sqrt(((xv - cx) / a) ** 2 + ((yv - cy) / b) ** 2)
        cordy[z] = np.clip(0.5 - (rr - 1) * min(a, b), 0, 1)
        if a > 2:
            u, w = np.abs(xv - cx) / a, (yv - cy) / b
            grey[z] = ((np.abs(u - 0.30 - 0.10 * np.abs(w)) < 0.15) & (np.abs(w) < 0.58)) | ((u < 0.3) & (np.abs(w) < 0.12))
    roots = ['L2', 'L3', 'L4', 'L5', 'S1', 'S2', 'S3', 'S4']
    down = {**{v: cb[v][0] + 10 for v in ('L2', 'L3', 'L4', 'L5')}, 'S1': cb['S1'][0] + 14, 'S2': cb['S1'][0] - 6, 'S3': zsac + 12, 'S4': zsac + 5}
    rng = np.random.default_rng(3)
    for ri, v in enumerate(roots):
        ze, za = down[v], tip + 5 + 6.0 * (len(roots) - 1 - ri)
        for side in (-1, 1):
            for fil in range(4 if ri < 5 else 3):
                ju, jv, r = rng.normal(0, 0.055), rng.normal(0, 0.075), (0.86 if ri < 5 else 0.68) * rng.uniform(0.85, 1.1)
                ph = rng.uniform(0, 6.28)
                for z in range(max(0, int(ze)), min(shape[0], int(za))):
                    q = (z - ze) / (za - ze)
                    k = np.exp(-q / 0.13)
                    u = side * (0.16 + 0.66 * np.exp(-q * 2.3)) + ju * (1 - k) + 0.02 * np.sin(z / 9 + ph)
                    w = (0.60 + 0.12 * (fil % 2) - 0.42 * u * u - 0.16 * (fil // 2)) * (1 - k) - 0.28 * k + jv * (0.4 + 0.6 * (1 - k)) + (0.09 * (fil - 1.5)) * k
                    ap, tr = semi[z] - 1.1
                    py, px = cen[z, 0] - yo + w * ap, cen[z, 1] - xo + u * tr
                    if z > tip:                                                # up along the conus to where it joins
                        cy, cx = cordpos(z)
                        g = np.clip((z - tip) / 14, 0, 1)
                        a, b = np.interp(z - tip, prof_z, ax_tr) + 0.7, np.interp(z - tip, prof_z, ax_ap) + 0.5
                        an = np.radians(35 if fil else -35)
                        py = py * (1 - g) + g * (cy + b * np.sin(an))
                        px = px * (1 - g) + g * (cx + side * a * np.cos(an))
                    j0, i0 = int(py), int(px)
                    sl = (slice(max(0, j0 - 3), j0 + 5), slice(max(0, i0 - 3), i0 + 5))
                    dd = np.hypot(yv[sl] - py, xv[sl] - px)
                    nervy[z][sl] = np.maximum(nervy[z][sl], np.clip(r + 0.5 - dd, 0, 1) * min(1, 1.3 * r))
    n = np.maximum(nervy, 0)
    code = 1 + np.rint(31 * np.clip(n, 0, 1)).astype(np.int16)
    code = np.where(n >= 0.98, 44, code)
    cw = np.where(cordy >= 0.98, np.where(grey, 40, 57), 1 + np.rint(31 * cordy))
    code = np.where(cordy > n, cw, code).astype(np.uint8)
    o[inside] = code[inside]
    # the nerves outside it: sleeve, ganglion in the foramen, and away down the psoas
    okn = B & ~bone & (sac < 0.5)
    for v in ('T10', 'T11', 'T12', 'L1', 'L2', 'L3', 'L4', 'L5'):
        z = cb[v][0]
        zi = lambda q: int(np.clip(q, 0, shape[0] - 1))
        for side in (-1, 1):
            at = lambda dz, dx, dy: np.array([z + dz, cen[zi(z + dz), 0] + dy, cen[zi(z + dz), 1] + side * (semi[zi(z + dz), 1] + dx)])
            lum = v[0] == 'L'
            tube(out, [at(9, -1, -2.5), at(0, 1.5, -3), at(-8, 6, -3)], 1.5, CODE['nerve'], ok=okn)
            tube(out, [at(-6, 5, -3), at(-11, 9, -4)], 2.9 if lum else 2.2, CODE['nerve'], ok=okn)
            tube(out, [at(-11, 9, -4), at(-24, 17, -8), at(-46, 25, -14)] if lum else [at(-11, 9, -4), at(-13, 20, 0)], 1.9, CODE['nerve'], ok=okn)
    # ligamenta flava: from lamina to lamina behind the sac
    dsac = ndi.distance_transform_edt(~((sac[c] > 0.36)))
    behind = (np.arange(c[1].start, c[1].stop)[None, :, None] > cen[:, 0][:, None, None] + 1)
    near = ndi.distance_transform_edt(~(vbone[c] & (behind | False)))
    lf = behind & ~bc & (dsac > 1.0) & (dsac < 5.5) & (near < 7) & (H[c] > 22) & (o < 160) & (o > 99)
    o[lf] = 110

    # ---- skin, and nothing outside it
    ds = np.stack([ndi.distance_transform_edt(q) for q in B])
    out[B & (ds <= 1.9)] = CODE['skin']
    out[~B] = 0

    chi = np.full(shape, CHI['air'], np.float32)
    chi[B] = CHI['tissue']
    chi[(out >= 150) & (out < 164)] = CHI['fat']
    chi[bone] = CHI['bone']
    chi[B & (H < -500)] = CHI['air']
    chi[is_('lung')] = -2.0
    lo = 4.0
    b0 = fieldmap(downsample(chi, SP, lo), lo, downsample((B & ~is_('lung') & (H > -400)).astype(np.float32), SP, lo) > 0.7)
    # centred on the middle of L3, in the midline
    org = -np.array([cb['L3'][2], cb['L3'][1], cb['L3'][0]])
    mm = lambda p: [round(float(v), 1) for v in np.array([p[2], p[1], p[0]]) * SP + org]
    lv = np.argwhere(is_('liver'))
    kd = np.argwhere(is_('kidney'))
    meta = {'title': 'Trunk (MR)', 'exam': 'trunk',
            'source': 'TotalSegmentator v2 dataset, subject s0913 (29M), CC BY 4.0, Wasserthal et al. 2023, doi:10.5281/zenodo.10047292; discs, nerves, bile ducts built on it',
            'landmarks': {**{v: mm(cb[v]) for v in levels}, 'conus': mm([tip, *cen[int(tip)]]), 'liverTop': mm(lv[lv[:, 0].argmax()]), 'liverBottom': mm(lv[lv[:, 0].argmin()]),
                          'liver': mm(lv.mean(0)), 'kidneys': mm(kd.mean(0)), 'kidneyBottom': mm(kd[kd[:, 0].argmin()]), 'gallbladder': mm(g0)},
            'discs': {k: mm(ctr(q)) for k, q in discs.items()}}
    write('mrtrunk', out, SP, org, meta, b0, lo)


def tube(out, pts, r, code, ok, rim=None):
    """a smooth tube of radius r (mm) through pts [z, y, x]"""
    pts = np.asarray(pts, float)
    n = max(12, int(np.linalg.norm(np.diff(pts, axis=0), axis=1).sum() * 1.5))
    q = np.linspace(0, 1, n)
    if len(pts) == 3:
        c = np.outer((1 - q) ** 2, pts[0]) + np.outer(2 * q * (1 - q), 2 * pts[1] - (pts[0] + pts[2]) / 2) + np.outer(q ** 2, pts[2])
    else:
        t = np.linspace(0, 1, len(pts))
        c = ndi.gaussian_filter1d(np.stack([np.interp(q, t, pts[:, i]) for i in range(3)], 1), n / 14, axis=0, mode='nearest')
    k = r + 1.6
    lo = np.maximum(np.floor(c.min(0) - k), 0).astype(int)
    hi = np.minimum(np.ceil(c.max(0) + k) + 1, out.shape).astype(int)
    s = tuple(slice(a, b) for a, b in zip(lo, hi))
    g = np.stack(np.meshgrid(*[np.arange(a, b, dtype=np.float32) for a, b in zip(lo, hi)], indexing='ij'), -1)
    d = np.full(g.shape[:3], 99.0, np.float32)
    for p in c:
        d = np.minimum(d, ((g - p.astype(np.float32)) ** 2).sum(-1))
    d = np.sqrt(d)
    if rim is not None:
        out[s][ok[s] & (d < r + 1.1) & (d >= r)] = rim
    out[s][ok[s] & (d < r)] = code


if __name__ == '__main__':
    main()
