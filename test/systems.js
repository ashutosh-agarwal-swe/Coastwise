// Version 0.2 systems: tides, rapids and locks, pilots, route orders and timetables, fares, rivals that build
// their own terminals, first steps, challenges, scenarios, supply chains and the deep-water payback target.
const check = require('./lib/check.cjs');
const Sim = require('../sim.js');
const { N, idx, TPD, DPM } = Sim;
const month = (s, n = 1) => { for (let k = 0; k < TPD * DPM * n; k++) Sim.tick(s); };

// a company on the guaranteed first route, with money to spare
function firstRoute(seed, shipType = 'coastferry', ships = 1) {
  const s = Sim.create(seed); s.money = 5e6;
  const g = Sim.mapGuarantees(s);
  const A = Sim.build(s, 'paxterm', g.route.a.x, g.route.a.y).term, B = Sim.build(s, 'paxterm', g.route.b.x, g.route.b.y).term;
  let yard = null;
  for (let dy = -8; dy <= 8 && !yard; dy++) for (let dx = -8; dx <= 8 && !yard; dx++) { const x = g.route.a.x + dx, y = g.route.a.y + dy; if (!Sim.placeCheck(s, 'depot', x, y) && Sim.wetDepth(s.depth[Sim.berthFor(s, x, y)], 2) && Sim.findPath(s, Sim.berthFor(s, x, y), A.berth, 2)) yard = Sim.build(s, 'depot', x, y); }
  const r = Sim.createRoute(s, [A.id, B.id], shipType).route;
  for (let k = 0; k < ships; k++) Sim.buyShip(s, r.id);
  return { s, A, B, r };
}

// ---- tides
{
  const s = Sim.create(3), vals = [];
  for (let k = 0; k < Sim.TIDE_PERIOD * 2; k++) { vals.push(Sim.tide(s)); s.tick++; }
  check(Math.max(...vals) > Sim.TIDE_MAX * 0.98 && Math.min(...vals) < 0.1, 'at spring tides the tide runs from near 0 to about ' + Sim.TIDE_MAX + ', once every two days');
  const highAt = day => { let m = 0; for (let k = 0; k < Sim.TIDE_PERIOD; k++) m = Math.max(m, Sim.tide({ tick: Math.round(day * Sim.TPD) - Sim.TIDE_PERIOD / 2 + k })); return m; };
  check(Math.abs(highAt(Sim.LUNAR_HALF / 2) - Sim.TIDE_MAX * Sim.NEAP) < 0.02 && Math.abs(highAt(Sim.LUNAR_HALF) - Sim.TIDE_MAX) < 0.02,
    `a week after spring tides, neap high water is only ${(Sim.TIDE_MAX * Sim.NEAP).toFixed(2)}, and the springs come back every ${Sim.LUNAR_HALF} days`);
  let tidal = -1, from = -1;
  for (let i = 0; i < N * N && tidal < 0; i++) {
    if (!Sim.tidalTile(s, i, 2) || s.depth[i] > 1.85) continue;
    const x = i % N, y = (i / N) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (Sim.inMap(X, Y) && s.depth[idx(X, Y)] >= 2) { tidal = i; from = idx(X, Y); break; } }
  }
  check(tidal >= 0, 'maps have tidal water: too shallow for coastal ships at low water, deep enough at high water');
  const f = firstRoute(3), sh = f.s.ships[0];
  f.r.pilot = false;
  sh.state = 'sail'; sh.path = Int32Array.of(from, tidal, from); sh.pi = 0; sh.t = 0;
  while (Sim.tide(f.s) > 0.1) f.s.tick++;
  Sim.tick(f.s);
  check(sh.hold === 'tide' && sh.pi === 0, 'a ship waits at anchor for the tide');
  let waited = 0; while (sh.pi === 0 && waited < 10) { Sim.tick(f.s); waited++; }
  check(sh.pi >= 1 && waited <= Sim.TIDE_PERIOD, 'and crosses when the tide comes in (' + waited + ' ticks later)');
}

// ---- rapids and locks
{
  const f = firstRoute(1, 'riverferry', 2), s = f.s;
  let c = -1; for (let i = 0; i < N * N; i++) if (s.rapid[i] === 1 && s.depth[i] >= 0.6) { c = i; break; }
  check(c >= 0, 'rivers have rapids');
  const x = c % N, y = (c / N) | 0, ew = s.depth[c - 1] >= 0.6, a = ew ? c - 1 : c - N, b = ew ? c + 1 : c + N;
  check(!Sim.findPath(s, a, b, 1), 'no ship can pass the rapids');
  check(/rapids/.test(Sim.lockCheck(s, 2, 2) || ''), 'a lock needs rapids');
  const bank = ew ? c - N : c - 1;
  if (s.rapid[bank]) check(/middle/.test(Sim.lockCheck(s, bank % N, (bank / N) | 0) || ''), 'a lock goes in the middle of the river, not on the bank');
  const money = s.money, r = Sim.buildLock(s, x, y);
  check(r.ok && s.money === money - Sim.LOCK.cost && !!Sim.findPath(s, a, b, 1), 'a lock opens the river for $' + Sim.LOCK.cost.toLocaleString());
  check(!Sim.findPath(s, a, b, 3), 'locks take small craft and coastal ships, not big ships');
  // two ships reach the lock together: one goes through, the other waits its turn
  const [s1, s2] = s.ships; f.r.pilot = false;
  for (const sh of [s1, s2]) { sh.state = 'sail'; sh.path = Int32Array.of(a, c, b, c, a); sh.pi = 0; sh.t = 0; }
  while (Sim.tide(s) < 0.75) s.tick++;
  Sim.tick(s);
  const lk = s.locks[0];
  check(lk.passes === 1 && [s1.hold, s2.hold].every(h => h === 'lock'), 'one ship enters the lock and the other queues');
  let t = 0; while ((s1.pi < 2 || s2.pi < 1) && t < 40) { Sim.tick(s); t++; }
  check(lk.passes >= 2 && t >= Sim.LOCK.ticks, 'the second ship goes through after the first (' + t + ' ticks)');
  const day0 = s.month0.upkeep; for (let k = 0; k < TPD; k++) Sim.tick(s);
  check(s.month0.upkeep - day0 > Sim.LOCK.upkeep / DPM * 0.99, 'locks cost upkeep');
}

