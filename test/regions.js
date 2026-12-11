// Regions: the 160 × 160 world built around the standard map, land bought outward a region at a time, the
// ring's water joined to the sea, older saves opened as the home coast, and the distant shore's heights.
const check = require('./lib/check.cjs');
const zlib = require('zlib'), fs = require('fs'), path = require('path');
const S1 = require('../sim.js'), W = S1.sized(160);
const OFF = W.RING;
const month = (s, n = 1) => { for (let k = 0; k < W.TPD * W.DPM * n; k++) W.tick(s); };

// ---- the home coast is the standard map, moved into the middle
{
  let same = 0, ring = [], took = 0, reachOk = 0, rapidsKept = 0, n = 12;
  const mainOf = c => { const m = new Map(); for (let i = 0; i < c.length; i++) if (c[i] >= 0) m.set(c[i], (m.get(c[i]) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1])[0][0]; };
  for (let seed = 1; seed <= n; seed++) {
    const a = S1.create(seed), t0 = Date.now(), b = W.create(seed); took = Math.max(took, Date.now() - t0);
    const towns = a.towns.every(t => b.towns.some(u => u.name === t.name && u.x === t.x + OFF && u.y === t.y + OFF));
    let tiles = true; for (let y = 0; y < 100 && tiles; y++) for (let x = 0; x < 100; x++) if (a.depth[S1.idx(x, y)] !== b.depth[W.idx(x + OFF, y + OFF)]) { tiles = false; break; }
    const sg = a.suggest, sb = b.suggest; const guide = sg && sb && sb.ax === sg.ax + OFF && sb.cargo.bx === sg.cargo.bx + OFF;
    if (towns && tiles && guide) same++;
    ring.push(b.towns.length - a.towns.length);
    // every bit of ring water reaches the sea, and water behind the home coast's rapids still needs its lock
    const cb = b.comp[1], mb = mainOf(cb), ca = a.comp[1], ma = mainOf(ca); let wet = 0, ok = 0, opened = 0;
    const size = new Map(); for (let i = 0; i < cb.length; i++) if (cb[i] >= 0) size.set(cb[i], (size.get(cb[i]) || 0) + 1);
    // puddles of one or two tiles are left alone, as on the standard map
    for (let y = 0; y < W.N; y++) for (let x = 0; x < W.N; x++) { if (W.regionAt(x, y) === 'c') continue; const i = W.idx(x, y); if (b.depth[i] >= W.NEED[1] && size.get(cb[i]) >= 3) { wet++; if (cb[i] === mb) ok++; } }
    for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) { const i = S1.idx(x, y); if (ca[i] >= 0 && ca[i] !== ma) { if (cb[W.idx(x + OFF, y + OFF)] === mb) opened++; } }
    if (ok === wet) reachOk++; if (!opened) rapidsKept++;
  }
  check(same === n, `on ${n} seeds the home coast has the standard map's towns, depths and first-steps sites, moved ${OFF} tiles in`);
  check(Math.min(...ring) >= 12, `the new coast around it adds ${Math.min(...ring)} to ${Math.max(...ring)} towns`);
  check(reachOk === n, `ships can reach all of the new coast's water (bar puddles of one or two tiles) on ${reachOk} of ${n} maps`);
  check(rapidsKept === n, `water behind the home coast's rapids still needs a lock on ${rapidsKept} of ${n} maps`);
  check(took < 2500, `the world takes at most ${took} ms to build`);
}

