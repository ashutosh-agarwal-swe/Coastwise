// Session 8: edge cases. Inspect every kind of thing, the bank, refused demolitions, selling every ship, deleting a
// busy route, running out of money, and resizing.
import { open, frames, campaign, summary, shot, verdict } from './lib.mjs';
const { b, p, errs } = await open();
const probs = [], note = (k, v) => console.log(k.padEnd(44), typeof v === 'string' ? v : JSON.stringify(v));
// problems the campaign helper finds after each month count too, with the month and what the company had just done
const keep = (label, found) => { for (const x of found) probs.push(`${label}, month ${x.month}: ${x.msg}${x.acts ? ' (after: ' + x.acts + ')' : ''}`); };
const audit = async label => { const bad = await p.evaluate(() => window.__ap.audit()); if (bad.length) probs.push(label + ': ' + bad.join(' ; ')); if (errs.length) probs.push(label + ': PAGE ERROR ' + errs.splice(0).join(' / ').slice(0, 500)); };
await p.evaluate(() => { const W = window.wakeline, s = W.Sim.create(14); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; window.__ap.firstSteps(s); document.querySelector('#speed [data-v="p"]').click(); });
keep('opening campaign', await campaign(p, 40));   // past the gentle start, so rivals are about
note('company', await summary(p));
// 1. inspect one of everything
const picks = await p.evaluate(() => { const s = window.wakeline.state, S = window.wakeline.Sim, out = [];
  const add = (label, sel) => sel && out.push([label, sel]);
  add('town', s.towns[0] && { x: s.towns[0].x, y: s.towns[0].y });
  for (const t of ['mine', 'refinery', 'oilrig', 'fishery', 'cannery']) { const o = s.inds.find(o => o.type === t); add(t, o && { x: o.x, y: o.y }); }
  const own = s.terms.find(t => !t.owner && !t.builtin && t.type !== 'depot'), yard = s.terms.find(t => t.type === 'depot'), rival = s.terms.find(t => t.owner), rig = s.terms.find(t => t.builtin);
  add('own terminal', own && { x: own.x, y: own.y }); add('shipyard', yard && { x: yard.x, y: yard.y }); add('rival terminal', rival && { x: rival.x, y: rival.y }); add('rig terminal', rig && { x: rig.x, y: rig.y });
  const lk = (s.locks || [])[0]; add('lock', lk && { x: lk.x, y: lk.y });
  const rp = [...s.rapid.keys()].find(i => s.rapid[i] === 1); add('rapids', rp != null && { x: rp % S.N, y: (rp / S.N) | 0 });
  const deep = [...s.depth.keys()].find(i => s.depth[i] > 6); add('deep sea', { x: deep % S.N, y: (deep / S.N) | 0 });
  const shore = [...s.depth.keys()].find(i => s.depth[i] < -0.5 && !s.occ[i]); add('shore', { x: shore % S.N, y: (shore / S.N) | 0 });
  add('own ship', s.ships[0] && { ship: s.ships[0].id }); add('rival ship', s.rivalShips[0] && { ship: s.rivalShips[0].id });
  const away = s.towns.find(t => !S.owns(s, t.x, t.y)); add('town on land not owned', away && { x: away.x, y: away.y });
  return out; });
