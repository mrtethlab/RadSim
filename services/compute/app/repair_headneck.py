"""The head and neck's face, made good where the scan was not.

    python -m app.repair_headneck [out.bin]

The scan (TotalSegmentator s1082) was blurred over the face before it was published, and its fillings
threw a streak across the mouth: the teeth came out as one slab of bone from cheek to cheek, the
joint-space pass (joint_space.py) took the gaps between them, and the jaws' marrow and the mastoids',
for joints and filled them with cartilage, and the front walls of the maxillary sinuses were blurred
away, leaving the sinuses open to pockets of air under the cheeks. What is put back:

- the sinuses' front walls, on the surface that joins the bone still there round them (the cheekbone,
  the orbit's rim, the nose's opening, the tooth sockets);
- the teeth, fourteen a jaw: common adult sizes (crown 7-10 mm, root 11-16) set along this patient's own
  sockets, enamel over dentine, the upper front ones a little ahead of the lower;
- the sockets' bone between and round the roots; marrow where the jaws and the skull base held cartilage;
- soft tissue where the streak and its speckle were, and where the air pockets were.

Nothing else is touched: the grid, the spine and its discs, the airway and the neck are the scan's. It
starts from the volume as it was first shipped (git), so it can be run again.
"""
from __future__ import annotations

import subprocess
import sys

import numpy as np
from scipy import ndimage as ndi
from scipy.interpolate import RBFInterpolator, splev, splprep

from app.build_limbs import MODELS

BEFORE = 'f030186'                          # the commit whose volume this starts from
NZ, NY, NX = 244, 186, 311
S = 1.5                                     # mm
AIR, LUNG, FAT, MUSCLE, SOFT, CART, TRAB, CORT, ENAMEL = 0, 1, 2, 7, 10, 16, 17, 18, 19
MID = 159.5                                 # the midline (x)
BITE = 120.2                                # the plane the teeth meet in (z)
# the middle of the sockets, from the scan: (away from the midline, y), front to back
UPPER = [(0, 163.5), (8.5, 161), (13.5, 155), (17.5, 146), (19.8, 135)]
LOWER = [(0, 160.5), (8, 158), (13.2, 151.5), (17.2, 143), (21.8, 131)]
# mm along the arch, across it, crown, root; roots side by side
TEETH = {
    'upper': [(8.5, 7.0, 10.0, 13.0, 1), (6.6, 6.2, 9.0, 13.0, 1), (7.6, 8.0, 10.0, 16.0, 1), (7.0, 9.0, 8.4, 14.0, 1), (6.8, 9.0, 8.0, 14.0, 1), (10.2, 11.0, 7.5, 12.5, 2), (9.6, 10.8, 7.2, 11.5, 2)],
    'lower': [(5.4, 6.0, 9.0, 12.5, 1), (5.8, 6.3, 9.3, 13.5, 1), (6.9, 7.6, 10.5, 15.5, 1), (7.0, 7.7, 8.5, 14.0, 1), (7.2, 8.0, 8.0, 14.0, 1), (11.0, 10.2, 7.5, 13.5, 2), (10.6, 10.0, 7.0, 12.5, 2)],
}


def original(name='headneck', shape=(NZ, NY, NX)):
    raw = subprocess.run(['git', 'show', f'{BEFORE}:apps/web/public/models/{name}/{name}.mat.bin'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(shape).copy()


def arch(pts):
    """A jaw's curve, sampled finely from the midline back: points (d, y) mm, arc length, unit tangent."""
    p = np.array(pts, float) * S
    full = np.vstack([p[:0:-1] * [-1, 1], p])
    tck, _ = splprep(full.T, s=0)
    q = np.array(splev(np.linspace(0, 1, 4001), tck)).T[2000:]
    t = np.gradient(q, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None]
    return q, np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]), t


