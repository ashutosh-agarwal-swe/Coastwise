// Pirates and the coast guard: towns that keep missing harbour board requests turn to piracy, pirate boats raid
// loaded cargo ships and hold them, passenger ships are boarded for ransom only 1 time in 10,000, coast guard ships
// drive pirates off and sink them (tenders fail half the time, cutters one time in five, patrol boats never), lines
// pay each other 5% for protection, and a town won back calls its pirates off.
const check = require('./lib/check.cjs');
const W = require('../sim.js').sized(160);
const ticks = (s, n) => { for (let k = 0; k < n; k++) W.tick(s); };

// a company with a loaded cargo ship on the way, and a pirate town by the route
function setup(seed = 5) {
  const s = W.create(seed), g = s.suggest, c = g.cargo;
  const ca = W.build(s, 'cargoterm', c.ax, c.ay).term, cb = W.build(s, 'cargoterm', c.bx, c.by).term;
  W.build(s, 'depot', g.yx, g.yy); if (c.yx != null) W.build(s, 'depot', c.yx, c.yy);
  const r = W.createRoute(s, [ca.id, cb.id], c.ship).route; W.buyShip(s, r.id);
  s.money = 5e6; s.month = 30;
  const mid = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };
  const town = s.towns.slice().sort((a, b) => Math.hypot(a.x - mid.x, a.y - mid.y) - Math.hypot(b.x - mid.x, b.y - mid.y))[0];
  return { s, ca, cb, r, town, ship: s.ships[0] };
}
// puts pirate boat p beside ship v, which is under way with cargo aboard
function alongside(s, p, v) {
  v.state = 'sail'; if (!v.cargo.length) v.cargo.push({ c: 'fish', amt: 120, from: W.routeOf(s, v).stops[0], tick: s.tick });
  p.x = v.x + 0.3; p.y = v.y; p.state = 'chase'; p.target = v.id;
}

// ---- the board: up to four requests, and missed ones count against a town
{
  const s = W.create(3);
  ticks(s, W.TPD * W.DPM * 3);
  check(s.requests.length >= 3 && s.requests.length <= W.REQ_OPEN, `the harbour board holds up to ${W.REQ_OPEN} requests (${s.requests.length} open after three months)`);
  const req = s.requests[0], town = W.requestTown(s, req), before = town ? town.misses || 0 : -1;
  for (const r of s.requests) r.deadline = s.month;
  ticks(s, W.TPD);
  check(town && town.misses === before + 1, `a missed request counts against ${town ? town.name : 'its town'} (${before} → ${town && town.misses})`);
  const ind = s.inds.find(o => W.IND[o.type].base), near = W.requestTown(s, { key: 'carry', target: ind.id });
  const d = near ? Math.hypot(near.x - ind.x, near.y - ind.y) : 99;
  check(near && s.towns.every(t => Math.hypot(t.x - ind.x, t.y - ind.y) >= d - 1e-9), 'an industry request counts against the nearest town');
}

// ---- five misses: pirates, but not during the gentle start, and never in a scenario
{
  const { s, town } = setup();
  s.month = 10; town.misses = W.PIRATE_AT; W.piratesMonthly(s);
  check(!s.pirates.length && !town.pirates, 'no pirates during the gentle start');
  s.month = 30; W.piratesMonthly(s);
  check(s.pirates.length === W.PIRATE_BOATS && town.pirates && s.pirates.every(p => p.town === town.id), `after it, a town at ${W.PIRATE_AT} misses sends out ${W.PIRATE_BOATS} pirate boats`);
  const sc = W.create(3, { scenario: Object.keys(W.SCENARIOS)[0] }); sc.month = 40; sc.towns[0].misses = 9; W.piratesMonthly(sc);
  check(!sc.pirates.length, 'scenarios have no pirates');
}

