"""The MR knee, from the lower-extremity CT model.

The bones, the muscle and the fat are the CT's (VSD Full Body postmortem CT z035, 30F, CC BY-NC 3.0,
the library's `lowerextremity`). What a CT cannot show is built on them, from landmarks measured on the
bone surfaces, at the thicknesses the MR literature gives for a healthy adult:

    cartilage     over the articular surfaces: 2.3 mm on the femur, 2.6 on the plateaus, 3.2 on the
                  patella (the thickest in the body), thinning to nothing at their margins
    menisci       the wedge left between femoral and tibial cartilage within 10 mm of a plateau's rim,
                  so they come out triangular in section and C-shaped from above, as they are
    ligaments     ACL from the inner wall of the LATERAL condyle, at the back, down and forward to in
                  front of the tibial spine; PCL from the inner wall of the MEDIAL condyle to a
                  centimetre below the back of the plateau; the collaterals; patellar and quadriceps
                  tendons
    fluid, fat    a film of joint fluid, a small suprapatellar recess, Hoffa's fat pad, the popliteal
                  vessels and tibial nerve in their fat

The scan lay turned inward; it is turned back so that the posterior condyles are level, the way a knee
is set in its coil. The CT was taken after death, with a joint space of 2 to 3 mm at the contact points:
the femur is lifted 1.8 mm so both cartilages fit at their full thickness.

    .venv/Scripts/python -m app.build_mr_knee
"""
from __future__ import annotations

import json
import os

import numpy as np
from scipy import ndimage as ndi
from skimage.segmentation import watershed

from .mr_common import CHI, CODE, MODELS, downsample, fieldmap, largest, ramp, write

SP = 0.6
Z0, Z1 = 330, 570
LIFT = 1.8
HALF = (84.0, 84.0, 92.0)                                 # x, y, z half extents, mm


def noise(shape, scales, seed, aniso=(1, 1, 1)):
    """Smooth random texture, zero mean, unit variance."""
    rng = np.random.default_rng(seed)
    out = np.zeros(shape, np.float32)
    for s, w in scales:
        n = [max(4, int(np.ceil(k * SP / (s * a))) + 3) for k, a in zip(shape, aniso)]
        g = rng.standard_normal(n).astype(np.float32)
        out += w * ndi.zoom(g, [k / m for k, m in zip(shape, n)], order=2, grid_mode=True, mode='nearest')[:shape[0], :shape[1], :shape[2]]
    return (out - out.mean()) / out.std()


def sdf(m):
    """Signed distance to a mask's surface, mm: negative inside. Smoothed over a voxel."""
    d = np.where(m, -(ndi.distance_transform_edt(m) - 0.5), ndi.distance_transform_edt(~m) - 0.5) * SP
    return ndi.gaussian_filter(d.astype(np.float32), 1.0)


