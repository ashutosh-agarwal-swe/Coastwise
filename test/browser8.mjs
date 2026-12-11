// Regions: the Land panel, buying land while the game runs, the labels over land for sale, the inspector's note,
// an older autosave opening as the home coast, and the shore past the edge of the world.
import { launch, GAME_URL, shot, check, watchErrors, finish } from './lib/browser.mjs';
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path'; import { ROOT } from './lib/browser.mjs';
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1366, height: 820 } });
const p = await ctx.newPage();
const errs = watchErrors(p);
await p.route('**/fonts.googleapis.com/**', r => r.abort());
await p.goto(GAME_URL); await p.waitForTimeout(800);
await p.evaluate(() => { localStorage.removeItem('wakeline-map'); localStorage.removeItem('wakeline-size'); const m = window.wakeline; m.start(m.Sim.create(4)); document.querySelector('#modal').hidden = true; m.ui.modal = null; m.state.guide.off = true; });
check(await p.evaluate(() => { const s = window.wakeline.state; return s.N === 220 && s.regions.owned.join() === 'c'; }), 'a new company starts on the home coast of a 220 × 220 world');

// the Land panel, and a purchase at full speed, where the panel used to be rebuilt under the pointer
await p.click('[data-panel="land"]'); await p.waitForTimeout(300);
check(await p.locator('.rg').count() === 25 && /owns 1 of the 25 regions/.test(await p.textContent('#panel')), 'the Land panel shows the 25 regions');
await p.click('[data-rg="n"]');
await p.evaluate(() => { const m = window.wakeline; m.state.money = 600000; document.querySelector('#speed [data-v="4"]').click(); });
// wait for the Buy button to be there and enabled, click it, and keep the reason if the click fails
await p.waitForSelector('#buyrg:not([disabled])', { timeout: 30000 });
// (a generous wait: with software rendering on a slow machine a frame at 4× speed can take half a second, and a click
// waits for several frames)
let buyErr = ''; await p.click('#buyrg', { timeout: 12000 }).catch(e => { buyErr = e.message.split('\n')[0]; });
const bought = await p.waitForFunction(() => window.wakeline.state.regions.owned.includes('n'), null, { timeout: 12000 }).then(() => true, () => false);
const owned = await p.evaluate(() => window.wakeline.state.regions.owned.join());
check(bought && owned === 'c,n', 'Buy works with the game running at full speed (owned: ' + owned + (buyErr ? '; the click failed: ' + buyErr : '') + ')');
await p.waitForFunction(() => /Next region: \$350,000/.test(document.querySelector('#panel').textContent), null, { timeout: 4000 }).catch(() => {});
check(/Next region: \$350,000/.test(await p.textContent('#panel')), 'the panel shows the next price, $350,000');
// a corner needs a side first; a side next to the North does not
await p.click('[data-rg="se"]'); await p.waitForTimeout(200);
check(await p.locator('#buyrg[disabled]').count() === 1 && /Buy a region beside it first/.test(await p.textContent('#panel')), 'a corner far from your land cannot be bought yet, and says why');

// labels over land for sale open the panel on that region
await p.evaluate(() => { const m = window.wakeline; m.openPanel(null); m.R.cam.x = 110; m.R.cam.z = 110; m.R.cam.dist = 120; m.R.cam.pitch = 0.95; });
await p.waitForTimeout(700);
const lbl = p.locator('.lbl.region[data-region="w"]');
check(await p.locator('.lbl.region').count() >= 5, 'land for sale is labelled on the map with its price');
// notifications sit at the lower left, where the West label is, and keep coming at 4×: pause, then clear them
await p.click('#speed [data-v="p"]'); await p.waitForTimeout(100);
await p.evaluate(() => document.querySelectorAll('#toasts > *').forEach(e => e.remove()));
// a real mouse click at the label's centre (it can shift a pixel between frames while the camera settles)
const box = await lbl.boundingBox(); if (box) await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await p.waitForTimeout(300);
check(await p.evaluate(() => window.wakeline.ui.panel === 'land' && window.wakeline.ui.landSel === 'w'), 'clicking the West label opens the Land panel on the West');
await p.screenshot({ path: shot('w-regions-far.png') });

// building on land you do not own is refused with the reason; the inspector says whose land it is
const why = await p.evaluate(() => { const m = window.wakeline, S = m.Sim, s = m.state; for (let y = 170; y < 188; y++) for (let x = 70; x < 150; x++) { const e = S.placeCheck(s, 'paxterm', x, y); if (e && /not yours/.test(e)) { m.select({ x, y }); return e; } } return ''; });
await p.waitForTimeout(300);
check(/buy the South/.test(why) && /which you do not own yet/.test(await p.textContent('#panel')), 'building in the South is refused with the region to buy, and the inspector says so');

// shore past the edge: from far out, the ground beyond the world is land and sea, not empty water
await p.evaluate(() => { const m = window.wakeline; m.openPanel(null); m.R.cam.x = 80; m.R.cam.z = 80; m.R.cam.dist = 150; m.R.cam.pitch = 0.9; });
await p.waitForTimeout(700); await p.screenshot({ path: shot('w-world-edge.png') });