// ---- a passive company meets pirates in its first five years
{
  const firsts = [];
  for (const seed of [1, 4, 7]) {
    const s = W.create(seed), g = s.suggest;
    const a = W.build(s, 'paxterm', g.ax, g.ay).term, b = W.build(s, 'paxterm', g.bx, g.by).term; W.build(s, 'depot', g.yx, g.yy);
    W.buyShip(s, W.createRoute(s, [a.id, b.id], g.ship).route.id); s.money = 5e6;
    let first = null; for (let k = 0; k < W.TPD * W.DPM * 72 && first == null; k++) { W.tick(s); if (s.pirates.length) first = s.month; }
    firsts.push(first);
  }
  check(firsts.every(m => m != null && m >= 24 && m <= 66), `ignoring the board brings pirates after the gentle start, within about five years (months ${firsts.join(', ')})`);
}

// ---- a raid: the cargo is taken and the ship held until it is bought back
{
  const { s, town, ship } = setup(); town.misses = 5; W.piratesMonthly(s);
  const p = s.pirates[0]; alongside(s, p, ship);
  const value = W.cargoValue(s, ship);
  W.attack(s, p, ship);
  check(ship.seized && !ship.cargo.length && p.prize === ship.id && s.month0.stolen === value, `pirates take the cargo ($${value} of it) and hold the ship`);
  const trips = ship.trips; ticks(s, W.TPD * 3);
  check(ship.seized && ship.trips === trips && Math.hypot(ship.x - p.x, ship.y - p.y) < 1, 'a held ship leaves its route and is towed behind the pirate boat');
  check(!W.sellShip(s, ship.id).ok, 'a held ship cannot be sold');
  const price = ship.seized.price, m0 = s.money, r = W.payRansom(s, ship.id);
  check(r.ok && Math.round(m0 - s.money) === price && !ship.seized && p.prize === null, `paying $${price.toLocaleString()} frees it`);
  ticks(s, W.TPD * 20);
  check(ship.state !== 'lost' && ship.trips > trips, `and it goes back to work (${ship.trips - trips} call${ship.trips - trips === 1 ? '' : 's'} in the next 20 days)`);
}

// ---- passenger ships: boarded for ransom about 1 time in 10,000
{
  const s = W.create(5), g = s.suggest;
  const a = W.build(s, 'paxterm', g.ax, g.ay).term, b = W.build(s, 'paxterm', g.bx, g.by).term; W.build(s, 'depot', g.yx, g.yy);
  const r = W.createRoute(s, [a.id, b.id], g.ship).route; W.buyShip(s, r.id); s.month = 30;
  const town = s.towns[0]; town.misses = 5; W.piratesMonthly(s);
  const p = s.pirates[0], v = s.ships[0]; v.state = 'sail'; v.cargo = [{ c: 'pax', amt: 80, from: a.id, tick: 0 }];
  let tries = 0;
  while (!v.seized && tries < 200000) { tries++; p.x = v.x; p.y = v.y; W.attack(s, p, v); }
  check(v.seized && v.seized.ransom && tries > 300, `a passenger ship was boarded after ${tries.toLocaleString()} encounters (1 in 10,000 expected), held with its passengers for a ransom of $${v.seized && v.seized.price}`);
  check(v.cargo.length && v.seized.price >= 20000, 'the passengers stay aboard and the ransom is at least $20,000');
}

// ---- how often each coast guard ship fails to stop an attack: a tender half the time, a cutter one time in
// five, a patrol boat never
{
  const rate = type => {
    const { s, town, ship } = setup(); town.misses = 5; W.piratesMonthly(s); s.delivered = 30000;
    const p = s.pirates[0], g = W.buyGuard(s, type, { posts: [W.routeById(s, ship.route).stops[0]] }).guard;
    let stopped = 0; const n = 600;
    for (let k = 0; k < n; k++) {
      ship.seized = null; ship.state = 'sail'; ship.cargo = [{ c: 'fish', amt: 100, from: W.routeById(s, ship.route).stops[0], tick: s.tick }];
      p.prize = null; p.state = 'chase'; p.x = ship.x; p.y = ship.y; g.x = ship.x + 2; g.y = ship.y;
      W.attack(s, p, ship); if (!ship.seized) stopped++;
    }
    return stopped / n;
  };
  const pb = rate('tender'), td = rate('cutter'), ct = rate('patrol');
  check(Math.abs(pb - 0.5) < 0.07, `a tender stops ${Math.round(pb * 100)}% of attacks (half expected)`);
  check(Math.abs(td - 0.8) < 0.06, `a cutter stops ${Math.round(td * 100)}% (four in five expected)`);
  check(ct === 1, `a patrol boat stops ${Math.round(ct * 100)}%`);
}

