/* The patient on the couch, as the series says they lie: the picture on the console's Scout and Series
   screens. The gantry stands on the left, so head first puts the head on the left. With `act`, the feet
   and the space in front of the face are buttons: which end goes in first, and which way up they lie. */
let n = 0;
// the patient alone, head on the right; `u` gives the fill of each part: s skin, t trousers, g gown
export function patient(orient, pos, u) {
  const ff = orient === 'Feet First', side = /Decubitus/.test(pos), prone = pos === 'Prone', ink = 'stroke="#16181f" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"';
  const line = (d) => `<path d="${d}" fill="none" ${ink}/>`, part = (k, d) => `<path d="${d}" fill="${u(k)}" ${ink}/>`;
  // drawn with the head on the right, on a couch whose top is at y 149; turned over for head first
  const headUp = part('s', 'M329 124 L342 119 L347 138 L330 141 Z') + part('s', 'M341.5 120 C340 116 342.5 112.5 346 111.6 L346.6 109.2 L348.6 108.6 L349.4 103 L353.6 107.2 C358 105 362 104.8 365 106.6 C375 110 380 118 379 128 C378 139 369 144.5 360 143.5 C354 143 349 140 346 136 Z')
    + `<path d="M364 106 C376 109.5 380.6 118 379.6 128.4 C378 139.6 369 145.4 359 144.2 C353 143.4 349 140 346 136 C352 136 356 133 357 128 C359.6 126 362.4 124 362 119.6 C361.2 114.4 362 110 364 106 Z" fill="#0b0c10"/><path d="M355 125.4 C358.4 124.4 359.8 127 358.6 129.4 C357.6 131.4 355.2 131.4 354.6 129.6" fill="${u('s')}" ${ink} stroke-width="1"/><path d="M356.4 110.6 L359.6 111.4 M347.4 112.6 L350.4 113.6" stroke="#16181f" stroke-width="1.2" fill="none"/>`;
  const arm = part('s', 'M294 127 C270 130.4 240 133 214 136.4 L203 133 C200 132 198.6 134 200.4 135.6 L203.6 138.2 L193 139.6 C190.6 140.2 191 142.6 193.4 142.8 C200 145 208 146 215 145.4 C246 145.6 276 143.6 293.4 139.4 Z') + part('g', 'M323 122 C313 117.6 301 121.4 293.6 126 L292.8 140 C304 142 318 142.6 326 136 Z');
  const foot = 'M93 149 C91.4 137 89.8 124 88.6 113 C88.4 108.4 92.6 107.2 95 110.4 C98 115 99 122 101.4 128 L108 131.6 L108 149 Z';
  let body;
  if (side) {                                                 // on their side: the viewer sees their front or their back
    const face = ff === (pos === 'Left Decubitus');
    body = part('s', 'M104 124 L92 121 C86 121 85 127 89 129 L103 133 Z') + part('s', 'M104 138 L92 136 C86 136 85 143 89 145 L104 148 Z') + part('t', 'M103 123 C150 117 208 106 258 104 L258 149 L103 149 Z') + line('M103 135.6 C146 134 190 131.6 226 128.6')
      + part('s', 'M332 116 L345 119 L345 134 L332 137 Z') + part('g', 'M258 104 C280 106 300 101 318 99 C328 99.6 333 107 333 114 L334 139 C333 146 328 149 320 149 L258 149 Z') + part('s', 'M294 103 C268 104 244 105 219 108.6 L206 107 C201 107 201 111.4 205 112.6 L216 118 C244 119.6 270 118 294 115.6 Z') + part('g', 'M322 100 C313 97.6 302 99 293.6 102 L293.6 116.4 C304 118 316 117 325 112 Z')
      + `<ellipse cx="361" cy="126.6" rx="19" ry="15.4" fill="${face ? u('s') : '#0b0c10'}" ${ink}/>` + (face ? `<path d="M364 111.6 C376 112 381 119 380.6 127 C380.4 136 375 142 365 141.8 C370 136 370 117 364 111.6 Z" fill="#0b0c10"/><path d="M361 120.4 h.1 M361 132.8 h.1" stroke="#16181f" stroke-width="2.6" stroke-linecap="round"/><path d="M356 126.6 L352.6 125 M348.4 122.8 C347.2 125 347.2 128.4 348.4 130.4" fill="none" ${ink} stroke-width="1.2"/>` : '');
  } else if (prone) {
    body = part('s', 'M110 132 C102 132.4 96 137 90.4 142.4 C86.6 146 88.4 149 92 149 L110 149 Z') + part('t', 'M108 132 C138 124.6 164 130 190 124 C210 117.6 224 106.6 242 107.4 C249 108 254 111 258 113.4 L258 149 L108 149 Z') + line('M119 130 L119 149')
      + `<g transform="translate(0 251) scale(1 -1)">${headUp}</g>` + part('g', 'M258 113.4 C275 115.6 294 104 311 107.4 C324 110.6 330 118 332 126 L333 139 C329 146.6 321 149 312 149 L258 149 Z') + arm;
  } else {
    body = part('s', foot) + part('t', 'M106 131 C145 128 184 119.6 214 111 C232 106 245 103.4 258 103.4 L258 149 L106 149 Z') + line('M118 130 L118 149') + headUp
      + part('g', 'M258 103.4 C275 98.6 296 99.4 311 105.6 C323 110.6 329 117.6 331.6 128 L332 138 C328.6 146.4 322 149 312 149 L258 149 Z') + arm;
  }
  return body;
}
export function pict(orient, pos, w, h, act = null) {
  const id = 'cf' + (n = (n + 1) % 1000), ff = orient === 'Feet First', prone = pos === 'Prone', u = (k) => `url(#${id}${k})`, body = patient(orient, pos, u);
  const zone = (k, x, y, zw, zh, t) => `<g class="fz" data-a="${act}:${k}"><title>${t}</title><rect x="${ff ? x : 487 - x - zw}" y="${y}" width="${zw}" height="${zh}" rx="8"/></g>`;
  return `<svg width="${w}" height="${h}" viewBox="0 0 416 240" preserveAspectRatio="xMidYMid slice" style="display:block" role="img" aria-label="${pos}, ${orient}"><defs>
<linearGradient id="${id}b" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#b9c0d2"/><stop offset=".45" stop-color="#eef0f6"/><stop offset="1" stop-color="#c3c9da"/></linearGradient><linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8b92a8"/><stop offset="1" stop-color="#737b96"/></linearGradient>
<radialGradient id="${id}r" cx=".3" cy=".42" r=".75"><stop offset="0" stop-color="#fbfbfd"/><stop offset=".62" stop-color="#d7dae3"/><stop offset=".86" stop-color="#a9adbb"/><stop offset="1" stop-color="#777c8d"/></radialGradient><linearGradient id="${id}o" x1="0" y1="0" x2="1" y2=".1"><stop offset="0" stop-color="#4b4f5e"/><stop offset=".55" stop-color="#8f94a4"/><stop offset="1" stop-color="#d4d7e0"/></linearGradient>
<linearGradient id="${id}c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fdfdfe"/><stop offset=".5" stop-color="#dfe2ea"/><stop offset="1" stop-color="#8f94a5"/></linearGradient><linearGradient id="${id}p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8c91a3"/><stop offset=".4" stop-color="#e9ebf1"/><stop offset="1" stop-color="#a7acbb"/></linearGradient>
<linearGradient id="${id}t" gradientUnits="userSpaceOnUse" x1="0" y1="104" x2="0" y2="150"><stop offset="0" stop-color="#e4e6ec"/><stop offset=".35" stop-color="#aeb2be"/><stop offset="1" stop-color="#6d7281"/></linearGradient><linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="0" y1="99" x2="0" y2="150"><stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#d9dce4"/><stop offset="1" stop-color="#8d92a1"/></linearGradient><linearGradient id="${id}s" gradientUnits="userSpaceOnUse" x1="0" y1="103" x2="0" y2="150"><stop offset="0" stop-color="#fbfbfd"/><stop offset="1" stop-color="#b9bdc8"/></linearGradient>
<filter id="${id}z" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="5"/></filter></defs>
<rect width="416" height="240" fill="${u('b')}"/><rect y="206" width="416" height="34" fill="${u('f')}" opacity=".55"/><ellipse cx="226" cy="222" rx="150" ry="9" fill="#2b3048" opacity=".5" filter="${u('z')}"/>
<ellipse cx="6" cy="112" rx="92" ry="132" fill="${u('r')}"/><path d="M6 -20 C57 -20 98 39 98 112 C98 185 57 244 6 244" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2"/><ellipse cx="52" cy="112" rx="29" ry="66" fill="#eceef3"/><ellipse cx="49" cy="112" rx="24" ry="58" fill="${u('o')}"/><ellipse cx="44" cy="112" rx="15" ry="45" fill="#565b6c" opacity=".55" filter="${u('z')}"/>
<path d="M196 160 L276 160 C254 172 236 186 230 201 L310 203 Q318 204 318 211 Q318 218 309 218.6 L108 224 Q95 224 102 215 Z" fill="${u('p')}"/><path d="M196 160 L276 160 C254 172 236 186 230 201 L214 201 C214 188 206 172 196 160 Z" fill="#6f7588" opacity=".35"/>
<rect x="60" y="148.6" width="338" height="13.4" rx="6.4" fill="${u('c')}"/><path d="M66 161.4 H392" stroke="#5d6274" stroke-opacity=".5" stroke-width="1.4"/>
<g ${ff ? '' : 'transform="translate(487 0) scale(-1 1)"'}>${body}</g>${act ? zone('orient', 78, 92, 52, 70, 'Head First / Feet First') + zone('pos', 332, prone ? 92 : 52, 56, prone ? 110 : 96, 'Supine / Prone') : ''}</svg>`;
}