// ---- pilots
{
  const f = firstRoute(2, 'coastferry', 2); month(f.s, 3);
  check(f.s.last.pilots > 0 && f.s.last.pilots % Sim.PILOT_FEE[2] === 0, 'pilots charge $' + Sim.PILOT_FEE[2] + ' a call for coastal ships ($' + f.s.last.pilots + ' last month)');
  const g = firstRoute(2, 'coastferry', 3); Sim.setRouteOption(g.s, g.r.id, 'pilot', false);
  // count each grounding as it happens (the event log keeps only the latest 300 messages), over enough calls
  // (about 250 in five years) that a 3% risk shows up
  let aground = 0; const was = new Map();
  for (let k = 0; k < TPD * DPM * 60; k++) { Sim.tick(g.s); for (const sh of g.s.ships) { const now = sh.state === 'aground'; if (now && !was.get(sh.id)) aground++; was.set(sh.id, now); } }
  const calls = g.s.ships.reduce((a, sh) => a + sh.trips, 0);
  check(g.s.last.pilots === 0 && aground > 0 && aground < calls * 0.08, 'without pilots there are no fees, but ships sometimes run aground (' + aground + ' in ' + calls + ' calls)');
}

// ---- route orders and timetables
{
  const f = firstRoute(4, 'coastferry', 1), s = f.s;
  check(!Sim.setOrder(s, f.r.id, 5, {}).ok, 'orders need a real stop');
  Sim.setOrder(s, f.r.id, 0, { full: true, maxWait: 99 }); check(f.r.orders[0].maxWait === 60, 'the longest full-load wait is 60 days');
  Sim.setOrder(s, f.r.id, 0, { full: true, maxWait: 2 });
  let held = 0, longest = 0, run = 0;
  for (let k = 0; k < TPD * DPM * 4; k++) { Sim.tick(s); const sh = s.ships[0]; if (sh.hold === 'full') { held++; run++; longest = Math.max(longest, run); } else run = 0; }
  check(held > 0 && longest <= 2 * TPD + TPD, 'a ship waits for a full load, but no longer than the stop allows (' + longest + ' ticks)');
  Sim.setOrder(s, f.r.id, 0, { full: false, load: [] }); Sim.setOrder(s, f.r.id, 1, { load: [] });
  const d0 = s.delivered; month(s, 2);
  check(s.delivered - d0 < 400, 'loading nothing carries next to nothing (' + (s.delivered - d0) + ')');
  Sim.setOrder(s, f.r.id, 0, { load: null }); Sim.setOrder(s, f.r.id, 1, { load: null, unload: [] }); Sim.setOrder(s, f.r.id, 0, { unload: [] });
  const d1 = s.delivered; month(s, 2);
  check(s.delivered === d1, 'unloading nothing delivers nothing');
  const t = firstRoute(5, 'coastferry', 3); Sim.setRouteOption(t.s, t.r.id, 'timetable', true);
  let tt = 0; for (let k = 0; k < TPD * DPM * 8; k++) { Sim.tick(t.s); for (const sh of t.s.ships) if (sh.hold === 'timetable') tt++; }
  check(t.r.lap > 0 && Sim.timetableGap(t.s, t.r) > 0 && tt > 0, 'a timetable spaces three ships about ' + Math.round(Sim.timetableGap(t.s, t.r)) + ' ticks apart');
}

// ---- fares and rivals
{
  const f = firstRoute(6, 'coastferry', 2), s = f.s;
  Sim.setFareLevel(s, 0); const lo = Sim.activeCargo(s).get(f.A.id).get('pax');
  Sim.setFareLevel(s, 2); const hi = Sim.activeCargo(s).get(f.A.id).get('pax');
  check(Math.abs(lo / hi - Sim.FARES[0].pull / Sim.FARES[2].pull) < 1e-9, 'low fares pull more of the waiting cargo than high fares');
  check(!Sim.setFareLevel(s, 7).ok, 'only the three fare levels exist');
  // a rival builds its own terminal at a producer you have not reached
  // (some factories sit on a lake behind rapids, out of reach until a lock is built, so try a few maps)
  let r = null, term = null, rseed;
  for (rseed = 11; rseed < 30 && !r; rseed++) {
    const c = Sim.create(rseed); c.money = 5e6; c.month = 32;
    const fac = c.inds.find(o => o.type === 'factory'); let t = null;
    for (let dy = -4; dy <= 4 && !t; dy++) for (let dx = -4; dx <= 4 && !t; dx++) if (!Sim.placeCheck(c, 'cargoterm', fac.x + dx, fac.y + dy)) t = Sim.build(c, 'cargoterm', fac.x + dx, fac.y + dy).term;
    if (t && Sim.rivalSites(c).length) { r = c; term = t; }
  }
  check(!!r && rseed < 20, 'on most maps an unreached mine or forest is a site a rival could build at (seed ' + (rseed - 1) + ')');
  Sim.rivalsMonthly(r);
  const own = r.terms.find(t => t.owner);
  check(!!own && r.rivals[0].routes.length === 1, 'the rival builds its own terminal and a service from it: ' + (own && own.name));
  if (own) {
    check(/rival/.test(Sim.routePlan(r, [own.id, term.id], 'barge').err || ''), 'you cannot route through a rival terminal');
    check(!Sim.demolish(r, own.id).ok && !Sim.addBerth(r, own.id).ok, 'or demolish or extend it');
    const est = r.rivals[0].routes[0].expect; check(est > 0, 'the rival expected the service to make $' + est + ' a month');
  }
  check(Sim.RIVAL_COMMIT === 24, 'rivals commit to a service for two years');
}