def sub(z, y, x, n=3):
    """The sample points (mm) of a block of voxels, n a side: arrays shaped (Z, Y, X, n^3)."""
    o = (np.arange(n) + 0.5) / n - 0.5
    oz, oy, ox = [v.ravel() for v in np.meshgrid(o, o, o, indexing='ij')]
    Z, Y, X = np.meshgrid(z, y, x, indexing='ij')
    return (Z[..., None] + oz) * S, (Y[..., None] + oy) * S, (X[..., None] + ox) * S


def tooth(u, v, h, w, b, crown, root, roots, grow=0.0):
    """Inside a tooth (grow: mm in from its surface, for the dentine): u along the arch, v across it, h from the biting edge."""
    g = -grow
    k = np.clip((h - crown) / root, 0, 1)
    c = np.where(h < crown, 1 - 0.10 * (h / crown) ** 2 - 0.10 * np.clip(1 - h / 2.0, 0, 1) ** 2, (0.9 - 0.52 * k ** 1.3))
    if roots == 2:
        split = np.clip((h - crown - 2.5) / 2.0, 0, 1)
        uu = np.abs(u) - split * w * 0.25
        a = np.where(split > 0, w / 2 * c * (1 - 0.48 * split), w / 2 * c)
        uu = np.where(split > 0, uu, u)
    else:
        uu, a = u, w / 2 * c
    e = b / 2 * np.where(h < crown, c * (0.55 + 0.45 * np.clip(h / (0.55 * crown), 0, 1)) if roots == 1 and b < 8.5 else c, c)
    a, e = np.maximum(a + g, 0.05), np.maximum(e + g, 0.05)
    return (np.abs(uu / a) ** 2.5 + np.abs(v / e) ** 2.5 < 1) & (h > -g) & (h < crown + root + g)


def lean(jaw, along):
    """How far back a root goes for each mm it goes in: the jaws slope away from the front teeth."""
    return (0.38 if jaw == 'lower' else 0.16) * np.clip(1.15 - along / 45, 0.15, 1)


def teeth(m, jaw, count=7):
    """Set one jaw's teeth; returns the crowns' and the roots' shares of each voxel."""
    q, L, T = arch(UPPER if jaw == 'upper' else LOWER)
    up = 1 if jaw == 'upper' else -1
    z0 = BITE + up * 0.15
    s = 0.0
    crowns, roots_, dent, contact = (np.zeros(m.shape, np.float32) for _ in range(4))
    for w, b, crown, root, n in TEETH[jaw][:count]:
        i = int(np.searchsorted(L, s + w / 2)); s += w
        c, t = q[min(i, len(q) - 1)], T[min(i, len(q) - 1)]
        for side in (-1, 1):
            cx, cy = MID * S + side * c[0], c[1]
            tx, ty = side * t[0], t[1]
            z = np.arange(int(z0 - 2) if up > 0 else int(z0 - (crown + root) / S - 2), int(z0 + (crown + root) / S + 3) if up > 0 else int(z0 + 3))
            y = np.arange(int(cy / S) - 7, int(cy / S) + 8); x = np.arange(int(cx / S) - 7, int(cx / S) + 8)
            Z, Y, X = sub(z, y, x)
            # the bite is not a plane: the back teeth climb (the curve of Spee), and cusps meet fissures
            u0, v0 = (X - cx) * tx + (Y - cy) * ty, -(X - cx) * ty + (Y - cy) * tx
            cusp = 0.9 * np.cos(np.clip(u0 / w, -0.5, 0.5) * 2 * np.pi * (2 if n == 2 else 1)) * np.cos(np.clip(v0 / b, -0.5, 0.5) * 2 * np.pi) if b > 8.5 else 0.0
            h = up * (Z - z0 * S) - up * 1.7 * ((s - 26) / 26) ** 2 + 0.7 + up * cusp * 0.8
            back = lean(jaw, s) * np.clip(h - 0.6 * crown, -4, None)         # the roots lie behind the crowns, most at the front
            u, v = (X - cx) * tx + (Y + back - cy) * ty, -(X - cx) * ty + (Y + back - cy) * tx
            whole = tooth(u, v, h, w, b, crown, root, n)
            inner = tooth(u, v, h, w, b, crown, root, n, grow=1.35) & (h > 1.6)
            # where it touches the next one along: the crowns' widest part
            touch = ((np.abs(u) - w / 2) / 1.3) ** 2 + (v / (0.30 * b)) ** 2 + ((h - 0.40 * crown) / (0.32 * crown)) ** 2 < 1
            sl = np.ix_(z, y, x)
            contact[sl] = np.maximum(contact[sl], touch.mean(-1))
            crowns[sl] = np.maximum(crowns[sl], (whole & (h <= crown)).mean(-1))
            roots_[sl] = np.maximum(roots_[sl], (whole & (h > crown)).mean(-1))
            dent[sl] = np.maximum(dent[sl], (inner & (h <= crown)).mean(-1))
    return np.maximum(crowns, contact), roots_, dent


