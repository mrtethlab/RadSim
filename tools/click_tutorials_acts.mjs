/* What a learner does at each tutorial step that needs more than one press of what is lit
   (tools/click_tutorials.mjs). By tutorial, then by the step's title. P: the page's eyes and hand. */
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (P, ms) => P.met(ms);
// a middle press held down
const hold = async (P, sel, ms, o) => { const v = await P.reach(sel, o); if (!v.reach) throw new Error(`${sel} cannot be held: ${v.none ? 'not there' : v.by}`); await P.press(v.x, v.y); await pause(ms); await P.lift(v.x, v.y); await pause(150); };
// from one place in something to another, in parts of its size
const across = async (P, sel, a, b, o) => { const p = await P.look(sel, { ...o, fx: a[0], fy: a[1] }), q = await P.look(sel, { ...o, fx: b[0], fy: b[1] }); if (!p.reach) throw new Error(`${sel} cannot be dragged on: ${p.none ? 'not there' : p.by}`); await P.drag(p.x, p.y, q.x, q.y, o); await pause(200); };
const subject = (has) => async (P) => { await P.pick('#subjectSel', has); await P.until(() => !window.__radsimState.subjectLoading, 40000); await done(P, 6000); };
const ask = (root, what) => async (P) => { await P.click(`${root} [data-a="ask"]`); const v = await P.look(`${root} [data-a="${what}"]`); await P.tap(v.x, v.y); await pause(400); await done(P); await P.click(`${root} [data-a="ask"]`).catch(() => 0); };
const expose = async (P) => { if (await P.read(() => document.getElementById('fire').disabled)) await P.click('#rotor'); await P.until(() => !document.getElementById('fire').disabled, 8000); await hold(P, '#fire', 700); };
const scouts = (ready = 90000) => async (P) => { const zero = await P.look('#ctIsocentre'); if (!zero.none && !await P.read(() => window.__radsimState.ct.isocentred)) await P.click('#ctIsocentre'); if (await P.read(() => !document.getElementById('ctMoveScan').disabled)) { await P.click('#ctMoveScan'); await P.until(() => /ready to scan/i.test(document.getElementById('ctHint').textContent) && !document.getElementById('ctStart').disabled, 30000); await pause(400); } await P.click('#ctStart'); await done(P, ready); };
const pedal = (P, ms = 1500) => hold(P, '#flPedal', ms);
const dxScan = async (P) => { await P.until(() => !document.getElementById('dxScan').disabled, 20000); if (!await P.read(() => document.getElementById('dxSpeed').checked)) await P.click('#dxSpeed'); await P.click('#dxScan'); await done(P, 60000); };

/* The IV room is all drags on a picture: where a thing is on the screen is asked of the page (the round cues and
   hotspots over it, or a point of the skin), and the mouse, the wheel, the keys or the fingers do the rest. */
