/* ============================================================================
   THE EXAM BROUGHT TO A POINT, for the tutorial (tutorial-content.js, MRI_STEPS).

   An MR exam is a chain: no step opens until the one before is done. A tutorial lets the learner
   skip a step or go back, so it needs a way to have the exam ready for whatever step is showing.

   bring(part)   does what was left undone before that part, in order, the right way, and shows the
                 step it belongs to. What the learner did is kept; what they skipped is done.
   practice()    the tutorial's patient: the same one every time, whose form has two yeses.
   ============================================================================ */
import { PRACTICE_SEED, POCKETS } from './core/mrSafety.js';
import { MAG } from './mriModel.js';

const zz = (ms) => new Promise((r) => setTimeout(r, ms));

export function makePractice(H) {
  // H: { X(), restart(seed), exam(), room(), ready(), go(stage), begin(), skip(), halt(), setView(v), align(step), close(), wake(), redraw() }
  const on = (o, keys) => keys.forEach((k) => { o[k] = true; });
  const scan = (id) => async () => {
    const X = H.X(), s = X.steps.find((q) => q.def.id === id); if (!s || s.status === 'done') return;
    if (X.run && X.run.s !== s) H.halt();
    if (!X.run) { if (!s.def.loc) tidy(s); X.cur = s; H.begin(); }
    H.skip(); for (let i = 0; i < 300 && H.X() === X && X.run && X.run.s === s; i++) await zz(100);
  };
  // a step's protocol and slices as they should be
  const tidy = (s) => { if (s.status !== 'todo') return; s.p = { ...s.p0 }; H.align(s); };

  /* The parts of the exam in order: [name, the step it is on, what doing it means]. */
  const PARTS = [
    ['ids', 'request', (X) => { X.ids = true; }],
    ['form', 'screen', (X) => { for (const f of X.pt.form) if (f.yes && !X.res[f.id]?.ok) H.act(`${f.id}:${f.yes.act[0]}`); }],
    ['sign', 'screen', (X) => { X.signed = true; }],
    ['dress', 'prep', (X) => { X.prep.gown = true; on(X.prep.pockets, POCKETS); }],
    ['told', 'prep', (X) => { on(X.prep, ['told', 'iv', 'breath']); }],
    ['gate', 'prep', (X) => { X.prep.forgot = false; X.prep.gate = 'ok'; }],
    ['way', 'prep', (X) => { X.prep.chair = X.prep.chair || 'mr'; }],
    ['coil', 'position', (X) => { const e = H.exam(), p = X.pos; if (!e.dir.includes(p.dir)) p.dir = e.dir[0]; if (p.coil !== e.coil) p.coil = e.coil; p.plug = true; }],
    ['comfort', 'position', (X) => { on(X.pos.on, ['plugs', 'phones', 'ball', 'pads', X.exam === 'knee' ? 'kneepads' : 'wedge', 'sheet', 'belt']); X.pos.arms = 'sides'; }],
    ['laser', 'landmark', (X) => { X.tab.jog = null; X.tab.y = MAG.YUP; if (!X.lm.set) X.laser = true; }],
    ['set', 'landmark', (X) => { if (X.lm.set && Math.abs(X.lm.err) < 60) return; const R = H.room(); if (R) X.tab.z = MAG.LASER - R.zOf(R.places[H.exam().landmark.body][2]); X.lm.err = 0; X.lm.set = true; X.laser = false; }],
    ['iso', 'landmark', (X) => { const g = X.tab.goal; X.tab.goal = null; if (!X.lm.iso) X.tab.z = g ? g.z : X.tab.z - MAG.LASER; X.lm.iso = true; X.doorGoal = 0; }],
    ['loc', 'console', scan('loc')],
    ['t2', 'console', scan('t2')],
    ['flair', 'console', scan('flair')],
    ['end', 'console', () => {}],
  ];
  const ORDER = ['request', 'screen', 'prep', 'position', 'landmark', 'console'];

  async function bring(name) {
    let X = H.X(); if (!X) return; const k = PARTS.findIndex((p) => p[0] === name), stage = PARTS[k][1]; H.close();
    // an exam that was ended, or a magnet that was quenched, is picked up again
    if (X.over) { X.over = false; X.why = ''; X.tab.goal = X.tab.goalY = null; X.tab.y = MAG.YUP; X.doorGoal = 0; const R = H.room(); if (R && X.pos.dir) X.tab.z = -R.zOf(R.places[H.exam().landmark.body][2]); if (!X.field) { X.field = true; H.wake(); } }
    if (ORDER.indexOf(X.stage) > ORDER.indexOf(stage)) { if (X.run) H.halt(); H.go(stage); return; }
    if (ORDER.indexOf(stage) >= 3) { await H.ready(); X = H.X(); if (!X) return; }
    for (const [, st, fill] of PARTS.slice(0, k)) {
      if (ORDER.indexOf(st) < ORDER.indexOf(X.stage)) continue;
      if (st !== X.stage) H.go(st);
      await fill(X); if (H.X() !== X) return;
    }
    if (X.stage !== stage) H.go(stage); H.redraw();
  }
  const is = () => { const X = H.X(); return X && X.pt.seed === PRACTICE_SEED && X.exam === 'brain' && !X.gd; };
  return { bring, tidy, practice() { if (!is()) H.restart(PRACTICE_SEED); } };
}
