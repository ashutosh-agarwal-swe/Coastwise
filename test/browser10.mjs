// an autosave from a newer version, the help dialog, touch
// gestures that start as a tap, notifications over the map, hiding the First steps card, and the card's place on
// phones held either way.
import { launch, GAME_URL, shot, check, watchErrors, finish } from './lib/browser.mjs';
const b = await launch();
const frames = (p, n = 2) => p.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const SAVE_KEY = 'wakeline-save-v2';
const overlap = (a, c) => a && c && a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom;
const errs = [];

// 1. an autosave written by a newer version is kept, and nothing is written over it until the player chooses
{
  const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } }), p = await ctx.newPage(); watchErrors(p, errs);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(500);
  const newer = JSON.stringify({ game: 'wakeline', version: 99, N: 160, money: 123456, note: 'from the future' });
  await p.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [SAVE_KEY, newer]);
  await p.reload(); await p.waitForTimeout(1200);
  await p.evaluate(() => window.wakeline.autosave());
  const after = await p.evaluate(k => ({ slot: localStorage.getItem(k), kept: localStorage.getItem('wakeline-save-unreadable'), modal: window.wakeline.ui.modal, text: document.querySelector('#modal').innerText }), SAVE_KEY);
  check(after.slot === newer && after.kept === newer && after.modal === 'unreadable' && /newer version/.test(after.text),
    `an autosave from a newer version is left in place, copied aside, and explained (dialog: ${after.modal})`);
  // 10. neither Escape nor a click on the shade closes it: there is no way into a company that would not be saved
  await p.keyboard.press('Escape'); await p.mouse.click(8, 8); await frames(p, 2);
  const still = await p.evaluate(() => ({ modal: window.wakeline.ui.modal, shown: !document.querySelector('#modal').hidden }));
  check(still.modal === 'unreadable' && still.shown, 'Escape and a click on the shade leave the recovery dialog open');
  // and the keyboard cannot reach the page behind it: focus starts in the dialog and Tab goes round its buttons
  const keys = await p.evaluate(() => ({ inert: document.querySelector('#top').inert && document.querySelector('#dock').inert, focus: !!document.activeElement.closest('#modal') }));
  const inside = [];
  for (let k = 0; k < 8; k++) { await p.keyboard.press(k % 3 === 2 ? 'Shift+Tab' : 'Tab'); inside.push(await p.evaluate(() => !!document.activeElement.closest('#modal'))); }
  const at = await p.evaluate(() => { const r = document.querySelector('#top [data-panel="menu"]').getBoundingClientRect(); document.querySelector('#top [data-panel="menu"]').focus(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, behind: !document.activeElement.closest('#modal') }; });
  await p.mouse.click(at.x, at.y); await frames(p, 2);
  const kb = await p.evaluate(behind => ({ behind, panel: window.wakeline.ui.panel, modal: window.wakeline.ui.modal }), at.behind);
  check(keys.inert && keys.focus && inside.every(Boolean) && !kb.behind && !kb.panel && kb.modal === 'unreadable',
    `the keyboard stays in the recovery dialog (behind it inert: ${keys.inert}; focus inside after Tab/Shift+Tab: ${inside.filter(Boolean).length} of ${inside.length}; Company focusable: ${kb.behind}; opened: ${!!kb.panel}; dialog: ${kb.modal})`);
  await p.click('#uk-new'); await p.waitForTimeout(300);
  const started = await p.evaluate(k => ({ slot: localStorage.getItem(k), kept: localStorage.getItem('wakeline-save-unreadable'), modal: window.wakeline.ui.modal }), SAVE_KEY);
  check(started.slot !== newer && started.kept === newer && started.modal === 'welcome', 'starting a new company then autosaves it, and the copy stays');
  await ctx.close();
}

