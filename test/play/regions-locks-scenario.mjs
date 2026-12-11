// Session 3: by clicks. A lock on rapids from the Build tray; a region from the Land panel and a pier in it; a ferry
// across the border; the end of a scenario.
import { open, frames, verdict } from './lib.mjs';
const { b, p, errs } = await open();
const say = (...a) => console.log(...a);
// Each step's outcome is checked, not only logged: a step that does not happen fails the session, and a step this seed
// cannot exercise (no rapids, no ferry pair) is reported as incomplete, which fails it too.
const fails = [], incomplete = [];
const expect = (ok, what) => { say((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fails.push(what); };
const toast = () => p.evaluate(() => [...document.querySelectorAll('#toasts > *')].slice(-1).map(e => e.innerText).join(''));
async function clickTile(x, y) {
  await p.evaluate(([x, y]) => { const W = window.wakeline, c = W.R.cam; c.x = x + 0.5; c.z = y + 0.5; c.dist = 24; W.openPanel(null); }, [x, y]); await frames(p, 3);
  const q = await p.evaluate(([x, y]) => { const R = window.wakeline.R, v = R.project(x + 0.5, Math.max(R.wl || 0, R.hAt(x + 0.5, y + 0.5)), y + 0.5); return [v.x, v.y]; }, [x, y]);
  await p.mouse.click(q[0], q[1]); await frames(p, 2);
}
async function tool(cat, name) { await p.click(`#tools [data-cat="${cat}"]`); await frames(p, 1); const c = p.locator('#tray .tc', { hasText: name }).first(); await c.click(); await frames(p, 1); }
await p.evaluate(() => { const W = window.wakeline, s = W.Sim.create(7); s.money = 3e6; W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; document.querySelector('#speed [data-v="p"]').click(); });
// 1. a lock on the first rapids
const rap = await p.evaluate(() => { const s = window.wakeline.state, S = window.wakeline.Sim; for (let i = 0; i < s.rapid.length; i++) if (s.rapid[i] === 1 && S.owns(s, i % S.N, (i / S.N) | 0) && !S.lockCheck(s, i % S.N, (i / S.N) | 0)) return [i % S.N, (i / S.N) | 0]; return null; });
if (rap) { await tool('build', 'Lock'); await clickTile(rap[0], rap[1]); const n = await p.evaluate(() => window.wakeline.state.locks.length); say('lock on rapids at', rap, ':', await toast(), '| locks now', n); expect(n === 1, 'a lock is built on the rapids by clicking'); }
else { say('no rapids with a lock site on the home coast of this map'); incomplete.push('no rapids to put a lock on'); }
// 2. buy a region from the Land panel, by clicking
await p.evaluate(() => window.wakeline.openPanel('land')); await frames(p, 2);
const target = await p.evaluate(() => { const S = window.wakeline.Sim, s = window.wakeline.state; return S.REGION_GRID.find(id => S.regionInfo(s, id).canBuy && s.towns.some(t => S.regionAt(t.x, t.y) === id)); });
await p.click(`[data-rg="${target}"]`); await frames(p, 2);
await p.click('#buyrg'); await frames(p, 2);
const owned = await p.evaluate(() => window.wakeline.state.regions.owned);
say('bought', target, ':', await toast(), '| owned', owned.join());
expect(!!target && owned.includes(target), 'a region with a town is bought from the Land panel');
// 3. a pier in the new region and one at home, a shipyard, and a ferry between them, all by clicks
const plan = await p.evaluate(id => { const W = window.wakeline, S = W.Sim, s = W.state;
  const pier = t => { for (let r = 1; r <= 5; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = t.x + dx, y = t.y + dy; if (!S.placeCheck(s, 'paxterm', x, y) && S.wetDepth(s.depth[S.berthFor(s, x, y)], 2)) return [x, y]; } return null; };
  for (const a of s.towns.filter(t => S.regionAt(t.x, t.y) === id)) { const pa = pier(a); if (!pa) continue;
    for (const h of s.towns.filter(t => S.regionAt(t.x, t.y) === 'c').sort((u, v) => Math.hypot(u.x - a.x, u.y - a.y) - Math.hypot(v.x - a.x, v.y - a.y))) { const ph = pier(h); if (!ph) continue;
      if (S.findPath(s, S.berthFor(s, ph[0], ph[1]), S.berthFor(s, pa[0], pa[1]), 2)) return { away: a.name, home: h.name, pa, ph }; } }
  return null; }, target);
if (!plan) { say('no ferry pair across the border on this map'); incomplete.push('no ferry pair across the border'); }
else {
  const before = await p.evaluate(() => window.wakeline.state.terms.filter(t => !t.owner && !t.builtin).length);
  await tool('build', 'Passenger terminal'); await clickTile(plan.pa[0], plan.pa[1]); say('pier in', plan.away, ':', await toast());
  await tool('build', 'Passenger terminal'); await clickTile(plan.ph[0], plan.ph[1]); say('pier in', plan.home, ':', await toast());
  const yard = await p.evaluate(ph => { const W = window.wakeline, S = W.Sim, s = W.state; for (let r = 1; r <= 8; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = ph[0] + dx, y = ph[1] + dy; if (!S.placeCheck(s, 'depot', x, y) && S.wetDepth(s.depth[S.berthFor(s, x, y)], 2) && S.findPath(s, S.berthFor(s, x, y), S.berthFor(s, ph[0], ph[1]), 2)) return [x, y]; } return null; }, plan.ph);
  await tool('build', 'Shipyard'); await clickTile(yard[0], yard[1]); say('shipyard:', await toast());
  await tool('route', 'Coastal ferry'); await clickTile(plan.ph[0], plan.ph[1]); await clickTile(plan.pa[0], plan.pa[1]);
  say('route tray:', await p.evaluate(() => (document.querySelector('#tray .trayside') || {}).innerText || '').then(t => t.replace(/\n+/g, ' | ')));
  expect(await p.evaluate(n => window.wakeline.state.terms.filter(t => !t.owner && !t.builtin).length === n + 3, before), 'two piers and a shipyard are built by clicking');
  await p.click('#rfin'); await frames(p, 2); say('route:', await toast());
  expect(await p.evaluate(() => window.wakeline.state.routes.length === 1 && window.wakeline.state.ships.length === 1), 'the ferry route opens with a ship');
  await p.evaluate(() => { const W = window.wakeline; for (let k = 0; k < W.Sim.TPD * W.Sim.DPM * 3; k++) W.Sim.tick(W.state); }); await frames(p, 3);
  const run = await p.evaluate(() => { const s = window.wakeline.state, r = s.routes[0]; return r ? { name: r.name, income: Math.round(r.lastIncome), delivered: s.delivered } : null; });
  say('three months on', JSON.stringify(run));
  expect(!!run && run.delivered > 0, 'the ferry across the border carries passengers');
}
// 4. the end of a scenario: won, then keep sailing
await p.evaluate(() => { const W = window.wakeline, s = W.Sim.create(W.Sim.SCENARIOS.ferry.seed, { scenario: 'ferry' }); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; s.cargoTotals = s.cargoTotals || {}; s.cargoTotals.pax = 20000; s.delivered = 20000; for (let k = 0; k < W.Sim.TPD * W.Sim.DPM; k++) W.Sim.tick(s); });
await frames(p, 4);
const end = await p.evaluate(() => { const md = document.querySelector('#modal'); return md.hidden ? '(no end screen)' : md.innerText.replace(/\n+/g, ' | ').slice(0, 220); });
say('scenario end:', end);
expect(await p.evaluate(() => { const s = window.wakeline.state; return !!(s.scenario && s.scenario.done); }), 'the scenario is won');
expect(/won/i.test(end), 'the scenario result dialog says it was won');
const keep = p.locator('#scok');
expect(await keep.count() === 1, 'the result dialog has a Keep sailing button');
if (await keep.count()) {
  await keep.click(); await frames(p, 3);
  const after = await p.evaluate(() => ({ hidden: document.querySelector('#modal').hidden, paused: window.wakeline.ui.paused, modal: window.wakeline.ui.modal }));
  say('after Keep sailing', JSON.stringify(after));
  expect(after.hidden && !after.modal, 'Keep sailing closes the dialog');
}
const audit = await p.evaluate(() => window.__ap.audit()); say('audit', JSON.stringify(audit));
say('PAGE ERRORS', errs.length); for (const e of [...new Set(errs)].slice(0, 8)) say(' -', e.slice(0, 400));
if (incomplete.length) say('INCOMPLETE: ' + incomplete.join('; '));
verdict([audit.length && audit.length + ' audit problems', errs.length && errs.length + ' page errors', fails.length && fails.length + ' steps failed: ' + fails.join('; '), incomplete.length && 'incomplete: ' + incomplete.join('; ')]);
await b.close();