// ---- first steps, challenges, scenarios
{
  const s = Sim.create(8);
  check(Sim.guideNext(s).id === 'pier' && Sim.suggestNames(s), 'a new company starts its first steps with a pier, and names a good pair of towns');
  const g = Sim.mapGuarantees(s); Sim.build(s, 'paxterm', g.route.a.x, g.route.a.y); const m0 = s.money; for (let k = 0; k < TPD; k++) Sim.tick(s);
  check(s.guide.done.includes('pier') && s.money > m0 - 1000, 'the first step ticks itself off and pays a reward');
  Sim.borrow(s, 100000); Sim.repay(s, 100000); month(s);
  // the oil rigs' own cargo terminals must not count as yours
  const c8 = Sim.create(8), gs = c8.suggest;
  Sim.build(c8, 'paxterm', gs.ax, gs.ay); Sim.build(c8, 'paxterm', gs.bx, gs.by); Sim.build(c8, 'depot', gs.yx, gs.yy);
  const pt = c8.terms.filter(t => t.type === 'paxterm'), rr = Sim.createRoute(c8, [pt[0].id, pt[1].id], gs.ship).route; Sim.buyShip(c8, rr.id);
  month(c8, 4);
  check(c8.guide.done.includes('first') && Sim.guideNext(c8).id === 'cterms', 'after the first ferry, the next step is to build cargo terminals, even with oil rig terminals on the map');
  Sim.build(c8, 'cargoterm', gs.cargo.ax, gs.cargo.ay); Sim.build(c8, 'cargoterm', gs.cargo.bx, gs.cargo.by); for (let k = 0; k < TPD; k++) Sim.tick(c8);
  check(Sim.guideNext(c8).id === 'cargo', 'building both marked cargo terminals moves on to opening the cargo route');
  const old = Sim.create(8); old.guide.done = ['pier', 'pier2', 'yard', 'route', 'first', 'cterms'];
  const fixed = Sim.deserialize(Sim.serialize(old));
  check(Sim.guideNext(fixed).id === 'cterms' && fixed.guide.paid.includes('cterms'), 'a save where the step ticked off wrongly gets it back, without a second reward');
  check(!!s.challenges.debt, 'borrowing $100,000 and repaying it completes the Debt free challenge');
  check(Sim.CHALLENGES.length >= 6, Sim.CHALLENGES.length + ' challenges');
  for (const [k, v] of Object.entries(Sim.SCENARIOS)) {
    const sc = Sim.create(v.seed, { scenario: k }), st = Sim.scenarioStatus(sc);
    check(st && st.name === v.name && st.monthsLeft === v.months && sc.money === v.money && sc.guide.off, 'scenario ' + v.name + ' starts with its goal, money and deadline');
  }
  const fe = Sim.create(Sim.SCENARIOS.ferry.seed, { scenario: 'ferry' }); fe.money = 1e6;
  const fg = Sim.mapGuarantees(fe);
  const c1 = Sim.build(fe, 'cargoterm', fg.deep.x, fg.deep.y), c2 = Sim.build(fe, 'cargoterm', fg.oil.x, fg.oil.y);
  check(c1.ok && c2.ok && /passengers only/.test(Sim.routePlan(fe, [c1.term.id, c2.term.id], 'coaster').err || ''), 'the ferry scenario refuses cargo routes');
}

// ---- supply chains
{
  const f = firstRoute(9, 'coastferry', 1); month(f.s, 2);
  const links = Sim.chainLinks(f.s), sum = Sim.chainSummary(f.s);
  check(links.length > 5 && links.every(l => Sim.CARGO[l.c]), 'the supply-chain overlay has ' + links.length + ' links');
  check(sum.inds.mine && sum.towns.n > 0 && (sum.delivered.pax || 0) > 0, 'the chain summary counts industries, towns and last month\'s deliveries');
}

// ---- saves keep the new state
{
  const f = firstRoute(1, 'riverferry', 1), s = f.s;
  let c = -1; for (let i = 0; i < N * N; i++) if (s.rapid[i] === 1 && s.depth[i] >= 0.6) { c = i; break; }
  Sim.buildLock(s, c % N, (c / N) | 0); Sim.setOrder(s, f.r.id, 0, { full: true, load: ['pax'] }); Sim.setFareLevel(s, 2); Sim.setRouteOption(s, f.r.id, 'timetable', true);
  const b = Sim.deserialize(Sim.serialize(s));
  check(b.locks.length === 1 && b.rapid[c] === 2 && b.routes[0].orders[0].full && b.routes[0].orders[0].load[0] === 'pax' && b.fareLevel === 2 && b.routes[0].timetable, 'a save keeps locks, orders, fares and timetables');
  check(!!Sim.findPath(b, c - 1, c + 1, 1) || !!Sim.findPath(b, c - N, c + N, 1), 'and the lock still opens the river after loading');
}

// ---- the first deep-water investment pays back in about two years
{
  const out = [];
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const s = Sim.create(seed); s.money = 1e7; s.delivered = 5000; s.milestone = 1; s.month = 30;
    const g = Sim.mapGuarantees(s), term = Sim.build(s, 'cargoterm', g.oil.x, g.oil.y).term; Sim.deepBerth(s, term.id);
    // a deep shipyard by the refinery, or else by the guaranteed deep quay near a town
    let yard = null;
    for (const at of [g.oil, g.deep]) for (let r = 1; r <= 8 && !yard; r++) for (let dy = -r; dy <= r && !yard; dy++) for (let dx = -r; dx <= r && !yard; dx++) {
      const x = at.x + dx, y = at.y + dy; if (Sim.placeCheck(s, 'depot', x, y)) continue;
      const b = Sim.berthFor(s, x, y); if (b < 0) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ex, ey]) => Sim.inMap(b % N + ex, ((b / N) | 0) + ey) && Sim.findPath(s, idx(b % N + ex, ((b / N) | 0) + ey), term.berth, 3))) { yard = Sim.build(s, 'depot', x, y).term; Sim.deepBerth(s, yard.id); }
    }
    // the rig a player would pick: the best monthly estimate shown while drawing the route
    let best = null;
    for (const o of s.inds.filter(o => o.type === 'oilrig')) { const t = Sim.termById(s, o.term), e = Sim.estimateRoute(s, [t.id, term.id], 'tanker'); if (e && e.ok && (!best || e.profit > best.p)) best = { t, p: e.profit }; }
    const r = best && yard && Sim.createRoute(s, [best.t.id, term.id], 'tanker'), b = r && r.ok && Sim.buyShip(s, r.route.id);
    if (!b || !b.ok) { out.push(99); continue; }
    const invest = 2 * Sim.DEEP_BERTH_COST + b.cost; let cum = 0, pay = 99;
    for (let m = 0; m < 36 && pay === 99; m++) { month(s); cum += r.route.lastIncome - r.route.lastCost - 400; if (cum >= invest) pay = m + 1; }
    out.push(pay);
  }
  out.sort((a, b) => a - b);
  const med = (out[4] + out[5]) / 2;
  check(med <= 24 && out[out.length - 1] <= 36, 'a tanker from the best oil rig to a deep berth by the refinery pays back its ship and berths in a median ' + med + ' months (' + out.join(', ') + ')');
}

