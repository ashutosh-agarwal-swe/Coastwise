// tabs sharing the one save slot, damaged and
// hostile save codes, the fallback gzip decoder, the crash rescue buttons, the keyboard map cursor, the start
// camera, notifications, the F3 tick counter, the demolish preview, the catchment overlay, the save-code button and
// the region repaint.
import { launch, GAME_URL, check, watchErrors, finish } from './lib/browser.mjs';
const b = await launch(), errs = [];
const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } });
await ctx.route('**/fonts.googleapis.com/**', r => r.abort());
const open = async (init) => { const p = await ctx.newPage(); watchErrors(p, errs); if (init) await p.addInitScript(init); await p.goto(GAME_URL); await p.waitForFunction(() => window.wakeline && window.wakeline.state); await p.evaluate(() => { const m = document.querySelector('#modal'); if (!m.hidden) { window.wakeline.ui.modal = null; m.hidden = true; } }); return p; };
const slot = p => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('wakeline-save-v2')).companyName; } catch { return null; } });

// ---- 1. two tabs: the tab that last started a company owns the save slot; the other stops autosaving
const A = await open(() => { if (!sessionStorage.getItem('x')) { localStorage.clear(); sessionStorage.setItem('x', '1'); sessionStorage.setItem('wakeline-new-seed', '5'); } });
await A.evaluate(() => { window.wakeline.state.companyName = 'Old Tab Co'; window.wakeline.autosave(); });
const B = await open();
await B.evaluate(() => { const W = window.wakeline, s = W.Sim.create(9); s.companyName = 'New company'; W.start(s); });
check(await slot(B) === 'New company', 'the second tab starts a new company and saves it');
// the first tab crosses a month boundary
const wrote = await A.evaluate(() => { const W = window.wakeline, s = W.state; const m = s.month; while (s.month === m) W.Sim.tick(s); return W.autosave(); });
await A.waitForTimeout(200);
check(!wrote && await slot(A) === 'New company', 'the first tab, still running its older company, does not save over the newer one');
check(await A.evaluate(() => !!document.querySelector('#slotnote') && /stopped autosaving/.test(document.querySelector('#slotnote').textContent)), 'it says it has stopped autosaving, and offers a save file or to save there instead');
await A.click('#slottake');
const told = await B.waitForFunction(() => !!document.querySelector('#slotnote'), null, { timeout: 5000 }).then(() => true, () => false);
check(await slot(A) === 'Old Tab Co' && told, 'choosing "Save this one here" saves that company, and the other tab is told at once');
await A.close();