// ---- a rival line's coast guard ship stops an attack on your ship, and you pay it 5% of the ship and cargo
{
  let done = false;
  for (let k = 0; k < 40 && !done; k++) {
    const { s, town, ship } = setup(); town.misses = 5; W.piratesMonthly(s); s.rng = 7000 + k * 131;
    const p = s.pirates[0]; alongside(s, p, ship);
    s.rivals.push({ id: -1, name: 'Bluefin Lines', color: '#364fc7', routes: [], money: 100000, delivered: 0, monthDelivered: 0 });
    s.guards.push({ id: s.nextId++, owner: -1, type: 'cutter', name: 'Bluefin cutter', mode: 'patrol', posts: [], area: null, si: 0, state: 'wait', target: null, wait: 100, x: ship.x + 2, y: ship.y, px: null, py: null, hd: 0, path: null, pi: 0, t: 0, built: s.month, paid: 40000, cost: 0, lastCost: 0, sunk: 0 });
    const saved = W.shipWorth(s, ship) + W.cargoValue(s, ship), m0 = s.money, rv0 = s.rivals[0].money;
    W.attack(s, p, ship);
    if (ship.seized) continue;   // the cutter failed this time
    done = true;
    const fee = Math.round(saved * W.PROTECT_SHARE);
    check(ship.cargo.length && p.state === 'flee', 'a ship guarded by a coast guard ship is not taken when the guard holds');
    check(Math.round(m0 - s.money) === fee && Math.round(s.rivals[0].money - rv0) === fee && s.month0.guardPaid === fee, `you pay the rival line 5% of the ship and cargo it saved ($${fee.toLocaleString()} of $${Math.round(saved).toLocaleString()})`);
  }
  check(done, 'a rival cutter held at least once in 40 tries');
}

// ---- your tender guards a rival's ship and you are paid; so does your patrol boat, which never fails
{
  const rivalShip = s => {
    const rv = { id: -2, name: 'Northstar Freight', color: '#5c940d', routes: [], money: 200000, delivered: 0, monthDelivered: 0 }; s.rivals.push(rv);
    const mine = s.ships[0];
    const v = { ...mine, id: s.nextId++, owner: -2, name: 'Northstar coaster', cargo: [{ c: 'ore', amt: 200, from: W.routeById(s, mine.route).stops[0], tick: s.tick }], seized: null, state: 'sail' };
    rv.routes.push({ ...W.routeById(s, mine.route), id: s.nextId++, owner: -2 }); v.route = rv.routes[0].id; s.rivalShips.push(v);
    return v;
  };
  let done = false;
  for (let k = 0; k < 40 && !done; k++) {
    const { s, town } = setup(); town.misses = 5; W.piratesMonthly(s); s.rng = 9100 + k * 77;
    const v = rivalShip(s);
    const g = W.buyGuard(s, 'tender', { posts: [W.routeById(s, s.ships[0].route).stops[0]] }).guard; g.x = v.x + 1; g.y = v.y;
    const p = s.pirates[0]; p.x = v.x; p.y = v.y;
    const saved = W.shipWorth(s, v) + W.cargoValue(s, v), m0 = s.money;
    W.attack(s, p, v);
    if (v.seized) continue;
    done = true;
    const fee = Math.round(saved * W.PROTECT_SHARE);
    check(Math.round(s.money - m0) === fee && s.month0.guardFees === fee, `your tender guards a rival's ship and you are paid 5% of the ship and cargo ($${fee.toLocaleString()})`);
  }
  check(done, 'your tender held at least once in 40 tries');
  const { s, town } = setup(); town.misses = 5; W.piratesMonthly(s); s.delivered = 30000;
  const v = rivalShip(s);
  const g = W.buyGuard(s, 'patrol', { posts: [W.routeById(s, s.ships[0].route).stops[0]] }).guard; g.x = v.x + 1; g.y = v.y;
  const p = s.pirates[0]; p.x = v.x; p.y = v.y;
  const fee = Math.round((W.shipWorth(s, v) + W.cargoValue(s, v)) * W.PROTECT_SHARE), rv0 = s.rivals.find(r => r.id === v.owner).money;
  W.attack(s, p, v);
  check(!v.seized && s.month0.guardFees === fee && Math.round(rv0 - s.rivals.find(r => r.id === v.owner).money) === fee, `your patrol boat guards a rival's ship too, and the rival pays you 5% ($${fee.toLocaleString()})`);
}

