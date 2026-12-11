// Saves that cannot put text where the panels expect numbers, company names that come back as typed, Harbour board
// rewards earned only by your own ships, the closing balance in the cash history, simulation commands that refuse
// bad input before changing anything, and route estimates that keep a ship's round trip apart from its sailings.
const check = require('./lib/check.cjs');
const S = require('../sim.js'), W = S.sized(100);
const months = (s, n) => { for (let k = 0; k < W.TPD * W.DPM * n; k++) W.tick(s); };

// a company with a cargo route, two ships and a board request, saved
function company() {
  const s = W.create(1, { sandbox: true }), c = s.suggest.cargo;
  const A = W.build(s, 'cargoterm', c.ax, c.ay).term, B = W.build(s, 'cargoterm', c.bx, c.by).term;
  W.build(s, 'depot', s.suggest.yx, s.suggest.yy);
  const r = W.createRoute(s, [A.id, B.id], c.ship).route; W.buyShip(s, r.id); W.buyShip(s, r.id);
  months(s, 2);
  return { s, A, B, r, farm: s.inds.find(o => o.id === c.ind) };
}
const base = company();
const json = W.serialize(base.s);
const refused = (what, edit) => {
  const o = JSON.parse(json); edit(o);
  let e = null; try { W.deserialize(JSON.stringify(o)); } catch (x) { e = x; }
  check(e && e.damaged, `a save with ${what} is refused as damaged${e ? ': ' + e.message : ''}`);
};

// ---- the save boundary: stop orders, board requests and every field that should be a number
check(W.deserialize(json).routes[0].orders.length === 2, 'a sound save with stop orders loads');
const attr = '"><img src=x onerror=alert(1)>';
refused('markup for a stop\'s maximum wait', o => { o.routes[0].orders[0].maxWait = attr; });
refused('a stop wait of 0 days', o => { o.routes[0].orders[0].maxWait = 0; });
refused('a stop wait of 61 days', o => { o.routes[0].orders[0].maxWait = 61; });
refused('a stop wait of 2.5 days', o => { o.routes[0].orders[0].maxWait = 2.5; });
refused('a full-load setting that is text', o => { o.routes[0].orders[0].full = 'yes'; });
refused('a cargo filter naming no cargo', o => { o.routes[0].orders[1].load = ['gold']; });
refused('a cargo filter that is not a list', o => { o.routes[0].orders[1].unload = 'food'; });
refused('stop orders that are not a list', o => { o.routes[0].orders = { 0: {} }; });
refused('a request quantity that is markup', o => { o.requests[0].n = attr; o.requests[0].key = 'deliver'; });
refused('a request reward that is text', o => { o.requests[0].reward = '25000'; });
refused('a request for a cargo that does not exist', o => { o.requests[0].cargo = 'gold'; });
refused('a town\'s missed requests as text', o => { o.towns[0].misses = '<b>3</b>'; });
refused('a terminal\'s berths as text', o => { o.terms[0].berths = '2'; });
refused('a milestone record\'s units as text', o => { o.msLog = [{ title: 'Harbour line', at: '<i>500</i>', month: 3, playSec: 0 }]; });
refused('a ship\'s wait as text', o => { o.ships[0].wait = 'soon'; });
refused('text in the cash history', o => { o.history[0].money = '1e9'; });
refused('a ship state with markup', o => { o.ships[0].state = '<sail>'; });
refused('a field called __proto__', o => { o.towns[0] = JSON.parse('{"__proto__": {"x": 1}}'); });
const keep = W.deserialize(json);
check(keep.money === base.s.money && keep.routes[0].orders[0].maxWait === 10, 'refusing a damaged save leaves a good one loadable, unchanged');
// a sound save with legal edge values still loads
{ const o = JSON.parse(json); o.routes[0].orders[0] = { full: true, maxWait: 60, load: ['food'], unload: [] }; o.routes[0].orders.pop();
  const t = W.deserialize(JSON.stringify(o));
  check(t.routes[0].orders.length === 2 && t.routes[0].orders[0].maxWait === 60 && t.routes[0].orders[1].maxWait === 10, 'a 60-day wait and cargo filters load, and a missing stop order gets the default'); }

