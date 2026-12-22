"""Smooth, lifelike skin surfaces for the body models — the hand's method, for the rest.

    python -m app.build_skin                 # every body model
    python -m app.build_skin chest headneck  # just these

Why: the generic display mesh (build_model._build_mesh) is marching cubes on a 0/1 tissue mask
at a coarse step, with no smoothing, so the voxel staircase is baked into the skin: it reads as a
blocky, scaly shell. The hand was rebuilt in commit c60abff with a blurred occupancy field,
marching cubes on that soft field, Taubin smoothing and one opaque skin tone, and it looks like a
hand. This applies the same to the other models, from the shipped voxel volume (no source CT is
needed), and writes <name>_skin.glb next to it. The header's skinMesh points the app at it; the
app shows the skin mesh in place of the plain one (app.js applyPhotoSkin). Physics never reads
either mesh.

Same vertex convention as the generic mesh: millimetres, x from the fastest axis, centred on
the volume — so the skin sits exactly where the old shell did.

Two things the scans leave out or should not show are made here, on the display skin only:
- HEADS. The scans were published with their faces blurred or shaved off, which leaves a melted mask.
  The front of each head and its ears are the sculpted ones (face.py) fitted to its own landmarks and
  kept over its own bone; the scalp behind and the neck below stay the scan's.
- SHORTS. A model with a pelvis wears a pair, cut over the scan's own shape.
Their surfaces are found on a grid whose planes stand closer together where the detail is.
"""
import json, pathlib, sys
import numpy as np
from scipy import ndimage as ndi

from scipy.interpolate import PchipInterpolator

from app import face

ROOT = pathlib.Path(__file__).resolve().parents[3]
MODELS = ROOT / 'apps' / 'web' / 'public' / 'models'
BODY_MODELS = ['chest', 'chestabdopelvis', 'headneck', 'skull', 'upperextremity',
               'lowerextremity', 'wholebody', 'pediatric']
NOT_BODY = {0, 24, 25, 26, 27, 28}          # air, metals, acrylic: not skin
# the hand's photographic skin, averaged (its COLOR_0 is already LINEAR, as glTF requires; an sRGB
# tone written as-is renders pale and takes the room's cyan light, which made the first build grey)
# Brightened by about a third: a hand sits inside the collimator lamp's pool of light, a trunk is
# mostly outside it in the dimmed room, and at the hand's own value it read dark brown there.
SKIN_RGBA = (212, 118, 78, 255)
CLOTH = (22, 44, 92)                        # the shorts (linear)
BAND = (14, 28, 62)                         # their waistband and hem
# landmarks (voxels x, y, z): both ears where they leave the head, and on the skin the nasion, the
# chin, the top and the back of the head
HEADS = {
    'headneck': dict(ear=(206, 104, 149), ear2=(115, 104, 149), nasion=(160.5, 169, 171),
                     chin=(160.5, 161, 92), vertex=(160.5, 100, 241), back=(160.5, 38, 190)),
    'pediatric': dict(ear=(209, 90, 859), ear2=(127, 90, 859), nasion=(168, 31, 877),
                      chin=(168, 42, 818), vertex=(168, 90, 941), back=(168, 147, 895)),
    'skull': dict(ear=(256, 206, 163), ear2=(36, 206, 163), nasion=(146, 47, 152),
                  chin=(146, 112, 8), vertex=(146, 170, 382), back=(146, 333, 245)),
}
# the shorts, mm from the volume's corner: waist and hem, across (the hands are at the thighs), the
# hollows the cloth spans and how softly it lies
SHORTS = {'chestabdopelvis': (372, 74, None, 60, 14), 'wholebody': (1088, 730, (62, 426), 60, 14), 'pediatric': (816, 606, (96, 420), 30, 10),
          'lowerextremity': (2000, 705, None, 40, 10)}

# the necks (voxels). The front of a neck is soft: from under the chin over the hyoid and the larynx to the notch of
# the breastbone, which these scans show sunken (the heads lay back on a rest) or cut where two scans meet.
# neck: rows of height, front y, back y, half width, middle x; trap: the slope from the neck to the shoulder
# (from, to, mm radii); seam: slices between which the scan's joint is melted, and over how many mm
NECKS = {
    'headneck': dict(neck=[(28, 126, 40, 40, 160), (44, 134, 44, 39, 160), (62, 141, 50, 38, 160), (78, 145, 56, 38, 160), (92, 146, 60, 38, 160), (108, 140, 62, 36, 160)]),
    'pediatric': dict(neck=[(770, 62, 126, 34, 168), (786, 66, 128, 33, 168), (800, 65, 128, 33, 168), (814, 62, 126, 33, 168), (828, 66, 121, 31, 168), (842, 72, 114, 27, 168)],
                      trap=[((152, 100, 800), (92, 104, 768), 20, 22), ((184, 100, 800), (246, 104, 768), 20, 22)], seam=(764, 822, 13)),
}


