const check = require('./lib/check.cjs');
const Sim = require('../sim.js');
for (const seed of [1, 2, 3, 777, 4242, 31337]) {
  const s = Sim.create(seed);
  check(s.towns.length >= 5 && s.inds.some(o => o.type === 'steelmill'), 'seed ' + seed + ' has towns and a full set of industries');
  const cls = [0, 0, 0, 0], kinds = [0, 0, 0, 0];
  for (let i = 0; i < 1e4; i++) { cls[Sim.depthClass(s.depth[i])]++; kinds[s.kind[i]]++; }
  const comps = [1, 2, 3].map(d => new Set(Array.from(s.comp[d]).filter(v => v >= 0)).size);
  console.log(seed, 'land/shallow/open/deep %', cls.map(v => (v / 100).toFixed(0)).join('/'), 'river tiles', kinds[2], 'lake tiles', kinds[3],
    'towns', s.towns.length, 'inds', s.inds.map(o => o.type[0]).join(''), 'water bodies by draft', comps.join('/'));
}