// ---- dredging beside a wooded bank clears the trees it sinks (a bug report from 2026-12-08)
{
  const S = require('../sim.js'); let tested = 0, floating = 0;
  for (let seed = 1; seed <= 8 && tested < 5; seed++) {
    const s = S.create(seed, { sandbox: true }); s.delivered = 1e6;
    for (let y = 2; y < S.N - 2 && tested < 5; y++) for (let x = 2; x < S.N - 2 && tested < 5; x++) {
      const i = S.idx(x, y); if (!(s.depth[i] > 0.4 && s.depth[i] < 1.2)) continue;
      if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => s.trees[S.idx(x + dx, y + dy)])) continue;
      const r = S.dredge(s, [[x, y]], 3); if (!r.ok) continue; tested++;
      for (let yy = y - 2; yy <= y + 2; yy++) for (let xx = x - 2; xx <= x + 2; xx++) {
        const k = S.idx(xx, yy); if (!s.trees[k]) continue;
        for (const [fx, fz] of [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8], [0.5, 0.5]]) if (S.heightAt(s, xx + fx, yy + fz) < 0) { floating++; break; }
      }
    }
  }
  check(tested >= 3 && floating === 0, `dredging deep water beside wooded banks leaves no trees standing in the water (${tested} dredges, ${floating} wet tree tiles)`);
}

// ---- "Build cargo terminals by X and Y" needs both, not any two cargo terminals (a bug report from 2026-12-08:
// a stray cargo terminal built earlier made the step tick after only one of the two marked ones)
{
  const Sim = require('../sim.js'); let tried = 0, held = 0, ticked = 0, counted = 0, marks = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const s = Sim.create(seed), g = s.suggest, c = g && g.cargo; if (!c) continue;
    const a = Sim.build(s, 'paxterm', g.ax, g.ay).term, b = Sim.build(s, 'paxterm', g.bx, g.by).term; Sim.build(s, 'depot', g.yx, g.yy);
    Sim.buyShip(s, Sim.createRoute(s, [a.id, b.id], g.ship).route.id);
    // a stray cargo terminal by a town far from both marked sites, as a misclick in step 1 would leave
    let stray = null;
    for (const t of s.towns) { if (Math.hypot(t.x - c.ax, t.y - c.ay) < 14 || Math.hypot(t.x - c.bx, t.y - c.by) < 14) continue;
      for (let r = 1; r <= 4 && !stray; r++) for (let dy = -r; dy <= r && !stray; dy++) for (let dx = -r; dx <= r && !stray; dx++) { const x = t.x + dx, y = t.y + dy; if (!Sim.placeCheck(s, 'cargoterm', x, y)) stray = Sim.build(s, 'cargoterm', x, y).term; }
      if (stray) break; }
    if (!stray) continue;
    for (let k = 0; k < 4000 && !s.guide.done.includes('first'); k++) Sim.tick(s);
    tried++;
    Sim.build(s, 'cargoterm', c.ax, c.ay); for (let k = 0; k < 20; k++) Sim.tick(s);
    if (Sim.guideNext(s).id === 'cterms') held++;
    if (/\(1 of 2 built\)/.test(Sim.stepText(s, Sim.guideNext(s)))) counted++;
    const nx = Sim.guideNext(s); if (nx.at && nx.at(s).every(([x, y]) => !(x === c.ax && y === c.ay))) marks++;
    Sim.build(s, 'cargoterm', c.bx, c.by); for (let k = 0; k < 20; k++) Sim.tick(s);
    if (s.guide.done.includes('cterms')) ticked++;
  }
  check(tried >= 5 && held === tried, `with a stray cargo terminal elsewhere, one terminal at a marked site does not finish the step (${held} of ${tried} maps)`);
  check(counted === tried && marks === tried, 'the card says 1 of 2 built and the built site loses its mark');
  check(ticked === tried, 'the second marked terminal finishes the step');
}

