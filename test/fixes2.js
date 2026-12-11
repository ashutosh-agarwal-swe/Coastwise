// First steps that follow what was
// built, supply links that follow stop orders, route lengths after a channel changes, fish lots, the planner's
// upkeep, demolition refunds in the accounts, and "a profitable year" as the last 12 months.
const check = require('./lib/check.cjs');
const S = require('../sim.js'), W = S.sized(220), W1 = S.sized(100);
const ticks = (Wx, s, n) => { for (let k = 0; k < n; k++) Wx.tick(s); };
const step = (s, id) => s.guide.done.includes(id);

// ---- 2. the two ferry terminals built the other way round: step 2 points at the town still without one
{
  const s = W.create(5); s.money = 1e6; const g = s.suggest, n = W.GUIDE;
  const towns = [s.towns.find(t => t.id === g.a).name, s.towns.find(t => t.id === g.b).name];
  W.build(s, 'paxterm', g.bx, g.by); W.checkGuide(s);
  const st2 = n.find(x => x.id === 'pier2'), text = st2.text(s), at = st2.at(s);
  check(step(s, 'pier') && text.includes(towns[0]) && at.length === 1 && at[0][0] === g.ax && at[0][1] === g.ay,
    `with the first terminal built in ${towns[1]} (${g.bx}, ${g.by}), step 2 asks for one in ${towns[0]} and marks (${g.ax}, ${g.ay}): "${text}"`);
  const r = W.build(s, 'paxterm', at[0][0], at[0][1]); W.checkGuide(s);
  check(r.ok && step(s, 'pier2'), 'building on that mark completes step 2');
  const t = W.create(5); t.money = 1e6; const h = t.suggest; W.build(t, 'paxterm', h.ax, h.ay); W.checkGuide(t);
  const at2 = W.GUIDE.find(x => x.id === 'pier2').at(t);
  check(at2.length === 1 && at2[0][0] === h.bx && at2[0][1] === h.by, 'built the usual way round, step 2 still marks the second town');
}

// ---- 3. a cargo route whose ship cannot reach the first shipyard: step 6 waits for the second one
{
  const s = W.create(18); s.money = 1e6; const g = s.suggest, c = g.cargo;
  W.build(s, 'depot', g.yx, g.yy); W.build(s, 'cargoterm', c.ax, c.ay); W.build(s, 'cargoterm', c.bx, c.by);
  s.guide.done = ['pier', 'pier2', 'yard', 'route', 'first']; W.checkGuide(s);
  const st = W.GUIDE.find(x => x.id === 'cterms'), text = st.text(s), marks = st.at(s);
  check(c.yx != null && !step(s, 'cterms') && /shipyard/i.test(text) && marks.some(([x, y]) => x === c.yx && y === c.yy),
    `seed 18: with both cargo terminals built but no shipyard the ${S.SHIPS[c.ship].name.toLowerCase()} can sail from, the step is not done and says so: "${text}"`);
  const r0 = W.createRoute(s, [s.terms.find(t => t.x === c.ax && t.y === c.ay).id, s.terms.find(t => t.x === c.bx && t.y === c.by).id], c.ship);
  const b0 = r0.ok ? W.buyShip(s, r0.route.id) : r0;
  W.build(s, 'depot', c.yx, c.yy); W.checkGuide(s);
  const b1 = W.buyShip(s, r0.route.id);
  check(!b0.ok && /shipyard/.test(b0.msg) && step(s, 'cterms') && b1.ok, 'with the marked second shipyard built, the step is done and the ship can be bought');
}

// ---- 4. supply links: a route told to load and unload nothing serves no link
{
  const s = W1.create(1); s.money = 1e7; const g = s.suggest, c = g.cargo;
  W1.build(s, 'depot', g.yx, g.yy); if (c.yx != null) W1.build(s, 'depot', c.yx, c.yy);
  const a = W1.build(s, 'cargoterm', c.ax, c.ay).term, b = W1.build(s, 'cargoterm', c.bx, c.by).term;
  const r = W1.createRoute(s, [a.id, b.id], c.ship).route; W1.buyShip(s, r.id);
  const before = W1.chainLinks(s).filter(l => l.served).length;
  W1.setOrder(s, r.id, 0, { load: [], unload: [] }); W1.setOrder(s, r.id, 1, { load: [], unload: [] });
  const after = W1.chainLinks(s).filter(l => l.served).length;
  W1.setOrder(s, r.id, 0, { load: [c.cargo], unload: [] }); W1.setOrder(s, r.id, 1, { load: [], unload: [c.cargo] });
  const just = W1.chainLinks(s).filter(l => l.served);
  check(before > 0 && after === 0, `seed 1: the supply overlay showed ${before} served links; with every stop told to load and unload nothing it shows none`);
  check(just.length > 0 && just.every(l => l.c === c.cargo), `loading only ${c.cargo} at the first stop and unloading it at the second lights only ${c.cargo} links (${just.length})`);
}