// ---- owning land
{
  const s = W.create(4);
  check(s.regions && s.regions.owned.join() === 'c' && W.ownedArea(s) === 1, 'a new company owns only the home coast');
  // a free shore tile in the north region
  let site = null;
  for (let y = 2; y < OFF - 2 && !site; y++) for (let x = OFF; x < W.N - OFF && !site; x++) { const e = W.placeCheck(s, 'paxterm', x, y); if (/not yours/.test(e || '')) { s.regions.owned.push('n'); if (!W.placeCheck(s, 'paxterm', x, y)) site = [x, y]; s.regions.owned.pop(); } }
  check(!!site, 'the north region has a shore where a terminal would fit');
  check(/not yours yet: buy the .* in the Land panel/.test(W.placeCheck(s, 'paxterm', site[0], site[1])), 'building on land you do not own says which region to buy');
  check(W.landPrice(s) === 250000 && W.regionInfo(s, 'nw').why === 'Buy a region beside it first', 'the first region costs $250,000, and a corner needs a side region first');
  s.money = 200000; check(!W.buyRegion(s, 'n').ok, 'buying needs the cash');
  s.money = 3e6; const before = s.money, r = W.buyRegion(s, 'n');
  check(r.ok && s.money === before - 250000 && s.regions.owned.includes('n'), 'buying the North pays $250,000 and the land is yours');
  check(W.landPrice(s) === 350000, 'the next region costs 40% more: $350,000');
  {
    const W2 = S1.sized(220), at = b => W2.landPrice({ regions: { bought: b } });
    check(at(7) === 2635000 && at(8) === 3690000 && at(9) === 4060000 && at(23) === 15410000, 'past the first ring of eight, each region costs 10% more than the one before ($3,690,000 to $15,410,000)');
    // the 220 × 220 world: a 5 × 5 grid, bought outward through the first ring to the far one
    const w = W2.create(2); w.money = 5e7;
    const far = W2.buyRegion(w, 'fn'), n = W2.buyRegion(w, 'n'), fn = W2.buyRegion(w, 'fn');
    const inFar = w.towns.filter(t => W2.regionAt(t.x, t.y) === 'fn');
    check(W2.REGION_GRID.length === 25 && !far.ok && n.ok && fn.ok && w.regions.owned.join() === 'c,n,fn', 'the far north can be bought only once the north coast is yours');
    check(W2.owns(w, 110, 5) && !W2.owns(w, 5, 5) && inFar.length > 0, `the far regions have towns of their own (${inFar.length} in the far north)`);
  }
  const v0 = W.companyValue(W.create(4)); check(Math.abs(W.companyValue(s) - (v0 + (3e6 - 250000) - 250000 + 250000)) < 1, 'land counts in company value at the price paid');
  check(!W.placeCheck(s, 'paxterm', site[0], site[1]) && W.build(s, 'paxterm', site[0], site[1]).ok, 'a terminal can be built there now');
  check(W.buyRegion(s, 'nw').ok, 'with the North owned, the north-west corner can be bought');
  // prices for all eight
  const t = W.create(4); t.money = 1e9; let paid = 0; for (const id of ['n', 'e', 's', 'w', 'nw', 'ne', 'sw', 'se']) { const b = t.money; W.buyRegion(t, id); paid += b - t.money; }
  check(t.regions.owned.length === 9 && W.ownedArea(t) === 2.56, `all eight regions cost $${paid.toLocaleString()} together`);
  // rivals and requests stay on owned land
  const u = W.create(5); u.month = 40; u.money = 5e6; for (let k = 0; k < 30; k++) month(u);
  const rivalTerms = u.terms.filter(x => x.owner);
  check(rivalTerms.every(x => W.owns(u, x.x, x.y)), `rival lines build only on the player's land (${rivalTerms.length} rival terminals)`);
  check(u.requests.every(q => { const o = u.towns.find(z => z.id === q.target) || u.inds.find(z => z.id === q.target); return !o || W.owns(u, o.x, o.y); }), 'town and industry requests come only from owned land');
}

// ---- a route across the border: ships sail through land you do not own
{
  let done = false;
  for (let seed = 1; seed <= 10 && !done; seed++) {
    const s = W.create(seed, { sandbox: true });
    const home = s.towns.filter(t => W.regionAt(t.x, t.y) === 'c'), away = s.towns.filter(t => W.regionAt(t.x, t.y) === 'n');
    if (!away.length) continue;
    W.buyRegion(s, 'n');
    const pier = t => { for (let r = 1; r <= 5; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = t.x + dx, y = t.y + dy; if (!W.placeCheck(s, 'paxterm', x, y) && W.wetDepth(s.depth[W.berthFor(s, x, y)], 2)) return W.build(s, 'paxterm', x, y).term; } return null; };
    const b = away.map(pier).find(Boolean); if (!b) continue;
    const a = home.map(pier).find(t => t && W.findPath(s, t.berth, b.berth, 2)); if (!a) continue;
    for (let r = 1; r <= 8 && !s.terms.some(t => t.type === 'depot'); r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = a.x + dx, y = a.y + dy; if (!W.placeCheck(s, 'depot', x, y) && W.findPath(s, W.berthFor(s, x, y), a.berth, 2)) { W.build(s, 'depot', x, y); break; } }
    const r = W.createRoute(s, [a.id, b.id], 'coastferry'); if (!r.ok) continue;
    W.buyShip(s, r.route.id); month(s, 3);
    check(s.routes[0].lastIncome > 0 || s.delivered > 0, `a ferry from ${a.name} on the home coast to ${b.name} in the North carries passengers (seed ${seed})`);
    done = true;
  }
  check(done, 'a home-to-North ferry could be set up on one of 10 seeds');
}

// ---- older saves open as the home coast of a new world
{
  const dir = path.join(__dirname, 'fixtures');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json.gz'))) {
    const raw = zlib.gunzipSync(fs.readFileSync(path.join(dir, f))).toString(), o = JSON.parse(raw);
    if ((o.N || 100) > 160) continue;   // a save from the 220 × 220 world cannot open in this smaller one (test/challenges.js loads it)
    const s = W.deserialize(raw), ships = s.ships.length;
    const ok = s.N === 160 && s.regions && s.ships.every(sh => sh.x >= OFF && sh.y >= OFF) && s.terms.filter(t => !t.builtin).every(t => W.regionAt(t.x, t.y) === 'c' && s.depth[t.berth] > 0.2);
    const d0 = s.delivered; month(s, 2);
    check(ok && ships === o.ships.length && s.delivered > d0, `${f} opens on the home coast of a 160 × 160 world and keeps delivering (+${s.delivered - d0})`);
  }
  const s = W.create(7); s.money = 1e7; W.buyRegion(s, 'e');
  const back = W.deserialize(W.serialize(s));
  check(back.regions.owned.join() === 'c,e' && back.regions.bought === 1 && back.version === W.SAVE_VERSION, 'owned regions survive a save and load');
  const open = W.create(7, { open: true });
  check(!open.regions && W.owns(open, 2, 2) && !W.buyRegion(open, 'n').ok, 'on the open sea everything is owned and there is nothing to buy');
}