// ---- building up land, and dredging that no longer sinks towns and industries (requested 2026-12-08)
{
  const Sim = require('../sim.js'), month = (s, n) => { for (let k = 0; k < Sim.TPD * Sim.DPM * n; k++) Sim.tick(s); };
  const sunk = (s, o) => Sim.heightAt(s, o.x + 0.5, o.y + 0.5) < 0.12 || s.depth[Sim.idx(o.x, o.y)] > -0.3;
  // dredging right beside an industry is refused and says why; one tile further out is fine
  { const s = Sim.create(3, { sandbox: true }); s.delivered = 1e6; let tried = 0, refused = 0, why = '', sank = 0;
    for (const o of s.inds) { if (Sim.IND[o.type].offshore) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = o.x + dx, y = o.y + dy, i = Sim.idx(x, y); if (!(s.depth[i] > 0.2 && s.depth[i] < 5)) continue;
        tried++; const r = Sim.dredge(s, [[x, y]], 3); if (!r.ok) { refused++; why = r.msg; } if (sunk(s, o)) sank++; break; } }
    check(tried >= 8 && refused === tried && sank === 0 && /would sink .*: water right beside a town or industry is left alone/.test(why), `dredging right beside a town or industry is refused with the reason (${refused} of ${tried}), and nothing sinks`); }
  // an industry sunk by an older version is lifted back to dry land
  { const s = Sim.create(3, { sandbox: true }); const o = s.inds.find(q => !Sim.IND[q.type].offshore && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => s.depth[Sim.idx(q.x + dx, q.y + dy)] > 0.5));
    for (const [cx, cy] of [[o.x, o.y], [o.x + 1, o.y], [o.x, o.y + 1], [o.x + 1, o.y + 1]]) s.hc[cy * Sim.NC + cx] = -1.5;   // as an old dredge left it
    s.depth[Sim.idx(o.x, o.y)] = 1.5;
    const m0 = s.money, r = Sim.fill(s, [[o.x, o.y]]);
    check(r.ok && !sunk(s, o) && s.money === m0 - r.cost && r.cost === Sim.FILL.cost + Math.round(Sim.FILL.perDepth * 1.5), `building up land lifts a sunken ${Sim.IND[o.type].name.toLowerCase()} back onto dry land for $${r.cost.toLocaleString()}`); }
  // filling across a working route's channel is refused and leaves everything as it was; beside it, a ship re-routes
  { let done = false;
    for (let seed = 1; seed <= 8 && !done; seed++) {
      const s = Sim.create(seed, { sandbox: true }), g = s.suggest; if (!g) continue;
      const a = Sim.build(s, 'paxterm', g.ax, g.ay).term, b = Sim.build(s, 'paxterm', g.bx, g.by).term; Sim.build(s, 'depot', g.yx, g.yy);
      const r = Sim.createRoute(s, [a.id, b.id], g.ship); if (!r.ok) continue; Sim.buyShip(s, r.route.id); month(s, 1);
      const sh = s.ships[0], d = Sim.SHIPS[sh.type].draft;
      const p = Sim.findPath(s, a.berth, b.berth, d); if (!p || p.length < 12) continue;
      // wall in the far terminal's berth: every bit of water within three tiles of it except the berth itself
      const bx = b.berth % Sim.N, by = (b.berth / Sim.N) | 0, wall = [];
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const x = bx + dx, y = by + dy; if ((dx || dy) && Sim.inMap(x, y) && s.depth[Sim.idx(x, y)] > 0.2) wall.push([x, y]); }
      if (s.ships.some(q => Math.hypot(q.x - bx, q.y - by) < 6)) continue;
      const hc = Float32Array.from(s.hc), dep = Float32Array.from(s.depth), money = s.money;
      const cut = Sim.fill(s, wall);
      const same = s.money === money && s.hc.every((v, k) => v === hc[k]) && s.depth.every((v, k) => v === dep[k]);
      if (cut.ok) { check(false, 'walling in a berth should be refused (seed ' + seed + ')'); done = true; break; }
      check(/would cut off the .* route|too shallow/.test(cut.msg) && same, `walling in a route's berth is refused (${cut.msg}) and leaves the water as it was (seed ${seed})`);
      // a ring two and three tiles out leaves the berth's own corners alone, so this time the route check refuses it
      const ring = wall.filter(([x, y]) => Math.max(Math.abs(x - bx), Math.abs(y - by)) >= 2);
      const cut2 = Sim.fill(s, ring);
      check(!cut2.ok && /would cut off the .* route/.test(cut2.msg) && s.depth.every((v, k) => v === dep[k]), `a ring of land around a berth is refused because it would cut the route off (${cut2.msg})`);
      // fill one tile of the ship's own path that leaves a way round: it finds a new path at once
      let rerouted = false;
      for (let k = 2; k < sh.path.length - 2 && !rerouted; k++) {
        const i = sh.path[k], x = i % Sim.N, y = (i / Sim.N) | 0; if (sh.state !== 'sail') break;
        if (Math.hypot(sh.x - x, sh.y - y) < 3) continue;
        const f = Sim.fill(s, [[x, y]]); if (!f.ok) continue;
        rerouted = sh.state === 'sail' && sh.path && !Array.from(sh.path).some(j => s.depth[j] <= 0.2);
      }
      check(rerouted, 'a ship whose path crossed the new land takes a new path straight away');
      done = true;
    }
    check(done, 'a route channel to test filling against was found'); }
}

// ---- found by playing (2026-12-09)
{
  const Sim = require('../sim.js'), W = Sim.sized(160);
  // a rival keeps its terminal open while another line's service still calls there
  {
    const s = Sim.create(4, { sandbox: true }), g = s.suggest;
    const a = Sim.build(s, 'paxterm', g.ax, g.ay).term, b = Sim.build(s, 'paxterm', g.bx, g.by).term;
    s.rivals = [{ id: -1, name: 'Line A', color: '#c92a2a', routes: [], money: 1e6 }, { id: -2, name: 'Line B', color: '#1971c2', routes: [], money: 1e6 }];
    b.owner = -2;   // B's own terminal; A runs a service that calls there
    s.rivals[0].routes.push({ id: 9001, name: 'A service', stops: [a.id, b.id], shipType: 'coastferry', months: 1, income: 0, cost: 0, yearProfit: 0 });
    Sim.rivalsMonthly(s);
    check(s.terms.includes(b), 'a rival keeps its terminal while another line\'s service still calls there');
    // and a save left with a service calling at a vanished terminal loses that service when loaded
    s.terms.splice(s.terms.indexOf(b), 1);
    s.rivalShips.push({ id: 9002, owner: -1, route: 9001, type: 'coastferry', name: 'x', x: a.x, y: a.y, state: 'dock', si: 0, cargo: [], path: null, pi: 0, t: 0, wait: 0 });
    const back = Sim.deserialize(Sim.serialize(s));
    check(!back.rivals[0].routes.length && !back.rivalShips.some(sh => sh.id === 9002), 'loading drops a rival service that calls at a terminal that has gone, with its ships');
  }
  // step 2 wants a second terminal, not one that happens to reach both towns
  { let single = 0, both = 0, maps = 0;
    for (let seed = 1; seed <= 20; seed++) { const s = W.create(seed), g = s.suggest; if (!g) continue; maps++;
      W.build(s, 'paxterm', g.ax, g.ay); const st = W.GUIDE.find(x => x.id === 'pier2'); if (st.check(s)) single++;
      W.build(s, 'paxterm', g.bx, g.by); if (st.check(s)) both++; }
    check(single === 0 && both === maps, `"Build a passenger terminal in the second town" needs a second terminal (one alone ticked it on ${single} of ${maps} maps; both did on ${both})`); }
  // cargo terminals are named after the industry they serve; the reward message reads cleanly
  { const s = W.create(5), g = s.suggest, c = g.cargo;
    for (const [x, y] of [[g.ax, g.ay], [g.bx, g.by]]) W.build(s, 'paxterm', x, y); W.build(s, 'depot', g.yx, g.yy);
    const ta = W.build(s, 'cargoterm', c.ax, c.ay).term, tb = W.build(s, 'cargoterm', c.bx, c.by).term;
    const placeOf = o => o.name.slice(0, o.name.length - W.IND[o.type].name.length - 1);
    const ind = s.inds.find(o => o.id === c.ind), buyer = c.buyerIsTown ? null : s.inds.find(o => o.id === c.buyer);
    check(ta.name === placeOf(ind) + ' Docks' && (!buyer || tb.name === placeOf(buyer) + ' Docks'), `cargo terminals are named after the industries they serve: ${ta.name} by ${ind.name}${buyer ? ', ' + tb.name + ' by ' + buyer.name : ''}`);
    const st = W.GUIDE.find(x => x.id === 'cterms');
    s.terms.splice(s.terms.indexOf(tb), 1); s.catchCache.clear();
    check(/\(1 of 2 built\)$/.test(W.stepText(s, st)), 'with one of the two cargo terminals built, the step says 1 of 2 built');
    s.terms.push(tb); s.catchCache.clear();
    check(!/of 2 built/.test(W.stepText(s, st)), 'with both built, the step text (used in the reward message) has no count');
  }
  // a rival's ship can be picked on the map
  { const s = Sim.create(4); s.rivalShips.push({ id: 777, owner: -1, route: 1, type: 'coastferry', x: 20.5, y: 30.5, state: 'sail', cargo: [] });
    check(Sim.shipNear(s, 20.6, 30.4) && Sim.shipNear(s, 20.6, 30.4).id === 777, 'clicking near a rival ship picks it'); }
}

