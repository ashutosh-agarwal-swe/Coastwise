// Session 1: a growing company on a regions world, ten years, with the frame loop and panels between months
import { open, campaign, summary, frames, shot, verdict } from './lib.mjs';
const seed = +(process.argv[2] || 8), months = +(process.argv[3] || 120);
const { b, p, errs } = await open();
await p.evaluate(sd => { const W = window.wakeline, s = W.Sim.create(sd); W.start(s); document.querySelector('#modal').hidden = true; W.ui.modal = null; window.__ap.firstSteps(s); document.querySelector('#speed [data-v="p"]').click(); }, seed);
await frames(p, 3);
const t0 = Date.now();
const problems = await campaign(p, months, { every: 24, onMonth: async m => { await p.screenshot({ path: shot(`s1-${seed}-m${m}.png`) }); console.log('month', m, JSON.stringify(await summary(p))); } });
console.log('final', JSON.stringify(await summary(p)), ((Date.now() - t0) / 1000).toFixed(0) + 's');
console.log('save size', await p.evaluate(async () => { const W = window.wakeline, j = W.Sim.serialize(W.state), c = await W.makeCode(); return (j.length / 1024).toFixed(0) + ' KB JSON, ' + (c.length / 1024).toFixed(0) + ' KB code'; }));
console.log('autopilot log (last 12):', (await p.evaluate(() => window.__ap.log.slice(-12))).join(' / '));
console.log('PROBLEMS', problems.length); for (const x of problems.slice(0, 30)) console.log(' -', 'm' + x.month, x.msg, '<<', x.acts);
console.log('PAGE ERRORS', errs.length); for (const e of [...new Set(errs)].slice(0, 10)) console.log(' -', e.slice(0, 600));
verdict([problems.length && problems.length + ' problems', errs.length && errs.length + ' page errors']);
await b.close();
