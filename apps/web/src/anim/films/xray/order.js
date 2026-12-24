/* THE X-RAY FILM'S ORDER: its steps by title, a chapter to a subject. The files beside this one hold the
   steps by the sets they are drawn with; this says when each is shown. */
export const ORDER = [
  ['X-ray generation', ['The x-ray room', 'Inside the tube head', 'Filament current', 'The rotor spins up', 'kV: across the gap', 'The focal spot', 'Heat', 'Into the target',
    'Tungsten atoms: heat', 'Bremsstrahlung', 'Characteristic radiation', 'The spectrum and kVp', 'Out of the tube', 'Filtration', 'Collimation']],
  ['In the patient', ['Into the tissue', 'Photoelectric absorption', 'Compton scatter', 'Differential absorption', 'Barium', 'Double contrast']],
  ['mAs, kV and contrast', ['mA and time', 'A short time stops motion', 'kV and contrast', 'kV for the exam', 'Automatic exposure control', 'Choosing the chambers', 'The dose']],
  ['Scatter and the grid', ['Scatter', 'The grid', 'Grid ratio', 'Grid errors']],
  ['Sharpness and distortion', ['Divergence', 'Magnification', 'Penumbra', 'Elongation', 'Foreshortening', 'Angling for true length', 'Angling to clear overlap']],
  ['The detector', ['The flat-panel detector', 'Light, then charge', 'Indirect and direct', 'One pixel element', 'Read out row by row', 'Analog to digital']],
  ['The image', ['Into the image matrix', 'The histogram', 'Rescaling to the VOI', 'The exposure index', 'The look-up table', 'Brightness and contrast', 'On the monitor']],
  ['The exams', ['Two views', 'The chest', 'What the chest film finds', 'Erect, or lying down', 'PA, or AP', 'The abdomen', 'Reading a fracture', 'Checking the repair', 'Implants', 'Joints',
    'A child is not a small adult']],
];

// the steps, put in that order; a title missing, repeated or left over is a mistake in the film
export function arrange(steps, order = ORDER) {
  const by = new Map(); for (const s of steps) { if (by.has(s.title)) throw new Error(`two steps called ${s.title}`); by.set(s.title, s); }
  const chapters = order.map(([title, names]) => ({ title, steps: names.map((n) => { const s = by.get(n); if (!s) throw new Error(`no step called ${n}`); by.delete(n); return s; }) }));
  if (by.size) throw new Error(`steps left out: ${[...by.keys()].join(', ')}`);
  return chapters;
}
