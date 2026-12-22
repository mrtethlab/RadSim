/* FLUOROSCOPY FILM, chapter 6: what it is used for. The bowel with one contrast and with two; the
   bladder; the bile ducts; an artery opened with a balloon and a stent; the CT film's aneurysm
   relined; a broken shin nailed; what else is done under it; the skin's dose in a long procedure.
   The patient is the shipped trunk, the contrast ray-cast through its own organs
   (scripts/build-anim-fluoro.mjs). */
import { gallery, table } from '../../kit/gallery.js';

export function examsChapter(api, S) {
  const { px, span, clamp01, sfx } = api, T = (g, n) => S.pics.tile(g, n);

  // the skin of the back, and the dose each square of it has had (Gy): one angle, or shared among three
  const HOT = [[2, 'yellow'], [5, 'orange'], [10, 'red']];
  function skin(t) {
    px.fillAll('ink');
    const wide = px.W > px.H, w = 92, h = 74, k = span(t, 1, 11, api.ease.linear), total = 6 * k;
    const boxes = wide ? [[Math.round(px.W * 0.28 - w / 2), 26], [Math.round(px.W * 0.66 - w / 2), 26]] : [[Math.round(px.W / 2 - w / 2), 20], [Math.round(px.W / 2 - w / 2), 26 + h + 16]];
    boxes.forEach(([x, y], b) => {
      const F = b ? [[-20, -6], [0, 4], [20, -6]] : [[0, 0]], turn = Math.min(2, Math.floor(k * 3));
      px.rect(x, y, w, h, '#8a5a44'); px.frame(x - 1, y - 1, w + 2, h + 2, 'dkgrey');
      px.line(x + w / 2, y + 4, x + w / 2, y + h - 4, '#c89070', 0.6, 3);                       // the spine
      F.forEach(([dx, dy], i) => {
        const dose = b ? 2 * clamp01(k * 3 - i) : total;
        if (dose <= 0.02) return;
        const c = dose >= 5 ? 'red' : dose >= 2.05 ? 'orange' : 'yellow', cx = x + w / 2 + dx, cy = y + h / 2 + dy;
        px.rect(cx - 9, cy - 9, 18, 18, c, 0.25 + 0.6 * clamp01(dose / 6)); px.frame(cx - 9, cy - 9, 18, 18, c);
        px.text(dose.toFixed(1), cx, cy - 2, 'white', 1, 1, 'center');
        if (k < 1 && k > 0 && (!b || i === turn)) px.frame(cx - 11, cy - 11, 22, 22, 'white', Math.sin(t * 9) > 0 ? 0.9 : 0.2);
      });
      px.text(b ? 'THREE ANGLES' : 'ONE ANGLE', x + w / 2, y - 8, b ? 'lime' : 'orange', 1, 1, 'center');
      api.keepOut([x - 2, y - 10, w + 4, h + 12]);
    });
    const y = wide ? 112 : 26 + 2 * (h + 16) - 4;
    HOT.forEach(([g, c], i) => { const a = span(t, 11 + i, 11.6 + i), x = wide ? px.W / 2 - 128 : 8, yy = y + i * 8; px.rect(x, yy, 5, 5, c, a); px.text(`${g} Gy  ${['REDDENING IN HOURS', 'BURN IN WEEKS, FOLLOW UP', 'LASTING INJURY'][i]}`, x + 9, yy, 'white', a); });
    api.keepOut([0, y - 2, px.W, 26]);
  }

  const steps = [
    gallery(api, {
      title: 'The small bowel', dur: 13, scale: '10 cm', fadeIn: 0.4,
      pics: [{ src: T('bowel', 'small'), label: 'BARIUM FOLLOW-THROUGH' }],
      marks: [[1, 5, 0, [0.58, 0.18, 0.24, 0.22], 'cyan'], [5, 13, 0, [0.4, 0.42, 0.58, 0.5]]],
      caption: [
        { from: 0.5, to: 5, text: 'The swallow goes on. An hour or so after a cup of barium the stomach is emptying...' },
        { from: 5, to: 13, text: '...and the <b>small bowel</b> is outlined loop by loop, its folds like feathers, all six metres of it. A hold-up, a narrowing or a hole shows as it happens.' },
      ],
    }),
    gallery(api, {
      title: 'One contrast, or two', dur: 22, scale: '10 cm',
      pics: [{ src: T('bowel', 'colon'), label: 'BARIUM' }, { src: T('bowel', 'double'), label: 'BARIUM AND GAS', at: 5 }, { src: T('bowel', 'cancer'), label: 'A CANCER', at: 12 }],
      marks: [[6, 12, 1, [0.2, 0.26, 0.6, 0.24], 'cyan'], [12.6, 22, 2, [0.74, 0.7, 0.13, 0.24], 'orange']],
      caption: [
        { from: 0.4, to: 5, text: 'The colon filled from below: its shape and course, but a small growth drowns in so much white.' },
        { from: 5, to: 12, text: '<b>Double contrast</b>: most of the barium is drained and gas let in. What stays coats the lining, and the wall itself is drawn, every pouch and fold.' },
        { from: 12, to: 22, text: 'An <b>apple core</b>: a cancer has grown right round the bowel, its edges shouldered, its channel a ragged thread. Colonoscopy and CT now find most of these; the picture is still worth knowing.' },
      ],
    }),
    gallery(api, {
      title: 'The bladder', dur: 14, scale: '10 cm',
      pics: [{ src: T('bladder', 'full'), label: 'FILLED' }, { src: T('bladder', 'reflux'), label: 'REFLUX', c: 'orange', at: 5 }],
      marks: [[1, 5, 0, [0.33, 0.74, 0.34, 0.2], 'lime'], [6, 14, 1, [0.62, 0.16, 0.2, 0.64], 'orange']],
      caption: [
        { from: 0.4, to: 5, text: 'Iodine run into the bladder through a catheter, and screened as it fills and empties.' },
        { from: 5, to: 14, text: 'It should leave one way only. Here it runs back <b>up the ureter</b> to the kidney: reflux, a cause of kidney infections in children, whose study is a few pulses a second and seconds long.' },
      ],
    }),
    gallery(api, {
      title: 'The bile ducts', dur: 15, scale: '1 cm',
      pics: [{ src: T('ducts', 'stones'), label: 'ERCP' }],
      marks: [[1, 6, 0, [0.18, 0.16, 0.5, 0.3], 'lime'], [6, 15, 0, [0.46, 0.66, 0.16, 0.18], 'orange']],
      caption: [
        { from: 0.5, to: 6, text: 'An endoscope is passed down to where the bile duct opens into the gut, and contrast run up it: the whole <b>biliary tree</b>.' },
        { from: 6, to: 15, text: 'A stone is a <b>gap</b> in the contrast, with the duct swollen above it. MRI can show that too; this can also pull the stone out, there and then.' },
      ],
    }),
    gallery(api, {
      title: 'Opening an artery', dur: 24, scale: '1 cm',
      pics: [{ src: T('thigh', 'narrow'), label: 'NARROWED' }, { src: T('thigh', 'balloon'), label: 'BALLOON', at: 6 }, { src: T('thigh', 'stent'), label: 'STENT', at: 12 }, { src: T('thigh', 'open'), label: 'FLOW', at: 18, c: 'lime' }],
      marks: [[1, 6, 0, [0.4, 0.38, 0.2, 0.18], 'orange'], [6.5, 12, 1, [0.4, 0.36, 0.2, 0.26], 'cyan'], [12.5, 18, 2, [0.4, 0.32, 0.2, 0.34]], [18.5, 24, 3, [0.4, 0.3, 0.2, 0.36], 'lime']],
      caption: [
        { from: 0.4, to: 6, text: 'A thigh artery, subtracted: a <b>plaque</b> has all but closed it, and thin vessels have grown a way round. Pain at every hundred metres walked.' },
        { from: 6, to: 12, text: 'Over a wire threaded through it, a <b>balloon</b> filled with dilute contrast is blown up, its two marks either side of the narrowing.' },
        { from: 12, to: 18, text: 'If the wall springs back, a <b>stent</b>: a tube of metal mesh, opened in place and left there.' },
        { from: 18, to: 24, text: 'A last run proves it: full width, and the blood no longer needs the way round.' },
      ],
    }),
    gallery(api, {
      title: 'Relining the aorta', dur: 18, scale: '10 cm',
      pics: [{ src: T('vessels', 'aneurysm'), label: 'ANEURYSM', c: 'orange' }, { src: T('vessels', 'graft'), label: 'STENT GRAFT', c: 'lime', at: 7 }],
      marks: [[1, 7, 0, [0.2, 0.3, 0.38, 0.44], 'orange'], [8, 13, 1, [0.35, 0.26, 0.26, 0.5], 'cyan'], [13, 18, 1, [0.2, 0.3, 0.16, 0.44], 'white']],
      caption: [
        { from: 0.4, to: 7, text: 'The aneurysm from the CT film, 6 cm across. Once this meant opening the abdomen.' },
        { from: 7, to: 13, text: 'Now a folded <b>stent graft</b> goes up from each groin and is opened inside it, sealing in the healthy neck above and the iliac arteries below.' },
        { from: 13, to: 18, text: 'The sac round it no longer fills. Any contrast seen out there would be a leak. Note the kidneys’ arteries, just above the top edge: millimetres matter.' },
      ],
    }),
    gallery(api, {
      title: 'In the operating room', dur: 18, scale: '10 cm',
      pics: [{ src: T('nail', 'broken'), label: 'BROKEN', c: 'orange' }, { src: T('nail', 'straight'), label: 'STRAIGHT', at: 5 }, { src: T('nail', 'nailed'), label: 'NAILED', at: 10, c: 'lime' }],
      marks: [[1, 5, 0, [0.3, 0.55, 0.36, 0.18], 'orange'], [5.5, 10, 1, [0.3, 0.55, 0.36, 0.18]], [10.5, 18, 2, [0.24, 0.12, 0.34, 0.8], 'lime']],
      caption: [
        { from: 0.4, to: 5, text: 'A broken shin, from the side: the lower piece has slid back.' },
        { from: 5, to: 10, text: 'Pulled straight, and checked with the C-arm from the front and from the side...' },
        { from: 10, to: 18, text: '...then a long <b>nail</b> is driven down inside the bone, watched all the way, through a cut a few centimetres long. Single pulses are enough: nothing moves between them.' },
      ],
    }),
    table(api, {
      title: 'What is done under it', dur: 17, every: 1,
      rows: [['SWALLOWING?', ['EVERY TEXTURE, FILMED'], 'yellow'], ['A JOINT?', ['ARTHROGRAM', 'INJECTION'], 'cyan'], ['THE SPINE?', ['MYELOGRAM', 'NERVE BLOCK', 'CEMENT'], 'lime'], ['THE HEART?', ['CORONARIES', 'VALVES', 'PACEMAKER'], 'red'], ['A CLOT?', ['PULLED FROM THE BRAIN', 'FILTER'], 'orange'], ['A BLEED?', ['COILS', 'PARTICLES'], 'pink'], ['A TUMOUR?', ['BLOCK ITS ARTERY'], 'violet'], ['A LINE?', ['PICC', 'PORT', 'DIALYSIS'], 'blue'], ['PUS?', ['A DRAIN'], 'peach']],
      caption: [
        { from: 0.5, to: 9, text: 'Fluoroscopy began as a way to look. It has become the way to <b>treat</b>, through a hole the width of a pencil lead.', corner: true },
        { from: 9, to: 17, text: 'Whatever moves, or must be steered, is done while watching it.', corner: true },
      ],
    }),
    {
      title: 'The skin’s dose', minW: 175, dur: 18, view: 'pixel', frame: skin, fadeOut: 1.2,
      cues: [[11, () => sfx.blip(660)]],
      caption: [
        { from: 0.5, to: 11, text: 'A long procedure aims at one patch of skin for an hour. Turn the C by turns to <b>different angles</b>, and no single patch takes it all.', corner: true },
        { from: 11, to: 18, text: 'A burn appears days or weeks later, on the back, where no one thinks to look: past 5 Gy the patient is told, and followed up.', corner: true },
      ],
    },
  ];
  return { title: 'What it is used for', steps };
}
