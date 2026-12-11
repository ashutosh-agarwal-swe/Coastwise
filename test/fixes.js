// terrain edits that stranded a
// ferry or flooded a town, damaged or hostile saves, production credit, market goals, the route estimate's shared
// hold, the region repaint, one demolish check, the fallback gzip decoder, the development server and the runner.
const check = require('./lib/check.cjs');
const S = require('../sim.js'), W = S.sized(220), W1 = S.sized(100);
const zlib = require('zlib'), { spawnSync } = require('child_process'), path = require('path');
const ticks = (Wx, s, n) => { for (let k = 0; k < n; k++) Wx.tick(s); };

// ---- 2. building up land beside a ferry's course: the ferry finds another way instead of waiting for ever
{
  const s = W.create(5); s.money = 1e7; const g = s.suggest;
  W.build(s, 'depot', g.yx, g.yy); const a = W.build(s, 'paxterm', g.ax, g.ay).term, b = W.build(s, 'paxterm', g.bx, g.by).term;
  const r = W.createRoute(s, [a.id, b.id], g.ship).route; W.buyShip(s, r.id);
  const sh = s.ships[0], key = W.idx(102, 78);
  for (let k = 0; k < 400 && !(sh.path && sh.path.includes(key)); k++) W.tick(s);
  const onCourse = !!(sh.path && sh.path.includes(key));
  const f = W.fill(s, [[101, 78]]);
  const shallow = s.depth[key] > 0.2 && !W.wetMax(s, key, S.SHIPS[sh.type].draft);
  let waiting = 0; const d0 = s.delivered;
  for (let k = 0; k < W.TPD * W.DPM * 6; k++) { W.tick(s); if (sh.hold === 'tide') waiting++; }
  check(onCourse && f.ok && shallow, 'the report\'s case: land built up at (101, 78) leaves (102, 78) too shallow for the coastal ferry on course through it');
  check(waiting < W.TPD * W.DPM && s.delivered - d0 > 300, `the ferry plans a new course and keeps running (${s.delivered - d0} passengers in six months; waited for the tide ${waiting} of ${W.TPD * W.DPM * 6} ticks)`);
}

// ---- 3. a deep-water berth never floods the town, industry or terminal beside it
{
  for (const [seed, tx, ty] of [[1, 97, 83], [2, 78, 118]]) {
    const s = W.create(seed, { sandbox: true }); s.money = 1e8; s.delivered = 1e6;
    const t = W.build(s, 'cargoterm', tx, ty).term, bx = t.berth % 220, by = (t.berth / 220) | 0;
    const towns = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const i = W.idx(bx + dx, by + dy), e = W.entityAt(s, bx + dx, by + dy); if (s.depth[i] <= 0.2 && e && e.kind === 'town') towns.push([i, e.o.name]); }
    const r = W.deepBerth(s, t.id);
    check(towns.length > 0 && r.ok && towns.every(([i]) => s.depth[i] <= 0.2) && s.depth[t.berth] >= W.NEED[3], `seed ${seed}: the berth at (${bx}, ${by}) goes deep (${s.depth[t.berth].toFixed(1)}) and ${towns.map(x => x[1]).join(', ')} stays dry`);
  }
  // a berth hemmed in by buildings on three corners cannot be dug deep enough without flooding one: refused, free
  const s = W1.create(3, { sandbox: true }); s.money = 1e8; s.delivered = 1e6;
  const t = s.terms.find(q => q.type === 'paxterm' && !q.builtin) || W1.build(s, 'paxterm', s.suggest.ax, s.suggest.ay).term;
  const bx = t.berth % 100, by = (t.berth / 100) | 0;
  const old = s.towns[0], keep = [old.x, old.y];
  const fakes = [[bx - 1, by - 1], [bx + 1, by - 1], [bx - 1, by + 1]].map(([x, y], k) => ({ id: 90000 + k, name: 'Testham ' + k, x, y, pop: 500 }));
  for (const f of fakes) { const c = (f.y) * W1.NC + f.x; s.towns.push(f); s.occ[W1.idx(f.x, f.y)] = f.id; for (const [cx, cy] of [[f.x, f.y], [f.x + 1, f.y], [f.x, f.y + 1], [f.x + 1, f.y + 1]]) s.hc[cy * W1.NC + cx] = Math.max(s.hc[cy * W1.NC + cx], 0.6); s.depth[W1.idx(f.x, f.y)] = -0.6; void c; }
  const money = s.money, r = W1.deepBerth(s, t.id);
  check(!r.ok && /flood Testham/.test(r.msg) && s.money === money && !t.deep, `when only flooding a town would reach deep water, the upgrade is refused and nothing is charged ("${r.msg}")`);
  void keep;
}