// ---- 4 and 5. damaged and hostile save codes; 33. a compressed code without DecompressionStream
const p = B;
await p.evaluate(() => { window.wakeline.ui.paused = true; });
const before = await p.evaluate(() => ({ name: window.wakeline.state.companyName, money: window.wakeline.state.money })), slotBefore = await slot(p);
const damagedLoad = await p.evaluate(async () => {
  const W = window.wakeline, o = JSON.parse(W.Sim.serialize(W.state)); delete o.money;
  try { await W.readCode(JSON.stringify(o)); return 'loaded'; } catch (e) { return e.message; }
});
check(/damaged \(cash is missing/.test(damagedLoad), 'a save code with its cash missing is refused with the reason: ' + damagedLoad);
await p.evaluate(() => { const m = window.wakeline; m.openPanel('menu'); });
await p.fill('#code', await p.evaluate(() => { const W = window.wakeline, o = JSON.parse(W.Sim.serialize(W.state)); delete o.money; return JSON.stringify(o); }));
await p.click('#ld'); await p.waitForTimeout(400);
const why = await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(e => e.textContent).join(' / '));
check(/damaged \(cash is missing/.test(why), 'loading it from the Company panel says why it was refused: ' + why.slice(0, 120));
const afterBad = await p.evaluate(() => ({ name: window.wakeline.state.companyName, money: window.wakeline.state.money }));
await p.evaluate(() => { window.wakeline.ui.paused = false; });
check(afterBad.name === before.name && afterBad.money === before.money && await slot(p) === slotBefore, 'loading it from the Company panel leaves the open company and its autosave as they were');
const hostile = await p.evaluate(async () => {
  const W = window.wakeline, s = W.Sim.create(3), g = s.suggest; s.money = 1e7;
  W.Sim.build(s, 'depot', g.yx, g.yy); const a = W.Sim.build(s, 'paxterm', g.ax, g.ay).term, b = W.Sim.build(s, 'paxterm', g.bx, g.by).term;
  const r = W.Sim.createRoute(s, [a.id, b.id], g.ship).route; W.Sim.buyShip(s, r.id);
  const o = JSON.parse(W.Sim.serialize(s)); o.routes[0].color = 'red;"><img id=pwn1 src=x>'; o.routes[0].name = '<img id=pwn2 src=x>Ferry'; o.companyName = '<img id=pwn3 src=x>Co';
  W.start(await W.readCode(JSON.stringify(o)));
  for (const pn of ['routes', 'fleet', 'menu', 'finance', 'board']) { W.openPanel(pn); await new Promise(r => requestAnimationFrame(r)); }
  return { injected: !!document.querySelector('#pwn1, #pwn2, #pwn3'), color: W.state.routes[0].color };
});
check(!hostile.injected && /^#[0-9a-f]{6}$/i.test(hostile.color), 'a save with markup in its route colour and names opens without adding anything to the page (colour now ' + hostile.color + ')');
const fallback = await p.evaluate(async () => {
  const W = window.wakeline, code = await W.makeCode(), keep = window.DecompressionStream;
  window.DecompressionStream = undefined;
  try { const st = await W.readCode(code); return { kind: code.slice(0, 3), ok: st.companyName === W.state.companyName && st.money === W.state.money }; }
  catch (e) { return { kind: code.slice(0, 3), err: e.message }; } finally { window.DecompressionStream = keep; }
});
check(fallback.kind === 'W1:' && fallback.ok, 'a compressed save code opens in a browser without DecompressionStream: ' + JSON.stringify(fallback));

// ---- 9. a new company opens on land the player can build on
const cam = await p.evaluate(() => { const out = []; for (const seed of [1, 2, 4, 8, 11, 99]) { const W = window.wakeline; W.start(W.Sim.create(seed)); out.push(W.Sim.owns(W.state, Math.floor(W.R.cam.x), Math.floor(W.R.cam.z))); } return out; });
check(cam.every(Boolean), 'on seeds 1, 2, 4, 8, 11 and 99 a new company opens looking at its own home coast: ' + JSON.stringify(cam));

// ---- 10. the keyboard map cursor: Tab to the map, arrows to the site, Enter to build
await p.evaluate(() => { const W = window.wakeline; W.start(W.Sim.create(5)); const g = W.state.suggest; W.R.cam.x = g.ax + 3.5; W.R.cam.z = g.ay - 2.5; W.R.cam.yaw = 0; W.R.cam.dist = 40; W.setTool({ kind: 'build', arg: 'paxterm' }); document.activeElement && document.activeElement.blur(); });
let onMap = false; for (let k = 0; k < 80 && !onMap; k++) { await p.keyboard.press('Tab'); onMap = await p.evaluate(() => document.activeElement && document.activeElement.id === 'gl'); }
check(onMap, 'the map can be reached with Tab');
const startAt = await p.evaluate(() => window.wakeline.ui.hover && [window.wakeline.ui.hover.x, window.wakeline.ui.hover.y]);
const goal = await p.evaluate(() => [window.wakeline.state.suggest.ax, window.wakeline.state.suggest.ay]);
for (let k = 0; k < Math.abs(goal[0] - startAt[0]); k++) await p.keyboard.press(goal[0] > startAt[0] ? 'ArrowRight' : 'ArrowLeft');
for (let k = 0; k < Math.abs(goal[1] - startAt[1]); k++) await p.keyboard.press(goal[1] > startAt[1] ? 'ArrowDown' : 'ArrowUp');
const at = await p.evaluate(() => [window.wakeline.ui.hover.x, window.wakeline.ui.hover.y]);
await p.keyboard.press('Enter'); await p.waitForTimeout(200);
const built = await p.evaluate(g => window.wakeline.state.terms.some(t => t.type === 'paxterm' && !t.builtin && t.x === g[0] && t.y === g[1]), goal);
check(at[0] === goal[0] && at[1] === goal[1] && built, `the arrow keys move the tile cursor to the suggested site (${at}) and Enter builds the terminal there`);
// clicking the map focuses it too, but then Enter still finishes a route and the arrows still pan
await p.evaluate(() => { const W = window.wakeline; W.setTool({ kind: 'inspect' }); });
await p.mouse.click(683, 300);
const panned = await p.evaluate(async () => { const c = window.wakeline.R.cam, x = c.x, z = c.z; window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); await new Promise(r => setTimeout(r, 300)); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true })); return Math.hypot(c.x - x, c.z - z) > 0.5; });
check(panned, 'after a mouse click on the map, the arrow keys still pan the camera');

