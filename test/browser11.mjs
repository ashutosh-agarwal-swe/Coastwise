// Pirates and the coast guard in the browser: the Coast guard tray buys a ship from a click on the water, the
// inspector shows coast guard ships, pirate boats and a held ship with its price, paying it frees the ship, and the
// Harbour board lists the towns losing patience. Also checks that the boats are drawn without errors.
import { launch, GAME_URL, shot, check, watchErrors, finish } from './lib/browser.mjs';
const b = await launch(), errs = [];
const frames = (p, n = 2) => p.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const p = await b.newPage({ viewport: { width: 1366, height: 800 } }); watchErrors(p, errs);
await p.route('**/fonts.googleapis.com/**', r => r.abort());
await p.goto(GAME_URL); await p.waitForTimeout(800);

// a cargo route with a pirate town beside it, and a raid
const info = await p.evaluate(() => {
  const W = window.wakeline, S = W.Sim, s = S.create(5); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; W.ui.guideKey = null;
  const g = s.suggest, c = g.cargo;
  const ca = S.build(s, 'cargoterm', c.ax, c.ay).term, cb = S.build(s, 'cargoterm', c.bx, c.by).term; S.build(s, 'depot', g.yx, g.yy); if (c.yx != null) S.build(s, 'depot', c.yx, c.yy);
  const r = S.createRoute(s, [ca.id, cb.id], c.ship).route; S.buyShip(s, r.id); S.buyShip(s, r.id);
  s.money = 5e6; s.month = 30;
  const mid = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 }, t = s.towns.slice().sort((a, b) => Math.hypot(a.x - mid.x, a.y - mid.y) - Math.hypot(b.x - mid.x, b.y - mid.y))[0];
  t.misses = 5; S.piratesMonthly(s);
  const v = s.ships[0], pb = s.pirates[0]; v.state = 'sail'; v.cargo = [{ c: 'fish', amt: 90, from: ca.id, tick: s.tick }]; pb.x = v.x; pb.y = v.y;
  S.attack(s, pb, v);
  document.querySelector('#speed [data-v="p"]').click();
  return { town: t.name, harbour: t.harbour, held: v.id, price: v.seized && v.seized.price, pirate: pb.id };
});
check(info.price > 0, `a pirate boat from ${info.town} holds a ship for $${info.price}`);

// the held ship's inspector: the price, and paying it
await p.evaluate(id => window.wakeline.select({ ship: id }), info.held); await frames(p, 3);
const held = await p.evaluate(() => ({ text: document.querySelector('#panel').innerText, btn: !!document.querySelector('#ransom') }));
check(/Held by pirates from/.test(held.text) && held.btn, 'the inspector says the ship is held and offers to pay for it');
await p.screenshot({ path: shot('b11-held.png') });
const m0 = await p.evaluate(() => window.wakeline.state.money);
await p.click('#ransom'); await frames(p, 3);
const paid = await p.evaluate(([id, m0]) => { const s = window.wakeline.state, sh = s.ships.find(x => x.id === id); return { free: !sh.seized, cost: Math.round(m0 - s.money) }; }, [info.held, m0]);
check(paid.free && paid.cost === info.price, `paying $${paid.cost} frees it`);

// the pirate boat's inspector
await p.evaluate(id => window.wakeline.select({ boat: id }), info.pirate); await frames(p, 3);
const pt = await p.evaluate(() => document.querySelector('#panel').innerText);
check(/Pirate boat/.test(pt) && new RegExp(info.town).test(pt), 'a pirate boat can be inspected: where it is from and what it is doing');

// the Coast guard tray: pick a tender, click the pirate town's water, buy it
await p.evaluate(() => { const W = window.wakeline; W.openPanel(null); });
await p.click('#tools [data-cat="guard"]'); await frames(p, 2);
const cards = await p.evaluate(() => [...document.querySelectorAll('#tray .tc b')].map(b => b.textContent));
check(cards.join() === 'Tender,Cutter,Patrol boat', 'the Coast guard tray offers ' + cards.join(', ') + ', weakest first');
await p.evaluate(() => [...document.querySelectorAll('#tray .tc')][0].click()); await frames(p, 2);
const at = await p.evaluate(h => { const W = window.wakeline, N = W.state.N, x = h % N + 0.5, y = Math.floor(h / N) + 0.5, c = W.R.cam; c.x = x; c.z = y; c.dist = 20; return { x, y }; }, info.harbour);
await frames(p, 4);
const pt2 = await p.evaluate(a => { const W = window.wakeline, v = W.R.project(a.x, W.R.wl || 0, a.y); return [v.x, v.y]; }, at);
await p.mouse.click(pt2[0], pt2[1]); await frames(p, 2);
const tray = await p.evaluate(() => ({ side: (document.querySelector('#tray .trayside') || {}).innerText || '', enabled: !document.querySelector('#gfin').disabled }));
check(/Patrol around/.test(tray.side) && tray.enabled, 'a click on open water sets a patrol: ' + tray.side.split('\n')[0]);
await p.screenshot({ path: shot('b11-tray.png') });
const before = await p.evaluate(() => window.wakeline.state.guards.filter(g => !g.owner).length);
await p.click('#gfin'); await frames(p, 3);
const bought = await p.evaluate(() => { const W = window.wakeline, g = W.state.guards.filter(x => !x.owner); return { n: g.length, sel: W.ui.sel && W.ui.sel.boat, text: document.querySelector('#panel').innerText }; });
check(bought.n === before + 1 && bought.sel && /Patrolling/.test(bought.text) && /Sell/.test(bought.text), 'Buy puts a tender on the water and opens its inspector');

// it shows in the fleet, and the board lists the town losing patience
await p.evaluate(() => window.wakeline.openPanel('fleet')); await frames(p, 2);
const fleet = await p.evaluate(() => document.querySelector('#panel').innerText);
check(/Coast guard/.test(fleet) && /Tender 1/.test(fleet), 'the Fleet panel lists coast guard ships');
await p.evaluate(() => window.wakeline.openPanel('board')); await frames(p, 2);
const board = await p.evaluate(() => document.querySelector('#panel').innerText);
check(/Towns losing patience/.test(board) && new RegExp(info.town + ': 5 missed').test(board) && /pirates: \d boat/.test(board), 'the Harbour board lists the towns losing patience, and which have pirates');

// run a while with the boats drawn: no errors
await p.evaluate(() => { window.wakeline.openPanel(null); document.querySelector('#speed [data-v="4"]').click(); });
await p.waitForTimeout(3000);
await p.screenshot({ path: shot('b11-running.png') });
finish(errs);
await b.close();
