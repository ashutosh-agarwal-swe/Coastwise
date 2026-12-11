// Gameplay harness: an in-page autopilot that grows a company, the real frame loop between months, random panels,
// overlays and inspector picks, and an audit of the state and the visible text after every month.
import { launch, GAME_URL, shot, watchErrors } from '../lib/browser.mjs';
export { shot };
export async function open(viewport = { width: 1366, height: 800 }, opts = {}) {
  const b = await launch();
  const ctx = await b.newContext({ viewport, hasTouch: !!opts.touch, isMobile: !!opts.mobile, deviceScaleFactor: opts.dpr || 1 });
  if (opts.init) await ctx.addInitScript(opts.init.fn, opts.init.arg);
  const p = await ctx.newPage(); const errs = watchErrors(p);
  await p.route('**/fonts.googleapis.com/**', r => r.abort());
  await p.goto(GAME_URL); await p.waitForTimeout(1200);
  await p.evaluate(AUTOPILOT);
  return { b, ctx, p, errs };
}
export const frames = (p, n = 2) => p.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
// everything the autopilot and the audit need, defined once in the page
const AUTOPILOT = () => {
  const W = window.wakeline, S = W.Sim; const st = () => W.state;
  const rnd = (() => { let a = 12345; return () => ((a = (a * 1103515245 + 12345) >>> 0) / 4294967296); })();
  const pick = a => a[Math.floor(rnd() * a.length)];
  const log = [];
  function site(s, o, type, minDepth, avoid, draft) {
    const r = (S.BUILD[type].radius || 3); let best = null, bd = 1e9;
    for (let dy = -r - 1; dy <= r + 1; dy++) for (let dx = -r - 1; dx <= r + 1; dx++) {
      const x = o.x + dx, y = o.y + dy; if (S.placeCheck(s, type, x, y)) continue;
      const b = S.berthFor(s, x, y); if (b < 0 || !S.wetDepth(s.depth[b], draft)) continue;
      if (avoid != null && !S.findPath(s, b, avoid, draft)) continue;
      const d = Math.hypot(dx, dy); if (d < bd) { bd = d; best = [x, y]; }
    }
    return best;
  }
  function buildNear(s, o, type, draft, avoid) { const q = site(s, o, type, 0, avoid, draft); if (!q) return null; const r = S.build(s, type, q[0], q[1]); return r.ok ? r.term : null; }
  function yardFor(s, t, draft) {
    if (s.terms.some(d => d.type === 'depot' && S.findPath(s, d.berth, t.berth, draft))) return true;
    for (let r = 1; r <= 9; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = t.x + dx, y = t.y + dy; if (S.placeCheck(s, 'depot', x, y)) continue; const b = S.berthFor(s, x, y); if (b >= 0 && S.wetDepth(s.depth[b], draft) && S.findPath(s, b, t.berth, draft)) return S.build(s, 'depot', x, y).ok; }
    return false;
  }
  const unlocked = s => Object.entries(S.SHIPS).filter(([, v]) => S.unlockedAt(s, v.unlock)).map(([k]) => k);
  function connectTowns(s) {
    const ours = new Set(s.terms.filter(t => !t.owner && t.type === 'paxterm').flatMap(t => S.catchment(s, t).towns.map(x => x.id)));
    const towns = s.towns.filter(t => S.owns(s, t.x, t.y)).sort((a, b) => b.pop - a.pop);
    const ships = unlocked(s).filter(k => S.SHIPS[k].kind === 'pax');
    for (const a of towns) for (const b of towns) {
      if (a === b || (ours.has(a.id) && ours.has(b.id))) continue;
      const dd = Math.hypot(a.x - b.x, a.y - b.y); if (dd < 8 || dd > 55) continue;
      for (const k of ships) { const d = S.SHIPS[k].draft;
        const ta = buildNear(s, a, 'paxterm', d); if (!ta) continue;
        const tb = buildNear(s, b, 'paxterm', d, ta.berth); if (!tb) { S.demolish(s, ta.id); continue; }
        if (!yardFor(s, ta, d)) { S.demolish(s, ta.id); S.demolish(s, tb.id); continue; }
        const r = S.createRoute(s, [ta.id, tb.id], k); if (!r.ok) { S.demolish(s, ta.id); S.demolish(s, tb.id); continue; }
        S.buyShip(s, r.route.id); log.push(`month ${s.month}: ferry ${a.name}-${b.name} (${k})`); return true; }
    }
    return false;
  }
  function connectCargo(s) {
    const ships = unlocked(s).filter(k => S.SHIPS[k].kind !== 'pax');
    const prods = s.inds.filter(o => S.IND[o.type].makes && S.owns(s, o.x, o.y) && !s.terms.some(t => !t.owner && t.type === 'cargoterm' && S.catchment(s, t).inds.includes(o)));
    for (const o of prods.sort(() => rnd() - 0.5)) {
      const c = S.IND[o.type].makes;
      const buyers = [...s.inds.filter(q => S.IND[q.type].accepts && S.IND[q.type].accepts.includes(c)), ...(S.TOWN_CARGO.includes(c) ? s.towns : [])].filter(q => S.owns(s, q.x, q.y)).sort((q1, q2) => Math.hypot(q1.x - o.x, q1.y - o.y) - Math.hypot(q2.x - o.x, q2.y - o.y));
      for (const q of buyers.slice(0, 3)) for (const k of ships.filter(k => S.SHIPS[k].carries.includes(c))) { const d = S.SHIPS[k].draft;
        const ta = buildNear(s, o, 'cargoterm', d); if (!ta) continue;
        const tb = buildNear(s, q, 'cargoterm', d, ta.berth); if (!tb) { S.demolish(s, ta.id); continue; }
        if (!yardFor(s, ta, d)) { S.demolish(s, ta.id); S.demolish(s, tb.id); continue; }
        const r = S.createRoute(s, [ta.id, tb.id], k); if (!r.ok) { S.demolish(s, ta.id); S.demolish(s, tb.id); continue; }
        S.buyShip(s, r.route.id); log.push(`month ${s.month}: ${c} ${o.name || o.type} -> ${q.name} (${k})`); return true; }
    }
    return false;
  }
  function firstSteps(s) {
    const g = s.suggest; if (!g) return;
    const a = S.build(s, 'paxterm', g.ax, g.ay).term, b = S.build(s, 'paxterm', g.bx, g.by).term; S.build(s, 'depot', g.yx, g.yy);
    if (a && b) { const r = S.createRoute(s, [a.id, b.id], g.ship); if (r.ok) S.buyShip(s, r.route.id); }
    const c = g.cargo; if (!c) return;
    const ca = S.build(s, 'cargoterm', c.ax, c.ay).term, cb = S.build(s, 'cargoterm', c.bx, c.by).term; if (c.yx != null) S.build(s, 'depot', c.yx, c.yy);
    if (ca && cb) { const r = S.createRoute(s, [ca.id, cb.id], c.ship); if (r.ok) S.buyShip(s, r.route.id); }
  }
  function monthly(s) {
    const acts = [];
    const money = () => s.money;
    if (money() > 160000 && rnd() < 0.6) acts.push(connectTowns(s) ? 'ferry' : 'no ferry');
    if (money() > 180000 && rnd() < 0.6) acts.push(connectCargo(s) ? 'cargo' : 'no cargo');
    // more ships on routes that make money
    for (const r of s.routes) { const sh = s.ships.filter(x => x.route === r.id); if (r.lastIncome > r.lastCost * 1.4 && sh.length < 6 && money() > S.SHIPS[r.shipType].price * 2.5) { if (S.buyShip(s, r.route ? r.route.id : r.id).ok) acts.push('ship+'); } }
    // land, when rich
    if (s.regions && money() > S.landPrice(s) * 1.6) { const can = S.REGION_GRID.filter(id => S.regionInfo(s, id).canBuy); if (can.length) { const id = pick(can); const r = S.buyRegion(s, id); acts.push('land ' + id + ':' + r.ok); } }
    // a bit of everything else, now and then
    if (rnd() < 0.15 && s.terms.length) { const t = pick(s.terms.filter(t => !t.owner && !t.builtin)); if (t) { const b = S.berthFor(s, t.x, t.y); const x = b % S.N, y = (b / S.N) | 0; const r = S.dredge(s, [[x + 1, y], [x + 2, y]], 2); acts.push('dredge:' + r.ok); } }
    if (rnd() < 0.1) { const x = 2 + Math.floor(rnd() * (S.N - 4)), y = 2 + Math.floor(rnd() * (S.N - 4)); const r = S.fill(s, [[x, y], [x + 1, y]]); acts.push('fill:' + (r.ok ? 'ok' : r.msg.slice(0, 30))); }
    // timetable and pilot are route options; a full-load wait is a per-stop order. Record what the game said.
    if (rnd() < 0.08 && s.routes.length) {
      const r = pick(s.routes);
      if (rnd() < 0.5) { const k = pick(['timetable', 'pilot']), res = S.setRouteOption(s, r.id, k, rnd() < 0.5); acts.push('option ' + k + ':' + (res.ok ? 'ok' : res.msg)); }
      else { const si = Math.floor(rnd() * r.stops.length), res = S.setOrder(s, r.id, si, { full: rnd() < 0.5, maxWait: 5 + Math.floor(rnd() * 20) }); acts.push('order full:' + (res.ok ? 'ok' : res.msg)); }
    }
    if (rnd() < 0.05) { S.setFareLevel(s, pick([0, 1, 2])); acts.push('fare'); }
    if (rnd() < 0.05 && S.setDockFee) { S.setDockFee(s, pick([0, 1, 2])); acts.push('fee'); }
    if (rnd() < 0.04) { const t = s.terms.find(t => !t.owner && !t.builtin && !s.routes.some(r => r.stops.includes(t.id)) && t.type !== 'depot'); if (t) acts.push('demolish idle:' + S.demolish(s, t.id).ok); }
    if (rnd() < 0.03 && s.routes.length > 2) { const r = s.routes.slice().sort((a, b) => (a.lastIncome - a.lastCost) - (b.lastIncome - b.lastCost))[0]; if (r.lastIncome < r.lastCost) { const sh = s.ships.find(x => x.route === r.id); if (sh && S.sellShip) acts.push('sell:' + S.sellShip(s, sh.id).ok); } }
    if (rnd() < 0.02 && s.routes.length > 3 && S.deleteRoute) { const r = s.routes.slice().sort((a, b) => (a.lastIncome - a.lastCost) - (b.lastIncome - b.lastCost))[0]; acts.push('delete route:' + (S.deleteRoute(s, r.id) || {}).ok); }
    const rap = rnd() < 0.05 && s.rapid ? [...s.rapid.keys()].filter(i => s.rapid[i] === 1) : [];
    if (rap.length) { const i = pick(rap); const r = S.buildLock(s, i % S.N, (i / S.N) | 0); acts.push('lock:' + r.ok); }
    return acts;
  }
  function audit() {
    const s = st(), bad = [], ships = [...s.ships, ...(s.rivalShips || [])], allRoutes = [...s.routes, ...s.rivals.flatMap(r => r.routes)];
    if (!Number.isFinite(s.money)) bad.push('money ' + s.money);
    for (const [k, v] of Object.entries(s.month0 || {})) if (typeof v === 'number' && !Number.isFinite(v)) bad.push('ledger ' + k + ' ' + v);
    for (const sh of ships) {
      if (!Number.isFinite(sh.x) || !Number.isFinite(sh.y)) { bad.push('ship position not a number: ' + sh.name); continue; }
      const tx = Math.floor(sh.x), ty = Math.floor(sh.y);
      if (!S.inMap(tx, ty)) bad.push('ship off the map: ' + sh.name);
      else if (sh.state === 'sail' && s.depth[S.idx(tx, ty)] < -0.4) bad.push(`ship sailing on land: ${sh.name} (${sh.state}) at ${tx},${ty} depth ${s.depth[S.idx(tx, ty)].toFixed(2)}`);
      if (sh.route != null && !allRoutes.some(r => r.id === sh.route)) bad.push('ship on a missing route: ' + sh.name);
      if (sh.cargo && sh.cargo.some(c => !Number.isFinite(c.amt != null ? c.amt : c.n))) bad.push('cargo amount not a number on ' + sh.name);
    }
    for (const t of s.terms) {
      if (!t.builtin && t.berth >= 0 && s.depth[t.berth] <= 0.2) bad.push('dry berth at ' + t.name);
      for (const id of (t.docked || [])) if (!ships.some(x => x.id === id)) bad.push('ghost ship docked at ' + t.name);
      for (const id of (t.queue || [])) if (!ships.some(x => x.id === id)) bad.push('ghost ship queued at ' + t.name);
    }
    for (const r of allRoutes) for (const id of r.stops) if (!s.terms.some(t => t.id === id)) bad.push('route stop missing on ' + r.name);
    for (const t of s.towns) if (!Number.isFinite(t.pop) || t.pop < 0) bad.push('town population ' + t.name + ' ' + t.pop);
    const txt = document.body.innerText, m = txt.match(/.{0,50}(\bNaN\b|undefined|\[object Object\]|Infinity|null\b).{0,50}/);
    if (m) bad.push('screen text: ' + m[0].replace(/\n/g, ' | '));
    const c = document.querySelector('#crash'); if (c && !c.hidden) bad.push('crash screen: ' + c.innerText.slice(0, 200));
    return bad;
  }
  function poke() {   // open a panel, an overlay or an inspector pick, as a curious player would
    const s = st(), what = rnd();
    if (what < 0.45) W.openPanel(pick(['routes', 'fleet', 'finance', 'board', 'chains', 'land', 'menu', null]));
    else if (what < 0.6) { const el = document.querySelector('#ovl'); const opts = el ? [...el.options].map(o => o.value) : []; if (opts.length) W.setOverlay(pick(opts)); }
    else { const all = [...s.towns.map(o => ({ x: o.x, y: o.y })), ...s.inds.map(o => ({ x: o.x, y: o.y })), ...s.terms.map(o => ({ x: o.x, y: o.y })), ...s.ships.map(sh => ({ ship: sh.id }))];
      const sel = pick(all); if (sel) { W.select(sel.ship ? { ship: sel.ship } : sel); } }
  }
  window.__ap = { log, firstSteps, monthly, audit, poke, connectTowns, connectCargo, site, buildNear, yardFor, rnd, pick };
};
// run a company for some months with the real frame loop drawing between months
export async function campaign(p, months, opts = {}) {
  const problems = [];
  for (let m = 0; m < months; m++) {
    const acts = await p.evaluate(({ style }) => { const W = window.wakeline, S = W.Sim, s = W.state; const acts = window.__ap.monthly(s, style);
      for (let k = 0; k < S.TPD * S.DPM; k++) S.tick(s); window.__ap.poke(); return acts; }, { style: opts.style });
    await frames(p, 3);
    const bad = await p.evaluate(() => window.__ap.audit());
    for (const b of bad) if (!problems.some(x => x.msg === b)) problems.push({ month: m, msg: b, acts: acts.join(' ') });
    if (opts.every && m % opts.every === 0) opts.onMonth && await opts.onMonth(m);
  }
  return problems;
}
export async function summary(p) {
  return p.evaluate(() => { const s = window.wakeline.state; return { date: window.wakeline.Sim.dateStr(s), money: Math.round(s.money), value: Math.round(window.wakeline.Sim.companyValue(s)), routes: s.routes.length, ships: s.ships.length, rivals: s.rivals.length, rivalShips: (s.rivalShips || []).length, delivered: s.delivered, milestone: s.milestone, regions: s.regions ? s.regions.owned.join(',') : 'open', pressure: s.pressure }; });
}

// The end of a play session: anything left wrong (an audit problem, a page error, an unfinished step) fails the
// process, so a script or CI that runs it sees the failure rather than a log line.
export function verdict(failures) {
  const list = failures.filter(Boolean);
  if (list.length) { console.log('FAILED: ' + list.join('; ')); process.exitCode = 1; } else console.log('PASSED');
}