// ---- 16. the demolish preview gives the game's own reason
const demo = await p.evaluate(() => { const W = window.wakeline, s = W.state, S = W.Sim, g = s.suggest; s.money = 1e7;
  const b2 = S.build(s, 'paxterm', g.bx, g.by).term; S.build(s, 'depot', g.yx, g.yy); const a = s.terms.find(t => t.type === 'paxterm' && !t.builtin && t !== b2);
  S.createRoute(s, [a.id, b2.id], g.ship); W.setTool({ kind: 'demolish' }); W.ui.hover = null;
  return [a.x, a.y]; });
await p.evaluate(([x, y]) => { const W = window.wakeline; W.R.cam.x = x; W.R.cam.z = y; }, demo);
await p.waitForTimeout(200);
const dsp = await p.evaluate(([x, y]) => { const W = window.wakeline, m = W.R; for (let sy = 100; sy < 700; sy += 3) for (let sx = 0; sx < 1366; sx += 3) { const t = m.pick(W.state, sx, sy); if (t && t.x === x && t.y === y) return [sx, sy]; } return null; }, demo);
if (dsp) await p.mouse.move(...dsp);
await p.waitForTimeout(150);
const preview = await p.evaluate(() => document.querySelector('#status').textContent);
check(dsp && /Remove it from its routes first/.test(preview) && !/25% refund/.test(preview), 'pointing at a terminal on a route with Demolish says why it cannot go, not that it would be refunded: ' + preview.slice(0, 80));
await p.evaluate(() => window.wakeline.setTool({ kind: 'inspect' }));

// ---- 17. the catchment overlay follows new terminals, even while paused
const catchOk = await p.evaluate(async () => { const W = window.wakeline, s = W.state, S = W.Sim; W.ui.paused = true; W.setOverlay('catchment');
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const before = W.ui.catchSig;
  const t = s.towns.find(q => S.owns(s, q.x, q.y) && !s.terms.some(u => Math.hypot(u.x - q.x, u.y - q.y) < 8)); let made = null;
  for (let dy = -4; dy <= 4 && !made; dy++) for (let dx = -4; dx <= 4 && !made; dx++) if (!S.placeCheck(s, 'paxterm', t.x + dx, t.y + dy)) made = S.build(s, 'paxterm', t.x + dx, t.y + dy).term;
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const after = W.ui.catchSig; W.setOverlay(null); W.ui.paused = false; return made && before !== after && after.split(',').includes(String(made.id)); });
check(catchOk, 'the catchment overlay redraws when a terminal is built, while the game is paused');

// ---- 18. switching panels while a save code is made
const sc = await p.evaluate(async () => { const W = window.wakeline; W.openPanel('menu'); document.querySelector('#mk').click(); W.openPanel('fleet'); await new Promise(r => setTimeout(r, 800)); W.openPanel('menu'); return document.querySelector('#mk') && !document.querySelector('#mk').disabled; });
check(sc, 'opening another panel while the save code is made causes no error, and the button works again after');

