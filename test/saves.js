// Save compatibility: every fixture in test/fixtures was written by an earlier version of the game.
// Each must load, migrate to the current format, run two months and survive another save and load.
// When the save format changes, add a fixture made by the old version before bumping SAVE_VERSION.
const check = require('./lib/check.cjs');
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const Sim = require('../sim.js'), Big = Sim.sized(220);
const dir = path.join(__dirname, 'fixtures');
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json.gz')).sort()) {
  const json = zlib.gunzipSync(fs.readFileSync(path.join(dir, f))).toString();
  const raw = JSON.parse(json);
  // a save from a bigger world opens in the 220 × 220 world the browser runs; the rest open at their own size
  const W = (raw.N || 100) > 100 ? Big : Sim;
  let s;
  try { s = W.deserialize(json); } catch (e) { check(false, f + ' loads: ' + e.message); continue; }
  check(s.version === Sim.SAVE_VERSION, f + ' (format ' + (raw.version || 1) + ') migrates to format ' + Sim.SAVE_VERSION);
  check(s.ships.length === raw.ships.length && s.routes.length === raw.routes.length, f + ' keeps ' + raw.ships.length + ' ships on ' + raw.routes.length + ' routes');
  const d0 = s.delivered;
  for (let k = 0; k < W.TPD * W.DPM * 2; k++) W.tick(s);
  check(Number.isFinite(s.money) && s.delivered > d0, f + ' keeps delivering for two months (+' + (s.delivered - d0) + ')');
  const again = W.deserialize(W.serialize(s));
  check(again.ships.length === s.ships.length && again.version === Sim.SAVE_VERSION, f + ' saves and loads again');
}
const newer = JSON.stringify({ game: 'wakeline', version: Sim.SAVE_VERSION + 1 });
let err = null; try { Sim.deserialize(newer); } catch (e) { err = e; }
check(err && err.newer === true, 'a save from a newer version is refused with a clear message');
for (const bad of ['', 'hello', '{}', '{"game":"other"}']) {
  err = null; try { Sim.deserialize(bad); } catch (e) { err = e; }
  check(err && /Not a Coastwise save/.test(err.message), 'rejects ' + JSON.stringify(bad));
}
// a company with its cargo terminals built but no cargo route yet: loading it ran a First steps check before the
// save's catchment cache existed, and threw
{
  const s = Sim.create(3), g = s.suggest.cargo; s.money = 1e6;
  Sim.build(s, 'depot', s.suggest.yx, s.suggest.yy); if (g.yx != null) Sim.build(s, 'depot', g.yx, g.yy);   // a yard its ship can sail from (step 6 needs one)
  Sim.build(s, 'cargoterm', g.ax, g.ay); Sim.build(s, 'cargoterm', g.bx, g.by);
  s.guide.off = false; if (!s.guide.done.includes('cterms')) s.guide.done.push('cterms'); s.guide.done = s.guide.done.filter(id => id !== 'cargo');
  let back = null, err = null; try { back = Sim.deserialize(Sim.serialize(s)); } catch (e) { err = e; }
  check(back && !err && back.guide.done.includes('cterms'), 'a company with cargo terminals and no cargo route yet loads' + (err ? ': ' + err.message : ''));
}
