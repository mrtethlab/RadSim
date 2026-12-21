"""What the MR model builders share: the voxel CODES and how a volume is written.

An MR model is one byte a voxel, a code into a palette (`codes` in its JSON). A code is a tissue of
apps/web/src/core/mrTissue.js or a MIXTURE of two, because that is what most of a real scan is: the
cortex half in a voxel with CSF, a thalamus between grey and white, a muscle streaked with fat. The
simulator works out what every code gives back for the sequence being run and interpolates that.

    0          air
    1 - 64     brain: CSF -> grey (1-32) -> white (32-64)
    65 - 68    white/grey -> iron-rich grey nuclei, four steps
    70 - 99    single tissues, by name (SINGLE)
    100 - 131  nothing (cortex, dense tendon, gas) -> muscle
    132 - 163  muscle -> fat
    164 - 179  nothing -> yellow marrow
    180 - 195  nothing -> red marrow
    196 - 211  annulus -> nucleus
    212 - 227  soft tissue -> fluid (mucosa, bowel, partial volumes of a fluid)

Volumes are x-fastest, index rising toward the patient's LEFT, POSTERIOR and SUPERIOR (DICOM's
axes), with `origin` the first voxel's centre in mm. They are gzipped: a label map of a body is
mostly runs, and shrinks fifteenfold.
"""
from __future__ import annotations

import gzip
import json
import os

import numpy as np
from scipy import ndimage as ndi

MODELS = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'apps', 'web', 'public', 'models'))

SINGLE = ['arterial', 'sinus', 'smallves', 'venous', 'dura', 'cortical', 'skin', 'mucosa', 'pituitary', 'vitreous',
          'lens', 'nerve', 'cartilage', 'tendon', 'ligament', 'gland', 'cord', 'meniscus', 'synovial', 'liver',
          'spleen', 'kidcortex', 'kidmedulla', 'pancreas', 'heart', 'bile', 'urine', 'gastric', 'stool', 'gutwall']
CODE = {n: 70 + i for i, n in enumerate(SINGLE)}
CODE['air'] = 0
CODE['csf'], CODE['gm'], CODE['wm'] = 1, 32, 64
# the lung and the parts a builder needs that did not fit the run above
EXTRA = {'lung': 228, 'chyme': 229, 'soft': 230, 'synfat': 231, 'glandular': 232, 'csfflow': 233}
CODE.update(EXTRA)


def palette() -> list[dict]:
    p: list[dict] = [{'t': 'air'} for _ in range(256)]

    def mix(a, b, f):
        return {'mix': {a: round(1 - f, 4), b: round(f, 4)}} if 0 < f < 1 else {'t': b if f >= 1 else a}
    for i in range(1, 65):
        p[i] = mix('csf', 'gm', (i - 1) / 31) if i <= 32 else mix('gm', 'wm', (i - 32) / 32)
    for i in range(4):
        p[65 + i] = mix('gm', 'gmiron', (i + 1) / 4)
    for n, c in CODE.items():
        if 70 <= c < 100:
            p[c] = {'t': n}
    for i in range(32):
        p[100 + i] = mix('air', 'muscle', (i + 1) / 32)
        p[132 + i] = mix('muscle', 'fat', (i + 1) / 32)
    for i in range(16):
        p[164 + i] = mix('air', 'marrow', (i + 1) / 16)
        p[180 + i] = mix('air', 'redmarrow', (i + 1) / 16)
        p[196 + i] = mix('annulus', 'nucleus', i / 15)
        p[212 + i] = mix('soft', 'gastric', i / 15)
    p[EXTRA['lung']] = {'t': 'lung'}
    p[EXTRA['chyme']] = {'t': 'chyme'}
    p[EXTRA['soft']] = {'t': 'soft'}
    p[EXTRA['synfat']] = {'mix': {'fat': 0.86, 'synovial': 0.14}}
    p[EXTRA['glandular']] = {'t': 'glandular'}
    p[EXTRA['csfflow']] = {'t': 'csf', 'pd': 0.6}
    return p


def ramp(lo: int, n: int, f: np.ndarray) -> np.ndarray:
    """f in 0..1 -> codes lo .. lo+n-1"""
    return (lo + np.clip(np.rint(np.clip(f, 0, 1) * n - 1), 0, n - 1)).astype(np.uint8)


