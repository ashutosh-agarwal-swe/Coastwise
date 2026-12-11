// Changing coasts in the page: the New sea switches, the Sea defences tray (preview, building one by clicking the
// map, demolishing it), the inspector for a stack and a defence, the Coastal change overlay, the Harbour board's
// coast section, the top bar's spring and neap tides, and the water drawn higher up an inlet.
import { launch, GAME_URL, check, watchErrors, finish, shot } from './lib/browser.mjs';
const b = await launch(), errs = [];
const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } });
await ctx.route('**/fonts.googleapis.com/**', r => r.abort());
const p = await ctx.newPage(); watchErrors(p, errs);
await p.goto(GAME_URL); await p.waitForFunction(() => window.wakeline && window.wakeline.state);
await p.evaluate(() => { document.querySelector('#modal').hidden = true; window.wakeline.ui.modal = null; window.wakeline.ui.paused = true; });
const frames = n => p.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

// ---- New sea: both switches on by default; a company started with erosion off has it off, and the choice is remembered
await p.evaluate(() => window.wakeline.openPanel('menu')); await frames(2);
const sw = await p.evaluate(() => ({ silt: document.querySelector('#msilt').checked, eros: document.querySelector('#meros').checked, atoll: [...document.querySelectorAll('#mcoast option')].some(o => o.value === 'atoll') }));
check(sw.silt && sw.eros && sw.atoll, 'New sea offers silt and erosion, both on to start with, and the atoll coast');
await p.evaluate(() => { document.querySelector('#seed').value = 4; document.querySelector('#meros').checked = false; document.querySelector('#nw').click(); });
await frames(2);
const off = await p.evaluate(() => ({ c: window.wakeline.state.coastal, kept: JSON.parse(localStorage.getItem('wakeline-coastal')) }));
check(off.c.silt && !off.c.erosion && off.kept.erosion === false, 'a company started with erosion off has it off, and the next New sea remembers the choice');

// ---- a company on the mixed coast, for the defences
const site = await p.evaluate(() => {
  const W = window.wakeline, S = W.Sim, s = S.create(1); s.money = 5e6; s.month = 6; s.regions.owned = [...new Set(S.REGION_GRID)]; W.start(s); W.ui.paused = true;
  document.querySelector('#modal').hidden = true; W.ui.modal = null;   // the welcome that New sea opened
  const g = s.suggest;
  for (let r = 2; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = g.ax + dx, y = g.ay + dy; if (!S.defenceCheck(s, 'seawall', x, y)) return { x, y }; }
  return null;
});
// the tray
await p.evaluate(() => { const b = [...document.querySelectorAll('#tools [data-cat]')].find(e => e.dataset.cat === 'defence'); b.click(); }); await frames(2);
const cards = await p.evaluate(() => [...document.querySelectorAll('#tray .card, #tray button')].map(e => e.textContent).filter(t => /Seawall|Groin|Breakwater/.test(t)).length);
check(cards >= 3, 'the Sea defences tray offers a seawall, a groin and a breakwater');
await p.evaluate(() => window.wakeline.setTool({ kind: 'defence', arg: 'seawall' }));
// point at the site, then click it
await p.evaluate(({ x, y }) => { const R = window.wakeline.R; Object.assign(R.cam, { x: x + 0.5, z: y + 0.5, dist: 22, pitch: 1.1, yaw: -0.4 }); }, site);
await frames(3);
const xy = await p.evaluate(({ x, y }) => { const R = window.wakeline.R, v = R.project(x + 0.5, R.hAt(x + 0.5, y + 0.5), y + 0.5); return [v.x, v.y]; }, site);
await p.mouse.move(xy[0], xy[1]); await frames(2);
const status = await p.evaluate(() => document.querySelector('#status').textContent);
check(/Seawall · \$8,000/.test(status), 'pointing at the shore with the seawall shows what it costs: ' + status.split('|')[0].trim());
await p.mouse.click(xy[0], xy[1]); await frames(2);
const wall = await p.evaluate(() => (window.wakeline.state.defences || [])[0] || null);
check(wall && wall.type === 'seawall', `clicking the shore builds a seawall there (${wall && wall.name})`);
// the inspector, then demolish from it
await p.evaluate(w => { const W = window.wakeline; W.setTool({ kind: 'inspect' }); W.select({ x: w.x, y: w.y }); }, wall); await frames(2);
const insp = await p.evaluate(() => document.querySelector('#panel').textContent);
check(/Seawall/.test(insp) && /down-drift/.test(insp), 'the inspector explains the seawall, and its cost to the beaches down-drift');
await p.click('#ddemo'); await frames(2);
check(await p.evaluate(() => window.wakeline.state.defences.length === 0), 'and demolishes it');

