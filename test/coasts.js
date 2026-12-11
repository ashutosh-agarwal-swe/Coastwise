// Coasts: a new sea is drawn as one of six kinds of coast. The mixed coast is the original map, term for term;
// fjords cut deep inlets into steep land, an archipelago scatters islands over shallow sounds, a river delta
// splits a great river into channels behind mud flats, a reef coast puts a broken barrier reef offshore, and
// northern ice freezes rivers, lakes and shallow water from the first December to March (the winter a company starts in stays open).
const check = require('./lib/check.cjs');
const S = require('../sim.js'), W1 = S.sized(100), W = S.sized(220);
const ticks = (Wx, s, n) => { for (let k = 0; k < n; k++) Wx.tick(s); };
const month = (Wx, s) => ticks(Wx, s, Wx.TPD * Wx.DPM);
const seeds = [1, 2, 3, 4, 5, 6];
const make = (c, seed) => W1.create(seed, { coast: c });

// ---- the mixed coast is the map every earlier game had
{
  // terrain checksums from the build before coasts existed, seeds 1 to 6 on the 100 × 100 map
  const before = [-1776016134, 1185038659, -764875602, -21485421, -557258304, -26670079];
  const h = s => { let x = 0; for (let i = 0; i < s.hc.length; i++) x = (x * 31 + Math.round(s.hc[i] * 1000)) | 0; return x; };
  const got = seeds.map(seed => h(W1.create(seed)));
  check(got.every((v, k) => v === before[k]), 'the mixed coast draws exactly the maps of earlier versions');
  check(seeds.every(seed => h(make('classic', seed)) === got[seed - 1] && W1.create(seed).coast === 'classic'), 'a new sea with no coast named is the mixed coast');
}

// ---- every coast gives a good first route, keeps its kind through a save, and grows its own outer rings
{
  for (const c of S.COAST_IDS) {
    const maps = seeds.map(seed => make(c, seed));
    const good = maps.filter(s => s.suggest && s.suggest.cargo).length;
    check(good === maps.length, `${S.COASTS[c].name}: ${good} of ${maps.length} maps have a first ferry route and a first cargo route`);
    const back = W1.deserialize(W1.serialize(maps[0]));
    check(back.coast === c && back.reef.every((v, i) => v === maps[0].reef[i]), `${S.COASTS[c].name}: the coast and its reefs survive a save`);
  }
  const big = W.create(4, { coast: 'reef' }), core = (x, y) => x >= 60 && y >= 60 && x < 160 && y < 160;
  let outer = 0; for (let i = 0; i < big.reef.length; i++) if (big.reef[i] && !core(i % 220, (i / 220) | 0)) outer++;
  check(big.coast === 'reef' && big.N === 220 && outer > 200, `the outer regions of a reef coast have their own reef (${outer} tiles)`);
  const t0 = Date.now(), open = W.create(2, { coast: 'fjords', open: true }), took = Date.now() - t0;
  check(open.coast === 'fjords' && !open.regions && open.suggest && took < 4000, `an open 220 × 220 sea of fjords is ready in ${took} ms`);
}