// ---- names keep ordinary punctuation; only angle brackets and control characters go
{ const o = JSON.parse(json); o.companyName = 'Harbour & Sound'; o.routes[0].name = 'O\'Neill "Express" – Bay'; o.towns[0].name = 'Port <b>Evil</b>\u0007';
  const t = W.deserialize(JSON.stringify(o)), t2 = W.deserialize(W.serialize(t));
  check(t2.companyName === 'Harbour & Sound', 'a company called Harbour & Sound comes back with its ampersand: ' + t2.companyName);
  check(t2.routes[0].name === 'O\'Neill "Express" – Bay', 'a route name keeps its apostrophe and quotes');
  check(t2.towns[0].name === 'Port bEvil/b', 'angle brackets and control characters are dropped from names: ' + t2.towns[0].name);
  check(W.cleanName('Harbour & Sound <Ltd>', 28) === 'Harbour & Sound Ltd', 'the Company name field applies the same rule as a save'); }

// ---- the Harbour board pays for what your own ships carry
{ // rivals only: the four suggested terminals, no ship of yours, five years
  const s = W.create(1);
  for (const [t, x, y] of [['paxterm', 44, 35], ['paxterm', 45, 82], ['cargoterm', 42, 14], ['cargoterm', 42, 82]]) W.build(s, t, x, y);
  months(s, 61);
  const paid = s.requestLog.filter(l => l.ok && /^(Carry|Start a passenger)/.test(l.text));
  check(s.ships.length === 0 && s.rivalShips.length > 0, `rival ships (${s.rivalShips.length}) serve the coast while the company has none`);
  check(paid.length === 0, 'with no ship of its own the company earns no carry or passenger-service reward: ' + JSON.stringify(paid.map(l => l.text)));
}
{ // your own ships: what they load is credited to the farm, and a carry request for it is met
  const { s, farm } = company();
  s.requests = [{ text: `Carry 60% of ${farm.name}'s output for a month`, target: farm.id, reward: 25000, months: 10, id: 900, key: 'carry', deadline: s.month + 10, start: s.month }];
  let best = 0; for (let m = 0; m < 6 && s.requests.length; m++) { months(s, 1); best = Math.max(best, (farm.lastCarried || 0) / Math.max(1, farm.lastMade)); }
  check(best >= 0.6 && !s.requests.some(q => q.id === 900) && s.requestLog.some(l => l.ok && l.text === `Carry 60% of ${farm.name}'s output for a month`), `the farm's output loaded by your ships counts (best month ${Math.round(best * 100)}%), and the carry request is met`);
}
{ // cargo left on the quay: admitted to your terminal, never loaded (the far stop unloads no food), never paid
  const { s, farm, r } = company();
  W.setOrder(s, r.id, 1, { unload: ['goods'] });
  months(s, 2);   // a month for what is aboard to be unloaded, and a whole month with nothing loaded
  s.requests = [{ text: `Carry 60% of ${farm.name}'s output for a month`, target: farm.id, reward: 25000, months: 10, id: 901, key: 'carry', deadline: s.month + 10, start: s.month }];
  const logged = s.requestLog.length;
  months(s, 3);
  check(farm.lastMoved > 0 && (farm.lastCarried || 0) === 0, `food waits on the quay (${farm.lastMoved} t moved to it last month, none loaded)`);
  check(s.requests.some(q => q.id === 901) && !s.requestLog.slice(0, s.requestLog.length - logged).some(l => l.ok && l.text.includes(farm.name)), 'cargo left on the quay does not meet a carry request');
}
{ // a passenger service: met by your ferry, not by a rival's
  const s = W.create(1, { sandbox: true }), g = W.mapGuarantees(s);
  const A = W.build(s, 'paxterm', g.route.a.x, g.route.a.y).term, B = W.build(s, 'paxterm', g.route.b.x, g.route.b.y).term;
  W.build(s, 'depot', s.suggest.yx, s.suggest.yy);
  const town = s.towns.find(t => W.catchment(s, A).towns.includes(t));
  s.requests = [{ text: `Start a passenger service to ${town.name}`, target: town.id, reward: 20000, months: 10, id: 902, key: 'serveTown', deadline: s.month + 10, start: s.month }];
  months(s, 2);
  check(s.requests.some(q => q.id === 902), 'terminals with no ferry do not meet a passenger-service request');
  const r = W.createRoute(s, [A.id, B.id], 'coastferry').route; W.buyShip(s, r.id);
  months(s, 3);
  check(town.lastCarried > 0 && s.requestLog.some(l => l.ok && l.text.startsWith('Start a passenger')), `your ferry carries ${town.name}'s passengers (${town.lastCarried} last month) and meets the request`);
}