// ---- 4 and 5. a damaged or hostile save is refused or cleaned before it replaces anything
{
  const s = W1.create(3); s.money = 1e6; const g = s.suggest;
  W1.build(s, 'depot', g.yx, g.yy); const a = W1.build(s, 'paxterm', g.ax, g.ay).term, b = W1.build(s, 'paxterm', g.bx, g.by).term;
  const r = W1.createRoute(s, [a.id, b.id], g.ship).route; W1.buyShip(s, r.id);
  const good = W1.serialize(s), base = () => JSON.parse(good);
  const refused = o => { try { W1.deserialize(o); return null; } catch (e) { return e.damaged ? e.message : 'other: ' + e.message; } };
  const noCash = base(); delete noCash.money;
  check(/cash is missing/.test(refused(noCash) || ''), 'a save with its cash missing is refused: ' + refused(noCash));
  const nullCash = base(); nullCash.money = null;
  check(/cash/.test(refused(nullCash) || ''), 'a save whose cash is not a number (NaN saves as null) is refused');
  const noTowns = base(); delete noTowns.towns;
  check(/towns missing/.test(refused(noTowns) || ''), 'a save with no towns list is refused');
  const lostRoute = base(); lostRoute.ships[0].route = 424242;
  check(/route that is not there/.test(refused(lostRoute) || ''), 'a save with a ship on a route that is not there is refused');
  const badStop = base(); badStop.routes[0].stops = [a.id, 999999];
  check(/stops at a terminal that is not there/.test(refused(badStop) || ''), 'a save with a route stopping at a missing terminal is refused');
  const badType = base(); badType.ships[0].type = 'warship';
  check(/unknown kind/.test(refused(badType) || ''), 'a save with a ship of an unknown kind is refused');
  const short = base(); short.kind.d = short.kind.d.slice(0, 100);
  check(refused(short) != null, 'a save with a cut-short map layer is refused');
  check(refused(base()) == null, 'an intact save still loads');
  // hostile values: markup in names and colours, a seed that is not a number
  const evil = base();
  evil.routes[0].color = 'red;"><img src=x onerror=alert(1)>'; evil.routes[0].name = '<b onmouseover=alert(1)>Ferry</b>';
  evil.companyName = 'Evil <script>alert(1)</script> Co'; evil.towns[0].name = 'Town"><svg onload=alert(1)>';
  const back = W1.deserialize(evil);
  const all = [back.companyName, back.towns[0].name, back.routes[0].name].join(' ');
  // names keep ordinary punctuation (the panels escape it); angle brackets, the start of any markup, are dropped
  check(/^#[0-9a-f]{6}$/i.test(back.routes[0].color) && !/[<>]/.test(all), `markup in names and colours is removed on loading (${JSON.stringify([back.routes[0].color, back.routes[0].name, back.companyName])})`);
  const seedHtml = base(); seedHtml.seed = '1<img src=x>';
  check(refused(seedHtml) != null, 'a map seed that is not a number is refused');
  const sick = W1.deserialize(good); sick.money = NaN;
  check(!W1.healthy(sick) && W1.healthy(W1.deserialize(good)), 'a company whose cash has become NaN is not healthy, so the game will not autosave it over a good save');
}

// ---- 7. a full terminal turns output away, and output it turns away is not counted as moved
{
  const s = W1.create(5); s.money = 1e7; s.delivered = 1e6; const c = s.suggest.cargo;
  const ta = W1.build(s, 'cargoterm', c.ax, c.ay).term, tb = W1.build(s, 'cargoterm', c.bx, c.by).term;
  if (c.yx != null) W1.build(s, 'depot', c.yx, c.yy); else W1.build(s, 'depot', s.suggest.yx, s.suggest.yy);
  const r = W1.createRoute(s, [ta.id, tb.id], c.ship).route; W1.buyShip(s, r.id);
  const prod = s.inds.find(o => W1.IND[o.type].base && W1.catchment(s, ta).inds.includes(o) && W1.IND[o.type].makes === c.cargo);
  // told to load nothing there: the terminal does not collect it, and none of it counts as moved
  W1.setOrder(s, r.id, 0, { load: [] });
  ticks(W1, s, W1.TPD * W1.DPM * 2);
  check(prod && prod.lastMade > 0 && prod.lastMoved === 0 && !(ta.waiting[c.cargo] > 0), `a stop told to load nothing collects none of ${prod ? prod.name : '?'}'s output, and the producer is not credited with moving any (made ${prod && prod.lastMade}, moved ${prod && prod.lastMoved})`);
  // loading allowed, but the terminal is kept full: what the producer makes is turned away and not counted as moved
  W1.setOrder(s, r.id, 0, { load: null });
  while (s.day % W1.DPM > 3) W1.tick(s);   // well inside a month, so the tallies do not reset mid-measure
  const made0 = prod.made, moved0 = prod.moved;
  for (let k = 0; k < W1.TPD * 10; k++) { ta.waiting[c.cargo] = 3000; W1.tick(s); }
  const made = prod.made - made0, moved = prod.moved - moved0;
  check(made > 10 && moved < 0.01, `a full terminal turns output away, and none of it counts as moved (made ${made.toFixed(0)}, moved ${moved.toFixed(1)} in ten days)`);
}

// ---- 8. market goals need a contested month: a rival running ships and cargo actually moved
{
  const s = W1.create(3); s.monthDeliveredMine = 0; s.rivals = [{ id: -1, name: 'R', color: '#888888', routes: [], money: 1, lastDelivered: 0 }]; s.rivalShips = [{ id: 1 }];
  const top = W1.CHALLENGES.find(c => c.id === 'top');
  check(W1.marketShare(s) === null && !top.test(s), 'with nothing moved by anyone there is no market share, and "Top of the market" is not met');
  s.monthDeliveredMine = 90; s.rivals[0].lastDelivered = 10;
  check(Math.abs(W1.marketShare(s) - 0.9) < 1e-9 && top.test(s), 'with 90 of 100 units moved and a rival running ships, it is met');
  const sc = W1.create(W1.SCENARIOS.leader.seed, { scenario: 'leader' }); sc.scenario.streak = 11;
  sc.rivalShips = []; sc.monthDeliveredMine = 500; sc.rivals = [];
  W1.checkScenario(sc);
  check(sc.scenario.streak === 0 && !sc.scenario.done, 'a Market leader month with no rival ships does not count, and the run of months starts again (it was 11)');
}

// ---- 11. the route estimate shares one hold between cargoes
{
  let worst = 0, routes = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const s = W1.create(seed, { sandbox: true }); s.money = 1e9; s.delivered = 1e9;
    const terms = [];
    for (const o of s.inds.filter(q => W1.IND[q.type].base).slice(0, 8)) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { if (terms.some(t => Math.hypot(t.x - o.x, t.y - o.y) < 6)) break; if (!W1.placeCheck(s, 'cargoterm', o.x + dx, o.y + dy)) { const t = W1.build(s, 'cargoterm', o.x + dx, o.y + dy).term; if (t) terms.push(t); } }
    for (const a of terms) for (const b of terms) if (a.id < b.id) for (const type of ['coaster', 'barge']) {
      const e = W1.estimateRoute(s, [a, b], type); if (!e || !e.ok) continue;
      const cap = W1.SHIPS[type].cap * W1.DPM / (e.roundDays), tot = Object.values(e.carried).reduce((x, y) => x + y, 0);
      routes++; worst = Math.max(worst, tot / (cap * 2));
    }
  }
  check(routes > 10 && worst <= 1 + 1e-9, `across ${routes} two-stop routes the estimate never loads more than the hold carries (fullest: ${(worst * 100).toFixed(0)}% of both legs)`);
}

