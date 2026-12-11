// Map guarantees: every seed gives a passenger route and a cargo route that the first steps lead to, both
// expected to pay once the start-up discounts end, plus deep-water sites near a town and by the refinery.
// The guided routes are then played for real and must make the company money.
const check = require('./lib/check.cjs');
const Sim = require('../sim.js');
let retried = 0, worst = 0, fails = 0;
const t0 = Date.now();
for (let seed = 1; seed <= 40; seed++) {
  const a = Date.now(), s = Sim.create(seed * 977), ms = Date.now() - a;
  worst = Math.max(worst, ms);
  const g = Sim.mapGuarantees(s);
  if (s.mapAttempt) retried++;
  if (!g.ok) { fails++; console.log('  seed', seed * 977, 'route', !!g.route, 'cargo', !!g.cargo, 'deep', !!g.deep, 'oil', !!g.oil); }
  // the guaranteed first route really works: build it and run a year
  if (seed <= 6 && g.ok) {
    s.money = 1e6;
    const A = Sim.build(s, 'paxterm', g.route.a.x, g.route.a.y), B = Sim.build(s, 'paxterm', g.route.b.x, g.route.b.y);
    let yard = null;
    for (let dy = -6; dy <= 6 && !yard; dy++) for (let dx = -6; dx <= 6 && !yard; dx++) { const x = g.route.a.x + dx, y = g.route.a.y + dy; if (!Sim.placeCheck(s, 'depot', x, y) && Sim.findPath(s, Sim.berthFor(s, x, y), A.term.berth, 2)) yard = Sim.build(s, 'depot', x, y); }
    const r = A.ok && B.ok && yard && Sim.createRoute(s, [A.term.id, B.term.id], 'coastferry');
    if (r && r.ok) { Sim.buyShip(s, r.route.id); for (let k = 0; k < Sim.TPD * Sim.DPM * 12; k++) Sim.tick(s); }
    check(r && r.ok && s.delivered > 0, 'seed ' + seed * 977 + ': the guaranteed first route opens and delivers (' + s.delivered + ' in a year)');
  }
}
check(fails === 0, 'all 40 seeds meet every map guarantee (' + retried + ' needed a regenerated map)');

// follow the first steps exactly: the marked sites, the named ships; the company must make money
const month = s => { for (let k = 0; k < Sim.TPD * Sim.DPM; k++) Sim.tick(s); };
const avgs = [];
for (let seed = 1; seed <= 10; seed++) {
  const s = Sim.create(seed), g = s.suggest, c = g.cargo;
  const marks = [[g.ax, g.ay], [g.bx, g.by], [g.yx, g.yy], [c.ax, c.ay], [c.bx, c.by]].map(p => p.join(','));
  check(new Set(marks).size === marks.length && g.yx != null, 'seed ' + seed + ': the marked sites for both routes and the shipyard are all different');
  const A = Sim.build(s, 'paxterm', g.ax, g.ay), B = Sim.build(s, 'paxterm', g.bx, g.by), Y = Sim.build(s, 'depot', g.yx, g.yy);
  const r = Sim.createRoute(s, [A.term.id, B.term.id], g.ship), b = r.ok && Sim.buyShip(s, r.route.id);
  check(A.ok && B.ok && Y.ok && r.ok && b.ok, 'seed ' + seed + ': the guided ' + Sim.SHIPS[g.ship].name.toLowerCase() + ' route opens on the marked sites');
  month(s); month(s);
  const X = Sim.build(s, 'cargoterm', c.ax, c.ay), Z = Sim.build(s, 'cargoterm', c.bx, c.by); if (c.yx != null) Sim.build(s, 'depot', c.yx, c.yy);
  const cr = Sim.createRoute(s, [X.term.id, Z.term.id], c.ship), cb = cr.ok && Sim.buyShip(s, cr.route.id);
  check(X.ok && Z.ok && cr.ok && cb.ok, 'seed ' + seed + ': the guided ' + Sim.SHIPS[c.ship].name.toLowerCase() + ' route opens on the marked sites');
  let sum = 0; for (let m = 2; m < 12; m++) { month(s); if (m >= 3) sum += s.last.profit; }
  avgs.push(Math.round(sum / 9));
  check(r.route.yearProfit > 0 && cr.route.yearProfit > 0, 'seed ' + seed + ': both guided routes made money over the year (' + Math.round(r.route.yearProfit) + ' and ' + Math.round(cr.route.yearProfit) + ')');
}
check(avgs.every(v => v > 0), 'following the first steps, the company makes money each month on average from month 4 (' + avgs.join(', ') + ')');
check(worst < 2000, 'the slowest new map took ' + worst + ' ms');
const s1 = Sim.create(4242), s2 = Sim.create(4242);
check(JSON.stringify(s1.towns) === JSON.stringify(s2.towns) && s1.seed === 4242, 'the same seed gives the same map');
console.log('  40 maps in', Date.now() - t0, 'ms');
