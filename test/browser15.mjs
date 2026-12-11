// The save boundary and the page around it: a shared save with markup where numbers belong is refused and the company
// on screen stays; a company name with an ampersand survives the Company field, the autosave and a reload; the crash
// screen offers only a copy the game can open again; explicit navigation stops following a ship; demolishing says
// what was refunded; and with no WebGL2 the game's controls are gone and only the explanation is left.
import { launch, GAME_URL, check, watchErrors, finish } from './lib/browser.mjs';
const b = await launch(), errs = [];
const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } });
await ctx.route('**/fonts.googleapis.com/**', r => r.abort());
const p = await ctx.newPage(); watchErrors(p, errs);
await p.goto(GAME_URL); await p.waitForFunction(() => window.wakeline && window.wakeline.state);
const frames = n => p.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const lastToast = () => p.evaluate(() => [...document.querySelectorAll('#toasts > *')].slice(-1).map(e => e.innerText).join(''));
// a company with a ferry route and a ship, on the 220 world the page plays
await p.evaluate(() => {
  const W = window.wakeline, S = W.Sim, s = S.create(5, { sandbox: true }); W.start(s);
  document.querySelector('#modal').hidden = true; W.ui.modal = null; W.ui.paused = true;
  const g = S.mapGuarantees(s), A = S.build(s, 'paxterm', g.route.a.x, g.route.a.y).term, B = S.build(s, 'paxterm', g.route.b.x, g.route.b.y).term;
  S.build(s, 'depot', s.suggest.yx, s.suggest.yy);
  const r = S.createRoute(s, [A.id, B.id], 'coastferry').route; S.buyShip(s, r.id);
  for (let k = 0; k < S.TPD * 3; k++) S.tick(s);
});
await frames(3);

// ---- a shared save with markup for a stop's wait: refused, and the company on screen is untouched
const bad = await p.evaluate(() => { const W = window.wakeline, o = JSON.parse(W.Sim.serialize(W.state));
  o.routes[0].orders[0].maxWait = '10" autofocus onfocus="window.__pwned=1'; o.companyName = 'Imported';
  return 'W0:' + btoa(unescape(encodeURIComponent(JSON.stringify(o)))); });
const before = await p.evaluate(() => ({ name: window.wakeline.state.companyName, money: window.wakeline.state.money, routes: window.wakeline.state.routes.length }));
await p.evaluate(() => window.wakeline.openPanel('menu')); await frames(2);
await p.fill('#code', bad); await p.click('#ld'); await frames(4);
const now = await p.evaluate(() => ({ name: window.wakeline.state.companyName, money: window.wakeline.state.money, routes: window.wakeline.state.routes.length }));
check(JSON.stringify(now) === JSON.stringify(before), 'the damaged save is not loaded and the company on screen stays as it was');
check(/damaged/i.test(await lastToast()), 'the player is told the save is damaged: ' + await lastToast());
await p.evaluate(() => { window.wakeline.openPanel('routes'); window.wakeline.ui.orders = window.wakeline.state.routes[0].id; window.wakeline.renderPanel(true); }); await frames(2);
const waits = await p.$$eval('[data-wait]', els => els.map(e => ({ v: e.value, attrs: e.getAttributeNames() })));
check(waits.length === 2 && waits.every(w => w.v === '10' && !w.attrs.includes('onfocus')) && !(await p.evaluate(() => window.__pwned)), 'the stop orders show plain numbers and no attribute from the file');

// ---- a company name with an ampersand: typed, autosaved, reloaded
await p.evaluate(() => window.wakeline.openPanel('menu')); await frames(2);
await p.fill('#cname', 'Harbour & Sound <Ltd>'); await p.press('#cname', 'Tab'); await frames(2);
check(await p.inputValue('#cname') === 'Harbour & Sound Ltd', 'the Company field drops only angle brackets, as a save does: ' + await p.inputValue('#cname'));
await p.evaluate(() => window.wakeline.autosave());
await p.reload(); await p.waitForFunction(() => window.wakeline && window.wakeline.state);
await p.evaluate(() => { document.querySelector('#modal').hidden = true; window.wakeline.ui.modal = null; window.wakeline.ui.paused = true; }); await frames(2);
const back = await p.evaluate(() => ({ name: window.wakeline.state.companyName, top: document.querySelector('#coname').textContent }));
check(back.name === 'Harbour & Sound Ltd' && back.top.startsWith('Harbour & Sound Ltd'), 'the name comes back after the autosave and a reload, ampersand and all: ' + back.name);