for (const [label, sel] of picks) {
  await p.evaluate(sel => window.wakeline.select(sel), sel); await frames(p, 2);
  const panel = await p.evaluate(() => document.querySelector('#panel').innerText.split('\n').filter(Boolean).slice(0, 2).join(' · '));
  const btns = await p.$$eval('#panel button', bs => bs.map(b => b.id || b.textContent.trim()).filter(t => t && t !== '×'));
  note('inspect ' + label, panel + '  [' + btns.join(', ') + ']');
  await audit('inspect ' + label);
}
note('missing from this map', ['town', 'mine', 'refinery', 'oilrig', 'fishery', 'cannery', 'own terminal', 'shipyard', 'rival terminal', 'rig terminal', 'lock', 'rapids', 'deep sea', 'shore', 'own ship', 'rival ship', 'town on land not owned'].filter(k => !picks.some(([l]) => l === k)).join(', ') || 'nothing');
// 2. the bank, through the Finance panel
await p.evaluate(() => window.wakeline.openPanel('finance')); await frames(p, 2);
const m0 = await p.evaluate(() => window.wakeline.state.money);
await p.click('#borrow'); await frames(p, 2);
const m1 = await p.evaluate(() => ({ money: window.wakeline.state.money, loan: window.wakeline.state.loan }));
note('borrow', { before: Math.round(m0), after: Math.round(m1.money), loan: m1.loan });
const repay = p.locator('#repay'); if (await repay.count()) { await repay.click(); await frames(p, 2); }
note('repay', await p.evaluate(() => ({ money: Math.round(window.wakeline.state.money), loan: window.wakeline.state.loan, toast: [...document.querySelectorAll('#toasts > *')].slice(-1).map(e => e.innerText).join('') })));
await audit('bank');
// 3. demolish a terminal in use and a shipyard, from the inspector
const used = await p.evaluate(() => { const s = window.wakeline.state, t = s.terms.find(t => !t.owner && s.routes.some(r => r.stops.includes(t.id))); return { x: t.x, y: t.y }; });
await p.evaluate(sel => window.wakeline.select(sel), used); await frames(p, 2);
await p.click('#demo'); await frames(p, 2);
note('demolish a terminal in use', await p.evaluate(() => [...document.querySelectorAll('#toasts > *')].slice(-1).map(e => e.innerText).join('')));
await audit('demolish in use');
// 4. sell every ship on one route from the inspector, then delete a route with ships docked
const rid = await p.evaluate(() => window.wakeline.state.routes[0].id);
for (let k = 0; k < 12; k++) {
  const sid = await p.evaluate(rid => { const sh = window.wakeline.state.ships.find(x => x.route === rid); return sh ? sh.id : null; }, rid); if (sid == null) break;
  await p.evaluate(sid => window.wakeline.select({ ship: sid }), sid); await frames(p, 2);
  if (await p.locator('#sell').count()) { await p.click('#sell'); await frames(p, 2); } else { note('no sell button for ship', sid); break; }
}
note('route with no ships', await p.evaluate(rid => { const s = window.wakeline.state, r = s.routes.find(r => r.id === rid); return r ? r.name + ', ships: ' + s.ships.filter(x => x.route === rid).length : 'gone'; }, rid));
keep('route with no ships', await campaign(p, 2)); await audit('route with no ships');
const busy = await p.evaluate(() => { const s = window.wakeline.state; const t = s.terms.find(t => t.docked && t.docked.some(id => s.ships.some(x => x.id === id))); if (!t) return null; const sh = s.ships.find(x => t.docked.includes(x.id)); return sh.route; });
if (busy != null) { const r = await p.evaluate(rid => { const W = window.wakeline, out = W.Sim.deleteRoute(W.state, rid); return out.ok; }, busy); note('delete a route with a ship docked', r); keep('deleted busy route', await campaign(p, 2)); await audit('deleted busy route'); }
// 5. resize to a small laptop and a narrow window, open panels
for (const vp of [{ width: 1024, height: 640 }, { width: 760, height: 900 }, { width: 1366, height: 800 }]) {
  await p.setViewportSize(vp); await frames(p, 3);
  for (const pn of ['routes', 'finance', 'land']) { await p.evaluate(pn => window.wakeline.openPanel(pn), pn); await frames(p, 2); }
  const over = await p.evaluate(() => { const a = document.querySelector('#panel').getBoundingClientRect(), d = document.querySelector('#dock').getBoundingClientRect(), t = document.querySelector('#top').getBoundingClientRect();
    return { panelBottom: Math.round(a.bottom), dockTop: Math.round(d.top), panelTop: Math.round(a.top), topBottom: Math.round(t.bottom), overlapsDock: a.bottom > d.top + 1 && a.right > d.left && a.left < d.right, overlapsTop: a.top < t.bottom - 1 }; });
  note(`layout at ${vp.width}x${vp.height}`, over);
  await p.screenshot({ path: shot(`s8-${vp.width}.png`) });
  await audit('layout ' + vp.width);
}
// 6. run out of money with the loan maxed: three months in the red and the bank takes the fleet
await p.evaluate(() => { const W = window.wakeline, s = W.state; s.loan = W.Sim.LOAN_MAX; s.money = -2e6; W.openPanel(null); });
for (let k = 0; k < 4; k++) { await p.evaluate(() => { const W = window.wakeline; for (let i = 0; i < W.Sim.TPD * W.Sim.DPM; i++) W.Sim.tick(W.state); }); await frames(p, 3); }
note('game over', await p.evaluate(() => ({ over: window.wakeline.state.gameOver, modal: (document.querySelector('#modal').hidden ? '' : document.querySelector('#modal').innerText.slice(0, 200).replace(/\n/g, ' | ')) })));
await p.screenshot({ path: shot('s8-over.png') });
const btns = await p.$$eval('#modal button', bs => bs.map(b => b.id + ':' + b.textContent.trim()));
note('game over buttons', btns.join(', '));
const first = await p.$('#modal button'); if (first) { await first.click(); await frames(p, 3); }
note('after the first button', await summary(p));
await audit('after game over');
console.log('PROBLEMS', probs.length); for (const x of probs) console.log(' -', x.slice(0, 600));
console.log('PAGE ERRORS', errs.length); for (const e of [...new Set(errs)].slice(0, 8)) console.log(' -', e.slice(0, 400));
verdict([probs.length && probs.length + ' problems', errs.length && errs.length + ' page errors']);
await b.close();