// ---- the cash history is the closing balance, after the month's grants
{ const s = W.create(2); s.delivered = W.MILESTONES[0].at; const m0 = s.month;
  for (let k = 0; k < W.TPD * W.DPM * 2 && s.month < m0 + 1; k++) W.tick(s);
  const h = s.history[s.history.length - 1];
  check(s.milestone === 1 && s.last.grants >= W.MILESTONES[0].grant && h.money === Math.round(s.money), `the month's history records the cash after the $${W.MILESTONES[0].grant.toLocaleString()} grant: $${h.money.toLocaleString()} (balance $${Math.round(s.money).toLocaleString()})`); }

// ---- simulation commands refuse bad input before changing anything
{ const s = W.create(3), m = s.money, l = s.loan;
  for (const bad of [undefined, null, NaN, Infinity, -5000, 0, '25000', {}]) {
    const a = W.borrow(s, bad), b = W.repay(s, bad);
    check(!a.ok && !b.ok && s.money === m && s.loan === l, `borrow and repay refuse ${String(bad)} and leave cash and the loan alone`);
  }
  check(W.borrow(s, 25000).ok && s.loan === 25000 && W.repay(s, 25000).ok && s.loan === 0, 'a real amount still borrows and repays');
  const g = W.mapGuarantees(s), A = W.build(s, 'paxterm', g.route.a.x, g.route.a.y).term, B = W.build(s, 'paxterm', g.route.b.x, g.route.b.y).term;
  let r, threw = null; try { r = W.createRoute(s, [A.id, B.id], 'zeppelin'); } catch (e) { threw = e; }
  check(!threw && r && !r.ok && s.routes.length === 0, 'a route for an unknown ship type is refused, not thrown: ' + (threw ? threw.message : r.msg));
  try { r = W.createRoute(s, [A.id, 99999], 'coastferry'); } catch (e) { threw = e; }
  check(!threw && !r.ok, 'a route to a terminal that does not exist is refused');
  check(W.estimateRoute(s, [A.id, B.id], 'zeppelin') === null, 'an estimate for an unknown ship type is empty, not an error');
}

// ---- estimates: a second ship sails as often again; it does not shorten anyone's round trip
{ const s = W.create(5), g = W.mapGuarantees(s);
  const A = W.build(s, 'paxterm', g.route.a.x, g.route.a.y).term, B = W.build(s, 'paxterm', g.route.b.x, g.route.b.y).term;
  const e1 = W.estimateRoute(s, [A.id, B.id], 'coastferry', 1), e2 = W.estimateRoute(s, [A.id, B.id], 'coastferry', 2);
  check(Math.abs(e1.roundDays - e2.roundDays) < 1e-9 && Math.abs(e2.intervalDays - e1.roundDays / 2) < 1e-9 && e1.intervalDays === e1.roundDays,
    `a round trip takes ${e1.roundDays.toFixed(1)} days with one ferry or two; two sail every ${e2.intervalDays.toFixed(1)} days`); }

