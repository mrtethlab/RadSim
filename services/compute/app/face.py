"""A head's outside, sculpted: an adult's proportions, nobody's face.

The scans the library's heads come from were published without their faces (blurred or shaved off,
so that no one can be recognised), so the skin over them has no eyes, lips or nose. This is a face made of
smooth solids to common adult measurements (head 196 x 154 mm, ear canal to vertex 125, nasion to
chin 116, eyes 62 apart, ear 62 high), as a signed distance in mm, positive inside.

Frame: x to the head's left, y to the back, z up, the origin midway between the ear canals; the
Frankfurt plane (ear canal to the orbit's lower rim) is level. fit() carries it onto another head by
its landmarks. Display only: nothing is imaged from it.
"""
from __future__ import annotations

import numpy as np
from scipy.interpolate import PchipInterpolator

# landmarks of the sculpture (mm), the ones fit() matches: the bone under them in brackets
MARKS = {'ear': (68.0, 0.0, 0.0), 'nasion': (0.0, -86.0, 27.0),
         'chin': (0.0, -86.0, -86.0), 'vertex': (0.0, 8.0, 125.0), 'back': (0.0, 98.0, 30.0)}
SKIN = np.array([201, 154, 126.0])


def smax(a, b, k):                                          # a smooth union (inside > 0)
    h = np.clip(0.5 + 0.5 * (a - b) / k, 0, 1)
    return b + (a - b) * h + k * h * (1 - h)


def smin(a, b, k):
    return -smax(-a, -b, k)


def ell(p, c, r):
    """An ellipsoid's distance, near enough at its surface."""
    q = [(p[i] - c[i]) / r[i] for i in range(3)]
    k0 = np.sqrt(q[0] ** 2 + q[1] ** 2 + q[2] ** 2) + 1e-9
    k1 = np.sqrt(sum((q[i] / r[i]) ** 2 for i in range(3))) + 1e-9
    return -k0 * (k0 - 1) / k1


def cap(p, a, b, ra, rb):
    """A capsule from a to b, its radius going from ra to rb."""
    a, b = np.array(a, float), np.array(b, float)
    d = b - a
    t = np.clip(sum((p[i] - a[i]) * d[i] for i in range(3)) / (d @ d), 0, 1)
    return ra + (rb - ra) * t - np.sqrt(sum((p[i] - a[i] - d[i] * t) ** 2 for i in range(3)))


def ear(p):
    """The left ear: a shell with a rolled rim, a second fold inside it, a hollow and a lobe."""
    c, s = np.cos(0.50), np.sin(0.50)                       # it stands off the head, opening forward
    x, y, z = p[0] - 71, p[1] - 6, p[2] - 9
    y, z = y * 0.985 - z * 0.17, z * 0.985 + y * 0.17       # leaning back
    u, w = y * c + x * s, x * c - y * s                     # u along the ear, w out of its face
    u = u - 9
    e = np.sqrt((u / 15.5) ** 2 + (z / 29) ** 2 + 1e-9)
    plate = 3.0 - np.sqrt(np.clip((e - 0.92) * 17, 0, None) ** 2 + (w + 1.5) ** 2 + 1e-9)
    a = np.arctan2(z / 29, u / 15.5)
    rim = 3.0 - np.sqrt(((e - 1.0) * 17) ** 2 + (w - 2.2) ** 2)
    rim = np.where((a > -1.1) | (a < -2.9), rim, rim - 2 * np.clip(np.minimum(-1.1 - a, a + 2.9), 0, 0.6))
    fold = 2.3 - np.sqrt(((np.sqrt(((u - 0.5) / 9.0) ** 2 + ((z - 1) / 17.5) ** 2) - 1) * 11) ** 2 + (w - 1.0) ** 2)
    fold = np.where(u > -4, fold, fold - 0.5 * (-4 - u))
    g = (u, w, z)
    tragus = ell(g, (-13.0, 2.0, -5.0), (4.2, 3.4, 6.5))
    lobe = ell(g, (-4.5, 0.4, -28.5), (7.5, 3.3, 8.5))
    base = ell(g, (-8.0, -7.0, -2.0), (9.0, 8.5, 20.0))
    d = smax(smax(smax(plate, rim, 2.0), fold, 1.8), smax(lobe, tragus, 2), 3.0)
    d = smax(d, base, 4.0)
    return smin(d, -ell(g, (-4.5, 3.4, -5.0), (6.8, 5.2, 9.5)), 2.0)