// ---- each coast has its own shape
{
  const N = 100, at = (s, x, y) => x >= 0 && y >= 0 && x < N && y < N ? s.depth[y * N + x] : -1;
  const sum = (c, f) => seeds.reduce((a, seed) => a + f(make(c, seed)), 0) / seeds.length;
  // deep, narrow water: three or more deep with land two tiles away on both sides
  const narrowDeep = s => { let n = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (at(s, x, y) >= 3 && ((at(s, x - 2, y) < 0.2 && at(s, x + 2, y) < 0.2) || (at(s, x, y - 2) < 0.2 && at(s, x, y + 2) < 0.2))) n++; return n; };
  // islands: dry land cut off from the map's west edge
  const islands = s => {
    const seen = new Uint8Array(N * N); let n = 0;
    for (let i = 0; i < N * N; i++) {
      if (seen[i] || s.depth[i] > 0.2) continue;
      const q = [i]; seen[i] = 1; let size = 0, west = false;
      while (q.length) { const v = q.pop(), x = v % N, y = (v / N) | 0; size++; if (x === 0) west = true;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy, j = Y * N + X; if (X >= 0 && Y >= 0 && X < N && Y < N && !seen[j] && s.depth[j] <= 0.2) { seen[j] = 1; q.push(j); } } }
      if (!west && size >= 4) n++;
    }
    return n;
  };
  const flats = s => { let n = 0; for (let i = 0; i < N * N; i++) if (s.kind[i] === 1 && s.depth[i] >= 0.25 && s.depth[i] < 0.6) n++; return n; };
  const channels = s => { let n = 0; for (let i = 0; i < N * N; i++) if (s.kind[i] === 2 && s.depth[i] >= 2.2) n++; return n; };
  const shallowSea = s => { let n = 0, w = 0; for (let i = 0; i < N * N; i++) if (s.kind[i] === 1 && s.depth[i] > 0.2) { w++; if (s.depth[i] < 5) n++; } return n / w; };
  const fj = [sum('fjords', narrowDeep), sum('classic', narrowDeep)];
  check(fj[0] > fj[1] * 3 && fj[0] > 60, `fjords cut deep, narrow inlets (${fj[0].toFixed(0)} narrow deep tiles a map; the mixed coast ${fj[1].toFixed(0)})`);
  const is = [sum('archipelago', islands), sum('classic', islands)];
  check(is[0] > is[1] * 2 && is[0] >= 8, `an archipelago is full of islands (${is[0].toFixed(1)} a map; the mixed coast ${is[1].toFixed(1)})`);
  const sh = [sum('archipelago', shallowSea), sum('classic', shallowSea)];
  check(sh[0] > 0.8 && sh[0] > sh[1] + 0.25, `its sounds are shallow: ${(sh[0] * 100).toFixed(0)}% of its sea is under 5 deep (the mixed coast ${(sh[1] * 100).toFixed(0)}%)`);
  const fl = [sum('delta', flats), sum('classic', flats)], ch = [sum('delta', channels), sum('classic', channels)];
  check(fl[0] > fl[1] * 2 && fl[0] > 400, `a river delta has wide mud flats (${fl[0].toFixed(0)} tidal tiles a map; the mixed coast ${fl[1].toFixed(0)})`);
  check(ch[0] > ch[1] + 60, `and a great river with channels deep enough for coastal ships (${ch[0].toFixed(0)} tiles; the mixed coast ${ch[1].toFixed(0)})`);
}

// ---- a reef stops every ship; its passes let them through, and dredging cuts a new one
{
  let blocked = true, reefs = 0, joined = 0, lagoons = 0;
  for (const seed of seeds) {
    const s = make('reef', seed);
    for (let i = 0; i < s.reef.length; i++) if (s.reef[i]) { reefs++; if ([1, 2, 3].some(d => W1.wetMax(s, i, d))) blocked = false; }
    // the lagoon behind the reef is joined to the open sea for small craft
    const main = W1.idx(99, 50), comp = s.comp[1];
    for (let i = 0; i < s.reef.length; i++) if (s.reef[i]) for (const d of [-1, 1, -100, 100]) { const j = i + d; if (j >= 0 && j < 10000 && !s.reef[j] && s.depth[j] >= 0.6 && s.depth[j] <= 1.8) { lagoons++; if (comp[j] === comp[main]) joined++; } }
  }
  check(reefs > 600 && blocked, `no ship crosses a reef at any tide (${reefs} reef tiles over ${seeds.length} maps)`);
  check(lagoons > 0 && joined / lagoons > 0.9, `the lagoons behind the reefs reach the open sea through passes (${joined} of ${lagoons} lagoon edges)`);
  const s = make('reef', 3); s.money = 1e7;
  const i = s.reef.findIndex((v, k) => v && S.sized(100).owns(s, k % 100, (k / 100) | 0) && !W1.buildingBeside(s, k % 100, (k / 100) | 0));
  const r = W1.dredge(s, [[i % 100, (i / 100) | 0]], 2);
  check(r.ok && !s.reef[i] && W1.wetMax(s, i, 2), 'dredging a reef tile clears the coral and lets coastal ships through');
}