// ---- connected waters kept up to date piece by piece match working them out from scratch
{ const s = W.create(4, { sandbox: true }), g = s.suggest;
  const same = (a, b) => { const f = new Map(), r = new Map(); for (let i = 0; i < a.length; i++) { if ((a[i] >= 0) !== (b[i] >= 0)) return false; if (a[i] < 0) continue;
    if (f.has(a[i]) ? f.get(a[i]) !== b[i] : r.has(b[i])) return false; f.set(a[i], b[i]); r.set(b[i], a[i]); } return true; };
  let n = 0, ok = true;
  for (let k = 0; k < 120; k++) {
    const x = g.ax + ((k * 7) % 31) - 15, y = g.ay + ((k * 11) % 31) - 15, tiles = W.rectTiles(x, y, x + 1 + (k % 3), y + (k % 2));
    const r = k % 3 ? W.dredge(s, tiles, k % 2 ? 2 : 3) : W.fill(s, tiles); if (!r.ok) continue; n++;
    const kept = [1, 2, 3].map(d => Int32Array.from(s.comp[d]));
    W.waterChanged(s, 0, 0, -1, -1, new Map());   // nothing changed: nothing to redo
    const fresh = { ...s, comp: [null, ...[1, 2, 3].map(() => new Int32Array(s.comp[1].length))], stepCost: [null, ...[1, 2, 3].map(() => new Float32Array(s.comp[1].length))] };
    W.recomputeComps(fresh);
    for (let d = 1; d <= 3; d++) if (!same(kept[d - 1], fresh.comp[d]) || !s.stepCost[d].every((v, i) => v === fresh.stepCost[d][i])) ok = false;
  }
  check(n > 40 && ok, `after ${n} rounds of dredging and building up land, the connected waters and step costs match a full recount for every ship size`); }

// ---- the erosion winter: the same coast and routes as before, measured once
{ const s = W.create(3, { sandbox: true, coast: 'fjords' }); s.month = W.ERODE_FROM - 1;
  for (let k = 0; k < W.TPD * W.DPM * 26 && s.erode.length < 1; k++) W.tick(s);
  months(s, 13);
  const fresh = { ...s, comp: [null, ...[1, 2, 3].map(() => new Int32Array(s.comp[1].length))], stepCost: [null, ...[1, 2, 3].map(() => new Float32Array(s.comp[1].length))] }; W.recomputeComps(fresh);
  const match = [1, 2, 3].every(d => s.comp[d].every((v, i) => (v >= 0) === (fresh.comp[d][i] >= 0)) && s.stepCost[d].every((v, i) => v === fresh.stepCost[d][i]));
  const lens = s.routes.every(r => Math.abs(r.len - (W.routeLen(s, r) || r.len)) < 1e-9);
  check(!s.batchWater && s.erode.length > 0 && match && lens, 'after a winter of erosion the batch is closed, the waters match a full recount and every route is measured afresh'); }

// ---- saves: depth and occupancy are worked out on loading, with the tiles that differ kept
{ const zlib = require('zlib'), fs = require('fs'), path = require('path'), Big = S.sized(220);
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'wakeline-v8-0.4.json.gz'))).toString();
  const a = Big.deserialize(raw), txt = Big.serialize(a), o = JSON.parse(txt), b = Big.deserialize(txt);
  let dd = 0, od = 0; for (let i = 0; i < a.depth.length; i++) { if (a.depth[i] !== b.depth[i]) dd++; if (a.occ[i] !== b.occ[i]) od++; }
  check(!o.depth && !o.occ && o.depthFix.length > 0 && dd === 0 && od === 0, `a save leaves out the depth and occupancy layers and gets them back exactly (${o.depthFix.length} depth corrections kept)`);
  check(txt.length < raw.length * 0.8, `the save is smaller: ${Math.round(raw.length / 1024)} KB to ${Math.round(txt.length / 1024)} KB`);
  const bad = JSON.parse(txt); bad.depthFix = [[-1, 3]]; let e = null; try { Big.deserialize(JSON.stringify(bad)); } catch (x) { e = x; }
  check(e && e.damaged, 'a depth correction off the map is refused'); }

// ---- a running company with rivals saves and loads without the save changing
{ const s = W.create(2); const g = s.suggest;
  const A = W.build(s, 'paxterm', g.ax, g.ay).term, B = W.build(s, 'paxterm', g.bx, g.by).term; W.build(s, 'depot', g.yx, g.yy);
  W.buyShip(s, W.createRoute(s, [A.id, B.id], g.ship).route.id);
  months(s, 30);
  const a = W.serialize(s), b = W.serialize(W.deserialize(a));
  check(s.rivals.some(rv => rv.routes.length) && a === b, `a company with ${s.rivalShips.length} rival ships is saved the same after loading`); }

