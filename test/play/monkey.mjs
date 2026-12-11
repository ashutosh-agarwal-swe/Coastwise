// Session 7: a monkey. Random buttons, selects, keys, wheel, map clicks and drags with whatever tool is chosen.
// node test/play/monkey.mjs [map seed] [actions] [action seed]: the action seed (the map seed if not given) decides
// the sequence of actions, so a failing run can be repeated exactly. Both seeds are printed.
import { open, frames, shot, verdict } from './lib.mjs';
const seed = +(process.argv[2] || 3), N = +(process.argv[3] || 300), actSeed = +(process.argv[4] || seed);
console.log('map seed', seed, '· action seed', actSeed, '·', N, 'actions');
const { b, p, errs } = await open();
await p.evaluate(sd => { const W = window.wakeline, s = W.Sim.create(sd, { sandbox: true }); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; window.__ap.firstSteps(s);
  for (let k = 0; k < 6; k++) window.__ap.monthly(s); for (let k = 0; k < W.Sim.TPD * W.Sim.DPM * 3; k++) W.Sim.tick(s); }, seed);
await frames(p, 3);
let r = actSeed >>> 0; const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296), pick = a => a[Math.floor(rnd() * a.length)];
const problems = [], hist = [];
// Panels redraw themselves a few times a second, replacing their buttons, so the monkey clicks where a button is on
// screen with the mouse, as a player does, rather than waiting for one element to hold still. A control that has
// gone before it can be measured or chosen is an expected miss: counted, not a failure, unless most actions miss.
// Anything else an action throws is a failure.
let missed = 0, tried = 0;
const unexpected = (i, what, e) => problems.push({ i, msg: 'ACTION ERROR ' + what + ': ' + String(e && e.message || e).split('\n')[0].slice(0, 300), recent: hist.slice(-5).join(' > ') });
const SKIP = /Reload|Download|Save file|Load file|Copy|Paste|Export|Report|Send/i;
for (let i = 0; i < N; i++) {
  const kind = rnd(); let did = '';
  try {
    if (kind < 0.42) {
      await p.$$eval('[data-monkey]', els => els.forEach(e => delete e.dataset.monkey));
      const btns = await p.$$eval('button:not([disabled]), .tc, [role=button]', els => els.filter(e => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 2 && r.height > 2 && st.visibility !== 'hidden' && !e.closest('[hidden]'); }).map(e => (e.innerText || e.title || e.id || e.className).trim().slice(0, 40)));
      const ok = btns.map((t, k) => [t, k]).filter(([t]) => !SKIP.test(t));
      if (ok.length) {
        const [t] = pick(ok); did = 'button "' + t.replace(/\n/g, ' ') + '"'; tried++;
        // find it again by its label just before the click, and click the middle of where it is drawn
        const at = await p.evaluate(t => { const e = [...document.querySelectorAll('button:not([disabled]), .tc, [role=button]')].find(e => (e.innerText || e.title || e.id || e.className).trim().slice(0, 40) === t && !e.closest('[hidden]'));
          if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight ? [r.left + r.width / 2, r.top + r.height / 2] : null; }, t);
        if (at) await p.mouse.click(at[0], at[1]); else { missed++; did += ' (gone before the click)'; }
      }
    } else if (kind < 0.5) {
      await p.$$eval('[data-monkeys]', els => els.forEach(e => delete e.dataset.monkeys));
      const sels = await p.$$eval('select', els => els.filter(e => e.offsetParent).map((e, k) => { e.dataset.monkeys = String(k); return [k, [...e.options].map(o => o.value)]; }));
      if (sels.length) {
        const [k, opts] = pick(sels); const v = pick(opts); did = 'select ' + v; tried++;
        // the select at that place in the page now (a redraw replaces it): choose the value as a player would
        const done = await p.evaluate(([k, v]) => { const e = [...document.querySelectorAll('select')].filter(e => e.offsetParent)[k]; if (!e || ![...e.options].some(o => o.value === v)) return false;
          e.focus(); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.blur(); return true; }, [k, v]);
        if (!done) { missed++; did += ' (gone before the choice)'; }
      }
    } else if (kind < 0.75) {
      const x = 80 + rnd() * 1200, y = 160 + rnd() * 520; did = `map click ${x | 0},${y | 0} tool ${await p.evaluate(() => window.wakeline.ui.tool.kind)}`;
      if (rnd() < 0.3) { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 60 * (rnd() - 0.5), y + 60 * (rnd() - 0.5), { steps: 3 }); await p.mouse.up(); did += ' (drag)'; }
      else await p.mouse.click(x, y);
    } else if (kind < 0.85) { const k = pick(['Escape', 'b', 'B', 'w', 'a', 's', 'd', ' ', '1', '2', '3', 'Delete', 'Enter', 'F3', 'q', 'e', 'r']); did = 'key ' + k; await p.keyboard.press(k); }
    else if (kind < 0.9) { did = 'wheel'; await p.mouse.move(683, 400); await p.mouse.wheel(0, (rnd() - 0.5) * 900); }
    else { did = 'time'; await p.evaluate(() => { const W = window.wakeline; for (let k = 0; k < W.Sim.TPD * 5; k++) W.Sim.tick(W.state); }); }
  } catch (e) { did += ' THREW ' + e.message.split('\n')[0]; unexpected(i, did, e); }
  hist.push(did); await frames(p, 1);
  if (i % 10 === 9 || errs.length) {
    const bad = await p.evaluate(() => window.__ap ? window.__ap.audit() : ['autopilot gone (page reloaded?)']);
    for (const x of bad) if (!problems.some(q => q.msg === x)) problems.push({ i, msg: x, recent: hist.slice(-5).join(' > ') });
    if (errs.length) { for (const e of errs.splice(0)) problems.push({ i, msg: 'PAGE ERROR ' + e.slice(0, 400), recent: hist.slice(-6).join(' > ') }); }
  }
}
await p.screenshot({ path: shot('s7-' + seed + '.png') });
console.log('did', N, 'actions; last ones:', hist.slice(-6).join(' > '));
console.log(`clicks and choices: ${tried}, of which ${missed} found the control gone`);
console.log('PROBLEMS', problems.length); for (const x of problems.slice(0, 25)) console.log(' - #' + x.i, x.msg, '\n     after:', x.recent);
verdict([problems.length && problems.length + ' problems (page and action errors included)', errs.length && errs.length + ' page errors',
  tried >= 20 && missed > tried / 2 && `${missed} of ${tried} clicks and choices missed their control: the session did not exercise the interface`]);
await b.close();
