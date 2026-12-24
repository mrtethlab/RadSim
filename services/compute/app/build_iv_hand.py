"""The gloved hand for the IV room and its film: the app's own hand scan, in a glove, jointed.

    python services/compute/app/build_iv_hand.py

In: apps/web/public/models/hand/hand_skin.glb (the skin the x-ray room shows) and
apps/web/src/data/joints.json (the joints measured on it: centres, bone directions, the way each
flexes). Out: apps/web/public/models/ivhand/ivhand.json + ivhand.bin.gz, read by src/ivHand.js.

Frame, cm, the scan's own rest frame: +z to the fingers, +y the back of the hand, +x the thumb's
side (a right hand). The skin is drawn again as a glove: a distance field 0.4 mm out from it, the
fine creases bridged as a glove bridges them, a looser cuff ending in a rolled edge above the wrist,
the bare forearm behind that. Each vertex carries:
  position   int16 x 3, 1/2500 cm
  bones      uint8 x 4 and weights uint8 x 4 (0 the palm, then mcp/pip/dip of the index, middle, ring
             and little fingers, then the thumb's cmc/mcp/ip)
  crease     how near a joint or the cuff it is (the glove wrinkles there), 0-255
  nail       the nail's plate felt through the glove, 0-255
  part       0 the glove, 1 the forearm's skin, 0-255
The poses (joint angles, degrees) are solved here too: the pads of the thumb and index finger a given
distance apart, facing each other.
"""
import gzip
import json
import os
import struct

import numpy as np
from scipy import ndimage as ndi
from scipy.optimize import minimize
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.normpath(os.path.join(HERE, "..", "..", "..", "apps", "web"))
OUT = os.path.join(WEB, "public", "models", "ivhand")
H = 0.165                     # the grid, cm
Z0, CUFF = -10.4, -8.3        # where the forearm is cut off; where the glove ends


def load_glb(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j, blob = json.loads(b[20:20 + n]), b[20 + n + 8:]

    def acc(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        t = {5125: np.uint32, 5126: np.float32, 5121: np.uint8}[a["componentType"]]
        k = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
        return np.frombuffer(blob, t, a["count"] * k, v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, k)

    p = j["meshes"][0]["primitives"][0]
    return acc(p["attributes"]["POSITION"]).astype(float), acc(p["indices"]).reshape(-1, 3).astype(int)


def normals(p, f):
    n = np.zeros_like(p)
    fn = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)

# ---------------------------------------------------------------- the skin, as a distance field
P, F = load_glb(os.path.join(WEB, "public", "models", "hand", "hand_skin.glb"))
P = P * [-0.1, -0.1, 0.1]
N = normals(P, F)
if np.mean(np.einsum("ij,ij->i", N, P - P.mean(0))) < 0:
    N = -N
lo = np.array([P[:, 0].min() - 0.8, P[:, 1].min() - 0.8, Z0 - 0.6])
hi = np.array([P[:, 0].max() + 0.8, P[:, 1].max() + 0.8, P[:, 2].max() + 0.8])
dims = np.ceil((hi - lo) / H).astype(int) + 1
gx = [lo[k] + H * np.arange(dims[k]) for k in range(3)]
Q = np.stack(np.meshgrid(*gx, indexing="ij"), -1).reshape(-1, 3)
tree = cKDTree(P)
d, i = tree.query(Q, k=8, workers=-1)
w = 1 / (d + 0.03) ** 2
sd = np.einsum("nk,nk->n", w, np.einsum("nkj,nkj->nk", Q[:, None] - P[i], N[i])) / w.sum(1)
sd = np.where(np.abs(sd) > 0.6, np.sign(sd) * d[:, 0], sd).reshape(dims)
# (deep inside, the nearest point can lie: whatever is walled off from the outside is inside)
out = ndi.label(sd > 0)[0]
sd = np.where(out == out[0, 0, 0], np.abs(sd), -np.abs(sd))
sd = ndi.gaussian_filter(sd, 0.55)
z = gx[2][None, None, :]
off = 0.04 + 0.10 * sm(-5.2, -7.6, z)
off = off + 0.12 * np.exp(-((z - CUFF) / 0.16) ** 2)
off = np.where(z < CUFF - 0.22, 0.0, off)
field = sd - ndi.gaussian_filter1d(np.broadcast_to(off, dims).copy(), 0.6, axis=2)
V, T, _, _ = marching_cubes(field, 0.0, spacing=(H, H, H))
V = V + lo
T = T[:, ::-1]                # (outward)

# the largest piece only
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
adj = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(V), len(V))).tocsr()
adj = ((adj + adj.T) > 0).astype(float)
lab = connected_components(adj, directed=False)[1]
keep = lab == np.bincount(lab).argmax()
new = np.cumsum(keep) - 1
T = new[T[keep[T].all(1)]]
V = V[keep]
adj = adj[keep][:, keep]
deg = np.asarray(adj.sum(1)).ravel()
lap = lambda x: (adj @ x) / deg[:, None] - x
for _ in range(10):           # (Taubin: smoothed without shrinking)
    V = V + 0.5 * lap(V)
    V = V - 0.52 * lap(V)
