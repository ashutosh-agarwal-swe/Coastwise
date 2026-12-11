// Quick wins: Sandbox mode, the industry inspector, colour-blind-safe overlays and the guaranteed deep harbour.
import { launch, GAME_URL, shot, check, watchErrors, finish } from './lib/browser.mjs';
const b = await launch();
const p = await (await b.newContext({ viewport: { width: 1366, height: 820 } })).newPage();
const errs = watchErrors(p);
await p.route('**/fonts.googleapis.com/**', r => r.abort());
await p.goto(GAME_URL); await p.waitForTimeout(800);
await p.click('#ws'); await p.waitForTimeout(400);
check((await p.textContent('#cash')) === 'Unlimited' && /Sandbox/.test(await p.textContent('#coname')), 'the welcome screen starts a sandbox company');
check(await p.evaluate(() => Object.values(window.wakeline.Sim.SHIPS).every(S => window.wakeline.Sim.unlockedAt(window.wakeline.state, S.unlock))), 'every ship is unlocked in sandbox');
// industry inspector on a processor and on a producer
await p.evaluate(() => window.wakeline.start(window.wakeline.Sim.create(777)));
await p.evaluate(() => { const m = window.wakeline, s = m.state, o = s.inds.find(x => x.type === 'factory'); m.select({ x: o.x, y: o.y }); const c = m.R.cam; c.x = o.x; c.z = o.y; c.dist = 30; return o.name; });
await p.waitForTimeout(400);
const panel = await p.textContent('#panel');
check(/Takes/.test(panel) && /Makes per unit/.test(panel) && /Steel/.test(panel) && /Buyers of goods/.test(panel) && /Served by/.test(panel), 'the factory inspector shows inputs, ratios, buyers and terminals');
check(!/NaN|undefined/.test(panel), 'the factory inspector has no NaN or undefined');
await p.screenshot({ path: shot('w-inspector-factory.png') });
await p.evaluate(() => { const m = window.wakeline, s = m.state, o = s.inds.find(x => x.type === 'mine'); m.select({ x: o.x, y: o.y }); });
await p.waitForTimeout(300);
const mine = await p.textContent('#panel');
check(/Buyers of ore/.test(mine) && /Steel mill|steel mill/i.test(mine) && !/NaN|undefined/.test(mine), 'the mine inspector says who buys its ore');
// the guaranteed deep harbour, on the depth overlay
const deep = await p.evaluate(() => { const m = window.wakeline, g = m.Sim.mapGuarantees(m.state); m.openPanel(null); m.setOverlay('depth'); const c = m.R.cam; c.x = g.deep.x; c.z = g.deep.y; c.dist = 46; c.pitch = 1.25; return g.ok; });
check(deep, 'the map has a deep-water site near a town');
await p.waitForTimeout(600); await p.screenshot({ path: shot('w-deep-harbour.png') });
await p.evaluate(() => window.wakeline.setOverlay('catchment')); await p.waitForTimeout(400);
const legend = await p.innerHTML('#legend');
check(/#0072b2/.test(legend) && /#e69f00/.test(legend), 'the catchment overlay uses blue and orange');
await p.evaluate(() => window.wakeline.setOverlay(null));
finish(errs);
await b.close();