const RIGHT = { button: 'right', buttons: 2 }, LEFT = { button: 'left', buttons: 1 };
async function drag(P, from, by, { steps = 14, ms = 24, b = LEFT, also = null, held = false } = {}) {       // (held: the other finger is down already, and stays)
  if (!await P.read((x, y) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight, ...from)) throw new Error(`a drag from outside the window: ${from.map(Math.round)}`);
  const [x, y] = from, at = (k) => [x + by[0] * k, y + by[1] * k], pts = (q) => [...(also ? [{ ...also, id: 1 }] : []), ...(q ? [{ x: q[0], y: q[1], id: 2 }] : [])];
  const send = (type, q) => (P.phone ? P.cdp('Input.dispatchTouchEvent', { type, touchPoints: pts(q) }) : P.cdp('Input.dispatchMouseEvent', { type: { touchStart: 'mousePressed', touchMove: 'mouseMoved', touchEnd: 'mouseReleased' }[type], x: q?.[0] ?? at(1)[0], y: q?.[1] ?? at(1)[1], ...b, ...(type === 'touchEnd' ? { buttons: 0 } : {}), clickCount: 1 }));
  if (P.phone && also) { if (!held) await P.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(null) }); } else if (!P.phone) await P.move(x, y);
  await send('touchStart', at(0));
  for (let i = 1; i <= steps; i++) { await send('touchMove', at(i / steps)); await pause(ms); }
  if (P.phone && held) { const q = at(1); await P.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: q[0], y: q[1], id: 2 }] }); return pause(250); }          // (the finger named is the one lifted)
  await send('touchEnd', P.phone ? null : at(1)); if (P.phone && also) await P.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await pause(250);
}
const still = async (P) => { await pause(450); await P.until(() => { const v = window.radsimIV.view(); return v && v.u >= 1; }, 9000); await pause(200); };      // the camera has arrived
const hot = async (P, id) => { await still(P); const ok = await P.until((id) => { const e = document.querySelector(`#ivHot [data-hot="${id}"]`), q = e?.getBoundingClientRect(); return q ? [q.left + q.width / 2, q.top + q.height / 2] : null; }, 6000, id); if (!ok) throw new Error(`no ${id} on the picture`); return ok; };
const press = async (P, id) => { const q = await hot(P, id); await P.tap(...q); await pause(350); };
const tool = async (P, id) => { await P.click(`#ivTools [data-tool="${id}"]`); await pause(300); };
const skin = (P, a, l) => P.read((a, l) => { const q = window.radsimIV.screen(a, l); return [q.x, q.y]; }, a, l);
const pad = async (P, id, ms) => { const v = await P.look(`#ivTouch [data-t="${id}"]`); if (!v.reach) throw new Error(`${id} on the touch pad cannot be pressed: ${v.none ? 'not there' : v.by}`); await P.press(v.x, v.y); await pause(ms); await P.lift(v.x, v.y); await pause(120); };
const ivs = (P, f) => P.read(f);
const turn = async (P, key, id, while_, max = 60) => { for (let i = 0; i < max && await ivs(P, while_); i++) { if (P.phone) await pad(P, id, 60); else await P.key(key); await pause(40); } };
const middle = (P) => P.read(() => { const q = window.radsimIV.three().renderer.domElement.getBoundingClientRect(); return [q.left + q.width * 0.55, q.top + q.height * 0.5]; });
const pitch = async (P, to) => {                       // the needle's angle, to within a degree
  for (let i = 0; i < 30; i++) {
    const d = to - await ivs(P, () => window.radsimIV.attempt().needle.pitch); if (Math.abs(d) <= 1) return;
    if (P.phone) await pad(P, d > 0 ? 'up' : 'down', 60); else await drag(P, await middle(P), [0, -Math.max(-90, Math.min(90, d / 0.12))], { b: RIGHT, steps: 8 });
  }
};
const advance = async (P, until) => {                  // a little at a time, the skin held tight
  const hand = P.phone ? await P.look('#ivTouch [data-t="traction"]') : null;
  if (hand) await P.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hand.x, y: hand.y, id: 1 }] });
  if (!P.phone) await P.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
  await pause(500);
  for (let i = 0; i < 64 && !await ivs(P, until); i++) await drag(P, await middle(P), [0, -10], { steps: 5, ms: 30, also: hand && { x: hand.x, y: hand.y }, held: !!hand });
  if (hand) await P.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  if (!P.phone) await P.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
};
const roll = async (P, dy, id, until, max = 60) => { const q = await middle(P); for (let i = 0; i < max && !await ivs(P, until); i++) { if (P.phone) await pad(P, id, 300); else { await P.wheel(q[0], q[1], dy); } } };

