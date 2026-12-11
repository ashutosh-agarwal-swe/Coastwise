// Session 2: a new player who only clicks: First steps card, Show me, tray cards, the map, Routes, Open route + buy ship
import { open, frames, shot, verdict } from './lib.mjs';
const seed = +(process.argv[2] || 5);
const { b, p, errs } = await open();
const log = (...a) => console.log(...a);
await p.evaluate(sd => { const W = window.wakeline; W.start(W.Sim.create(sd)); document.querySelector('#modal').hidden = true; W.ui.modal = null; }, seed);
await frames(p, 3);
const card = () => p.evaluate(() => { const g = document.querySelector('#guide'); return g && !g.hidden ? g.innerText.replace(/\n+/g, ' | ') : '(no card)'; });
// centre the camera on a tile, then click it where it shows on screen
async function clickTile(x, y) {
  await p.evaluate(([x, y]) => { const c = window.wakeline.R.cam; c.x = x + 0.5; c.z = y + 0.5; c.dist = 24; }, [x, y]);
  await frames(p, 3);
  const q = await p.evaluate(([x, y]) => { const R = window.wakeline.R; const v = R.project(x + 0.5, Math.max(R.wl || 0, R.hAt(x + 0.5, y + 0.5)), y + 0.5); return v && [v.x, v.y]; }, [x, y]);
  const hit = await p.evaluate(([X, Y]) => { const e = document.elementFromPoint(X, Y); return e ? e.tagName + '#' + e.id : 'none'; }, q);
  if (hit !== 'CANVAS#gl') log('   (click at', x, y, 'lands on', hit, ')');
  await p.mouse.click(q[0], q[1]); await frames(p, 2);
}
async function pickCard(name) { const c = p.locator('#tray .tc', { hasText: name }).first(); if (!(await c.count())) { log('   no card', name); return false; } await c.click(); await frames(p, 1); return true; }
async function showMe() { const bt = p.locator('#guide button[data-cat]'); if (await bt.count()) { await bt.click({ timeout: 5000 }).catch(e => log('   show me: ' + e.message.split('\n')[0])); await frames(p, 2); } }
const marks = () => p.evaluate(() => { const s = window.wakeline.state, n = window.wakeline.Sim.guideNext(s); return n && n.at ? n.at(s) : []; });
const shipName = () => p.evaluate(() => { const s = window.wakeline.state, g = s.suggest; const n = window.wakeline.Sim.guideNext(s); const k = n.id === 'route' || n.id === 'first' ? g.ship : g.cargo.ship; return window.wakeline.Sim.SHIPS[k].name; });
const nextId = () => p.evaluate(() => { const n = window.wakeline.Sim.guideNext(window.wakeline.state); return n ? n.id : null; });
const toastText = () => p.evaluate(() => [...document.querySelectorAll('#toasts > *')].map(e => e.innerText).slice(-2).join(' / '));
async function runFor(days) { await p.evaluate(d => { const W = window.wakeline, S = W.Sim; for (let k = 0; k < S.TPD * d; k++) S.tick(W.state); }, days); await frames(p, 3); }
for (let guard = 0; guard < 16; guard++) {
  const id = await nextId(); log(`[${id}]`, await card()); if (!id) break;
  if (id === 'pier' || id === 'pier2' || id === 'yard' || id === 'cterms') {
    await showMe();
    const ms = await marks(); if (!ms.length) { log('   no marks'); break; }
    const [x, y] = ms[0];
    const yard = id === 'yard' || (id === 'cterms' && await p.evaluate(([x, y]) => { const c = window.wakeline.state.suggest.cargo; return c.yx === x && c.yy === y; }, [x, y]));
    if (!(await pickCard(yard ? 'Shipyard' : id === 'cterms' ? 'Cargo terminal' : 'Passenger terminal'))) break;
    await clickTile(x, y);
    await runFor(2); log('   built?', await toastText());
    if (id === 'cterms') log('   card now:', await card());
  } else if (id === 'route' || id === 'cargo') {
    await showMe();
    const name = await shipName(); if (!(await pickCard(name))) break;
    const ends = await p.evaluate(id => { const s = window.wakeline.state, g = s.suggest; const want = id === 'route' ? [[g.ax, g.ay], [g.bx, g.by]] : [[g.cargo.ax, g.cargo.ay], [g.cargo.bx, g.cargo.by]];
      return want.map(([x, y]) => { const t = s.terms.find(t => !t.owner && Math.max(Math.abs(t.x - x), Math.abs(t.y - y)) <= 4 && t.type === (id === 'route' ? 'paxterm' : 'cargoterm')); return t ? [t.x, t.y] : [x, y]; }); }, id);
    for (const [x, y] of ends) await clickTile(x, y);
    log('   tray:', await p.evaluate(() => (document.querySelector('#tray .trayside') || {}).innerText || '').then(t => t.replace(/\n+/g, ' | ')));
    const fin = p.locator('#rfin'); if (await fin.count() && await fin.isEnabled()) { await fin.click(); await frames(p, 2); } else { log('   cannot finish the route'); break; }
    await runFor(2); log('   after:', await toastText());
  } else { await runFor(id === 'first' ? 20 : 60); }
}
log('final step', await nextId(), '| money', await p.evaluate(() => Math.round(window.wakeline.state.money)), '| routes', await p.evaluate(() => window.wakeline.state.routes.map(r => r.name + ' ' + r.shipType).join('; ')));
await p.screenshot({ path: shot('s2-' + seed + '.png') });
log('audit', JSON.stringify(await p.evaluate(() => window.__ap.audit())));
log('PAGE ERRORS', errs.length); for (const e of [...new Set(errs)].slice(0, 8)) log(' -', e.slice(0, 500));
const left = await nextId(), audit = await p.evaluate(() => window.__ap.audit());
verdict([left && 'First steps stopped at ' + left, audit.length && audit.length + ' audit problems', errs.length && errs.length + ' page errors']);
await b.close();