// Build up land: the card in the Dredge tray, a drag over shallow water, and land where the water was
const spot = await p.evaluate(() => {
  const m = window.wakeline, S = m.Sim, s = m.state; s.money = 2e6;
  for (let y = 40; y < 120; y++) for (let x = 40; x < 120; x++) {
    const ok = (X, Y) => S.owns(s, X, Y) && s.depth[S.idx(X, Y)] > 0.3 && s.depth[S.idx(X, Y)] < 1.5 && !s.occ[S.idx(X, Y)] && !s.terms.some(t => t.berth === S.idx(X, Y));
    if (ok(x, y) && ok(x + 1, y) && ok(x, y + 1) && ok(x + 1, y + 1) && !S.buildingBeside(s, x, y)) { m.openPanel(null); m.R.cam.x = x + 1; m.R.cam.z = y + 1; m.R.cam.dist = 22; m.R.cam.pitch = 1.1; return { x, y }; }
  }
  return null;
});
check(!!spot, 'a patch of shallow water to build up was found');
await p.waitForTimeout(500);
await p.click('#tools [data-cat="dredge"]'); await p.waitForTimeout(200);
await p.locator('#tray .tc', { hasText: 'Build up land' }).hover(); await p.waitForTimeout(150);
check(/raise water or low ground to dry land/.test(await p.textContent('#trayinfo')), 'the Dredge tray has a Build up land card that explains itself');
await p.locator('#tray .tc', { hasText: 'Build up land' }).click(); await p.waitForTimeout(200);
const scr = await p.evaluate(({ x, y }) => { const m = window.wakeline, a = m.R.project(x + 0.5, 0, y + 0.5), b = m.R.project(x + 1.5, 0, y + 1.5); return [a.x, a.y, b.x, b.y]; }, spot);
const m0 = await p.evaluate(() => window.wakeline.state.money);
await p.mouse.move(scr[0], scr[1]); await p.mouse.down(); await p.mouse.move(scr[2], scr[3], { steps: 4 }); await p.waitForTimeout(150);
check(/Build up land · \d+ tiles · \$/.test(await p.textContent('#status')), 'dragging shows the tiles and the cost');
await p.mouse.up(); await p.waitForTimeout(400);
const after = await p.evaluate(({ x, y }) => { const m = window.wakeline, s = m.state; return { d: s.depth[m.Sim.idx(x, y)], money: s.money }; }, spot);
check(after.d <= 0.2 && after.money < m0, `the water became land (depth ${after.d.toFixed(2)}) and was paid for (${(m0 - after.money).toLocaleString()})`);
await p.screenshot({ path: shot('w-fill.png') });
await p.keyboard.press('Escape');

// the tide is drawn: the water stands at 0 at low water and at the drawn high-water mark half a cycle later,
// matching the header, and ships ride at the water's height
const tides = await p.evaluate(async () => {
  const m = window.wakeline, s = m.state, P = m.Sim.TIDE_PERIOD, t0 = Math.ceil(s.tick / P) * P, out = {};
  for (const [k, name] of [[0, 'low'], [P / 2, 'high']]) {
    s.tick = t0 + k; m.refreshTop();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    out[name] = { wl: m.R.wl, date: document.querySelector('#date').textContent, sn: m.Sim.springNeap(s) };
  }
  return out;
});
// high water is drawn at 0.3 at spring tides, less toward the neaps
check(tides.low.wl < 0.01 && /low water/.test(tides.low.date) && tides.high.wl > 0.29 * tides.high.sn && tides.high.wl <= 0.3 + 1e-6 && /high water/.test(tides.high.date),
  `the water is drawn at ${tides.low.wl.toFixed(2)} at low water and ${tides.high.wl.toFixed(2)} at high water (${Math.round(tides.high.sn * 100)}% of a spring tide), as the header says`);

// an older standard-map autosave opens as the home coast, and is then saved in the new place (in a fresh
// browser, because a page autosaves as it closes)
const raw = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wakeline-v3-0.2.json.gz'))).toString();
const ctx2 = await b.newContext({ viewport: { width: 1366, height: 820 } });
await ctx2.addInitScript(r => { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('wakeline-save-v1', r); sessionStorage.setItem('seeded', '1'); } }, raw);
const p2 = await ctx2.newPage(); const errs2 = watchErrors(p2);
await p2.route('**/fonts.googleapis.com/**', r => r.abort());
await p2.goto(GAME_URL); await p2.waitForTimeout(1500);
const old = await p2.evaluate(() => { const s = window.wakeline.state; return { N: s.N, reg: !!s.regions, ships: s.ships.length, x: s.ships[0] && s.ships[0].x }; });
check(old.N === 220 && old.reg && old.ships === 4 && old.x >= 60, 'an autosave from version 0.2 opens on the home coast with its 4 ships');
await p2.evaluate(() => window.wakeline.autosave());
check(await p2.evaluate(() => !!localStorage.getItem('wakeline-save-v2')), 'it is autosaved under the new key afterwards');
errs.push(...errs2);
finish(errs);
await b.close();
