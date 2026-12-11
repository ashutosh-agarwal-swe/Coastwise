// Version 0.3 content: new industries and chains, new ships, more berths, twelve milestones, more towns and
// industries per map, and competition that grows with the company.
const check = require('./lib/check.cjs');
const Sim = require('../sim.js');
const { TPD, DPM } = Sim;
const month = (s, n = 1) => { for (let k = 0; k < TPD * DPM * n; k++) Sim.tick(s); };

// ---- maps carry the new industries, and more of everything
{
  const counts = { towns: [], base: [] }, types = new Set();
  for (let seed = 1; seed <= 10; seed++) {
    const s = Sim.create(seed);
    counts.towns.push(s.towns.length); counts.base.push(s.inds.filter(o => Sim.IND[o.type].base).length);
    for (const o of s.inds) types.add(o.type);
    for (const t of ['quarry', 'fishery', 'sawmill', 'cementworks', 'cannery']) if (!s.inds.some(o => o.type === t)) check(false, 'seed ' + seed + ' has a ' + t);
  }
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  check(avg(counts.towns) >= 10.5, 'maps start with about 11 towns (average ' + avg(counts.towns).toFixed(1) + ', was 9)');
  check(avg(counts.base) >= 14, 'maps start with about 16 producers including oil rigs (average ' + avg(counts.base).toFixed(1) + ', was 8)');
  check(['quarry', 'fishery', 'sawmill', 'cementworks', 'cannery'].every(t => types.has(t)), 'every map has a quarry, fishery, sawmill, cement works and cannery');
}

// ---- the new chains work end to end with real ships
function cargoSite(s, o, draft) {
  for (let r = 1; r <= 5; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = o.x + dx, y = o.y + dy; if (Sim.placeCheck(s, 'cargoterm', x, y)) continue;
    const b = Sim.berthFor(s, x, y); if (b >= 0 && Sim.wetDepth(s.depth[b], draft)) return Sim.build(s, 'cargoterm', x, y).term;
  }
  return null;
}
function yardFor(s, t, draft) {
  for (let r = 1; r <= 10; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = t.x + dx, y = t.y + dy; if (Sim.placeCheck(s, 'depot', x, y)) continue;
    const b = Sim.berthFor(s, x, y); if (b >= 0 && Sim.wetDepth(s.depth[b], draft) && Sim.findPath(s, b, t.berth, draft)) return Sim.build(s, 'depot', x, y).term;
  }
  return null;
}
for (const [from, to, made] of [['quarry', 'cementworks', 'cement'], ['fishery', 'cannery', 'food'], ['forest', 'sawmill', 'lumber']]) {
  let done = false, why = 'no map with a channel between them';
  for (let seed = 1; seed <= 12 && !done; seed++) {
    const s = Sim.create(seed, { sandbox: true }), A = s.inds.find(o => o.type === from), B = s.inds.find(o => o.type === to);
    const ta = cargoSite(s, A, 2), tb = ta && cargoSite(s, B, 2); if (!tb || !yardFor(s, ta, 2)) continue;
    const r = Sim.createRoute(s, [ta.id, tb.id], 'coaster'); if (!r.ok) { why = r.msg; continue; }
    Sim.buyShip(s, r.route.id); month(s, 4);
    check(B.lastMade > 0, `${Sim.IND[from].name.toLowerCase()} → ${Sim.IND[to].name.toLowerCase()} → ${made}: the ${Sim.IND[to].name.toLowerCase()} made ${B.lastMade} ${made} last month (seed ${seed})`);
    done = true;
  }
  if (!done) check(false, `${from} to ${to}: ${why}`);
}
// towns take cement and lumber and grow faster with them
{
  const s = Sim.create(3), t = s.towns[0], b = Sim.deserialize(Sim.serialize(s)), t2 = b.towns[0];
  while ((s.tick + 1) % (TPD * DPM) !== 0) { Sim.tick(s); Sim.tick(b); }
  t.served.cement = t.pop; t.served.lumber = t.pop;
  Sim.tick(s); Sim.tick(b);
  check(Math.abs(t.growth - t2.growth - 0.006) < 1e-9, 'cement and lumber deliveries add 0.3% each to a town\'s monthly growth');
  check(Sim.TOWN_CARGO.includes('cement') && Sim.TOWN_CARGO.includes('lumber'), 'towns take cement and lumber at cargo terminals');
}