// ---- a coast guard ship runs a pirate boat down, sinks it and frees what it holds
{
  const { s, town, ship } = setup(); town.misses = 5; W.piratesMonthly(s);
  const p = s.pirates[0]; alongside(s, p, ship); W.attack(s, p, ship);
  s.delivered = 30000;   // patrol boats unlock at 25,000 units
  const gb = W.buyGuard(s, 'patrol', { posts: [W.routeById(s, ship.route).stops[0]] });
  const g = gb.guard; g.x = p.x + 3; g.y = p.y; g.path = null; g.state = 'sail';
  let n = 0; while (s.pirates.includes(p) && n < W.TPD * 30) { W.tick(s); n++; }
  check(gb.ok && !s.pirates.includes(p) && g.sunk === 1 && !ship.seized, `a patrol boat sank the pirate boat in ${(n / W.TPD).toFixed(1)} days and freed ${ship.name}`);
  check(town.rebuildAt === s.month + W.PIRATE_REBUILD, `the town builds a new boat after ${W.PIRATE_REBUILD} months while it is still at odds with the board`);
}

// ---- winning the town back: at zero its pirates give up and release what they hold
{
  const { s, town, ship } = setup(); town.misses = 5; W.piratesMonthly(s);
  const p = s.pirates[0]; alongside(s, p, ship); W.attack(s, p, ship);
  check(ship.seized, 'a ship is held');
  const meet = () => { s.requests.push({ id: s.reqSeq++, key: 'growTown', target: town.id, goal: 1, reward: 1000, text: 'Help ' + town.name + ' grow', deadline: s.month + 10, start: s.month }); ticks(s, W.TPD); };
  for (let k = 0; k < 4; k++) meet();
  check(town.misses === 1 && town.pirates && s.pirates.length === W.PIRATE_BOATS, 'meeting its requests brings the count down; the pirates stay until it reaches zero');
  meet();
  check(town.misses === 0 && !town.pirates && !s.pirates.some(q => q.town === town.id) && !ship.seized, 'at zero they give up and release the ship');
}