// ---- 5. building up land beside a route: its length follows the detour
{
  const s = W.create(5, { sandbox: true }); s.money = 1e9; const g = s.suggest;
  W.build(s, 'depot', g.yx, g.yy); const a = W.build(s, 'paxterm', g.ax, g.ay).term, b = W.build(s, 'paxterm', g.bx, g.by).term;
  const r = W.createRoute(s, [a.id, b.id], g.ship).route, l0 = r.len;
  const f = W.fill(s, [[102, 78]]);
  const fresh = W.routeLen(s, r);
  check(f.ok && fresh > l0 + 1 && Math.abs(r.len - fresh) < 1e-9, `seed 5 sandbox: after building up (102, 78) the route is ${fresh.toFixed(3)} tiles round, and its stored length follows (was ${l0.toFixed(3)})`);
}

// ---- 6. fish loaded on different days are separate lots, each paid by its own age
{
  const s = W1.create(5); s.money = 1e7; const g = s.suggest, c = g.cargo;
  W1.build(s, 'depot', g.yx, g.yy); if (c.yx != null) W1.build(s, 'depot', c.yx, c.yy);
  const a = W1.build(s, 'cargoterm', c.ax, c.ay).term, b = W1.build(s, 'cargoterm', c.bx, c.by).term;
  const r = W1.createRoute(s, [a.id, b.id], c.ship).route; W1.buyShip(s, r.id);
  W1.setOrder(s, r.id, 0, { full: true, maxWait: 30 });
  let merged = false, lots = 0;
  for (let k = 0; k < W1.TPD * 60; k++) { W1.tick(s); for (const sh of s.ships) { const fish = sh.cargo.filter(pk => pk.c === c.cargo); lots = Math.max(lots, fish.length); const days = fish.map(pk => Math.floor(pk.tick / W1.TPD)); if (new Set(days).size !== days.length) merged = true; } }
  check(c.cargo === 'fish' && lots > 1 && !merged, `seed 5: fish taken on during a full-load wait at ${a.name} keeps one lot per loading day (up to ${lots} lots aboard), never merged into an older lot`);
}

// ---- 7. the planner charges what the accounts charge for terminal upkeep
{
  const s = W1.create(5); s.money = 1e7; s.delivered = 1e6; const c = s.suggest.cargo;
  const a = W1.build(s, 'cargoterm', c.ax, c.ay).term, b = W1.build(s, 'cargoterm', c.bx, c.by).term;
  const e0 = W1.estimateRoute(s, [a, b], c.ship).upkeep;
  W1.addBerth(s, a.id); const e1 = W1.estimateRoute(s, [a, b], c.ship).upkeep;
  const deep = W1.deepBerth(s, b.id); const e2 = W1.estimateRoute(s, [a, b], c.ship).upkeep;
  check(e0 === 700 && e1 === 850 && (!deep.ok || e2 === 1050) && e2 === W1.termUpkeep(a) + W1.termUpkeep(b), `the planner's terminal upkeep: $${e0}, $${e1} with a second berth${deep.ok ? `, $${e2} with a deep-water berth` : ''}, the same sum the monthly accounts charge`);
}

// ---- 9. a demolition refund shows in the month's accounts
{
  const s = W1.create(3); s.money = 1e6; const g = s.suggest;
  const t = W1.build(s, 'paxterm', g.ax, g.ay).term, m0 = s.money, r = W1.demolish(s, t.id);
  check(r.ok && s.money - m0 === 3750 && s.month0.refunds === 3750, 'demolishing a $15,000 passenger terminal refunds $3,750 and records it in the month\'s accounts');
}

// ---- 12. "a profitable year" is the last 12 months
{
  const r = { hist: [] }; for (let k = 0; k < 13; k++) (W1.pushMonthForTest || ((q, p) => { q.hist.push(p); }))(r, k === 0 ? 5000 : -100);
  check(r.hist.length === 12 && W1.trailingYear(r) === -1200, 'a profit 13 months ago no longer counts: twelve months of -$100 make a losing year, whatever came before');
  const s = W1.create(3); s.routes = Array.from({ length: 5 }, (_, k) => ({ id: k + 1, created: 0, yearProfit: -50, hist: Array(12).fill(10) })); s.month = 13;
  check(W1.CHALLENGES.find(c => c.id === 'black').test(s), 'All in the black reads the last 12 months (all in profit here), not the smoothed pace');
  // the monthly accounts fill the history, keeping 12
  const t = W1.create(5); t.money = 1e7; const g = t.suggest; W1.build(t, 'depot', g.yx, g.yy);
  const a = W1.build(t, 'paxterm', g.ax, g.ay).term, b = W1.build(t, 'paxterm', g.bx, g.by).term, rr = W1.createRoute(t, [a.id, b.id], g.ship).route; W1.buyShip(t, rr.id);
  ticks(W1, t, W1.TPD * W1.DPM * 14);
  check(rr.hist.length === 12, 'each route keeps its last 12 monthly results');
}
