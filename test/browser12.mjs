// touch gestures (follow, twist, tilt, confirm before spending), the wheel in
// line mode, browser shortcuts, focus through panel refreshes, region labels, start() resetting the overlay, the
// sound settings row, tablets' header and panel, phones' speed buttons and status line, and a lost WebGL context.
import { launch, GAME_URL, shot, check, watchErrors, finish } from './lib/browser.mjs';
const b = await launch(), errs = [];
const frames = (p, n = 2) => p.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const overlap = (a, c) => a && c && a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom;
async function page(w, h, touch) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch && w < 700 }), p = await ctx.newPage(); watchErrors(p, errs);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(800);
  await p.evaluate(() => { const W = window.wakeline; W.start(W.Sim.create(5)); document.querySelector('#modal').hidden = true; W.ui.modal = null; });
  await frames(p, 3);
  return { ctx, p };
}
const fire = (p, type, id, x, y) => p.evaluate(([type, id, x, y]) => document.querySelector('#gl').dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, bubbles: true, cancelable: true })), [type, id, x, y]);

// ---- PC: wheel, shortcuts, focus, labels, start(), sound settings
{
  const { ctx, p } = await page(1366, 800, false);
  // a wheel in line mode (Firefox) zooms as much as one in pixel mode
  const z = await p.evaluate(() => { const W = window.wakeline, c = W.R.cam; c.dist = 60; document.querySelector('#gl').dispatchEvent(new WheelEvent('wheel', { deltaY: 3, deltaMode: 1, bubbles: true, cancelable: true, clientX: 600, clientY: 400 })); return c.dist; });
  check(z > 60 * 1.08, `one wheel click in line mode zooms out by ${Math.round((z / 60 - 1) * 100)}%`);
  // Ctrl, Cmd and Alt shortcuts belong to the browser; Space on a focused button presses it
  const keys = await p.evaluate(() => {
    const W = window.wakeline, kd = o => window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }));
    const tool0 = W.ui.tool.kind; kd({ key: 'b', ctrlKey: true }); const tool1 = W.ui.tool.kind;
    const sp0 = W.ui.speed; kd({ key: '2', metaKey: true }); const sp1 = W.ui.speed;
    kd({ key: 'r', ctrlKey: true }); const tilt = W.ui.keys.has('r');
    const btn = document.querySelector('#top [data-panel="fleet"]'); btn.focus(); const p0 = W.ui.paused;
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    return { tool: tool0 === tool1, speed: sp0 === sp1, tilt, paused: W.ui.paused === p0 };
  });
  check(keys.tool && keys.speed && !keys.tilt, 'Ctrl+B, Cmd+2 and Ctrl+R are left to the browser');
  check(keys.paused, 'Space on a focused button does not pause the game');
  // the timed panel refresh keeps the focus on the same button
  const focus = await p.evaluate(async () => {
    const W = window.wakeline; W.openPanel('finance'); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    document.querySelector('#borrow').focus(); W.state.money += 12345; W.renderPanel(false);
    const a = document.activeElement && document.activeElement.id; W.openPanel(null); return a;
  });
  check(focus === 'borrow', 'a panel refresh keeps the keyboard focus on the same button (' + focus + ')');
  // region labels: buttons a keyboard reaches, outside any aria-hidden; towns in a bought region stop looking far away
  const lab = await p.evaluate(async () => {
    const W = window.wakeline, s = W.state, S = W.Sim, wait = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    W.R.cam.dist = 100; await wait(); await wait();
    const reg = document.querySelector('#labels .lbl.region'), hidden = document.querySelector('#labels').getAttribute('aria-hidden');
    const id = ['n', 'w', 's', 'e'].find(r => s.towns.some(t => S.regionAt(t.x, t.y) === r));
    const town = s.towns.find(t => S.regionAt(t.x, t.y) === id), key = 't' + town.id;
    const before = W.ui.labels.get(key) && W.ui.labels.get(key).className;
    s.money = 1e7; S.buyRegion(s, id); await wait(); await wait();
    return { tag: reg && reg.tagName, aria: reg && reg.getAttribute('aria-label'), hidden, before, after: W.ui.labels.get(key) && W.ui.labels.get(key).className };
  });
  check(lab.tag === 'BUTTON' && /for sale/.test(lab.aria || '') && lab.hidden == null, 'regions for sale are labelled buttons, not inside an aria-hidden layer');
  check(/away/.test(lab.before) && !/away/.test(lab.after), `a town in a region just bought stops looking far away ("${lab.before}" → "${lab.after}")`);
  // a new company starts with no overlay
  const ov = await p.evaluate(async () => { const W = window.wakeline; W.setOverlay('depth'); W.start(W.Sim.create(7)); await new Promise(r => requestAnimationFrame(r)); return { v: document.querySelector('#ovl').value, legend: document.querySelector('#legend').hidden, ov: W.R.overlay }; });
  check(ov.v === '' && ov.legend && !ov.ov, 'starting a company clears the overlay and its legend');
  // the sound settings: the slider and Mute on one line
  const snd = await p.evaluate(async () => { const W = window.wakeline; W.openPanel('menu'); await new Promise(r => requestAnimationFrame(r)); const m = document.querySelector('#mute').closest('label'), v = document.querySelector('#vol').closest('label'); const r = [m.getBoundingClientRect(), v.getBoundingClientRect()]; W.openPanel(null); return { disp: getComputedStyle(m).display, same: Math.abs(r[0].top - r[1].top) < 12 }; });
  check(snd.disp === 'flex' && snd.same, 'volume and Mute sit on one line');
  // the performance overlay sits above the dock, inside the screen's safe edge
  const perf = await p.evaluate(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F3', bubbles: true })); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const a = document.querySelector('#perf').getBoundingClientRect(), d = document.querySelector('#dock').getBoundingClientRect(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F3', bubbles: true })); return a.bottom <= d.top + 1; });
  check(perf, 'the performance overlay sits above the dock');
  // a region's spoken label follows its price
  const say = await p.evaluate(async () => { const W = window.wakeline, s = W.state, S = W.Sim, wait = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    W.R.cam.dist = 100; await wait(); const el = document.querySelector('#labels .lbl.region'); if (!el) return null; const a = el.getAttribute('aria-label');
    const other = S.REGION_GRID.find(r => r !== el.dataset.region && !s.regions.owned.includes(r) && S.regionInfo(s, r).canBuy !== false); s.money = 1e8; S.buyRegion(s, other); await wait();
    const now = [...document.querySelectorAll('#labels .lbl.region')].find(x => x.dataset.region === el.dataset.region); return { a, b: now && now.getAttribute('aria-label'), price: S.landPrice(s) }; });
  check(say && say.a !== say.b && say.b.includes(say.price.toLocaleString()), `a region's spoken label follows its price ("${say && say.b}")`);
  // the crash screen keeps the keyboard out of the page behind it
  const cr = await p.evaluate(async () => { const W = window.wakeline, R = W.R; R._d = R.draw; R.draw = () => { throw new Error('test crash'); };
    // wait for the crash screen and its controls to be drawn, not a fixed time
    for (let k = 0; k < 100 && !document.querySelector('#crash:not([hidden]) #crash-go'); k++) await new Promise(r => setTimeout(r, 50));
    if (!document.querySelector('#crash-go')) { R.draw = R._d; return { shown: false, missing: true }; }
    const out = { shown: !!document.querySelector('#crash:not([hidden])'), inert: document.querySelector('#top').inert, focus: !!document.activeElement.closest('#crash') };
    const sp = W.ui.speed, tool = W.ui.tool.kind; for (const key of [' ', '3', 'b', 'F3']) window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    out.keys = W.ui.paused && W.ui.speed === sp && W.ui.tool.kind === tool && document.querySelector('#perf').hidden !== false;
    R.draw = R._d; document.querySelector('#crash-go').click(); out.after = document.querySelector('#top').inert; return out; });
  check(cr.shown && cr.inert && cr.focus && !cr.after, 'the crash screen takes the keyboard while it is open, and gives it back');
  check(cr.keys, 'game shortcuts (Space, 1 2 3, B, F3) do nothing behind the crash screen');
  // graphics restored while this browser cannot save: no reload; the player is offered a download first
  const nosave = await p.evaluate(async () => { const W = window.wakeline, gl = W.R.gl, ext = gl.getExtension('WEBGL_lose_context'); if (!ext) return null;
    const set = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); };
    window.__navigated = false; addEventListener('beforeunload', () => { window.__navigated = true; });
    ext.loseContext(); await new Promise(r => setTimeout(r, 200)); ext.restoreContext(); await new Promise(r => setTimeout(r, 600));
    Storage.prototype.setItem = set; const m = W.ui.modal, txt = document.querySelector('#modal').innerText; return { m, txt, nav: window.__navigated }; });
  if (nosave) { check(nosave.m === 'glost' && /Download save file/.test(nosave.txt) && !nosave.nav, 'when the company cannot be saved, the page does not reload: it offers a download first'); await p.reload(); await p.waitForTimeout(1000); await p.evaluate(() => { const W = window.wakeline; W.start(W.Sim.create(5)); document.querySelector('#modal').hidden = true; W.ui.modal = null; }); }
  // a lost graphics context: drawing stops without errors, and when it comes back the company reloads where it was
  const lost = await p.evaluate(async () => { const W = window.wakeline, gl = W.R.gl, ext = gl.getExtension('WEBGL_lose_context'); if (!ext) return null; window.__lose = ext; W.state.companyName = 'Context Test Co'; W.autosave(); ext.loseContext(); await new Promise(r => setTimeout(r, 300)); return { lost: W.R.lost }; });
  if (lost) {
    check(lost.lost, 'a lost graphics context stops the drawing');
    const nav = p.waitForNavigation({ timeout: 8000 }).catch(() => null);
    await p.evaluate(() => window.__lose.restoreContext());
    await nav; await p.waitForTimeout(1200);
    const back = await p.evaluate(() => ({ name: window.wakeline.state.companyName, modal: window.wakeline.ui.modal }));
    check(back.name === 'Context Test Co' && !back.modal, 'when it comes back the page reloads straight into the saved company');
  } else check(true, 'WEBGL_lose_context is not offered here; skipped');
  await ctx.close();
}