// ---- the coast's first erosion: the overlay, the board, the status line
const marked = await p.evaluate(() => {
  const W = window.wakeline, S = W.Sim, s = W.state; s.month = 119; for (let k = 0; k < S.TPD * S.DPM; k++) S.tick(s);
  W.setOverlay('coast'); const e = s.erode[0]; return e ? { x: e.i % s.N, y: (e.i / s.N) | 0, n: s.erode.length } : null;
});
check(marked && marked.n > 0, `January of the eleventh year: ${marked && marked.n} stretches of shore are marked for the sea`);
const legend = await p.evaluate(() => document.querySelector('#legend').textContent);
check(/Coastal change/.test(legend) && /shore the sea takes/.test(legend), 'the Coastal change overlay has its legend');
await p.evaluate(({ x, y }) => { const W = window.wakeline; Object.assign(W.R.cam, { x: x + 0.5, z: y + 0.5, dist: 24, pitch: 1.0, yaw: -0.5 }); }, marked); await frames(3);
await p.screenshot({ path: shot('coast-overlay.png') });
const mxy = await p.evaluate(({ x, y }) => { const R = window.wakeline.R, v = R.project(x + 0.5, R.hAt(x + 0.5, y + 0.5), y + 0.5); return [v.x, v.y]; }, marked);
await p.mouse.move(mxy[0], mxy[1]); await frames(2);
check(/lost to the sea in Jan 2037/.test(await p.evaluate(() => document.querySelector('#status').textContent)), 'pointing at a marked shore says when the sea takes it');
await p.evaluate(() => window.wakeline.openPanel('board')); await frames(2);
check(/The coast/.test(await p.evaluate(() => document.querySelector('#panel').textContent)), 'the Harbour board has a section on the coast');
await p.evaluate(() => { const W = window.wakeline; W.openPanel(null); W.setOverlay(null); });

// ---- the top bar names spring and neap tides
const bar = await p.evaluate(() => { const W = window.wakeline, s = W.state, out = []; for (const day of [0, 7.5]) { s.tick = Math.round(day * W.Sim.TPD) + 10; W.refreshTop(); out.push(document.querySelector('#date').textContent); } return out; });
check(/spring tides/.test(bar[0]) && /neap tides/.test(bar[1]), `the top bar names spring and neap tides (${bar.map(t => t.split(' · ').pop()).join(', ')})`);

// ---- a fjord inlet's water stands higher than the open sea's at high water, and a stack is explained
const water = await p.evaluate(() => {
  const W = window.wakeline, S = W.Sim, s = S.create(3, { coast: 'fjords' }); W.start(s); W.ui.paused = true; s.tick = 10; W.R.sync(s, true);
  let bi = 0; for (let i = 0; i < s.tideAmp.length; i++) if (s.tideAmp[i] > s.tideAmp[bi]) bi = i;
  const R = W.R; R.draw(s, 0, 1);
  const a = R.depthData[bi * 4 + 3];
  let st = -1; for (let i = 0; i < s.stack.length; i++) if (s.stack[i]) { st = i; break; }
  return { amp: S.ampAt(s, bi), alpha: a, stack: st >= 0 ? { x: st % s.N, y: (st / s.N) | 0 } : null };
});
check(water.amp > 1.5 && water.alpha > 100, `the depth texture carries the inlet's tide factor (${water.amp.toFixed(2)}) for drawing its water higher`);
if (water.stack) {
  await p.evaluate(st => window.wakeline.select(st), water.stack); await frames(2);
  check(/Sea stack/.test(await p.evaluate(() => document.querySelector('#panel').textContent)), 'clicking a sea stack explains it');
}
finish(errs);
await b.close();