// ---- interface and save edge cases
{
  const Sim = require('../sim.js'), W = Sim.sized(160);
  const cargoOnly = seed => {
    const s = W.create(seed), c = s.suggest && s.suggest.cargo; if (!c) return null;
    const a = W.build(s, 'cargoterm', c.ax, c.ay).term, b = W.build(s, 'cargoterm', c.bx, c.by).term;
    s.money = 5e6;
    if (c.yx != null) W.build(s, 'depot', c.yx, c.yy); else W.build(s, 'depot', s.suggest.yx, s.suggest.yy);
    if (!a || !b) return null;
    const r = W.createRoute(s, [a.id, b.id], c.ship).route; if (!r) return null;
    W.buyShip(s, r.id); return s;
  };
  // 8. a cargo-only company does not tick off the passenger steps
  { let tried = 0, ferry = 0, first = 0;
    for (let seed = 1; seed <= 12 && tried < 4; seed++) { const s = cargoOnly(seed); if (!s || !s.ships.length) continue; tried++;
      const route = W.GUIDE.find(x => x.id === 'route'), f = W.GUIDE.find(x => x.id === 'first');
      if (route.check(s)) ferry++;
      s.delivered = 500; if (f.check(s)) first++; }
    check(tried >= 3 && !ferry && !first, `a cargo-only company does not finish "Open a ferry route" or "Deliver your first 200 passengers" (tried ${tried} maps; ferry step ticked on ${ferry}, passenger step on ${first})`); }
  { const s = W.create(3), g = s.suggest;
    const a = W.build(s, 'paxterm', g.ax, g.ay).term, b = W.build(s, 'paxterm', g.bx, g.by).term; W.build(s, 'depot', g.yx, g.yy);
    const route = W.GUIDE.find(x => x.id === 'route'), f = W.GUIDE.find(x => x.id === 'first');
    const r = W.createRoute(s, [a.id, b.id], s.suggest.ship || 'coastferry').route;
    const before = route.check(s); W.buyShip(s, r.id);
    s.cargoTotals = Object.assign(s.cargoTotals || {}, { pax: 199 }); const at199 = f.check(s); s.cargoTotals.pax = 200;
    check(!before && route.check(s) && !at199 && f.check(s), 'the ferry step needs a passenger route with a ship on it, and the 200 step counts passengers'); }
  // 6. the build preview's terminal (no id yet) reaches the towns at the site under the cursor, not the first site it was shown at
  { const s = W.create(3), g = s.suggest, at = (x, y) => ({ type: 'paxterm', x, y, berth: W.berthFor(s, x, y) });
    const names = c => c.towns.map(o => o.name).join(',');
    const first = names(W.catchment(s, at(g.ax, g.ay))), second = names(W.catchment(s, at(g.bx, g.by)));
    const fresh = W.create(3), alone = names(W.catchment(fresh, { type: 'paxterm', x: g.bx, y: g.by, berth: W.berthFor(fresh, g.bx, g.by) }));
    check(first !== second && second === alone, `the build preview names the towns at the second site (${second}), not the first (${first})`); }
  // 7. hiding the card does not stop the steps or their grants
  { const s = W.create(3), g = s.suggest; W.setGuide(s, false);
    const m0 = s.money; W.build(s, 'paxterm', g.ax, g.ay); const spent = m0 - s.money;
    for (let k = 0; k < W.TPD * 2; k++) W.tick(s);
    check(s.guide.hidden && !s.guide.off && s.guide.done.includes('pier') && W.guideNext(s) && W.guideNext(s).id !== 'pier',
      `with the card hidden, building the first terminal still ticks off its step (done: ${s.guide.done.join(' ')}; spent ${spent})`);
    W.setGuide(s, true); check(!s.guide.hidden && W.guideNext(s), 'and the card can be shown again'); }
  // an old save where Hide turned the guide off comes back with the card hidden and the steps running, and no lump sum
  { const s = W.create(3), g = s.suggest;
    W.build(s, 'paxterm', g.ax, g.ay); W.build(s, 'paxterm', g.bx, g.by);
    s.guide.off = true; s.guide.done = [];
    const o = JSON.parse(W.serialize(s)); const money = s.money;
    const back = W.deserialize(o);
    check(back.guide.hidden && !back.guide.off && back.guide.done.includes('pier') && back.guide.done.includes('pier2') && back.money === money,
      `an old save with the guide hidden keeps the card hidden, counts the steps already met (${back.guide.done.join(' ')}), and pays nothing for them`);
    const sc = W.create(3, { scenario: Object.keys(W.SCENARIOS)[0] }), sb = W.deserialize(W.serialize(sc));
    check(sb.guide.off && !sb.guide.hidden, 'a scenario still has no First steps after loading'); }
}