def sdf(mask, s):
    """Signed distance in mm, positive inside, of a mask padded with air."""
    return ((ndi.distance_transform_edt(mask) - ndi.distance_transform_edt(~mask)) * s).astype(np.float32)


def shorts_field(body, s, lo, hi, xr, span, soft):
    """Cloth over the body between two heights (voxels): the hollows it would span bridged, softly."""
    pad = int(70 / s)
    a, b = max(0, lo - pad), min(body.shape[0], hi + pad)
    m = body[a:b].copy()
    if xr:
        m[:, :, :int(xr[0] / s)] = 0; m[:, :, int(xr[1] / s):] = 0
    R = span / s
    m = np.pad(m, int(R) + 2, mode='edge')
    grown = ndi.distance_transform_edt(~m) <= R
    m = (ndi.distance_transform_edt(grown) > R)[(slice(int(R) + 2, -int(R) - 2),) * 3]
    d = np.full(body.shape, -50, np.float32)
    d[a:b] = ndi.gaussian_filter(sdf(m, s), soft / s) + 3.5
    return d


def st(v, a, c):
    """0 below a, 1 above c, smoothly between."""
    t = np.clip((v - a) / (c - a), 0, 1)
    return t * t * (3 - 2 * t)


def graded(lo, hi, coarse, fine):
    """Grid planes from lo to hi, `coarse` apart and closer within each (a, b, step) of fine, let out gradually from the fine parts (no row of long thin triangles beside them)."""
    out, v = [lo], lo
    while v < hi:
        q = coarse
        for a, b, f in fine:
            q = min(q, f + 0.22 * max(0.0, a - v - f, v - b))
        v += q; out.append(v)
    return np.array(out)


def soft_scan(body, s, name):
    """The scan's outside with its voxel steps gone: blurred over 4-5 mm where the body is thick, less at a finger or
    an ear, whose own size that would take away. (1.7 mm, about a voxel, left every slice a terrace.)"""
    d = np.clip(sdf(body, s), -24, 24)
    thick = ndi.zoom(ndi.gaussian_filter(body[::2, ::2, ::2].astype(np.float32), 9 / (2 * s)), 2, order=1, grid_mode=True, mode='nearest')
    thick = np.pad(thick, [(0, max(0, n - m)) for n, m in zip(body.shape, thick.shape)], mode='edge')[tuple(slice(0, n) for n in body.shape)]
    w = st(thick, 0.24, 0.42)
    fine, broad = ndi.gaussian_filter(d, max(2.0, 1.15 * s) / s), ndi.gaussian_filter(d, {'skull': 6.0, 'lowerextremity': 3.0}.get(name, 4.6) / s)
    return (fine + (broad - fine) * w).astype(np.float32), d


def tube(p, k):
    """A neck: sections of a rounded box, k rows of (z, front y, back y, half width, middle x), mm."""
    k = np.array(k, float)
    f, b, h, m = (PchipInterpolator(k[:, 0], k[:, i])(np.clip(p[2], k[0, 0], k[-1, 0])) for i in (1, 2, 3, 4))
    c, r = (f + b) / 2, np.abs(b - f) / 2
    e = (np.abs((p[0] - m) / h) ** 2.3 + np.abs((p[1] - c) / r) ** 2.3 + 1e-9) ** (1 / 2.3)
    return np.minimum((1 - e) * np.minimum(h, r), np.minimum(p[2] - k[0, 0], k[-1, 0] - p[2]) + 4)