// ---- new rival ships start where they are recorded, in a berth or the queue, and nothing jumps
{ const s = W.create(2); const g = s.suggest;
  const A = W.build(s, 'paxterm', g.ax, g.ay).term, B = W.build(s, 'paxterm', g.bx, g.by).term; W.build(s, 'depot', g.yx, g.yy);
  const r = W.createRoute(s, [A.id, B.id], g.ship).route; for (let k = 0; k < 3; k++) W.buyShip(s, r.id);
  let worst = 0, where = '', starts = 0, misplaced = 0;
  const seen = new Set(s.rivalShips.map(x => x.id));
  for (let k = 0; k < W.TPD * W.DPM * 36; k++) {
    const at = new Map([...s.ships, ...s.rivalShips].map(x => [x.id, [x.x, x.y]]));
    W.tick(s);
    for (const sh of s.rivalShips) if (!seen.has(sh.id)) {
      seen.add(sh.id); starts++;
      const rt = s.rivals.find(v => v.id === sh.owner).routes.find(q => q.id === sh.route), t = W.termById(s, rt.stops[sh.si]);
      if (Math.hypot(sh.x - (t.berth % W.N + 0.5), sh.y - (((t.berth / W.N) | 0) + 0.5)) > 0.01 || !(t.docked.includes(sh.id) || t.queue.includes(sh.id))) misplaced++;
    }
    for (const sh of [...s.ships, ...s.rivalShips]) { const p = at.get(sh.id); if (!p || sh.seized) continue; const j = Math.hypot(sh.x - p[0], sh.y - p[1]); if (j > worst) { worst = j; where = `${sh.name} (${sh.state})`; } }
  }
  check(starts > 0 && misplaced === 0, `${starts} new rival ships each start at the stop they are recorded at, docked or queued there`);
  check(worst < 1.5, `no ship moves more than a tile and a half in one tick, joining or leaving a queue included (worst ${worst.toFixed(2)}, ${where})`); }

// ---- the rest of the commands refuse bad input instead of failing
{ const s = W.create(1, { sandbox: true }), g = s.suggest, m = s.money;
  const tries = [['dredge', [W.rectTiles(40, 40, 41, 41), 7]], ['dredge', [null, 2]], ['build', ['castle', g.ax, g.ay]], ['build', ['paxterm', 1.5, 2]], ['fill', [null]], ['fill', ['tiles']]];
  const out = tries.map(([f, a]) => { try { const r = W[f](s, ...a); return r && r.ok === false ? 'refused' : 'accepted'; } catch (e) { return 'threw ' + e.message; } });
  check(out.every(x => x === 'refused') && s.money === m, 'dredging to an unknown depth, building an unknown kind or off the grid, and building up no tiles are refused: ' + out.join(', ')); }

// ---- the path cache only ever holds what a fresh search would find, so a saved and loaded game sails the same
{ const s = W.create(3, { sandbox: true, coast: 'fjords' }), g = s.suggest;
  const A = W.build(s, 'paxterm', g.ax, g.ay).term, B = W.build(s, 'paxterm', g.bx, g.by).term; W.build(s, 'depot', g.yx, g.yy);
  const r = W.createRoute(s, [A.id, B.id], g.ship).route; for (let k = 0; k < 3; k++) W.buyShip(s, r.id);
  // courses between many pairs of water tiles round the route, besides the ships' own
  const water = []; for (let i = 0; i < W.N * W.N; i += 37) if (s.depth[i] > 1) water.push(i);
  const warm = () => { for (let k = 0; k + 1 < water.length && k < 120; k += 2) W.findPath(s, water[k], water[k + 1], 1 + (k % 3)); };
  const stale = () => { let n = 0; for (const e of s.pathCache.values()) { const p = W.findPath({ ...s, pathCache: new Map() }, e.from, e.to, e.d); if ((p ? Array.from(p).join() : '') !== (e.p ? Array.from(e.p).join() : '')) n++; } return n; };
  let worst = 0, changes = 0;
  months(s, 1); warm();
  for (let k = 0; k < 40; k++) {
    // dig and fill near the route (some of it only changes how slow the water is), and let silt work on it
    const x = g.ax + ((k * 7) % 17) - 8, y = g.ay + ((k * 5) % 17) - 8, tiles = W.rectTiles(x, y, x + 1, y);
    const res = k % 4 === 3 ? W.fill(s, tiles) : W.dredge(s, tiles, k % 2 ? 2 : 3); if (res.ok) changes++;
    for (let t = 0; t < W.TPD * 3; t++) W.tick(s);
    for (let m = 0; m < 2; m++) { s.stormMonth = true; W.siltMonth(s); }
    worst = Math.max(worst, stale()); warm();
  }
  check(changes > 10 && worst === 0 && s.pathCache.size > 0, `after ${changes} changes to the water and months of silt, every cached course (${s.pathCache.size}) is the one a fresh search finds`);
  const a = W.deserialize(W.serialize(s)); let b = W.deserialize(W.serialize(s));
  for (let t = 0; t < 1500; t++) { W.tick(a); W.tick(b); if (t % 7 === 6) b = W.deserialize(W.serialize(b)); }
  check(W.serialize(a) === W.serialize(b), 'the same company run on, and saved and loaded every 7 ticks, is identical after 1,500 ticks'); }

