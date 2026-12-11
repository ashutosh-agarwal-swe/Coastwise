// Changing coasts: spring and neap tides magnified up long inlets, sea stacks, silt refilling dredged channels,
// erosion from the eleventh year with seawalls, groins and breakwaters, the atoll coast, and saves of all of it.
const check = require('./lib/check.cjs');
const S = require('../sim.js'), W1 = S.sized(100), W = S.sized(220);
const N1 = W1.N;
const ticks = (Wx, s, n) => { for (let k = 0; k < n; k++) Wx.tick(s); };
const months = (Wx, s, n) => ticks(Wx, s, Wx.TPD * Wx.DPM * n);
const count = a => a.reduce((x, v) => x + (v ? 1 : 0), 0);

// ---- tides: biggest up a long inlet, as the open coast's elsewhere; springs and neaps
{
  const f = W1.create(3, { coast: 'fjords' });
  let inlet = -1, open = -1, lake = -1;
  for (let i = 0; i < N1 * N1; i++) {
    if (f.depth[i] <= 0.2) continue;
    if (W1.ampAt(f, i) > 1.6 && inlet < 0) inlet = i;
    if (f.kind[i] === 1 && W1.ampAt(f, i) === 1 && f.expo[i] > 200 && open < 0) open = i;
    if (f.kind[i] === 3 && lake < 0) lake = i;
  }
  check(inlet >= 0 && open >= 0, `fjords: the tide is magnified up an inlet (up to ${(1 + Math.max(...f.tideAmp) / 100).toFixed(2)} times) and as the open coast's out at sea`);
  check(lake < 0 || W1.ampAt(f, lake) === 1, 'a lake keeps the open coast\'s tide');
  // wetNow follows the tide where the ship is: a tile that needs more than the open coast's tide but less than the inlet's
  const s = { ...f, tick: 10 };   // spring high water
  check(Math.abs(W1.tideAt(s, inlet) - W1.tide(s) * W1.ampAt(f, inlet)) < 1e-9 && W1.maxTideAt(f, inlet) > W1.TIDE_MAX * 1.6, 'the tide at a tile is the open coast\'s times the tile\'s factor');
  const neap = { tick: Math.round(W1.LUNAR_HALF / 2 * W1.TPD) }, spring = { tick: 0 };
  check(W1.springNeap(spring) === 1 && Math.abs(W1.springNeap(neap) - W1.NEAP) < 1e-6, `spring tides at the new moon, neaps (${W1.NEAP} of the range) a week later`);
  // the planner expects a wait for water only spring tides cover, and a smaller one for water every high water covers
  const fake = { rapid: new Uint8Array(4), depth: Float32Array.of(1.9, 1.9, 1.3, 1.3), tideAmp: null };
  const w1 = W1.tideWait(fake, [0, 1], 2, 0.4), w2 = W1.tideWait(fake, [2, 3], 2, 0.4);
  check(w1 > 0 && w1 < W1.TPD && w2 > W1.TPD * 2, `the planner counts the wait for the tide: ${(w1 / W1.TPD).toFixed(1)} days for a shallow bar, ${(w2 / W1.TPD).toFixed(1)} for one only spring tides cover`);
}

// ---- sea stacks: off rocky headlands, never in a channel, clear of the guided sites
{
  let fjordStacks = 0, blocks = true, clear = true, deltaStacks = 0;
  for (const seed of [1, 2, 3]) {
    const s = W1.create(seed, { coast: 'fjords' }); fjordStacks += count(s.stack);
    for (let i = 0; i < N1 * N1; i++) if (s.stack[i] && (W1.wetMax(s, i, 1) || W1.wetNow(s, i, 1))) blocks = false;
    const g = s.suggest; for (let i = 0; i < N1 * N1; i++) if (s.stack[i]) for (const [x, y] of [[g.ax, g.ay], [g.bx, g.by]]) if (Math.abs(i % N1 - x) <= 5 && Math.abs(((i / N1) | 0) - y) <= 5) clear = false;
    deltaStacks += count(W1.create(seed, { coast: 'delta' }).stack);
  }
  const bigStacks = count(W.create(3, { coast: 'fjords' }).stack);
  check(fjordStacks >= 3 && bigStacks >= 10 && deltaStacks === 0, `sea stacks stand off the fjords' headlands (${fjordStacks} on three home coasts, ${bigStacks} on a whole world) and none on the low delta`);
  check(blocks, 'no ship passes a stack at any tide');
  check(clear, 'no stack stands within five tiles of a site First steps marks');
}