def dressed(name, mat, body, s, half, coarse):
    """A model's surface, with its sculpted face, neck and shorts where it has them: (vertices mm from the corner, faces, colours)."""
    from skimage import measure
    nz, ny, nx = body.shape
    pad = int(np.ceil(36 / s))
    body = np.pad(body, pad)
    scan, raw = soft_scan(body, s, name)
    ax = [(np.arange(n) - pad) * s for n in body.shape]
    zf, yf, xf = [], [], []
    H, S, N = HEADS.get(name), SHORTS.get(name), NECKS.get(name)
    if N and N.get('seam'):
        # where two scans were joined the shoulders end in a shelf: melted over a wider span there
        lo, hi, mm_ = N['seam']
        zz = (np.arange(body.shape[0]) - pad)[:, None, None]
        w = st(zz, lo - 12, lo) * (1 - st(zz, hi, hi + 10))
        scan = scan + (ndi.gaussian_filter(raw, mm_ / s) - scan) * w.astype(np.float32)
    del raw
    fields, low = {'scan': scan}, 0
    if S:
        hem, waist = S[1], min(S[0], (nz - 1) * s + 30)
        zf += [(hem - 6, hem + 12, 1.5), (waist - 14, waist + 6, 1.5)]
        fields['cloth'] = shorts_field(body, s, int(hem / s) + pad, int(waist / s) + pad, S[2] and [v + pad * s for v in S[2]], *S[3:])
    if H:
        mm = {k: np.array(v, float) * (s / 2 if half else s) for k, v in H.items()}
        front = np.sign(mm['nasion'][1] - mm['ear'][1])     # which way the face looks along y
        slim = 5.0 if name == 'pediatric' else 0.0          # (a child's jaw)
        flip = lambda p: (p[0], -front * p[1], p[2])
        low = min([mm['chin'][2] - 75] + [q[0] * s - 40 for q in (N or {}).get('neck', ())])      # nothing below is changed by the head
        to, k = face.fit({q: flip(v) for q, v in mm.items()})
        z0, z1, y0, y1 = mm['chin'][2] - 14, mm['nasion'][2] + 18, *sorted((mm['ear'][1] + front * 45, mm['nasion'][1] + front * 34))
        fine = 1.6 if S else 1.3                            # (a whole body carries the face's planes all the way down)
        ears = sorted((mm['ear'][1] - front * 24, mm['ear'][1] + front * 45))
        zf.append((z0, z1, fine)); yf += [(y0, y1, fine), (*ears, fine + 0.6)]; xf.append((mm['ear2'][0] - 34, mm['ear'][0] + 34, fine + 0.3))
        base = max(0, int((mm['chin'][2] - 50) / s))        # (the head's own slices)
        m = mat[base:]
        bone = np.pad(ndi.binary_opening(np.isin(m, [17, 18, 19]) | (m >= 53)), pad)
        bone[:max(0, int(mm['chin'][2] / s) - base + pad - int(12 / s))] = False
        # (closed over 9 mm first, so a thin plate keeps its place under a blur wide enough to lose the voxels' steps)
        solid = ndi.distance_transform_edt(ndi.distance_transform_edt(~bone) <= 9 / s) > 9 / s
        fields['bone'] = ndi.gaussian_filter(sdf(solid, s), 4.6 / s)
        # flesh over the bone: the hollows under the cheekbone and at the temple bridged, softly
        R = 34 / s
        grown = ndi.distance_transform_edt(~bone) <= R
        fields['flesh'] = ndi.gaussian_filter(sdf(ndi.distance_transform_edt(grown) > R, s), 8.0 / s)
        del bone, grown, solid

    def f(x, y, z, order=1):
        """The model's signed distance (mm, inside > 0) at points."""
        idx = [np.asarray(q) / s + pad for q in (z, y, x)]

        def at(n):
            i = [idx[0] - (base if n in ('bone', 'flesh') else 0), *idx[1:]]
            return ndi.map_coordinates((fields if order == 1 else coef)[n], i, order=order, mode='constant' if order == 1 else 'nearest', cval=-50, prefilter=False)
        d = at('scan')
        if H and np.max(z) > low:
            q = to(flip((x, y, z)))
            sc = face.head(*q, neck=0 if name == 'skull' else 58.0, ears=False) / k
            sc = face.smax(sc, face.cap((np.sqrt(q[0] ** 2 + 0.6), q[1], q[2]), (45, -26, -56), (21, -67, -69), 16.5 - slim, 14.5 - slim) / k, 16)      # a soft jawline
            if slim:                                        # a child's short lower face folds the sculpture under the cheek: full there
                sc = face.smax(sc, face.ell((np.sqrt(q[0] ** 2 + 0.6), q[1], q[2]), (31, -57, -56), (21, 21.5, 23)) / k, 14)
            e = face.ear((np.sqrt(q[0] ** 2 + 0.6), q[1], q[2])) / k
            up = np.asarray(z) > mm['chin'][2] - 60
            zc = -98 + 0.35 * (q[1] + 86)
            # the sculpted face, from under the chin to the brow; the forehead over it is the head's own, padded
            w = st(q[2], zc - 9, zc + 9) * (1 - st(q[1], 22, 62)) * (1 - st(q[2], 44, 82)) * up
            fold = face.head(*q, ears=False) / k + 5 + np.clip(-92 - q[2], 0, None)       # skin pushed up by the head rest
            d = d + (face.smin(d, fold, 6) - d) * (1 - st(q[2], -40, 6)) * st(z, mm['chin'][2] - 60, mm['chin'][2] - 35)
            d = d * (1 - w) + sc * w
            # never through the bone, and flesh over it: 3 mm on the forehead, 9 at the cheek and the jaw's side
            ax_ = np.abs(q[0])
            cheek = st(ax_, 30, 58) * (1 - st(q[2], 24, 84)) * st(q[2], -106, -78) * st(q[1], -66, -22) * (1 - st(q[1], -6, 50))
            side = np.maximum(st(q[2], 22, 62), st(ax_, 36, 66)) * st(q[2], -108, -80)     # not over the eyes, nose or mouth
            side = side * np.maximum(st(q[1], -72, -34), st(q[2], 22, 62))                # (the sculpted cheek in front),
            side = side * (1 - st(q[1], -10, 66))                                         # nor the back of the head, which lies on the table
            guard, fl = at('bone') + 1.2, at('flesh')
            guard = guard + (fl - guard) * (1 - st(q[2], -24, -4))                        # (across the bite, not into it)
            d = face.smax(d, np.where(up, guard, -50), 14)
            d = d + (face.smax(d, fl + 3.4 + 5.8 * cheek, 9) - d) * side
            if N:
                d = face.smax(d, tube((x, y, z), np.array(N['neck'], float) * s), 16)
                for a, b, ra, rb in N.get('trap', ()):
                    d = face.smax(d, face.cap((x, y, z), np.array(a) * s, np.array(b) * s, ra, rb), 22)
            d = face.smax(d, np.where(up, e, -50), 2.6)
        if S:
            mid = (z > hem) & (z < waist)
            if S[2]:
                mid = mid & (x > S[2][0]) & (x < S[2][1])
            d = np.where(mid, np.maximum(at('cloth'), d + 1.5), d)
        return d

    g = [graded(a[0] + 2, a[-1] - 2, coarse, q) for a, q in zip(ax, (zf, yf, xf))]
    d = np.empty([len(q) for q in g], np.float32)
    Y, X = np.meshgrid(g[1], g[2], indexing='ij')
    for i in range(0, len(g[0]), 24):                       # (a slab at a time)
        zz = g[0][i:i + 24]
        d[i:i + 24] = f(np.broadcast_to(X, (len(zz), *X.shape)), np.broadcast_to(Y, (len(zz), *X.shape)), np.broadcast_to(zz[:, None, None], (len(zz), *X.shape)))
    v, t, _, _ = measure.marching_cubes(d, 0.0)
    v = np.column_stack([np.interp(v[:, i], np.arange(len(g[i])), g[i]) for i in (2, 1, 0)])
    # each vertex carried onto the smooth surface itself: the grid leaves them up to half a millimetre off it, which shades as facets
    coef = {n: ndi.spline_filter(q, 3, output=np.float32) for n, q in fields.items()}
    still = np.zeros(len(v), bool)
    if S:
        still = (np.abs(v[:, 2] - hem) < 4) | (np.abs(v[:, 2] - waist) < 4)
    order = np.argsort(v[:, 2])
    parts = np.split(order, [np.searchsorted(v[order, 2], low - 5)])

    def F(p):                                               # (the head's sums for the head only)
        o = np.empty(len(p))
        for q in parts:
            if len(q):
                o[q] = f(*p[q].T, order=3)
        return o
    for _ in range(2):
        d0 = F(v)
        gr = np.stack([(F(v + e_) - F(v - e_)) / 1.4 for e_ in np.eye(3) * 0.7], 1)
        step = -(d0 / np.maximum((gr ** 2).sum(1), 0.25))[:, None] * gr
        ln = np.linalg.norm(step, axis=1, keepdims=True)
        step *= np.minimum(1, 0.8 / np.maximum(ln, 1e-9))
        v = np.where(still[:, None], v, v + step)
    v = relax(v, t, still, 6)
    c = np.tile(np.array(SKIN_RGBA[:3], float), (len(v), 1))
    if H:
        hv = v[:, 2] > mm['chin'][2] - 60
        lin = lambda u: (u / 255) ** 2.2
        tn = face.tint(np.column_stack(to(flip(v[hv].T))))
        c[hv] = np.clip(c[hv] * lin(tn) / lin(face.SKIN), 0, 255)
    if S:
        on = (v[:, 2] > hem - 0.1) & (v[:, 2] < waist + 0.1)
        if S[2]:
            on &= (v[:, 0] > S[2][0]) & (v[:, 0] < S[2][1])
        c[on] = CLOTH
        c[on & ((v[:, 2] < hem + 9) | (v[:, 2] > waist - 13))] = BAND
    return v, t, c


