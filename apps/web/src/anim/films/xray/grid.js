/* Where a grid's lead stops a photon. The grid: n upright strips, the left face of strip k at
   x0 + k * pitch, each w wide, from top down over h. The photon comes down through (x, y), moving tan
   across for each 1 down. Gives [x, y] where it meets the lead, or null if it gets through (or passes
   beside the grid). */
export function gridStop({ x0, pitch, w, n, top, h }, x, y, tan) {
  const X = x + tan * (top - y), end = x0 + (n - 1) * pitch + w;       // where it reaches the strips' tops
  if (X < x0 || X > end) return null;
  const k = Math.floor((X - x0) / pitch), into = X - x0 - k * pitch;
  if (into <= w) return [X, top];                                       // on the end of a strip
  if (!tan) return null;
  const across = tan > 0 ? pitch - into : into - w, down = across / Math.abs(tan);
  return down < h ? [X + Math.sign(tan) * across, top + down] : null;
}