// ---- 15. buying a region repaints its tiles, not the whole world
{
  const s = W.create(3); s.money = 1e7; s.dirty.all = false; s.dirty.tiles.clear();
  const r = W.buyRegion(s, 'n'), rr = W.regionRect('n');
  check(r.ok && !s.dirty.all && s.dirty.tiles.has(W.idx(rr.x0 + 5, rr.y0 + 5)) && s.dirty.tiles.size < 220 * 220 / 4, `buying a region marks its ${s.dirty.tiles.size} tiles for repainting and rebuilds no terrain mesh`);
}

// ---- 16. one check for demolishing, used by the preview, the tap to confirm and the action
{
  const s = W1.create(3); s.money = 1e7; const g = s.suggest;
  const a = W1.build(s, 'paxterm', g.ax, g.ay).term, b = W1.build(s, 'paxterm', g.bx, g.by).term; W1.build(s, 'depot', g.yx, g.yy);
  W1.createRoute(s, [a.id, b.id], g.ship);
  const rig = s.terms.find(t => t.builtin);
  const why = W1.demolishCheck(s, a.id), d = W1.demolish(s, a.id);
  check(why === 'Remove it from its routes first' && !d.ok && d.msg === why, 'a terminal on a route cannot be demolished, and the preview gives the same reason as the action');
  check(!!W1.demolishCheck(s, rig.id) && !W1.demolish(s, rig.id).ok, 'an oil rig\'s own terminal (not yours) cannot be demolished, so it is never offered with a refund');
}

