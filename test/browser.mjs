import { launch, GAME_URL, shot, check, watchErrors, finish } from './lib/browser.mjs';
const b = await launch();
const p = await (await b.newContext({ viewport: { width: 1366, height: 820 } })).newPage();
const errs = watchErrors(p);
// wait for n drawn frames, so the camera and picking reflect the last change
const frames = (pg, n) => pg.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
await p.route('**/fonts.googleapis.com/**', r => r.abort());
await p.goto(GAME_URL);
await p.waitForTimeout(1500);
await p.screenshot({ path: shot('1-welcome.png') });
await p.click('#wc');
// a fixed seed so the run is repeatable
await p.evaluate(() => window.wakeline.start(window.wakeline.Sim.create(777)));
await p.waitForTimeout(500);
await p.evaluate(() => { const c = window.wakeline.R.cam; c.x = 50; c.z = 50; c.dist = 120; c.pitch = 1.1; });
await p.waitForTimeout(600);
await p.screenshot({ path: shot('2-map.png') });
// build terminals and a shipyard through the API, as the scripted company does
const setup = await p.evaluate(() => {
  const { Sim } = window.wakeline, s = window.wakeline.state;
  const site = (o, type, minDepth, other) => { let best = null, bd = 1e9; for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) { const x = o.x + dx, y = o.y + dy; if (Sim.placeCheck(s, type, x, y)) continue; const b = Sim.berthFor(s, x, y); if (s.depth[b] < minDepth) continue; if (other != null && !Sim.findPath(s, b, other, minDepth >= 2 ? 2 : 1)) continue; const d = Math.hypot(dx, dy); if (d < bd && d <= (Sim.BUILD[type].radius || 3) + 1) { bd = d; best = [x, y]; } } return best; };
  const towns = [...s.towns].sort((a, b) => b.pop - a.pop);
  const out = { routes: [] };
  for (let i = 0; i < towns.length && out.routes.length < 2; i++) for (let j = i + 1; j < towns.length && out.routes.length < 2; j++) {
    const a = towns[i], b2 = towns[j]; const d = Math.hypot(a.x - b2.x, a.y - b2.y); if (d < 15 || d > 60) continue;
    const pa = site(a, 'paxterm', 2); if (!pa) continue; const ta = Sim.build(s, 'paxterm', ...pa).term;
    const pb = site(b2, 'paxterm', 2, ta.berth); if (!pb) { Sim.demolish(s, ta.id); continue; } const tb = Sim.build(s, 'paxterm', ...pb).term;
    if (!s.terms.some(t => t.type === 'depot' && Sim.findPath(s, t.berth, ta.berth, 2))) { const pd = site(a, 'depot', 2, ta.berth); if (pd) Sim.build(s, 'depot', ...pd); }
    out.routes.push([ta.id, tb.id, a.name, b2.name]);
  }
  const rig = s.inds.find(o => o.type === 'oilrig'), ref = s.inds.find(o => o.type === 'refinery');
  if (rig && ref) { const rt = Sim.termById(s, rig.term); const pr = site(ref, 'cargoterm', 2, rt.berth); if (pr) { const tr = Sim.build(s, 'cargoterm', ...pr).term; if (!s.terms.some(t => t.type === 'depot' && Sim.findPath(s, t.berth, rt.berth, 2))) { const pd = site(ref, 'depot', 2, rt.berth); if (pd) Sim.build(s, 'depot', ...pd); } out.oil = [rt.id, tr.id, rt.x, rt.y, tr.x, tr.y]; } }
  out.money = s.money; return out;
});
console.log('setup', JSON.stringify(setup));
check(setup.routes.length >= 1, 'terminals and a shipyard build through the API');
// open the first passenger route with real clicks: the route tool, then each terminal tile
// a point on screen over the tile, where the map itself (not a panel or the tray) takes the click
const screenOf = async (tx, ty) => p.evaluate(([tx, ty]) => { const m = window.wakeline; for (let sy = 60; sy < 800; sy += 3) for (let sx = 0; sx < 1366; sx += 3) { const t = m.R.pick(m.state, sx, sy); if (t && t.x === tx && t.y === ty) { const el = document.elementFromPoint(sx + 1, sy + 1); if (el && el.id === 'gl') return [sx + 1, sy + 1]; } } return null; }, [tx, ty]);
const r0 = setup.routes[0];
const pos = await p.evaluate(ids => ids.map(id => { const t = window.wakeline.Sim.termById(window.wakeline.state, id); return [t.x, t.y]; }), [r0[0], r0[1]]);
await p.click('[data-cat="route"]'); await p.click('#tray .tc >> nth=2');   // coastal ferry
// frame both terminals where the map itself takes the click (clear of the top bar, panels and the route tray)
let framed = false;
for (const zoom of [1.6, 2, 2.5, 3]) { for (const shift of [0, 0.15, -0.15, 0.3, -0.3]) {
  await p.evaluate(([a, b, zoom, shift]) => { const c = window.wakeline.R.cam, span = Math.hypot(a[0] - b[0], a[1] - b[1]) + 6; c.x = (a[0] + b[0]) / 2; c.z = (a[1] + b[1]) / 2 + span * shift; c.dist = Math.max(40, span * zoom); c.pitch = 1.5; c.yaw = 0; }, [...pos, zoom, shift]);
  await frames(p, 2);
  if ((await screenOf(...pos[0])) && (await screenOf(...pos[1]))) { framed = true; break; }
} if (framed) break; }
const clicked = [];
for (const t of pos) { const sp = await screenOf(...t); clicked.push(!!sp); if (!sp) { console.log('terminal off screen', t); continue; } await p.mouse.move(...sp); await p.waitForTimeout(60); await p.mouse.click(...sp); }
check(clicked.every(Boolean), 'both terminals of the first route are on screen to click');
await p.waitForTimeout(200);
await p.screenshot({ path: shot('3-route-draft.png') });
await p.keyboard.press('Enter');
await p.waitForTimeout(300);
console.log('after route tool: routes', await p.evaluate(() => window.wakeline.state.routes.map(r => r.name + ' ships ' + window.wakeline.state.ships.filter(x => x.route === r.id).length)));
// the route made by those clicks, and its first ship (bought from the route editor), must exist before the API takes over
const clickedRoute = await p.evaluate(ids => { const s = window.wakeline.state, r = s.routes.find(q => q.stops.length === 2 && q.stops.includes(ids[0]) && q.stops.includes(ids[1]));
  return r ? { id: r.id, ships: s.ships.filter(x => x.route === r.id).length } : null; }, [r0[0], r0[1]]);