def relax(v, f, still, n):
    """Taubin's smoothing (no shrinking), to even the triangles out."""
    e = np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]); e = np.vstack([e, e[:, ::-1]])
    deg = np.maximum(np.bincount(e[:, 0], minlength=len(v)), 1).astype(float)[:, None]
    for _ in range(n):
        for lam in (0.4, -0.42):
            v = np.where(still[:, None], v, v + lam * (np.stack([np.bincount(e[:, 0], v[e[:, 1], c], len(v)) for c in range(3)], 1) / deg - v))
    return v


def build(name):
    import trimesh
    hdr_path = MODELS / name / f'{name}.model.json'
    h = json.loads(hdr_path.read_text(encoding='utf-8'))
    nx, ny, nz = h['dims']
    sp = np.array(h['spacing'], float)                      # mm
    if not np.allclose(sp, sp[0]):
        raise SystemExit(f'{name}: anisotropic spacing {sp} is not handled')
    s = float(sp[0])
    mat = np.fromfile(MODELS / name / f'{name}.mat.bin', dtype=np.uint8).reshape(nz, ny, nx)
    body = ~np.isin(mat, list(NOT_BODY))
    # only the patient: the largest piece (a CT can carry cables, a sliver of a neighbouring limb)
    lab, n = ndi.label(body)
    if n > 1:
        sizes = ndi.sum(body, lab, range(1, n + 1))
        body = lab == (int(np.argmax(sizes)) + 1)
    body = ndi.binary_fill_holes(body)
    if name == 'wholebody':
        # the sheet the body lay in, read as skin in threads and folds between the legs: opened away
        z1, r = int(SHORTS[name][1] / s) + 8, 7 / s
        low = np.pad(body[:z1], 8, mode='edge')
        low = ndi.distance_transform_edt(~(ndi.distance_transform_edt(low) > r)) <= r
        body[:z1] &= low[8:-8, 8:-8, 8:-8]
        lab, n = ndi.label(body)
        body = lab == int(np.bincount(lab.ravel())[1:].argmax()) + 1
    centre = np.array([nx, ny, nz]) * s / 2.0
    half = s < 0.9                                          # (a skin smoothed over millimetres needs no 0.6 mm voxels)
    if half:
        cut = tuple(slice(0, n // 2 * 2) for n in body.shape)
        body = body[cut].reshape(nz // 2, 2, ny // 2, 2, nx // 2, 2).mean((1, 3, 5)) >= 0.5
        mat = mat[cut].reshape(nz // 2, 2, ny // 2, 2, nx // 2, 2).max((1, 3, 5))
        s *= 2
    v, faces, c = dressed(name, mat, body, s, half, {'headneck': 3.0, 'skull': 2.8, 'upperextremity': 2.8, 'pediatric': 4.0}.get(name, 3.8))
    mesh = trimesh.Trimesh(vertices=v - centre, faces=faces, process=False)
    mesh.visual.vertex_colors = np.column_stack([c, np.full(len(c), 255)]).astype(np.uint8)
    if mesh.volume < 0:
        mesh.invert()
    out = MODELS / name / f'{name}_skin.glb'
    scene = trimesh.Scene(); scene.add_geometry(mesh); scene.export(str(out))
    # point the header at it (display-only; physics ignores it) by inserting the one key, so the
    # header is otherwise left byte-for-byte as it was
    txt = hdr_path.read_text(encoding='utf-8')
    if '"skinMesh"' not in txt:
        key = f'"mesh": "{h["mesh"]}"'
        if key not in txt:
            raise SystemExit(f'{name}: cannot find {key} in the header')
        line = next(l for l in txt.splitlines() if key in l)
        indent = line[:len(line) - len(line.lstrip())]
        txt = txt.replace(key, key + f',\n{indent}"skinMesh": "{out.name}"', 1)
        hdr_path.write_text(txt, encoding='utf-8')
    print(f'{name:22s} {len(mesh.faces):8d} faces  '
          f'{out.stat().st_size / 1e6:5.1f} MB')


if __name__ == '__main__':
    for name in (sys.argv[1:] or BODY_MODELS):
        build(name)
