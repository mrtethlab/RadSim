// Loader for RadSim voxel phantoms (a chest built by services/compute/app/build_chest.py).
// A model folder holds:  <name>.model.json  (header + material legend),
//   <name>.mat.bin (raw uint8 material ids, x-fastest), and <name>.glb (display mesh).
// Loads the header + material volume; the mesh is loaded separately via loadModelFile.
import { VoxelPhantom } from '../core/voxelPhantom.js';

// a file read as it arrives, telling how far it has come (bytes: its size once unpacked, which the header knows)
async function readBytes(url, bytes, tell) {
  const r = await fetch(url);
  if (!tell || !r.ok || !r.body?.getReader) return new Uint8Array(await r.arrayBuffer());
  const rd = r.body.getReader(), parts = []; let n = 0, last = 0;
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    parts.push(value); n += value.length;
    if (n - last > bytes / 100) { last = n; tell(n / bytes); }
  }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const MM_PER_UNIT = 10;   // 1 world unit = 10 mm = 1 cm (matches app.js / ct.js)

// baseUrl: folder holding the model, e.g. "/models/chest". name: e.g. "chest".
// tell: called with how much of the volume has arrived, 0..1.
// skin: true for a model that is only to be looked at: its volume, by far the most of it, is not fetched.
export async function loadVoxelModel(baseUrl, name, tell = null, { skin = false } = {}) {
  const hdr = await (await fetch(`${baseUrl}/${name}.model.json`)).json();
  const [nx, ny, nz] = hdr.dims;
  const vs = hdr.spacing.map(s => s / MM_PER_UNIT);   // mm → world units (cm)
  // backend-only models (large, e.g. a 0.25 mm section that is 100s of MB) never load
  // the material volume into the browser: the Python GPU engine reads it from disk.
  // We still build a geometry-only phantom (extent/placement) for positioning.
  const backendOnly = !!hdr.backendOnly;
  let data = null;
  if (!backendOnly && !skin) {
    data = await readBytes(`${baseUrl}/${hdr.volume}`, nx * ny * nz, tell);
    if (data.length !== nx * ny * nz) throw new Error(`voxel volume size mismatch: ${data.length} vs ${nx * ny * nz}`);
  }
  return {
    header: hdr,
    dims: [nx, ny, nz],
    spacingMM: hdr.spacing,
    vs,                                   // cm/voxel per axis
    data,
    backendOnly,
    legend: hdr.materials,
    meshUrl: hdr.mesh ? `${baseUrl}/${hdr.mesh}` : null,
    // optional photo-textured display skin (build_hand_skin.py). Display ONLY — the
    // physics always uses the material volume, never this mesh.
    skinUrl: hdr.skinMesh ? `${baseUrl}/${hdr.skinMesh}` : null,
    // the bone-only display mesh (build_bone_mesh.py), fetched when the room is first asked for it
    boneUrl: hdr.boneMesh ? `${baseUrl}/${hdr.boneMesh}` : null,
    extentMM: [nx * hdr.spacing[0], ny * hdr.spacing[1], nz * hdr.spacing[2]],
    // Contrast: models built with build_vessels carry a vascular transport coordinate.
    // Loaded lazily — the expanded per-voxel form is as big as the material volume, so a
    // model that is never scanned with contrast should never pay for it.
    hasVessels: !!hdr.arclen,
    // timed from another model's solution (app/borrow_vessels.py): nothing here for the solver to run on
    vesselsFrom: hdr.vesselsFrom || null,
    // the vessels as lines (length and area along each), which the bolus is solved on (core/hemo.js)
    async loadVessels() {
      const from = hdr.vesselsFrom;
      if (!this._vessels) this._vessels = await (await fetch(from ? `${baseUrl}/../${from}/${from}.vessels.json` : `${baseUrl}/${name}.vessels.json`)).json();
      return this._vessels;
    },
    // GI: models built with build_gi carry a transport coordinate for the gut, and may ship
    // a solved barium timeline. Same lazy contract as the vascular pair above — a model that
    // is never given barium never pays for the expanded per-voxel form.
    hasGI: !!hdr.giarc,
    hasPresetBarium: !!hdr.barium,
    async loadPresetBarium() {
      if (!hdr.barium) return null;
      if (!this._barium) this._barium = await (await fetch(`${baseUrl}/${hdr.barium}`)).json();
      return this._barium;
    },
    // The GI segment geometry itself: per-segment volume, area profile and the bin centroids
    // the live solver rotates into the patient's pose to get an elevation profile.
    async loadGI() {
      if (!hdr.gi) return null;
      if (!this._gi) this._gi = await (await fetch(`${baseUrl}/${hdr.gi}`)).json();
      return this._gi;
    },
    async loadGIArc() {
      if (!hdr.giarc) return null;
      if (!this._giarc) {
        const buf = await (await fetch(`${baseUrl}/${hdr.giarc}`)).arrayBuffer();
        this._giarc = new Uint16Array(buf);
      }
      return this._giarc;
    },
    arclenUrl: hdr.arclen ? `${baseUrl}/${hdr.arclen}` : null,
    async loadArclen() {
      if (!hdr.arclen) return null;
      if (!this._arclen) {
        const buf = await (await fetch(`${baseUrl}/${hdr.arclen}`)).arrayBuffer();
        this._arclen = new Uint16Array(buf);
      }
      return this._arclen;
    },
    // build a VoxelPhantom centred at `center` (world cm) with optional axis flips.
    // With data=null it is geometry-only (extent/flip for placement; trace unused —
    // the backend does the ray-casting).
    // `posed` stands in for the material volume when the patient's limbs have been turned
    // (core/limbPose.js) — same grid, same legend, different anatomy
    // A posed volume may be { data, dims }: joint posing (core/jointPose.js) pads the grid
    // symmetrically where a bent limb reaches past the crop, so the centre is unchanged.
    makePhantom(center, flip, rot, posed = null) {
      const g = posed && posed.data ? posed : { data: posed || data, dims: [nx, ny, nz] };
      return new VoxelPhantom({ dims: g.dims, vs, data: g.data }, center, flip, rot);
    },
  };
}