check(clickedRoute && clickedRoute.ships >= 1, 'the route clicked on the map exists, with its first ship: ' + JSON.stringify(clickedRoute));
// the rest through the API, then let time run
await p.evaluate(setup => { const { Sim } = window.wakeline, s = window.wakeline.state;
  if (setup.routes[1]) { const r = Sim.createRoute(s, setup.routes[1].slice(0, 2), 'coastferry'); if (r.ok) Sim.buyShip(s, r.route.id); }
  if (setup.oil) { const r = Sim.createRoute(s, setup.oil.slice(0, 2), 'coaster'); if (r.ok) { Sim.buyShip(s, r.route.id); Sim.buyShip(s, r.route.id); } }
  for (const r of s.routes) Sim.buyShip(s, r.id);
  for (let k = 0; k < 300 * 14; k++) Sim.tick(s);
}, setup);
await p.keyboard.press('Escape');
const shipPos = await p.evaluate(() => { const s = window.wakeline.state; const sh = s.ships.find(x => x.state === 'sail') || s.ships[0]; return sh ? [sh.x, sh.y] : null; });
await p.evaluate(sp => { const c = window.wakeline.R.cam; c.x = sp[0]; c.z = sp[1]; c.dist = 14; c.pitch = 0.55; c.yaw = 0.7; }, shipPos);
await p.waitForTimeout(900);
await p.screenshot({ path: shot('4-ship-close.png') });
await p.evaluate(() => { const c = window.wakeline.R.cam; c.dist = 45; c.pitch = 0.85; });
await p.click('[data-panel="routes"]'); await p.waitForTimeout(500);
await p.screenshot({ path: shot('5-routes.png') });
await p.click('[data-panel="finance"]'); await p.waitForTimeout(300);
await p.screenshot({ path: shot('6-finance.png') });
await p.click('[data-panel="board"]'); await p.click('[data-panel="fleet"]'); await p.click('[data-panel="menu"]');
for (const o of ['depth', 'catchment', 'demand', 'profit']) { await p.selectOption('#ovl', o); await p.waitForTimeout(150); }
await p.selectOption('#ovl', 'depth'); await p.evaluate(() => { const c = window.wakeline.R.cam; c.dist = 110; c.pitch = 1.2; c.x = 50; c.z = 50; }); await p.waitForTimeout(400);
await p.screenshot({ path: shot('7-depth.png') });
await p.selectOption('#ovl', '');
// inspector on a terminal and a ship, dredge drag, build click
const tpos = await p.evaluate(() => { const s = window.wakeline.state; const t = s.terms.find(x => x.type === 'paxterm'); return [t.x, t.y]; });
await p.evaluate(tp => { const c = window.wakeline.R.cam; c.x = tp[0]; c.z = tp[1]; c.dist = 22; c.pitch = 0.8; c.yaw = -0.4; window.wakeline.select({ x: tp[0], y: tp[1] }); }, tpos);
await p.waitForTimeout(500);
await p.screenshot({ path: shot('8-terminal.png') });
await p.evaluate(() => { const s = window.wakeline.state; window.wakeline.select({ ship: s.ships[0].id }); });
await p.waitForTimeout(300);
// save code round trip
await p.click('[data-panel="menu"]'); await p.click('#mk'); await p.waitForFunction(() => document.querySelector('#code').value.length > 10);
const before = await p.evaluate(() => [window.wakeline.state.ships.length, Math.round(window.wakeline.state.money)]);
await p.click('#ld'); await p.waitForTimeout(500);
const after = await p.evaluate(() => [window.wakeline.state.ships.length, Math.round(window.wakeline.state.money)]);
console.log('save code', (await p.$eval('#code', e => e.value.length)), 'before', before, 'after', after);
check(before[0] === after[0], 'save code round trip keeps the fleet');
const st = await p.evaluate(() => { const s = window.wakeline.state; return { money: Math.round(s.money), ships: s.ships.length, delivered: s.delivered, last: s.last && s.last.profit, states: s.ships.map(x => x.state).join(',') }; });
console.log('state', JSON.stringify(st));
check(st.ships >= 1 && st.delivered > 0, 'ships deliver cargo: ' + JSON.stringify(st));
const fps = await p.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / 2); }; requestAnimationFrame(f); }));
console.log('fps (software GL)', fps);
finish(errs);
await b.close();