// ---- 12. the crash screen's rescue buttons wait for a real save code
const crash = await p.evaluate(async () => { const W = window.wakeline, R = W.R; R._d = R.draw; R.draw = () => { throw new Error('test crash (expected)'); };
  for (let k = 0; k < 100 && !document.querySelector('#crash:not([hidden]) #crash-dl'); k++) await new Promise(r => setTimeout(r, 20));
  const first = { copy: document.querySelector('#crash-copy').disabled, dl: document.querySelector('#crash-dl').disabled, text: document.querySelector('#crash-code').value };
  for (let k = 0; k < 100 && document.querySelector('#crash-dl').disabled; k++) await new Promise(r => setTimeout(r, 20));
  const later = { dl: document.querySelector('#crash-dl').disabled, code: document.querySelector('#crash-code').value.slice(0, 3) };
  R.draw = R._d; document.querySelector('#crash-go').click(); return { first, later }; });
check(crash.first.dl && crash.first.copy && /Making/.test(crash.first.text) && !crash.later.dl && /^W[01]:/.test(crash.later.code), 'the rescue buttons stay disabled while the save code is made, then offer the real code: ' + JSON.stringify(crash));
for (let k = errs.length - 1; k >= 0; k--) if (/test crash \(expected\)/.test(errs[k])) errs.splice(k, 1);   // the crash this test caused

// ---- 13. F3's ticks per frame keep counting after 600 ticks
const tpf = await p.evaluate(async () => { const W = window.wakeline; for (let k = 0; k < 700; k++) W.perf.tick.push(1); W.perf.tick.splice(0, W.perf.tick.length - 600);
  W.ui.paused = false; document.querySelector('#speed [data-v="4"]').click(); W.perf.tpf.length = 0;
  await new Promise(r => setTimeout(r, 1500)); return W.perf.tpf.slice(-30).reduce((a, v) => a + v, 0); });
check(tpf > 0, `with the tick sample list full, F3 still counts ticks per frame (${tpf} in the last 30 frames)`);

// ---- 14. notifications are forgotten when they go
const toasts = await p.evaluate(async () => { const W = window.wakeline; for (let k = 0; k < 30; k++) W.state.events.push({ t: 'info', msg: 'Note ' + k });
  await new Promise(r => setTimeout(r, 300)); const now = W.ui.toastMap.size; W.start(W.Sim.create(4)); return { now, after: W.ui.toastMap.size }; });
check(toasts.now <= 4 && toasts.after === 0, `only the notifications on screen are remembered (${toasts.now} of 30), and none after starting a company`);

// ---- 15. buying a region repaints it without rebuilding the terrain mesh
const mesh = await p.evaluate(async () => { const W = window.wakeline, R = W.R; let n = 0; const keep = R.buildTerrain; R.buildTerrain = function (...a) { n++; return keep.apply(this, a); };
  W.state.money = 1e7; const r = W.Sim.buyRegion(W.state, 'n'); await new Promise(r2 => requestAnimationFrame(() => requestAnimationFrame(r2))); R.buildTerrain = keep; return { ok: r.ok, n }; });
check(mesh.ok && mesh.n === 0, 'buying a region does not rebuild the terrain mesh');

// ---- keyboard: Tab back to the map after picking a tool, and the cursor is there at once
await p.evaluate(() => { const W = window.wakeline; W.setTool({ kind: 'build', arg: 'cargoterm' }); W.R.preview = []; document.querySelector('[data-cat="build"]').focus(); });
await p.keyboard.press('Shift+Tab'); let back = false;
for (let k = 0; k < 80 && !back; k++) { back = await p.evaluate(() => document.activeElement && document.activeElement.id === 'gl'); if (!back) await p.keyboard.press('Tab'); }
const cur = await p.evaluate(() => ({ kb: window.wakeline.ui.kbMap, shown: window.wakeline.R.preview.length > 0 }));
check(back && cur.kb && cur.shown, 'Tabbing back to the map after picking a tool shows the cursor straight away, before any arrow key');

// ---- the Harbour board lists ten regular challenges and five hard ones apart
const chal = await p.evaluate(() => { const W = window.wakeline; W.openPanel('board'); const hs = [...document.querySelectorAll('#panel h3')], at = name => hs.find(h => h.textContent === name);
  const count = h => { let el = h && h.nextElementSibling; while (el && el.tagName !== 'UL') el = el.nextElementSibling; return el ? el.querySelectorAll('li').length : 0; };
  return { reg: count(at('Challenges')), hard: count(at('Hard challenges')), millionaire: /Millionaire<\/b>: Reach a company value of \$1,000,000/.test(document.querySelector('#panel').innerHTML) }; });
