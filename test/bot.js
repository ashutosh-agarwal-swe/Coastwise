const check = require('./lib/check.cjs');
// Headless balance test: a scripted shipping company runs routes for years.
const Sim = require('../sim.js');
const { idx } = Sim;
const seed = +(process.argv[2] || 1), years = +(process.argv[3] || 10), quiet = process.argv[4] === 'q';
const s = Sim.create(seed);
const log = (...a) => { if (!quiet) console.log(...a); };

function site(o, type, minDepth, avoid) {
  const r = Sim.BUILD[type].radius || 3; let best = null, bd = 1e9;
  for (let dy = -r - 1; dy <= r + 1; dy++) for (let dx = -r - 1; dx <= r + 1; dx++) {
    const x = o.x + dx, y = o.y + dy;
    if (Sim.placeCheck(s, type, x, y)) continue;
    const b = Sim.berthFor(s, x, y); if (s.depth[b] < minDepth) continue;
    if (avoid && Sim.findPath(s, b, avoid, minDepth >= 5 ? 3 : minDepth >= 2 ? 2 : 1) === null) continue;
    const d = Math.hypot(dx, dy); if (d < bd) { bd = d; best = [x, y]; }
  }
  return best;
}
function buildAt(type, o, minDepth, avoidBerth) {
  const p = site(o, type, minDepth, avoidBerth); if (!p) return null;
  const r = Sim.build(s, type, p[0], p[1]); return r.ok ? r.term : null;
}
const draftDepth = { 1: 0.6, 2: 2, 3: 5 };
function connect(a, b, type, shipType, ships) {
  const S = Sim.SHIPS[shipType], need = draftDepth[S.draft];
  const ta = buildAt(type, a, need); if (!ta) { log('  no site at', a.name); return null; }
  const tb = buildAt(type, b, need, ta.berth); if (!tb) { log('  no site at', b.name); Sim.demolish(s, ta.id); return null; }
  if (!s.terms.some(t => t.type === 'depot' && Sim.findPath(s, t.berth, ta.berth, S.draft))) { const d = buildAt('depot', a, need, ta.berth); if (!d) log('  no depot site'); }
  const r = Sim.createRoute(s, [ta.id, tb.id], shipType); if (!r.ok) { log('  route fail', r.msg); return null; }
  for (let k = 0; k < ships; k++) { const b = Sim.buyShip(s, r.route.id); if (!b.ok) log('  buy fail', b.msg); }
  log(`  route ${a.name} -> ${b.name} (${shipType}) len ${r.route.len.toFixed(0)}`);
  return r.route;
}
// pick the two biggest towns that a coastal ferry can link
const towns = [...s.towns].sort((a, b) => b.pop - a.pop);
log('towns', towns.map(t => `${t.name} ${t.pop}`).join(', '));
let done = 0;
for (let i = 0; i < towns.length && done < 2; i++) for (let j = i + 1; j < towns.length && done < 2; j++) {
  const d = Math.hypot(towns[i].x - towns[j].x, towns[i].y - towns[j].y); if (d < 15 || d > 60) continue;
  if (connect(towns[i], towns[j], 'paxterm', 'coastferry', 1)) done++;
}
const fac = s.inds.find(o => o.type === 'factory'), ref = s.inds.find(o => o.type === 'refinery');
let cargoRoutes = 0;
for (const o of s.inds.filter(o => o.type === 'mine' || o.type === 'forest')) { if (cargoRoutes >= 2) break; if (connect(o, fac, 'cargoterm', 'coaster', 1) || connect(o, fac, 'cargoterm', 'barge', 2)) cargoRoutes++; }
// goods from the factory to the biggest town it can reach
for (const t of towns) { if (connect(fac, t, 'cargoterm', 'coaster', 1) || connect(fac, t, 'cargoterm', 'barge', 1)) break; }
for (const o of s.inds.filter(o => o.type === 'farm')) { if (connect(o, towns[0], 'cargoterm', 'barge', 1) || connect(o, towns[1], 'cargoterm', 'barge', 1)) break; }
const rig = s.inds.find(o => o.type === 'oilrig');
if (rig && ref) {
  const rt = Sim.termById(s, rig.term), tr = buildAt('cargoterm', ref, 2, rt.berth);
  if (tr) { if (!s.terms.some(t => t.type === 'depot' && Sim.findPath(s, t.berth, rt.berth, 2))) buildAt('depot', ref, 2, rt.berth);
    const r = Sim.createRoute(s, [rt.id, tr.id], 'coaster'); if (r.ok) { Sim.buyShip(s, r.route.id); log('  route oil rig -> refinery'); } else log('  oil route fail', r.msg); }
}
// a river ferry if any town sits on a river
const riverTown = s.towns.find(t => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (s.kind[idx(t.x + dx, t.y + dy)] === 2) return true; return false; });
if (riverTown) { const other = towns.find(t => t !== riverTown && Math.hypot(t.x - riverTown.x, t.y - riverTown.y) < 40); if (other) connect(riverTown, other, 'paxterm', 'riverferry', 1); }
log('after setup money', Math.round(s.money), 'routes', s.routes.length, 'ships', s.ships.length);

