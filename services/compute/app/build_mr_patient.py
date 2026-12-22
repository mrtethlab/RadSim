"""The patient on the MR table, as surfaces for the 3D room (nothing is imaged from these).

    head   the sculpted head (face.py) on its neck and the top of the chest
    hair   short, over the scalp
    body   the forearms, sculpted, with the library's hand (models/hand) at each wrist, its fingers
           relaxed; the knees and calves, from the library's leg (models/lowerextremity) and its mirror
    socks  the same legs' feet, in hospital socks
    gown   a cloth over a trunk made of sections: it hangs past the thighs, stands clear of the arms, the
           legs and the neck where they come out of it
    top    a height map of the lot, 2 cm apart, for the blanket the browser drapes over it

(The first version was cut whole from a 2 mm postmortem scan, whose arms lay against the flanks: the
forearms and the thighs came out as one lump, and the gown was cut through by a hand.)

Frame: millimetres, +x the patient's left, +y posterior, +z superior; the back rests on y = REST.
Run from services/compute (about 40 s):  .venv/Scripts/python -m app.build_mr_patient
Writes public/models/mrpatient/: mrpatient.json and mrpatient.bin.gz (part by part: int16 positions at
0.05 mm, uint32 triangle indices, and the colour of each vertex, linear, 4 bytes, where the part has one).
"""
from __future__ import annotations

import gzip
import json
import os

import numpy as np
from scipy import ndimage as ndi
from skimage import measure

from . import face
from .face import cap, ell, smax, smin
from .mr_common import MODELS

REST = 137.0
YAW = 9
HEAD = np.array([0.0, 31.0, 880.0])                         # midway between the ear canals
SHOULDER, ELBOW, WRIST = (np.array(p, float) for p in ((-168, 62, 722), (-211, 90, 446), (-224, 90, 206)))
KNEE = np.array([-118.0, 15.0, -200.0])                     # the front of the right patella
HEM, CUFF, SOCK = -118.0, 470.0, -500.0


def sdf(m, sp):
    return (ndi.distance_transform_edt(m) - ndi.distance_transform_edt(~m)).astype(np.float32) * sp


def grid(x, y, z, h):
    ax = [np.arange(a, b, h, dtype=np.float32) for a, b in (z, y, x)]
    Z, Y, X = np.meshgrid(*ax, indexing='ij')
    return X, Y, Z, np.array([x[0], y[0], z[0]], float)


def surface(d, h, o, taubin=0):
    v, f, _, _ = measure.marching_cubes(np.pad(d, 1, constant_values=-5).astype(np.float32), 0)
    v = v[:, ::-1] * h + o - h
    if taubin:
        e = np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
        e = np.vstack([e, e[:, ::-1]])
        deg = np.bincount(e[:, 0], minlength=len(v)).astype(float)[:, None]
        for _ in range(taubin):
            for lam in (0.5, -0.52):
                v = v + lam * (np.stack([np.bincount(e[:, 0], v[e[:, 1], c], len(v)) for c in range(3)], 1) / np.maximum(deg, 1) - v)
    # triangles facing outward (the axes were reversed)
    c = v[f]
    if np.einsum('ij,ij->i', c[:, 0], np.cross(c[:, 1], c[:, 2])).sum() < 0:
        f = f[:, ::-1]
    return v, f


def keep(v, f, on):
    f = f[on[f].any(1)]
    u = np.unique(f)
    m = np.zeros(len(v), int)
    m[u] = np.arange(len(u))
    return v[u], m[f]


def bend(v, s0, L, angle, along, toward, y0):
    """Curl v past s0 on the axis `along`, over a length L, by `angle` (radians) toward +`toward`."""
    v = v.copy()
    s, t = v[:, along] - s0, v[:, toward] - y0
    q = np.clip(s, 0, L)
    th, R = angle * q / L, L / angle
    rest = np.clip(s - L, 0, None)
    a = (R - t) * np.sin(th) + rest * np.cos(th)
    b = R - (R - t) * np.cos(th) + rest * np.sin(th)
    w = s > 0
    v[w, along], v[w, toward] = s0 + a[w], y0 + b[w]
    return v


def rot(axis, a):
    c, s = np.cos(a), np.sin(a)
    i, j = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[axis]
    m = np.eye(3)
    m[i, i] = m[j, j] = c
    m[i, j], m[j, i] = -s, s
    return m


