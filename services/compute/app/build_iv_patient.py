"""
THE PATIENT OF THE IV ROOM: the MRI room's (build_mr_patient.py), less what the blanket covers.

    python -m app.build_iv_patient          (from services/compute, after build_mr_patient)

The IV room's blanket comes up to z = 486 mm (ivRoom.js: drape); nothing of the body below it is ever seen, and
the whole of it is most of what that room has to download. The triangles that reach above CUT are kept as they
are, in the same format: public/models/ivpatient/ivpatient.json and ivpatient.bin.gz.
"""
import gzip
import json
import os

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.normpath(os.path.join(HERE, '..', '..', '..', 'apps', 'web', 'public', 'models'))
CUT = 440.0      # mm: a hand's breadth under the blanket's edge


def main():
    src = os.path.join(MODELS, 'mrpatient', 'mrpatient')
    j = json.load(open(src + '.json'))
    raw = gzip.open(src + '.bin.gz', 'rb').read()
    o, parts, out = 0, [], []
    for p in j['parts']:
        v = np.frombuffer(raw, '<i2', p['verts'] * 3, o).reshape(-1, 3); o += p['verts'] * 6
        t = np.frombuffer(raw, '<u4', p['tris'] * 3, o).reshape(-1, 3); o += p['tris'] * 12
        c = None
        if p.get('tint'):
            c = np.frombuffer(raw, 'u1', p['verts'] * 4, o).reshape(-1, 4); o += p['verts'] * 4
        keep = t[(v[t, 2] * j['unit'] > CUT).any(axis=1)]
        if not len(keep):
            print(p['name'], 'left out'); continue
        used, at = np.unique(keep, return_inverse=True)
        out.append(v[used].astype('<i2').tobytes() + at.reshape(-1, 3).astype('<u4').tobytes() + (c[used].tobytes() if c is not None else b''))
        parts.append({**p, 'verts': int(len(used)), 'tris': int(len(keep))})
        print(p['name'], p['tris'], '->', len(keep), 'triangles')
    assert o == len(raw)
    dst = os.path.join(MODELS, 'ivpatient'); os.makedirs(dst, exist_ok=True)
    with open(os.path.join(dst, 'ivpatient.bin.gz'), 'wb') as fp:
        fp.write(gzip.compress(b''.join(out), 9, mtime=0))
    json.dump({**j, 'name': 'ivpatient', 'parts': parts}, open(os.path.join(dst, 'ivpatient.json'), 'w'), separators=(',', ':'))
    print('bytes', os.path.getsize(os.path.join(dst, 'ivpatient.bin.gz')))


if __name__ == '__main__':
    main()
