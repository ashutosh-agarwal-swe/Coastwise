// Found by playing (2026-12-09): the inspector on terminals that are not yours, clicking a rival's ship, the First
// steps card's "1 of 2 built", and the layout on a phone.
import { launch, GAME_URL, shot, check, watchErrors, finish } from './lib/browser.mjs';
const b = await launch();
const frames = (p, n = 2) => p.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const p = await b.newPage({ viewport: { width: 1366, height: 800 } }); const errs = watchErrors(p);
await p.route('**/fonts.googleapis.com/**', r => r.abort());
await p.goto(GAME_URL); await p.waitForTimeout(800);
await p.evaluate(() => { const W = window.wakeline, s = W.Sim.create(5); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; document.querySelector('#speed [data-v="p"]').click(); });
// an oil rig's own terminal and a rival's terminal open in the inspector without an error, and without Demolish
const inspected = await p.evaluate(async () => {
  const W = window.wakeline, s = W.state, S = W.Sim, out = {};
  const rig = s.terms.find(t => t.builtin); W.select({ x: rig.x, y: rig.y });
  await new Promise(r => requestAnimationFrame(r)); out.rig = [document.querySelector('#panel h2').textContent, !!document.querySelector('#demo')];
  const g = s.suggest, t = S.build(s, 'paxterm', g.ax, g.ay).term;
  s.rivals.push({ id: -1, name: 'Northstar Lines', color: '#1971c2', routes: [], money: 1e6 }); t.owner = -1;
  W.select({ x: t.x, y: t.y }); await new Promise(r => requestAnimationFrame(r)); out.rival = [document.querySelector('#panel h2').textContent, !!document.querySelector('#demo')];
  t.owner = undefined; s.rivals.pop();
  return out;
});
check(inspected.rig[0] && !inspected.rig[1] && inspected.rival[0] && !inspected.rival[1], `an oil rig's terminal (${inspected.rig[0]}) and a rival's terminal (${inspected.rival[0]}) open in the inspector, with no Demolish button`);
check(!errs.length, 'and without an error' + (errs.length ? ': ' + errs[0].slice(0, 200) : ''));
// a rival's ship, clicked on the map, says whose it is
const rv = await p.evaluate(() => { const W = window.wakeline, s = W.state, g = s.suggest;
  s.rivals.push({ id: -1, name: 'Northstar Lines', color: '#1971c2', routes: [], money: 1e6 });
  let x = g.ax, y = g.ay; for (let r = 1; r < 12; r++) { const i = W.Sim.idx(g.ax + r, g.ay); if (s.depth[i] > 2) { x = g.ax + r; break; } }
  s.rivalShips.push({ id: 7777, owner: -1, route: 999, type: 'coastferry', name: 'x', x: x + 0.5, y: y + 0.5, px: x + 0.5, py: y + 0.5, hd: 0, state: 'sail', si: 0, cargo: [], path: null, pi: 0, t: 0, wait: 0 });
  const c = W.R.cam; c.x = x + 0.5; c.z = y + 0.5; c.dist = 20; W.openPanel(null); return [x, y]; });
await frames(p, 3);
const q = await p.evaluate(([x, y]) => { const v = window.wakeline.R.project(x + 0.5, window.wakeline.R.wl || 0, y + 0.5); return [v.x, v.y]; }, rv);
await p.mouse.click(q[0], q[1]); await frames(p, 2);
const shipPanel = await p.evaluate(() => document.querySelector('#panel').innerText);
check(/Northstar Lines/.test(shipPanel) && /A rival line's ship/.test(shipPanel) && !/has been sold/.test(shipPanel), 'clicking a rival ship on the map shows whose it is');
await p.evaluate(() => { const s = window.wakeline.state; s.rivalShips = s.rivalShips.filter(x => x.id !== 7777); s.rivals.pop(); window.wakeline.openPanel(null); });
// the First steps card counts the cargo terminals as they are built
const card = await p.evaluate(async () => {
  const W = window.wakeline, S = W.Sim, s = W.state, g = s.suggest, c = g.cargo;
  S.build(s, 'paxterm', g.bx, g.by); S.build(s, 'depot', g.yx, g.yy);
  const r = S.createRoute(s, [s.terms.find(t => t.x === g.ax && t.y === g.ay).id, s.terms.find(t => t.x === g.bx && t.y === g.by).id], g.ship); S.buyShip(s, r.route.id);
  for (let k = 0; k < 4000 && !s.guide.done.includes('first'); k++) S.tick(s);
  S.build(s, 'cargoterm', c.ax, c.ay); for (let k = 0; k < S.TPD; k++) S.tick(s);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  return document.querySelector('#guide').innerText;
});
check(/\(1 of 2 built\)/.test(card), 'the First steps card shows "1 of 2 built" after the first cargo terminal');
finish(errs);
await p.close();

// a phone: a compact top bar, a First steps strip that leaves the middle of the map clear, panels it does not cover,
// and touch instructions
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const m = await ctx.newPage(); const errs2 = watchErrors(m);
await m.route('**/fonts.googleapis.com/**', r => r.abort());
await m.goto(GAME_URL); await m.waitForTimeout(800);
await m.evaluate(() => { const W = window.wakeline; W.start(W.Sim.create(5)); document.querySelector('#modal').hidden = true; W.ui.modal = null; });
await frames(m, 3);
const lay = await m.evaluate(() => { const r = sel => document.querySelector(sel).getBoundingClientRect(); return { top: r('#top').bottom, guide: [r('#guide').top, r('#guide').bottom], status: document.querySelector('#status').textContent }; });
check(lay.top < 200, `on a phone the top bar ends at ${Math.round(lay.top)} px (it was 266)`);
check(lay.guide[1] < 844 / 2 - 40, `the First steps strip ends at ${Math.round(lay.guide[1])} px, clear of the middle of the map where Show me puts the place to build`);
check(/^Tap to use the tool/.test(lay.status), 'the status line gives touch instructions');
await m.evaluate(() => window.wakeline.openPanel('routes')); await frames(m, 2);
check(await m.evaluate(() => getComputedStyle(document.querySelector('#guide')).display === 'none'), 'an open panel is not covered by the First steps card');
await m.screenshot({ path: shot('phone-panel.png') });
finish(errs2);
await b.close();