def right_hand():
    """The library's right hand (palm down, fingers up its z), relaxed and laid beside the thigh."""
    import trimesh
    m = trimesh.load(os.path.join(MODELS, 'hand', 'hand_skin.glb'), force='mesh')
    v = np.asarray(m.vertices, float)
    mid = lambda z0: v[np.abs(v[:, 2] - z0) < 3].mean(0)
    # straighten the wrist: the forearm's stump leaves it at an angle
    a, b = mid(-58), mid(-112)
    lean = np.arctan2(b[0] - a[0], a[2] - b[2])
    w = v * (np.sign(lean) or 1, 1, -1)
    w = bend(w, 45, 34, -abs(lean) * 0.9, 2, 0, a[0] * np.sign(lean)) * (np.sign(lean) or 1, 1, -1)
    v = bend(w, 6, 88, 0.80, 2, 1, float(np.median(v[:, 1])))                  # the fingers curl toward the palm (+y)
    c = v[np.abs(v[:, 2] + 88) < 5].mean(0)
    v = (v - c) @ rot('y', np.pi).T                                             # fingers down the table, the back of the hand up
    v = v @ rot('z', np.radians(-52)).T                                         # half turned: the thumb up, the palm to the thigh
    v = v @ rot('y', np.radians(YAW)).T                                         # the fingers a little away from the thigh
    # raised or lowered at the wrist until it just rests on the mattress
    lo, hi = np.radians(-40), np.radians(40)
    down = lambda a: (v @ rot('x', a).T)[:, 1].max() + WRIST[1]
    up = down(lo) < down(hi)
    for _ in range(30):
        a = (lo + hi) / 2
        lo, hi = (a, hi) if (down(a) < REST - 1) == up else (lo, a)
    v = v @ rot('x', (lo + hi) / 2).T
    m.vertices = v + WRIST
    return m


def forearm(p):
    e, w = ELBOW, WRIST
    at = lambda t, dx=0, dy=0: e + (w - e) * t + np.array([dx, dy, 0])
    d = cap(p, SHOULDER, e, 54, 43)
    d = smax(d, cap(p, e, at(0.28, -2, -4), 41, 44), 14)
    d = smax(d, cap(p, at(0.28, -2, -4), at(1.02), 44, 25.5), 14)
    return smax(d, ell(p, e + np.array([6, 16, 0]), (20, 22, 26)), 14)           # the point of the elbow


