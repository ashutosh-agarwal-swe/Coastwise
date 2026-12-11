// Session 5: every mode for two years: open sea, sandbox, and each scenario
import { open, campaign, summary, frames, shot, verdict } from './lib.mjs';
const { b, p, errs } = await open();
const modes = await p.evaluate(() => [{ open: true }, { sandbox: true }, ...Object.keys(window.wakeline.Sim.SCENARIOS).map(k => ({ scenario: k }))]);
const allProbs = [];
for (const m of modes) {
  await p.evaluate(m => { const W = window.wakeline, seed = m.scenario ? W.Sim.SCENARIOS[m.scenario].seed : 11; const s = W.Sim.create(seed, m); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; window.__ap.firstSteps(s); document.querySelector('#speed [data-v="p"]').click(); }, m);
  await frames(p, 3);
  const probs = await campaign(p, 24); allProbs.push(...probs);
  const sc = await p.evaluate(() => { const s = window.wakeline.state; return s.scenario ? JSON.stringify(window.wakeline.Sim.scenarioStatus(s)) : ''; });
  const modal = await p.evaluate(() => { const md = document.querySelector('#modal'); return md && !md.hidden ? md.innerText.slice(0, 160).replace(/\n/g, ' | ') : ''; });
  console.log(JSON.stringify(m), JSON.stringify(await summary(p)), sc, modal ? 'MODAL: ' + modal : '', probs.length ? 'PROBLEMS ' + probs.map(x => x.msg).join(' ; ') : '');
  await p.screenshot({ path: shot('s5-' + (m.scenario || Object.keys(m)[0]) + '.png') });
  await p.evaluate(() => { const md = document.querySelector('#modal'); if (md) md.hidden = true; window.wakeline.ui.modal = null; });
}
console.log('PAGE ERRORS', errs.length); for (const e of [...new Set(errs)].slice(0, 8)) console.log(' -', e.slice(0, 400));
verdict([allProbs.length && allProbs.length + ' problems', errs.length && errs.length + ' page errors']);
await b.close();