// ---- following a ship, then asking to look elsewhere: the camera goes there and stays
const sid = await p.evaluate(() => window.wakeline.state.ships[0].id);
await p.evaluate(sid => { window.wakeline.select({ ship: sid }); }, sid); await frames(2);
await p.click('#follow'); await frames(2);
check(await p.evaluate(sid => window.wakeline.ui.follow === sid, sid), 'Follow with the camera follows the ship');
await p.evaluate(() => { const W = window.wakeline, s = W.state, t = s.terms.find(x => x.type === 'paxterm'); window.__far = { x: t.x, y: t.y }; W.openPanel('routes'); }); await frames(2);
// move the ship well away from the first stop, then use Routes › Show
await p.evaluate(() => { const W = window.wakeline, sh = W.state.ships[0]; sh.x = window.__far.x + 40; sh.y = window.__far.y + 40; });
// the panel redraws itself a few times a second, so the button is pressed where it is found
await p.evaluate(() => document.querySelector('[data-show]').click()); await frames(30);
const cam = await p.evaluate(() => { const W = window.wakeline, c = W.R.cam, t = W.Sim.termById(W.state, W.state.routes[0].stops[0]); return { follow: W.ui.follow, d: Math.hypot(c.x - t.x, c.z - t.y) }; });
check(cam.follow === null && cam.d < 2, `Routes › Show stops following and the camera stays on the route (${cam.d.toFixed(1)} tiles from its first stop after 30 frames)`);

// ---- demolishing says what came back
const term = await p.evaluate(() => { const W = window.wakeline, S = W.Sim, s = W.state;
  for (let r = 1; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = s.suggest.ax + dx, y = s.suggest.ay + dy; if (!S.placeCheck(s, 'cargoterm', x, y)) { const t = S.build(s, 'cargoterm', x, y).term; return { x: t.x, y: t.y }; } }
  return null; });
await p.evaluate(t => window.wakeline.select(t), term); await frames(2);
await p.click('#demo'); await frames(2);
check(/^Demolished\. Refunded \$[\d,]+\.$/.test(await lastToast()), 'demolishing reports the refund, not a negative price: ' + await lastToast());

// ---- the ground worked out again only around changed corners matches the whole ground worked out at once
const terr = await p.evaluate(() => { const W = window.wakeline, S = W.Sim, s = W.state, R = W.R, g = s.suggest;
  let r = null; for (let k = 0; k < 60 && !(r && r.ok); k++) { const x = g.ax + (k % 9) - 4, y = g.ay + ((k * 5) % 9) - 4; r = S.dredge(s, S.rectTiles(x, y, x + 1, y + 1), 2); }
  const n = s.dirty.corners.size, t0 = performance.now(); R.sync(s, false); const ms = performance.now() - t0;
  const part = [Float32Array.from(R.hs), Float32Array.from(R.tPos), Float32Array.from(R.tNor)];
  const t1 = performance.now(); R.updateTerrainMesh(s); const full = performance.now() - t1;
  const same = [R.hs, R.tPos, R.tNor].every((a, k) => a.every((v, i) => v === part[k][i]));
  return { dredged: !!(r && r.ok), corners: n, same, ms: +ms.toFixed(1), full: +full.toFixed(1) }; });
check(terr.dredged && terr.corners > 0 && terr.same, `after dredging, the ground worked out around the ${terr.corners} changed corners matches the whole ground worked out again (${terr.ms} ms with the depth upload, against ${terr.full} ms for the whole ground)`);

// ---- corners changed far apart are worked out a group at a time, and still match the whole ground
const terr2 = await p.evaluate(() => { const W = window.wakeline, S = W.Sim, s = W.state, R = W.R, NC = S.NC;
  const picks = []; for (let i = 0; i < s.depth.length && picks.length < 3; i += 997) { const x = i % S.N, y = (i / S.N) | 0; if (s.depth[i] > 0.4 && !picks.some(([a, b]) => Math.abs(a - x) + Math.abs(b - y) < 60)) picks.push([x, y]); }
  for (const [x, y] of picks) for (const c of [y * NC + x, y * NC + x + 1, (y + 1) * NC + x]) { s.hc[c] -= 0.3; s.dirty.corners.add(c); }
  const t0 = performance.now(); R.updateTerrainMesh(s, s.dirty.corners); const ms = performance.now() - t0; s.dirty.corners.clear();
  const part = [Float32Array.from(R.hs), Float32Array.from(R.tPos), Float32Array.from(R.tNor)];
  R.updateTerrainMesh(s);
  return { places: picks.length, ms: +ms.toFixed(1), same: [R.hs, R.tPos, R.tNor].every((a, k) => a.every((v, i) => v === part[k][i])) }; });