def band(jaw, half, z, extra=0.0):
    """How far (mm, positive inside) a voxel column is within `half` of the jaw's curve."""
    q, L, _ = arch(UPPER if jaw == 'upper' else LOWER)
    end = sum(t[0] for t in TEETH[jaw]) + extra
    q = q[L <= end]
    y, x = np.meshgrid(np.arange(NY) * S, np.arange(NX) * S, indexing='ij')
    from scipy.spatial import cKDTree
    d, _ = cKDTree(q).query(np.column_stack([np.abs(x.ravel() - MID * S), y.ravel()]))
    return half - d.reshape(NY, NX)


def specks(m, where, limit):
    """Loose crumbs of bone in the soft tissue (noise the thresholds took for bone) back to muscle."""
    bone = np.isin(m, [TRAB, CORT, CART])
    lab, n = ndi.label(bone, structure=np.ones((3, 3, 3)))
    size = np.bincount(lab.ravel())
    # and the lace that hangs a crumb on a real bone by a corner
    thin = bone & (ndi.uniform_filter(bone.astype(np.float32), 3) * 27 < 7.5) & (m == TRAB)
    small = (size[lab] < limit) & bone
    m[(small | thin) & where] = MUSCLE
    return m


def repair(m, count=7):
    zz, yy, xx = np.meshgrid(np.arange(NZ), np.arange(NY), np.arange(NX), indexing='ij', sparse=True)
    ax = np.abs(xx - MID)
    out = m.copy()

    # ---- marrow where the jaws and the skull base were given cartilage (the spine keeps its own)
    c = out == CART
    out[c & (zz < 150) & (yy >= 124)] = TRAB
    out[c & (zz >= 136) & (ax > 24)] = TRAB

    # ---- the pockets of air under the skin of the face: fat. (The nose's own air is behind its wings.)
    # (outside: what opens past the nostrils)
    lab, _ = ndi.label(np.pad(ndi.binary_erosion(np.pad(m == AIR, 9, constant_values=True), iterations=6), 0)[9:-9, 9:-9, 9:-9])
    skin_d = ndi.distance_transform_edt(lab != lab[-1, -1, 0]) * S - 6 * S
    pocket = (out == LUNG) & (skin_d < 7.5) & (yy > 100) & (zz < 215)
    nose = (zz > 134) & (zz < 172) & (ax < 9)
    out[pocket & ~nose] = FAT

    # ---- the front of the maxilla: the surface through the bone round the gap, over both sides together
    made = 0
    G = np.stack(np.meshgrid(np.arange(9, 36), np.arange(137, 162), indexing='ij'), -1).reshape(-1, 2).astype(float)
    quad = lambda p: np.column_stack([np.ones(len(p)), p[:, 0], p[:, 1], p[:, 0] ** 2, p[:, 0] * p[:, 1], p[:, 1] ** 2])
    for side in (-1, 1):
        P = []
        for z in range(134, 164):
            for a in range(9, 38):
                col = np.isin(out[z, 140:172, int(round(MID + side * a))], [CORT, TRAB])
                if col.any():
                    P.append((a, z, 140 + int(np.nonzero(col)[0].max())))
        P = np.array(P, float)
        ok = np.ones(len(P), bool)
        for tol in (6, 4, 3, 2.5, 2.5):                     # the wall is the foremost bone: what lies behind the rest is not it
            c = np.linalg.lstsq(quad(P[ok, :2] - [22, 148]), P[ok, 2], rcond=None)[0]
            e = P[:, 2] - quad(P[:, :2] - [22, 148]) @ c
            ok = (e > -tol * 0.7) & (e < tol * 1.3)
        base = quad(G - [22, 148]) @ c
        near = RBFInterpolator(P[ok, :2], P[ok, 2], smoothing=25, neighbors=50, kernel='thin_plate_spline')(G)
        front = np.clip(near, base - 2, base + 2)
        shell = np.zeros(m.shape, bool)
        for (a, z), f in zip(G.astype(int), front):
            x, y = int(round(MID + side * a)), int(round(f))
            back = np.isin(m[z, y - 12:y, x], [LUNG, AIR]).sum()
            if back < 5 or np.isin(out[z, y - 2:y + 4, x], [CORT, TRAB]).any():
                continue
            shell[z, y, x] = True
            ahead, behind = out[z, y + 1:, x], out[z, y - 4:y, x]
            ahead[ahead == LUNG] = FAT
            behind[np.isin(behind, [FAT, MUSCLE, SOFT])] = LUNG
        made += int(shell.sum())
        # steps between neighbouring columns closed, so no air shows through the wall
        thick = ndi.binary_dilation(shell, np.ones((1, 1, 3), bool)) | ndi.binary_dilation(shell, np.ones((3, 1, 1), bool))
        out[shell | (thick & (out == LUNG) & ndi.binary_dilation(out == FAT))] = CORT
    # and the lining made whole: no sinus against soft tissue anywhere at the front
    lab, _ = ndi.label((out == LUNG) & (ax >= 9) & (ax <= 38) & (zz >= 134) & (zz <= 164) & (yy >= 128))
    big = np.bincount(lab.ravel()) > 400
    big[0] = False
    rim = ndi.binary_dilation(big[lab], ndi.generate_binary_structure(3, 1)) & np.isin(out, [FAT, MUSCLE, SOFT])
    rim &= (yy >= 149) & (zz >= 137) & (zz <= 161) & (ax >= 13) & (ax <= 37)
    out[rim] = CORT
    print('sinus wall:', made, 'columns,', int(rim.sum()), 'voxels closed')
    # the streaks' crumbs in the tip and wings of the nose (its bones end above, at the spine below)
    out[(zz >= 136) & (zz <= 157) & (ax < 13) & (yy > 169) & np.isin(out, [TRAB, CORT, CART])] = SOFT

    # ---- the mouth: the streak out, the teeth in
    up, lo = band('upper', 5.6, None, 1.5), band('lower', 5.2, None, 1.5)
    ramus = (yy < 134) & (ax > 21)
    slab = (zz >= 112) & (zz <= 128) & (yy >= 100) & ~ramus
    bone = np.isin(out, [TRAB, CORT, CART])
    spine = (yy < 118)
    out[slab & bone & ~spine] = MUSCLE
    # the sockets, up to the necks of the teeth
    un, ln = BITE + 8.2 / S + 1.2, BITE - 8.6 / S - 1.2
    socket_u = (zz >= un) & (zz <= 136) & (up[None] > np.clip((un + 2 - zz) * 0.9, 0, 2))
    # (the lower jaw slopes back as it goes down: its band with it)
    low = np.stack([lo[np.clip(np.arange(NY) + int(round(0.30 * max(0, ln - z))), 0, NY - 1)] for z in range(NZ)])
    socket_l = (zz <= ln) & (zz >= 105) & (low > np.clip((zz - ln + 2) * 0.9, 0, 2) + np.clip((109 - zz) * 0.8, 0, None))
    # up to the sinus' floor
    above = ndi.maximum_filter1d(np.isin(out, [TRAB, CORT, LUNG]).astype(np.uint8), 6, axis=0, origin=-3) > 0
    socket_u |= (zz > 134) & (zz <= 141) & (up[None] > 1) & above
    grow = (socket_u | socket_l) & np.isin(out, [FAT, MUSCLE, SOFT, CART])
    out[grow] = TRAB
    jaws = np.isin(out, [TRAB, CORT]) & (zz >= 90) & (zz <= 138) & (yy >= 118)
    edge = jaws & ~ndi.binary_erosion(np.isin(out, [TRAB, CORT]), ndi.generate_binary_structure(3, 1))
    out[edge & (socket_u | socket_l)] = CORT
    for jaw in ('upper', 'lower'):
        crowns, roots, dent = teeth(m, jaw, count)
        out[roots >= 0.5] = CORT
        out[crowns >= 0.5] = ENAMEL
        out[(crowns >= 0.5) & (dent >= 0.5)] = CORT
    # the streak's lace in the floor of the mouth and beside the throat
    inside = (low < -4.0) & (zz >= 92) & (zz <= ln + 1) & (yy >= 128) & (ax < 24)
    out[inside & (out == TRAB)] = MUSCLE
    hard = ndi.uniform_filter((out == CORT).astype(np.float32), 5) * 125
    out[(zz >= 115) & (zz <= 124) & (yy >= 104) & (yy < 124) & (ax > 13) & (out == TRAB) & (hard < 14)] = MUSCLE
    out = specks(out, (yy >= 96) & (zz >= 85) & (zz < 175), 40)
    return out