// a company with a ferry route on the guided sites, for silt, erosion and defences
function company(seed, opts) {
  const s = W1.create(seed, opts), g = s.suggest; s.money = 5e6;
  W1.build(s, 'depot', g.yx, g.yy);
  const a = W1.build(s, 'paxterm', g.ax, g.ay).term, b = W1.build(s, 'paxterm', g.bx, g.by).term;
  const r = W1.createRoute(s, [a.id, b.id], g.ship).route; W1.buyShip(s, r.id);
  return { s, a, b, r };
}
// open water by a terminal that can be dredged
function shallowsNear(s, t, want) {
  const out = [];
  for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
    const x = t.x + dx, y = t.y + dy; if (!W1.inMap(x, y)) continue; const i = y * N1 + x;
    if (s.depth[i] > 0.4 && s.depth[i] < 1.6 && s.kind[i] === 1 && !W1.buildingBeside(s, x, y) && !s.stack[i] && !s.terms.some(q => q.berth === i)) out.push([x, y]);
    if (out.length >= want) return out;
  }
  return out;
}

// ---- silt: dredged water fills back toward its old depth, faster after storms; dredging it again costs half
{
  const { s, a } = company(1);
  const tiles = shallowsNear(s, a, 6);
  const before = tiles.map(([x, y]) => s.depth[y * N1 + x]);
  const r = W1.dredge(s, tiles, 2);
  const dug = tiles.map(([x, y]) => s.depth[y * N1 + x]);
  check(r.ok && s.hc0.size > 0 && tiles.every(([x, y]) => s.dredged[y * N1 + x]), `dredging ${tiles.length} tiles remembers the corners' old heights (${s.hc0.size})`);
  months(W1, s, 6);
  const six = tiles.map(([x, y]) => s.depth[y * N1 + x]);
  check(six.every((d, k) => d < dug[k] - 0.05 && d > before[k] - 0.01), `after six months the channel is shallower (${(dug[0]).toFixed(2)} to ${six[0].toFixed(2)}) but no shallower than before it was dug`);
  const plan = W1.dredgePlan(s, tiles, 2);
  check(plan.n === tiles.length && plan.cost === tiles.length * W1.DREDGE[2].cost / 2, `dredging the silted channel again costs half ($${plan.cost.toLocaleString()})`);
  // storms speed it up
  const t1 = company(1), t2 = company(1);
  for (const q of [t1, t2]) W1.dredge(q.s, tiles, 2);
  t2.s.stormMonth = true; W1.siltMonth(t2.s); t1.s.stormMonth = false; W1.siltMonth(t1.s);
  const i0 = tiles[0][1] * N1 + tiles[0][0];
  check(t1.s.depth[i0] - t2.s.depth[i0] > 0.02, 'a month with a storm fills the channel faster');
  // in time the channel is back to its natural bed, and forgotten
  for (let k = 0; k < 200; k++) { s.stormMonth = true; W1.siltMonth(s); }
  check(tiles.every(([x, y], k) => Math.abs(s.depth[y * N1 + x] - before[k]) < 0.02 && !s.dredged[y * N1 + x]) && s.hc0.size === 0, 'given long enough, the channel is back to its old depth and no longer counts as dredged');
  // a company with silt off keeps its channels
  const off = company(1, { silt: false }); W1.dredge(off.s, tiles, 2); const keep = off.s.depth[i0]; months(W1, off.s, 6);
  check(off.s.depth[i0] === keep, 'with silt off, a dredged channel stays as it was dug');
  // a deep-water berth's upkeep keeps it dredged
  const d = company(2); d.s.delivered = 1e5; const dr = W1.deepBerth(d.s, d.a.id), bx = d.a.berth % N1, by = (d.a.berth / N1) | 0;
  check(dr.ok && ![[bx, by], [bx + 1, by], [bx, by + 1], [bx + 1, by + 1]].some(([cx, cy]) => d.s.hc0.has(cy * (N1 + 1) + cx)), 'a deep-water berth does not silt');
}