def leg():
    """The library's right leg from mid thigh to toes: its signed distance on a 2 mm grid, and that grid's origin."""
    d = os.path.join(MODELS, 'lowerextremity', 'lowerextremity')
    j = json.load(open(d + '.model.json', encoding='utf-8'))
    nx, ny, nz = j['dims']
    m = np.memmap(d + '.mat.bin', np.uint8, 'r', shape=(nz, ny, nx))[:760]
    m = (m[: 760, : ny // 2 * 2, : nx // 2 * 2] > 0).reshape(380, 2, ny // 2, 2, nx // 2, 2).mean((1, 3, 5)) > 0.5
    lab, _ = ndi.label(m)
    m = ndi.binary_fill_holes(lab == np.bincount(lab.ravel())[1:].argmax() + 1)
    m = ndi.binary_opening(np.pad(m, 12), iterations=2)
    s = ndi.gaussian_filter(sdf(m, 2.0), 1.5)
    # the front of the knee: the foremost skin about 476 mm up, where the patella is
    k = 476 // 2 + 12
    ys, xs = np.nonzero(m[k])
    y0 = ys.min()
    x0 = xs[ys == y0].mean()
    o = KNEE - np.array([x0 * 2.0, y0 * 2.0 + 0, k * 2.0])
    return s, o


SECTIONS = np.array([                                       # the trunk: height, half width, front, back
    (800, 60, 20, 112), (765, 118, 4, 124), (735, 150, -20, 130), (690, 162, -44, 134), (620, 163, -62, 136), (550, 158, -63, 136),
    (450, 148, -58, 136), (360, 148, -56, 136), (260, 156, -48, 136), (150, 168, -38, 137), (40, 176, -28, 137), (-60, 188, -10, 136), (-160, 196, 2, 134)], float)[::-1]


def trunk(x, y, z, n=2.5):
    a, f, b = (np.interp(z, SECTIONS[:, 0], SECTIONS[:, k]) for k in (1, 2, 3))
    c, h = (f + b) / 2, (b - f) / 2
    r = (np.abs(x / a) ** n + np.abs((y - c) / h) ** n) ** (1 / n)
    return (1 - r) * np.minimum(a, h) * 0.9


def linear(c):
    c = c / 255
    return np.c_[np.rint(np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4) * 255), np.full(len(c), 255)].astype(np.uint8)


def main():
    import trimesh
    mirror = lambda v, f: (v * (-1, 1, 1), f[:, ::-1])
    skin = face.SKIN

    # ---- the arm: forearm and hand as one surface
    hand = right_hand()
    h = 2.0
    X, Y, Z, o = grid((-300, -140), (10, 142), (-30, 520), h)
    lo1 = np.floor(hand.bounds[0]) - 8                      # the hand's own distance, on a 1 mm grid
    pts = np.rint(hand.voxelized(0.8).fill().points - lo1).astype(int)
    hm = np.zeros((np.ceil(hand.bounds[1] - lo1).astype(int) + 9)[::-1], bool)
    hm[tuple(pts[:, ::-1].T)] = True
    h1 = ndi.gaussian_filter(sdf(ndi.binary_closing(hm), 1.0), 1.25)
    hd = ndi.map_coordinates(h1, [Z - lo1[2], Y - lo1[1], X - lo1[0]], order=1, mode='constant', cval=-60)
    arm = smax(forearm((X, Y, Z)), hd, 9)
    va, fa = surface(arm, h, o, 3)
    print('arm', va.min(0).round(), va.max(0).round())
    ao, ah = o, h
    arm_at = lambda x, y, z: smax(forearm((-np.abs(x), y, z)), ndi.map_coordinates(hd, [(z - ao[2]) / ah, (y - ao[1]) / ah, (-np.abs(x) - ao[0]) / ah], order=1, mode='constant', cval=-60), 9)

    # ---- the legs
    ls, lo = leg()
    leg_at = lambda x, y, z: ndi.map_coordinates(ls, [(z - lo[2]) / 2, (y - lo[1]) / 2, (-np.abs(x) - lo[0]) / 2], order=1, mode='constant', cval=-60)
    vl, fl = surface(ls[::2, ::2, ::2], 4.0, lo, 3)
    print('leg', vl.min(0).round(), vl.max(0).round())
    X, Y, Z, so = grid((lo[0], lo[0] + ls.shape[2] * 2), (lo[1], lo[1] + ls.shape[1] * 2), (lo[2], SOCK + 8), 3.0)
    foot = ndi.gaussian_filter(sdf(ndi.binary_closing(np.pad(leg_at(X, Y, Z) > 0, 8), iterations=4)[8:-8, 8:-8, 8:-8], 3.0), 1.3)
    band = 1.2 * np.clip((Z - (SOCK - 24)) / 2, 0, 1)
    sock = smin(foot + 2.6 + band, SOCK - Z + 0.03 * (Y - 70), 1.5)
    vs, fs = surface(sock, 3.0, so, 2)

    # ---- the gown
    h = 4.4
    X, Y, Z, o = grid((-262, 263), (-100, 146), (HEM - 14, 830), h)
    p = (-np.abs(X), Y, Z)
    up = cap(p, (-60, 62, 742), SHOULDER, 54, 52)
    up = smax(up, cap(p, SHOULDER, SHOULDER + (ELBOW - SHOULDER) * 0.98, 53, 52), 18)
    up = np.minimum(up, Z - CUFF)
    d = smax(trunk(X, Y, Z), up, 26)
    d = smax(d, leg_at(X, Y, Z) + 4 - 0.75 * np.clip(Z + 95, 0, None), 30)
    d = ndi.gaussian_filter(d, 1.25)
    # cloth hangs: long soft folds down the skirt and the flanks, creases drawn from the armpits and across the waist
    front = np.exp(-((Y - 120) / 120) ** 4)
    skirt = np.clip((180 - Z) / 220, 0, 1)
    ph = X / 15.5 + 1.1 * np.sin(Z / 97 + 0.6) + 0.5 * np.sin(X / 41)
    fold = 2.6 * skirt * np.sin(ph) * np.clip((130 - Y) / 60, 0, 1)
    ax = np.abs(X)
    r = np.hypot(ax - 166, Z - 640)                         # (from the armpit, fading before the breastbone)
    fold += 1.8 * np.exp(-((r - 62) / 30) ** 2) * np.sin(np.arctan2(Z - 640, 166 - ax) * 8 + 0.5 * np.sign(X)) * np.clip((168 - ax) / 20, 0, 1)
    fold += 1.5 * np.exp(-((Z - 330) / 90) ** 2) * np.sin(Z / 13 + X / 60 + 0.8 * np.sin(X / 50)) * front
    fold += 1.1 * np.sin(X / 38 + 1.4 * np.sin(Z / 75)) * np.sin(Z / 58 + 0.7)
    fold -= 7 * skirt * np.exp(-(X / 34) ** 2) * (Y < 60)
    gown = d + 7.5 + fold
    gown = smin(gown, Z - (HEM + 3.5 * np.sin(X / 37)), 3)
    neck = face.head(X - HEAD[0], Y - HEAD[1], Z - HEAD[2], ears=False)
    round_neck = lambda x, y, z: ell((x, y, z), (0, 24, 806), (83, 96, 70))            # a round neckline, lower in front
    gown = smin(gown, -round_neck(X, Y, Z), 3)
    # and stands clear of what comes out of it: at the cuffs, the hem and the collar, and of the hands all along
    af, lf = arm_at(X, Y, Z), leg_at(X, Y, Z)
    near = lambda u, w: np.clip(1 - u / w, 0, 1)
    # (the hand presses the cloth in: a soft hollow under it, not a cut round each finger)
    press = np.clip((Z - 262) / 30, 0, 1)
    soft = ndi.gaussian_filter(af, 2.2)
    gown = smin(gown, -(np.maximum(af, soft) + 3.0) + 400 * press, 16)
    gown = smin(gown, -(af + 3.5) + 400 * np.clip((Z - (CUFF + 34)) / 12, 0, 1) + 400 * (1 - press), 2)
    gown = smin(gown, -(lf + 4.0) + 400 * np.clip((Z - (HEM + 40)) / 12, 0, 1), 2)
    gown = smin(gown, -(smax(neck, trunk(X, Y, Z) - 2, 24) + 1.5) + 400 * np.clip((-22 - round_neck(X, Y, Z)) / 8, 0, 1), 2)
    lab, n = ndi.label(gown > 0)
    if n > 1:
        gown = np.where((lab == np.bincount(lab.ravel())[1:].argmax() + 1) | (gown <= 0), gown, -1.0)
    vg, fg = surface(gown, h, o, 6)
    go, gh = o, h
    gown_at = lambda v: ndi.map_coordinates(gown, [(v[:, 2] - go[2]) / gh, (v[:, 1] - go[1]) / gh, (v[:, 0] - go[0]) / gh], order=1, mode='constant', cval=-50)

    # ---- the head, its neck running into the chest inside the collar
    h = 1.9
    X, Y, Z, o = grid((-104, 105), (-92, 138), (690, 1012), h)
    hd2 = face.head(X - HEAD[0], Y - HEAD[1], Z - HEAD[2])
    chest = trunk(X, Y, Z)
    d = smax(hd2, np.where(Z < 800, chest, -60), 24)
    vh, fh = surface(d, h, o, 0)
    v0 = vh - HEAD
    ch = face.tint(v0)

    # ---- the hair
    q = Y - HEAD[1]
    line = np.interp(q, (-96, -74, -52, -36, -24, -14, -6, 4, 26, 36, 58, 100), (80, 72, 60, 46, 22, 8, 20, 46, 46, 14, -16, -30)) + 8 * np.exp(-((np.abs(X) - 44) / 14) ** 2) * (q < -56)
    rng = np.random.default_rng(4)
    no = ndi.gaussian_filter(rng.standard_normal(X.shape).astype(np.float32), (1.5, 1.5, 0.8))
    no /= no.std()
    bald = face.head(X - HEAD[0], q, Z - HEAD[2], ears=False)
    t = np.clip((Z - HEAD[2] - line) / 26, 0, 1)
    hair = smin(bald + 0.8 + 6.0 * t ** 0.7 + 0.8 * no, 0.5 * (Z - HEAD[2] - line) + 0.5 * no, 2)
    vr, fr = surface(hair, h, o, 1)
    hd_in = ndi.map_coordinates(bald, [(vr[:, 2] - o[2]) / h, (vr[:, 1] - o[1]) / h, (vr[:, 0] - o[0]) / h], order=1)
    vr, fr = keep(vr, fr, hd_in < 0.3)

    # ---- the skin that shows, and a margin of it under the cloth
    warm = lambda v, w: skin * (1 - w[:, None]) + np.array([200, 134, 112.0]) * w[:, None]
    va, fa = keep(va, fa, gown_at(va) < 3)
    va, fa = keep(va, fa, va[:, 2] < CUFF + 40)
    k = np.clip((70 - va[:, 2]) / 60, 0, 1) * 0.28 + 0.30 * np.exp(-((va[:, 2] - ELBOW[2]) / 26) ** 2) * (va[:, 1] > 104)
    ca = warm(va, k)
    vl, fl = keep(vl, fl, (gown_at(vl) < 3) & (vl[:, 2] < HEM + 46) & (vl[:, 2] > SOCK - 30))
    cl = warm(vl, 0.26 * np.exp(-((vl[:, 2] + 205) / 42) ** 2) * (vl[:, 1] < 60))
    on = (gown_at(vh) < 3) & (vh[:, 2] > 708)
    f2 = fh[on[fh].any(1)]
    u = np.unique(f2)
    mp = np.zeros(len(vh), int)
    mp[u] = np.arange(len(u))
    vh, fh, ch = vh[u], mp[f2], ch[u]

    both = lambda v, f, c=None: (np.vstack([v, v * (-1, 1, 1)]), np.vstack([f, f[:, ::-1] + len(v)]), None if c is None else np.vstack([c, c]))
    a2, l2 = both(va, fa, ca), both(vl, fl, cl)
    body = (np.vstack([a2[0], l2[0]]), np.vstack([a2[1], l2[1] + len(a2[0])]), np.vstack([a2[2], l2[2]]))
    cloth, trim = np.array([141, 180, 203.0]), np.array([92, 134, 164.0])
    edge = np.maximum.reduce([np.exp(-((vg[:, 2] - HEM - 11) / 5) ** 4), np.exp(-((vg[:, 2] - CUFF - 10) / 5) ** 4) * (np.abs(vg[:, 0]) > 158),
                              np.exp(-((round_neck(*vg.T) + 9) / 5) ** 4) * (vg[:, 2] > 690)])
    cg = cloth * (1 - 0.75 * edge[:, None]) + trim * 0.75 * edge[:, None]
    parts = {'head': (vh, fh, ch), 'hair': (vr, fr, None), 'body': body, 'gown': (vg, fg, cg), 'socks': both(vs, fs)}
    meta, blob = [], []
    for name, (v, f, c) in parts.items():
        meta.append({'name': name, 'verts': int(len(v)), 'tris': int(len(f)), **({'tint': 1} if c is not None else {})})
        blob += [np.rint(v * 20).astype(np.int16).tobytes(), f.astype(np.uint32).tobytes()] + ([linear(c).tobytes()] if c is not None else [])
        print(name, len(v), 'vertices', v.min(0).round(), v.max(0).round())

    # the height map: how far up (toward -y) the patient comes, over x and z
    X, Y, Z, o = grid((-300, 301), (-100, 141), (-800, 1062), 5.0)
    solid = np.maximum.reduce([arm_at(X, Y, Z), leg_at(X, Y, Z) + 4, np.where(Z > 690, face.head(X, Y - HEAD[1], Z - HEAD[2]), -50),
                               ndi.map_coordinates(gown, [(Z - go[2]) / gh, (Y - go[1]) / gh, (X - go[0]) / gh], order=1, mode='constant', cval=-50)])
    y = o[1] + np.arange(X.shape[1]) * 5.0
    top = np.where((solid > 0).any(1), y[np.argmax(solid > 0, 1)], REST)
    gx, gz = np.arange(-300, 301, 20.0), np.arange(-800, 1061, 20.0)
    hm = ndi.map_coordinates(ndi.grey_erosion(top, size=(5, 5)), np.meshgrid((gz - o[2]) / 5, (gx - o[0]) / 5, indexing='ij'), order=1, mode='nearest')
    dst = os.path.join(MODELS, 'mrpatient')
    os.makedirs(dst, exist_ok=True)
    with open(os.path.join(dst, 'mrpatient.bin.gz'), 'wb') as fp:
        fp.write(gzip.compress(b''.join(blob), 9, mtime=0))
    hx, hy, hz = HEAD
    json.dump({'name': 'mrpatient', 'source': 'Sculpted; hand: the library hand; legs: VSD Full Body (CC BY-NC-SA 3.0)',
               'unit': 0.05, 'rest': REST, 'parts': meta, 'top': {'x0': -300, 'z0': -800, 'step': 20, 'nx': len(gx), 'nz': len(gz), 'y': [int(q) for q in hm.reshape(-1)]},
               'places': {'glabella': [0, hy - 93, hz + 36], 'headcentre': [0, hy + 2, hz + 40], 'l3': [0, 20, 355], 'patella': [-118, 15, -200], 'xiphoid': [0, -60, 550],
                          'liver': [-40, 0, 500], 'ears': [[-80, hy + 6, hz + 9], [80, hy + 6, hz + 9]], 'hand': [-219, 90, 90]}},
              open(os.path.join(dst, 'mrpatient.json'), 'w'), separators=(',', ':'))
    print('bytes', os.path.getsize(os.path.join(dst, 'mrpatient.bin.gz')))


if __name__ == '__main__':
    main()