def soft_axis(f_dark: np.ndarray, f_fat: np.ndarray) -> np.ndarray:
    """The everything-else axis: nothing -> muscle -> fat. f_dark 0..1 (0 = nothing there, 1 = full
    muscle), and past it f_fat 0..1 toward fat."""
    return np.where(f_fat > 0, ramp(132, 32, f_fat), ramp(100, 32, f_dark))


def fieldmap(chi: np.ndarray, sp: float, inside: np.ndarray) -> np.ndarray:
    """The field a body makes round itself: susceptibility (ppm) convolved with the unit dipole
    along z, then the scanner's shim (a second-order fit over what is imaged) taken out. ppm."""
    pad = [(s // 2, s // 2) for s in chi.shape]
    c = np.pad(chi, pad, mode='edge')
    kz, ky, kx = np.meshgrid(*[np.fft.fftfreq(n) for n in c.shape], indexing='ij')
    k2 = kx ** 2 + ky ** 2 + kz ** 2
    k2[0, 0, 0] = 1
    D = 1 / 3 - kz ** 2 / k2
    D[0, 0, 0] = 0
    b = np.fft.ifftn(np.fft.fftn(c) * D).real
    b = b[tuple(slice(p[0], p[0] + s) for p, s in zip(pad, chi.shape))]
    zz, yy, xx = np.meshgrid(*[np.linspace(-1, 1, n) for n in chi.shape], indexing='ij')
    A = np.stack([np.ones_like(xx), xx, yy, zz, xx * yy, xx * zz, yy * zz, xx ** 2 - yy ** 2, 2 * zz ** 2 - xx ** 2 - yy ** 2], -1)
    w = inside
    coef, *_ = np.linalg.lstsq(A[w], b[w], rcond=None)
    f = b - A @ coef
    # past the skin the field is the air's: a point just inside would be read half from out there
    near = ndi.distance_transform_edt(~w, return_distances=False, return_indices=True)
    return ndi.gaussian_filter(f[tuple(near)], 0.8)


CHI = {'air': 0.36, 'tissue': -9.05, 'fat': -8.4, 'bone': -8.9}


def write(name: str, codes: np.ndarray, spacing: float, origin, meta: dict, b0: np.ndarray | None = None, b0sp: float = 4.0):
    """codes[z, y, x]; origin: x, y, z of voxel (0, 0, 0), mm LPS."""
    out = os.path.join(MODELS, name)
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, f'{name}.mr.bin.gz'), 'wb') as raw, gzip.GzipFile(filename='', fileobj=raw, mode='wb', compresslevel=9, mtime=0) as f:
        f.write(codes.astype(np.uint8).tobytes())
    j = {'name': name, **meta, 'dims': [int(codes.shape[2]), int(codes.shape[1]), int(codes.shape[0])],
         'spacing': [spacing] * 3, 'origin': [round(float(v), 3) for v in origin], 'volume': f'{name}.mr.bin.gz',
         'order': 'x-fastest; +x left, +y posterior, +z superior', 'codes': palette()}
    if b0 is not None:
        scale = float(np.percentile(np.abs(b0), 99.9)) / 127 or 1e-6
        q = np.clip(np.rint(b0 / scale), -127, 127).astype(np.int8)
        with open(os.path.join(out, f'{name}.b0.bin'), 'wb') as f:
            f.write(q.tobytes())
        j['b0map'] = {'file': f'{name}.b0.bin', 'dims': [int(b0.shape[2]), int(b0.shape[1]), int(b0.shape[0])],
                      'spacing': [b0sp] * 3, 'origin': j['origin'], 'scale': scale, 'unit': 'ppm'}
    used = np.unique(codes)
    j['codesPresent'] = [int(u) for u in used]
    with open(os.path.join(out, f'{name}.mr.json'), 'w') as f:
        json.dump(j, f, separators=(',', ':'))
    sz = os.path.getsize(os.path.join(out, f'{name}.mr.bin.gz')) / 1e6
    print(f'{name}: {j["dims"]} @ {spacing} mm, {codes.size / 1e6:.0f} M voxels, {sz:.1f} MB gzipped, {len(used)} codes')
    return j


def largest(m: np.ndarray, n: int = 1) -> np.ndarray:
    lab, k = ndi.label(m)
    if k <= n:
        return m
    sz = ndi.sum(m, lab, range(1, k + 1))
    return np.isin(lab, 1 + np.argsort(sz)[::-1][:n])


def downsample(a: np.ndarray, sp: float, to: float, order=1) -> np.ndarray:
    return ndi.zoom(a.astype(np.float32), sp / to, order=order, mode='nearest', grid_mode=True)