// ---- northern ice
{
  check(!S.iceSeason({ coast: 'ice', month: 0 }) && !S.iceSeason({ coast: 'ice', month: 2 }), 'the first winter is open water: a new company has a year to settle in');
  check(S.iceSeason({ coast: 'ice', month: 11 }) && S.iceSeason({ coast: 'ice', month: 14 }) && !S.iceSeason({ coast: 'ice', month: 15 }) && !S.iceSeason({ coast: 'classic', month: 13 }), 'from the first December the ice lasts to the end of March, on the ice coast only');
  // seed 2's first ferry route ends at a terminal on water that freezes
  const s = W1.create(2, { coast: 'ice' }); s.money = 1e7;
  const g = s.suggest, a = W1.build(s, 'paxterm', g.ax, g.ay).term, b = W1.build(s, 'paxterm', g.bx, g.by).term;
  W1.build(s, 'depot', g.yx, g.yy);
  const r = W1.createRoute(s, [a.id, b.id], g.ship).route; W1.buyShip(s, r.id); W1.buyShip(s, r.id);
  s.month = 9; month(W1, s);
  const warned = s.events.some(e => /ice comes in December/.test(e.msg));
  check(warned && !s.ice.some(v => v), 'a month before, the company is warned; the water is still open');
  s.events.length = 0; month(W1, s);
  const frozen = s.ice.reduce((n, v) => n + v, 0), river = s.ice.findIndex((v, i) => v && s.kind[i] === 2);
  check(frozen > 300 && river >= 0 && s.ice[b.berth] && s.events.some(e => /ice is in/.test(e.msg)), `in December the rivers, lakes and shallows freeze (${frozen} tiles, ${b.name}'s berth among them)`);
  let deepOpen = true; for (let i = 0; i < s.ice.length; i++) if (s.ice[i] && s.depth[i] >= W1.NEED[2] && s.kind[i] === 1) deepOpen = false;
  check(deepOpen && !W1.wetNow(s, river, 1), 'frozen water stops every ship; water deep enough for coastal ships stays open');
  ticks(W1, s, W1.TPD * 10);
  const held = s.ships.filter(sh => sh.hold === 'ice'), where = held.map(sh => [sh.x, sh.y]);
  ticks(W1, s, W1.TPD * 6);
  const still = held.every((sh, k) => sh.hold === 'ice' && Math.hypot(sh.x - where[k][0], sh.y - where[k][1]) < 0.01);
  check(held.length >= 1 && still, `ships caught by the ice stay put until the thaw (${held.length} of ${s.ships.length} frozen in)`);
  const back = W1.deserialize(W1.serialize(s));
  check(back.ice && back.ice.reduce((n, v) => n + v, 0) === frozen && !('ice' in JSON.parse(W1.serialize(s))), 'the ice is worked out again on loading, not stored in the save');
  s.month = 14; s.events.length = 0; month(W1, s);
  check(!s.ice.some(v => v) && s.events.some(e => /broken up/.test(e.msg)), 'in April the ice breaks up');
  ticks(W1, s, W1.TPD * 2);
  check(held.every((sh, k) => sh.hold !== 'ice' && Math.hypot(sh.x - where[k][0], sh.y - where[k][1]) > 0.3), 'and the ships sail on');
  const plain = W1.create(1); plain.month = 10; month(W1, plain); month(W1, plain);
  check(!plain.ice, 'other coasts never freeze');
}

// ---- a save from before coasts opens as the mixed coast
{
  const s = W1.create(3), o = JSON.parse(W1.serialize(s));
  delete o.coast; delete o.reef; o.version = 6;
  const back = W1.deserialize(o);
  check(back.coast === 'classic' && back.reef.length === 10000 && !back.reef.some(v => v) && back.version === W1.SAVE_VERSION, 'a format-6 save opens as the mixed coast with no reefs');
  const big = W.deserialize(o);
  check(big.N === 220 && big.coast === 'classic' && big.reef.length === 220 * 220, 'and grows into the 220 × 220 world');
  // a real company saved by version 0.4 on its 160 × 160 world, with a tender on patrol
  const raw = require('zlib').gunzipSync(require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'wakeline-v6-0.4.json.gz'))).toString(), o6 = JSON.parse(raw);
  const v6 = W.deserialize(raw), off = 30;
  check(v6.N === 220 && v6.regions.owned.join() === 'c' && v6.guards.length === 1 && v6.ships.length === o6.ships.length, 'a 160 × 160 company from version 0.4 opens in the 220 × 220 world with its regions, ships and tender');
  check(v6.towns.every(t => { const u = o6.towns.find(x => x.id === t.id); return !u || (t.x === u.x + off && t.y === u.y + off); }) && v6.guards[0].x === o6.guards[0].x + off, 'everything on it moves out by the new ring\'s width');
}