check(terr2.places === 3 && terr2.same, `corners changed in ${terr2.places} places far apart are worked out a group at a time (${terr2.ms} ms) and match the whole ground worked out again`);

// ---- an overlay refreshed with new colours repaints only what changed, and ends up as a full repaint would
const ovl = await p.evaluate(() => { const W = window.wakeline, S = W.Sim, s = W.state, R = W.R;
  W.setOverlay('catchment');
  const t = s.terms.find(x => x.type === 'paxterm'), at = [t.x + 8, t.y + 8]; let built = null;
  for (let k = 0; k < 200 && !built; k++) { const x = at[0] + (k % 15) - 7, y = at[1] + ((k / 15) | 0) - 7; if (!S.placeCheck(s, 'cargoterm', x, y)) built = S.build(s, 'cargoterm', x, y); }
  R.sync(s, false);
  const t0 = performance.now(); W.setOverlay('catchment'); const ms = performance.now() - t0;
  const c = R.ctx, w = R.tex2d.width, a = c.getImageData(0, 0, w, w).data;
  R.repaintAll(s); const b = c.getImageData(0, 0, w, w).data;
  let diff = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { diff++; if (diff > 10) break; }
  W.setOverlay(null);
  return { built: !!(built && built.ok), ms: +ms.toFixed(1), diff }; });
check(ovl.built && ovl.diff === 0, `the catchment overlay refreshed after a new terminal repaints only the changed tiles (${ovl.ms} ms) and matches a full repaint`);

// ---- labels are placed where the canvas is, read once a frame
const lab = await p.evaluate(() => { const R = window.wakeline.R, s = window.wakeline.state, t = s.towns[0]; const a = R.project(t.x, 1, t.y); R.cvRect = null; const b = R.project(t.x, 1, t.y); return Math.hypot(a.x - b.x, a.y - b.y); });
check(lab < 1e-6, 'a label placed with the rectangle read at the start of the frame lands where a fresh reading puts it');

// ---- Routes › Sell passes over a ship pirates hold
const sold = await p.evaluate(() => { const W = window.wakeline, S = W.Sim, s = W.state, r = s.routes[0]; S.buyShip(s, r.id);
  const on = s.ships.filter(x => x.route === r.id), newest = on[on.length - 1]; newest.seized = { by: -1, town: s.towns[0].id, price: 1000, day: s.day, ransom: false };
  W.ui.orders = null; W.openPanel('routes'); W.renderPanel(true); const n = on.length; document.querySelector('[data-sell="' + r.id + '"]').click();
  const left = s.ships.filter(x => x.route === r.id); const kept = left.includes(newest); newest.seized = null; return { before: n, after: left.length, kept }; });
check(sold.after === sold.before - 1 && sold.kept, `Sell on a route sells a ship pirates do not hold (${sold.before} ships to ${sold.after}, the held one kept)`);

// ---- a large fleet lists sixty ships until asked for all; a stop that loads nothing cannot wait for a full load
const fleet = await p.evaluate(async () => { const W = window.wakeline, S = W.Sim, s = W.state, r = s.routes[0]; s.money = 1e9;
  while (s.ships.length < 75) S.buyShip(s, r.id);
  W.openPanel('fleet'); W.renderPanel(true); const first = document.querySelectorAll('#panel [data-ship]').length, btn = document.querySelector('#fleetall');
  btn.click(); const all = document.querySelectorAll('#panel [data-ship]').length; document.querySelector('#fleetall').click();
  W.ui.orders = r.id; W.openPanel('routes'); W.renderPanel(true);
  const sel = document.querySelector('[data-load="0"]'); sel.value = 'none'; sel.dispatchEvent(new Event('change', { bubbles: true }));
  W.renderPanel(true); const box = document.querySelector('[data-full="0"]');
  const out = { first, all, n: s.ships.length, disabled: box.disabled, full: r.orders[0].full };
  S.setOrder(s, r.id, 0, { load: null }); while (s.ships.length > 2) S.sellShip(s, s.ships[s.ships.length - 1].id, true); return out; });
check(fleet.first === 60 && fleet.all === fleet.n, `the Fleet panel lists the first 60 of ${fleet.n} ships, and all of them after Show all`);
check(fleet.disabled && !fleet.full, 'with Load set to nothing, the full-load box for that stop is off and cannot be ticked');

