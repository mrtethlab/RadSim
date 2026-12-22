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

from scipy.interpolate import RegularGridInterpolator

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


def planes(lo, hi, coarse, fine):
    """Grid planes from lo to hi, `coarse` apart, and closer within each (a, b, step) of fine."""
    out, v = [lo], lo
    while v < hi:
        st = min([coarse] + [q for a, b, q in fine if a - coarse < v < b])
        v += st; out.append(v)
    return np.array(out)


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


def dressed(name, mat, body, s, coarse):
    """The surface of a model with a sculpted face, shorts, or both: (vertices mm from the corner, faces, colours)."""
    from skimage import measure
    nz, ny, nx = body.shape
    pad = int(np.ceil(36 / s))
    body = np.pad(body, pad)
    scan = ndi.gaussian_filter(sdf(body, s), (4.5 if name == 'skull' else 1.7) / s)        # (the skull's scalp is a ragged one)
    ax = [(np.arange(n) - pad) * s for n in body.shape]
    zf, yf, xf = [], [], []
    H, S = HEADS.get(name), SHORTS.get(name)
    if S:
        hem, waist = S[1], min(S[0], (nz - 1) * s + 30)
        zf += [(hem - 6, hem + 12, 1.5), (waist - 14, waist + 6, 1.5)]
        cloth = shorts_field(body, s, int(hem / s) + pad, int(waist / s) + pad, S[2] and [v + pad * s for v in S[2]], *S[3:])
    if H:
        mm = {k: np.array(v, float) * s for k, v in H.items()}
        front = np.sign(mm['nasion'][1] - mm['ear'][1])     # which way the face looks along y
        flip = lambda p: (p[0], -front * p[1], p[2])
        to, k = face.fit({q: flip(v) for q, v in mm.items()})
        z0, z1, y0, y1 = mm['chin'][2] - 14, mm['nasion'][2] + 18, *sorted((mm['ear'][1] + front * 45, mm['nasion'][1] + front * 34))
        fine = 1.6 if S else 1.2                            # (a whole body carries the face's planes all the way down)
        zf.append((z0, z1, fine)); yf.append((y0, y1, fine)); xf.append((mm['ear2'][0] - 34, mm['ear'][0] + 34, fine))
    g = [planes(a[0] + 2, a[-1] - 2, coarse, f) for a, f in zip(ax, (zf, yf, xf))]
    P = np.meshgrid(*g, indexing='ij')
    at = lambda f: RegularGridInterpolator(ax, f, bounds_error=False, fill_value=-50)(np.stack([q.ravel() for q in P], -1)).reshape(P[0].shape).astype(np.float32)
    d = at(scan)
    if H:
        hz = g[0] > mm['chin'][2] - 60
        q = to(flip((P[2][hz], P[1][hz], P[0][hz])))
        sc = face.head(*q, neck=0 if name == 'skull' else 58.0, ears=False) / k
        e = face.ear((np.sqrt(q[0] ** 2 + 0.6), q[1], q[2])) / k
        bone = np.isin(mat, [17, 18]) | (mat >= 53)
        b = at(ndi.gaussian_filter(sdf(np.pad(ndi.binary_opening(bone), pad), s), 2.0 / s))[hz] + 3.2       # never through the bone
        st = lambda v, a, c: np.clip((v - a) / (c - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (c - a), 0, 1))
        zc = -98 + 0.35 * (q[1] + 86)
        w = st(q[2], zc - 9, zc + 9) * (1 - st(q[1], 30, 62)) * (1 - st(q[2], 78, 112))
        # folds of skin under the jaw, pushed up by the head rest: no further out than a neck
        fold = face.head(*q, ears=False) / k + 3 + np.clip(-92 - q[2], 0, None)
        d[hz] = np.where(q[2] < 0, face.smin(d[hz], fold, 5), d[hz])
        d[hz] = face.smax(face.smax(d[hz] * (1 - w) + sc * w, np.where(w > 0.02, b, -50), 5), e, 2.6)
    if S:
        mid = (P[0] > hem) & (P[0] < waist)
        if S[2]:
            mid &= (P[2] > S[2][0]) & (P[2] < S[2][1])
        d = np.where(mid, np.maximum(at(cloth), d + 1.5), d)
    v, f, _, _ = measure.marching_cubes(d, 0.0)
    v = np.column_stack([np.interp(v[:, i], np.arange(len(g[i])), g[i]) for i in (2, 1, 0)])
    c = np.tile(np.array(SKIN_RGBA[:3], float), (len(v), 1))
    if H:
        hv = v[:, 2] > mm['chin'][2] - 60
        lin = lambda u: (u / 255) ** 2.2
        t = face.tint(np.column_stack(to(flip(v[hv].T))))
        c[hv] = np.clip(c[hv] * lin(t) / lin(face.SKIN), 0, 255)
    if S:
        on = (v[:, 2] > hem - 0.1) & (v[:, 2] < waist + 0.1)
        if S[2]:
            on &= (v[:, 0] > S[2][0]) & (v[:, 0] < S[2][1])
        c[on] = CLOTH
        c[on & ((v[:, 2] < hem + 9) | (v[:, 2] > waist - 13))] = BAND
    return v, f, c


def build(name, smooth_mm=None, tri_mm=2.6):
    import trimesh
    from skimage import measure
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
    centre = np.array([nx, ny, nz]) * s / 2.0
    if name in HEADS or name in SHORTS:
        v, faces, c = dressed(name, mat, body, s, {'headneck': 3.0, 'skull': 2.6, 'pediatric': 5.0}.get(name, 4.0))
        mesh = trimesh.Trimesh(vertices=v - centre, faces=faces, process=False)
        mesh.visual.vertex_colors = np.column_stack([c, np.full(len(c), 255)]).astype(np.uint8)
        sigma_mm, step = 1.7, 1
        if mesh.volume < 0:
            mesh.invert()
    else:
        # a blur of about a voxel and a half smooths the staircase without melting fingers and ears
        sigma_mm = smooth_mm if smooth_mm else max(1.4, 1.1 * s)
        pad = 3
        field = ndi.gaussian_filter(np.pad(body, pad).astype(np.float32), sigma=sigma_mm / s)
        # ~2.6 mm triangles, rounded UP: at 2 mm voxels one step meant 600k-1.1M faces (12-23 MB) for
        # a trunk, and two (4 mm, then smoothed) is indistinguishable at the distance it is viewed
        step = max(1, int(np.ceil(tri_mm / s - 0.25)))
        verts, faces, _, _ = measure.marching_cubes(field, level=0.5, step_size=step)
        verts = verts - pad
        v = np.column_stack([verts[:, 2], verts[:, 1], verts[:, 0]]) * s - centre
        mesh = trimesh.Trimesh(vertices=v, faces=faces, process=True)
        mesh.update_faces(mesh.nondegenerate_faces())
        mesh.remove_unreferenced_vertices()
        mesh = trimesh.smoothing.filter_taubin(mesh, lamb=0.55, nu=-0.58, iterations=14)
        mesh.visual.vertex_colors = np.tile(np.array(SKIN_RGBA, np.uint8), (len(mesh.vertices), 1))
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
    print(f'{name:22s} {len(mesh.faces):8d} faces  sigma {sigma_mm:.1f} mm  step {step}  '
          f'{out.stat().st_size / 1e6:5.1f} MB')


if __name__ == '__main__':
    for name in (sys.argv[1:] or BODY_MODELS):
        build(name)
