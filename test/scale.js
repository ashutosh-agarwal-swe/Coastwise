const check = require('./lib/check.cjs');
// Phase 4 checks: a 160 × 160 map, regional path-cache invalidation and 200+ ships.
globalThis.WAKELINE_N = 160;
const Sim = require('../sim.js');
const { N } = Sim;
let t0 = Date.now();
const s = Sim.create(+(process.argv[2] || 5), { open: true });   // the open sea: every region owned, the most towns and industries
console.log('map', N, 'x', N, 'created in', Date.now() - t0, 'ms; towns', s.towns.length, 'industries', s.inds.length, Object.entries(s.inds.reduce((a, o) => (a[o.type] = (a[o.type] || 0) + 1, a), {})).map(e => e.join(':')).join(' '));
s.money = 1e8;
// terminals at every town that has a site with coastal depth, plus a shipyard
const sites = [];
for (const o of s.towns) {
  let best = null;
  for (let dy = -5; dy <= 5 && !best; dy++) for (let dx = -5; dx <= 5 && !best; dx++) { const x = o.x + dx, y = o.y + dy; if (!Sim.placeCheck(s, 'paxterm', x, y) && s.depth[Sim.berthFor(s, x, y)] >= 2) best = [x, y]; }
  if (best) { const r = Sim.build(s, 'paxterm', ...best); if (r.ok) sites.push(r.term); }
}
const main = sites.filter(t => sites.some(u => u !== t && Sim.findPath(s, t.berth, u.berth, 2)));
for (const t of main) { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (!Sim.placeCheck(s, 'depot', t.x + dx, t.y + dy)) { Sim.build(s, 'depot', t.x + dx, t.y + dy); dy = dx = 9; } }
for (const t of main) Sim.addBerth(s, t.id), Sim.addBerth(s, t.id);
console.log('pax terminals', sites.length, 'on the main water', main.length);
let routes = 0;
for (let a = 0; a < main.length; a++) for (let b = a + 1; b < main.length; b++) { const r = Sim.createRoute(s, [main[a].id, main[b].id], 'coastferry'); if (r.ok) routes++; }
let k = 0;
while (s.ships.length < 220 && k < 2000) { const r = s.routes[k++ % s.routes.length]; Sim.buyShip(s, r.id); }
console.log('routes', routes, 'ships', s.ships.length);
// regional invalidation: dredge a small patch and count what the cache kept
const before = s.pathCache.size, st0 = { ...s.pathStats };
let patch = null;
for (let i = 0; i < N * N && !patch; i++) { const d = s.depth[i]; if (d > 0.7 && d < 1.9) patch = [i % N, (i / N) | 0]; }
const r = Sim.dredge(s, Sim.rectTiles(patch[0], patch[1], patch[0] + 1, patch[1] + 1), 2);
console.log('dredge', r.ok, 'cache before', before, 'after', s.pathCache.size, 'dropped', s.pathStats.dropped - st0.dropped, 'kept', s.pathStats.kept - st0.kept);
// every kept path must still be the shortest: compare a sample against fresh searches
let wrong = 0;
const sample = [...s.pathCache.values()].slice(0, 200);
s.pathCache.clear();
for (const e of sample) { const p = Sim.findPath(s, e.from, e.to, e.d); const a = e.p ? e.len : -1, b = p ? Sim.pathLength(p) : -1; if (Math.abs(a - b) > 1e-6) wrong++; }
console.log('kept paths checked', sample.length, 'stale', wrong);
// run three years with 200+ ships
t0 = Date.now(); let worst = 0;
for (let i = 0; i < Sim.TPD * Sim.DPM * 36; i++) { const a = process.hrtime.bigint(); Sim.tick(s); const ms = Number(process.hrtime.bigint() - a) / 1e6; if (ms > worst) worst = ms; }
const ticks = Sim.TPD * Sim.DPM * 36, runMs = Date.now() - t0;
console.log('3 years', ticks, 'ticks in', Date.now() - t0, 'ms; avg', ((Date.now() - t0) / ticks).toFixed(3), 'ms/tick; worst', worst.toFixed(1), 'ms; ships', s.ships.length, 'rival ships', s.rivalShips.length, 'queued', s.stats.queued, 'delivered', s.delivered);
const save = Sim.serialize(s); const back = Sim.deserialize(save);
console.log('save', Math.round(save.length / 1024), 'KB; reload ships', back.ships.length, 'N', back.N);
check(s.ships.length >= 200, 'over 200 ships: ' + s.ships.length);
check(wrong === 0, 'no stale path survives a dredge');
check(runMs / ticks < 1, 'average tick under 1 ms');
check(back.ships.length === s.ships.length && back.N === 160, 'a large save reloads');