// 12. with all nine recovery slots holding other saves, none is replaced, and the dialog asks for a download first
{
  const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } }), p = await ctx.newPage(); watchErrors(p, errs);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(500);
  const slots = ['wakeline-save-unreadable', ...[2, 3, 4, 5, 6, 7, 8, 9].map(n => 'wakeline-save-unreadable-' + n)];
  await p.evaluate(([k, slots]) => { localStorage.clear(); slots.forEach((x, i) => localStorage.setItem(x, 'Damaged save ' + (i + 1))); localStorage.setItem(k, 'Another damaged save'); }, [SAVE_KEY, slots]);
  await p.reload(); await p.waitForTimeout(1000);
  const r = await p.evaluate(([k, slots]) => ({ slots: slots.map(x => localStorage.getItem(x)), main: localStorage.getItem(k), primary: (document.querySelector('#modal .primary') || {}).id }), [SAVE_KEY, slots]);
  check(r.slots.every((v, i) => v === 'Damaged save ' + (i + 1)) && r.main === 'Another damaged save' && r.primary === 'uk-dl',
    `with nine other recovery copies stored, none is overwritten (slot 9: ${r.slots[8]}) and the dialog leads with the download`);
  // 13. a download that may have been cancelled changes nothing: replacing the only copy needs the player's say-so
  const before = await p.evaluate(() => ({ disabled: document.querySelector('#uk-new').disabled, label: document.querySelector('#uk-new').textContent }));
  const dl = p.waitForEvent('download', { timeout: 5000 }).catch(() => null);
  await p.click('#uk-dl'); const d = await dl; if (d) await d.cancel().catch(() => {});
  await frames(p, 2);
  const afterDl = await p.evaluate(() => ({ disabled: document.querySelector('#uk-new').disabled, label: document.querySelector('#uk-new').textContent, toast: [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ') }));
  await p.click('#uk-new', { force: true }); await frames(p, 2);
  const stillHere = await p.evaluate(k => ({ modal: window.wakeline.ui.modal, main: localStorage.getItem(k) }), SAVE_KEY);
  check(before.disabled && afterDl.disabled && /replace/.test(afterDl.label) && !/downloaded\./.test(afterDl.toast) && /requested/.test(afterDl.toast) && stillHere.modal === 'unreadable' && stillHere.main === 'Another damaged save',
    `with no copy in this browser, a download request does not unlock replacing the save (button: "${afterDl.label}", disabled ${afterDl.disabled}; message: ${afterDl.toast})`);
  await p.check('#uk-ok'); await p.click('#uk-new'); await p.waitForTimeout(300);
  const replaced = await p.evaluate(k => ({ modal: window.wakeline.ui.modal, main: localStorage.getItem(k) }), SAVE_KEY);
  check(replaced.modal === 'welcome' && replaced.main !== 'Another damaged save', 'after the player confirms they have the file, a new company can start');
  await ctx.close();
}

// 2. help from the Company menu never replaces the company; at start-up a waiting company is not replaced in one click
{
  const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } }), p = await ctx.newPage(); watchErrors(p, errs);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(500);
  await p.evaluate(() => { localStorage.clear(); });
  await p.reload(); await p.waitForTimeout(800);
  const first = await p.evaluate(() => [...document.querySelectorAll('#modal button')].map(x => x.textContent));
  check(first.includes('Sandbox instead') && first.includes('Set sail'), 'the first welcome offers Sandbox instead and Set sail: ' + first.join(', '));
  await p.click('#wc');
  const seed = await p.evaluate(() => { const W = window.wakeline; W.state.money += 777; W.openPanel('menu'); return W.state.seed; });
  await p.click('#help'); await frames(p, 2);
  const help = await p.evaluate(() => [...document.querySelectorAll('#modal button')].map(x => x.textContent));
  check(help.length === 1 && help[0] === 'Back to company', 'help from the Company menu offers only Back to company: ' + help.join(', '));
  await p.click('#wc');
  const same = await p.evaluate(() => window.wakeline.state.money % 1000 === 777 || String(window.wakeline.state.money).endsWith('777'));
  check(same, 'and the company is still the same one after closing it');
  await p.evaluate(() => window.wakeline.autosave());
  await p.reload(); await p.waitForTimeout(1000);
  const boot = await p.evaluate(() => [...document.querySelectorAll('#modal button')].map(x => x.textContent));
  check(boot.includes('Continue your company') && !boot.some(t => /sandbox/i.test(t)), 'with a saved company waiting, the welcome has no one-click sandbox: ' + boot.join(', '));
  await p.click('#wn'); await frames(p, 2);
  const menu = await p.evaluate(s0 => ({ panel: window.wakeline.ui.panel, same: window.wakeline.state.seed === s0, sea: /New sea/.test(document.querySelector('#panel').innerText) }), seed);
  check(menu.panel === 'menu' && menu.same && menu.sea, 'Start a different company opens New sea and leaves the company alone until a new one is started');
  await ctx.close();
}