// ---- touch: follow released, twist across ±180°, tilt buttons, confirm before demolishing, the route estimate on a tap
{
  const { ctx, p } = await page(844, 390, true);
  const r = await p.evaluate(() => { const W = window.wakeline, s = W.state, g = s.suggest, S = W.Sim;
    const a = S.build(s, 'paxterm', g.ax, g.ay).term, b = S.build(s, 'paxterm', g.bx, g.by).term; S.build(s, 'depot', g.yx, g.yy);
    const rt = S.createRoute(s, [a.id, b.id], g.ship).route; S.buyShip(s, rt.id); W.ui.follow = s.ships[0].id;
    document.querySelector('#speed [data-v="p"]').click(); return { a: a.id, ship: s.ships[0].id, cam: W.R.cam.x }; });
  await fire(p, 'pointerdown', 1, 300, 200); await fire(p, 'pointerdown', 2, 500, 200);
  for (let k = 1; k <= 4; k++) { await fire(p, 'pointermove', 1, 300 + k * 30, 200); await fire(p, 'pointermove', 2, 500 + k * 30, 200); }
  await fire(p, 'pointerup', 1, 420, 200); await fire(p, 'pointerup', 2, 620, 200);
  check(await p.evaluate(() => window.wakeline.ui.follow === null), 'a two-finger pan stops following a ship');
  // twist with the fingers crossing the ±180° line: a small turn, not a full one
  const yaw0 = await p.evaluate(() => window.wakeline.R.cam.yaw);
  await fire(p, 'pointerdown', 1, 500, 210); await fire(p, 'pointerdown', 2, 300, 190);   // about 174°
  await fire(p, 'pointermove', 2, 300, 210); await fire(p, 'pointermove', 2, 300, 230);      // to about -174°
  await fire(p, 'pointerup', 1, 500, 210); await fire(p, 'pointerup', 2, 300, 230);
  const dyaw = await p.evaluate(y0 => window.wakeline.R.cam.yaw - y0, yaw0);
  check(Math.abs(dyaw) < 0.5, `twisting across ±180° turns the view a little (${dyaw.toFixed(2)} rad), not a whole turn`);
  // tilt buttons on a touch screen
  const tilt = await p.evaluate(async () => { const W = window.wakeline, el = document.querySelector('#camctl'); const p0 = W.R.cam.pitch; document.querySelector('#tiltup').click(); const p1 = W.R.cam.pitch; document.querySelector('#tiltdn').click(); document.querySelector('#tiltdn').click(); return { shown: !el.hidden, up: p1 > p0, down: W.R.cam.pitch < p1 }; });
  check(tilt.shown && tilt.up && tilt.down, 'a touch screen has tilt buttons, and they tilt the view');
  // demolish on touch: the first tap only says what it would do
  const t = await p.evaluate(id => { const W = window.wakeline, s = W.state, tm = W.Sim.termById(s, id); W.setTool({ kind: 'demolish' }); const c = W.R.cam; c.x = tm.x + 0.5; c.z = tm.y + 0.5; c.dist = 20; return { x: tm.x, y: tm.y }; }, r.a);
  await frames(p, 3);
  const pt = await p.evaluate(t => { const W = window.wakeline, v = W.R.project(t.x + 0.5, Math.max(0, W.R.hAt(t.x + 0.5, t.y + 0.5)), t.y + 0.5); return [v.x, v.y]; }, t);
  const nTerms = () => p.evaluate(() => window.wakeline.state.terms.filter(x => !x.builtin && !x.owner).length);
  const n0 = await nTerms();
  await fire(p, 'pointerdown', 5, pt[0], pt[1]); await fire(p, 'pointerup', 5, pt[0], pt[1]);
  const n1 = await nTerms(), st = await p.evaluate(() => ({ text: document.querySelector('#status').textContent, armed: window.wakeline.ui.armed }));
  check(n1 === n0 && /Remove it from its routes first/.test(st.text) && !/tap again/.test(st.text) && !st.armed, 'on touch, a tap with Demolish on a terminal still on a route says why it cannot go, and asks for no confirmation: ' + st.text.split('|')[0].trim());
  // an idle terminal: the first tap only shows what it would do; the second demolishes it
  const idle = await p.evaluate(id => { const W = window.wakeline, s = W.state, S = W.Sim, tm = S.termById(s, id); s.money = 1e7; let made = null;
    for (let r = 3; r < 12 && !made; r++) for (let dy = -r; dy <= r && !made; dy++) for (let dx = -r; dx <= r && !made; dx++) if (!S.placeCheck(s, 'cargoterm', tm.x + dx, tm.y + dy)) made = S.build(s, 'cargoterm', tm.x + dx, tm.y + dy).term;
    W.setTool({ kind: 'demolish' }); const c = W.R.cam; c.x = made.x + 0.5; c.z = made.y + 0.5; return { x: made.x, y: made.y, id: made.id }; }, r.a);
  await frames(p, 3);
  const ip = await p.evaluate(t => { const W = window.wakeline, v = W.R.project(t.x + 0.5, Math.max(0, W.R.hAt(t.x + 0.5, t.y + 0.5)), t.y + 0.5); return [v.x, v.y]; }, idle);
  const m0 = await nTerms();
  await fire(p, 'pointerdown', 6, ip[0], ip[1]); await fire(p, 'pointerup', 6, ip[0], ip[1]);
  const m1 = await nTerms(), st2 = await p.evaluate(() => document.querySelector('#status').textContent);
  await fire(p, 'pointerdown', 6, ip[0], ip[1]); await fire(p, 'pointerup', 6, ip[0], ip[1]);
  const m2 = await nTerms();
  check(m1 === m0 && /tap again/.test(st2) && m2 === m0 - 1, 'on an idle terminal, the first tap only shows what it would do and the second demolishes it: ' + st2.split('|')[0].trim());
  // a tap where the tool cannot act: the reason, and nothing to confirm
  const water = await p.evaluate(() => { const W = window.wakeline, s = W.state, c = W.R.cam; W.ui.cat = 'build'; W.setTool({ kind: 'build', arg: 'paxterm' }); W.renderToolbar(); let at = null;
    const N = s.N, m = N >> 1; for (let y = m - 40; y < m + 40 && !at; y++) for (let x = m - 40; x < m + 40 && !at; x++) if (s.depth[y * N + x] > 3) at = { x, y };
    c.x = at.x + 0.5; c.z = at.y + 0.5; return at; });
  await frames(p, 3);
  const wp = await p.evaluate(a => { const W = window.wakeline, v = W.R.project(a.x + 0.5, W.R.wl || 0, a.y + 0.5); return [v.x, v.y]; }, water);
  await fire(p, 'pointerdown', 7, wp[0], wp[1]); await fire(p, 'pointerup', 7, wp[0], wp[1]);
  const ws = await p.evaluate(() => { const st = document.querySelector('#status'); return { st: st.textContent, armed: window.wakeline.ui.armed, seen: st.getClientRects().length > 0 && document.body.classList.contains('tray-open') }; });
  check(!ws.armed && !/tap again/.test(ws.st) && /water/.test(ws.st), 'a tap on open water with Build says why and asks for no confirmation: ' + ws.st.split('|')[0].trim());
  check(ws.seen, 'on a phone held sideways with the tray open, that reason is on screen');
  // the route estimate's breakdown on a tap
  const why = await p.evaluate(async ([a]) => { const W = window.wakeline, s = W.state, g = s.suggest; W.ui.cat = 'route'; W.setTool({ kind: 'route', arg: g.ship }); W.ui.route.stops = [a, s.terms.find(x => x.type === 'paxterm' && x.id !== a).id]; W.renderToolbar();
    await new Promise(r => requestAnimationFrame(r)); const est = document.querySelector('#tray [data-why]'); if (!est) return null; est.click(); const ti = document.querySelector('#trayinfo'); return ti.getClientRects().length ? ti.textContent : 'hidden'; }, [r.a]);
  check(why && /running/.test(why) && /round trip/.test(why), 'tapping the route estimate shows its breakdown, on a phone held sideways too');
  // a locked card shows what it is on a tap
  const locked = await p.evaluate(async () => { const W = window.wakeline; W.ui.cat = 'guard'; W.setTool({ kind: 'inspect' }); W.renderToolbar(); await new Promise(r => requestAnimationFrame(r)); const c = [...document.querySelectorAll('#tray .tc')].find(x => x.getAttribute('aria-disabled') === 'true'); if (!c) return null; c.click(); const ti = document.querySelector('#trayinfo'); const txt = ti.getClientRects().length ? ti.textContent : 'hidden'; ti.click(); return { txt, gone: !ti.getClientRects().length }; });
  check(locked && /Unlocks at/.test(locked.txt), 'tapping a locked card says what it does and when it unlocks, on a short screen too');
  check(locked && locked.gone, 'and a tap on that explanation puts it away');
  await ctx.close();
}