def main():
    d = os.path.join(MODELS, 'lowerextremity', 'lowerextremity')
    j = json.load(open(d + '.model.json'))
    nx, ny, nz = j['dims']
    k = np.fromfile(d + '.mat.bin', np.uint8).reshape(nz, ny, nx)[Z0:Z1]
    # ---- the four bones, solid
    b = np.isin(k, (17, 18))
    for z in range(b.shape[0]):
        b[z] = ndi.binary_fill_holes(b[z])
    b = ndi.binary_opening(b)
    ed = ndi.distance_transform_edt(b)
    seeds = np.zeros(b.shape, np.int32)
    lab, n = ndi.label(ed > 5)
    for i in range(1, n + 1):
        zc, yc, xc = ndi.center_of_mass(lab == i)
        if (lab == i).sum() > 1000:
            seeds[lab == i] = 1 if zc + Z0 > 455 and yc > 140 else 3 if yc < 140 else 2
    fib = (ndi.label(ed > 1.5)[0] > 0) & (np.arange(b.shape[2])[None, None] < 100) & (np.arange(b.shape[0])[:, None, None] + Z0 < 424) & (np.arange(b.shape[1])[None, :, None] > 172)
    seeds[fib & (seeds == 0)] = 4
    ws = watershed(-ed, seeds, mask=b)
    print('bone voxels: femur, tibia, patella, fibula', [int((ws == i).sum()) for i in (1, 2, 3, 4)])

    # ---- turned level: the line across the backs of the condyles
    fem = ws == 1
    zz = 462 - Z0
    back = [(x, int(np.where(fem[zz - 6:zz + 6].any(0)[:, x])[0].max())) for x in range(nx) if fem[zz - 6:zz + 6].any(0)[:, x].any()]
    mid = np.mean([p[0] for p in back])
    lat = max((p for p in back if p[0] < mid - 6), key=lambda p: p[1] - 0.45 * p[0])
    med = max((p for p in back if p[0] > mid + 6), key=lambda p: p[1] - 0.45 * p[0])
    th = np.arctan2(med[1] - lat[1], med[0] - lat[0])
    print('posterior condyles', lat, med, 'turned', round(np.degrees(th), 1), 'deg')
    c = np.array([447.0 - Z0, 165.0, 119.0])                # the joint's middle, voxels
    shape = tuple(int(round(2 * h / SP)) for h in (HALF[2], HALF[1], HALF[0]))
    z, y, x = [(np.arange(s) + 0.5 - s / 2) * SP for s in shape]
    Zg, Yg, Xg = np.meshgrid(z, y, x, indexing='ij', copy=False)
    co, si = np.cos(th), np.sin(th)
    yy, xx = Yg * co + Xg * si, Xg * co - Yg * si

    def take(a, lift, order=1):
        """the CT volume on the new grid; lift: mm the part above the joint is raised"""
        return ndi.map_coordinates(a, [Zg - lift + c[0], yy + c[1], xx + c[2]], order=order, mode='nearest')
    ease = LIFT * np.clip(0.5 + Zg / 36, 0, 1)              # the soft tissue stretches over the joint
    ind = lambda m: ndi.gaussian_filter(m.astype(np.float32), 0.75)
    F, T, P, B = (take(ind(ws == i), LIFT if i in (1, 3) else 0) > 0.5 for i in (1, 2, 3, 4))
    F, T, P = (ndi.binary_fill_holes(ndi.binary_closing(np.pad(largest(m), 8, mode="edge"), iterations=7)[8:-8, 8:-8, 8:-8]) for m in (F, T, P))
    for m in (F, T, P):                                     # and the pits a closing leaves, slice by slice
        for i in range(shape[2]):
            m[:, :, i] = ndi.binary_fill_holes(m[:, :, i])
    T &= ~F
    B &= ~T
    soft = take(ind(np.isin(k, (7, 10, 16, 17, 18))), ease)
    body = take(ind(k > 0), ease) > 0.5
    body = largest(body)
    phi = {n: sdf(m) for n, m in zip('FTPB', (F, T, P, B))}
    dF, dT, dP, dB = (phi[n] for n in 'FTPB')

    # ---- landmarks, mm
    plat = float(np.percentile(np.where(T)[0], 99.5) * SP - HALF[2]) - 5.5         # the plateaus, below the spine's tip
    spine = np.argwhere(T & (Zg > plat + 4.0))
    em = np.array([spine[:, i].mean() * SP - h for i, h in ((2, HALF[0]), (1, HALF[1]))])
    s = F & (Zg > plat + 20) & (Zg < plat + 36)
    epi_m, epi_l = float(x[np.where(s.any((0, 1)))[0].max()]), float(x[np.where(s.any((0, 1)))[0].min()])
    yc = float(Yg[s & (np.abs(Xg - epi_m) < 6)].mean() + Yg[s & (np.abs(Xg - epi_l) < 6)].mean()) / 2
    zc = plat + 26.0
    notch = ~F & (np.abs(Zg - (plat + 12)) < 2) & (Yg > yc + 2) & (Yg < yc + 16) & (np.abs(Xg - em[0]) < 16)
    nxs = np.where(notch.sum((0, 1)) > 0.6 * 4 * 14 / SP ** 2)[0]
    xn, wn = float(x[nxs].mean()), float((x[nxs].max() - x[nxs].min()) / 2)
    pz = np.where(P.any((1, 2)))[0]
    psup, pinf = float(z[pz.max()]), float(z[pz.min()])
    pat = lambda zz, w=3: [float(Xg[P & (np.abs(Zg - zz) < w)].mean()), float(Yg[P & (np.abs(Zg - zz) < w)].mean())]
    tz = plat - 38
    tb = T & (np.abs(Zg - tz) < 2)
    ty = float(Yg[tb].min())
    tx = float(Xg[tb & (Yg < ty + 5)].mean())
    ftop = float(z[np.where(B.any((1, 2)))[0].max()])
    fx, fy = float(Xg[B & (Zg > ftop - 5)].mean()), float(Yg[B & (Zg > ftop - 5)].mean())
    print(f'plateau z {plat:.1f}; spine x,y {em.round(1)}; epicondyles {epi_l:.0f}..{epi_m:.0f}, axis y {yc:.0f} z {zc:.0f}; '
          f'notch x {xn:.1f} +-{wn:.1f}; patella z {pinf:.0f}..{psup:.0f} at {np.round(pat((pinf + psup) / 2, 8), 1)}; '
          f'tuberosity {tx:.0f},{ty:.0f},{tz:.0f}; fibula head {fx:.0f},{fy:.0f},{ftop:.0f}')

    out = np.zeros(shape, np.uint8)
    # ---- the envelope: skin, fat, muscle from the CT
    dskin = ndi.distance_transform_edt(np.pad(body, ((1, 1), (0, 0), (0, 0)), mode='edge'))[1:-1] * SP
    streak = noise(shape, [(1.6, 1), (3.5, 1)], 11, aniso=(7, 1, 1))
    lobule = noise(shape, [(3.0, 1), (7.0, 0.7)], 12)
    fatcode = np.where(np.abs(lobule) < 0.05, 155, 163).astype(np.uint8)               # fat, with the odd fibrous septum
    muscle = soft > 0.5
    out[body] = fatcode[body]
    out[body & muscle] = ramp(132, 32, np.clip(0.03 + 0.05 * streak + 0.10 * np.clip(streak - 1.5, 0, 2), 0.0, 0.5))[body & muscle]
    # the deep fascia: a thin dark skin round the muscle compartments
    dm = sdf(muscle & body)
    out[body & (np.abs(dm + 0.1) < 0.45) & (dskin > 3)] = 112
    out[body & (dskin <= 1.7)] = CODE['skin']

    joint = np.abs(Zg - plat) < 42
    bones = F | T | P | B
    # round the joint the CT's "muscle" in front and at the sides is capsule and retinaculum, in fat
    dbone = np.minimum(np.minimum(dF, dT), np.minimum(dP, dB))
    # (as far as a wavering limit, so that no straight edge shows where it ends)
    wob = 2.5 * ndi.gaussian_filter(streak, 4)
    reach = np.interp(z, [plat - 34, plat - 20, plat + 20, plat + 40, plat + 58], [0, 6, 11, 8, 0])[:, None, None] + wob
    front = body & muscle & ~bones & (dskin > 1.7) & (dbone < reach) & (Yg < yc + 13 + wob * 2)
    out[front] = CODE['synfat']
    out[front & (np.abs(dbone - reach + 0.8) < 0.55)] = 113                        # the capsule's outer sheet
    # the popliteal fossa: fat between the heads, the vessels and nerve in it
    # (a gentle line behind both bones, clear of the furthest back either comes)
    ypost = np.array([(Yg[i][(F | T)[i]].max() if (F | T)[i].any() else yc) for i in range(shape[0])])
    zk = [plat - 90, plat - 45, plat, plat + 45, plat + 90]
    yk = [float(ypost[np.abs(z - q) < 14].max()) if np.abs(q - plat) > 20 else float(np.interp(plat - 4, z, ypost)) for q in zk]
    yk = [yk[2] - 5, yk[2] - 1, yk[2], yk[2] - 1, yk[2] - 7]
    ay = ndi.gaussian_filter1d(np.interp(z, zk, yk), 30)
    ax = (xn - 1.0) + 3.0 * np.sin((z - plat) / 60)
    for off, r, name in (((0, 6), 2.8, 'arterial'), ((-2, 12.5), 3.6, 'venous'), ((-5, 18), 2.4, 'nerve')):
        rr = np.sqrt((Xg - (ax + off[0])[:, None, None]) ** 2 + (Yg - (ay + off[1])[:, None, None]) ** 2)
        m = body & ~bones & (dskin > 3)
        out[m & (rr < r + 6) & np.isin(out, list(range(112, 164)))] = 163
        if name == 'arterial':
            A = rr
        elif name == 'venous':
            V = rr
        else:
            N = rr
    for rr, r, name in ((A, 2.8, 'arterial'), (V, 3.6, 'venous'), (N, 2.4, 'nerve')):
        m = body & ~bones & (dskin > 3)
        if name != 'nerve':
            out[m & (rr < r + 0.7)] = 116                                       # the wall
        out[m & (rr < r)] = CODE[name]
    out[body & ~bones & (N < 2.4) & (np.sin(Xg * 5.2) * np.sin(Yg * 5.2) > 0.45)] = 150     # its fascicles, in fat

    # ---- bone: cortex, and marrow that is yellow in an adult's knee, thinner of fat near the shaft
    tcx = np.interp(np.abs(z - plat), [0, 22, 45, 92], [0.8, 0.9, 1.7, 3.6])[:, None, None]
    trab = noise(shape, [(1.4, 1), (4.0, 0.6)], 21)
    for m, dd, extra in ((F, dF, 1), (T, dT, 1), (P, dP, 0.9), (B, dB, 1.2)):
        out[m] = ramp(164, 16, np.clip(0.93 + 0.05 * trab, 0.7, 1))[m]
        out[m & (dd > -tcx * extra)] = CODE['cortical']

    # ---- cartilage: a thickness carried on the bone's surface, tapering at the articular margin
    def on_surface(mask3, d3, fn):
        inside = d3 < 0
        g = np.stack(np.gradient(ndi.gaussian_filter(d3, 1.5)), 0)
        g /= np.linalg.norm(g, axis=0) + 1e-6
        t = fn(g).astype(np.float32)
        shell = np.abs(d3) < 1.0
        t = np.where(shell, t, 0)
        w = ndi.gaussian_filter(shell.astype(np.float32), 2.6)
        t = ndi.gaussian_filter(t, 2.6) / np.maximum(w, 1e-3)
        idx = ndi.distance_transform_edt(~shell, return_distances=False, return_indices=True)
        return np.clip(t * 1.5 - 0.28, 0, 1)[tuple(idx)]
    beta = np.degrees(np.arctan2(Yg - yc, -(Zg - zc)))                           # 0 below, + to the back, - to the front
    def fem_art(g):
        a = (beta > -128) & (beta < 118) & (np.abs(g[2]) < 0.72)
        a &= ~((np.abs(Xg - xn) < wn + 1.0) & (Yg > yc - 9))
        a &= (Xg < epi_m - 5) & (Xg > epi_l + 5)
        return a
    cF = 2.3 * on_surface(F, dF, fem_art)
    cT = 2.6 * on_surface(T, dT, lambda g: (g[0] > 0.62) & (Zg > plat - 6) & (np.abs(Xg - em[0]) > 5.5))
    cP = 3.2 * on_surface(P, dP, lambda g: (g[1] > 0.45) & (Zg > pinf + 6))
    free = body & ~bones
    gap = dF + dT
    kF = free & (dF < cF) & (dF * np.maximum(cT, 0.01) <= dT * np.maximum(cF, 0.01) + 0.02 * (cT < 0.1))
    kT = free & (dT < cT) & ~kF
    kP = free & (dP < cP) & ~kF & (dP < dF)
    cart = kF | kT | kP

    # ---- menisci
    foot = ndi.binary_fill_holes((T & (Zg > plat - 7) & (Zg < plat - 1)).any(0))
    foot = ndi.binary_opening(foot, iterations=4)
    e2 = np.where(foot, ndi.distance_transform_edt(foot), -ndi.distance_transform_edt(~foot)) * SP
    ztop = np.where(T.any(0), z[shape[0] - 1 - np.argmax(T[::-1], 0)], -99.0)
    lift = Zg - ztop[None]
    tz_ok = (lift > 0) & (lift < 7.5)
    between = free & ~cart & tz_ok & (dF - cF > 0) & (dF < 10.5) & (np.abs(Xg - em[0]) > 5) & (np.abs(Yg - em[1]) < 34)
    # (under the condyle: the nearest femur is above it)
    under = np.maximum.accumulate((F & (Zg < plat + 22))[::-1], 0)[::-1]
    men = between & under & (e2[None] < 10.5) & (e2[None] > -0.6)
    men |= free & ~cart & tz_ok & (lift < 5.5) & (np.abs(e2[None] - 1.0) < 1.8) & (dF - cF > 0) & (dF < 7) & (np.abs(Xg - em[0]) > 9) & (np.abs(Yg - em[1]) < 24)
    men = ndi.binary_opening(men, iterations=1)
    lab, n = ndi.label(men)
    sz = ndi.sum(men, lab, range(1, n + 1)) * SP ** 3 / 1000
    men = np.isin(lab, 1 + np.where(sz > 0.25)[0])
    print('menisci cc', np.sort(sz)[::-1][:4].round(2), 'cartilage cc F,T,P', [round(float(m.sum()) * SP ** 3 / 1000, 1) for m in (kF, kT, kP)])

    # ---- the spaces: fluid film, notch, recesses
    inner = free & ~cart & ~men & (np.minimum(dF, dT) < 14) & under & (lift > 0) & (lift < 30) & (e2[None] > -1)
    out[inner] = CODE['synfat']
    film = free & ~cart & ~men & (((dF - cF < 0.55) & (cF > 0.6)) | ((dT - cT < 0.5) & (cT > 0.6)) | ((dP - cP < 0.6) & (cP > 0.6)))
    out[film] = 219                                                                  # a film thinner than a voxel: part fluid
    pf = free & (dF < 6) & (Zg > psup - 4) & (Yg < yc - 14) & (np.abs(dF - 3.2) < 0.95 * np.sqrt(np.clip(1 - ((Xg - xn) / 15) ** 2 - ((Zg - psup - 6) / 15) ** 2, 0, 1)))
    out[pf] = CODE['synovial']                                                       # the suprapatellar recess
    out[cart] = CODE['cartilage']
    out[men] = CODE['meniscus']

    # ---- ligaments and tendons
    fibre = noise(shape, [(1.0, 1)], 31, aniso=(5, 1, 1))

    def tube(pts, rx, ry=None, name='ligament', n=90, stripes=0.0, keep=None):
        """a band along a curve through pts, its section rx across (x) by ry"""
        pts = np.asarray(pts, float)
        t = np.linspace(0, 1, len(pts))
        q = np.linspace(0, 1, n)
        if len(pts) == 3:                                                              # a quadratic through its control point
            c3 = np.outer((1 - q) ** 2, pts[0]) + np.outer(2 * q * (1 - q), pts[1]) + np.outer(q ** 2, pts[2])
        else:
            c3 = np.stack([np.interp(q, t, pts[:, i]) for i in range(3)], 1)
        ry = ry or rx
        best = np.full(shape, 9.0, np.float32)
        lo = c3.min(0) - max(rx, ry) - 2; hi = c3.max(0) + max(rx, ry) + 2
        sl = tuple(slice(max(0, int((a + h) / SP)), min(s, int((b2 + h) / SP) + 1)) for a, b2, h, s in ((lo[2], hi[2], HALF[2], shape[0]), (lo[1], hi[1], HALF[1], shape[1]), (lo[0], hi[0], HALF[0], shape[2])))
        X3, Y3, Z3 = Xg[sl], Yg[sl], Zg[sl]
        bb = np.full(X3.shape, 9.0, np.float32)
        for p in c3:
            bb = np.minimum(bb, ((X3 - p[0]) / rx) ** 2 + ((Y3 - p[1]) / ry) ** 2 + ((Z3 - p[2]) / min(rx, ry)) ** 2)
        best[sl] = bb
        m = free & (best < 1) & ~cart
        if keep is not None:
            m &= keep
        out[m] = CODE[name]
        if stripes:
            out[m & (fibre > stripes)] = 122                                          # synovium between the bundles
        return m
    back9 = T & (np.abs(Zg - (plat - 9)) < 1.5) & (np.abs(Xg - em[0] - 1.5) < 3)
    tback = float(Yg[back9].max())                                                    # the tibia's back edge, on the midline
    acl = tube([[xn - wn * 0.70, yc + 11, zc - 5], [xn - wn * 0.25, yc + 6, zc - 15], [em[0] - 2.0, em[1] - 8, plat + 3.0]], 5.0, 4.4, stripes=0.7)
    pcl = tube([[xn + wn * 0.62, yc - 3, zc - 14], [xn + 1.0, yc + 15, zc - 8], [em[0] + 1.5, tback + 0.5, plat - 9]], 5.0, 4.0, stripes=2.1)
    tube([[epi_l - 0.8, yc + 1, zc], [fx - 2.0, fy, ftop - 1]], 2.0, 2.4)                       # LCL
    un = sdf(ndi.binary_closing(F | T | men, iterations=9))
    zm = (Zg < zc + 3) & (Zg > plat - 52)
    ymid = np.interp(z, [plat - 52, zc], [yc - 9, yc])[:, None, None]
    mcl = free & ~cart & ~men & (un > 0.2) & (un < 2.5 * np.clip((Zg - plat + 52) / 14, 0, 1)) & (Xg > em[0] + 18) & (np.abs(Yg - ymid) < 6.5) & zm
    out[mcl] = CODE['ligament']
    px, py = pat(pinf + 3)
    tube([[px, py - 1.0, pinf + 5], [(px + tx) / 2, (py + ty) / 2 - 3.5, (pinf + tz) / 2], [tx, ty - 1.2, tz]], 12.5, 2.5, 'tendon')
    sx, sy = pat(psup - 3)
    fant = [(float(Yg[i][F[i]].min()) if F[i].any() else yc) for i in range(shape[0])]
    yq = lambda zz: float(np.interp(zz, z, fant)) - 9.0
    tube([[sx, sy - 1.5, psup - 5], [sx * 0.7 + xn * 0.3, (sy + yq(psup + 25)) / 2 - 1, psup + 18], [xn, yq(psup + 50), psup + 50]], 14.0, 3.4, 'tendon', stripes=1.3)

    out[~body] = 0
    # ---- the field: bone, fat and air make very little of it at a knee, but it is what it is
    chi = np.full(shape, CHI['air'], np.float32)
    chi[body] = CHI['tissue']
    chi[body & (out >= 150) & (out < 164)] = CHI['fat']
    chi[out == CODE['cortical']] = CHI['bone']
    lo = 4.0
    b0 = fieldmap(downsample(chi, SP, lo), lo, downsample(body.astype(np.float32), SP, lo) > 0.7)
    meta = {'title': 'Right knee (MR)', 'exam': 'knee', 'source': 'VSD Full Body postmortem CT z035 (30F), CC BY-NC 3.0; cartilage, menisci, ligaments built on it',
            'landmarks': {'joint': [round(float(xn), 1), round(yc, 1), round(plat + 3, 1)], 'patella': [round(px, 1), round(py, 1), round((pinf + psup) / 2, 1)],
                          'acl': [[round(float(v), 1) for v in (xn - wn * 0.70, yc + 11, zc - 5)], [round(float(v), 1) for v in (em[0] - 2, em[1] - 8, plat + 3)]]}}
    write('mrknee', out, SP, (float(x[0]), float(y[0]), float(z[0])), meta, b0, lo)


if __name__ == '__main__':
    main()
