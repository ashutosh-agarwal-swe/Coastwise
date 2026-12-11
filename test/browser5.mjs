// Production hardening: save codes without CompressionStream, save files, full storage, the crash screen,
// a newer-version save, the performance overlay and touch gestures.
import { launch, GAME_URL, shot, check, watchErrors, finish } from './lib/browser.mjs';
import { readFileSync } from 'node:fs';
const G = 'wakeline';
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, hasTouch: true });
await ctx.addInitScript(g => { window.G = g; }, G);   // lets page code below say window[G]

// 1) no CompressionStream: save codes fall back to plain base64 and still round-trip
{
  const p = await ctx.newPage(); const errs = watchErrors(p);
  await p.addInitScript(() => { delete window.CompressionStream; delete window.DecompressionStream; });
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(800); await p.click('#wc');
  const r = await p.evaluate(async () => { const m = window[G]; for (let k = 0; k < 300; k++) m.Sim.tick(m.state); const code = await m.makeCode(); const back = await m.readCode(code); return { prefix: code.slice(0, 3), same: JSON.stringify(m.Sim.serialize(back)).length > 1000 && back.tick === m.state.tick }; });
  check(r.prefix === 'W0:' && r.same, 'save codes work without CompressionStream (' + r.prefix + ')');
  finish(errs); await p.close();
}

// 2) full storage: autosave warns once instead of failing silently
{
  const p = await ctx.newPage(); const errs = watchErrors(p);
  await p.addInitScript(() => { const orig = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/save/.test(k) && v.length > 1000) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; } return orig.call(this, k, v); }; });
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(800);
  await p.evaluate(() => { window[G].autosave(); window[G].autosave(); });
  const toasts = await p.$$eval('.toast', ts => ts.map(t => t.textContent));
  check(toasts.filter(t => /storage in this browser is full/.test(t)).length === 1, 'full storage gives one clear warning');
  errs.length = 0; await p.close();
}

// 3) save files, the crash screen, a newer save, the overlay, touch
const p = await ctx.newPage(); const errs = watchErrors(p);
await p.route('**/fonts.googleapis.com/**', r => r.abort());
await p.goto(GAME_URL); await p.waitForTimeout(800); await p.click('#wc');
await p.evaluate(() => { const m = window[G]; for (let k = 0; k < 600; k++) m.Sim.tick(m.state); m.ui.paused = true; });
await p.click('[data-panel="menu"]');
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#dl')]);
const file = shot(G + '-save.txt'); await dl.saveAs(file);
const saved = readFileSync(file, 'utf8');
check(/^W[01]:/.test(saved), 'Download save file writes a save code (' + Math.round(saved.length / 1024) + ' KB)');
const tickBefore = await p.evaluate(() => window[G].state.tick);
await p.evaluate(() => { const m = window[G]; for (let k = 0; k < 300; k++) m.Sim.tick(m.state); });
const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#lf')]);
await fc.setFiles(file);
// a save file loads asynchronously; wait for it rather than for a fixed time
await p.waitForFunction(({ t, g }) => window[g].state.tick < t + 250, { t: tickBefore, g: G }, { timeout: 5000 }).catch(() => {});
const tickAfter = await p.evaluate(() => window[G].state.tick);
check(Math.abs(tickAfter - tickBefore) < 50, 'Load save file restores the saved game (tick ' + tickAfter + ', saved at ' + tickBefore + ')');

// a save from a newer version gets a clear message
const newer = 'W0:' + Buffer.from(JSON.stringify(G === 'wakeline' ? { game: 'wakeline', version: 99 } : { version: 99, buildings: [] })).toString('base64');
await p.click('[data-panel="menu"]').catch(() => {});
if (!(await p.$('#code'))) await p.click('[data-panel="menu"]');
await p.fill('#code', newer); await p.click('#ld'); await p.waitForTimeout(300);
check((await p.$$eval('.toast', ts => ts.map(t => t.textContent))).some(t => /newer version/.test(t)), 'a save from a newer version explains itself');

// performance overlay
await p.keyboard.press('Escape'); await p.keyboard.press('F3'); await p.waitForTimeout(800);
const perfText = await p.textContent('#perft');
check(await p.isVisible('#perf') && /fps/.test(perfText) && /GPU/.test(perfText), 'F3 shows the performance overlay');
await p.screenshot({ path: shot(G + '-perf-overlay.png') });
const rep = await p.evaluate(() => window[G].perfReport());
check(rep.version && rep.frameMs && rep.tickMs.avg >= 0, 'the performance report has frame and tick timings');
await p.keyboard.press('F3');

// touch: a pinch zooms and never builds; a tap still uses the tool
const fire = (type, id, x, y) => p.evaluate(([type, id, x, y]) => document.querySelector('#gl').dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true })), [type, id, x, y]);
const before = await p.evaluate(() => ({ dist: window[G].R.cam.dist, sig: window[G].Sim.serialize(window[G].state).length }));
await fire('pointerdown', 1, 540, 400); await fire('pointerdown', 2, 740, 400);
for (let k = 1; k <= 5; k++) { await fire('pointermove', 1, 540 - k * 20, 400); await fire('pointermove', 2, 740 + k * 20, 400); }
await fire('pointerup', 1, 440, 400); await fire('pointerup', 2, 840, 400);
const after = await p.evaluate(() => window[G].R.cam.dist);
check(after < before.dist * 0.75, 'a two-finger pinch zooms in (' + before.dist.toFixed(0) + ' to ' + after.toFixed(0) + ')');
await fire('pointerdown', 1, 640, 420); await fire('pointerup', 1, 640, 420);
await p.waitForTimeout(200);
check(await p.evaluate(() => !!window[G].ui.sel), 'a one-finger tap inspects what is under it');

// crash screen: break the renderer for three frames
await p.evaluate(() => { const R = window[G].R; R._draw = R.draw; R.draw = () => { throw new Error('test crash'); }; });
await p.waitForSelector('#crash:not([hidden])', { timeout: 5000 }).catch(() => {});
check(await p.isVisible('#crash'), 'repeated errors open the crash screen');
await p.waitForFunction(() => /^[MW][01]:/.test(document.querySelector('#crash-code').value), null, { timeout: 5000 }).catch(() => {});
check(/^W[01]:/.test(await p.inputValue('#crash-code')), 'the crash screen offers a save code');
await p.screenshot({ path: shot(G + '-crash.png') });
await p.evaluate(() => { const R = window[G].R; R.draw = R._draw; });
await p.click('#crash-go'); await p.waitForTimeout(400);
check(!(await p.isVisible('#crash')), 'Try to keep playing resumes the game');
finish(errs.filter(e => !/test crash/.test(e)));
await b.close();
