/* MRI FILM, chapter 7: which scan, when. The same slice of the brain with four diseases in seven
   weightings side by side (a stroke, multiple sclerosis, a tumour, a haemorrhage; T1, T2, FLAIR, DWI,
   ADC, T2*, T1 with gadolinium), and the weighting that answers each question picked out. */
import { backdrop } from './draw.js';

const PIX = { view: 'pixel' };
const SEQ = [['t1', 'T1'], ['t2', 'T2'], ['flair', 'FLAIR'], ['dwi', 'DWI'], ['adc', 'ADC'], ['t2s', 'T2*'], ['t1gd', '+GD']];
const DIS = [['stroke', 'STROKE', 3, 'yellow'], ['ms', 'MS', 2, 'cyan'], ['tumour', 'TUMOUR', 6, 'lime'], ['bleed', 'BLEED', 5, 'orange']];

export function which(api, S) {
  const { px } = api, H = S.H, P = S.P;
  function grid(t) {
    const W = px.W, Hh = px.H, wide = W > Hh * 1.2;
    // wide: diseases down, weightings across; tall: the other way round
    const rows = wide ? DIS.length : SEQ.length, cols = wide ? SEQ.length : DIS.length;
    const lab = wide ? 26 : 8, top = wide ? 12 : 24;
    const cell = Math.floor(Math.min((W - lab - 10 - (cols - 1) * 2) / cols, (Hh - top - 58 - (rows - 1) * 2) / rows));
    const x0 = Math.round((W - lab - (cell * cols + (cols - 1) * 2)) / 2) + lab, y0 = top;
    const boxes = [];
    for (let d = 0; d < DIS.length; d++) for (let s = 0; s < SEQ.length; s++) {
      const r = wide ? d : s, c = wide ? s : d;
      boxes.push({ d, s, b: [x0 + c * (cell + 2), y0 + r * (cell + 2), cell, cell] });
    }
    backdrop(px, boxes.map((o) => o.b));
    // which disease is being picked out now (after an overview)
    const k = t < 4 ? -1 : Math.min(DIS.length - 1, Math.floor((t - 4) / 4));
    for (const o of boxes) {
      const hit = k >= 0 && o.d === k, best = hit && o.s === DIS[k][2];
      H.image(`g${o.d}${o.s}`, P.tile('brain', `${DIS[o.d][0]}.${SEQ[o.s][0]}`), o.b, { a: k < 0 || hit ? 1 : 0.35, frame: best ? null : 'dkgrey' });
      if (best) api.mark(o.b, DIS[k][3], t);
    }
    // the labels
    for (let d = 0; d < DIS.length; d++) {
      const b = boxes.find((o) => o.d === d && o.s === 0).b, c = k === d ? DIS[d][3] : 'grey';
      if (wide) px.text(DIS[d][1], b[0] - 3, b[1] + cell / 2 - 2, c, 1, 1, 'right');
      else px.text(DIS[d][1], b[0] + cell / 2, b[1] - (d % 2 ? 14 : 7), c, 1, 1, 'center');     // staggered, where they are wider than a cell
    }
    for (let s = 0; s < SEQ.length; s++) {
      const b = boxes.find((o) => o.d === 0 && o.s === s).b, c = k >= 0 && DIS[k][2] === s ? DIS[k][3] : 'mid';
      if (wide) px.text(SEQ[s][1], b[0] + cell / 2, b[1] - 7, c, 1, 1, 'center');
      else px.text(SEQ[s][1], b[0] - 3, b[1] + cell / 2 - 2, c, 1, 1, 'right');
    }
  }
  const steps = [
    {
      title: 'Four brains, seven weightings', dur: 21, fadeOut: 1.2, ...PIX, scale: '10 cm', frame: grid,
      caption: [
        { from: 0.5, to: 4, text: 'One slice, four diseases, seven weightings. Each weighting answers a different question.' },
        { from: 4, to: 8, text: '<b>Stroke</b>: diffusion, within minutes of its start.' },
        { from: 8, to: 12, text: '<b>Multiple sclerosis</b>: FLAIR for the plaques, gadolinium for the active ones.' },
        { from: 12, to: 16, text: '<b>Tumour</b>: T1 after gadolinium shows its living edge; FLAIR the swelling round it.' },
        { from: 16, to: 21, text: '<b>Haemorrhage</b>: T2*, where blood is black.' },
      ],
    },
  ];
  return { title: 'Which scan, when', steps };
}