check(chal.reg === 10 && chal.hard === 5 && chal.millionaire, 'the Harbour board lists 10 challenges and, apart, 5 hard ones; Millionaire asks for $1,000,000: ' + JSON.stringify(chal));

// ---- crash rescue offers only this tab's company, even when another tab owns the shared autosave
{
  const ctx3 = await b.newContext({ viewport: { width: 1366, height: 800 } }); await ctx3.route('**/fonts.googleapis.com/**', r => r.abort());
  const open3 = async () => { const q = await ctx3.newPage(); watchErrors(q, errs); await q.goto(GAME_URL); await q.waitForFunction(() => window.wakeline && window.wakeline.state); await q.evaluate(() => { const m = document.querySelector('#modal'); if (!m.hidden) { window.wakeline.ui.modal = null; m.hidden = true; } }); return q; };
  const TA = await open3();
  await TA.evaluate(() => { const W = window.wakeline; W.state.companyName = 'Company A'; W.autosave(); });
  const TB = await open3();
  await TB.evaluate(() => { const W = window.wakeline, s2 = W.Sim.create(77); s2.companyName = 'Company B'; W.start(s2); });
  await TA.waitForFunction(() => !!document.querySelector('#slotnote'), null, { timeout: 5000 }).catch(() => {});
  const rescue = async breakSerialize => TA.evaluate(async brk => {
    const W = window.wakeline, R = W.R; R._d = R.draw; R.draw = () => { throw new Error('test crash (expected)'); };
    const keepCS = window.CompressionStream; window.CompressionStream = function () { throw new Error('no compressor (expected)'); };
    const keepSer = W.Sim.serialize; if (brk) W.Sim.serialize = () => { throw new Error('cannot serialize (expected)'); };
    for (let k = 0; k < 1500 && (!document.querySelector('#crash:not([hidden]) #crash-dl') || document.querySelector('#crash-dl').disabled) && !/No save of this company/.test((document.querySelector('#crash-code') || {}).value || ''); k++) await new Promise(r => setTimeout(r, 20));
    const code = document.querySelector('#crash-code').value, src = document.querySelector('#crash-src').textContent, dl = document.querySelector('#crash-dl').disabled;
    window.CompressionStream = keepCS; W.Sim.serialize = keepSer; R.draw = R._d; document.querySelector('#crash-go').click();
    let name = null; if (code.startsWith('W0:')) name = JSON.parse(decodeURIComponent(escape(atob(code.slice(3))))).companyName;
    return { name, src, dl, lost: !!W.ui.slotLost, slot: JSON.parse(localStorage.getItem('wakeline-save-v2')).companyName };
  }, breakSerialize);
  const r1 = await rescue(false);
  check(r1.lost && r1.slot === 'Company B' && r1.name === 'Company A' && /Company A/.test(r1.src) && !r1.dl, 'with Company B in the shared autosave and the compressor failing, the rescue file still holds this tab\'s Company A: ' + JSON.stringify(r1));
  const r2 = await rescue(true);
  check(r2.name === 'Company A' && /last good copy/.test(r2.src), 'and with the company itself unwritable, it offers this tab\'s own last good copy, saying so: ' + r2.src);
  for (let k = errs.length - 1; k >= 0; k--) if (/\(expected\)/.test(errs[k])) errs.splice(k, 1);
  // 8. an interleaved write by a tab that has lost the slot is put right at once by the tab that owns it
  await TA.evaluate(() => { const W = window.wakeline; localStorage.setItem('wakeline-save-v2', W.Sim.serialize(W.state)); });   // as if its check came just before B took over
  const healed = await TB.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('wakeline-save-v2')).companyName === 'Company B'; } catch { return false; } }, null, { timeout: 30000 }).then(() => true, () => false);
  check(healed, 'when a tab that has lost the slot writes over it anyway (an interleaved write), the owning tab puts its company back at once');
  await ctx3.close();
}