// 4-7. touch, notifications and hiding the card, on a desktop-sized page
{
  const p = await b.newPage({ viewport: { width: 1366, height: 800 } }); watchErrors(p, errs);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(800);
  await p.evaluate(() => { const W = window.wakeline, s = W.Sim.create(5); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; document.querySelector('#speed [data-v="p"]').click();
    const g = s.suggest, c = W.R.cam; c.x = g.ax + 0.5; c.z = g.ay + 0.5; c.dist = 25; W.setTool({ kind: 'build', arg: 'paxterm' }); });
  await frames(p, 3);
  const site = await p.evaluate(() => { const W = window.wakeline, g = W.state.suggest, v = W.R.project(g.ax + 0.5, W.R.wl || 0, g.ay + 0.5); return [v.x, v.y]; });
  const touch = (type, id, x, y) => p.evaluate(([type, id, x, y]) => document.querySelector('#gl').dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, bubbles: true, cancelable: true })), [type, id, x, y]);
  const count = () => p.evaluate(() => ({ terms: window.wakeline.state.terms.filter(t => !t.owner && !t.builtin).length, money: window.wakeline.state.money }));
  // 4. a finger that slides 12 px, then a second finger: a pinch, which buys nothing
  const before = await count();
  await touch('pointerdown', 1, site[0], site[1]); await touch('pointermove', 1, site[0] + 12, site[1]);
  await touch('pointerdown', 2, site[0] + 120, site[1] + 40); await touch('pointermove', 2, site[0] + 150, site[1] + 60); await touch('pointermove', 1, site[0] + 6, site[1] - 6);
  await touch('pointerup', 2, site[0] + 150, site[1] + 60); await touch('pointerup', 1, site[0] + 6, site[1] - 6);
  const pinched = await count();
  check(pinched.terms === before.terms && pinched.money === before.money, `a pinch that starts with one finger sliding builds nothing (terminals ${before.terms} → ${pinched.terms}, money ${before.money} → ${pinched.money})`);
  await frames(p, 2);
  const site2 = await p.evaluate(() => { const W = window.wakeline, g = W.state.suggest, v = W.R.project(g.ax + 0.5, W.R.wl || 0, g.ay + 0.5); return [v.x, v.y]; });
  await touch('pointerdown', 3, site2[0], site2[1]); await touch('pointerup', 3, site2[0], site2[1]);
  const shown = await count(), said = await p.evaluate(() => document.querySelector('#status').textContent);
  check(shown.terms === before.terms && shown.money === before.money && /tap again to confirm/.test(said) && /\$15,000|15,000/.test(said), 'a first tap with a build tool shows the cost and builds nothing: ' + said.split('|')[0].trim());
  await touch('pointerdown', 4, site2[0], site2[1]); await touch('pointerup', 4, site2[0], site2[1]);
  const tapped = await count();
  check(tapped.terms === before.terms + 1, 'a second tap on the same tile builds, on release');
  // 5. an information notification lets a tap through; one that can be clicked to look does not
  const toasts = await p.evaluate(() => {
    const host = document.querySelector('#toasts'), info = document.createElement('div'), go = document.createElement('div');
    info.className = 'toast info'; info.textContent = 'Information'; go.className = 'toast info go'; go.textContent = 'Click to look';
    host.prepend(go); host.prepend(info);
    const r = info.getBoundingClientRect(), under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const out = { info: getComputedStyle(info).pointerEvents, go: getComputedStyle(go).pointerEvents, under: under && under.id };
    info.remove(); go.remove(); return out;
  }, site2);
  check(toasts.info === 'none' && toasts.go === 'auto' && toasts.under !== '' && toasts.under !== undefined && toasts.under !== null && toasts.under !== 'toasts',
    `information notifications let taps reach the map (${toasts.info}, under it: #${toasts.under}); "Click to look" ones take them (${toasts.go})`);
  // 7. Hide on the card hides the card only: the steps go on, and the Harbour board can bring it back
  const hidden = await p.evaluate(async () => {
    const W = window.wakeline, s = W.state, S = W.Sim, g = s.suggest; W.setTool({ kind: 'inspect' });
    const wait = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await wait(); document.querySelector('#guide [data-hide]').click(); await wait();
    const m0 = s.money; S.build(s, 'paxterm', g.bx, g.by); const cost = m0 - s.money;
    for (let k = 0; k < S.TPD * 2; k++) S.tick(s);
    W.refreshTop && W.refreshTop(); await wait();
    const out = { card: !document.querySelector('#guide').hidden, done: s.guide.done.slice(), paid: s.money - (m0 - cost) };
    W.openPanel('board'); await wait();
    out.board = /First steps/.test(document.querySelector('#panel').innerText); const sb = document.querySelector('#showguide'); out.button = !!sb;
    if (sb) sb.click(); await wait(); await wait();
    out.back = !document.querySelector('#guide').hidden; W.openPanel(null); return out;
  });
  check(!hidden.card && hidden.done.includes('pier2') && hidden.paid > 0, `with the card hidden the second-terminal step still counts and pays (done: ${hidden.done.join(' ')}; grant ${hidden.paid})`);
  check(hidden.board && hidden.button && hidden.back, 'the Harbour board still lists First steps and can show the card again');
  await p.close();
}