def head(x, y, z, neck=58.0, ears=True):
    """Signed distance (mm, inside > 0) at x, y, z (arrays)."""
    ax = np.sqrt(x * x + 0.6)                               # both halves alike, no crease between them
    p = (ax, y, z)
    skull = smax(ell(p, (0, 6, 46), (76.5, 95, 79)), ell(p, (0, 34, 34), (74, 64, 66)), 14)
    face = ell(p, (0, -30, -16), (60, 58, 66))
    d = smax(skull, face, 22)
    d = smax(d, cap(p, (0, -84, 66), (0, -86, 34), 6, 7), 26)                                 # the forehead, upright
    jaw = smax(cap(p, (54, 2, -12), (50, -10, -52), 10, 11), cap(p, (50, -10, -52), (17, -66, -74), 11, 12.5), 10)
    d = smax(d, jaw, 16)
    d = smax(d, ell(p, (0, -72, -74), (24, 17, 13)), 13)                                       # the chin
    d = smax(d, ell(p, (0, -80, -73), (10.5, 9, 9)), 9)
    d = smax(d, ell(p, (46, -55, -8), (16, 17, 12)), 18)                                       # the cheekbone
    d = smax(d, ell(p, (32, -67, -30), (18, 15, 18)), 14)                                      # the cheek, full down to the jaw
    d = smax(d, ell(p, (47, -36, -34), (15, 30, 24)), 16)
    d = smax(d, ell(p, (0, -80, -14), (19, 11, 17)), 9)                                        # the bone the nose stands on
    d = smax(d, ell(p, (0, -78, -40), (26, 15, 21)), 13)                                       # the lips' bed, over the teeth
    d = smax(d, cap(p, (9, -88, 31), (39, -74, 30), 5.0, 5.4), 11)                             # the brow
    # the orbits, and the closed eyes in them
    d = smin(d, -ell(p, (30, -98, 12), (17.5, 20.5, 11.5)), 9)
    ly = ell(p, (31, -72.5, 9.5), (15.2, 13.4, 11.6))
    d = smax(d, ly, 3.2)
    lid = z - (4.6 + 0.018 * (ax - 31) ** 2)                                                   # where the lids meet
    on = np.exp(-((ax - 31) / 11.5) ** 6) * (y < -70)
    d = d - 1.5 * on * np.exp(-(lid / 1.15) ** 2)
    d = d - 0.9 * np.exp(-((z - (17.0 - 0.012 * (ax - 31) ** 2)) / 1.4) ** 2) * np.exp(-((ax - 31) / 13) ** 6) * (y < -70)
    # the nose
    nose = smax(cap(p, (0, -84, 24), (0, -101, -4), 6.4, 7.6), ell(p, (0, -107, -11.5), (8.4, 9.0, 7.8)), 6)
    nose = smax(nose, ell(p, (9.8, -96.0, -14.5), (5.6, 9.6, 6.2)), 5.0)
    nose = smax(nose, cap(p, (0, -94, -21), (0, -105, -18), 3.0, 3.4), 3)
    nose = smin(nose, -ell(p, (6.2, -100.5, -21.8), (3.0, 4.8, 4.4)), 1.6)
    d = smax(d, nose, 5.5)
    d = d - 0.9 * np.exp(-((ax - 17.5 - 0.42 * np.clip(-16 - z, 0, 26)) / 3.4) ** 2) * np.exp(-((z + 26) / 12) ** 2) * (y < -60)   # the fold beside it
    # the mouth
    zm = z + 43.5 - 0.0022 * ax ** 2                                                            # the line between the lips
    w = np.exp(-(ax / 23) ** 6) * (y < -70)
    up = smax(ell(p, (6.2, -93.0, -39.4), (10.5, 5.6, 3.7)), ell(p, (14, -88.6, -41.2), (9, 5.4, 2.6)), 4)
    lo = smax(ell(p, (4.5, -91.6, -48.0), (11.0, 5.9, 4.2)), ell(p, (12.5, -88.2, -46.4), (9.5, 5.4, 2.7)), 4)
    d = smax(d, up, 2.8)
    d = smax(d, lo, 3.0)
    d = d - 2.2 * w * np.exp(-(zm / 1.05) ** 2)
    d = d - 0.9 * np.exp(-(ax / 2.6) ** 2) * np.exp(-((z + 30.0) / 5.0) ** 2) * (y < -80)       # the philtrum
    d = d - 1.7 * np.exp(-((z + 57.0) / 3.6) ** 2) * np.exp(-(ax / 17) ** 4) * (y < -70)        # under the lower lip
    d = d - 1.6 * np.exp(-((ax - 27.5) / 2.6) ** 2 - ((z + 43) / 3.6) ** 2) * (y < -60)         # the mouth's corner
    if neck:
        # the neck, its two muscles from behind the ear to the breastbone, and the larynx between them
        n = cap(p, (0, 34, -30), (0, 40, -170), neck - 5, neck)
        n = smax(n, cap(p, (46, 20, -42), (13, -14, -150), 10, 9), 9)
        n = smax(n, ell(p, (0, -17, -100), (11, 12, 13)), 10)
        d = smax(d, n, 13)
    if ears:
        d = smax(d, ear(p), 2.6)
    return d