// ---- ships for the new coasts: the ice-class barge, the hovercraft and the icebreaker
{
  const plain = W1.create(3); plain.money = 1e7; plain.delivered = 5000;
  const g0 = plain.suggest, c0 = g0.cargo, t1 = W1.build(plain, 'cargoterm', c0.ax, c0.ay).term, t2 = W1.build(plain, 'cargoterm', c0.bx, c0.by).term;
  const r0 = W1.createRoute(plain, [t1.id, t2.id], 'icebarge'), b0 = W1.buyGuard(plain, 'icebreaker', { posts: [t1.id] });
  check(!r0.ok && /ice coast/i.test(r0.msg || r0.error || JSON.stringify(r0)) && !b0.ok && !S.soldHere(plain, S.SHIPS.icebarge) && S.soldHere(plain, S.SHIPS.hovercraft), 'the ice-class barge and the icebreaker are sold only on the ice coast; the hovercraft everywhere');

  // seed 6 on the ice coast: its first cargo route crosses frozen water and both its berths freeze, and so does its ferry route
  const world = (extra) => {
    const s = W1.create(6, { coast: 'ice' }); s.money = 1e7; s.delivered = 3000;
    const g = s.suggest, c = g.cargo;
    W1.build(s, 'depot', g.yx, g.yy); if (c.yx != null) W1.build(s, 'depot', c.yx, c.yy);
    const ca = W1.build(s, 'cargoterm', c.ax, c.ay).term, cb = W1.build(s, 'cargoterm', c.bx, c.by).term;
    const pa = W1.build(s, 'paxterm', g.ax, g.ay).term, pb = W1.build(s, 'paxterm', g.bx, g.by).term;
    if (extra) extra(s, { ca, cb, pa, pb });
    s.month = 10; month(W1, s);   // to the first freeze
    return { s, ca, cb, pa, pb };
  };
  const moves = (s, list, days) => { const at = list.map(sh => [sh.x, sh.y]); let held = 0; for (let k = 0; k < days * W1.TPD; k++) { W1.tick(s); for (const sh of list) if (sh.hold === 'ice') held++; } return { moved: list.map((sh, k) => Math.hypot(sh.x - at[k][0], sh.y - at[k][1])), held }; };
  {
    const { s, ca, cb } = world((s, t) => {
      const rb = W1.createRoute(s, [t.ca.id, t.cb.id], 'barge').route, ri = W1.createRoute(s, [t.ca.id, t.cb.id], 'icebarge').route;
      W1.buyShip(s, rb.id); W1.buyShip(s, ri.id); s.testRoutes = [rb.id, ri.id];
    });
    check(s.ice[ca.berth] && s.ice[cb.berth], 'both ends of the test route are frozen in');
    const barge = s.ships.filter(sh => sh.type === 'barge'), ice = s.ships.filter(sh => sh.type === 'icebarge');
    for (let k = 0; k < W1.TPD * 30 && !barge.every(sh => sh.hold === 'ice'); k++) W1.tick(s);   // until the barge reaches the ice
    const m = moves(s, barge, 6), mi = moves(s, ice, 6);
    check(m.moved.every(d => d < 0.01) && barge.every(sh => sh.hold === 'ice' || sh.state === 'dock'), 'a river barge sits frozen in');
    check(mi.moved.every(d => d > 1) && mi.held === 0, `an ice-class barge sails on through the ice (${mi.moved.map(d => d.toFixed(0)).join(', ')} tiles in six days)`);
  }
  {
    const { s } = world((s, t) => { const r = W1.createRoute(s, [t.pa.id, t.pb.id], 'hovercraft').route; W1.buyShip(s, r.id); W1.buyShip(s, r.id); });
    ticks(W1, s, W1.TPD * 4);
    let held = 0; for (let k = 0; k < W1.TPD * 10; k++) { W1.tick(s); for (const sh of s.ships) if (sh.hold === 'ice' || sh.hold === 'tide') held++; }
    check(held === 0 && s.ships.every(sh => sh.type === 'hovercraft'), 'a hovercraft never waits for the ice or the tide');
  }
  {
    // the same passenger route frozen in, with and without an icebreaker posted between its ports
    const run = breaker => {
      const w = world((s, t) => {
        const r = W1.createRoute(s, [t.pa.id, t.pb.id], s.suggest.ship).route; W1.buyShip(s, r.id); W1.buyShip(s, r.id);
        if (breaker) { const b = W1.buyGuard(s, 'icebreaker', { posts: [t.pa.id, t.pb.id] }); s.breakerOk = b.ok; }
      });
      const d0 = w.s.delivered; ticks(W1, w.s, W1.TPD * 60);
      return { ...w, carried: w.s.delivered - d0 };
    };
    const without = run(false), withB = run(true), s = withB.s;
    check(s.breakerOk && withB.carried > without.carried * 1.5 + 20, `an icebreaker posted between the two ports keeps the ferry running (${withB.carried} passengers in the first 60 days of ice; ${without.carried} without)`);
    const lane = s.iceOpen ? s.iceOpen.size : 0, br = s.guards.find(x => x.type === 'icebreaker');
    check(lane > 20 && br && !s.pirates.length, `it leaves an open lane behind it (${lane} tiles)`);
    const back = W1.deserialize(W1.serialize(s));
    check(back.iceOpen.size === lane && [...back.iceOpen.keys()].every(i => !back.ice[i]), 'the open lane survives a save');
    W1.sellGuard(s, br.id); const frozenBefore = s.ice.reduce((n, v) => n + v, 0);
    ticks(W1, s, W1.TPD * (W1.ICE_LANE.days + 2));
    check(s.iceOpen.size === 0 && s.ice.reduce((n, v) => n + v, 0) > frozenBefore, `with no icebreaker the lane freezes over again within ${W1.ICE_LANE.days} days`);
  }
}