def jaw_weights():
    """The mouth's opening (headneck.jaww.bin, tools/measure_joints.py) parted where the teeth now part: with the
    jaws one slab its half-way line ran through the upper crowns, and they opened with the lower jaw."""
    raw = subprocess.run(['git', 'show', f'{BEFORE}:apps/web/public/models/headneck/headneck.jaww.bin'], capture_output=True, check=True).stdout
    w = np.frombuffer(raw, np.uint8).reshape(93, 71, 118).astype(np.float32)
    o, sp = (-23.25, -13.875, -18.225), 0.4                 # cm, the grid's header in joints.json
    vox = lambda k, n, i: (k * sp + o[i]) / 0.15 + (n - 1) / 2
    z, y, x = vox(np.arange(93), NZ, 2), vox(np.arange(71), NY, 1), vox(np.arange(118), NX, 0)
    out = w.copy()
    zz = np.arange(93, dtype=np.float32)
    for j, yj in enumerate(y):
        for i, xi in enumerate(x):
            if yj < 124 or abs(xi - MID) > 36:
                continue
            k = np.interp(yj, [124, 131], [0, 1]) * np.interp(abs(xi - MID), [28, 36], [1, 0])
            col = w[:, j, i]
            c = np.nonzero((col[:-1] >= 127.5) & (col[1:] < 127.5) & (z[:-1] > 100) & (z[:-1] < 145))[0]
            if not len(c):
                continue
            c = c[0] + (col[c[0]] - 127.5) / (col[c[0]] - col[c[0] + 1])
            along = max(0.0, 163 - yj) * S * 1.12
            bite = BITE + 1.7 / S * ((along - 26) / 26) ** 2 * (along < 60) + 0.1
            at = (bite - z[0]) / (z[1] - z[0])
            v = np.interp(zz + (c - at) * np.exp(-((zz - at) / 9) ** 2), zz, col)
            v = np.clip(127.5 + (v - 127.5) * (1 + 0.8 * np.exp(-((zz - at) / 4) ** 2)), 0, 255)
            out[:, j, i] = col + (v - col) * k
    return np.round(out).astype(np.uint8)


if __name__ == '__main__':
    m = original()
    r = repair(m)
    if len(sys.argv) == 1:
        jaw_weights().tofile(MODELS / 'headneck' / 'headneck.jaww.bin')
    path = sys.argv[1] if len(sys.argv) > 1 else str(MODELS / 'headneck' / 'headneck.mat.bin')
    r.tofile(path)
    print('changed', int((m != r).sum()), 'of', m.size, 'voxels; enamel', int((r == ENAMEL).sum()), '->', path)