// ---- 10. the status line says what passes at high tide, by the game's own rule
const tidal = await p.evaluate(() => { const W = window.wakeline, s = W.state; let i = -1; for (let k = 0; k < s.depth.length; k++) if (s.depth[k] >= 0.3 && s.depth[k] < 0.55 && !s.rapid[k] && !(s.reef && s.reef[k])) { i = k; break; }
  W.setTool({ kind: 'inspect' }); W.ui.hover = { x: i % s.N, y: (i / s.N) | 0 }; W.updateStatus(); return { d: s.depth[i], text: document.querySelector('#status').textContent }; });
check(/small craft at high tide only/.test(tidal.text) && !/fits nothing/.test(tidal.text), `water ${tidal.d.toFixed(2)} deep says small craft can pass at high tide, not that nothing fits: ${tidal.text.split('·').slice(-2).join('·').trim()}`);

// ---- 11. play time counts real time, even at a low frame rate
const pace = await p.evaluate(async () => { const W = window.wakeline; W.ui.paused = false; W.ui.modal = null; const s = W.state, p0 = s.playSec || 0, t0 = performance.now();
  // a slow frame loop: busy-wait 250 ms in each of the next frames, so the game runs at about 4 frames a second
  let busy = true; const slow = () => { if (!busy) return; const e = performance.now() + 250; while (performance.now() < e); requestAnimationFrame(slow); }; requestAnimationFrame(slow);
  await new Promise(r => setTimeout(r, 4000)); busy = false;
  return { played: (s.playSec || 0) - p0, wall: (performance.now() - t0) / 1000 }; });
check(pace.played > pace.wall * 0.8, `at about 4 frames a second, ${pace.wall.toFixed(1)} s of play counts ${pace.played.toFixed(1)} s (the capped step would count about ${(pace.wall * 0.4).toFixed(1)} s)`);

// ---- a tab that opens on an unreadable autosave does not take the slot from a tab that is saving
{
  const ctx2 = await b.newContext({ viewport: { width: 1366, height: 800 } }); await ctx2.route('**/fonts.googleapis.com/**', r => r.abort());
  const T1 = await ctx2.newPage(); watchErrors(T1, errs);
  await T1.addInitScript(() => { if (!sessionStorage.getItem('y')) { sessionStorage.setItem('y', '1'); localStorage.clear(); } });
  await T1.goto(GAME_URL); await T1.waitForFunction(() => window.wakeline && window.wakeline.state);
  await T1.evaluate(() => { const m = document.querySelector('#modal'); if (!m.hidden) { window.wakeline.ui.modal = null; m.hidden = true; } });
  const owner1 = await T1.evaluate(() => localStorage.getItem('wakeline-save-owner'));
  await T1.evaluate(() => localStorage.setItem('wakeline-save-v2', '{"game":"wakeline","version":8,"broken'));   // the slot becomes unreadable
  const T2 = await ctx2.newPage(); watchErrors(T2, errs); await T2.goto(GAME_URL);
  await T2.waitForFunction(() => window.wakeline && window.wakeline.ui && window.wakeline.ui.unreadable, null, { timeout: 8000 }).catch(() => {});
  await T2.waitForTimeout(400);
  const held = await T2.evaluate(() => ({ held: !!window.wakeline.ui.holdAutosave, owner: localStorage.getItem('wakeline-save-owner') }));
  const t1told = await T1.evaluate(() => !!document.querySelector('#slotnote'));
  check(held.held && held.owner === owner1 && !t1told, 'a second tab that finds the autosave unreadable (and so does not save) leaves the slot with the first tab, which carries on saving');
  await T2.evaluate(() => { const ok = document.querySelector('#uk-ok'); if (ok) ok.checked = true; document.querySelector('#uk-new').disabled = false; document.querySelector('#uk-new').click(); });
  const took = await T1.waitForFunction(() => !!document.querySelector('#slotnote'), null, { timeout: 5000 }).then(() => true, () => false);
  check(took, 'once it starts a new company there, it takes the slot and the first tab is told');
  for (let k = errs.length - 1; k >= 0; k--) if (/could not be read|Unexpected|JSON/.test(errs[k])) errs.splice(k, 1);   // the broken autosave this test wrote
  await ctx2.close();
}

finish(errs);
await b.close();