// ---- coast guard ships drop a port that is gone
{ const s = W.create(1, { sandbox: true }), g = s.suggest;
  const A = W.build(s, 'paxterm', g.ax, g.ay).term, B = W.build(s, 'paxterm', g.bx, g.by).term; W.build(s, 'depot', g.yx, g.yy);
  W.buyGuard(s, 'cutter', { posts: [A.id, B.id] }); const gd = s.guards[0];
  for (let t = 0; t < 30; t++) W.tick(s);
  W.demolish(s, A.id); const one = gd.posts.join();
  W.demolish(s, B.id);
  check(one === String(B.id) && !gd.posts.length && gd.mode === 'patrol', 'a coast guard ship drops a demolished port at once, and patrols when it has none left'); }

// ---- the rival search passes over pairs that cannot pay without changing what it finds
{ const zlib = require('zlib'), fs = require('fs'), path = require('path'), Big = S.sized(220);
  const s = Big.deserialize(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'wakeline-v10-0.4.json.gz'))).toString());
  s.money = 1e7;
  const near = (type, o) => { for (let r = 1; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (!Big.placeCheck(s, type, o.x + dx, o.y + dy)) return Big.build(s, type, o.x + dx, o.y + dy); return null; };
  for (const o of s.towns.filter(t => Big.owns(s, t.x, t.y)).slice(0, 8)) near('paxterm', o);
  for (const o of s.inds.filter(q => Big.owns(s, q.x, q.y)).slice(0, 8)) near('cargoterm', o);
  const mine = s.terms.filter(t => !t.builtin && t.type !== 'depot'), brute = [];
  for (const a of mine) for (const b of mine) {
    if (a.id >= b.id || a.type !== b.type) continue;
    const ca = Big.catchment(s, a), cb = Big.catchment(s, b);
    if (ca.towns.some(t => cb.towns.includes(t)) || ca.inds.some(o => cb.inds.includes(o))) continue;
    if (s.rivals.some(rv => rv.routes.some(r => r.stops.includes(a.id) && r.stops.includes(b.id)))) continue;
    const type = Big.rivalShipType(s, a, b, a.type === 'paxterm' ? 'pax' : 'cargo'), p = Big.findPath(s, a.berth, b.berth, Big.SHIPS[type].draft); if (!p) continue;
    const len = Big.pathLength(p); if (len < 8) continue;
    const profit = Big.rivalEstimate(s, a, ca, b, cb, type, len); if (profit > 0) brute.push([a.id, b.id, type, len, profit]);
  }
  brute.sort((x, y) => y[4] - x[4]);
  const got = Big.rivalCandidates(s).map(c => [c.a.id, c.b.id, c.type, c.len, c.score]);
  check(mine.length >= 8 && JSON.stringify(got) === JSON.stringify(brute), `with ${mine.length} terminals the rival search finds exactly the services a search of every pair finds (${got.length})`); }