// ---- silt warnings: when silt chokes the water a route needs, the player is told
{
  let warned = 0, tried = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    const { s, a, r } = company(seed); tried++;
    // every tile of water round the first terminal's berth was dug out of a bed 0.5 deep, and is silting back
    const bx = a.berth % N1, by = (a.berth / N1) | 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const x = bx + dx, y = by + dy; if (!W1.inMap(x, y) || s.depth[y * N1 + x] <= 0.2) continue;
      s.dredged[y * N1 + x] = 2;
      for (const [cx, cy] of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]) { const c = cy * (N1 + 1) + cx; if (!s.hc0.has(c) && s.hc[c] < -0.5) s.hc0.set(c, -0.5); }
    }
    s.events = [];
    for (let m = 0; m < 60; m++) { s.stormMonth = true; W1.siltMonth(s); }
    if (s.events.some(e => /Silt (is filling|has closed)/.test(e.msg) && e.msg.includes(r.name))) warned++;
  }
  check(warned === tried, `when silt chokes the water a route needs, the player is told (${warned} of ${tried} maps)`);
}

// ---- erosion: nothing before the eleventh year; then marked a year ahead, then lost unless a seawall guards it
{
  const { s } = company(1);
  s.month = 119; months(W1, s, 1);   // into January of the eleventh year
  const marked = s.erode.slice();
  check(s.month === 120 && marked.length > 0 && marked.every(e => e.due === 132), `January ${2026 + 10}: ${marked.length} stretches of shore are marked, all to go a year later`);
  const early = company(1); early.s.month = 107; months(W1, early.s, 1);
  check(early.s.erode.length === 0, 'nothing is marked before the eleventh year');
  // guard one of them with a seawall on the shore beside it
  let guarded = null, wall = null;
  for (const e of marked) {
    const x = e.i % N1, y = (e.i / N1) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) if (!W1.defenceCheck(s, 'seawall', x + dx, y + dy)) { wall = W1.buildDefence(s, 'seawall', x + dx, y + dy); guarded = e; break; }
    if (guarded) break;
  }
  check(guarded && wall.ok && !s.erode.some(e => e.i === guarded.i), 'a seawall beside a marked stretch of shore saves it at once');
  const routes = () => s.routes.every(r => { const st = r.stops.map(id => W1.termById(s, id)); return st.every((q, k) => W1.findPath(s, q.berth, st[(k + 1) % st.length].berth, W1.SHIPS[r.shipType].draft)); });
  const ok0 = routes();
  s.month = 131; months(W1, s, 1);
  const gone = marked.filter(e => e !== guarded && s.depth[e.i] > 0.2).length, left = marked.filter(e => e !== guarded).length;
  check(gone >= Math.ceil(left * 0.7) && s.depth[guarded.i] <= 0.2, `a year later the sea has taken ${gone} of the ${left} unguarded stretches, and the guarded one stands`);
  check(ok0 && routes(), 'the sand washed down-drift never cuts a route');
  check(s.erode.every(e => e.due === 144) && s.erode.length > 0, 'and next year\'s stretches are marked');
  const off = company(1, { erosion: false }); off.s.month = 119; months(W1, off.s, 13);
  check(off.s.erode.length === 0, 'with erosion off, the coast stays as it is');
}