VN = normals(V, T)
if np.mean(np.einsum("ij,ij->i", VN, V - V.mean(0))) < 0:
    T = T[:, ::-1]
    VN = -VN

# ---------------------------------------------------------------- the joints
J = json.load(open(os.path.join(WEB, "src", "data", "joints.json"), encoding="utf8"))["hand"]
BONES = [f"{j}{n}" for n in (2, 3, 4, 5) for j in ("mcp", "pip", "dip")] + ["cmc1", "mcp1", "ip1"]


def axis(name):
    m = J[name]["motions"][-1]
    a = unit(m.get("from") or J[name]["distal"])
    return unit(np.cross(a, m["toward"]))


C = {b: np.array(J[b]["c"]) for b in BONES}
DI = {b: unit(J[b]["distal"]) for b in BONES}
AX = {b: axis(b) for b in BONES}


def seg_dist(p, a, b):
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * ab, axis=1)


W = np.zeros((len(V), 16))
chains = [[f"mcp{n}", f"pip{n}", f"dip{n}"] for n in (2, 3, 4, 5)]
tipL = [2.3, 2.6, 2.5, 2.2]
dist = np.stack([np.minimum.reduce([seg_dist(V, C[a], C[b]), seg_dist(V, C[b], C[c]), seg_dist(V, C[c], C[c] + DI[c] * L)])
                 for (a, b, c), L in zip(chains, tipL)], 1)
mem = np.exp(-(dist / 0.55) ** 2 + (dist.min(1, keepdims=True) / 0.55) ** 2)
mem /= mem.sum(1, keepdims=True)
# the thumb, by its nearness to the thumb's bones against the index finger's and the palm's
dth = np.minimum.reduce([seg_dist(V, C["cmc1"], C["mcp1"]), seg_dist(V, C["mcp1"], C["ip1"]), seg_dist(V, C["ip1"], C["ip1"] + DI["ip1"] * 2.4)])
base2 = C["mcp2"] + np.array([-0.9, 0.9, -5.4])
dpalm = np.minimum(seg_dist(V, base2, C["mcp2"]), seg_dist(V, C["mcp2"], C["pip2"]))
th = sm(0.40, 0.72, dpalm / (dpalm + dth + 1e-9)) * sm(-1.0, 1.4, (V - C["cmc1"]) @ DI["cmc1"])
for k, ch in enumerate(chains):
    a = [sm(-1.0, 1.0, (V - C[ch[0]]) @ DI[ch[0]]), sm(-0.85, 0.85, (V - C[ch[1]]) @ DI[ch[1]]), sm(-0.7, 0.7, (V - C[ch[2]]) @ DI[ch[2]])]
    m = mem[:, k] * (1 - th)
    W[:, 1 + 3 * k] = m * a[0] * (1 - a[1])
    W[:, 2 + 3 * k] = m * a[0] * a[1] * (1 - a[2])
    W[:, 3 + 3 * k] = m * a[0] * a[1] * a[2]
a = [th, th * sm(-0.9, 0.9, (V - C["mcp1"]) @ DI["mcp1"]), th * sm(-0.8, 0.8, (V - C["ip1"]) @ DI["ip1"])]
W[:, 13], W[:, 14], W[:, 15] = a[0] - a[1], a[1] - a[2], a[2]
W[:, 0] = np.maximum(0, 1 - W[:, 1:].sum(1))
for _ in range(8):
    W = W + 0.5 * lap(W)
W = np.clip(W, 0, None)
top = np.argsort(-W, 1)[:, :4]
wt = np.take_along_axis(W, top, 1)
wt /= wt.sum(1, keepdims=True)

# ---------------------------------------------------------------- creases, nails, the part
crease = np.zeros(len(V))
for b in BONES:
    q = V - C[b]
    s, r = q @ DI[b], np.linalg.norm(q - np.outer(q @ DI[b], DI[b]), axis=1)
    crease = np.maximum(crease, np.exp(-(s / 0.55) ** 2) * sm(2.0, 1.3, r))