// ---- ice and reef follow dredging and building up land at once; lanes move when a world grows
{
  const s = W1.create(2, { coast: 'ice' }); s.money = 1e8; s.month = 11; W1.updateIce(s, true);
  const ok = i => { const x = i % 100, y = (i / 100) | 0; return W1.owns(s, x, y) && !W1.buildingBeside(s, x, y) && !s.occ[i] && !s.rapid[i]; };
  const sea = s.ice.findIndex((v, i) => v && s.kind[i] === 1 && s.depth[i] > 0.5 && ok(i));
  const r = W1.dredge(s, [[sea % 100, (sea / 100) | 0]], 2);
  check(r.ok && !s.ice[sea] && s.dirty.ice, 'dredging frozen shallows to open water clears the ice at once, not at the end of the month');
  const river = s.ice.findIndex((v, i) => v && s.kind[i] === 2 && ok(i));
  const f = W1.fill(s, [[river % 100, (river / 100) | 0]]);
  check(f.ok && s.depth[river] <= 0.2 && !s.ice[river], 'building up a frozen river to dry land leaves no ice on it');
  const reefSea = W1.create(3, { coast: 'reef' }); reefSea.money = 1e8;
  const k = reefSea.reef.findIndex((v, i) => v && W1.owns(reefSea, i % 100, (i / 100) | 0) && !W1.buildingBeside(reefSea, i % 100, (i / 100) | 0));
  const f2 = W1.fill(reefSea, [[k % 100, (k / 100) | 0]]);
  check(f2.ok && reefSea.depth[k] <= 0.2 && !reefSea.reef[k], 'building up a reef to dry land clears the reef');
  // the icebreaker's lane changes only the small depth texture, not the ground texture
  s.dirty.tiles.clear(); s.dirty.ice = false;
  const lane = s.ice.findIndex(v => v), n = S.sized(100).breakIce(s, lane % 100 + 0.5, ((lane / 100) | 0) + 0.5);
  check(n > 0 && s.dirty.ice && s.dirty.tiles.size === 0, 'breaking ice marks the ice layer for redrawing, not the 2640-pixel ground texture');
  // a 160 × 160 ice-coast company saved in winter keeps its icebreaker lanes when it opens in the 220 × 220 world
  const W2 = S.sized(160), m = W2.create(5, { coast: 'ice' }); m.month = 11; W2.updateIce(m, true);
  const at = m.ice.findIndex(v => v); W2.breakIce(m, at % 160 + 0.5, ((at / 160) | 0) + 0.5);
  const keys = [...m.iceOpen.keys()], big = W.deserialize(W2.serialize(m));
  const moved = keys.map(i => (((i / 160) | 0) + 30) * 220 + (i % 160) + 30);
  check(keys.length > 0 && big.iceOpen.size === keys.length && moved.every(i => big.iceOpen.has(i) && !big.ice[i]), `its open lanes move with the map when the world grows (${keys.length} tiles)`);
}