// ---- buying, posting, selling and paying for coast guard ships
{
  const { s, ca, cb } = setup();
  check(!W.buyGuard(s, 'tender', { posts: [] }).ok, 'a coast guard ship needs ports or water to patrol');
  const four = s.terms.filter(t => !t.builtin && !t.owner).map(t => t.id).concat(s.terms.filter(t => t.builtin).map(t => t.id)).slice(0, 4);
  check(four.length === 4 && /at most three/.test(W.buyGuard(s, 'tender', { posts: four }).msg || ''), 'it is posted between at most three ports');
  const lockedT = W.buyGuard(s, 'cutter', { posts: [ca.id] }), lockedC = W.buyGuard(s, 'patrol', { posts: [ca.id] });
  check(!lockedT.ok && /5,000/.test(lockedT.msg) && !lockedC.ok && /25,000/.test(lockedC.msg), 'tenders come first: cutters unlock at 5,000 units delivered and patrol boats at 25,000');
  check(W.GUARDS.patrol.price > W.GUARDS.cutter.price * 2 && W.GUARDS.patrol.run > W.GUARDS.cutter.run * 2, `a patrol boat costs the most to buy and run ($${W.GUARDS.patrol.price.toLocaleString()}, $${W.GUARDS.patrol.run.toLocaleString()} a month)`);
  const b = W.buyGuard(s, 'tender', { posts: [ca.id, cb.id, ca.id] });
  check(b.ok && b.cost === W.GUARDS.tender.price && b.guard.posts.join() === [ca.id, cb.id].join(), 'a tender posted between two ports (a port listed twice counts once)');
  const g = b.guard, seen = new Set();
  for (let k = 0; k < W.TPD * W.DPM; k++) { W.tick(s); if (g.state === 'wait') seen.add(g.si); }
  check(seen.size === 2, 'it calls at both of its posts in turn');
  const cost = W.GUARDS.tender.run * W.runMult(s);
  check(Math.abs(s.last.guards - cost) < cost * 0.08, `it costs about $${Math.round(cost)} a month to run ($${Math.round(s.last.guards)})`);
  const o = W.setGuardOrders(s, g.id, { area: cb.berth });
  check(o.ok && g.mode === 'patrol', 'it can be given new orders: patrol');
  const v = W.guardValue(s, g), m1 = s.money, sold = W.sellGuard(s, g.id);
  check(sold.ok && Math.round(s.money - m1) === v && !s.guards.length, `and sold for $${v}`);
}

// ---- rival lines buy their ships back, and post coast guard ships of their own
{
  const { s, town, r } = setup(); town.misses = 5; W.piratesMonthly(s);
  const rv = { id: -3, name: 'Cormorant & Co', color: '#862e9c', routes: [{ ...r, id: s.nextId++, owner: -3 }], money: 500000, delivered: 0, monthDelivered: 0 }; s.rivals.push(rv);
  const v = { ...s.ships[0], id: s.nextId++, owner: -3, route: rv.routes[0].id, name: 'Cormorant coaster', seized: null, state: 'sail', cargo: [] };
  s.rivalShips.push(v);
  const p = s.pirates[0]; alongside(s, p, v); W.attack(s, p, v);
  const price = v.seized && v.seized.price, rv0 = rv.money;
  ticks(s, W.TPD * 21);
  check(price && !v.seized && rv.money <= rv0 - price, `a rival line pays $${price} to get its ship back after a few weeks`);
  W.rivalGuards(s);
  check(!s.guards.some(g => g.owner === rv.id), 'a rival line waits a few months after its first loss before posting a coast guard ship');
  s.month = rv.raidedAt + W.RIVAL_GUARD_WAIT; W.rivalGuards(s);
  const first = s.guards.find(g => g.owner === rv.id);
  check(first && first.type === 'tender' && first.mode === 'post', 'then posts a tender on its ports');
  rv.raided = 3; rv.money = 500000; W.rivalGuards(s);
  const now = s.guards.filter(g => g.owner === rv.id);
  check(now.length === 1 && now[0].type === 'cutter', `and after three losses a ${now[0] && now[0].type} in its place`);
  rv.raided = 20; rv.money = 5e6; W.rivalGuards(s);
  check(!s.guards.some(g => g.owner === rv.id && g.type === 'patrol'), 'rival lines never buy a patrol boat');
}

// ---- a rival line that has lost nothing to pirates posts no coast guard ship
{
  const { s, town, r } = setup(); town.misses = 5; W.piratesMonthly(s);
  s.rivals.push({ id: -4, name: 'Kittiwake Shipping', color: '#0b7285', routes: [{ ...r, id: s.nextId++, owner: -4 }], money: 900000, delivered: 0, monthDelivered: 0 });
  s.month += 12; W.rivalGuards(s);
  check(!s.guards.length, 'a rival line never raided posts no coast guard ship, however rich');
}

