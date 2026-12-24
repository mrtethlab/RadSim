// The Model Editor on the shipped models: every voxel has a material's colour, and the slice and
// the 3D preview show the patient the right way round whichever way up the volume is stored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ED_MATERIALS, editablePreset, slicePixels, voxelCentre } from '../src/editor.js';
import { BodyMaterials } from '../src/core/materials.js';

const at = (p) => new URL('../' + p, import.meta.url);
const PRESETS = [...readFileSync(at('index.html'), 'utf8').match(/<select id="edPreset"[\s\S]*?<\/select>/)[0]
  .matchAll(/<option value="(\w+)"/g)].map((m) => m[1]);
const header = (id) => JSON.parse(readFileSync(at(`public/models/${id}/${id}.model.json`), 'utf8'));
function load(id) {
  const h = header(id);
  const data = new Uint8Array(readFileSync(at(`public/models/${id}/${h.volume}`)));
  return editablePreset({ dims: h.dims, spacingMM: h.spacing, data }, id);
}
const idOf = (name) => BodyMaterials.idByName[name];

test('every preset the editor offers finds its header materials in the palette', () => {
  assert.ok(PRESETS.length >= 11, `presets read from the page: ${PRESETS}`);
  for (const id of PRESETS) for (const m of header(id).materials) {
    const e = ED_MATERIALS[m.id];
    assert.ok(e, `${id}: no material ${m.id} (${m.name})`);
    assert.deepEqual([e.id, e.name, e.color], [m.id, m.name, m.color], id);
  }
});

// chest is stored in the house axes, chest / abdo / pelvis rolled 180 from them
for (const id of ['chest', 'chestabdopelvis']) {
  const m = load(id), { nx, ny, nz, data } = m;
  const centroid = (mats) => {
    const s = [0, 0, 0]; let n = 0;
    for (let i = 0; i < data.length; i++) if (mats.includes(data[i])) {
      n++; s[0] += i % nx; s[1] += Math.floor(i / nx) % ny; s[2] += Math.floor(i / (nx * ny));
    }
    assert.ok(n > 100, `${id}: ${mats} in the model`);
    return s.map((v) => v / n);
  };

  test(`${id}: no voxel is painted as an unknown material`, () => {
    for (let z = 0; z < nz; z++) {
      const px = slicePixels(m, z);
      for (let o = 0; o < px.length; o += 4)
        if (px[o] === 255 && px[o + 1] === 0 && px[o + 2] === 255) assert.fail(`slice ${z}: id ${data[nx * ny * z + o / 4]}`);
    }
  });

  test(`${id}: the slice has the patient's right at the left and the front at the top`, () => {
    // the liver's and the spine's own pixels, found by colour in the picture
    const where = (name) => {
      const hex = ED_MATERIALS[idOf(name)].color, c = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
      let n = 0, col = 0, row = 0;
      for (let z = 0; z < nz; z++) {
        const px = slicePixels(m, z);
        for (let i = 0; i < nx * ny; i++) if (px[i * 4] === c[0] && px[i * 4 + 1] === c[1] && px[i * 4 + 2] === c[2]) { n++; col += i % nx; row += Math.floor(i / nx); }
      }
      return { col: col / n, row: row / n };
    };
    const liver = where('Liver'), spleen = where('Spleen'), heart = where('Heart / myocardium'), bone = where('Trabecular bone');
    assert.ok(liver.col < spleen.col - nx * 0.2, `liver ${liver.col}, spleen ${spleen.col}`);
    assert.ok(heart.row < bone.row - ny * 0.1, `heart ${heart.row}, spine ${bone.row}`);
  });

  test(`${id}: the 3D preview lies face up and is not the patient's mirror image`, () => {
    const p = (name) => voxelCentre(m, ...centroid([idOf(name)]), true);
    const liver = p('Liver'), spleen = p('Spleen'), heart = p('Heart / myocardium'), bone = p('Trabecular bone');
    assert.ok(heart[1] > bone[1] + 20, 'the heart above the spine');
    // superior is +z and anterior +y, so the patient's right is y x z = +x
    assert.ok(voxelCentre(m, 0, 0, nz - 1, true)[2] > 0);
    assert.ok(liver[0] > spleen[0] + 50, `liver ${liver[0]}, spleen ${spleen[0]}`);
  });
}
