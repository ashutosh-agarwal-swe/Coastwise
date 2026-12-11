// Version 0.2 interface: first steps, locks, route orders, fares, the chain diagram and overlay,
// labels for ships waiting on the tide, scenarios and sound settings.
import { launch, GAME_URL, shot, check, watchErrors, finish } from './lib/browser.mjs';
const b = await launch();
const p = await (await b.newContext({ viewport: { width: 1366, height: 820 } })).newPage();
const errs = watchErrors(p);
await p.route('**/fonts.googleapis.com/**', r => r.abort());
// the panels redraw while the game runs unless a control in them has focus, as it does when a player clicks one
const setCtl = (sel, v, ev = 'change') => p.evaluate(([sel, v, ev]) => { const e = document.querySelector(sel); e.focus(); if (e.type === 'checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new Event(ev, { bubbles: true })); }, [sel, v, ev]);
const closeModal = () => p.evaluate(() => { document.querySelector('#modal').hidden = true; window.wakeline.ui.modal = null; });
await p.goto(GAME_URL); await p.waitForTimeout(800);
await p.evaluate(() => window.wakeline.start(window.wakeline.Sim.create(8))); await closeModal(); await p.waitForTimeout(400);
const g = await p.textContent('#guide');
check(/passenger terminal in /i.test(g) && /marked shore/.test(g), 'the first-steps card names a town and points at a marked shore');
await p.click('#guide button[data-cat]'); await p.waitForTimeout(400);
check(await p.evaluate(() => [...document.querySelectorAll('.lbl.guide')].some(e => !e.hidden && /Build here/.test(e.textContent))), '"Show me" flies to the shore the map marks with "Build here"');
check(await p.evaluate(() => window.wakeline.ui.cat === 'build') && /Lock/.test(await p.textContent('#tray')), '"Show me" opens Build, which now has the lock');
await p.screenshot({ path: shot('w-guide.png') });
// step 4 must name the buttons a player will actually find: Routes in the dock, the ship, then the open button
await p.evaluate(() => {
  const m = window.wakeline, S = m.Sim, s = S.create(8); m.start(s); document.querySelector('#modal').hidden = true; m.ui.modal = null;
  const g = s.suggest; S.build(s, 'paxterm', g.ax, g.ay); S.build(s, 'paxterm', g.bx, g.by);
  S.build(s, 'depot', g.yx, g.yy); for (let k = 0; k < S.TPD; k++) S.tick(s); m.setTool({ kind: 'inspect' }); m.ui.cat = null;
});
await p.waitForTimeout(500);
const g4 = await p.textContent('#guide');
check(/4 of \d/.test(g4) && /dock/.test(g4), 'step 4 says the Routes button is the one in the dock');
await p.click('#tools [data-cat="route"]'); await p.waitForTimeout(200);
check(/Coastal ferry/.test(await p.textContent('#tray')), 'the dock Routes button lists the Coastal ferry the hint names');
await p.click('#tray .tc:has-text("Coastal ferry")'); await p.waitForTimeout(200);
check(g4.includes('"' + (await p.textContent('#rfin')).trim() + '"'), 'the hint quotes the open-route button exactly');
check(/open water/.test(await p.textContent('#trayinfo')) && /Passengers only, 140 seats/.test(await p.textContent('#trayinfo')), 'the selected ship is explained above the cards');
await p.hover('#tray .tc:has-text("Feeder ship")'); await p.waitForTimeout(150);
check(/every cargo except passengers/.test(await p.textContent('#trayinfo')), 'pointing at the feeder ship explains what it carries and does');
await p.hover('#tray .tc:has-text("River barge")'); await p.waitForTimeout(150);
check(/cannot carry oil or fuel/.test(await p.textContent('#trayinfo')), 'pointing at the river barge says what it cannot carry');
// pick the two guided terminals: the panel shows the profit to expect before the route opens
await p.evaluate(() => { const m = window.wakeline, s = m.state; for (const t of s.terms.filter(t => t.type === 'paxterm')) m.ui.route.stops.push(t.id); m.renderToolbar(); });
await p.waitForTimeout(200);
const est = await p.textContent('#tray .trayside');
check(/About \+\$[\d,]+ a month/.test(est), 'drawing the guided route shows a positive monthly estimate: ' + est.replace(/\s+/g, ' ').trim());
const rb = await p.evaluate(() => { const r = document.querySelector('#rfin').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth }; });
check(rb.l >= 0 && rb.r <= rb.w, 'the open-route button is on screen without scrolling the ship list (' + Math.round(rb.r) + ' of ' + rb.w + ' px)');
await p.screenshot({ path: shot('w-guide-step4.png') });
// notifications stay clear of the dock, however tall the open tray is
await p.evaluate(() => { const box = document.querySelector('#toasts'); for (const m of ['A key notification', 'Another one']) { const el = document.createElement('div'); el.className = 'toast info'; el.textContent = m; box.prepend(el); } });
await p.waitForTimeout(250);
const clash = await p.evaluate(() => { const d = document.querySelector('#dock').getBoundingClientRect(); return [...document.querySelectorAll('#toasts .toast')].filter(t => { const r = t.getBoundingClientRect(); return r.height && r.bottom > d.top && r.right > d.left && r.left < d.right; }).length; });
check(clash === 0, 'notifications sit above the dock while the ship list is open');
await p.screenshot({ path: shot('w-toasts-tray.png') });
// a tray closes when you click the map with no tool picked
await p.evaluate(() => { const m = window.wakeline; m.setTool({ kind: 'inspect' }); m.ui.cat = 'build'; m.renderToolbar(); });
await p.mouse.click(683, 300); await p.waitForTimeout(250);
check(await p.evaluate(() => window.wakeline.ui.cat === null && document.querySelector('#tray').hidden), 'clicking the map with no tool picked closes the open tray');
// opening a route puts the ship list away; so does building a terminal
await p.evaluate(() => { const m = window.wakeline, s = m.state; m.ui.cat = 'route'; m.setTool({ kind: 'route', arg: s.suggest.ship }); m.ui.route.stops = s.terms.filter(t => t.type === 'paxterm').map(t => t.id); m.renderToolbar(); });
await p.click('#rfin'); await p.waitForTimeout(250);
check(await p.evaluate(() => window.wakeline.ui.cat === null && window.wakeline.ui.tool.kind === 'inspect' && window.wakeline.state.routes.length === 1), 'opening a route closes the ship list and goes back to inspecting');
// Building by a click on the map: the camera is moved, the frames drawn, and the click aimed at the drawn ground
// (the renderer's height, not the simulation's). What the click hit is recorded, so a miss is told apart from a tray
// that failed to close: the tile aimed at and the tile the renderer picks there, the element under the pointer, the
// build's result and the tray's state.
const built = await p.evaluate(() => { const m = window.wakeline, s = m.state, c = s.suggest.cargo; m.ui.cat = 'build'; m.setTool({ kind: 'build', arg: 'cargoterm' }); m.renderToolbar(); m.openPanel(null); return [c.ax, c.ay]; });
await p.evaluate(([x, y]) => { const c = window.wakeline.R.cam; c.x = x + 0.5; c.z = y + 0.5; c.dist = 18; }, built);
const drawn = () => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
await drawn(); await drawn();
const aim = await p.evaluate(([x, y]) => { const W = window.wakeline, R = W.R, v = R.project(x + 0.5, Math.max(R.wl || 0, R.hAt(x + 0.5, y + 0.5)), y + 0.5);
  const el = document.elementFromPoint(v.x, v.y), t = R.pick(W.state, v.x, v.y);
  return { x: v.x, y: v.y, picked: t && [t.x, t.y], under: el ? (el.id || el.tagName.toLowerCase()) : null, terms: W.state.terms.filter(t => t.type === 'cargoterm' && !t.builtin).length }; }, built);
await p.mouse.move(aim.x, aim.y); await drawn(); await p.mouse.down(); await p.mouse.up(); await drawn(); await p.waitForTimeout(150);
const after = await p.evaluate(() => { const W = window.wakeline; return { terms: W.state.terms.filter(t => t.type === 'cargoterm' && !t.builtin).length, cat: W.ui.cat, trayHidden: document.querySelector('#tray').hidden, tool: W.ui.tool.kind, toast: [...document.querySelectorAll('#toasts > *')].slice(-1).map(e => e.innerText).join('') }; });
const diag = JSON.stringify({ aimed: built, picked: aim.picked, under: aim.under, ...after });
check(aim.under === 'gl' && aim.picked && aim.picked[0] === built[0] && aim.picked[1] === built[1], 'the click lands on the map canvas, on the tile aimed at: ' + diag);
check(after.terms === aim.terms + 1, 'clicking the marked tile builds the cargo terminal: ' + diag);
check(after.cat === null && after.trayHidden && after.tool === 'inspect', 'building a terminal closes the Build tray: ' + diag);

// a company on the first route, with a lock built
await p.evaluate(() => {
  const m = window.wakeline, S = m.Sim, s = S.create(1, { sandbox: true }); m.start(s); document.querySelector('#modal').hidden = true; m.ui.modal = null;
  const g = S.mapGuarantees(s), A = S.build(s, 'paxterm', g.route.a.x, g.route.a.y).term, B = S.build(s, 'paxterm', g.route.b.x, g.route.b.y).term;
  let yard = null; for (let dy = -8; dy <= 8 && !yard; dy++) for (let dx = -8; dx <= 8 && !yard; dx++) { const x = g.route.a.x + dx, y = g.route.a.y + dy; if (!S.placeCheck(s, 'depot', x, y) && S.wetDepth(s.depth[S.berthFor(s, x, y)], 2) && S.findPath(s, S.berthFor(s, x, y), A.berth, 2)) yard = S.build(s, 'depot', x, y); }
  const r = S.createRoute(s, [A.id, B.id], 'coastferry').route; for (let k = 0; k < 3; k++) S.buyShip(s, r.id);
  let c = -1; for (let i = 0; i < S.N * S.N; i++) if (s.rapid[i] === 1 && s.depth[i] >= 0.6) { c = i; break; }
  window.__lock = { x: c % S.N, y: (c / S.N) | 0 };
  for (let k = 0; k < S.TPD * 40; k++) S.tick(s);
});
// lock tool on the map
const lk = await p.evaluate(() => window.__lock);
await p.evaluate(({ x, y }) => { const m = window.wakeline, c = m.R.cam; c.x = x + 0.5; c.z = y + 0.5; c.dist = 14; c.pitch = 1.2; m.setTool({ kind: 'lock', arg: 0 }); }, lk);
await p.waitForTimeout(500);
await p.screenshot({ path: shot('w-rapids.png') });
const pt = await p.evaluate(({ x, y }) => window.wakeline.R.project(x + 0.5, 0, y + 0.5), lk);
await p.mouse.move(pt.x, pt.y); await p.waitForTimeout(150); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(400);
check(await p.evaluate(({ x, y }) => window.wakeline.state.rapid[y * window.wakeline.Sim.N + x] === 2 && window.wakeline.state.locks.length === 1, lk), 'clicking the rapids with the lock tool builds a lock');
await p.screenshot({ path: shot('w-lock.png') });
await p.evaluate(({ x, y }) => { const m = window.wakeline; m.setTool({ kind: 'inspect' }); m.select({ x, y }); }, lk); await p.waitForTimeout(300);
check(/lock/i.test(await p.textContent('#panel')) && /Ships through/.test(await p.textContent('#panel')), 'the inspector explains the lock');
// route orders
await p.evaluate(() => window.wakeline.openPanel('routes')); await p.waitForTimeout(200);
await p.evaluate(() => document.querySelector('[data-ord]').click()); await p.waitForTimeout(200);
check(/Orders:/.test(await p.textContent('#panel')), 'a route opens its orders');
await setCtl('[data-full="0"]', true); await setCtl('[data-load="1"]', 'none'); await setCtl('[data-opt="timetable"]', true); await setCtl('[data-opt="pilot"]', false);
const ord = await p.evaluate(() => { const r = window.wakeline.state.routes[0]; return { full: r.orders[0].full, load: r.orders[1].load, tt: r.timetable, pilot: r.pilot }; });
check(ord.full && Array.isArray(ord.load) && ord.load.length === 0 && ord.tt && ord.pilot === false, 'full load, a load filter, a timetable and pilots are set from the panel: ' + JSON.stringify(ord));
await p.screenshot({ path: shot('w-orders.png') });
// fares
await p.evaluate(() => window.wakeline.openPanel('finance')); await p.waitForTimeout(200);
await setCtl('#fare', '0');
check(await p.evaluate(() => window.wakeline.state.fareLevel === 0), 'fares are set in Finance');
// chains
await p.evaluate(() => window.wakeline.openPanel('chains')); await p.waitForTimeout(300);
check(await p.$$eval('#panel svg.chain rect', r => r.length) >= 8, 'the chain panel draws the supply chain');
await p.screenshot({ path: shot('w-chains-panel.png') });
await p.evaluate(() => { const m = window.wakeline; m.openPanel(null); const c = m.R.cam; c.dist = 120; c.x = 50; c.z = 50; c.pitch = 1.3; }); await p.selectOption('#ovl', 'chains'); await p.waitForTimeout(500);
check(await p.evaluate(() => (window.wakeline.R.extraLines || []).length > 5) && await p.isVisible('#legend'), 'the supply-chain overlay draws links with a legend');
await p.screenshot({ path: shot('w-chains-overlay.png') });
await p.selectOption('#ovl', '');
check(/water|tide/.test(await p.textContent('#date')), 'the top bar shows the tide: ' + await p.textContent('#date'));
// a ship held for the tide gets a label
await p.evaluate(() => { const s = window.wakeline.state, sh = s.ships[0]; sh.hold = 'tide'; window.wakeline.ui.paused = true; const c = window.wakeline.R.cam; c.x = sh.x; c.z = sh.y; c.dist = 25; });
await p.waitForTimeout(300);
check(await p.evaluate(() => [...document.querySelectorAll('.lbl.hold')].some(e => !e.hidden && /tide/.test(e.textContent))), 'a ship waiting for the tide is labelled on the map');
await p.evaluate(() => { window.wakeline.ui.paused = false; });
// board: challenges; company: scenarios and sound
await p.evaluate(() => window.wakeline.openPanel('board')); await p.waitForTimeout(200);
check(/Challenges/.test(await p.textContent('#panel')), 'the harbour board lists challenges');
await p.evaluate(() => window.wakeline.openPanel('menu')); await p.waitForTimeout(200);
check(/Volume/.test(await p.textContent('#panel')), 'the company panel has sound settings');
await setCtl('#mute', true);
check(await p.evaluate(() => JSON.parse(localStorage.getItem('wakeline-sound')).muted === true), 'mute is remembered');
await setCtl('#mmode', 'sc:oil'); await p.evaluate(() => document.querySelector('#nw').click()); await p.waitForTimeout(400);
check(await p.evaluate(() => window.wakeline.state.scenario && window.wakeline.state.scenario.id === 'oil') && /Oil boom/.test(await p.textContent('#modal')), 'a scenario starts with its briefing');
await p.click('#scgo'); await p.evaluate(() => window.wakeline.openPanel('board')); await p.waitForTimeout(200);
check(/Scenario: Oil boom/.test(await p.textContent('#panel')), 'the harbour board shows scenario progress');
await p.screenshot({ path: shot('w-scenario.png') });
finish(errs);
await b.close();