// 9. portrait phone: the card sits below the depth legend
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), p = await ctx.newPage(); watchErrors(p, errs);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(800);
  await p.evaluate(() => { const W = window.wakeline, s = W.Sim.create(5); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; W.setOverlay('depth'); W.ui.guideKey = null; });
  await frames(p, 4);
  const r = await p.evaluate(() => ({ legend: document.querySelector('#legend').hidden ? null : document.querySelector('#legend').getBoundingClientRect().toJSON(), guide: document.querySelector('#guide').hidden ? null : document.querySelector('#guide').getBoundingClientRect().toJSON() }));
  await p.screenshot({ path: shot('b10-portrait-legend.png') });
  check(r.legend && r.guide && !overlap(r.legend, r.guide), `on a portrait phone the First steps card is below the depth legend (legend ${Math.round(r.legend && r.legend.bottom)}, card from ${Math.round(r.guide && r.guide.top)})`);
  await ctx.close();
}

// 11. with a tool tray open on a phone, the bottom of a panel is still above the dock, where taps reach it
for (const [w, h] of [[390, 844], [844, 390]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true }), p = await ctx.newPage(); watchErrors(p, errs);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(800);
  await p.evaluate(() => { const W = window.wakeline, s = W.Sim.create(5); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; });
  await frames(p, 2);
  for (const cat of ['build', 'route']) {
    await p.evaluate(cat => { const W = window.wakeline; W.ui.cat = cat; W.renderToolbar(); W.openPanel('menu'); }, cat); await frames(p, 3);
    const r = await p.evaluate(() => { const pn = document.querySelector('#panel'); pn.scrollTop = pn.scrollHeight; const h = document.querySelector('#help'); h.scrollIntoView({ block: 'nearest' });
      const b = h.getBoundingClientRect(), d = document.querySelector('#dock').getBoundingClientRect(); let hits = 0, all = 0;
      for (let x = b.left + 2; x < b.right - 2; x += 8) for (let y = b.top + 2; y < b.bottom - 2; y += 6) { all++; const e = document.elementFromPoint(x, y); if (e && e.closest('#help')) hits++; }
      return { hits, all, bottom: Math.round(b.bottom), dock: Math.round(d.top), panel: Math.round(pn.getBoundingClientRect().height) }; });
    await p.screenshot({ path: shot(`b10-panel-${w}x${h}-${cat}.png`) });
    check(r.hits === r.all && r.all > 0, `at ${w} × ${h} with the ${cat} tray open, the Company panel's last button takes taps (${r.hits} of ${r.all} points; button ends ${r.bottom}, dock starts ${r.dock}, panel ${r.panel} px tall)`);
  }
  await ctx.close();
}

// 14. on short landscape phones a route being drawn keeps its tray out of a panel's way, and gets it back after
for (const [w, h] of [[667, 375], [740, 360], [640, 320]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true }), p = await ctx.newPage(); watchErrors(p, errs);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(800);
  await p.evaluate(() => { const W = window.wakeline, s = W.Sim.create(5); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null;
    const g = s.suggest, a = W.Sim.build(s, 'paxterm', g.ax, g.ay).term; W.setTool({ kind: 'route', arg: g.ship }); W.ui.route.stops = [a.id]; W.ui.cat = 'route'; W.renderToolbar(); W.openPanel('menu'); });
  await frames(p, 3);
  const r = await p.evaluate(() => { const pn = document.querySelector('#panel'), h = document.querySelector('#help'); h.scrollIntoView({ block: 'center' });
    const b = h.getBoundingClientRect(); let hits = 0, all = 0;
    for (let x = b.left + 2; x < b.right - 2; x += 8) for (let y = b.top + 2; y < b.bottom - 2; y += 6) { all++; const e = document.elementFromPoint(x, y); if (e && e.closest('#help')) hits++; }
    return { hits, all, panel: Math.round(pn.getBoundingClientRect().height) }; });
  await p.screenshot({ path: shot(`b10-route-${w}x${h}.png`) });
  const back = await p.evaluate(() => { const W = window.wakeline; W.openPanel(null); return { cat: W.ui.cat, stops: W.ui.route && W.ui.route.stops.length, tool: W.ui.tool.kind, fin: !!document.querySelector('#rfin') }; });
  check(r.all > 0 && r.hits === r.all && back.cat === 'route' && back.stops === 1 && back.tool === 'route' && back.fin,
    `at ${w} × ${h} with a route being drawn, Company's last button takes taps (${r.hits} of ${r.all}; panel ${r.panel} px), and closing it brings back the route tray with the draft (${back.stops} stop)`);
  await ctx.close();
}