// ---- economy and rule edge cases
{
  const Sim = require('../sim.js'), W = Sim.sized(160), W1 = Sim.sized(100);
  const company = seed => {
    const s = W.create(seed), g = s.suggest, c = g.cargo;
    const a = W.build(s, 'paxterm', g.ax, g.ay).term, b = W.build(s, 'paxterm', g.bx, g.by).term; W.build(s, 'depot', g.yx, g.yy);
    const r = W.createRoute(s, [a.id, b.id], g.ship).route; W.buyShip(s, r.id); s.money = 5e6;
    return { s, a, b, r, g, c };
  };
  // 1. demolishing a terminal a rival calls at takes its ships off every other berth and queue
  { const s = W.create(5), g = s.suggest;
    const a = W.build(s, 'paxterm', g.ax, g.ay).term, b = W.build(s, 'paxterm', g.bx, g.by).term;
    s.rivals.push({ id: -1, name: 'Bluefin Lines', color: '#364fc7', routes: [{ id: s.nextId++, owner: -1, stops: [b.id, a.id], shipType: 'riverferry', name: 'x', income: 0, cost: 0, months: 0 }], money: 1e5, delivered: 0 });
    const rid = s.rivals[0].routes[0].id, ship = { id: s.nextId++, owner: -1, type: 'riverferry', name: 'Bluefin ferry', route: rid, si: 1, state: 'dock', dock: 50, path: null, pi: 0, t: 0, cargo: [], wait: 0, x: a.x, y: a.y };
    const q = { ...ship, id: s.nextId++, state: 'queue' };
    s.rivalShips.push(ship, q); a.docked.push(ship.id); a.queue.push(q.id);
    const r = W.demolish(s, b.id);
    check(r.ok && !a.docked.includes(ship.id) && !a.queue.includes(q.id) && !s.rivalShips.length, 'demolishing a terminal a rival line calls at takes its ships off the berths and queues at its other stops');
  }
  // 2. building up land: a coast guard ship in the way stops it
  { const { s, a } = company(5);
    const gd = W.buyGuard(s, 'tender', { posts: [a.id] }).guard, berths = new Set(s.terms.map(t => t.berth));
    let at = -1;
    for (let r = 3; r < 12 && at < 0; r++) for (let k = 0; k < 24 && at < 0; k++) { const x = Math.round(a.x + r * Math.cos(k / 24 * 6.283)), y = Math.round(a.y + r * Math.sin(k / 24 * 6.283)), i = y * 160 + x; if (W.owns(s, x, y) && s.depth[i] > 0.5 && !berths.has(i) && !s.rapid[i]) at = i; }
    gd.x = at % 160 + 0.5; gd.y = ((at / 160) | 0) + 0.5; gd.state = 'wait'; gd.wait = 1e6;
    const plan = W.fillPlan(s, [[at % 160, (at / 160) | 0]]);
    check(at >= 0 && !plan.n && /in the way/.test(plan.why), 'building up land refuses where a coast guard ship is');
  }
  // 3. a 100 × 100 save with pirates and coast guard ships, opened in the 160 × 160 world: they move with the coast
  { const s = W1.create(5), g = s.suggest, c = g.cargo;
    const ca = W1.build(s, 'cargoterm', c.ax, c.ay).term, cb = W1.build(s, 'cargoterm', c.bx, c.by).term; W1.build(s, 'depot', g.yx, g.yy); if (c.yx != null) W1.build(s, 'depot', c.yx, c.yy);
    W1.buyShip(s, W1.createRoute(s, [ca.id, cb.id], c.ship).route.id); s.month = 30; s.money = 1e6;
    const town = s.towns[0]; town.misses = 5; W1.piratesMonthly(s);
    W1.buyGuard(s, 'tender', { area: town.harbour });
    for (let k = 0; k < 30; k++) W1.tick(s);
    const before = { g: s.guards.map(o => [o.x, o.y, o.area]), p: s.pirates.map(o => [o.x, o.y]), h: town.harbour };
    const big = W.deserialize(W1.serialize(s)), t2 = big.towns.find(t => t.id === town.id);
    const okG = big.guards.every((o, k) => Math.abs(o.x - before.g[k][0] - 30) < 1e-9 && Math.abs(o.y - before.g[k][1] - 30) < 1e-9 && (o.area == null || o.area === ((before.g[k][2] / 100) | 0) * 160 + before.g[k][2] % 100 + 30 * 161));
    const okP = big.pirates.every((o, k) => Math.abs(o.x - before.p[k][0] - 30) < 1e-9);
    const okH = t2.harbour === ((before.h / 100) | 0) * 160 + before.h % 100 + 30 * 161 && W.wetMax(big, t2.harbour, 1);
    let err = null; try { for (let k = 0; k < W.TPD * 5; k++) W.tick(big); } catch (e) { err = e; }
    check(big.guards.length && big.pirates.length && okG && okP && okH && !err, 'an older small-map save opened in the big world moves its coast guard ships, pirate boats and pirate harbours with the coast');
  }
  // 4. milestone grants show in Finance
  { const { s } = company(3); s.delivered = W.MILESTONES[0].at + 1;
    for (let k = 0; k < W.TPD * W.DPM; k++) W.tick(s);
    check(s.last.grants >= W.MILESTONES[0].grant, `a milestone grant ($${W.MILESTONES[0].grant.toLocaleString()}) shows in last month's grants ($${s.last.grants.toLocaleString()})`); }
  // 5. a replacement industry opens on land you own
  { let fine = 0, n = 0;
    for (const seed of [2, 3, 4]) { const s = W.create(seed), type = 'cannery'; s.inds = s.inds.filter(o => o.type !== type);
      for (let k = 0; k < W.TPD * W.DPM * 2; k++) W.tick(s);
      const o = s.inds.find(x => x.type === type); if (o) { n++; if (W.owns(s, o.x, o.y)) fine++; } }
    check(n && fine === n, `a missing chain industry reopens on land you own (${fine} of ${n})`); }
  // 6. a route needs two different terminals
  { const { s, a, b, g } = company(5);
    check(!W.createRoute(s, [a.id, a.id], g.ship).ok && !W.createRoute(s, [a.id, b.id, b.id], g.ship).ok && W.createRoute(s, [a.id, b.id], g.ship).ok, 'a route needs two different terminals and never the same one twice in a row'); }
  // 7. last month's dock fees
  { const { s } = company(5); for (let k = 0; k < W.TPD * W.DPM; k++) W.tick(s); s.month0.fees = 1234;
    for (let k = 0; k < W.TPD * W.DPM; k++) W.tick(s);
    check(s.lastFees === s.last.fees && s.last.fees === 1234, 'last month\'s dock fees are recorded'); }
  // 8. a lost ship on the edge of the map
  { const { s } = company(5), sh = s.ships[0]; sh.state = 'lost'; sh.x = s.N; sh.y = -0.2; s.tick = W.TPD * 5 - 1;
    let err = null; try { W.tick(s); W.tick(s); } catch (e) { err = e; }
    check(!err, 'a lost ship at the very edge of the map looks for a way back without an error'); }
  // 9. names are not given twice
  { const { s, r } = company(5); W.buyShip(s, r.id); W.buyShip(s, r.id);
    const names = () => s.ships.map(x => x.name); const n0 = names();
    W.sellShip(s, s.ships[0].id, true); W.buyShip(s, r.id);
    check(new Set(names()).size === names().length && names().includes(n0[2].replace(/\d+$/, '4')), 'after selling a ship, the next one bought gets a new number: ' + names().join(', ')); }
  // 10. coast guard ships wait their turn at a lock
  { const { s, a } = company(5);
    const gd = W.buyGuard(s, 'tender', { posts: [a.id] }).guard, from = Math.floor(gd.y) * 160 + Math.floor(gd.x);
    const next = [1, -1, 160, -160].map(d => from + d).find(i => W.wetMax(s, i, 1) && s.depth[i] > 1);
    const beyond = [1, -1, 160, -160].map(d => next + d).find(i => i !== from && W.wetMax(s, i, 1));
    s.rapid[next] = 2; s.locks.push({ i: next, x: next % 160, y: (next / 160) | 0, name: 'Test lock', queue: [-99], seen: { [-99]: s.tick + 1e6 }, until: s.tick + 200, passes: 0 });
    gd.path = [from, next, beyond]; gd.pi = 0; gd.t = 0; gd.state = 'sail'; gd.x = from % 160 + 0.5; gd.y = ((from / 160) | 0) + 0.5;
    for (let k = 0; k < 20; k++) W.tick(s);
    const held = gd.pi === 0 && s.locks[s.locks.length - 1].queue.includes(gd.id);
    check(held, 'a coast guard ship waits its turn at a busy lock'); }
  // 11. sales show in the ledger
  { const { s } = company(5), v = W.shipValue(s, s.ships[0]); W.sellShip(s, s.ships[0].id, true);
    check(s.month0.sales === v, `selling a ship shows in the month's sales ($${v.toLocaleString()})`); }
}