// ---- 33. a compressed save code opens without DecompressionStream
{
  const s = W1.create(3), json = W1.serialize(s);
  const back = Buffer.from(S.gunzip(new Uint8Array(zlib.gzipSync(Buffer.from(json))))).toString();
  let threw = ''; try { S.gunzip(new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3, 0xff, 0xff])); } catch (e) { threw = e.message; }
  check(back === json && /damaged|cut short/.test(threw), 'the game\'s own gzip decoder opens a compressed save code, and refuses a damaged one');
}

// ---- 20, 21 and 26: the development server and the test runner
(async () => {
  const { handler } = await import('../scripts/serve.mjs');
  const ask = (url, method = 'GET') => new Promise(done => { const res = { code: 0, writeHead(c) { this.code = c; return this; }, end() { done(this.code); } }; handler({ url, method }, res); });
  const got = {};
  for (const u of ['/', '/sim.js', '/package.json', '/.git/config', '/test/fixtures/x.json.gz', '/..%2fpackage.json', '/%E0%A4%A']) got[u] = await ask(u);
  got.post = await ask('/', 'POST');
  check(got['/'] === 200 && got['/sim.js'] === 200 && got['/package.json'] === 404 && got['/.git/config'] === 404 && got['/test/fixtures/x.json.gz'] === 404 && got['/..%2fpackage.json'] === 404,
    'the development server serves the game\'s files and nothing else in the repository: ' + JSON.stringify(got));
  check(got['/%E0%A4%A'] === 400 && got.post === 405, 'a malformed address is a 400 and other methods a 405, not a crash');
  const src = require('fs').readFileSync(path.join(__dirname, '..', 'scripts', 'serve.mjs'), 'utf8');
  check(/process\.env\.HOST \|\| '127\.0\.0\.1'/.test(src) && /listen\(port, host/.test(src), 'it listens on this machine only unless HOST says otherwise');
  const run = spawnSync(process.execPath, [path.join(__dirname, 'run.mjs'), 'browsers'], { encoding: 'utf8' });
  check(run.status !== 0 && /Unknown suite set/.test(run.stderr), 'the test runner refuses a suite name it does not know, instead of passing with nothing tested');
})();