// ---- ships, berths and milestones
{
  check(Object.keys(Sim.SHIPS).length === 16, 'there are 16 ships (was 8), two of them for the new coasts');
  const at = new Set(Sim.MILESTONES.map(m => m.at)); at.add(0);
  check(Object.values(Sim.SHIPS).every(S => at.has(S.unlock)), 'every ship unlocks at the start or at a milestone');
  check(Sim.SHIPS.coaster.carries.length === Sim.CARGO_KEYS.length - 1 && !Sim.SHIPS.barge.carries.includes('oil') && Sim.SHIPS.barge.carries.includes('stone'), 'the feeder ship carries every cargo; the barge carries the new bulk cargos but not oil');
  check(Sim.MILESTONES.length === 20 && Sim.MILESTONES.every((m, k) => !k || m.at > Sim.MILESTONES[k - 1].at) && Sim.MILESTONES[0].at === 500 && Sim.MILESTONES[19].at === 2500000, '20 milestones, from 500 to 2,500,000 units');
  check(Object.values(Sim.GUARDS).every(G => at.has(G.unlock)) && Object.entries(Sim.GUARDS).filter(([, G]) => G.unlock).every(([, G]) => new RegExp(G.name, 'i').test(Sim.MILESTONES.find(m => m.at === G.unlock).unlocks)),
    'every coast guard ship unlocks at the start or at a milestone that names it');
  check(Object.values(Sim.SHIPS).filter(S => S.unlock).every(S => new RegExp(S.name.replace(/^(\w+).*/, '$1'), 'i').test(Sim.MILESTONES.find(m => m.at === S.unlock).unlocks)), 'every ship that unlocks later is named by its milestone');
  const s = Sim.create(4); s.money = 1e7;
  check(Sim.maxBerths(s) === 3, 'three berths per terminal at the start');
  s.delivered = 10000; check(Sim.maxBerths(s) === 4, 'a fourth berth at 10,000 units'); s.delivered = 120000; check(Sim.maxBerths(s) === 5, 'a fifth at 120,000');
  // a milestone pays its grant as it is crossed
  const m = Sim.create(5); m.delivered = 2600; const before = m.money; month(m);
  const three = Sim.MILESTONES.slice(0, 3).reduce((a, x) => a + x.grant, 0);
  check(m.milestone === 3 && m.money - before > three - 5000, `reaching 2,600 units passes First voyages, Ferry line and Coastal line, and pays their grants ($${three.toLocaleString()})`);
}

// ---- competition grows with the company
{
  const s = Sim.create(6); s.month = 30; s.money = 5e6;
  check(Sim.pressure(s).rivals === 3 && Sim.PRESSURE.length === 4, 'competition starts at local lines: three rivals');
  // a company with piers at every town it can reach, past 1,000,000 units
  for (const t of s.towns) for (let dy = -4; dy <= 4; dy++) { let built = false; for (let dx = -4; dx <= 4 && !built; dx++) { const x = t.x + dx, y = t.y + dy; if (!Sim.placeCheck(s, 'paxterm', x, y) && Sim.wetDepth(s.depth[Sim.berthFor(s, x, y)], 2)) built = Sim.build(s, 'paxterm', x, y).ok; } if (built) break; }
  s.delivered = 1000000; s.milestone = 11;
  Sim.checkPressure(s);
  check(s.pressure === 3 && Sim.pressure(s).name === 'Global giants', 'past 1,000,000 units the coast attracts global giants');
  check(s.events.some(e => /more rival lines will compete with you/.test(e.msg)), 'the player is told when competition rises');
  month(s, 30);
  const rivals = s.rivals.filter(r => r.routes.length).length, ships = Math.max(0, ...s.rivals.flatMap(r => r.routes.map(rt => s.rivalShips.filter(x => x.route === rt.id).length)));
  check(rivals >= 4 && ships >= 2, `with global giants, ${rivals} rival lines run services within 30 months, up to ${ships} ships on a service`);
  const low = Sim.create(6); low.month = 30; Sim.checkPressure(low);
  check(low.pressure === 0, 'a small company still faces only local lines');
  const big = Sim.create(6); big.money = 1.05e6; Sim.checkPressure(big);
  check(big.pressure >= 3, 'company value of $1,000,000 also counts');
}