// ---- erosion takes a terminal: half refunded, its routes skip it, a route left with one stop closes
{
  const { s, a, b, r } = company(2);
  const g = s.suggest, c = W1.build(s, 'paxterm', g.ax, g.ay) ;
  // a third terminal on the route: a second terminal near the first town
  let third = null;
  for (let dy = -4; dy <= 4 && !third; dy++) for (let dx = -4; dx <= 4 && !third; dx++) { const q = W1.build(s, 'paxterm', b.x + dx, b.y + dy); if (q.ok && W1.findPath(s, q.term.berth, a.berth, 2)) third = q.term; }
  const r3 = third && W1.createRoute(s, [a.id, b.id, third.id], s.suggest.ship).route; if (r3) W1.buyShip(s, r3.id);
  const m0 = s.money, ships0 = s.ships.length;
  s.erode = [{ i: b.y * N1 + b.x, due: 132 }]; s.month = 132;
  const ok = W1.erodeTile(s, b.x, b.y);
  check(!c.ok && third && ok === true && !s.terms.includes(b), 'the sea takes a terminal standing on a lost stretch of shore');
  check(s.money - m0 >= Math.round(W1.BUILD.paxterm.cost / 2) && s.month0.refunds >= W1.BUILD.paxterm.cost / 2, `half of what it cost is refunded ($${(s.money - m0).toLocaleString()} with the ships sold)`);
  check(!s.routes.includes(r) && s.ships.length < ships0, 'a route left with only one stop closes, and its ships are sold');
  check(r3 && s.routes.includes(r3) && r3.stops.length === 2 && !r3.stops.includes(b.id) && s.ships.filter(x => x.route === r3.id).every(x => x.si < 2), 'a longer route now skips it, and its ships sail on to their next stop');
  months(W1, s, 2);
  check(s.ships.filter(x => x.route === r3.id).every(x => x.state !== 'lost'), 'and keep sailing');
}

// ---- defences: where each may stand, what they cost, what they do
{
  const { s, a } = company(3);
  const water = shallowsNear(s, a, 1)[0];
  check(/shore/.test(W1.defenceCheck(s, 'seawall', water[0], water[1]) || ''), 'a seawall must stand on the shore');
  check(/sea/.test(W1.defenceCheck(s, 'breakwater', a.x, a.y) || '') || /taken|off the shore/.test(W1.defenceCheck(s, 'breakwater', a.x, a.y) || ''), 'a breakwater must stand in the sea');
  check(/berth/.test(W1.defenceCheck(s, 'breakwater', a.berth % N1, (a.berth / N1) | 0) || ''), 'a breakwater may not stand on a berth');
  // a breakwater: rock in the sea, sheltering ships near it from storms
  let bw = null;
  for (let dy = -6; dy <= 6 && !bw; dy++) for (let dx = -6; dx <= 6 && !bw; dx++) { const x = a.x + dx, y = a.y + dy; if (W1.inMap(x, y) && !W1.defenceCheck(s, 'breakwater', x, y)) { const q = W1.buildDefence(s, 'breakwater', x, y); if (q.ok) bw = q.defence; } }
  check(bw && s.depth[bw.y * N1 + bw.x] <= 0.2, 'a breakwater is built as a mound of rock in the sea');
  check(bw && W1.sheltered(s, { x: bw.x + 3.5, y: bw.y + 0.5 }) && !W1.sheltered(s, { x: bw.x + 9.5, y: bw.y + 0.5 }), 'ships within five tiles of it are sheltered from storms');
  const m0 = s.money; const dm = W1.demolishDefence(s, bw.id);
  check(dm.ok && s.money - m0 === W1.DEFENCES.breakwater.cost / 4 && !s.defences.length, 'demolishing it refunds a quarter');
  // upkeep is charged
  const q2 = company(3); let wall = null;
  for (let dy = -6; dy <= 6 && !wall; dy++) for (let dx = -6; dx <= 6 && !wall; dx++) { const r = W1.buildDefence(q2.s, 'seawall', q2.a.x + dx, q2.a.y + dy); if (r.ok) wall = r.defence; }
  q2.s.month0 = W1.newLedger ? W1.newLedger() : q2.s.month0; const u0 = q2.s.month0.upkeep; ticks(W1, q2.s, W1.TPD * 3);
  check(wall && q2.s.month0.upkeep - u0 > 0, 'sea defences cost their upkeep daily');
  // a seawall starves the shore down-drift; a groin protects up-drift and starves down-drift
  let down = 0, up = 0;
  for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) { const f = W1.erosionScore(q2.s, wall.x + dx, wall.y + dy); if (f > 0) { const base = W1.erosionScore({ ...q2.s, defences: [] }, wall.x + dx, wall.y + dy); if (f > base * 1.5) down++; } }
  check(down > 0, `the shore down-drift of a seawall wears faster (${down} tiles)`);
  const q3 = company(4); let groin = null;
  for (let dy = -8; dy <= 8 && !groin; dy++) for (let dx = -8; dx <= 8 && !groin; dx++) { const r = W1.buildDefence(q3.s, 'groin', q3.a.x + dx, q3.a.y + dy); if (r.ok) groin = r.defence; }
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const f = W1.erosionScore(q3.s, groin.x + dx, groin.y + dy), base = W1.erosionScore({ ...q3.s, defences: [] }, groin.x + dx, groin.y + dy); if (base > 0 && f < base * 0.5) up++; }
  check(groin && up > 0, `a groin shelters the shore up-drift of it (${up} tiles)`);
}