// ---- the longer a town stays at it, the more boats it sends out
{
  const { s, town } = setup(); town.misses = 5; W.piratesMonthly(s);
  const n0 = s.pirates.length;
  s.month += 12; W.piratesMonthly(s); const n1 = s.pirates.length;
  s.month += 36; W.piratesMonthly(s); const n2 = s.pirates.length;
  check(n0 === 2 && n1 === 3 && n2 === W.PIRATE_BOATS_MAX, `pirate boats: ${n0} at first, ${n1} after a year, ${n2} at most`);
}

// ---- pirates outrun cargo ships, and run from a coast guard ship: a tender cannot catch them, a patrol boat can
{
  check(W.PIRATE.speed > W.SHIPS.coaster.speed && W.PIRATE.speed > W.SHIPS.coastferry.speed && W.PIRATE.speed > W.GUARDS.tender.speed && W.PIRATE.speed < W.GUARDS.cutter.speed && W.PIRATE.speed < W.GUARDS.patrol.speed,
    `a pirate boat (${W.PIRATE.speed}) outruns feeder ships, coastal ferries and a tender (${W.GUARDS.tender.speed}), but not a cutter (${W.GUARDS.cutter.speed}) or a patrol boat (${W.GUARDS.patrol.speed})`);
  const chase = type => {
    const { s, town, ca } = setup(); town.misses = 5; W.piratesMonthly(s); s.delivered = 30000;
    const p = s.pirates[0]; s.pirates.splice(1);
    const g = W.buyGuard(s, type, { posts: [ca.id] }).guard;
    // the guard starts three tiles from the boat, on water both can use
    const from = Math.floor(p.y) * 160 + Math.floor(p.x); let at = -1;
    for (let r = 3; r < 8 && at < 0; r++) for (let k = 0; k < 16 && at < 0; k++) { const x = Math.round(p.x + r * Math.cos(k / 16 * 6.283)), y = Math.round(p.y + r * Math.sin(k / 16 * 6.283)); const i = y * 160 + x; if (x > 0 && y > 0 && x < 160 && y < 160 && W.wetMax(s, i, W.GUARDS[type].draft) && s.comp[1][i] === s.comp[1][from]) at = i; }
    g.x = at % 160 + 0.5; g.y = Math.floor(at / 160) + 0.5; g.path = null; g.state = 'chase'; g.target = p.id;
    const d0 = Math.hypot(g.x - p.x, g.y - p.y); let fled = false, gap = 0, k = 0;
    for (; k < W.TPD * 20 && s.pirates.includes(p); k++) { W.tick(s); if (p.state === 'flee') fled = true; if (k === W.TPD * 6) gap = Math.hypot(g.x - p.x, g.y - p.y) - d0; }
    return { sunk: !s.pirates.includes(p), fled, gap, days: (k / W.TPD).toFixed(1) };
  };
  const t = chase('tender'), c = chase('patrol');
  check(t.fled && t.gap > 1, `a pirate boat runs from a tender chasing it and pulls away (${t.gap.toFixed(1)} tiles farther after six days${t.sunk ? `; cornered after ${t.days} days` : ''})`);
  check(c.sunk, `a patrol boat runs it down (${c.days} days)`);
}

// ---- saves keep the coast guard, the pirates and the ships they hold
{
  const { s, town, ship } = setup(); town.misses = 5; W.piratesMonthly(s);
  const p = s.pirates[0]; alongside(s, p, ship); W.attack(s, p, ship);
  const g = W.buyGuard(s, 'tender', { area: town.harbour }).guard; g.state = 'wait'; g.wait = 1e6; g.x = (p.x + 60) % 160; g.y = (p.y + 60) % 160;   // kept far off, so the held ship stays held
  ticks(s, W.TPD * 2);
  const back = W.deserialize(W.serialize(s));
  check(back.version === W.SAVE_VERSION && back.guards.length === s.guards.length && back.pirates.length === s.pirates.length && back.ships[0].seized && back.towns.find(t => t.id === town.id).misses === 5,
    'a save keeps coast guard ships, pirate boats, held ships and towns\' missed requests');
  let err = null; try { ticks(back, W.TPD * W.DPM); } catch (e) { err = e; }
  check(!err && back.month === s.month + 1, 'and the game goes on after loading');
}