// ---- a refused build-up puts back the reef, ice and icebreaker lanes it cleared on the way
{
  // a fill that also touches the water beside a berth is refused for making the berth too shallow
  const refusedWith = (s, tiles, term) => {
    const bx = term.berth % 100, by = (term.berth / 100) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const x = bx + dx, y = by + dy; if (!W1.inMap(x, y) || W1.idx(x, y) === term.berth) continue;
      const r = W1.fill(s, [...tiles, [x, y]]);
      if (!r.ok && /shallow|cut off/.test(r.msg)) return r;
      if (r.ok) return null;   // it went through: not a useful test spot
    }
    return null;
  };
  const s = W1.create(2, { coast: 'ice' }); s.money = 1e8; s.month = 11; W1.updateIce(s, true);
  const g = s.suggest, a = W1.build(s, 'paxterm', g.ax, g.ay).term;
  const owned = i => W1.owns(s, i % 100, (i / 100) | 0) && !W1.buildingBeside(s, i % 100, (i / 100) | 0) && !s.occ[i] && !s.rapid[i];
  const frozen = s.ice.findIndex((v, i) => v && owned(i) && Math.hypot(i % 100 - a.x, ((i / 100) | 0) - a.y) > 6);
  const lt = s.ice.findIndex((v, i) => v && owned(i) && i !== frozen && Math.hypot(i % 100 - (frozen % 100), ((i / 100) | 0) - ((frozen / 100) | 0)) > 4 && Math.hypot(i % 100 - a.x, ((i / 100) | 0) - a.y) > 6);
  W1.breakIce(s, lt % 100 + 0.5, ((lt / 100) | 0) + 0.5);
  const lanes = new Map(s.iceOpen), money = s.money;
  const r = refusedWith(s, [[frozen % 100, (frozen / 100) | 0], [lt % 100, (lt / 100) | 0]], a);
  check(r && s.ice[frozen] === 1 && !s.ice[lt] && s.iceOpen.size === lanes.size && [...lanes].every(([i, u]) => s.iceOpen.get(i) === u) && s.money === money,
    `a refused build-up over frozen water and an icebreaker's lane leaves both as they were (${r ? r.msg : 'no refusal found'})`);
  const t = W1.create(3, { coast: 'reef' }); t.money = 1e8;
  const tg = t.suggest, ta = W1.build(t, 'paxterm', tg.ax, tg.ay).term;
  const reef = t.reef.findIndex((v, i) => v && W1.owns(t, i % 100, (i / 100) | 0) && !W1.buildingBeside(t, i % 100, (i / 100) | 0));
  const count = t.reef.reduce((n, v) => n + v, 0);
  const r2 = refusedWith(t, [[reef % 100, (reef / 100) | 0]], ta);
  check(r2 && t.reef[reef] === 1 && t.reef.reduce((n, v) => n + v, 0) === count, `a refused build-up over a reef leaves the reef (${r2 ? r2.msg : 'no refusal found'})`);
  check(/hovercraft/i.test(W1.MILESTONES.find(m => m.at === S.SHIPS.hovercraft.unlock).unlocks), 'the milestone that unlocks the hovercraft says so');
}
