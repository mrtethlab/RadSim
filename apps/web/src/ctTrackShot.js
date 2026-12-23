/* The picture a bolus-tracked scan leaves behind: the localizer slice as it was when the scan was
   triggered, its regions on it, and beside it what each region measured up to then. All three
   interfaces save one (the two consoles with the exam, RadSim's in Image Storage). */
const S = 700, W = 1360, FONT = 'Arial, sans-serif';

// the axes of the graph: every sample and the threshold inside, in round steps
export function trackAxes({ curves, thr = [], fired = null }) {
  const pts = curves.flatMap((c) => c.pts), hu = [...pts.map((p) => p[1]), ...thr].filter(Number.isFinite), end = Math.max(10, fired || 0, ...pts.map((p) => p[0]));
  const lo0 = Math.min(0, ...hu), hi0 = Math.max(200, ...hu), dv = [20, 50, 100, 200, 500, 1000].find((d) => (hi0 - lo0) / d <= 8) || 2000, dt = [2, 5, 10, 20].find((d) => end / d <= 8) || 30;
  return { lo: Math.floor(lo0 / dv) * dv, hi: Math.ceil((hi0 + dv * 0.3) / dv) * dv, dv, t: Math.ceil((end + dt * 0.2) / dt) * dt, dt };
}

/* o = { img: the slice as reconstructed (bottom row first), N, muW, ww, wl,
         rois: [{ x, y (0..1 from the top left), r (0..1), square, col, name }],
         curves: [{ col, pts: [[s, HU], ...] }] in the order of the rois,
         thr: [HU], fired: s, how: 'Trigger' | 'Manual' | 'Peak', tl, tr, bl, br: lines of text } */
export function trackShot(o) {
  const cv = document.createElement('canvas'), g = cv.getContext('2d'); cv.width = W; cv.height = S; g.fillStyle = '#000'; g.fillRect(0, 0, W, S);
  // the slice
  const p = document.createElement('canvas'), q = p.getContext('2d'); p.width = p.height = o.N; const d = q.createImageData(o.N, o.N), lo = o.wl - o.ww / 2;
  for (let y = 0; y < o.N; y++) for (let x = 0; x < o.N; x++) { const hu = 1000 * (o.img[(o.N - 1 - y) * o.N + x] - o.muW) / o.muW, k = (y * o.N + x) * 4; d.data[k] = d.data[k + 1] = d.data[k + 2] = Number.isNaN(hu) ? 0 : 255 * (hu - lo) / o.ww; d.data[k + 3] = 255; }
  q.putImageData(d, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(p, 0, 0, S, S);
  const last = (i) => o.curves[i]?.pts.at(-1)?.[1];
  o.rois.forEach((r, i) => {
    const X = r.x * S, Y = r.y * S, R = r.r * S, v = last(i); g.strokeStyle = r.col; g.lineWidth = 3; g.beginPath(); if (r.square) g.rect(X - R, Y - R, 2 * R, 2 * R); else g.arc(X, Y, R, 0, 7); g.stroke();
    g.font = `bold 21px ${FONT}`; const t = `${r.name ? r.name + '  ' : ''}${v == null ? '' : Math.round(v) + ' HU'}`; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(t, X + R + 7, Y - R + 6); g.fillStyle = r.col; g.fillText(t, X + R + 7, Y - R + 6);
  });
  const lines = (L, x, y, right, up) => { g.font = `18px ${FONT}`; g.textAlign = right ? 'right' : 'left'; const T = (L || []).filter(Boolean); T.forEach((t, i) => { const yy = up ? y - (T.length - 1 - i) * 22 : y + i * 22; g.lineWidth = 3; g.strokeStyle = '#000'; g.strokeText(t, x, yy); g.fillStyle = '#eef0f6'; g.fillText(t, x, yy); }); g.textAlign = 'left'; };
  lines(o.tl, 10, 24); lines(o.tr, S - 10, 24, true); lines(o.bl, 10, S - 12, false, true); lines(o.br, S - 10, S - 12, true, true);
  // the graph
  const a = trackAxes(o), x0 = S + 76, x1 = W - 26, y0 = 58, y1 = S - 70, X = (t) => x0 + t / a.t * (x1 - x0), Y = (v) => y1 - (v - a.lo) / (a.hi - a.lo) * (y1 - y0), line = (P, dash = []) => { g.setLineDash(dash); g.beginPath(); P.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.stroke(); g.setLineDash([]); };
  g.fillStyle = '#0c0e13'; g.fillRect(S, 0, W - S, S); g.font = `18px ${FONT}`; g.lineWidth = 1;
  for (let v = a.lo; v <= a.hi; v += a.dv) { g.strokeStyle = '#2b303c'; line([[x0, Y(v)], [x1, Y(v)]]); g.fillStyle = '#c3c8d6'; g.textAlign = 'right'; g.fillText(v, x0 - 10, Y(v) + 6); }
  for (let t = 0; t <= a.t; t += a.dt) { g.strokeStyle = '#2b303c'; line([[X(t), y0], [X(t), y1]]); g.fillStyle = '#c3c8d6'; g.textAlign = 'center'; g.fillText(t, X(t), y1 + 24); }
  g.fillText('Time (s)', (x0 + x1) / 2, y1 + 52); g.textAlign = 'left'; g.fillText('HU', x0 - 60, y0 - 22);
  g.lineWidth = 2; g.strokeStyle = '#f4e7a8'; g.fillStyle = '#f4e7a8'; for (const v of new Set(o.thr || [])) { line([[x0, Y(v)], [x1, Y(v)]], [8, 6]); g.fillText(`Threshold ${v} HU`, x0 + 8, Y(v) - 8); }
  if (o.fired != null) { const t = `${o.how || 'Trigger'} ${o.fired.toFixed(1)} s`, w = g.measureText(t).width; g.strokeStyle = g.fillStyle = '#5ade7c'; line([[X(o.fired), y0], [X(o.fired), y1]], [5, 5]); g.fillText(t, Math.min(X(o.fired) - w / 2, x1 - w), y0 - 12); }
  for (const c of o.curves) { g.strokeStyle = g.fillStyle = c.col; g.lineWidth = 3; line(c.pts.map(([t, v]) => [X(t), Y(v)])); if (c.pts.length < 60) for (const [t, v] of c.pts) { g.beginPath(); g.arc(X(t), Y(v), 4.5, 0, 7); g.fill(); } }
  return cv;
}
