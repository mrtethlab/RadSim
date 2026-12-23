/* The blood flow, off the page's own thread: the solver for each change at the injector, and once a model
   the iodine's place in every voxel (core/hemo.js, core/contrastFlow.js). */
import { solveBolus } from './core/hemo.js';
import { buildSVolume } from './core/contrast.js';
import { buildFlowVolume, buildView, noteArrivals } from './core/contrastFlow.js';

let vessels = null;
self.onmessage = ({ data: m }) => {
  try {
    if (m.vessels) vessels = m.vessels;
    if (m.op === 'solve') { self.postMessage({ id: m.id, out: noteArrivals(solveBolus(vessels, m.params, { seconds: m.seconds })) }); return; }
    const flow = buildFlowVolume(m.mat, m.dims, m.spacing, buildSVolume(m.mat, m.arclen), vessels), view = buildView(m.mat, m.dims, m.spacing, flow.vol);
    self.postMessage({ id: m.id, out: { ...flow, view } }, [flow.vol.buffer, view.keys.buffer, view.counts.buffer, view.start.buffer, view.body.buffer]);
  } catch (e) { self.postMessage({ id: m.id, error: e.message }); }
};