crease = np.maximum(crease, 0.8 * sm(-3.4, -6.4, V[:, 2]) * (V[:, 2] > CUFF))
nail = np.zeros(len(V))
for b, hw, L0, L1 in (("dip2", 0.62, 0.95, 2.05), ("dip3", 0.64, 0.95, 2.2), ("dip4", 0.60, 0.9, 2.05), ("dip5", 0.52, 0.8, 1.75), ("ip1", 0.74, 1.0, 2.3)):
    up = -unit(np.array(J[b]["motions"][-1]["toward"]))
    side = np.cross(up, DI[b])
    q = V - C[b]
    s, x, y = q @ DI[b], q @ side, q @ up
    m = (1 - sm(0.72, 1.0, np.maximum(np.abs(x) / hw, np.abs(s - (L0 + L1) / 2) / ((L1 - L0) / 2)))) * sm(0.0, 0.25, y)
    nail = np.maximum(nail, m * (np.linalg.norm(q, axis=1) < 3.4))
part = sm(CUFF - 0.18, CUFF - 0.24, V[:, 2])

# ---------------------------------------------------------------- the pads, and the poses
tree2 = cKDTree(V)


def pad(b, along):
    """The pad's middle on the glove, and the way it faces, at rest."""
    down = unit(np.array(J[b]["motions"][-1]["toward"]))
    o = C[b] + DI[b] * along
    q = V - o
    r = np.linalg.norm(q - np.outer(q @ down, down), axis=1)
    k = np.argmax(np.where(r < 0.25, q @ down, -9))
    near = np.linalg.norm(V - V[k], axis=1) < 0.35
    return V[k], unit(VN[near].mean(0))


PADS = {"index": (3, *pad("dip2", 1.45)), "middle": (6, *pad("dip3", 1.5)), "ring": (9, *pad("dip4", 1.45)),
        "little": (12, *pad("dip5", 1.2)), "thumb": (15, *pad("ip1", 1.55))}