// 3. a phone held sideways: with the passenger terminal tool open from Show me, nothing covers the tool card or the marked shore
{
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }), p = await ctx.newPage(); watchErrors(p, errs);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(800);
  await p.evaluate(() => { const W = window.wakeline, s = W.Sim.create(5); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; W.ui.guideKey = null; });
  await frames(p, 3);
  await p.evaluate(() => document.querySelector('#guide [data-cat]').click());
  await frames(p, 6);
  const v = await p.evaluate(() => {
    const W = window.wakeline, g = W.state.suggest, at = W.R.project(g.ax + 0.5, W.R.wl || 0, g.ay + 0.5);
    const vis = sel => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length) return null; return e.getBoundingClientRect().toJSON(); };
    const tool = [...document.querySelectorAll('#tray button')].find(x => /Passenger terminal/.test(x.textContent));
    const hit = document.elementFromPoint(at.x, at.y);
    return { guide: vis('#guide'), info: vis('#trayinfo'), tool: tool ? tool.getBoundingClientRect().toJSON() : null, at: [at.x, at.y], hit: hit && hit.id };
  });
  await p.screenshot({ path: shot('b10-landscape-tray.png') });
  check(v.tool && !overlap(v.guide, v.tool) && !overlap(v.info, v.tool), 'on a phone held sideways the First steps card and tool explanation leave the Passenger terminal button clear');
  check(v.hit === 'gl', `and the marked shore is on open map, where a tap reaches it (at ${v.at.map(Math.round).join(',')}: #${v.hit})`);
  await ctx.close();
}

// the tide moves the water, not the land: with the camera over the sea, a point on an island stays on the same pixel
{
  const p = await b.newPage({ viewport: { width: 1366, height: 800 } }); watchErrors(p, errs);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(800);
  const spots = await p.evaluate(() => { const W = window.wakeline, s = W.Sim.create(5); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; document.querySelector('#speed [data-v="p"]').click();
    const N = s.N, g = s.suggest; let sea = null, land = null;
    for (let r = 2; r < 40 && !(sea && land); r++) for (let k = 0; k < 64; k++) { const x = Math.round(g.ax + r * Math.cos(k / 64 * 6.283)), y = Math.round(g.ay + r * Math.sin(k / 64 * 6.283)); if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const d = s.depth[y * N + x]; if (!sea && d > 3) sea = [x, y]; if (!land && d < -1.5) land = [x, y]; }
    const c = W.R.cam; c.x = sea[0] + 0.5; c.z = sea[1] + 0.5; c.dist = 30; W.openPanel(null); return { sea, land, P: W.Sim.TIDE_PERIOD || W.Sim.TPD * 2 };
  });
  const at = async tick => { await p.evaluate(t => { window.wakeline.state.tick = t; }, tick); await frames(p, 90);
    return p.evaluate(([sp]) => { const R = window.wakeline.R, l = sp.land, v = R.project(l[0] + 0.5, R.hAt(l[0] + 0.5, l[1] + 0.5), l[1] + 0.5), w = R.project(sp.sea[0] + 0.5, R.wl, sp.sea[1] + 0.5); return { x: v.x, y: v.y, wl: R.wl, wy: w.y }; }, [spots]); };
  // day 150, a spring tide (they come every 15 days), so high water is the full range
  const low = await at(spots.P * 75 + 1), high = await at(spots.P * 75 + 1 + spots.P / 2);
  check(high.wl - low.wl > 0.2 && Math.hypot(high.x - low.x, high.y - low.y) < 0.75 && low.wy - high.wy > 2,
    `from low to high tide the water rises (${low.wl.toFixed(2)} → ${high.wl.toFixed(2)}; on screen ${(low.wy - high.wy).toFixed(1)} px) and the island stays put (moved ${Math.hypot(high.x - low.x, high.y - low.y).toFixed(2)} px)`);
  await p.close();
}

finish(errs);
await b.close();
