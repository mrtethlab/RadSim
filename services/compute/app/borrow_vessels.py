"""Give a model that has vessels but no heart another model's solved contrast timeline.

build_vessels needs the heart: every inlet is chosen by its distance from it, and the solver
needs the whole circulation. The head and neck model has the top of the arch and the great
vessels but stops above the heart, so it cannot be solved. What it needs is only WHEN the
bolus reaches each of its vessels, and the chest model has the same vessels, solved.

So each vessel here gets an arclength of its own (geodesic, from the end the blood enters by:
the lower end of an artery going up, the upper end of a vein coming down), normalised like
build_vessels does, and the header points at the donor's timeline. The scrap of aorta is all
arch, so it takes the arclength the donor's aorta has at the top of its arch.

The transit over the extra length of a longer vessel is not added: a carotid moves blood at
20-40 cm/s, so the 6 cm more than the donor holds is about a quarter of a second.

CLI:
  ./.venv/Scripts/python.exe -m app.borrow_vessels --models ../../apps/web/public/models --name headneck --donor chest
"""
from __future__ import annotations

import argparse
import json
import os

import numpy as np

from .build_model import AORTA, VESSELS
from .build_vessels import TO_HEART, geodesic_s, largest_component


def read(models, name):
    path = os.path.join(models, name, f'{name}.model.json')
    hdr = json.load(open(path))
    nx, ny, nz = hdr['dims']
    mat = np.fromfile(os.path.join(models, name, f'{name}.mat.bin'), dtype=np.uint8).reshape(nz, ny, nx)
    return path, hdr, mat


def arch_s(models, donor):
    """The donor aorta's normalised arclength at the top of its arch."""
    _, hdr, mat = read(models, donor)
    ids = np.array([v for v, _ in VESSELS])
    s = np.fromfile(os.path.join(models, donor, hdr['arclen']), dtype=np.uint16)
    vz = np.argwhere(np.isin(mat, ids))[:, 0]
    is_aorta = mat[np.isin(mat, ids)] == AORTA
    if len(s) != len(vz):
        raise SystemExit(f'{donor}: arclength file and volume are out of step')
    top = vz[is_aorta].max()
    return int(np.median(s[is_aorta & (vz >= top - 3)]))


def build(models, name, donor):
    path, hdr, mat = read(models, name)
    sx, sy, sz = (float(v) for v in hdr['spacing'])
    out = np.zeros(mat.shape, dtype=np.uint16)
    ids = [v for v, _ in VESSELS if (mat == v).any()]
    for vid in ids:
        mask = mat == vid
        if vid == AORTA:
            out[mask] = arch_s(models, donor)
            continue
        body, _ = largest_component(mask)
        z = np.argwhere(body)[:, 0]
        seed = np.zeros_like(body)
        end = z.max() if vid in TO_HEART else z.min()
        seed[end] = body[end]
        d, _ = geodesic_s(body, seed, (sz, sy, sx))
        out[body] = np.clip(d[body] / max(d[body].max(), 1e-6) * 65535, 0, 65535)
        print(f'  {vid:3d} {int(mask.sum()):6d} voxels, {d[body].max():.0f} mm')
    out[np.isin(mat, ids)].tofile(os.path.join(models, name, f'{name}.arclen.bin'))
    don = json.load(open(os.path.join(models, donor, f'{donor}.model.json')))
    hdr['arclen'] = f'{name}.arclen.bin'
    hdr['contrast'] = f"../{donor}/{don['contrast']}"
    hdr['contrastSites'] = {k: f'../{donor}/{v}' for k, v in don['contrastSites'].items()}
    hdr['vesselsFrom'] = donor
    with open(path, 'w', newline='\n') as f:
        json.dump(hdr, f, indent=2)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--models', required=True)
    ap.add_argument('--name', required=True)
    ap.add_argument('--donor', default='chest')
    a = ap.parse_args()
    build(a.models, a.name, a.donor)
