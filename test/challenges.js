// Milestones and challenges: 20 milestones, the Millionaire challenge at $1,000,000, and the challenges added with them.
const check = require('./lib/check.cjs');
const S = require('../sim.js'), W = S.sized(100), W2 = S.sized(220);
const zlib = require('zlib'), fs = require('fs'), path = require('path');
const C = id => W.CHALLENGES.find(c => c.id === id);
const fresh = () => { const s = W.create(3); s.challenges = {}; return s; };

check(W.CHALLENGES.length === 15 && new Set(W.CHALLENGES.map(c => c.id)).size === 15, '15 challenges, each with its own id');
check(W.CHALLENGES.filter(c => !c.hard).length === 10 && W.CHALLENGES.filter(c => c.hard).map(c => c.id).join() === 'fifty,ferries,land,decade,multi', 'ten regular challenges and five hard ones: Armada, Ferry fleet, Landowner, Ten good years and Multimillionaire');
{
  const s = fresh(), v0 = W.companyValue(s);
  s.money += 1e6 - v0 - 1; check(!C('value').test(s), 'Millionaire is not met just under a company value of $1,000,000');
  s.money += 2; check(C('value').test(s) && /\$1,000,000/.test(C('value').text), 'and is met at $1,000,000 (it asked for $2,000,000 before)');
  s.money += 9e6; check(C('multi').test(s), 'Multimillionaire is met at $10,000,000');
}
{
  const s = fresh();
  for (const c of W.CARGO_KEYS.slice(1)) s.cargoTotals[c] = 1; s.cargoTotals[W.CARGO_KEYS[0]] = 0;
  check(!C('manifest').test(s), 'Full manifest is not met while one cargo has never been delivered');
  s.cargoTotals[W.CARGO_KEYS[0]] = 1; check(C('manifest').test(s), `and is met once all ${W.CARGO_KEYS.length} have been`);
  s.cargoTotals.pax = 249999; check(!C('ferries').test(s), 'Ferry fleet is not met at 249,999 passengers'); s.cargoTotals.pax = 250000; check(C('ferries').test(s), 'and is met at 250,000');
}
{
  const s = fresh(), kinds = Object.keys(W.SHIPS);
  s.ships = kinds.slice(0, 7).map((type, k) => ({ id: k + 1, type }));
  check(!C('mixed').test(s), 'Mixed fleet is not met with seven kinds of ship'); s.ships.push({ id: 99, type: kinds[7] }); check(C('mixed').test(s), 'and is met with eight');
  s.ships = Array.from({ length: 49 }, (_, k) => ({ id: k + 1, type: 'coaster' })); check(!C('fifty').test(s), 'Armada is not met with 49 ships');
  s.ships.push({ id: 50, type: 'coaster' }); check(C('fifty').test(s), 'and is met with 50');
}
{
  // pirate hunter: the company's own tally, kept when the ship that sank them is sold
  const s = W.create(4); s.money = 1e7; s.challenges = {};
  const g = s.suggest; W.build(s, 'depot', g.yx, g.yy); const a = W.build(s, 'paxterm', g.ax, g.ay).term;
  W.buyGuard(s, 'tender', { posts: [a.id] }); const gd = s.guards[0];
  for (let k = 0; k < 10; k++) { const p = { id: 500 + k, town: s.towns[0].id, x: gd.x, y: gd.y, state: 'hunt' }; s.pirates.push(p); W.sinkPirate(s, p, gd); }
  W.sellGuard(s, gd.id);
  check(s.piratesSunk === 10 && !s.guards.length && C('hunter').test(s), 'Pirate hunter counts the boats your coast guard sank, even after the ship that sank them is sold');
}
{
  const s = W2.create(3); s.money = 1e9; s.challenges = {};
  for (const id of W2.REGION_GRID) if (id !== 'c') s.regions.owned.push(id);
  check(C('land').test(s) && !C('land').test(W2.create(3, { open: true })), 'Landowner is met by owning all 25 regions, and never on the open sea');
}
{
  const s = fresh(); s.month = 118; check(!C('decade').test(s), 'Ten good years is not met in the tenth year'); s.month = 119; check(C('decade').test(s), 'and is met as the 120th month ends');
  s.money = -5; check(!C('decade').test(s), 'but not with the bank account overdrawn');
}
// a format-7 save: re-counted on the 20 milestones without paying the new ones again, pirate tally from its ships
{
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', 'wakeline-v7-0.4.json.gz'))).toString(), o = JSON.parse(raw);
  const s = W2.deserialize(raw);
  check(o.version === 7 && o.milestone === 1 && s.milestone === W.MILESTONES.filter(m => o.delivered >= m.at).length && s.milestone === 3 && s.money === o.money,
    `a format-7 company that had passed 1 of 12 milestones (${o.delivered} units) has passed 3 of the 20, with no new grants paid`);
  check(s.version === W.SAVE_VERSION && s.piratesSunk === 0 && s.coast === 'ice' && s.iceOpen.size === o.iceOpen.length, 'and keeps its coast and icebreaker lanes');
}