export const ACTS = {
  iv: {
    'Set up the attempt': async (P) => { await P.click('#ivStart'); await P.until(() => !!window.radsimIV.attempt(), 20000); },
    'Before you touch the arm': async (P) => { for (const p of ['hygiene', 'gloves', 'patientId', 'order']) await P.click(`#ivStep [data-prep="${p}"]`); },
    Tourniquet: async (P) => { await tool(P, 'tourniquet'); await still(P); await P.tap(...await skin(P, 6, 0)); },
    'Find a vein': async (P) => {
      const b = await P.until(() => { const q = window.radsimIV.bestSite(); return q && [q.a, q.l]; }, 8000); await still(P); const [x, y] = await skin(P, ...b);
      if (P.phone) { await P.click('#ivTouch [data-t="feel"]'); await drag(P, [x + 30, y + 30], [-30, -30], { steps: 12, ms: 60 }); await P.shot('iv-feel'); await P.click('#ivTouch [data-t="feel"]'); } else {
        await P.move(x + 60, y + 40); await P.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70 }); await P.move(x, y, 20); await pause(500);
        const tips = await P.read(() => { const Q = window.radsimIV, R = Q.room(), T = Q.THREE(), c = Q.three().renderer.domElement.getBoundingClientRect(); return [0, 1].map((i) => { const v = R.right.end(i).getWorldPosition(new T.Vector3()).project(Q.three().cam); return [c.left + (v.x * 0.5 + 0.5) * c.width, c.top + (-v.y * 0.5 + 0.5) * c.height]; }); });
        const off = Math.hypot((tips[0][0] + tips[1][0]) / 2 - x, (tips[0][1] + tips[1][1]) / 2 - y); if (process.env.ALL) console.log(`  fingertips ${off.toFixed(0)} px from the cursor`, JSON.stringify({ x, y, tips }));
        await P.shot('iv-feel'); await P.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70 });
      }
      await pause(200); await P.tap(x, y);
    },
    'Clean the site': async (P) => {
      await tool(P, 'pad'); await drag(P, await hot(P, 'cueSwab'), [320, 0], { steps: 20 }); await drag(P, await hot(P, 'cuePad'), [0, 200], { steps: 16 }); await still(P);
      const m = await P.read(() => { const m = window.radsimIV.attempt().mark; return [m.a, m.l]; });
      for (let n = 0; n < 3 && await ivs(P, () => window.radsimIV.attempt().clean.dryFrom == null); n++) for (let l = -2.4; l <= 2.4; l += 0.8) { const p = await skin(P, m[0] - 2.4, m[1] + l), q = await skin(P, m[0] + 2.4, m[1] + l); if (await ivs(P, () => window.radsimIV.attempt().clean.dryFrom != null)) break; await drag(P, p, [q[0] - p[0], q[1] - p[1]], { steps: 18 }); }
      await done(P, 45000);
    },
    'Open the IV': async (P) => { await tool(P, 'catheter'); await drag(P, await hot(P, 'cueTab'), [300, -60], { steps: 20 }); await drag(P, await hot(P, 'cueKit'), [0, -200], { steps: 16 }); },
    'Break the seal': async (P) => { const q = await hot(P, 'cueKit'), px = await P.read(() => { const Q = window.radsimIV, R = Q.room(), T = Q.THREE(), c = Q.three().renderer.domElement.getBoundingClientRect(), f = (x) => new T.Vector3(x, 0, 0).applyMatrix4(R.hub.matrixWorld).project(Q.three().cam).x * 0.5 * c.width; return f(1) - f(0); }); await P.shot('iv-seal');
      const go = 0.22 * px; if (P.phone) { await drag(P, q, [go, 0], { steps: 10 }); await drag(P, q, [-go * 1.4, 0], { steps: 10 }); } else { await P.press(...q); await P.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: q[0] + go, y: q[1], ...LEFT }); await pause(300); for (let k = 0.8; k >= -0.6; k -= 0.2) { await P.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: q[0] + go * k, y: q[1], ...LEFT }); await pause(40); } await P.lift(...q); } },
    'Line up': async (P) => { await still(P); for (const [k, id, s] of [['q', 'left', 1], ['e', 'right', -1], ['q', 'left', 1]]) for (let i = 0; i < 60; i++) { const y = await ivs(P, () => window.radsimIV.attempt().needle.yaw); if (Math.abs(y) <= 1 || Math.sign(y) !== s) break; if (P.phone) await pad(P, id, 60); else await P.key(k); } },
    Insert: async (P) => { await still(P); await pitch(P, 22); await advance(P, () => window.radsimIV.attempt().flash.level > 0 || !!window.radsimIV.attempt().ended); await P.shot('iv-flash'); },
    'Lower the needle': async (P) => { await pitch(P, 11); await advance(P, () => window.radsimIV.attempt().done.has('flash') || !!window.radsimIV.attempt().ended); },
    'Thread the catheter': async (P) => { await still(P); await roll(P, -100, 'thread', () => window.radsimIV.attempt().cath.hubbed); },
    'Take the needle out': async (P) => { for (let i = 0; i < 8 && !await ivs(P, () => window.radsimIV.attempt().needle.shielded); i++) { await drag(P, await middle(P), [0, 110], { steps: 12 }); if (i === 1) await P.shot('iv-out'); } },
    'Into the sharps box': async (P) => {
      await pause(900); const q = await hot(P, 'cueSharps'), hole = await P.read(() => { const Q = window.radsimIV, T = Q.THREE(), c = Q.three().renderer.domElement.getBoundingClientRect(), v = Q.room().prep.sharps.group.localToWorld(new T.Vector3(0, 10.6, 0.3)).project(Q.three().cam); return [c.left + (v.x * 0.5 + 0.5) * c.width, c.top + (-v.y * 0.5 + 0.5) * c.height]; });
      await P.shot('iv-sharps'); await drag(P, q, [hole[0] - q[0], hole[1] - q[1]], { steps: 24 });
    },
    'Clamp, then tourniquet': async (P) => { await press(P, 'clamp'); await press(P, 'tq'); },
    Dressing: async (P) => { await tool(P, 'teggaderm'); await still(P); const m = await P.read(() => { const m = window.radsimIV.attempt().mark; return [m.a, m.l]; }); await P.tap(...await skin(P, ...m)); await pause(700); for (let i = 0; i < 4; i++) await press(P, 'edge' + i); },
    'Get the flush ready': async (P) => { await tool(P, 'syringe'); await drag(P, await hot(P, 'cueFlush'), [420, 0], { steps: 20 }); await drag(P, await hot(P, 'cueFlush'), [0, -200], { steps: 16 }); await drag(P, await hot(P, 'cueFlush'), [160, 0], { steps: 14 }); },
    'Put it on': async (P) => { await press(P, 'portcap'); await press(P, 'port'); await turn(P, 'e', 'right', () => !window.radsimIV.attempt().syringe.locked); await press(P, 'clamp'); },
    Flush: async (P) => { await still(P); await roll(P, 100, 'pull', () => window.radsimIV.attempt().syringe.checked); await P.shot('iv-blood'); await roll(P, -100, 'push', () => window.radsimIV.attempt().done.has('flush')); },
    'Clamp and cap': async (P) => { await press(P, 'clamp'); await turn(P, 'q', 'left', () => window.radsimIV.attempt().syringe.on); await tool(P, 'cap'); await press(P, 'port'); await turn(P, 'e', 'right', () => !window.radsimIV.attempt().cap.locked); },
  },
  xray: {
    'The room set-up': (P) => P.click('#roomSel [data-room="wall"]'),
    Subject: subject('Chest'),
    'Positioning the part': (P) => P.slide('#objRotY'),
    'Bend the joints': (P) => P.slide('#jointRows input[type=range]'),
    'Height and OID': (P) => P.slide('#objOffY'),
    'Protocol (APR)': async (P) => { await P.click('#protocolBtn'); await P.click('#protoPop button:not(.protopop-x)', { nth: 1 }); if (!await done(P)) await P.click('#protoPop button:not(.protopop-x)', { nth: 2 }); },
    'AEC chambers': (P) => P.click('#aecCellsBox button', { nth: 1 }),
    'SID and tube angle': (P) => P.click('.grp:has(#sidV) button', { nth: 1 }),
    Collimation: async (P) => { const v = await P.look('#collX'); await P.slide('#collX', Math.max(0, (+v.value - v.min) / (v.max - v.min) - 0.12)); },
    'Side marker': (P) => P.click('#mkSeg button', { has: 'R' }),
    'Detector size': async (P) => { await P.click('#detSizeSeg button', { has: '25' }); await P.click('#detOrientSeg button', { has: 'Landscape' }); },
    Expose: expose,
    'Patient dose: ESD and DAP': async (P) => { await P.slide('#collX', 0.08); await P.slide('#collZ', 0.1); await expose(P); },
    'Pasting: mark the top and bottom': async (P) => { const S = '#pastePanel input[type=range], .pp-slide input[type=range]'; await P.slide(S, 0.12); await P.click('#ppUpper'); await P.slide(S, 0.88); await P.click('#ppLower'); },
    'Pasting: take the images': async (P) => { await P.click('#ppConfirm'); await pause(300); await P.until(() => !document.getElementById('ppCC').disabled, 30000); if (await P.read(() => document.getElementById('fire').disabled)) await P.click('#rotor'); await P.until(() => !document.getElementById('fire').disabled, 8000); await hold(P, '#fire', 9000); },
    'Window and level': (P) => P.slide('#level'),
  },
  ct: {
    Subject: subject('Chest'),
    Protocol: async (P) => { await P.click('#ctProtocolBtn'); await P.click('#ctPop button', { nth: 2 }); },
    'Scout planning': async (P) => { await P.click('#ctScoutTable [data-act=ma]'); await pause(200); await P.write('80'); await P.key('Enter'); },
    'Zero the table': (P) => P.click('#ctIsocentre'),
    'Take the scouts': scouts(),
    'Physics simulation': (P) => P.click('#ctDetFeat input, #ctDetFeat button'),
    'Run the scan': scouts(),
    'Window presets': (P) => P.click('#ctWLPresets button', { nth: 2 }),
  },
  contrast: {
    'Contrast needs vessels': subject('Chest'),
    'Scouts first': scouts(),
    'The contrast injector': (P) => P.click('#ctrstTab'),
    Power: (P) => P.click('#ctrstOn'),
    'Programming the injection': async (P) => { await P.click('#ctrstBar > *'); await pause(300); await P.click('#kpadFields > *', { nth: 1 }).catch(() => 0); await P.click('#kpadKeys button', { has: '3' }); await P.click('#kpadOk'); },
    'Injection site': (P) => P.choose('#ctrstSite', 1),
    'The patient': (P) => P.slide('#ctrstHr'),
    'Timing the scan': async (P) => { await P.click('#ctScanGroups tr.sg-row:first-child td:last-child span'); await P.click('#ctPop button', { has: 'olus track' }); },
    'Try an injection': (P) => P.click('#ctrstGo'),
    'Run the study': async (P) => { await scouts(500)(P); await P.until(() => document.querySelector('#ctBtrk.show'), 30000); await pause(1500); await P.shot('contrast-track'); await P.click('#ctBtrk canvas'); await P.click('#ctBtrk button', { has: 'start tracking' }); await done(P, 120000); },
  },
  console: {
    'Ask what a button does': ask('.cc', 'nav:schedule'),
    'Choose the patient': async (P) => { await P.click('.cc .sr', { has: 'QUILL' }); await P.click('.cc [data-a="sact:select"]'); },
    'Choose the protocol': (P) => P.click('.cc [data-a="ptdone"]'),
    'Go to the scan room': (P) => P.click('.cc-desk [data-a="close"]'),
    Confirm: async (P) => { await P.click('.cc [data-a="confirm"]'); await pause(400); if (!await done(P, 2500)) await P.shot('console-confirm'); },
    'Next Series': (P) => P.click('.cc [data-a="next"]'),
    Start: async (P) => { await P.click('.cc-desk .ky button', { has: 'start' }); await done(P, 60000); },
    'Place the scan on the scouts': async (P) => { await P.click('.cc-dl .scanbox .h, .cc-dl .scanbox', { wait: 50 }).catch(() => 0); await across(P, '.cc-dl .scanbox', [0.5, 0.985], [0.5, 0.85]); },
    'The scan prescription': async (P) => { await P.click('.cc [data-a="cl:thk:0"]'); await P.click('.cc .mv .md button[data-a^="d.rot"]', { has: '0.4' }); await P.click('.cc .mv .mf button', { has: 'OK' }); },
    'Confirm the scan': (P) => P.click('.cc [data-a="confirm"]'),
    'Timing, recons and film': (P) => P.click('.cc [data-a="tab:recon"]'),
    'Auto Apps: automatic reformats': async (P) => {
      await P.click('.cc [data-a="cl:apps:all"]'); await P.click('.cc .mv button', { has: 'DirectMPR' }); await P.click('.cc .mv:last-of-type button', { has: 'OK' }); await P.click('.cc .mv:last-of-type button', { has: 'Start' });
      await P.click('.cc .mv:last-of-type button', { has: 'Unused' }); await P.click('.cc .mv:last-of-type .ls div', { has: '2MM AVG CORONAL' }); await P.click('.cc .mv:last-of-type button', { has: 'OK' }); await P.click('.cc .mv:last-of-type [data-a="d.t:auto:0"]'); await P.shot('console-mpr'); await P.click('.cc .mv:last-of-type button', { has: 'OK' });
    },
    'Move to Scan, then Start': async (P) => { await P.click('.cc-desk .ky button', { has: 'move' }); await P.until(() => { const b = [...document.querySelectorAll('.cc-desk .ky button')].find((b) => /start/i.test(b.textContent)); return b && !b.disabled; }, 30000); await pause(500); await P.click('.cc-desk .ky button', { has: 'start' }); await done(P, 90000); },
    'End the exam': async (P) => { await P.click('.cc [data-a="end"]'); await P.click('.cc .mv button', { has: 'COMP' }); },
  },
  console2: {
    'Ask what a button does': ask('.c2', 'appoint'),
    'Who is on the couch?': async (P) => { await P.click('.c2 [data-a="appoint"]'); await P.click('.c2 .mv tr', { has: 'QUILL' }).catch(() => 0); await P.click('.c2 .mv:last-of-type button', { has: 'OK' }); },
    'Choose the exam plan': async (P) => { await P.click('.c2 [data-a="region:Chest"]').catch(() => 0); await P.click('.c2 .slots .sl', { has: 'Chest C-' }); },
    'Blinking, then lit': async (P) => { const v = await P.look('.c2 [data-a="key:start"]'); await P.tap(v.x, v.y); for (let i = 0; i < 12 && !await done(P, 4000); i++) { const w = await P.look('.c2 [data-a="key:start"]'); if (w.reach && !w.disabled) await P.tap(w.x, w.y); } },
    Confirm: async (P) => { await P.click('.c2 [data-a="confirm"]'); await done(P, 2500); },
    'Place the scan': (P) => across(P, '.c2 [data-c="ap"]', [0.5, 0.2], [0.5, 0.3]),
    'Scan Details': async (P) => { await P.click('.c2 [data-a="ed:rot"]'); await pause(400); for (const t of ['0.35', '0.4', '0.6']) { if (await done(P, 300)) return; const v = await P.look('.c2 .mv button, .c2 .dd button, .c2 .pop button', { has: t }); if (v.reach) await P.tap(v.x, v.y); await pause(300); } },
    'One scan, several sets of images': (P) => P.click('.c2 [data-a="rtab:a2"]'),
    'Confirm the scan': async (P) => { await P.click('.c2 [data-a="confirm"]'); await P.click('.c2 .mv:last-of-type button', { has: 'OK' }); },
    'Move, then scan': async (P) => { for (let i = 0; i < 20 && !await done(P, 4000); i++) { const w = await P.look('.c2 [data-a="key:start"]'); if (w.reach && !w.disabled) await P.tap(w.x, w.y); } },
  },
  ecg: {
    'Turn it on and connect it': async (P) => { await P.click('#ecgOn'); await P.click('#ecgLink'); },
    'Place the four pads': async (P) => { for (const [lead, x, y] of [['RA', 0.34, 0.32], ['LA', 0.66, 0.32], ['RL', 0.29, 0.9], ['LL', 0.71, 0.9]]) { const a = await P.look(`#ecgTray [data-lead="${lead}"]`), b = await P.look('#ecgFig', { fx: x, fy: y }); if (!a.reach) throw new Error(`the ${lead} pad cannot be taken: ${a.by}`); await P.drag(a.x, a.y, b.x, b.y); await pause(200); } },
    'Check the impedance': async (P) => { for (let i = 0; i < 4 && !await done(P, 300); i++) { await P.click('#ecgTest'); await pause(2200); for (let k = 0; k < 4; k++) { const f = await P.look('.ecg-z [data-fresh]'); if (!f.none) await P.click('.ecg-z [data-fresh]'); } } },
  },
  barium: {
    'Load a model with a gut': subject('Chest / abdo'),
    'The barium panel': (P) => P.click('#giTab'),
    'Route and technique': (P) => P.click('#giGasSeg button', { has: 'Double' }),
    'Turn the patient to move the barium': (P) => (P.phone ? P.click('#roomSel [data-room="wall"]') : P.slide('#objRotY')),
    'The study clock': async (P) => { await P.click('#giGo'); await done(P, 40000); },
    'Take an image': expose,
  },
  editor: {
    'Starting a model': async (P) => { await P.choose('#edNewSize', 1); await P.click('#edNew'); },
    'The material palette': (P) => P.click('#edMats button, #edMats .edmat', { nth: 4 }),
    Saving: (P) => P.click('#edSaveSession'),
  },
  fluoro: {
    'A subject that moves': subject('Chest / abdo'),
    'The pedal': pedal,
    'Pulse rate': (P) => P.click('#flPpsSeg button:not(.on)'),
    'Intensifier or flat panel': (P) => P.click('#flFpd'),
    'The control panel': (P) => P.click('#flAutoBtn'),
    'Move the C-arm': (P) => P.slide('#flOrb'),
    'Take hold of it': async (P) => {                                      // feel over the machine for a grip, as the hand cursor tells
      const b = await P.read(() => { const q = document.getElementById('view').getBoundingClientRect(); return [q.left, q.top, q.width, q.height]; });
      for (let fy = 0.18; fy < 0.75; fy += 0.03) for (let fx = 0.08; fx < 0.92; fx += 0.03) { const x = b[0] + b[2] * fx, y = b[1] + b[3] * fy; await P.move(x, y); if (await P.read(() => /grab/.test(document.getElementById('view').style.cursor))) { await P.shot('fluoro-grip'); await P.drag(x, y, x + 60, y - 30); if (await done(P, 500)) return; } }
    },
    'Collimation and magnification': (P) => hold(P, '#flIrisClose', 500),
    'Turn and flip the image': (P) => hold(P, '#flRotCW', 300),
    'Save, workstation, mode': async (P) => { await P.click('#flWorkstation'); if (!await done(P, 600)) { await pedal(P); await P.click('#flWorkstation'); } },
    'Movement and breath hold': (P) => P.click('#flStill'),
    'DSA: show only the vessels': (P) => P.click('#flDsa'),
    'Steer a guidewire': async (P) => { await P.click('#flWireIn'); await hold(P, '#flWireFwd', 1500); },
    Cine: async (P) => { await P.click('#flRecSeg button:not(.on)'); await pedal(P, 2500); },
    'Your own dose': async (P) => { await P.click('#flTubeSeg button:not(.on)'); await pedal(P, 2500); },
    'Theatre: an ankle reduction': async (P) => { await P.click('#flAnkleStart'); await P.until(() => !document.getElementById('flAnkleCheck').disabled && !window.__radsimState.subjectLoading, 40000); await pause(800); await pedal(P, 1500); await P.click('#flAnkleCheck'); },
  },
  mammo: {
    Compression: (P) => P.slide('#mmComp', 0.02),
    'Target, filter and kV': (P) => P.click('#mmTfSeg button:not(.on)'),
    'AEC and exposure': async (P) => { await P.click('#mmExpose'); await done(P, 15000); },
    'Breast density': async (P) => { await P.click('#mmPhSeg button', { has: 'Breast d' }); await P.until(() => !window.__radsimState.subjectLoading, 30000); },
    'Read a case you have not seen': async (P) => { await P.click('#mmCaseSeg button', { has: 'A' }); await done(P, 20000); },
    'CC, MLO and magnification': (P) => P.click('#mmViewSeg [data-view="mlo"]'),
    Positioning: async (P) => { await P.click('#mmExpose'); await done(P, 20000); },
  },
  us: {
    'Turn and rock the probe': (P) => P.slide('#usRot', 0.95),
    Frequency: (P) => P.slide('#usFreq', 0.9),
    'Depth, focus and gain': (P) => P.slide('#usDepth', 0.95),
    TGC: async (P) => { for (let i = 0; i < 3; i++) await P.slide(`#usTgc${i}`, 0.9).catch(() => 0); await pause(700); await P.shot('us-tgc'); await P.click('.grp:has(#usTgc0) button').catch(() => 0); },
    'M-mode': async (P) => { await P.click('.grp:has(#usDispSeg) button', { has: 'seat the probe' }); await P.click('#usDispSeg button', { has: 'M-mode' }); },
    'Heart rate and breath hold': (P) => P.slide('#usHr', 0.9),
    'Colour Doppler': (P) => P.click('#usDop'),
    'Colour scale and aliasing': (P) => P.slide('#usPrf', 0.02),
    'Spectral Doppler: what the gate hears': (P) => P.click('#usDispSeg button', { has: 'PW' }),
  },
  dxa: {
    'Three ways in': (P) => P.click('#dxModal button', { has: 'Free scanning' }),
    'Run a scan': dxScan,
    'Adjust the zones': async (P) => {                                      // feel for a line as the eye would find it, then drag it
      const b = await P.read(() => { const q = document.getElementById('dxEdCur').getBoundingClientRect(); return [q.left, q.top, q.width, q.height]; });
      for (let k = 0.2; k < 0.85; k += 0.012) { const x = b[0] + b[2] * 0.5, y = b[1] + b[3] * k; await P.move(x, y); await pause(30); if (await P.read(() => !!window.__dxaEdit().E.hot)) { await P.drag(x, y, x, y + 14); return; } }
      throw new Error('no line found on the scan');
    },
    'Paint what counts': async (P) => { await P.click('#dxEdTools button', { has: 'Exclude' }); await P.click('#dxEdShape button', { has: 'Brush' }); await across(P, '#dxEdCur', [0.45, 0.45], [0.55, 0.5]); },
    'Draw round it': async (P) => { await P.click('#dxEdTools button', { has: 'Include' }); await P.click('#dxEdShape button', { has: 'Polygon' }); for (const [fx, fy] of [[0.42, 0.42], [0.58, 0.42], [0.58, 0.52], [0.42, 0.52], [0.42, 0.42]]) { const v = await P.look('#dxEdCur', { fx, fy }); await P.tap(v.x, v.y); await pause(200); } },
    'Match the last scan': (P) => P.click('#dxEdCopy'),
    'Leave a vertebra out': (P) => P.click('.dxed-lv', { has: 'L4' }),
    'Regenerate the report': (P) => P.click('[data-dx="regen"]'),
    'Metal reads as bone': async (P) => { await P.pick('#dxArt', 'Rods'); await dxScan(P); },
    'T-score and Z-score': (P) => P.slide('#dxAge'),
    'Bone loss': async (P) => { await P.slide('#dxLoss', 0.8); await P.settle(700); await dxScan(P); },     // (the skeleton is made again: a press during it is taken for a long one)
    'The foot brace': async (P) => { await P.slide('#dxLeg', 0.35); await dxScan(P); },
    'The forearm': async (P) => { await P.click('#dxRegionSeg button', { has: 'orearm' }); await dxScan(P); },
    'The exam': async (P) => { await P.click('#dxExam button', { has: 'Start a patient' }); await pause(500); await P.click('#dxModal button', { has: 'Generate a patient' }); },
  },
  mri: {
    'Field strength': (P) => P.click('#mrBody [data-act=b0]:not(.on)'),
    'The right patient': async (P) => { await P.click('#mrBody [data-act=ids]'); await P.click('#mrBody .mrnext'); },
    'The safety form': async (P) => { for (const [q, a] of [['YES', 'ray'], ['YES', 'off']]) { await P.click('#mrBody .mrq.yes:not(.ok) button[data-act=q]', { has: q }); const all = await P.read(() => [...document.querySelectorAll('#mrBody .mracts button')].map((b) => b.textContent)); const txt = await P.read(() => document.querySelector('#mrBody .mrq.yes:not(.ok)').textContent); await P.click('#mrBody .mracts button', { has: all.find((t) => (/eye|metal|steel/i.test(txt) ? /x-?ray/i : /off|remov/i).test(t)) || a }); await pause(300); } },
    'Weight, and both signatures': async (P) => { await P.click('#mrBody [data-act=sign]'); await P.click('#mrBody .mrnext'); },
    'Nothing metal comes along': async (P) => { await P.click('#mrBody [data-act=gown]'); for (let i = 0; i < 4; i++) await P.click('#mrBody [data-act=pocket]:not(.done)'); },
    'Tell them what is coming': (P) => P.click('#mrBody [data-act=told]'),
    'The metal detector': async (P) => { await P.click('#mrBody [data-act=gate]'); await pause(2500); const u = await P.look('#mrBody [data-act=unforget]'); if (!u.none) { await P.click('#mrBody [data-act=unforget]'); await P.click('#mrBody [data-act=gate]'); await pause(2500); } },
    'What may cross the door': async (P) => { await P.click('#mrBody [data-act=chair][data-v=walk]'); await P.click('#mrBody .mrnext'); },
    'Direction and coil': async (P) => { await P.click('#mrBody [data-act=dir][data-v=HFS]'); await P.click('#mrBody [data-act=coil][data-v=head]'); await P.click('#mrBody [data-act=plug]'); },
    'Ears, alarm ball and padding': async (P) => { for (const v of ['plugs', 'phones']) await P.click(`#mrBody [data-act=ear][data-v=${v}]`); await P.click('#mrBody [data-act=put][data-v=ball]'); await P.click('#mrBody [data-act=arms][data-v=sides]'); for (const v of ['pads', 'wedge']) await P.click(`#mrBody [data-act=put][data-v=${v}]`); await P.click('#mrBody .mrnext'); },
    'Table up, laser on': async (P) => { await hold(P, '#mrBody [data-jog=up]', 9000); await P.click('#mrBody [data-act=laser]'); },
    'The laser on the mark': async (P) => {
      const far = () => P.read(() => document.getElementById('mrLas').textContent), n = async () => { const t = await far(); return /mark/i.test(t) ? 0 : parseFloat(t.replace(/[^\d.]/g, '')); };
      const v = await P.reach('#mrBody [data-jog=in]'); await P.press(v.x, v.y); for (let i = 0; i < 300; i++) { const d = await n(); if (d <= 25) break; await pause(40); } await P.lift(v.x, v.y); await pause(300);
      for (let i = 0; i < 60; i++) { const a = await n(); if (a <= 1) break; await P.click('#mrBody [data-jog=in1]', { wait: 40 }); if (await n() > a) { await P.click('#mrBody [data-jog=out1]', { wait: 40 }); await P.click('#mrBody [data-jog=out1]', { wait: 40 }); } } await P.click('#mrBody [data-act=set]');
    },
    'To the centre, and shut the door': async (P) => { await P.click('#mrBody [data-act=iso]'); await P.until(() => { const d = document.querySelector('#mrBody [data-act=door]'); return d && !d.disabled; }, 30000); await P.click('#mrBody [data-act=door]'); await pause(1500); await P.click('#mrBody .mrnext'); },
    'Run the localizer': async (P) => { await P.click('#mrStart'); await pause(1200); await P.click('#mrSkip'); await done(P, 40000); },
    'Plan the slices': (P) => across(P, '#mrDesk .mrd-vp canvas', [0.5, 0.5], [0.5, 0.42]),
    'Let the scanner line it up': (P) => P.click('#mrDesk .mrd-align'),
    'Signal, detail and time': async (P) => { await P.click('#mrDesk .mrd-tabs button', { has: 'Routine' }); await P.click('#mrDesk [aria-label^="Slice thickness down"], #mrDesk [aria-label*="hickness down"]'); },
    'TR and TE make the contrast': async (P) => { await P.click('#mrDesk .mrd-tabs button', { has: 'Contrast' }); await P.type('#mrDesk .mrd-row:has([aria-label="TE down"]) input', '5'); await P.click('#mrDesk .mrd-warn .blk button'); },
    'What the patient hears': (P) => P.click('#mrListen button:not(.on)'),
    'Measure the T2': async (P) => { await P.click('#mrStart'); await pause(1200); await P.click('#mrSkip'); await done(P, 60000); },
    'Read the T2': async (P) => { const v = await P.look('#mrView .mrv-pane canvas'); await P.wheel(v.x, v.y, 120); await P.wheel(v.x, v.y, 120); },
    'The same slices again': (P) => P.pick('#mrDesk .mrd-copy select', 't2_tse_tra'),
    'Measure the FLAIR': async (P) => { await P.click('#mrStart'); await pause(1200); await P.click('#mrSkip'); await done(P, 60000); },
    'Side by side': (P) => P.click('#mrView [data-n="2"]'),
    'End the exam': (P) => P.click('#mrEnd'),
  },
};