def tint(v):
    """The colour at each point of its surface (sRGB 0..255): lips, brows, lashes, a warmer nose and cheek."""
    ax, y, z = np.abs(v[:, 0]), v[:, 1], v[:, 2]
    c = np.tile(SKIN, (len(v), 1))

    def mix(w, col):
        w = np.clip(w, 0, 1)[:, None]
        c[:] = c * (1 - w) + np.array(col, float) * w
    front = y < -66
    warm = np.array([205, 134, 110.0])
    mix(0.42 * front * np.exp(-((ax - 42) / 17) ** 2 - ((z + 16) / 17) ** 2), warm)
    mix(0.45 * (y < -92) * np.exp(-(ax / 15) ** 2 - ((z + 12) / 12) ** 2), warm)
    mix(0.40 * np.clip((ax - 74) / 6, 0, 1) * np.exp(-((z - 8) / 34) ** 6), warm)
    mix(0.30 * front * np.exp(-((ax - 31) / 15) ** 2 - ((z - 10) / 10) ** 2), [176, 124, 106])
    zm = z + 43.5 - 0.0022 * ax ** 2
    top = 6.2 - 0.0112 * ax ** 2 - 1.2 * np.exp(-(ax / 3.2) ** 2)
    bot = -8.2 + 0.0146 * ax ** 2
    edge = np.minimum(top - zm, zm - bot)
    mix(0.62 * (y < -72) * (ax < 25) * np.clip(edge / 2.2 + 0.4, 0, 1), [180, 112, 100])
    mix(0.50 * (y < -76) * (ax < 24) * np.exp(-(zm / 1.2) ** 2), [96, 48, 46])
    lid = z - (4.6 + 0.018 * (ax - 31) ** 2)
    mix(0.85 * (y < -70) * (np.abs(ax - 31) < 13.5) * np.exp(-((lid + 0.2) / 1.25) ** 2), [58, 40, 34])
    arch = 28.5 + 4.6 * np.exp(-((ax - 33) / 11) ** 2) - 0.10 * np.clip(ax - 38, 0, None) ** 1.3
    th = 2.9 - 1.5 * np.clip((ax - 30) / 20, 0, 1)
    mix(0.66 * front * np.clip((ax - 11) / 5, 0, 1) * np.clip((50 - ax) / 7, 0, 1) * np.exp(-((z - arch) / th) ** 2), [74, 52, 42])
    return np.clip(c, 0, 255)


def fit(marks):
    """A function taking points of another head (mm, its own frame, N x 3 or three arrays) to the sculpture's
    frame, from that head's own landmarks (the keys of MARKS): each axis stretched smoothly between
    the landmarks it can see. Returns (to_sculpture, mean scale)."""
    m = {k: np.array(v, float) for k, v in marks.items()}
    ear_c = np.array([0.5 * (m['ear'][0] + m['ear2'][0]), 0.5 * (m['ear'][1] + m['ear2'][1]), 0.5 * (m['ear'][2] + m['ear2'][2])])
    half = 0.5 * abs(m['ear'][0] - m['ear2'][0])
    # level: the head may nod; the line from the ear canal to the nasion sets it
    a, b = m['nasion'][1:] - ear_c[1:], np.array(MARKS['nasion'][1:])
    t = np.arctan2(b[1], -b[0]) - np.arctan2(a[1], -a[0])
    ct, st = np.cos(t), np.sin(t)

    def level(p):
        x, y, z = (p[i] - ear_c[i] for i in range(3))
        return x, y * ct + z * st * 1.0, z * ct - y * st * 1.0
    # (the turn's sense is checked on the nasion itself)
    if abs(level(m['nasion'])[2] / np.hypot(*a) - b[1] / np.hypot(*b)) > 0.02:
        st = -st
    lv = {k: np.array(level(m[k])) for k in m if k not in ('ear2',)}
    zs = sorted([(lv['chin'][2], MARKS['chin'][2]), (0.0, 0.0),
                 (lv['nasion'][2], MARKS['nasion'][2]), (lv['vertex'][2], MARKS['vertex'][2])])
    ys = sorted([(lv['nasion'][1], MARKS['nasion'][1]), (0.0, 0.0), (lv['back'][1], MARKS['back'][1])])
    sx = MARKS['ear'][0] / half

    def pw(k):                                              # through the landmarks without a kink, true to size past them
        a, b = np.array([q[0] for q in k]), np.array([q[1] for q in k])
        f = PchipInterpolator(a, b)
        return lambda v: np.where(v < a[0], b[0] + v - a[0], np.where(v > a[-1], b[-1] + v - a[-1], f(np.clip(v, a[0], a[-1]))))
    fy, fz = pw(ys), pw(zs)

    def to(p):
        x, y, z = level(p)
        return x * sx, fy(y), fz(z)
    s = 3 / (sx + (ys[-1][1] - ys[0][1]) / (ys[-1][0] - ys[0][0]) + (zs[-1][1] - zs[0][1]) / (zs[-1][0] - zs[0][0]))
    return to, s