// ---- saves: everything about the changing coast survives a save; older saves load with the coast held still
{
  const { s, a } = company(5);
  W1.dredge(s, shallowsNear(s, a, 3), 2);
  let wall = null; for (let dy = -6; dy <= 6 && !wall; dy++) for (let dx = -6; dx <= 6 && !wall; dx++) { const r = W1.buildDefence(s, 'seawall', a.x + dx, a.y + dy); if (r.ok) wall = r.defence; }
  s.erode.push({ i: 5 * N1 + 5, due: 140 });
  const b = W1.deserialize(W1.serialize(s));
  check(b.version === W1.SAVE_VERSION && b.defences.length === 1 && b.erode.length === 1 && b.hc0.size === s.hc0.size && count(b.stack) === count(s.stack) && b.tideAmp.every((v, i) => v === s.tideAmp[i]) && b.coastal.silt && b.coastal.erosion,
    'defences, marked shore, dredged corners, stacks and the tide factors all survive a save');
  // the same company, saved mid-silt and loaded, carries on exactly as the one that was not saved
  months(W1, s, 4); months(W1, b, 4);
  check(s.hc.every((v, k) => v === b.hc[k]) && s.money === b.money, 'saved and loaded mid-silt, the company carries on exactly as before');
  const bad = JSON.parse(W1.serialize(s)); bad.defences[0].type = 'moat';
  let err = null; try { W1.deserialize(JSON.stringify(bad)); } catch (e) { err = e; }
  check(err && err.damaged, 'a save with a sea defence of an unknown kind is refused as damaged');
  const old = JSON.parse(W1.serialize(s)); old.version = 8; delete old.coastal; delete old.defences; delete old.erode; delete old.hc0; delete old.stack; delete old.tideAmp; delete old.expo;
  const o = W1.deserialize(JSON.stringify(old));
  check(!o.coastal.silt && !o.coastal.erosion && o.defences.length === 0 && o.tideAmp && o.tideAmp.length === N1 * N1, 'a save from before changing coasts loads with silt and erosion off, its tides worked out from its coast');
}

// ---- the atoll coast: islands ringed by reef, atolls out at sea, and every guarantee kept
{
  let ok = 0, reefs = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) { const s = W1.create(seed, { coast: 'atoll' }); if (W1.mapGuarantees(s).ok && s.suggest && s.suggest.cargo) ok++; reefs += count(s.reef); }
  check(ok === 6 && reefs > 600, `Atolls: 6 of 6 maps have a first ferry route and a first cargo route, with ${reefs} reef tiles between them`);
  const big = W.create(2, { coast: 'atoll' }), NN = W.N;
  // an atoll: reef out at sea, with only its own sandy islets near it
  let atoll = 0;
  for (let y = 6; y < NN - 6; y++) for (let x = 6; x < NN - 6; x++) { if (!big.reef[y * NN + x]) continue; let land = 0; for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) if (big.depth[(y + dy) * NN + x + dx] <= 0.2) land++; if (land < 25) atoll++; }
  check(atoll > 60 && W.mapGuarantees(big).ok, `on the whole 220 world, atolls stand out at sea (${atoll} reef tiles with only islets near them)`);
}