// ---- more economy and rule edge cases
{
  const Sim = require('../sim.js'), W = Sim.sized(160);
  const pirateCompany = () => {
    const s = W.create(5), g = s.suggest, c = g.cargo;
    const ca = W.build(s, 'cargoterm', c.ax, c.ay).term, cb = W.build(s, 'cargoterm', c.bx, c.by).term; W.build(s, 'depot', g.yx, g.yy); if (c.yx != null) W.build(s, 'depot', c.yx, c.yy);
    const r = W.createRoute(s, [ca.id, cb.id], c.ship).route; W.buyShip(s, r.id); s.money = 5e6; s.month = 30;
    const town = s.towns[0]; town.misses = 5; W.piratesMonthly(s);
    const v = s.ships[0], p = s.pirates[0]; v.state = 'sail'; v.cargo = [{ c: 'fish', amt: 90, from: ca.id, tick: s.tick }]; p.x = v.x; p.y = v.y; W.attack(s, p, v);
    return { s, r, v, p, town };
  };
  // 1. a route with a held ship cannot be closed until the ship is free
  { const { s, r, v } = pirateCompany();
    const res = W.deleteRoute(s, r.id);
    check(v.seized && !res.ok && W.routeById(s, r.id) && s.ships.includes(v), 'a route cannot be closed while pirates hold one of its ships');
    W.payRansom(s, v.id); const res2 = W.deleteRoute(s, r.id);
    check(res2.ok && !s.ships.length, 'once the ship is freed, the route closes and its ships are sold'); }
  // 2. a coast guard ship sold, or a pirate boat sunk, leaves no place behind in a lock queue
  { const { s, p, town } = pirateCompany();
    const g = W.buyGuard(s, 'tender', { area: town.harbour }).guard;
    s.locks.push({ i: 0, x: 0, y: 0, name: 'Test lock', queue: [g.id, p.id], seen: {}, until: 0, passes: 0 });
    W.sellGuard(s, g.id); const lk = s.locks[s.locks.length - 1];
    const afterSell = lk.queue.slice();
    const g2 = W.buyGuard(s, 'tender', { area: town.harbour }).guard; s.delivered = 30000;
    g2.x = p.x + 0.5; g2.y = p.y; g2.state = 'chase'; g2.target = p.id; g2.path = null;
    for (let k = 0; k < 400 && s.pirates.includes(p); k++) W.tick(s);
    check(!afterSell.includes(g.id) && !s.pirates.includes(p) && !lk.queue.includes(p.id), `a sold coast guard ship and a sunk pirate boat leave the lock queue (${lk.queue.length} left)`); }
  // 3. land built across a pirate boat's way home: it finds another way home
  { const { s, p } = pirateCompany();
    const path = p.path && p.path.slice();
    if (path && path.length > 6) {
      const k = Math.floor(path.length / 2), i = path[k], x = i % 160, y = (i / 160) | 0;
      s.money = 1e7; const owned = s.regions; s.regions = null;   // anywhere, for the test
      const r = W.fill(s, [[x, y]]); s.regions = owned;
      check(r.ok ? p.state === 'home' && p.path && !p.path.includes(i) : true, r.ok ? 'a pirate boat towing a ship home goes round land built across its way' : 'that tile could not be filled (skipped): ' + r.msg);
    } else check(true, 'the pirate boat was already home (skipped)');
  }
}

// ---- a rival's tender replaced by a cutter leaves any lock queue
{
  const Sim = require('../sim.js'), W = Sim.sized(160);
  const s = W.create(5), g = s.suggest, c = g.cargo;
  const ca = W.build(s, 'cargoterm', c.ax, c.ay).term, cb = W.build(s, 'cargoterm', c.bx, c.by).term;
  s.month = 30; const town = s.towns[0]; town.misses = 5; W.piratesMonthly(s);
  const rv = { id: -3, name: 'Cormorant & Co', color: '#862e9c', routes: [{ id: s.nextId++, owner: -3, stops: [ca.id, cb.id], shipType: c.ship, name: 'x', income: 0, cost: 0, months: 0 }], money: 1e6, delivered: 0, raided: 1, raidedAt: 20 };
  s.rivals.push(rv); for (const p of s.pirates) { p.x = ca.x; p.y = ca.y; }
  W.rivalGuards(s);
  const tender = s.guards.find(x => x.owner === rv.id);
  s.locks.push({ i: 0, x: 0, y: 0, name: 'Test lock', queue: [tender && tender.id], seen: {}, until: 0, passes: 0 });
  rv.raided = 3; W.rivalGuards(s);
  const lk = s.locks[s.locks.length - 1];
  check(tender && tender.type === 'tender' && s.guards.some(x => x.owner === rv.id && x.type === 'cutter') && !lk.queue.includes(tender.id), 'a rival\'s tender replaced by a cutter leaves the lock queue it was in');
}