// ---- tablets: the header in one or two rows, and panels above the dock with a tray open
for (const [w, h] of [[768, 1024], [1024, 768], [820, 1180]]) {
  const { ctx, p } = await page(w, h, true);
  const r = await p.evaluate(async () => { const W = window.wakeline; W.ui.cat = 'route'; W.renderToolbar(); W.openPanel('menu'); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const q = s => document.querySelector(s).getBoundingClientRect().toJSON();
    return { top: q('#top'), panel: q('#panel'), dock: q('#dock'), z: ['#guide', '#panel', '#dock', '#toasts'].map(s => +getComputedStyle(document.querySelector(s)).zIndex) }; });
  await p.screenshot({ path: shot(`b12-tablet-${w}x${h}.png`) });
  check(r.top.height < 140 && !overlap(r.panel, r.dock), `at ${w} × ${h} the header is ${Math.round(r.top.height)} px tall and the panel ends above the dock (${Math.round(r.panel.bottom)} vs ${Math.round(r.dock.top)})`);
  check(r.z[0] < r.z[1] && r.z[2] < r.z[1] && r.z[1] < r.z[3], 'the First steps card and the dock sit under panels, and notifications over them');
  await ctx.close();
}

// ---- phones: narrow speed buttons, a status line that wraps, touch gestures in the welcome
{
  const { ctx, p } = await page(390, 844, true);
  const r = await p.evaluate(async () => { const W = window.wakeline; W.showWelcome('help'); await new Promise(r => requestAnimationFrame(r));
    const out = { speed: document.querySelector('#speed').getBoundingClientRect().width, welcome: document.querySelector('#modal').innerText, btn: document.querySelector('#modal .mrow').getBoundingClientRect().bottom <= innerHeight };
    document.querySelector('#wc').click(); W.ui.dragInfo = 'Passenger terminal · $15,000 · berth 2.4 deep: coastal ships fit · reaches Tarn Ferry (1,442) · tap again to confirm'; W.updateStatus();
    await new Promise(r => requestAnimationFrame(r)); const st = document.querySelector('#status'); out.lines = Math.round(st.getBoundingClientRect().height / parseFloat(getComputedStyle(st).lineHeight)); out.vp = document.querySelector('meta[name=viewport]').content; return out; });
  check(r.speed <= 160, `the speed buttons take ${Math.round(r.speed)} px on a phone`);
  check(/Two fingers/.test(r.welcome) && !/Right drag/.test(r.welcome) && r.btn, 'the welcome on a touch screen lists gestures, with its buttons in view');
  check(r.lines >= 2, `a long status line wraps onto ${r.lines} lines instead of being cut off`);
  check(/viewport-fit=cover/.test(r.vp), 'the page uses the whole screen, with the HUD inside the safe areas');
  await p.screenshot({ path: shot('b12-phone.png') });
  await ctx.close();
}
for (let k = errs.length - 1; k >= 0; k--) if (/test crash/.test(errs[k])) errs.splice(k, 1);   // the crash the crash-screen test causes on purpose
finish(errs);
await b.close();
