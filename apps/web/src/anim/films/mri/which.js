/* MRI FILM, chapter 7: which scan, when. The same slice of the brain with four diseases in seven
   weightings side by side (a stroke, multiple sclerosis, a tumour, a haemorrhage; T1, T2, FLAIR, DWI,
   ADC, T2*, T1 with gadolinium), and the weighting that answers each question picked out; then the
   exams: what a request asks, and the set of sequences that answers it. */
import { backdrop } from './draw.js';
import { layout } from './hires.js';

const PIX = { view: 'pixel' };
const SEQ = [['t1', 'T1'], ['t2', 'T2'], ['flair', 'FLAIR'], ['dwi', 'DWI'], ['adc', 'ADC'], ['t2s', 'T2*'], ['t1gd', '+GD']];
const DIS = [['stroke', 'STROKE', 3, 'yellow'], ['ms', 'MS', 2, 'cyan'], ['tumour', 'TUMOUR', 6, 'lime'], ['bleed', 'BLEED', 5, 'orange']];

export function which(api, S) {
  const { px, span } = api, H = S.H, P = S.P;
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
  // the exams: a question, and its sequences
  const EX = [
    ['STROKE?', ['DWI', 'ADC', 'FLAIR', 'T2*', 'MRA'], 'yellow'],
    ['MS?', ['FLAIR', 'T2', 'T1', '+GD', '3D T1'], 'cyan'],
    ['TUMOUR?', ['T2', 'FLAIR', 'DWI', 'T1', '+GD 3D'], 'lime'],
    ['BACK PAIN?', ['SAG T1', 'SAG T2', 'STIR', 'AX T2'], 'orange'],
    ['KNEE INJURY?', ['PD FS X3 PLANES', 'T1'], 'pink'],
    ['LIVER LESION?', ['T2', 'DWI', 'IN/OPP', 'DYNAMIC +GD'], 'peach'],
    ['JAUNDICE?', ['MRCP', 'T2', 'T1'], 'blue'],
    ['HEART?', ['CINE', '+GD LATE'], 'red'],
  ];
  function exams(t) {
    backdrop(px);
    const W = px.W, Hh = px.H;
    if (W > Hh) {
      const lh = 15, y0 = Math.max(22, (Hh - 60 - EX.length * lh) / 2);
      EX.forEach(([q, seq, c], i) => {
        const a = span(t, 0.6 + i * 0.9, 1.4 + i * 0.9), y = y0 + i * lh;
        px.text(q, W / 2 - 8, y, c, a, 1, 'right'); px.text(seq.join('  '), W / 2 + 4, y, 'white', a);
      });
      api.keepOut([0, y0 - 4, W, EX.length * lh + 6]);
      return;
    }
    // a narrow screen: two pages of four, the sequences wrapped to its width
    const page = t < 7 ? 0 : 1, t0 = page * 7, max = Math.floor((W - 14) / 4);
    let y = 22;
    EX.slice(page * 4, page * 4 + 4).forEach(([q, seq, c], i) => {
      const a = span(t, t0 + 0.6 + i * 0.9, t0 + 1.4 + i * 0.9);
      px.text(q, 8, y, c, a); y += 8;
      let line = '';
      for (const w of seq) {
        if (line && (line + ' ' + w).length > max) { px.text(line, 12, y, 'white', a); y += 7; line = w; } else line = line ? line + ' ' + w : w;
      }
      px.text(line, 12, y, 'white', a); y += 13;
    });
    api.keepOut([0, 18, W, y - 18]);
  }
  const steps = [
    {
      title: 'Four brains, seven weightings', dur: 21, ...PIX, scale: '10 cm', frame: grid,
      caption: [
        { from: 0.5, to: 4, text: 'One slice, four diseases, seven weightings. Each weighting answers a different question.' },
        { from: 4, to: 8, text: '<b>Stroke</b>: diffusion, within minutes of its start.' },
        { from: 8, to: 12, text: '<b>Multiple sclerosis</b>: FLAIR for the plaques, gadolinium for the active ones.' },
        { from: 12, to: 16, text: '<b>Tumour</b>: T1 after gadolinium shows its living edge; FLAIR the swelling round it.' },
        { from: 16, to: 21, text: '<b>Haemorrhage</b>: T2*, where blood is black.' },
      ],
    },
    {
      title: 'The exam', dur: 14, ...PIX, scale: null, frame: exams, fadeOut: 1.2,
      caption: [
        { from: 0.5, to: 8, text: 'So an MRI exam is a set of sequences, chosen for the question on the request.' },
        { from: 8, to: 14, text: 'Each one a different way of asking the body\'s water how it lies, how it moves and what surrounds it.' },
      ],
    },
  ];
  return { title: 'Which scan, when', steps };
}
