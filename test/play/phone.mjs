// Session 6: a phone. Welcome screen, First steps, tapping Build and the map, panels, all at 390 x 844 with touch.
import { open, frames, shot, verdict } from './lib.mjs';
const { b, p, errs } = await open({ width: 390, height: 844 }, { touch: true, mobile: true, dpr: 2 });
await frames(p, 3);
await p.screenshot({ path: shot('s6-welcome.png') });
const boxes = async () => p.evaluate(() => Object.fromEntries(['#top', '#dock', '#guide', '#panel', '#toasts', '#tray', '#trayinfo', '#modal .card, #modal > div', '#status'].map(sel => { const e = document.querySelector(sel); if (!e || e.hidden || !e.offsetParent && getComputedStyle(e).position !== 'fixed') return [sel, null]; const r = e.getBoundingClientRect(); return [sel, r.width ? [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] : null]; })));
console.log('welcome', JSON.stringify(await boxes()));
// close the welcome with "Set sail" (#wc), the normal company: never "Sandbox instead", which has no First steps
const wb = await p.$$eval('#modal button', bs => bs.map(b => b.id + ':' + b.textContent.trim()));
console.log('welcome buttons', wb.join(', '));
const problems = [];
await p.tap('#modal #wc').catch(e => problems.push('could not tap Set sail: ' + e.message.split('\n')[0])); await frames(p, 3);
const game = await p.evaluate(() => ({ seed: window.wakeline.state.seed, sandbox: !!window.wakeline.state.sandbox }));
console.log('company', JSON.stringify(game));
if (game.sandbox) problems.push('the welcome started a sandbox instead of a normal company');
await p.screenshot({ path: shot('s6-start.png') });
console.log('playing', JSON.stringify(await boxes()));
// overlaps between the fixed parts of the screen
const ov = (a, c) => a && c && a[0] < c[2] && c[0] < a[2] && a[1] < c[3] && c[1] < a[3];
const bx = await boxes(); const names = Object.keys(bx).filter(k => bx[k]);
for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (ov(bx[names[i]], bx[names[j]])) console.log('  overlap:', names[i], names[j]);
// Show me on the First steps card, then a card, then a tap on the marked shore
const sm = p.locator('#guide button[data-cat]'); if (await sm.count()) { await sm.tap(); await frames(p, 3); }
await p.screenshot({ path: shot('s6-showme.png') });
console.log('after Show me', JSON.stringify(await boxes()));
const card = p.locator('#tray .tc', { hasText: 'Passenger terminal' }).first();
if (await card.count()) { await card.tap(); await frames(p, 2); }
const m = await p.evaluate(() => { const s = window.wakeline.state, n = window.wakeline.Sim.guideNext(s); return n.at(s)[0]; });
const q = await p.evaluate(([x, y]) => { const R = window.wakeline.R; const v = R.project(x + 0.5, Math.max(0, R.hAt(x + 0.5, y + 0.5)), y + 0.5); const e = document.elementFromPoint(v.x, v.y); return [v.x, v.y, e.tagName + '#' + e.id]; }, m);
console.log('marked shore on screen at', q);
// the point must pick the marked tile, on the map itself
const picked = await p.evaluate(([x, y]) => { const W = window.wakeline, t = W.R.pick(W.state, x, y); return t ? [t.x, t.y] : null; }, q);
if (!picked || picked[0] !== m[0] || picked[1] !== m[1] || !/CANVAS#gl/.test(q[2])) problems.push(`the tap point ${q.slice(0, 2).map(Math.round)} picks ${picked} on ${q[2]}, not the marked shore ${m}`);
const st0 = await p.evaluate(() => ({ money: window.wakeline.state.money, terms: window.wakeline.state.terms.filter(t => !t.owner && !t.builtin).length }));
await p.touchscreen.tap(q[0], q[1]); await frames(p, 4);   // the first tap shows the cost and spends nothing
const st1 = await p.evaluate(() => ({ money: window.wakeline.state.money, terms: window.wakeline.state.terms.filter(t => !t.owner && !t.builtin).length, status: document.querySelector('#status').textContent }));
console.log('after the first tap:', st1.status);
if (st1.terms !== st0.terms || st1.money < st0.money - 1) problems.push('the first tap built or spent: ' + JSON.stringify([st0, st1]));
await p.touchscreen.tap(q[0], q[1]); await frames(p, 4);   // the second builds
const st2 = await p.evaluate(([x, y]) => ({ terms: window.wakeline.state.terms.filter(t => !t.owner && !t.builtin).length, there: window.wakeline.state.terms.filter(t => !t.owner && !t.builtin && t.x === x && t.y === y).length, toast: [...document.querySelectorAll('#toasts > *')].map(e => e.innerText).join(' / ') }), m);
console.log('after the second tap', JSON.stringify(st2));
if (st2.terms !== st0.terms + 1 || st2.there !== 1) problems.push(`the second tap should build exactly one terminal on the marked shore ${m} (seed ${game.seed}): ` + JSON.stringify(st2));
await p.screenshot({ path: shot('s6-built.png') });
for (const pn of ['routes', 'finance', 'land', 'menu']) { await p.evaluate(pn => window.wakeline.openPanel(pn), pn); await frames(p, 2); await p.screenshot({ path: shot('s6-panel-' + pn + '.png') }); }
console.log('panel open', JSON.stringify(await boxes()));
const audit = await p.evaluate(() => window.__ap.audit()); console.log('audit', JSON.stringify(audit));
console.log('PAGE ERRORS', errs.length); for (const e of [...new Set(errs)].slice(0, 8)) console.log(' -', e.slice(0, 400));
verdict([...problems, audit.length && audit.length + ' audit problems', errs.length && errs.length + ' page errors']);
await b.close();