// ---- the crash screen with the company on screen broken: the last good copy is offered, and it opens
await p.evaluate(() => { const W = window.wakeline; W.autosave(); W.state.money = NaN; const R = W.R; R._draw = R.draw; R.draw = () => { throw new Error('test crash'); }; W.ui.paused = false; });
await p.waitForSelector('#crash:not([hidden])', { timeout: 8000 }).catch(() => {});
await p.waitForFunction(() => !document.querySelector('#crash-copy').disabled || /No copy/.test(document.querySelector('#crash-code').value), null, { timeout: 20000 }).catch(() => {});
const rescue = await p.evaluate(async () => { const W = window.wakeline, code = document.querySelector('#crash-code').value; let money;
  try { money = (await W.readCode(code)).money; } catch (e) { money = 'refused: ' + e.message; }
  return { src: document.querySelector('#crash-src').textContent, copy: !document.querySelector('#crash-copy').disabled, money }; });
check(rescue.copy && Number.isFinite(rescue.money), 'the crash screen offers a code the game reads back, with sound cash: ' + JSON.stringify(rescue.money));
check(/cannot be saved/.test(rescue.src) && /last good copy|last autosave/.test(rescue.src), 'it says the company on screen could not be saved and which copy it offers: ' + rescue.src);
await p.evaluate(() => { const R = window.wakeline.R; R.draw = R._draw; });
await ctx.close();

// ---- storage full: a notice that stays until a save works again
{ const ctx3 = await b.newContext({ viewport: { width: 1366, height: 800 } });
  await ctx3.route('**/fonts.googleapis.com/**', r => r.abort());
  await ctx3.addInitScript(() => { const orig = Storage.prototype.setItem; window.__full = true; Storage.prototype.setItem = function (k, v) { if (window.__full && String(v).length > 1000) throw new DOMException('full', 'QuotaExceededError'); return orig.call(this, k, v); }; });
  const q = await ctx3.newPage(), e3 = []; watchErrors(q, e3);
  await q.goto(GAME_URL); await q.waitForFunction(() => window.wakeline && window.wakeline.state);
  await q.evaluate(() => { document.querySelector('#modal').hidden = true; window.wakeline.ui.modal = null; window.wakeline.autosave(); });
  await q.waitForTimeout(10000);   // longer than any notification lasts
  const st = await q.evaluate(() => ({ note: !!document.getElementById('storenote'), text: (document.getElementById('storenote') || {}).innerText || '' }));
  check(st.note && /storage in this browser is full/.test(st.text), 'with storage full, a notice says nothing is being saved and is still there after ten seconds');
  await q.evaluate(() => { window.__full = false; }); await q.click('#storetry'); await q.waitForTimeout(300);
  check(await q.evaluate(() => !document.getElementById('storenote')), 'once storage works again, Try saving again saves and the notice goes');
  check(e3.length === 0, 'no page errors with storage full: ' + e3.join(' / '));
  await ctx3.close(); }

// ---- no WebGL2: only the explanation is left, and nothing the player can press throws
const ctx2 = await b.newContext({ viewport: { width: 1366, height: 800 } });
await ctx2.route('**/fonts.googleapis.com/**', r => r.abort());
await ctx2.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/i.test(t) ? null : g.call(this, t, ...a); }; });
const q = await ctx2.newPage(), errs2 = []; watchErrors(q, errs2);
await q.goto(GAME_URL); await q.waitForTimeout(600);
const fb = await q.evaluate(() => ({ fatal: !document.querySelector('#fatal').hidden && document.querySelector('#fatal').innerText, role: document.querySelector('#fatal').getAttribute('role'),
  focused: document.activeElement && document.activeElement.id,
  shown: [...document.querySelectorAll('button, select, input, textarea, a[href]')].filter(e => e.getClientRects().length && !e.closest('[inert]')).map(e => e.id || e.textContent.trim()) }));
check(/needs WebGL2/.test(fb.fatal) && fb.role === 'alert' && fb.focused === 'fatal', 'the WebGL2 message is shown, announced and focused');
check(fb.shown.length === 0, 'no game control can be seen or reached: ' + JSON.stringify(fb.shown));
await q.mouse.click(683, 30); await q.mouse.click(683, 400);
for (const k of ['Tab', 'Space', 'Enter', 'w', 'b', 'Escape', 'F3', '1']) await q.keyboard.press(k);
await q.waitForTimeout(300);
check(errs2.length === 0, 'clicks and keys on the fallback page raise no errors: ' + errs2.join(' / '));
await ctx2.close();
finish(errs.filter(e => !/test crash/.test(e)));
await b.close();