// ---- mostly empty layers are saved as their marked tiles
{ const zlib = require('zlib'), fs = require('fs'), path = require('path'), Big = S.sized(220);
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'wakeline-v10-0.4.json.gz'))).toString();
  const a = Big.deserialize(raw), txt = Big.serialize(a), o = JSON.parse(txt), b = Big.deserialize(txt);
  const layers = ['dredged', 'rapid', 'reef', 'stack', 'trees', 'tideAmp', 'kind', 'expo', 'hc'];
  check(['dredged', 'rapid', 'reef', 'stack'].every(k => o[k].s) && layers.every(k => a[k].every((v, i) => v === b[k][i])), `the dredged, rapids, reef and stack layers are saved as marked tiles and come back exactly; the save is ${Math.round(txt.length / 1024)} KB (was ${Math.round(raw.length / 1024)} KB)`);
  for (const bad of [[-1, 1], [5, 300], [5]]) { const q = JSON.parse(txt); q.stack = { t: 'Uint8Array', s: bad }; let e = null; try { Big.deserialize(JSON.stringify(q)); } catch (x) { e = x; } check(e && e.damaged, 'a marked-tile layer with ' + JSON.stringify(bad) + ' is refused'); } }

// ---- a service a rival closed for losing money is not opened again for ten years
{ const zlib = require('zlib'), fs = require('fs'), path = require('path'), Big = S.sized(220);
  const s = Big.deserialize(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'wakeline-v10-0.4.json.gz'))).toString());
  s.money = 1e7;
  const near = (type, o) => { for (let r = 1; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (!Big.placeCheck(s, type, o.x + dx, o.y + dy)) return Big.build(s, type, o.x + dx, o.y + dy); return null; };
  for (const o of s.towns.filter(t => Big.owns(s, t.x, t.y)).slice(0, 8)) near('paxterm', o);
  const c = Big.rivalCandidates(s)[0];
  if (!s.rivals.length) s.rivals.push({ id: -9, name: 'Test Lines', color: '#888888', routes: [], money: 1e6, delivered: 0, lastDelivered: 0, monthDelivered: 0 });
  const rv = s.rivals[0], id = s.nextId++;
  rv.routes.push({ id, owner: rv.id, stops: [c.a.id, c.b.id], shipType: c.type, name: 'Losing service', income: 0, cost: 5000, lastIncome: 0, yearProfit: -60000, months: Big.RIVAL_COMMIT + 1, len: c.len, expect: 1, hist: Array(11).fill(-5000) });
  const pair = x => (x.a.id === c.a.id && x.b.id === c.b.id) || (x.a.id === c.b.id && x.b.id === c.a.id);
  Big.rivalsMonthly(s);
  const closed = !rv.routes.some(r => r.id === id), shunned = !Big.rivalCandidates(s).some(pair);
  s.month += 121; const back = Big.rivalCandidates(s).some(pair);
  check(c && closed && shunned && back, `a rival service closed for losing money (${c.a.name} – ${c.b.name}) is passed over by every line for ten years, then considered again`);
  const t = JSON.parse(Big.serialize(s)); t.rivalShun = [[1, 2, 'x']]; let e = null; try { Big.deserialize(JSON.stringify(t)); } catch (x) { e = x; }
  check(e && e.damaged, 'an unreadable memory of failed services is refused'); }

// ---- the Harbour board asks only for growth a town can reach
{ const s = W.create(2); for (const t of s.towns) t.pop = t.id % 2 ? 26000 : 20000; s.requests = []; let n = 0, bad = 0;
  for (let m = 0; m < 48; m++) { months(s, 1); for (const r of s.requests) if (r.key === 'growTown') { n++; if (r.goal > 30000) bad++; } }
  check(n > 0 && bad === 0, `growth requests go only to towns that can reach their goal below 30,000 (${n} seen, none above)`); }

// ---- a stop that loads nothing does not wait for a full load
{ const s = W.create(1, { sandbox: true }), g = s.suggest;
  const A = W.build(s, 'paxterm', g.ax, g.ay).term, B = W.build(s, 'paxterm', g.bx, g.by).term; W.build(s, 'depot', g.yx, g.yy);
  const r = W.createRoute(s, [A.id, B.id], g.ship).route; W.buyShip(s, r.id);
  const res = W.setOrder(s, r.id, 0, { full: true, maxWait: 60, load: [] });
  r.orders[0].full = true;   // as an older save may hold it
  months(s, 4);
  check(res.ok && /loads nothing/.test(res.msg) && s.ships[0].trips >= 8, `a full-load wait at a stop that loads nothing is refused with a reason, and a ship given that order in an old save keeps sailing (${s.ships[0].trips} calls in four months)`); }