const t0 = Date.now(); let maxTick = 0;
for (let m = 0; m < years * 12; m++) {
  for (let k = 0; k < Sim.TPD * Sim.DPM; k++) { const a = process.hrtime.bigint(); Sim.tick(s); maxTick = Math.max(maxTick, Number(process.hrtime.bigint() - a) / 1e6); }
  // grow the fleet on profitable routes
  if (m % 6 === 5) for (const r of s.routes) { const ships = s.ships.filter(x => x.route === r.id); const avg = ships.reduce((a, x) => a + x.lastIncome, 0) / Math.max(1, ships.length);
    const waiting = r.stops.reduce((a, id) => { const t = Sim.termById(s, id); return a + Object.values(t.waiting).reduce((p, v) => p + v, 0); }, 0);
    if (avg > Sim.SHIPS[r.shipType].run * 2.5 && waiting > Sim.SHIPS[r.shipType].cap && s.money > Sim.SHIPS[r.shipType].price * 1.5) { Sim.buyShip(s, r.id); } }
  if (s.money < 20000 && s.loan < Sim.LOAN_MAX) Sim.borrow(s, 50000);
  if (s.money > 400000 && s.loan > 0) Sim.repay(s, s.loan);
  if (m % 12 === 11) {
    const L = s.last;
    log(`${Sim.dateStr(s)} money ${Math.round(s.money).toString().padStart(8)} loan ${s.loan} value ${s.stats.value} month income ${Math.round(L.total)} costs ${Math.round(L.costs)} profit ${Math.round(L.profit)} ships ${s.ships.length} delivered ${s.delivered} pop ${s.stats.pop} queued ${s.stats.queued} milestone ${s.milestone}`);
    if (!quiet) for (const r of s.routes) log(`     ${r.name.padEnd(26)} ${r.shipType.padEnd(10)} ships ${s.ships.filter(x => x.route === r.id).length} last month income ${r.lastIncome} cost ${Math.round(r.lastCost)} year profit ${Math.round(r.yearProfit)}`);
  }
  if (s.gameOver) { log('GAME OVER'); break; }
}
console.log(`seed ${seed}: ${years}y money ${Math.round(s.money)} loan ${s.loan} value ${s.stats.value} ships ${s.ships.length} delivered ${s.delivered} pop ${s.stats.pop} towns ${s.towns.length} gameOver ${s.gameOver} avg tick ${((Date.now() - t0) / (years * 12 * 300)).toFixed(3)}ms max ${maxTick.toFixed(1)}ms`);
const ev = s.events.filter(e => e.t !== 'month'); if (!quiet) for (const e of ev.slice(-8)) log('  ', e.t, e.msg);
const code = Sim.serialize(s), s2 = Sim.deserialize(code);
for (let k = 0; k < 600; k++) Sim.tick(s2);
console.log(`  save ${Math.round(code.length / 1024)} KB; reload ok, +2 months money ${Math.round(s2.money)} ships ${s2.ships.length}`);
check(!s.gameOver, 'the scripted company survives ' + years + ' years');
check(s.delivered > 10000, 'it delivers over 10,000 units: ' + s.delivered);
check(s2.ships.length === s.ships.length && Number.isFinite(s2.money), 'a save reloads the fleet and keeps running');