def rot(ax, deg):
    t, (x, y, zz) = np.radians(deg), ax
    K = np.array([[0, -zz, y], [zz, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(t) * K + (1 - np.cos(t)) * K @ K


def bones(ang):
    """ang: {bone: degrees, bone+'.s': spread}: each bone's (R, t) in the rest frame."""
    out = [(np.eye(3), np.zeros(3))] * 16
    for ch, base in [(c, 1 + 3 * k) for k, c in enumerate(chains)] + [(["cmc1", "mcp1", "ip1"], 13)]:
        R, t = np.eye(3), np.zeros(3)
        for k, b in enumerate(ch):
            r = rot(AX[b], ang.get(b, 0))
            if k == 0:
                r = rot(unit(np.cross(AX[b], DI[b])), ang.get(b + ".s", 0)) @ rot(DI[b], ang.get(b + ".r", 0)) @ r
            R, t = R @ r, R @ (C[b] - r @ C[b]) + t
            out[base + k] = (R, t)
    return out


def at(name, bn):
    k, p, n = PADS[name]
    R, t = bn[k]
    return R @ p + t, R @ n


def solve(gap, other=(), rest=None, seed=None, dipmax=30):
    keys = ["mcp2", "pip2", "dip2", "cmc1", "cmc1.s", "cmc1.r", "mcp1", "ip1"]
    lim = [(5, 80), (10, 80), (0, dipmax), (-5, 55), (-30, 45), (-60, 20), (-5, 45), (-5, 45)]
    x0 = np.array(seed or [45, 40, 15, 30, 10, -25, 15, 12], float)

    def cost(x):
        a = dict(zip(keys, x))
        bn = bones(a)
        (p, n), (q, m) = at("index", bn), at("thumb", bn)
        v = q - p
        c = 40 * (np.linalg.norm(v) - gap) ** 2 + 6 * (1 + n @ m) + 4 * (1 - n @ unit(v)) + 4 * (1 + m @ unit(v))
        return c + 1e-4 * np.sum((x - x0) ** 2)

    r = min((minimize(cost, x0 + s, method="L-BFGS-B", bounds=lim) for s in (0, 8, -8)), key=lambda r: r.fun)
    a = {k: round(float(v), 1) for k, v in zip(keys, r.x)}
    a.update(rest or {})
    bn = bones(a)
    (p, n), (q, m) = at("index", bn), at("thumb", bn)
    print("  pinch", gap, "cm: pads", round(float(np.linalg.norm(q - p)), 2), "cm apart, facing", round(float(n @ m), 2), a)
    return a


curl = lambda k, m, p, d_: {f"mcp{k}": m, f"pip{k}": p, f"dip{k}": d_}
tuck = {**curl(3, 58, 58, 22), **curl(4, 66, 66, 26), **curl(5, 66, 62, 24)}
fan = {**curl(3, 34, 34, 14), **curl(4, 28, 30, 14), **curl(5, 22, 26, 12)}
POSES = {
    "relaxed": {**curl(2, 14, 22, 10), **curl(3, 20, 28, 12), **curl(4, 24, 32, 14), **curl(5, 26, 32, 14), "cmc1": 10, "mcp1": 10, "ip1": 14},
    "flat": {**curl(2, 4, 8, 4), **curl(3, 4, 8, 4), **curl(4, 6, 10, 4), **curl(5, 6, 10, 4), "cmc1": 4, "mcp1": 4, "ip1": 4},
    "point": {**curl(2, 18, 22, 6), **curl(3, 62, 74, 30), **curl(4, 68, 78, 32), **curl(5, 68, 74, 30), "cmc1": 34, "mcp1": 28, "ip1": 34},
    "feel": {**curl(2, 34, 26, 4), **curl(3, 36, 30, 6), **curl(4, 50, 52, 22), **curl(5, 52, 52, 22), "cmc1": 16, "mcp1": 12, "ip1": 14},
    "thumb": {**curl(2, 30, 40, 18), **curl(3, 36, 46, 20), **curl(4, 40, 50, 22), **curl(5, 42, 48, 20), "cmc1": -4, "mcp1": 4, "ip1": 2},
    "grip": {**curl(2, 46, 46, 18), **curl(3, 50, 50, 20), **curl(4, 54, 54, 22), **curl(5, 56, 54, 22), "cmc1": 26, "mcp1": 16, "ip1": 12},
}
POSES["pinch"] = solve(0.25, rest=fan)
POSES["pinchWide"] = solve(0.9, rest=fan)
POSES["pinchOpen"] = solve(2.0, rest=fan)
POSES["hold"] = solve(1.0, rest=tuck)

# ---------------------------------------------------------------- written
os.makedirs(OUT, exist_ok=True)
S = 2500
assert np.abs(V * S).max() < 32767, "the grid is out of int16's reach"
u8 = lambda x: np.clip(np.round(x * 255), 0, 255).astype(np.uint8)
order = np.lexsort((V[:, 0].round(1), V[:, 1].round(1), V[:, 2].round(1)))      # (neighbours together: it packs better)
inv = np.empty(len(V), int)
inv[order] = np.arange(len(V))
T = inv[T]
qw = u8(wt)
qw[:, 0] += (255 - qw.sum(1, dtype=int)).astype(np.uint8)
q16 = np.round(V[order] * S).astype(np.int16)
dq = np.diff(q16, axis=0, prepend=np.zeros((1, 3), np.int16)).astype(np.int16)
chunks = [dq[:, 0].tobytes(), dq[:, 1].tobytes(), dq[:, 2].tobytes(),
          top[order].astype(np.uint8).T.tobytes(), qw[order].T.tobytes(), u8(crease)[order].tobytes(), u8(nail)[order].tobytes(), u8(part)[order].tobytes()]
T = T[np.argsort(T.min(1))]
ti = T.astype(np.int32).ravel()
chunks.append(np.diff(ti, prepend=0).astype(np.int32).astype("<i4").view(np.uint8).reshape(-1, 4)[:, :2].T.tobytes())
assert len(V) < 65536
raw = b"".join(chunks)
with open(os.path.join(OUT, "ivhand.bin.gz"), "wb") as fh:
    fh.write(gzip.compress(raw, 9, mtime=0))
meta = {"_about": "The gloved hand (build_iv_hand.py): vertices, triangles, joints and poses. cm, degrees.", "nv": len(V), "nt": len(T), "scale": S,
        "wrist": J["wrist"]["c"], "cuff": CUFF, "end": Z0,
        "bones": [{"name": "palm"}] + [{"name": b, "parent": 0 if b[:3] in ("mcp", "cmc") and b != "mcp1" else k, "c": [round(float(x), 3) for x in C[b]],
                                         "axis": [round(float(x), 4) for x in AX[b]], "along": [round(float(x), 4) for x in DI[b]]} for k, b in enumerate(BONES)],
        "pads": {k: {"bone": b, "p": [round(float(x), 3) for x in p], "n": [round(float(x), 3) for x in n]} for k, (b, p, n) in PADS.items()},
        "poses": POSES}
with open(os.path.join(OUT, "ivhand.json"), "w", newline="\n") as fh:
    json.dump(meta, fh, indent=1)
    fh.write("\n")
print(len(V), "vertices,", len(T), "triangles;", len(raw) // 1024, "KB,", os.path.getsize(os.path.join(OUT, "ivhand.bin.gz")) // 1024, "KB packed")
