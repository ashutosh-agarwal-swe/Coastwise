// Coastwise: input, tools, panels, labels and the game loop.
// The game was first called Wakeline: browser storage keys (wakeline-*), the save marker and a few internal names
// keep that name, so saves and settings from before the rename still load.
(function () {
'use strict';
const Sim = window.Sim, { N, SHIPS, BUILD, CARGO, IND, NEED, DEPTH_CLASS } = Sim;
const hex = window.WakelineHex;
const $ = q => document.querySelector(q);
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString();
const pct = v => Math.round(v * 100) + '%';
const FLEET_PAGE = 60;   // ships listed in the Fleet panel before Show all
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const SAVE_KEY = 'wakeline-save-v2';
// 'regions' (start on the home coast and buy land around it) or 'open' (the whole 220 × 220 sea from the start);
// someone who picked the large map before regions existed keeps an open sea
function mapMode() { try { return localStorage.getItem('wakeline-map') || (localStorage.getItem('wakeline-size') === '160' ? 'open' : 'regions'); } catch (e) { return 'regions'; } }
// the kind of coast the last new sea was drawn with, for the next one
function coastPick() { try { const c = localStorage.getItem('wakeline-coast'); return Sim.COASTS[c] ? c : 'classic'; } catch (e) { return 'classic'; } }
// silt and erosion: on unless the player turned them off for their last new company
function coastalPick() { try { const v = JSON.parse(localStorage.getItem('wakeline-coastal') || '{}'); return { silt: v.silt !== false, erosion: v.erosion !== false }; } catch (e) { return { silt: true, erosion: true }; } }
const newOpts = extra => Object.assign({ open: mapMode() === 'open', coast: coastPick(), ...coastalPick() }, extra);
const DRAFT_NAME = ['', 'small craft', 'coastal ships', 'big ships'];

let s, R;
const ui = { tool: { kind: 'inspect' }, cat: null, speed: 1, paused: false, drag: null, hover: null, sel: null, panel: null, route: null, follow: null,
  keys: new Set(), acc: 0, last: performance.now(), lastDay: -1, toastMap: new Map(), labels: new Map() };

// ---------------------------------------------------------------- tools
// what each ship is for, in a player's terms; the numbers come from SHIPS
const SHIP_USE = {
  riverferry: 'Small and cheap to run. Goes up rivers and into shallows. Suits towns close together, or a town up a river.',
  barge: 'Slow, small and cheap to run. Goes up rivers and into shallows. Suits a mine, forest or farm on a river or lake. It cannot carry oil or fuel.',
  coastferry: 'The usual first passenger ship. Carries four times a river ferry but needs open water. Suits towns 10 to 40 tiles apart along the coast.',
  coaster: 'The all-round cargo ship of the coast: it carries every cargo except passengers, including oil and fuel. It feeds mines, forests and farms into the factory, steel mill and refinery, and takes goods, food and fuel to towns.',
  tanker: 'Oil and fuel in bulk: oil rigs to the refinery, then fuel to towns. Needs water 5.0 deep all the way, including at the berth at each end and at its shipyard: a berth already in deep water, or one given a deep-water upgrade.',
  liner: 'Passengers in bulk between big towns far apart. Needs deep water, including at its berths (naturally deep, or upgraded).',
  container: 'Goods, food, timber and steel in bulk on long runs. It cannot carry ore, oil or fuel. Needs deep water, including at its berths (naturally deep, or upgraded).',
  hydrofoil: 'Twice the speed of a coastal ferry, so passengers on long runs arrive before they lose value. Needs open water.',
  ctanker: 'A tanker for coastal water: oil from the rigs to the refinery and fuel to towns, without deep-water berths.',
  pusher: 'A pushed train of barges: two and a half times a river barge, as cheap to run per tonne, and still fits rivers. Slow. Suits bulk from a quarry, mine or forest up a river. It cannot carry oil, fuel or fish.',
  reefer: 'A fast refrigerated ship for fish and food. Fish loses value after 6 days, so speed pays: fisheries to the cannery, canneries and farms to towns.',
  nightferry: 'A big coastal ferry with cabins: more than twice the seats of a coastal ferry, for busy routes between large towns.',
  bulk: 'Ore, stone, timber, cement and steel in bulk on long deep-water runs. Cheaper per tonne than anything else, but needs deep water, including at its berths (naturally deep, or upgraded).',
  ultra: 'The biggest ship on the coast: goods, food, lumber, cement, steel and fish between large ports. Needs deep water, including at its berths (naturally deep, or upgraded), and full holds to pay.',
  icebarge: 'A river barge with an ice-strengthened hull: it keeps sailing through the winter ice that holds other ships. Smaller and dearer to run than a barge, so it pays most on routes the ice would close.',
  hovercraft: 'Rides on a cushion of air over mud flats, shallows and ice at any tide, so it never waits for the tide or the thaw, and it is fast. Few seats for its price. Suits a delta, a reef lagoon or a frozen river.',
};
const cargoList = cs => { const n = cs.map(c => CARGO[c].name.toLowerCase()); return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0]; };
function shipDesc(k) {
  const S = SHIPS[k], days = 10 / (S.speed * Sim.TPD);
  return `${S.kind === 'pax' ? `Passengers only, ${S.cap} seats` : `Carries ${cargoList(S.carries)}; ${S.cap} units`}. Needs water ${Sim.NEED[S.draft].toFixed(1)} deep${S.draft > 1 ? ` (${(Sim.NEED[S.draft] - Sim.TIDE_MAX).toFixed(1)} at high tide)` : ''}. ` +
    `About ${days.toFixed(1)} days per 10 tiles. Runs ${money(Math.round(S.run * Sim.runMult(s)))} a month${Sim.runMult(s) < 1 ? ' during the start-up discount' : ''}. ${SHIP_USE[k]}`;
}
const CATS = [
  { id: 'build', label: 'Build', tools: [
    { kind: 'build', arg: 'paxterm', name: 'Passenger terminal', sub: () => '$15,000 · $250/mo · reaches towns within 4 tiles',
      desc: () => 'Passengers board and land here. It reaches towns within 4 tiles, more for big towns. Build it on the shore with water at least 0.6 deep within two tiles: the white tile is the berth, and its depth decides which ships can call. One per town is enough; add berths later if ships queue.' },
    { kind: 'build', arg: 'cargoterm', name: 'Cargo terminal', sub: () => '$20,000 · $350/mo · reaches industry within 5 tiles',
      desc: () => 'Collects what industries within 5 tiles make, and delivers what they and nearby towns take. A cargo route needs two: one by a mine, forest, farm or plant that makes something, and one by a place that takes it. Towns take goods, food and fuel here, not passengers.' },
    { kind: 'build', arg: 'depot', name: 'Shipyard', sub: () => '$10,000 · $100/mo · new ships set out from here',
      desc: () => 'Where you buy ships. A new ship sails from the nearest shipyard whose water it can reach, so build one on the same water as your routes, with a berth deep enough for the ships you buy. It is not a stop on a route.' },
    { kind: 'lock', arg: 0, name: 'Lock', sub: () => `${money(Sim.LOCK.cost)} · ${money(Sim.LOCK.upkeep)}/mo · opens rapids to small craft and coastal ships`,
      desc: () => `Rapids (white water on a river) block every ship. A lock on the middle of the rapids lets small craft and coastal ships through, one at a time, about ${Math.round(Sim.LOCK.ticks / Sim.TPD * 24)} hours each. Big ships still cannot pass. Use it to reach a lake, factory or forest up the river.` },
  ] },
  { id: 'dredge', label: 'Dredge', tools: [
    { kind: 'dredge', arg: 2, name: 'Dredge to open water', sub: () => '$2,500 a tile · deepens to 2.6 for coastal ships', lock: () => Sim.DREDGE[2].unlock,
      desc: () => 'Drag a rectangle over water to deepen it to 2.6, deep enough for coastal ferries and feeder ships. Use it to cut a short channel through shallows or a river mouth, or to deepen the water by a terminal. Only water shallower than 2.6 is charged. A long channel is expensive: check the cost shown while you drag.' },
    { kind: 'dredge', arg: 3, name: 'Dredge to deep water', sub: () => '$9,000 a tile · deepens to 5.6 for big ships', lock: () => Sim.DREDGE[3].unlock,
      desc: () => 'Deepens water to 5.6 for tankers, cruise ships and container ships. Big ships also need deep water at their berths: build where the water is already deep, or add a deep-water berth to a terminal from its inspector. Usually cheaper: put the terminal where deep water already reaches the shore.' },
    { kind: 'fill', arg: 0, name: 'Build up land', sub: () => `$${Sim.FILL.cost.toLocaleString()} a tile, +$${Sim.FILL.perDepth.toLocaleString()} per unit of depth · raises water to dry land`,
      desc: () => `Drag a rectangle to raise water or low ground to dry land, ${Sim.FILL.height} above the sea. Use it to make room for a terminal, to close off water you do not need, or to lift a town or industry that ended up in the water. Each tile costs $${Sim.FILL.cost.toLocaleString()} plus $${Sim.FILL.perDepth.toLocaleString()} for each unit of depth, so shallows are cheap and open sea is not. It is refused where it would cut off a route or make a berth shallower, and it leaves berths, locks, rapids and oil rigs alone. Ships already sailing through find another way.` },
  ] },
  { id: 'route', label: 'Routes', tools: Object.keys(SHIPS).map(k => ({ kind: 'route', arg: k, name: SHIPS[k].name,
    sub: () => `${money(Sim.shipPrice(s, k))}${Sim.shipPrice(s, k) < SHIPS[k].price ? ' (starter discount)' : ''} · ${SHIPS[k].kind === 'pax' ? SHIPS[k].cap + ' passengers' : SHIPS[k].cap + ' of ' + (SHIPS[k].carries.length === Sim.CARGO_KEYS.length - 1 ? 'any cargo' : cargoList(SHIPS[k].carries))} · ${DRAFT_NAME[SHIPS[k].draft]}`,
    desc: () => shipDesc(k), lock: () => SHIPS[k].unlock, hide: () => !Sim.soldHere(s, SHIPS[k]) })) },
  { id: 'defence', label: 'Sea defences', tools: Object.keys(Sim.DEFENCES).map(k => ({ kind: 'defence', arg: k, name: Sim.DEFENCES[k].name,
    sub: () => `${money(Sim.DEFENCES[k].cost)} · ${money(Sim.DEFENCES[k].upkeep)}/mo · ${Sim.DEFENCES[k].short}`, desc: () => DEFENCE_USE[k] })) },
  { id: 'guard', label: 'Coast guard', tools: Object.keys(Sim.GUARDS).map(k => ({ kind: 'guard', arg: k, name: Sim.GUARDS[k].name,
    sub: () => `${money(Sim.GUARDS[k].price)} · ${money(Math.round(Sim.GUARDS[k].run * Sim.runMult(s)))}/mo · ${GUARD_USE[k].short}`,
    desc: () => guardDesc(k), lock: () => Sim.GUARDS[k].unlock, hide: () => !Sim.soldHere(s, Sim.GUARDS[k]) })) },
];
// what each sea defence does, from the coasts-and-waves rule book the simulation follows
const DEFENCE_USE = {
  seawall: 'A wall at the water\'s edge. It saves its own tile and the shore on each side of it from erosion, including anything built there. But it holds back the sand the waves would have carried on, so the beaches down-drift of it wear away faster. Build it on the shore, beside the sea.',
  groin: 'A low timber wall running out into the sea across the beach. It traps the sand drifting along the shore: the beach builds up on its up-drift side and wears less there, while the shore just down-drift gets less sand and wears more. Build it on the shore, beside the sea.',
  breakwater: 'A mound of rock built in the sea off the shore. In a storm, ships within five tiles of it sail at full speed. The shore behind it wears far less, and each year sand gathers in its shelter, until a bar of sand may tie it to the shore. Build it off the shore, with water all round it, in sea up to 4.5 deep; it must not cut a route or stand on a berth.',
};
const GUARD_USE = {
  tender: { short: 'fails half the time', text: 'The first coast guard ship you can buy, and the weakest: it fails to stop pirates half the time, and pirate boats outrun it. It fits shallow water and rivers.' },
  cutter: { short: 'fails 1 time in 5', text: 'Stronger: it fails to stop pirates one time in five, and it is just fast enough to run a pirate boat down.' },
  patrol: { short: 'never fails, costly', text: 'Never fails to stop pirates and is the fastest, but expensive to buy and run. Rival lines cannot buy one, but it guards their ships too, and they pay you 5% when it saves one.' },
  icebreaker: { short: 'keeps a lane open in the ice', text: 'Not a fighting ship: in the winter ice it breaks a lane about three tiles wide wherever it sails, and the lane stays open for a month after it last passed. Post it between your ports so your ships can follow it, or set it to patrol a harbour. It fits rivers. Rival ships use its lanes too, and pay nothing for them.' },
};
function guardDesc(k) {
  const G = Sim.GUARDS[k];
  if (G.breaker) return `Needs water ${Sim.NEED[G.draft].toFixed(1)} deep, and sails through ice. Runs ${money(Math.round(G.run * Sim.runMult(s)))} a month. ${GUARD_USE[k].text}`;
  return `Needs water ${Sim.NEED[G.draft].toFixed(1)} deep. Spots pirates within ${G.sight} tiles and chases them; catching one sinks it and frees any ship it holds. Any ship within ${Sim.PROTECT_RANGE} tiles of it, yours or a rival's, is guarded from attack; a rival line pays you 5% of the value of a ship and cargo you save it. ${GUARD_USE[k].text} Click up to three of your ports to post it between them, or click open water to patrol around it.`;
}
const toolKey = t => t.kind + ':' + t.arg;
function renderTrayInfo(cat) {
  const sel = cat.tools.find(t => toolKey(t) === toolKey(ui.tool));
  $('#trayinfo').innerHTML = sel ? `<b>${esc(sel.name)}.</b> ${esc(sel.desc())}` : `<span class="cap">${cat.id === 'route' ? 'Pick a ship to draw a route with. Point at a card to see what the ship carries and where it can go.' : 'Point at a card to see what it does.'}</span>`;
}
function renderToolbar() {
  const nav = $('#tools');
  nav.innerHTML = `<button data-k="inspect" class="tb${ui.tool.kind === 'inspect' ? ' on' : ''}" title="Inspect (Esc)">Inspect</button>
    <button data-k="demolish" class="tb${ui.tool.kind === 'demolish' ? ' on' : ''}" title="Demolish (B)">Demolish</button><span class="sep"></span>` +
    CATS.map(c => `<button data-cat="${esc(c.id)}" class="tb cat${ui.cat === c.id ? ' open' : ''}${c.tools.some(t => toolKey(t) === toolKey(ui.tool)) ? ' on' : ''}">${c.label}</button>`).join('');
  const tray = $('#tray'), cat = CATS.find(c => c.id === ui.cat);
  $('#trayinfo').classList.remove('show');   // shown on short screens only after a tap asks for it
  document.body.classList.toggle('tray-open', !!cat);
  if (!cat) { tray.hidden = true; $('#trayinfo').hidden = true; return; }
  tray.hidden = false;
  const sel = cat.tools.find(t => toolKey(t) === toolKey(ui.tool));
  $('#trayinfo').hidden = false;
  $('#trayinfo').innerHTML = sel ? `<b>${esc(sel.name)}.</b> ${esc(sel.desc())}` : `<span class="cap">${cat.id === 'route' ? 'Pick a ship to draw a route with. Point at a card to see what the ship carries and where it can go.' : cat.id === 'guard' ? 'Coast guard ships sink pirate boats and guard ships near them. Tenders fail half the time, cutters one time in five, patrol boats never. Pick one, then click up to three of your ports or a stretch of water.' : 'Point at a card to see what it does.'}</span>`;
  tray.innerHTML = cat.tools.map((t, k) => {
    if (t.hide && t.hide()) return '';   // sold only on another kind of coast
    const at = t.lock ? t.lock() : 0, locked = !Sim.unlockedAt(s, at);
    return `<button class="tc${toolKey(t) === toolKey(ui.tool) ? ' on' : ''}" data-t="${esc(k)}" title="${esc(t.name + '. ' + t.desc())}" ${locked ? 'aria-disabled="true"' : ''}><b>${esc(t.name)}</b><small>${locked ? 'Unlocks at ' + at.toLocaleString() + ' units delivered' : esc(t.sub())}</small></button>`;
  }).join('') + (cat.id === 'route' && ui.route ? `<div class="trayside"><span>${ui.route.stops.length} stop${ui.route.stops.length === 1 ? '' : 's'} picked</span>${routeEstimateHtml()}
      <span class="row"><button id="rfin" class="mini primary" ${ui.route.stops.length < 2 ? 'disabled' : ''}>Open route + buy ship</button><button id="rcan" class="mini">Clear</button></span></div>` : '')
    + (cat.id === 'guard' && ui.guard ? `<div class="trayside"><span>${ui.guard.area != null ? 'Patrol around the marked water' : ui.guard.posts.length ? `Posted between ${ui.guard.posts.length} port${ui.guard.posts.length === 1 ? '' : 's'}` : 'No ports or water picked'}</span>
      <span class="row"><button id="gfin" class="mini primary" ${ui.guard.area == null && !ui.guard.posts.length ? 'disabled' : ''}>${ui.guard.reassign ? 'Give these orders' : `Buy ${esc(Sim.GUARDS[ui.guard.type].name.toLowerCase())}`}</button><button id="gcan" class="mini">Clear</button></span></div>` : '');
  tray.querySelectorAll('.tc').forEach(b => {
    const t = cat.tools[+b.dataset.t];
    const info = () => { $('#trayinfo').innerHTML = `<b>${esc(t.name)}.</b> ${esc(t.desc())}${b.getAttribute('aria-disabled') === 'true' ? ` <span class="cap">${esc(b.querySelector('small').textContent)}.</span>` : ''}`; };
    b.onclick = () => { if (b.getAttribute('aria-disabled') !== 'true') setTool(t); else { info(); $('#trayinfo').classList.add('show'); } };
    b.onmouseenter = info; b.onfocus = info;
    b.onmouseleave = () => renderTrayInfo(cat);
  });
  const rf = $('#rfin'); if (rf) rf.onclick = finishRoute;
  const rc = $('#rcan'); if (rc) rc.onclick = () => { ui.route.stops = []; R.draftLine = null; renderToolbar(); updateStatus(); };
  const gf = $('#gfin'); if (gf) gf.onclick = finishGuard;
  $('#trayinfo').onclick = () => $('#trayinfo').classList.remove('show');
  tray.querySelectorAll('[data-why]').forEach(b => { b.onclick = () => { const ti = $('#trayinfo'); ti.hidden = false; ti.textContent = b.dataset.why; ti.classList.add('show'); }; });
  const gc = $('#gcan'); if (gc) gc.onclick = () => { ui.guard.posts = []; ui.guard.area = null; renderToolbar(); };
}
function doneBuilding() { ui.cat = null; setTool({ kind: 'inspect' }); }
function setTool(t) {
  ui.tool = t; ui.drag = null; R.preview = []; R.rings = []; ui.dragInfo = ''; ui.armed = null;
  if (t.kind === 'route') { if (!ui.route || ui.route.ship !== t.arg) ui.route = { ship: t.arg, stops: ui.route ? ui.route.stops : [] }; R.showLines = true; }
  else { ui.route = null; R.draftLine = null; syncLines(); }
  if (t.kind === 'guard') { if (!ui.guard) ui.guard = { type: t.arg, posts: [], area: null, reassign: null }; ui.guard.type = t.arg; } else ui.guard = null;
  const grid = t.kind === 'dredge' || t.kind === 'fill';
  if (R.gridOn !== grid) { R.gridOn = grid; R.repaintAll(s); }
  if (t.kind === 'route') drawDraft();
  renderToolbar(); updateStatus();
}
$('#tools').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.k) { ui.cat = null; setTool({ kind: b.dataset.k }); }
  else if (b.dataset.cat) { ui.foldedCat = null; ui.cat = ui.cat === b.dataset.cat ? null : b.dataset.cat; renderToolbar(); }
});
function syncLines() { R.showLines = ui.tool.kind === 'route' || ui.panel === 'routes' || R.overlay === 'profit' || !!R.selRoute; }

// ---------------------------------------------------------------- hover and previews
function termAtTile(x, y) {
  const e = Sim.entityAt(s, x, y);
  if (e && e.kind === 'term') return e.o;
  if (e && e.kind === 'ind' && e.o.term) return Sim.termById(s, e.o.term);
  return s.terms.find(t => t.berth === y * N + x && !t.builtin) || null;
}
function updateHover(tile) {
  ui.hover = tile;
  const t = ui.tool;
  R.rings = []; R.preview = [];
  if (!tile) { ui.dragInfo = ''; updateStatus(); return; }
  if (t.kind === 'build') {
    const err = Sim.placeCheck(s, t.arg, tile.x, tile.y), B = BUILD[t.arg];
    const berth = Sim.berthFor(s, tile.x, tile.y);
    R.preview = [{ x: tile.x, y: tile.y, col: err ? [0.9, 0.2, 0.2] : [0.2, 0.75, 0.45] }];
    if (berth >= 0) R.preview.push({ x: berth % N, y: (berth / N) | 0, col: [1, 1, 1] });
    if (B.radius) R.rings = [{ x: tile.x, y: tile.y, r: B.radius }];
    let info = `${B.name} · ${money(B.cost)}`;
    if (berth >= 0) { const d = s.depth[berth], cls = Sim.depthClass(d); info += ` · berth ${d.toFixed(1)} deep: ${cls >= 3 ? 'big ships fit' : cls === 2 ? 'coastal ships fit' : 'small craft only'}`; }
    if (!err && B.radius) {
      const fake = { type: t.arg, x: tile.x, y: tile.y, berth };
      const c = Sim.catchment(s, fake);
      const names = [...c.towns.map(o => `${o.name} (${o.pop.toLocaleString()})`), ...c.inds.map(o => o.name)];
      info += names.length ? ' · reaches ' + names.join(', ') : ' · nothing in reach';
    }
    ui.dragInfo = info + (err ? ' · ' + err : '');
  } else if (t.kind === 'dredge') {
    if (ui.drag) {
      const tiles = Sim.rectTiles(ui.drag.start.x, ui.drag.start.y, tile.x, tile.y), plan = Sim.dredgePlan(s, tiles, t.arg);
      tiles.forEach(([x, y], k) => R.preview.push({ x, y, col: plan.ok[k] ? [0.95, 0.75, 0.2] : [0.6, 0.6, 0.6] }));
      ui.dragInfo = `${t.arg === 2 ? 'Dredge to open water' : 'Dredge to deep water'} · ${plan.n} tiles · ${money(plan.cost)}${plan.cost > s.money ? ' · not enough money' : ''}`;
    } else { R.preview = [{ x: tile.x, y: tile.y, col: [1, 1, 1] }]; ui.dragInfo = 'Drag a rectangle over water to dredge it'; }
  } else if (t.kind === 'fill') {
    if (ui.drag) {
      const tiles = Sim.rectTiles(ui.drag.start.x, ui.drag.start.y, tile.x, tile.y), plan = Sim.fillPlan(s, tiles);
      tiles.forEach(([x, y], k) => R.preview.push({ x, y, col: plan.ok[k] ? [0.55, 0.8, 0.35] : [0.6, 0.6, 0.6] }));
      ui.dragInfo = `Build up land · ${plan.n} tiles · ${money(plan.cost)}${plan.cost > s.money ? ' · not enough money' : ''}${!plan.n && plan.why ? ' · ' + plan.why : ''}`;
    } else { R.preview = [{ x: tile.x, y: tile.y, col: [1, 1, 1] }]; ui.dragInfo = 'Drag a rectangle over water or low ground to build it up into dry land'; }
  } else if (t.kind === 'route') {
    const term = termAtTile(tile.x, tile.y), S = SHIPS[t.arg];
    for (const id of ui.route.stops) { const u = Sim.termById(s, id); if (u) R.preview.push({ x: u.x, y: u.y, col: [0.91, 0.35, 0.05] }); }
    let info = `${S.name} route · ${ui.route.stops.length} stops`;
    if (term) {
      const ok = (S.kind === 'pax' ? term.type === 'paxterm' : term.type === 'cargoterm') && Sim.berthFits(s, term, S.draft) && !term.owner;
      R.preview.push({ x: term.x, y: term.y, col: ok ? [0.2, 0.75, 0.45] : [0.9, 0.2, 0.2] });
      info += ` · ${term.name}${ok ? '' : term.type === 'depot' ? ': a shipyard, not a stop' : term.owner ? ': a rival terminal' : !Sim.berthFits(s, term, S.draft) ? ': too shallow for this ship, even at high tide' : S.kind === 'pax' ? ': not a passenger terminal' : ': not a cargo terminal'}`;
    } else info += ' · click terminals in order, then Open route (or Enter)';
    ui.dragInfo = info;
  } else if (t.kind === 'guard') {
    const G = Sim.GUARDS[t.arg], gd = ui.guard, term = termAtTile(tile.x, tile.y), i = tile.y * N + tile.x;
    for (const id of gd.posts) { const u = Sim.termById(s, id); if (u) R.preview.push({ x: u.x, y: u.y, col: [0.91, 0.35, 0.05] }); }
    if (gd.area != null) R.rings = [{ x: gd.area % N, y: (gd.area / N) | 0, r: 10, col: [0.91, 0.35, 0.05, 0.95] }];
    let info = `${G.name} · `;
    if (term) { const ok = !term.owner && Sim.berthFits(s, term, G.draft); R.preview.push({ x: term.x, y: term.y, col: ok ? [0.2, 0.75, 0.45] : [0.9, 0.2, 0.2] }); info += `${term.name}${ok ? (gd.posts.includes(term.id) ? ': click to take it off the list' : ': click to post it here') : term.owner ? ': a rival terminal' : ': too shallow'}`; }
    else if (Sim.wetMax(s, i, G.draft)) { R.preview.push({ x: tile.x, y: tile.y, col: [0.2, 0.75, 0.45] }); info += 'click to patrol around here'; }
    else info += 'click up to three of your ports, or open water to patrol';
    ui.dragInfo = info;
  } else if (t.kind === 'lock') {
    const err = Sim.lockCheck(s, tile.x, tile.y);
    R.preview = [{ x: tile.x, y: tile.y, col: err ? [0.9, 0.2, 0.2] : [0.2, 0.75, 0.45] }];
    ui.dragInfo = err ? 'Lock · ' + err : `Lock · ${money(Sim.LOCK.cost)} · one ship at a time, about ${Math.round(Sim.LOCK.ticks / Sim.TPD * 24)} hours each`;
  } else if (t.kind === 'defence') {
    const err = Sim.defenceCheck(s, t.arg, tile.x, tile.y), D = Sim.DEFENCES[t.arg], reach = Sim.DEF_REACH[t.arg];
    R.preview = [{ x: tile.x, y: tile.y, col: err ? [0.9, 0.2, 0.2] : [0.2, 0.75, 0.45] }];
    if (!err) R.rings = [{ x: tile.x, y: tile.y, r: t.arg === 'seawall' ? 1 : reach, col: [0.2, 0.6, 0.85, 0.9] }];
    const due = s.erode.filter(e => Math.abs(e.i % N - tile.x) <= 1 && Math.abs(((e.i / N) | 0) - tile.y) <= 1).length;
    ui.dragInfo = `${D.name} · ${money(D.cost)} · ${money(D.upkeep)}/mo${err ? ' · ' + err : t.arg === 'seawall' && due ? ` · saves ${due} stretch${due === 1 ? '' : 'es'} of shore marked for the sea` : ''}`;
  } else if (t.kind === 'demolish') {
    const term = termAtTile(tile.x, tile.y), df = !term && Sim.defenceAt(s, tile.x, tile.y), why = term ? Sim.demolishCheck(s, term.id) : '';
    R.preview = [{ x: tile.x, y: tile.y, col: (term && !why) || df ? [0.95, 0.35, 0.15] : [0.6, 0.6, 0.6] }];
    ui.dragInfo = df ? 'Demolish ' + df.name + ' (25% refund)' : !term ? 'Click one of your terminals, shipyards or sea defences' : why ? term.name + ': ' + why : 'Demolish ' + term.name + ' (25% refund)';
  } else ui.dragInfo = '';
  // the keyboard cursor shows where Enter will act, with any tool
  if (ui.kbMap && document.activeElement && document.activeElement.id === 'gl' && !R.preview.some(q => q.x === tile.x && q.y === tile.y)) R.preview.push({ x: tile.x, y: tile.y, col: [1, 0.78, 0.15] });
  updateStatus();
}
// touch instructions and tilt buttons follow the pointer last used, so a 2-in-1 switches when its user does
let TOUCH = matchMedia('(pointer: coarse)').matches;
function setTouchMode(on) {
  if (on === TOUCH && document.body.classList.contains('touch') === on) return;
  TOUCH = on; document.body.classList.toggle('touch', on); $('#camctl').hidden = !on; if (ui.started) updateStatus();
}
window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' || e.pointerType === 'mouse') setTouchMode(e.pointerType === 'touch'); }, { capture: true, passive: true });
// what can pass over water this deep, by the game's own rule (wetDepth): at any tide, or only at high tide
function fitsText(d, amp) {
  const always = [1, 2, 3].filter(k => d >= NEED[k]), high = [1, 2, 3].filter(k => d < NEED[k] && Sim.wetDepth(d, k, amp));
  const name = ks => ks.map(k => DRAFT_NAME[k]).join(', ');
  if (!always.length && !high.length) return 'fits nothing at any tide';
  return [always.length ? 'fits ' + name(always) : '', high.length ? (always.length ? '' : 'fits ') + name(high) + ' at high tide only' : ''].filter(Boolean).join('; ');
}
// what the coast is doing at a tile, as short phrases: the tide there, silt, erosion
function coastBits(x, y) {
  const i = y * N + x, c = Sim.coastInfo(s, x, y), out = [];
  if (s.depth[i] > 0.2 && c.amp > 1.05) out.push(`tides ${c.amp.toFixed(1)}× the open coast's`);
  if (c.silt) out.push(c.silt.rate ? `dredged, silting about ${c.silt.rate.toFixed(2)} a month` : 'dredged');
  else if (s.dredged[i]) out.push('dredged');
  if (c.due != null) out.push(`to be lost to the sea in ${Sim.dateStr({ month: c.due })} unless a seawall guards it`);
  else if (c.protectedBy && s.depth[i] <= 0.2) out.push('guarded by a seawall');
  return out;
}
function updateStatus() {
  const h = ui.hover; let txt = '';
  if (h && Sim.inMap(h.x, h.y)) {
    const i = h.y * N + h.x, d = s.depth[i];
    if (s.stack && s.stack[i]) txt = 'Sea stack · a column of rock the waves cut from a headland; no ship passes it';
    else if (d > 0.2 && s.rapid[i]) txt = s.rapid[i] === 2 ? 'Lock · one ship at a time' : 'Rapids · no ship passes until a lock is built (Build › Lock, mid-river)';
    else if (d > 0.2) txt = `${s.reef && s.reef[i] ? 'Reef · no ship crosses it' : ['Land', 'Sea', 'River', 'Lake'][s.kind[i]]}${s.ice && s.ice[i] ? ' · frozen until April' : ''} · depth ${d.toFixed(1)}${[1, 2, 3].some(k => Sim.tidalTile(s, i, k)) ? ' · tidal' : ''} · ${DEPTH_CLASS[Sim.depthClass(d)].toLowerCase()} · ${fitsText(d, Sim.ampAt(s, i))}${coastBits(h.x, h.y).map(b => ' · ' + b).join('')}`;
    else { const e = Sim.entityAt(s, h.x, h.y); txt = (e ? (e.kind === 'town' ? `${e.o.name} · ${e.o.pop.toLocaleString()} people` : e.o.name) : `Land · height ${(-d).toFixed(1)}`) + coastBits(h.x, h.y).map(b => ' · ' + b).join(''); }
  }
  if (ui.dragInfo) txt = ui.dragInfo + (ui.armed && h && ui.armed.endsWith('@' + h.x + ',' + h.y) ? ' · tap again to confirm' : '') + (txt ? '   |   ' + txt : '');
  $('#status').classList.toggle('info', !!ui.dragInfo);   // on short screens it shows only then
  $('#status').textContent = txt || (TOUCH ? 'Tap to use the tool; two fingers pan, pinch to zoom and twist to turn. Start with Build below, then Routes.' : 'Right-drag rotates, the wheel zooms, WASD pans; Tab to the map to use the arrow keys and Enter instead of the mouse. Start with Build in the dock below, then Routes next to it.');
}

// ---------------------------------------------------------------- input
// notifications sit just above the dock, however tall the open tray makes it
new ResizeObserver(() => document.documentElement.style.setProperty('--dockh', Math.ceil($('#dock').getBoundingClientRect().height) + 'px')).observe($('#dock'));
const cv = $('#gl');
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerdown', e => {
  $('#trayinfo').classList.remove('show');
  try { cv.setPointerCapture(e.pointerId); } catch (x) { /* synthetic or finished pointer */ }
  if (e.button === 2 || e.button === 1) { ui.cam = { b: e.button, x: e.clientX, y: e.clientY }; return; }
  if (e.button !== 0) return;
  const tile = R.pick(s, e.clientX, e.clientY); if (!tile) return;
  useTool(tile);
});
// what a click (or Enter, with the keyboard cursor) on a tile does with the current tool
function useTool(tile) {
  const t = ui.tool;
  if (t.kind === 'inspect') { if (ui.cat) { ui.cat = null; renderToolbar(); } const sh = Sim.shipNear(s, tile.fx, tile.fz), bt = Sim.pirateNear(s, tile.fx, tile.fz);
    const dd = o => o ? Math.hypot(o.x - tile.fx, o.y - tile.fz) : 9;
    if (bt && dd(bt.o) <= dd(sh)) select({ boat: bt.o.id }); else if (sh) select({ ship: sh.id }); else select({ x: tile.x, y: tile.y }); return; }
  // terminals, shipyards and locks are built one at a time: after a success, put the tools away
  if (t.kind === 'build') { const r = Sim.build(s, t.arg, tile.x, tile.y); report(r, BUILD[t.arg].name + ' built'); if (r.ok) doneBuilding(); else updateHover(tile); return; }
  if (t.kind === 'lock') { const r = Sim.buildLock(s, tile.x, tile.y); report(r, 'Lock built: the river is open'); if (r.ok) doneBuilding(); else updateHover(tile); return; }
  if (t.kind === 'demolish') { const term = termAtTile(tile.x, tile.y), df = !term && Sim.defenceAt(s, tile.x, tile.y); report(term ? Sim.demolish(s, term.id) : df ? Sim.demolishDefence(s, df.id) : { ok: false, msg: 'Nothing of yours here' }, 'Demolished'); updateHover(tile); return; }
  if (t.kind === 'defence') { const r = Sim.buildDefence(s, t.arg, tile.x, tile.y); report(r, Sim.DEFENCES[t.arg].name + ' built'); if (r.ok) doneBuilding(); else updateHover(tile); return; }
  if (t.kind === 'route') { addStop(tile); return; }
  if (t.kind === 'guard') { addPost(tile); return; }
  if (t.kind === 'dredge' || t.kind === 'fill') { ui.drag = { start: tile }; updateHover(tile); }
}
cv.addEventListener('pointermove', e => {
  if (ui.cam) {
    const dx = e.clientX - ui.cam.x, dy = e.clientY - ui.cam.y; ui.cam.x = e.clientX; ui.cam.y = e.clientY;
    if (ui.cam.b === 2) { R.cam.yaw -= dx * 0.006; R.cam.pitch = clamp(R.cam.pitch + dy * 0.005, 0.25, 1.5); }
    else pan(-dx * R.cam.dist * 0.0022, -dy * R.cam.dist * 0.0022);
    ui.follow = null; return;
  }
  const tile = R.pick(s, e.clientX, e.clientY);
  if (!tile) { if (ui.hover && !ui.drag) updateHover(null); return; }
  if (!ui.hover || tile.x !== ui.hover.x || tile.y !== ui.hover.y) updateHover(tile);
});
cv.addEventListener('pointerup', () => {
  if (ui.cam) { ui.cam = null; return; }
  finishDrag();
});
function finishDrag() {
  if (!ui.drag) return;
  const d = ui.drag, end = ui.hover || d.start; ui.drag = null;
  if (ui.tool.kind === 'dredge') report(Sim.dredge(s, Sim.rectTiles(d.start.x, d.start.y, end.x, end.y), ui.tool.arg), 'Dredged');
  if (ui.tool.kind === 'fill') report(Sim.fill(s, Sim.rectTiles(d.start.x, d.start.y, end.x, end.y)), 'Land built up');
  updateHover(end);
}
// The keyboard map cursor: with the map focused (Tab to it), the arrow keys move a tile cursor that stands in for the
// pointer, and Enter uses the current tool there (for dredging and building up land, once at each corner of the area).
// The map follows the cursor; WASD still pans.
function cursorStep(dx, dy) {
  const c = R.cam, fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
  // up the screen is the camera's forward direction, right is across it; snap to the nearest map axis
  const wx = -dy * fx + dx * -fz, wz = -dy * fz + dx * fx;
  const sx = Math.abs(wx) >= Math.abs(wz) ? Math.sign(wx) : 0, sz = Math.abs(wz) > Math.abs(wx) ? Math.sign(wz) : 0;
  const h = ui.hover || { x: Math.floor(c.x), y: Math.floor(c.z) };
  const x = clamp(h.x + sx, 0, N - 1), y = clamp(h.y + sz, 0, N - 1);
  updateHover({ x, y, fx: x + 0.5, fz: y + 0.5 });
  if (Math.hypot(x + 0.5 - c.x, y + 0.5 - c.z) > c.dist * 0.25) { c.x = x + 0.5; c.z = y + 0.5; ui.follow = null; }
}
cv.tabIndex = 0;
cv.setAttribute('aria-label', 'Sea view. With the map focused, the arrow keys move the tile cursor and Enter uses the current tool there; W, A, S and D pan.');
// The cursor is on when the map was reached with a key (Tab), and off after any click or touch on it. (:focus-visible
// cannot tell: Chromium turns it on for any key pressed while the map has focus, even after a click.)
addEventListener('keydown', () => { ui.lastInput = 'key'; }, true);
addEventListener('pointerdown', () => { ui.lastInput = 'pointer'; }, true);
cv.addEventListener('pointerdown', () => { ui.kbMap = false; cv.classList.remove('kb'); }, true);
cv.addEventListener('blur', () => { ui.kbMap = false; cv.classList.remove('kb'); });
// coming back to the map with Tab (after picking a tool, say) shows the cursor at once, where it was or mid-screen
cv.addEventListener('focus', () => { ui.kbMap = ui.lastInput === 'key'; cv.classList.toggle('kb', ui.kbMap); if (ui.kbMap) { const c = R.cam; updateHover(ui.hover || { x: clamp(Math.floor(c.x), 0, N - 1), y: clamp(Math.floor(c.z), 0, N - 1), fx: c.x, fz: c.z }); } });
cv.addEventListener('wheel', e => { e.preventDefault(); const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY; R.cam.dist = clamp(R.cam.dist * Math.pow(1.0012, clamp(dy, -600, 600)), 5, 150); }, { passive: false });

// ---------------------------------------------------------------- touch: one finger uses the tool, two fingers pan, pinch-zoom and twist
// A single finger's tool action waits until it moves or lifts, so a pinch never places or drags anything by accident.
const touches = new Map(); let gesture = null, pendingTouch = null, replaying = false;
const DRAG_TOOLS = new Set(['dredge', 'fill']), CONFIRM_TOOLS = new Set(['build', 'lock', 'demolish', 'defence']);
function toolCanAct(tile) {
  const t = ui.tool;
  if (t.kind === 'build') return !Sim.placeCheck(s, t.arg, tile.x, tile.y);
  if (t.kind === 'lock') return !Sim.lockCheck(s, tile.x, tile.y);
  if (t.kind === 'demolish') { const term = termAtTile(tile.x, tile.y); return term ? !Sim.demolishCheck(s, term.id) : !!Sim.defenceAt(s, tile.x, tile.y); }
  if (t.kind === 'defence') return !Sim.defenceCheck(s, t.arg, tile.x, tile.y);
  return true;
}
function replay(type, e) { replaying = true; try { cv.dispatchEvent(new PointerEvent(type, { pointerId: e.pointerId, pointerType: 'touch', isPrimary: true, clientX: e.clientX, clientY: e.clientY, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true })); } finally { replaying = false; } }
function gestureState() { const [a, b] = [...touches.values()]; return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x) }; }
cv.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch' || replaying) return;
  e.stopImmediatePropagation(); e.preventDefault();
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size === 1) { pendingTouch = { id: e.pointerId, x: e.clientX, y: e.clientY, started: false }; return; }
  if (pendingTouch && pendingTouch.started) { ui.drag = null; R.preview = []; ui.dragInfo = ''; }
  pendingTouch = null; gesture = gestureState(); ui.armed = null;
}, { capture: true });
cv.addEventListener('pointermove', e => {
  if (e.pointerType !== 'touch' || replaying) return;
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture && touches.size >= 2) {
    e.stopImmediatePropagation();
    const g = gestureState();
    R.cam.dist = clamp(R.cam.dist * gesture.d / g.d, 5, 150);
    pan(-(g.mx - gesture.mx) * R.cam.dist * 0.0022, -(g.my - gesture.my) * R.cam.dist * 0.0022);
    let da = g.ang - gesture.ang; if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;   // across ±180° the angle wraps
    R.cam.yaw -= da;
    ui.follow = null;   // moving the camera by hand stops following a ship, as it does with a mouse
    gesture = g; return;
  }
  if (pendingTouch && pendingTouch.id === e.pointerId) {
    if (!pendingTouch.started) {
      // only a drag tool (dredging, building up land) starts on the move; anything that spends on a tap waits
      // for the finger to lift, so a pinch that starts with one finger sliding never buys anything
      if (!DRAG_TOOLS.has(ui.tool.kind) || Math.hypot(e.clientX - pendingTouch.x, e.clientY - pendingTouch.y) < 10) { e.stopImmediatePropagation(); return; }
      pendingTouch.started = true; replay('pointerdown', { pointerId: e.pointerId, clientX: pendingTouch.x, clientY: pendingTouch.y });
    }
  } else e.stopImmediatePropagation();
}, { capture: true });
const touchEnd = e => {
  if (e.pointerType !== 'touch' || replaying) return;
  touches.delete(e.pointerId);
  if (gesture) { e.stopImmediatePropagation(); if (touches.size < 2) gesture = null; return; }
  if (pendingTouch && pendingTouch.id === e.pointerId) {
    // a tap: used where the finger lifted, unless it slid far (then it was not a tap). A tool that spends money or
    // demolishes only shows what it would do on the first tap, with the cost; a second tap on the same tile does it.
    if (!pendingTouch.started) {
      e.stopImmediatePropagation();
      if (Math.hypot(e.clientX - pendingTouch.x, e.clientY - pendingTouch.y) < 30) {
        const tile = CONFIRM_TOOLS.has(ui.tool.kind) ? R.pick(s, e.clientX, e.clientY) : null, key = tile && toolKey(ui.tool) + '@' + tile.x + ',' + tile.y;
        if (tile && !toolCanAct(tile)) { ui.armed = null; updateHover(tile); }   // the status line says why; nothing to confirm
        else if (tile && ui.armed !== key) { ui.armed = key; updateHover(tile); }
        else { ui.armed = null; replay('pointerdown', e); replay('pointerup', e); }
      }
    }
    pendingTouch = null;
  }
};
cv.addEventListener('pointerup', touchEnd, { capture: true });
cv.addEventListener('pointercancel', e => { if (e.pointerType === 'touch') { touches.delete(e.pointerId); gesture = null; pendingTouch = null; } ui.drag = null; ui.cam = null; }, { capture: true });
// Brings a spot into view in the part of the map nothing covers: below the header and the First steps card, above
// the dock and its tool tray. The camera is centred on the spot, then moved once a frame has been drawn, so the spot
// sits where the map can be seen and tapped (on a phone held sideways, the middle of the screen is under the tray).
// an explicit request to look somewhere (a notification, Routes › Show, a link on a panel) moves the camera there
// and stops following a ship, which would otherwise pull the camera straight back
function lookAt(x, z, dist) { R.cam.x = x; R.cam.z = z; if (dist != null) R.cam.dist = dist; ui.follow = null; }
function showSpot(x, z) {
  const c = R.cam; c.x = x; c.z = z; c.dist = Math.min(c.dist, 30); ui.follow = null;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const css = getComputedStyle(document.documentElement), px = v => parseFloat(css.getPropertyValue(v)) || 0;
    const gr = ui.guideEl && ui.guideEl.getClientRects().length ? ui.guideEl.getBoundingClientRect() : null;
    const g = gr && gr.width > innerWidth / 2 ? gr.bottom : 0;   // a card across the screen (a phone) pushes the spot down
    const top = Math.max(px('--hdr'), g), bottom = innerHeight - px('--dockh') - 12;
    if (bottom - top < 40) return;
    const want = R.pick(s, innerWidth / 2, (top + bottom) / 2), mid = R.pick(s, innerWidth / 2, innerHeight / 2);
    if (!want || !mid) return;
    c.x = clamp(c.x + mid.fx - want.fx, -10, N + 10); c.z = clamp(c.z + mid.fz - want.fz, -10, N + 10);
  }));
}
$('#tiltup').onclick = () => { R.cam.pitch = clamp(R.cam.pitch + 0.15, 0.25, 1.5); };
$('#tiltdn').onclick = () => { R.cam.pitch = clamp(R.cam.pitch - 0.15, 0.25, 1.5); };
function pan(dx, dz) {
  const c = R.cam, fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), rx = -fz, rz = fx;
  c.x = clamp(c.x + rx * dx - fx * dz, -10, N + 10); c.z = clamp(c.z + rz * dx - fz * dz, -10, N + 10);
}
function report(r, okMsg) {
  if (r.ok) sfx('ok');
  if (!r.ok) toast('warn', r.msg);
  // a negative cost is money back (a demolition's refund): say so, rather than a price with a minus sign
  else if (okMsg) toast('info', okMsg + (r.cost > 0 ? ' for ' + money(r.cost) : '') + '.' + (r.cost < 0 ? ' Refunded ' + money(-r.cost) + '.' : ''));
  else if (r.msg) toast('info', r.msg + '.');   // done, with something to say about it
  refreshTop(); if (ui.panel) renderPanel(true);
}
window.addEventListener('keydown', e => {
  if (!R) return;   // no graphics: the game never started (see the WebGL2 message)
  if (e.target.closest && e.target.closest('input, textarea, select')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;   // browser and system shortcuts
  if (crash.shown) return;   // the crash screen is up: the game stays paused
  const k = e.key.toLowerCase();
  if (k === ' ' && e.target.closest && e.target.closest('button, a, [role="button"]')) return;   // Space presses the focused button
  if (ui.modal && k !== 'escape') return;
  // only when the map was reached with the keyboard (Tab): clicking the map focuses it too, and then Enter still
  // finishes a route and the arrows still pan
  if (e.target === cv && ui.kbMap) {
    const dir = { arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] }[k];
    if (dir) { e.preventDefault(); cursorStep(dir[0], dir[1]); return; }
    if (k === 'enter') { e.preventDefault(); if (ui.drag) finishDrag(); else if (ui.hover) useTool(ui.hover); return; }
  }
  ui.keys.add(k);
  if (k === ' ') { e.preventDefault(); setPaused(!ui.paused); }
  else if (k === '1' || k === '2' || k === '3') setSpeed([1, 2, 4][+k - 1]);
  else if (k === 'escape') { ui.drag = null; ui.cat = null; ui.follow = null; R.selRoute = null; setTool({ kind: 'inspect' }); closeModal(); }
  else if (k === 'b') { ui.cat = null; setTool({ kind: 'demolish' }); }
  else if (k === 'enter' && ui.route && ui.route.stops.length >= 2) finishRoute();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
});
window.addEventListener('keyup', e => ui.keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => { ui.keys.clear(); ui.drag = null; ui.cam = null; });
function keyCamera(dt) {
  const K = ui.keys, c = R.cam, sp = c.dist * 0.9 * dt;
  let mx = 0, mz = 0;
  if (K.has('w') || K.has('arrowup')) mz += sp; if (K.has('s') || K.has('arrowdown')) mz -= sp;
  if (K.has('a') || K.has('arrowleft')) mx -= sp; if (K.has('d') || K.has('arrowright')) mx += sp;
  if (mx || mz) { const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw); c.x = clamp(c.x + fx * mz - fz * mx, -10, N + 10); c.z = clamp(c.z + fz * mz + fx * mx, -10, N + 10); ui.follow = null; }
  if (K.has('q')) c.yaw += dt * 1.4; if (K.has('e')) c.yaw -= dt * 1.4;
  if (K.has('r')) c.pitch = clamp(c.pitch + dt, 0.25, 1.5); if (K.has('f')) c.pitch = clamp(c.pitch - dt, 0.25, 1.5);
}

// ---------------------------------------------------------------- route editor
// expected monthly profit of the route being drawn, with what goes into it
function routeEstimateHtml() {
  const st = ui.route && ui.route.stops; if (!st || st.length < 2) return '';
  const e = Sim.estimateRoute(s, st, ui.route.ship); if (!e) return '';
  if (!e.ok) return `<span class="down">${esc(e.msg)}</span>`;
  const why = `Income ${money(e.income)}, running ${money(e.run)}, pilots ${money(e.pilots)}, terminal upkeep ${money(e.upkeep)}. A round trip takes about ${Math.round(e.roundDays)} days. Estimate at today's output, before towns and industries grow.`;
  const what = Object.keys(e.carried).map(c => `${Math.round(e.carried[c])} ${CARGO[c].name.toLowerCase()}`).join(', ');
  return `<button type="button" class="est ${e.profit >= 0 ? 'up' : 'down'}" title="${esc(why)}" data-why="${esc(why)}">About ${e.profit >= 0 ? '+' : '−'}${money(Math.abs(e.profit)).replace('-', '')} a month</button><span class="cap" title="${esc(why)}">${what ? esc(what) + ' a month' : 'Nothing to carry between these stops'}</span>`;
}
function addStop(tile) {
  const term = termAtTile(tile.x, tile.y), S = SHIPS[ui.route.ship];
  if (!term) { toast('warn', 'Click a terminal (or an oil rig) to add it as a stop'); return; }
  if (term.type === 'depot') { toast('warn', 'Shipyards are where ships set out from, not stops'); return; }
  if (S.kind === 'pax' && term.type !== 'paxterm') { toast('warn', S.name + ' calls at passenger terminals only'); return; }
  if (S.kind === 'cargo' && term.type !== 'cargoterm') { toast('warn', S.name + ' calls at cargo terminals only'); return; }
  if (term.owner) { toast('warn', `${term.name} belongs to a rival line`); return; }
  if (!Sim.berthFits(s, term, S.draft)) { toast('warn', `${term.name} is too shallow for a ${S.name.toLowerCase()}, even at high tide`); return; }
  const st = ui.route.stops;
  if (st.length >= 2 && term.id === st[0]) { finishRoute(); return; }
  if (st[st.length - 1] === term.id) return;
  st.push(term.id); drawDraft(); renderToolbar(); updateHover(tile);
}
function drawDraft() {
  const st = ui.route ? ui.route.stops : [], pts = [], d = ui.route ? SHIPS[ui.route.ship].draft : 1;
  for (let k = 1; k < st.length; k++) {
    const a = Sim.termById(s, st[k - 1]), b = Sim.termById(s, st[k]); if (!a || !b) continue;
    const p = Sim.findPath(s, a.berth, b.berth, d);
    if (!p) { toast('warn', `No channel from ${a.name} to ${b.name} for a ${SHIPS[ui.route.ship].name.toLowerCase()}`); continue; }
    for (const t of p) pts.push(t % N + 0.5, 0.12, ((t / N) | 0) + 0.5);
  }
  R.draftLine = pts;
}
function addPost(tile) {
  const G = Sim.GUARDS[ui.guard.type], term = termAtTile(tile.x, tile.y), i = tile.y * N + tile.x, gd = ui.guard;
  if (term) {
    if (term.owner) { toast('warn', `${term.name} belongs to a rival line`); return; }
    if (!Sim.berthFits(s, term, G.draft)) { toast('warn', `${term.name} is too shallow for a ${G.name.toLowerCase()}, even at high tide`); return; }
    gd.area = null;
    if (gd.posts.includes(term.id)) gd.posts = gd.posts.filter(id => id !== term.id);
    else if (gd.posts.length >= 3) { toast('warn', 'A coast guard ship is posted between at most three ports'); return; }
    else gd.posts.push(term.id);
  } else if (Sim.wetMax(s, i, G.draft)) { gd.posts = []; gd.area = i; }
  else { toast('warn', s.depth[i] > 0.2 ? `Too shallow for a ${G.name.toLowerCase()}` : 'Click one of your ports, or open water to patrol'); return; }
  renderToolbar(); updateHover(tile);
}
function finishGuard() {
  const gd = ui.guard; if (!gd) return;
  const orders = gd.area != null ? { area: gd.area } : { posts: gd.posts };
  if (gd.reassign) {
    const r = Sim.setGuardOrders(s, gd.reassign, orders); if (!r.ok) { toast('warn', r.msg); return; }
    toast('good', 'New orders given.'); const id = gd.reassign; ui.cat = null; setTool({ kind: 'inspect' }); select({ boat: id }); return;
  }
  const r = Sim.buyGuard(s, gd.type, orders); if (!r.ok) { toast('warn', r.msg); return; }
  toast('good', `${r.guard.name} bought (${money(r.cost)}). It sets out from the shipyard.`);
  ui.cat = null; setTool({ kind: 'inspect' }); select({ boat: r.guard.id }); refreshTop();
}
function finishRoute() {
  const rt = ui.route; if (!rt || rt.stops.length < 2) return;
  const r = Sim.createRoute(s, rt.stops, rt.ship);
  if (!r.ok) { toast('warn', r.msg); return; }
  const b = Sim.buyShip(s, r.route.id);
  if (!b.ok) toast('warn', 'Route opened, but no ship yet: ' + b.msg);
  else toast('good', `Route ${r.route.name} opened with a ${SHIPS[rt.ship].name.toLowerCase()} (${money(b.cost)}).`);
  rt.stops = []; R.draftLine = null; R.lineSig = '';
  ui.cat = null; setTool({ kind: 'inspect' }); openPanel('routes'); R.selRoute = r.route.id; syncLines(); refreshTop();
}

// ---------------------------------------------------------------- speed and top bar
function setPaused(p) { ui.paused = p; renderSpeed(); }
function setSpeed(v) { ui.speed = v; ui.paused = false; renderSpeed(); }
function renderSpeed() { document.querySelectorAll('#speed button').forEach(b => { const v = b.dataset.v; b.classList.toggle('on', v === 'p' ? ui.paused : !ui.paused && +v === ui.speed); }); }
$('#speed').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.v === 'p') setPaused(!ui.paused); else setSpeed(+b.dataset.v); });
function refreshTop() {
  const td = Sim.tide(s), rg = Sim.tideRange(s), rising = Sim.tide({ tick: s.tick + 1 }) > td, sn = Sim.springNeap(s);
  $('#date').textContent = Sim.dateStr(s) + ' · ' + Sim.seasonName(s) + (s.storm > 0 ? ' · storm' : '') + ' · ' + (td > rg * 0.85 ? 'high water' : td < rg * 0.15 ? 'low water' : rising ? 'tide rising' : 'tide falling') + (sn > 0.95 ? ' · spring tides' : sn < 0.7 ? ' · neap tides' : '');
  $('#coname').textContent = s.companyName + (s.sandbox ? ' · Sandbox' : '');
  $('#cash').textContent = s.sandbox ? 'Unlimited' : money(s.money); $('#cash').classList.toggle('neg', s.money < 0);
  const pf = $('#profit'); if (s.last) { pf.textContent = (s.last.profit >= 0 ? '+' : '') + money(s.last.profit); pf.className = s.last.profit >= 0 ? 'up' : 'down'; } else pf.textContent = 'not yet';
  $('#value').textContent = s.sandbox ? 'Sandbox' : money(Sim.companyValue(s));
  $('#fleet').textContent = s.ships.length + (s.stats.queued ? ` (${s.stats.queued} waiting)` : '') + (s.rivalShips && s.rivalShips.length && Sim.marketShare(s) != null ? ` · ${Math.round(Sim.marketShare(s) * 100)}% share` : '');
  const m = Sim.MILESTONES[s.milestone], prev = s.milestone ? Sim.MILESTONES[s.milestone - 1].at : 0;
  $('#msl').textContent = m ? `${s.delivered.toLocaleString()} / ${m.at.toLocaleString()} delivered: ${m.title}` : `${s.delivered.toLocaleString()} delivered`;
  $('#msbar').style.width = m ? pct(clamp((s.delivered - prev) / (m.at - prev), 0, 1)) : '100%';
}

// ---------------------------------------------------------------- toasts
function toast(t, msg, x, y) {
  if (t === 'good' || t === 'bad') sfx(t); else if (t === 'warn') sfx('err');
  const key = t + msg, box = $('#toasts'), prev = ui.toastMap.get(key);
  if (prev && prev.el.isConnected) { prev.n++; prev.el.querySelector('.n').textContent = '×' + prev.n; clearTimeout(prev.tm); prev.tm = setTimeout(() => dropToast(key), 6000); return; }
  const el = document.createElement('div'); el.className = 'toast ' + t;
  el.innerHTML = '<span></span><span class="n"></span>'; el.firstChild.textContent = msg;
  if (x != null) { el.classList.add('go'); el.title = 'Click to look'; el.onclick = () => { lookAt(x, y); dropToast(key); }; }
  box.prepend(el);
  ui.toastMap.set(key, { el, n: 1, tm: setTimeout(() => dropToast(key), t === 'bad' ? 9000 : 6000) });
  // at most four at once; the save-slot and storage notices are not among them and never pushed out
  for (let list = [...box.children].filter(e => e.id !== 'slotnote' && e.id !== 'storenote'); list.length > 4; list.pop()) {
    const old = list[list.length - 1], k = [...ui.toastMap].find(([, v]) => v.el === old); if (k) dropToast(k[0]); else old.remove();
  }
}
// every way a notification goes (timeout, click, pushed out by newer ones, a new company) forgets it too
function dropToast(key) { const v = ui.toastMap.get(key); if (!v) return; clearTimeout(v.tm); v.el.remove(); ui.toastMap.delete(key); }
function clearToasts() { for (const k of [...ui.toastMap.keys()]) dropToast(k); for (const e of [...$('#toasts').children]) if (e.id !== 'storenote') e.remove(); }   // storage stays broken across companies
function drainEvents() {
  for (const e of s.events) { if (e.t === 'month') { autosave(); continue; } toast(e.t, e.msg, e.x, e.y); }
  s.events.length = 0;
  if (s.gameOver && ui.modal !== 'over') showOver();
  // a save that could not be opened is waiting for the player's decision: no other dialog or panel stands in for that
  if (ui.unreadable && ui.modal !== 'unreadable') { openPanel(null); showUnreadable(); }
}

// ---------------------------------------------------------------- panels
// ---------------------------------------------------------------- land: buying the regions around the home coast
const IND_PLURAL = t => ({ factory: 'factories', fishery: 'fisheries', cannery: 'canneries', quarry: 'quarries', oilrig: 'oil rigs', cementworks: 'cement works', steelmill: 'steel mills' }[t] || IND[t].name.toLowerCase() + 's');
function regionLine(r) {
  const inds = Object.entries(r.inds).map(([t, n]) => n + ' ' + (n === 1 ? IND[t].name.toLowerCase() : IND_PLURAL(t))).join(', ');
  return `${r.towns.length ? r.towns.length + (r.towns.length === 1 ? ' town' : ' towns') + ' (' + r.pop.toLocaleString() + ' people)' : 'no towns'}${inds ? '; ' + inds : ''}`;
}
function landPanel() {
  if (!s.regions) return `<h2>Land</h2><p>The whole sea is yours: this company started on an open map.</p><p class="cap">Pick Regions for the next new company (Company › New sea) to start on a home coast and buy land around it.</p>`;
  const cells = Sim.REGION_GRID.map(id => {
    const r = Sim.regionInfo(s, id), cls = r.owned ? 'own' : r.canBuy ? 'buy' : 'no', sel = ui.landSel === id ? ' sel' : '';
    // on the 5 × 5 grid a million-dollar price is shortened ($3.7M) so the cells fit a phone; the full figure shows below
    const short = Sim.REGION_GRID.length > 9 && r.price >= 1e6 ? '$' + (r.price / 1e6).toFixed(r.price >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M' : money(r.price);
    return `<button class="rg ${cls}${sel}" data-rg="${esc(id)}" aria-label="${esc(r.name)}, ${r.owned ? 'yours' : money(r.price)}"><b>${esc(r.name)}</b><small>${r.owned ? 'Yours' : short}</small></button>`;
  }).join('');
  const id = ui.landSel || Sim.REGION_GRID.find(k => Sim.regionInfo(s, k).canBuy) || 'c', r = Sim.regionInfo(s, id);
  return `<h2>Land</h2>
    <p>Your company owns ${s.regions.owned.length} of the ${Sim.REGION_GRID.length} regions. Building ports, shipyards, locks and dredging needs land you own; ships sail anywhere. Land is bought outward, each region touching one you own. The first region costs ${money(Sim.LAND_PRICE)}, each of the next ${Sim.LAND_NEAR} costs ${Math.round((Sim.LAND_STEP - 1) * 100)}% more than the one before, and past that, each costs ${Math.round((Sim.LAND_STEP_FAR - 1) * 100)}% more than the one before.</p>
    <div class="rgrid${Sim.REGION_GRID.length > 9 ? ' g5' : ''}" style="--gw:${Math.round(Math.sqrt(Sim.REGION_GRID.length))}">${cells}</div>
    <h3>${esc(r.name)}</h3>
    <p>${esc(regionLine(r))}.</p>
    ${r.towns.length ? `<p class="cap">${esc(r.towns.slice(0, 8).join(', '))}${r.towns.length > 8 ? ' and others' : ''}.</p>` : ''}
    ${r.owned ? '<p class="cap">You own this region.</p>' : `<p>${money(r.price)} ${r.canBuy ? '' : '· <span class="warnline">' + esc(r.why) + '</span>'}</p>`}
    <div class="row">${r.owned ? '' : `<button class="mini primary" id="buyrg" ${r.canBuy ? '' : 'disabled'}>Buy the ${esc(r.name)}</button>`}<button class="mini" id="lookrg">Look there</button></div>
    <p class="cap">Next region: ${money(Sim.landPrice(s))}. A port near a border can serve towns and industries just over it; the land beyond is greyed until you buy it.</p>`;
}
landPanel.wire = p => {
  p.querySelectorAll('[data-rg]').forEach(b => b.onclick = () => { ui.landSel = b.dataset.rg; renderPanel(true); });
  const id = ui.landSel || Sim.REGION_GRID.find(k => s.regions && Sim.regionInfo(s, k).canBuy) || 'c';
  const buy = p.querySelector('#buyrg'); if (buy) buy.onclick = () => { const r = Sim.buyRegion(s, id); if (r.ok) { sfx('good'); refreshTop(); } else toast('bad', r.msg); renderPanel(true); };
  const look = p.querySelector('#lookrg'); if (look) look.onclick = () => { const r = Sim.regionRect(id); lookAt((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, Math.max(R.cam.dist, 70)); };
};
function regionNote(x, y) {
  if (!s.regions || Sim.owns(s, x, y)) return '';
  const r = Sim.regionInfo(s, Sim.regionAt(x, y));
  return `<p class="warnline">In the ${esc(r.name)}, which you do not own yet (${money(r.price)}).</p><div class="row"><button class="mini" data-goland="${esc(r.id)}">See it in the Land panel</button></div>`;
}
const PANELS = { routes: routesPanel, fleet: fleetPanel, finance: financePanel, board: boardPanel, chains: chainsPanel, land: landPanel, menu: menuPanel, inspect: inspectPanel };
document.querySelectorAll('[data-panel]').forEach(b => b.onclick = () => openPanel(ui.panel === b.dataset.panel ? null : b.dataset.panel));
function openPanel(name) {
  ui.panel = name; document.body.classList.toggle('panel-open', !!name);
  document.querySelectorAll('[data-panel]').forEach(b => b.classList.toggle('on', b.dataset.panel === name));
  if (name !== 'routes') R.selRoute = null;
  syncLines();
  const p = $('#panel');
  if (!name) { p.hidden = true; R.sel = null; unfoldTray(); return; }
  // on a short screen (a phone held sideways) an open tool tray leaves a panel only a strip of room, so the tray
  // folds while the panel is open and comes back when it closes. The tool, and a route being drawn, stay as they are.
  if (ui.cat) {
    const css = getComputedStyle(document.documentElement), px = v => parseFloat(css.getPropertyValue(v)) || 0;
    if (innerHeight - px('--hdr') - px('--dockh') - 16 < 240) { ui.foldedCat = ui.cat; ui.cat = null; renderToolbar(); }
  }
  p.hidden = false; renderPanel(true);
}
function unfoldTray() {
  const cat = ui.foldedCat && CATS.find(c => c.id === ui.foldedCat); ui.foldedCat = null;
  if (cat && !ui.cat && cat.tools.some(t => toolKey(t) === toolKey(ui.tool))) { ui.cat = cat.id; renderToolbar(); }
}
// what identifies a control across a refresh: its id, else its data attributes, else its text and place
function focusKey(el, root) { return { tag: el.tagName, id: el.id, data: JSON.stringify({ ...el.dataset }), text: el.textContent, n: [...root.querySelectorAll(el.tagName)].indexOf(el) }; }
function findFocus(root, k) {
  if (k.id) { const e = root.querySelector('#' + CSS.escape(k.id)); if (e) return e; }
  const all = [...root.querySelectorAll(k.tag)];
  return (k.data !== '{}' && all.find(e => JSON.stringify({ ...e.dataset }) === k.data)) || all.find(e => e.textContent === k.text) || all[k.n] || null;
}
function renderPanel(force) {
  if (!ui.panel) return;
  const p = $('#panel');
  if (!force && p.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON' && document.activeElement !== document.body) return;
  // the timed refresh leaves the panel alone while a button is held down, and when nothing in it has changed,
  // so a click never lands on a button that has just been replaced
  if (!force && ui.panelDown) return;
  const html = PANELS[ui.panel]();
  if (!force && html === ui.panelHtml && ui.panelFor === ui.panel) return;
  ui.panelHtml = html; ui.panelFor = ui.panel;
  const top = p.scrollTop, f = document.activeElement, had = p.contains(f) && f !== p ? focusKey(f, p) : null;
  p.innerHTML = '<button class="x" aria-label="Close panel">×</button>' + html;
  p.scrollTop = top;
  if (had) { const g = findFocus(p, had); if (g) g.focus({ preventScroll: true }); }
  p.querySelector('.x').onclick = () => openPanel(null);
  const w = PANELS[ui.panel].wire; if (w) w(p);
}
// how much of a producer's output your own ships loaded last month, against the 60% a carry request asks for
const carryLine = r => { const o = s.inds.find(x => x.id === r.target); if (!o || !o.lastMade) return ''; const v = (o.lastCarried || 0) / o.lastMade;
  return `<br>${bar(v / 0.6, v >= 0.6 ? 'good' : '')} ${pct(v)} carried by your ships last month`; };
const bar = (v, cls) => `<span class="meter ${cls || ''}"><i style="width:${Math.round(clamp(v, 0, 1) * 100)}%"></i></span>`;
const draftTag = d => `<span class="tag d${d}">${DRAFT_NAME[d]}</span>`;
function shipState(sh) {
  if (sh.seized) { const t = s.towns.find(x => x.id === sh.seized.town); return `Held by pirates from ${t ? t.name : 'the coast'}${sh.seized.ransom ? ', with its passengers' : ''}`; }
  const r = Sim.routeById(s, sh.route), t = r ? Sim.termById(s, r.stops[sh.si]) : null, nm = t ? t.name : '?';
  if (sh.state === 'aground') return 'Aground off ' + nm + ': waiting to be towed off';
  if (sh.state === 'dock') return sh.hold === 'full' ? 'Waiting for a full load at ' + nm : sh.hold === 'timetable' ? 'Holding to the timetable at ' + nm : 'Loading at ' + nm;
  if (sh.hold === 'tide') return 'At anchor, waiting for the tide (bound for ' + nm + ')';
  if (sh.hold === 'ice') return 'Frozen in until the thaw in April (bound for ' + nm + ')';
  if (sh.hold === 'lock') return 'Waiting at a lock (bound for ' + nm + ')';
  return sh.state === 'queue' ? 'Waiting for a berth at ' + nm : sh.state === 'lost' ? 'Cannot reach ' + nm : 'Sailing to ' + nm;
}

function routesPanel() {
  if (!s.routes.length) return `<h2>Routes</h2><p class="cap">No routes yet. Build two terminals and a shipyard on the same water, then open Routes in the dock, pick a ship and click the terminals in order.</p>`;
  return `<h2>Routes</h2><p class="cap">Profit is income minus ship running costs. Click Show to see a route on the map.</p>` + s.routes.map(r => {
    const ships = s.ships.filter(x => x.route === r.id), S = SHIPS[r.shipType];
    const stops = r.stops.map(id => { const t = Sim.termById(s, id); return t ? esc(t.name) : '?'; }).join(' → ');
    const waiting = r.stops.reduce((a, id) => { const t = Sim.termById(s, id); return a + (t ? S.carries.reduce((p, c) => p + (t.waiting[c] || 0), 0) : 0); }, 0);
    const lp = r.lastIncome - r.lastCost;
    return `<div class="rt" style="--rc:${esc(r.color)}"><b>${esc(r.name)}</b> <span class="tag">${S.name}</span>${draftTag(S.draft)}
      <div class="stops">${stops} · ${Math.round(r.len)} tiles round trip</div>
      <div>${ships.length} ship${ships.length === 1 ? '' : 's'} · last month <b class="${lp >= 0 ? 'up' : 'down'}">${money(lp)}</b> · this year's pace ${money(r.yearProfit)} · ${Math.round(waiting).toLocaleString()} waiting</div>
      ${r.pilot === false ? '<div class="cap">No pilots: a 3% chance of running aground at each call</div>' : ''}${r.timetable ? '<div class="cap">Timetabled</div>' : ''}
      <div class="row"><button class="mini primary" data-add="${esc(r.id)}">Add ship ${money(Sim.shipPrice(s, r.shipType))}</button><button class="mini" data-sell="${esc(r.id)}" ${ships.length ? '' : 'disabled'}>Sell one</button><button class="mini${ui.orders === r.id ? ' on' : ''}" data-ord="${esc(r.id)}">Orders</button><button class="mini" data-show="${esc(r.id)}">Show</button><button class="mini danger" data-del="${esc(r.id)}">Close route</button></div></div>`;
  }).join('') + (ui.orders && Sim.routeById(s, ui.orders) ? ordersBox(Sim.routeById(s, ui.orders)) : '');
}
// orders for one route: per stop, wait for a full load and which cargo to load and unload; for the route, timetable and pilots
function ordersBox(r) {
  const S = SHIPS[r.shipType], opt = (sel, cur) => `<option value="all" ${cur == null ? 'selected' : ''}>Everything</option><option value="none" ${cur && !cur.length ? 'selected' : ''}>Nothing</option>` +
    (S.carries.length > 1 ? S.carries.map(c => `<option value="${c}" ${cur && cur.length === 1 && cur[0] === c ? 'selected' : ''}>Only ${CARGO[c].name.toLowerCase()}</option>`).join('') : '');
  const gap = Sim.timetableGap(s, r);
  return `<h3 id="orders">Orders: ${esc(r.name)}</h3>
    <label class="chk"><input type="checkbox" data-opt="timetable" ${r.timetable ? 'checked' : ''}><span>Keep to a timetable: space ships evenly from the first stop${gap ? ` (about every ${(gap / Sim.TPD).toFixed(1)} days)` : ''}</span></label>
    <label class="chk"><input type="checkbox" data-opt="pilot" ${r.pilot !== false ? 'checked' : ''}><span>Take on a pilot at each call: ${money(Sim.PILOT_FEE[S.draft])} and a slower approach, instead of a ${Math.round(Sim.GROUND_RISK * 100)}% chance of running aground (${Sim.GROUND_DAYS} days lost, repairs ${Math.round(Sim.GROUND_REPAIR * 100)}% of the ship's price)</span></label>
    ${r.stops.map((id, k) => { const t = Sim.termById(s, id), o = Sim.orderOf(r, k);
      return `<div class="stop"><b>${k + 1}. ${t ? esc(t.name) : '?'}</b>
        <label class="chk"><input type="checkbox" data-full="${esc(k)}" ${o.full ? 'checked' : ''} ${o.load && !o.load.length ? 'disabled title="This stop loads nothing"' : ''}><span>Wait for a full load, up to <input type="number" class="days" data-wait="${esc(k)}" min="1" max="60" value="${esc(o.maxWait)}"> days</span></label>
        <div class="row"><label>Load <select data-load="${esc(k)}">${opt('load', o.load)}</select></label><label>Unload <select data-unload="${esc(k)}">${opt('unload', o.unload)}</select></label></div></div>`; }).join('')}
    <p class="cap">A full-load wait keeps a berth busy. Timetables need two or more ships and settle after one round trip.</p>`;
}
routesPanel.wire = p => {
  p.querySelectorAll('[data-ord]').forEach(b => b.onclick = () => { ui.orders = ui.orders === +b.dataset.ord ? null : +b.dataset.ord; renderPanel(true); const o = p.querySelector('#orders'); if (o) o.scrollIntoView({ block: 'nearest' }); });
  const r = ui.orders && Sim.routeById(s, ui.orders);
  if (r) {
    const val = v => v === 'all' ? null : v === 'none' ? [] : [v];
    p.querySelectorAll('[data-opt]').forEach(c => c.onchange = () => report(Sim.setRouteOption(s, r.id, c.dataset.opt, c.checked)));
    p.querySelectorAll('[data-full]').forEach(c => c.onchange = () => report(Sim.setOrder(s, r.id, +c.dataset.full, { full: c.checked })));
    p.querySelectorAll('[data-wait]').forEach(c => c.onchange = () => report(Sim.setOrder(s, r.id, +c.dataset.wait, { maxWait: +c.value })));
    p.querySelectorAll('[data-load]').forEach(c => c.onchange = () => report(Sim.setOrder(s, r.id, +c.dataset.load, { load: val(c.value) })));
    p.querySelectorAll('[data-unload]').forEach(c => c.onchange = () => report(Sim.setOrder(s, r.id, +c.dataset.unload, { unload: val(c.value) })));
  }
  p.querySelectorAll('[data-add]').forEach(b => b.onclick = () => report(Sim.buyShip(s, +b.dataset.add), 'Ship bought'));
  // Sell takes the route's newest ship that pirates do not hold; if they hold every one, say so
  p.querySelectorAll('[data-sell]').forEach(b => b.onclick = () => { const on = s.ships.filter(x => x.route === +b.dataset.sell), sh = on.filter(x => !x.seized).pop() || on.pop(); if (sh) report(Sim.sellShip(s, sh.id), null); });
  p.querySelectorAll('[data-show]').forEach(b => b.onclick = () => { const r = Sim.routeById(s, +b.dataset.show); R.selRoute = r.id; syncLines(); const t = Sim.termById(s, r.stops[0]); if (t) lookAt(t.x, t.y); });
  p.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { report(Sim.deleteRoute(s, +b.dataset.del), 'Route closed and its ships sold'); R.lineSig = ''; });
};
function fleetPanel() {
  const gs = (s.guards || []).filter(g => !g.owner);
  if (!s.ships.length && !gs.length) return '<h2>Fleet</h2><p class="cap">No ships yet.</p>';
  // a large fleet shows its first FLEET_PAGE ships (the list is rebuilt as ships move), and all of them on request
  const many = s.ships.length > FLEET_PAGE, shown = many && !ui.fleetAll ? s.ships.slice(0, FLEET_PAGE) : s.ships;
  return `<h2>Fleet <small>${s.ships.length} ships${gs.length ? ` · ${gs.length} coast guard` : ''}</small></h2><table><thead><tr><th>Ship</th><th class="num">Load</th><th class="num">Last month</th><th></th></tr></thead><tbody>` +
    shown.map(sh => { const S = SHIPS[sh.type], load = Sim.cargoOnBoard(sh) / S.cap, lp = sh.lastIncome - sh.lastCost;
      return `<tr><td><a href="#" data-ship="${esc(sh.id)}">${esc(sh.name)}</a><div class="cap">${esc(shipState(sh))}</div></td><td class="num">${pct(load)}</td><td class="num ${lp >= 0 ? 'up' : 'down'}">${money(lp)}</td>
        <td class="num">${sh.seized ? `<button class="mini primary" data-ransom="${esc(sh.id)}">Pay ${money(sh.seized.price)}</button>` : `<button class="mini" data-sellship="${esc(sh.id)}">Sell ${money(Sim.shipValue(s, sh))}</button>`}</td></tr>`; }).join('') + '</tbody></table>'
    + (many ? `<div class="row"><button class="mini" id="fleetall">${ui.fleetAll ? 'Show the first ' + FLEET_PAGE : 'Show all ' + s.ships.length + ' ships'}</button></div>` : '')
    + (gs.length ? `<h3>Coast guard</h3><table><tbody>${gs.map(g => `<tr><td><a href="#" data-boat="${esc(g.id)}">${esc(g.name)}</a><div class="cap">${g.mode === 'post' ? 'Posted between ' + g.posts.length + ' port' + (g.posts.length === 1 ? '' : 's') : 'On patrol'} · ${Sim.GUARDS[g.type].breaker ? (Sim.iceSeason(s) ? 'breaking ice' : 'waiting for the ice') : (g.sunk || 0) + ' sunk'}</div></td><td class="num down">${money(-(g.lastCost || 0))}</td><td class="num"><button class="mini" data-sellguard="${esc(g.id)}">Sell ${money(Sim.guardValue(s, g))}</button></td></tr>`).join('')}</tbody></table>` : '');
}
fleetPanel.wire = p => {
  const fa = p.querySelector('#fleetall'); if (fa) fa.onclick = () => { ui.fleetAll = !ui.fleetAll; renderPanel(true); };
  p.querySelectorAll('[data-ship]').forEach(a => a.onclick = e => { e.preventDefault(); select({ ship: +a.dataset.ship }); });
  p.querySelectorAll('[data-sellship]').forEach(b => b.onclick = () => report(Sim.sellShip(s, +b.dataset.sellship), null));
  p.querySelectorAll('[data-ransom]').forEach(b => b.onclick = () => report(Sim.payRansom(s, +b.dataset.ransom), null));
  p.querySelectorAll('[data-boat]').forEach(a => a.onclick = e => { e.preventDefault(); select({ boat: +a.dataset.boat }); });
  p.querySelectorAll('[data-sellguard]').forEach(b => b.onclick = () => report(Sim.sellGuard(s, +b.dataset.sellguard), null));
};
function financePanel() {
  const L = s.last, M = s.month0;
  const hist = s.history.slice(-36);
  let spark = '';
  if (hist.length > 1) {
    const vals = hist.map(h => h.money), lo = Math.min(0, ...vals), hi = Math.max(...vals, 1);
    const pts = vals.map((v, k) => `${(k / (vals.length - 1) * 300).toFixed(1)},${(58 - (v - lo) / (hi - lo) * 54).toFixed(1)}`).join(' ');
    spark = `<svg class="spark" viewBox="0 0 300 60" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#1c5d7a" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><p class="cap">Cash over the last ${hist.length} months</p>`;
  }
  const rows = (ledger) => ledger ? Sim.CARGO_KEYS.filter(k => ledger.income[k]).map(k => `<tr><td>${CARGO[k].name}</td><td class="num">${money(ledger.income[k])}</td></tr>`).join('') : '';
  return `<h2>Finance</h2>
    <p class="big">${money(s.money)} <small>cash · company value ${money(Sim.companyValue(s))}</small></p>
    ${spark}
    <h3>Bank loan</h3>
    <p>${money(s.loan)} of ${money(Sim.LOAN_MAX)} borrowed · interest ${(6 * Sim.intensity(s)).toFixed(1)}% a year (${money(s.loan * 0.005 * Sim.intensity(s))} a month)</p>
    ${Sim.intensity(s) < 1 ? `<p class="cap"><b>${Sim.gentle(s) ? 'Gentle start' : 'Gentle start fading'}.</b> ${Sim.gentle(s) ? `Until ${Sim.MONTHS[Sim.GENTLE_MONTHS % 12]} ${Sim.START_YEAR + Math.floor(Sim.GENTLE_MONTHS / 12)}: starter ships cost 40% less, running costs are 30% lower, loans are interest-free and the bank won't call in a maxed-out loan.` : `Discounts are ${Math.round((1 - Sim.intensity(s)) * 100)}% of their start-up size and fade out by ${Sim.MONTHS[(Sim.GENTLE_MONTHS + Sim.RAMP_MONTHS) % 12]} ${Sim.START_YEAR + Math.floor((Sim.GENTLE_MONTHS + Sim.RAMP_MONTHS) / 12)}.`}</p>` : ''}
    <div class="row"><button class="mini primary" id="borrow" ${s.loan >= Sim.LOAN_MAX ? 'disabled' : ''}>Borrow ${money(Sim.LOAN_STEP)}</button><button class="mini" id="repay" ${s.loan <= 0 ? 'disabled' : ''}>Repay ${money(Sim.LOAN_STEP)}</button></div>
    <h3>Last month</h3>
    ${L ? `<table><tbody>${rows(L) || '<tr><td colspan="2" class="cap">No deliveries</td></tr>'}
      ${L.fees ? `<tr><td>Dock fees from rival lines</td><td class="num up">${money(L.fees)}</td></tr>` : ''}${L.guardFees ? `<tr><td>Coast guard fees from rival lines</td><td class="num up">${money(L.guardFees)}</td></tr>` : ''}
      <tr><td>Ship running costs</td><td class="num down">−${money(L.run).slice(1)}</td></tr><tr><td>Terminal upkeep</td><td class="num down">−${money(L.upkeep).slice(1)}</td></tr>${L.pilots ? `<tr><td>Pilots</td><td class="num down">−${money(L.pilots).slice(1)}</td></tr>` : ''}${L.repairs ? `<tr><td>Repairs after groundings</td><td class="num down">−${money(L.repairs).slice(1)}</td></tr>` : ''}${L.guards ? `<tr><td>Coast guard running costs</td><td class="num down">−${money(L.guards).slice(1)}</td></tr>` : ''}${L.guardPaid ? `<tr><td>Coast guard fees to rival lines</td><td class="num down">−${money(L.guardPaid).slice(1)}</td></tr>` : ''}${L.ransoms ? `<tr><td>Ransoms paid to pirates</td><td class="num down">−${money(L.ransoms).slice(1)}</td></tr>` : ''}${L.stolen ? `<tr><td class="cap">Cargo taken by pirates (lost income)</td><td class="num cap">${money(L.stolen)}</td></tr>` : ''}<tr><td>Interest</td><td class="num down">−${money(L.interest).slice(1)}</td></tr>
      <tr><td><b>Operating profit</b></td><td class="num ${L.profit >= 0 ? 'up' : 'down'}"><b>${money(L.profit)}</b></td></tr>
      ${L.grants ? `<tr><td>Grants and rewards</td><td class="num up">${money(L.grants)}</td></tr>` : ''}${L.purchases ? `<tr><td>Ships bought</td><td class="num">${money(L.purchases)}</td></tr>` : ''}${L.sales ? `<tr><td>Ships sold</td><td class="num">${money(L.sales)}</td></tr>` : ''}${L.building ? `<tr><td>Building and dredging</td><td class="num">${money(L.building)}</td></tr>` : ''}${L.refunds ? `<tr><td>Refunds for buildings demolished or lost to the sea</td><td class="num up">${money(L.refunds)}</td></tr>` : ''}</tbody></table>` : '<p class="cap">The first month is still running.</p>'}
    <h3>This month so far</h3><table><tbody>${rows(M) || '<tr><td colspan="2" class="cap">No deliveries yet</td></tr>'}</tbody></table>
    <h3>Rival lines</h3>
    ${(() => { const P = Sim.pressure(s), nx = Sim.PRESSURE[(s.pressure || 0) + 1], size = Sim.companySize(s);
      return `<p class="cap">Competition: <b>${esc(P.name)}</b>, level ${(s.pressure || 0) + 1} of ${Sim.PRESSURE.length}. Up to ${P.rivals} rival lines with ${P.services} services each, looking for new ones every ${P.every} months.${nx ? ` The next level, ${esc(nx.name.toLowerCase())}, comes at ${nx.units.toLocaleString()} units delivered (now ${size.units.toLocaleString()}), ${nx.pax.toLocaleString()} passengers carried (now ${Math.round(size.pax).toLocaleString()}) or ${money(nx.value)} company value (now ${money(size.value)}), whichever is first.` : ' This is the highest level.'}</p>`; })()}
    ${(s.rivals || []).filter(r => r.routes.length).length ? `<table><thead><tr><th>Line</th><th>Services</th><th class="num">Moved last month</th></tr></thead><tbody>${s.rivals.filter(r => r.routes.length).map(r => `<tr><td><span class="k" style="background:${esc(r.color)}"></span>${esc(r.name)}</td><td>${r.routes.map(x => esc(x.name)).join(', ')}</td><td class="num">${(r.lastDelivered || 0).toLocaleString()}</td></tr>`).join('')}</tbody></table>
      <p class="cap">Your share of cargo moved last month: <b>${Sim.marketShare(s) == null ? 'none moved yet' : Math.round(Sim.marketShare(s) * 100) + '%'}</b>. Rivals take up to half of the cargo waiting at the terminals they call at, and use your berths.</p>`
      : `<p class="cap">${Sim.gentle(s) ? 'No rivals during the gentle start. After it, other lines may start services between your terminals.' : 'No rival lines call at your terminals right now.'}</p>`}
    <label class="field">Your fares <select id="fare">${Sim.FARES.map((f, k) => `<option value="${k}" ${k === (s.fareLevel == null ? 1 : s.fareLevel) ? 'selected' : ''}>${f.name}: ${f.pay === 1 ? 'standard pay' : (f.pay > 1 ? '+' : '−') + Math.round(Math.abs(f.pay - 1) * 100) + '% pay'}, ${f.pull === 1 ? 'standard' : f.pull > 1 ? 'more' : 'less'} pull on shared cargo</option>`).join('')}</select></label>
    <p class="cap">Where your terminals share a producer with a rival's, the cargo splits by how often each line calls and what it charges. Low fares win more of it; high fares earn more on what you carry.</p>
    <label class="field">Dock fee for rival ships <select id="fee">${Sim.DOCK_FEES.map((f, k) => `<option value="${k}" ${k === (s.dockFee == null ? 1 : s.dockFee) ? 'selected' : ''}>${f.name}: $${f.call} a call + ${Math.round(f.share * 100)}% of takings</option>`).join('')}</select></label>
    <p class="cap">A high fee earns more per call, but puts most new rivals off and makes existing services lose money sooner.</p>
    <p class="cap">Pay depends on distance and speed: cargo earns its rate per tile between terminals, and loses 2% a day once it is slower than that cargo's grace period.</p>`;
}
financePanel.wire = p => { p.querySelector('#fare').onchange = e => report(Sim.setFareLevel(s, +e.target.value), 'Fares set'); p.querySelector('#fee').onchange = e => report(Sim.setDockFee(s, +e.target.value), 'Dock fee set'); p.querySelector('#borrow').onclick = () => report(Sim.borrow(s, Sim.LOAN_STEP), 'Borrowed'); p.querySelector('#repay').onclick = () => report(Sim.repay(s, Sim.LOAN_STEP), 'Repaid'); };
boardPanel.wire = p => { p.querySelectorAll('[data-goto]').forEach(a => a.onclick = () => { const [x, y] = a.dataset.goto.split(',').map(Number); lookAt(x + 0.5, y + 0.5); setOverlay('coast'); select({ x, y }); }); p.querySelectorAll('[data-town]').forEach(a => a.onclick = e => { e.preventDefault(); const t = s.towns.find(x => x.id === +a.dataset.town); if (t) { lookAt(t.x + 0.5, t.y + 0.5); select({ x: t.x, y: t.y }); } }); const b = p.querySelector('#showguide'); if (b) b.onclick = () => { Sim.setGuide(s, true); ui.guideKey = null; renderPanel(true); }; };
// what the sea is doing to the company's coast: shore it will take next January, and dredged channels silting up
function coastBox() {
  if (!Sim.coastalOn(s, 'erosion') && !Sim.coastalOn(s, 'silt')) return '';
  const mine = (s.erode || []).map(e => ({ e, t: s.terms.find(t => !t.builtin && !t.owner && t.x === e.i % N && t.y === ((e.i / N) | 0)) })).filter(q => q.t);
  const owned = (s.erode || []).filter(e => Sim.owns(s, e.i % N, (e.i / N) | 0)).length;
  let silting = 0; for (let i = 0; i < N * N; i++) if (s.dredged[i] && s.depth[i] > 0.2) silting++;
  const rows = [];
  if (Sim.coastalOn(s, 'erosion')) {
    if (s.month < Sim.ERODE_FROM) rows.push(`<p class="cap">From ${Sim.dateStr({ month: Sim.ERODE_FROM })} the sea starts wearing the coast away: each January it marks stretches of exposed shore and takes them a year later, unless a seawall guards them.</p>`);
    else rows.push(`<p>${owned} stretch${owned === 1 ? '' : 'es'} of your shore will be lost to the sea in ${Sim.dateStr({ month: Math.floor(s.month / 12) * 12 + 12 })}.${owned ? ' See them with the Coastal change overlay.' : ''}</p>`);
    for (const { t } of mine) rows.push(`<div class="req"><b>${esc(t.name)} stands on that shore</b><small>A seawall on the next tile along the shore saves it · <button class="mini" data-goto="${t.x},${t.y}">Show</button></small></div>`);
  }
  if (Sim.coastalOn(s, 'silt') && silting) rows.push(`<p class="cap">${silting} tile${silting === 1 ? '' : 's'} of dredged water ${silting === 1 ? 'is' : 'are'} silting back up. Dredging silted water again costs half.</p>`);
  return `<h3>The coast</h3>${rows.join('')}`;
}
function boardPanel() {
  const m = Sim.MILESTONES[s.milestone], prev = s.milestone ? Sim.MILESTONES[s.milestone - 1].at : 0;
  return `<h2>Harbour board</h2>
    ${scenarioBox()}${guideBox()}
    <h3>Open requests</h3>
    ${s.requests.length ? s.requests.map(r => { const left = r.deadline - s.month;
      const town = Sim.requestTown(s, r), tm = town && town.misses ? ` · ${esc(town.name)} has ${esc(town.misses)} missed` : '';
      return `<div class="req"><b>${esc(r.text)}</b>${r.key === 'deliver' ? `<br>${bar(r.got / r.n, 'good')} ${Math.round(r.got)} / ${esc(r.n)}` : r.key === 'carry' ? carryLine(r) : ''}<small>Reward ${money(r.reward)} · ${left} month${left === 1 ? '' : 's'} left${tm}</small></div>`; }).join('') : '<p class="cap">No requests right now. The board posts new ones each month.</p>'}
    ${patienceBox()}
    ${coastBox()}
    <h3>Milestones</h3>
    ${m ? `<p>${esc(m.title)}: ${s.delivered.toLocaleString()} of ${m.at.toLocaleString()} units delivered ${bar((s.delivered - prev) / (m.at - prev))}</p>` : '<p>Every milestone reached.</p>'}
    <ol class="ms2">${Sim.MILESTONES.map((x, k) => `<li class="${k < s.milestone ? 'done' : ''}">${x.at.toLocaleString()} delivered · ${esc(x.title)}: ${esc(x.unlocks)} · grant ${money(x.grant)}</li>`).join('')}</ol>
    ${challengesBox()}
    ${s.requestLog.length ? `<h3>Recent decisions</h3><ul class="log">${s.requestLog.map(l => `<li class="${l.ok ? 'ok' : 'bad'}">${l.ok ? 'Met' : 'Missed'}: ${esc(l.text)} <span class="cap">${esc(l.date)}</span></li>`).join('')}</ul>` : ''}`;
}
function patienceBox() {
  if (s.scenario) return '';
  const ts = s.towns.filter(t => t.misses).sort((a, b) => b.misses - a.misses); if (!ts.length) return '';
  return `<h3>Towns losing patience</h3><p class="cap">Each missed request counts against its town (or the town nearest its industry). At ${Sim.PIRATE_AT} a town turns to piracy; meeting its requests brings the count down, and at zero its pirates give up.</p>
    <ul class="plain">${ts.map(t => `<li><a href="#" data-town="${esc(t.id)}">${esc(t.name)}</a>: ${esc(t.misses)} missed ${bar(Math.min(1, t.misses / Sim.PIRATE_AT), t.pirates ? 'bad' : '')}${t.pirates ? ` <b class="down">pirates: ${s.pirates.filter(p => p.town === t.id).length} boat${s.pirates.filter(p => p.town === t.id).length === 1 ? '' : 's'}</b>` : ''}</li>`).join('')}</ul>`;
}
function scenarioBox() {
  const st = Sim.scenarioStatus(s); if (!st) return '';
  return `<div class="req"><b>Scenario: ${esc(st.name)}</b><small>${esc(st.brief)}</small><p>${esc(st.goal)}: ${pct(st.progress)} ${bar(st.progress, 'good')}</p>
    <small>${st.done ? 'Won. Keep sailing if you like.' : st.failed ? 'Lost: the deadline passed.' : `${st.monthsLeft} month${st.monthsLeft === 1 ? '' : 's'} left`}</small></div>`;
}
function guideBox() {
  const g = s.guide; if (!g || g.off) return '';
  const next = Sim.guideNext(s);
  return `<h3>First steps ${g.done.length} of ${Sim.GUIDE.length}</h3>${g.hidden && next ? '<div class="row"><button class="mini" id="showguide">Show the First steps card</button></div>' : ''}<ol class="ms2">${Sim.GUIDE.map(st => `<li class="${g.done.includes(st.id) ? 'done' : ''}">${esc(Sim.stepText(s, st))}${next === st ? `<small class="block">${esc(st.hint(s))}</small>` : ''}</li>`).join('')}</ol>`;
}
function challengesBox() {
  const done = c => s.challenges && s.challenges[c.id];
  const list = cs => `<ul class="log">${cs.map(c => `<li class="${done(c) ? 'ok' : ''}"><b>${esc(c.name)}</b>: ${esc(c.text)}${done(c) ? ` <span class="cap">${esc(s.challenges[c.id])}</span>` : ''}</li>`).join('')}</ul>`;
  const reg = Sim.CHALLENGES.filter(c => !c.hard), hard = Sim.CHALLENGES.filter(c => c.hard), n = cs => cs.filter(done).length;
  return `<h3>Challenges</h3><p class="cap">Optional goals, checked once a month. ${n(reg)} of ${reg.length} done.</p>${list(reg)}
    <h3>Hard challenges</h3><p class="cap">For a very large company or many years of play. ${n(hard)} of ${hard.length} done.</p>${list(hard)}`;
}
// the chain diagram: what each kind of industry made and shipped last month, and where cargo went
function chainsPanel() {
  const sum = Sim.chainSummary(s), I = sum.inds, D = sum.delivered;
  const chip = (x, y, title, k, col) => { const st = k === 'towns' ? `${sum.towns.pop.toLocaleString()} people` : I[k] ? `×${I[k].n}${IND[k].base ? ` · ${I[k].made ? pct(I[k].moved / I[k].made) : '0%'} out` : ''}` : 'none yet';
    return `<g><rect x="${x}" y="${y}" width="68" height="36" rx="6" fill="var(--paper)" stroke="${col}" stroke-width="2"/><text x="${x + 34}" y="${y + 15}" text-anchor="middle" class="t1">${esc(title)}</text><text x="${x + 34}" y="${y + 29}" text-anchor="middle" class="t2">${esc(st)}</text></g>`; };
  const arrow = (x, y, c) => { const v = Math.round(D[c] || 0); return `<line x1="${x}" y1="${y + 18}" x2="${x + 16}" y2="${y + 18}" stroke="${CARGO[c].color}" stroke-width="${2 + Math.min(5, v / 200)}" stroke-opacity="${v ? 1 : 0.35}" marker-end="url(#ah)"/><text x="${x + 8}" y="${y + 8}" text-anchor="middle" class="t3">${v ? v.toLocaleString() : ''}</text>`; };
  const rows = [[['Mines', 'mine'], 'ore', ['Steel mills', 'steelmill'], 'steel', ['Factories', 'factory'], 'goods', ['Towns', 'towns']],
    [['Forests', 'forest'], 'timber', ['Factories', 'factory'], 'goods', ['Towns', 'towns']], [['Forests', 'forest'], 'timber', ['Sawmills', 'sawmill'], 'lumber', ['Towns', 'towns']],
    [['Quarries', 'quarry'], 'stone', ['Cement works', 'cementworks'], 'cement', ['Towns', 'towns']], [['Fisheries', 'fishery'], 'fish', ['Canneries', 'cannery'], 'food', ['Towns', 'towns']], [['Oil rigs', 'oilrig'], 'oil', ['Refineries', 'refinery'], 'fuel', ['Towns', 'towns']], [['Farms', 'farm'], 'food', ['Towns', 'towns']]];
  const svg = `<svg class="chain" viewBox="0 0 356 ${rows.length * 50 + 4}" role="img" aria-label="Supply chain diagram"><defs><marker id="ah" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L6 3L0 6z" fill="#7d8b99"/></marker></defs>
    ${rows.map((row, ri) => { let x = 2, out = ''; const y = ri * 50 + 2;
      for (const it of row) { if (typeof it === 'string') { out += arrow(x, y, it); x += 16; } else { out += chip(x, y, it[0], it[1], it[1] === 'towns' ? CARGO.pax.color : CARGO[IND[it[1]].makes].color); x += 68; } x += 4; }
      return out; }).join('')}</svg>`;
  return `<h2>Supply chains</h2><p class="cap">Last month's production and how much of it ships carried. Line thickness shows what you delivered.</p>${svg}
    <table><thead><tr><th>Delivered last month</th><th class="num">Units</th></tr></thead><tbody>${Sim.CARGO_KEYS.filter(c => D[c]).map(c => `<tr><td><span class="k" style="background:${CARGO[c].color}"></span> ${CARGO[c].name}</td><td class="num">${Math.round(D[c]).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="2" class="cap">Nothing yet</td></tr>'}</tbody></table>
    <p class="cap">Steel mills turn ore into steel, which factories turn into more goods than ore alone. Sawmills make lumber and cement works make cement, which towns build with. Canneries turn fish into food. Towns take goods, food, fuel, cement and lumber. Choose the Supply chains overlay to see the links on the map.</p>`;
}
function inspectPanel() {
  const html = inspectBody(), sel = ui.sel, xy = sel && (sel.ship || sel.boat ? null : sel);
  if (!xy || xy.x == null) return html;
  const note = regionNote(xy.x, xy.y), cut = html.indexOf('</h2>');
  return note && cut >= 0 ? html.slice(0, cut + 5) + note + html.slice(cut + 5) : html + note;
}
function boatBody(id) {
  const g = (s.guards || []).find(x => x.id === id);
  if (g) {
    const G = Sim.GUARDS[g.type], rv = g.owner && s.rivals.find(r => r.id === g.owner);
    const orders = g.mode === 'post' ? `Posted between ${g.posts.map(p => { const t = Sim.termById(s, p); return t ? esc(t.name) : '?'; }).join(', ')}` : 'Patrolling within 10 tiles of a stretch of water';
    const doing = g.state === 'chase' ? 'Chasing a pirate boat' : g.state === 'wait' ? 'Keeping watch' : 'On patrol';
    if (rv) return `<h2>${esc(g.name)}</h2><p><span class="k" style="background:${esc(rv.color)}"></span> A ${esc(G.name.toLowerCase())} of ${esc(rv.name)}. It fails to stop pirates ${Math.round(G.fail * 100)}% of the time.</p><p>${orders}. ${doing}.</p>
      <p class="cap">It guards any ship within ${Sim.PROTECT_RANGE} tiles, yours included. When it drives pirates off one of your ships you pay ${esc(rv.name)} 5% of the ship's value and its cargo; when it frees one, 5% of the ship's value.</p>
      <div class="row"><button class="mini" id="follow">${ui.follow === g.id ? 'Stop following' : 'Follow with the camera'}</button></div>`;
    if (G.breaker) return `<h2>${esc(g.name)}</h2><p>${G.name} ${draftTag(G.draft)} · speed ${G.speed} tiles a tick · breaks a lane about ${Math.round(Sim.ICE_LANE.radius * 2)} tiles wide</p><p>${orders}. ${Sim.iceSeason(s) ? 'Breaking ice' : 'Waiting for the winter ice'}.</p>
      <table><tbody><tr><td>Running cost last month</td><td class="num">${money(g.lastCost || 0)}</td></tr><tr><td>Resale value</td><td class="num">${money(Sim.guardValue(s, g))}</td></tr></tbody></table>
      <p class="cap">The lane it breaks freezes again ${Sim.ICE_LANE.days} days after it last passed, so a route it sails at least once a month stays open. It does not fight pirates or guard ships.</p>
      <div class="row"><button class="mini" id="follow">${ui.follow === g.id ? 'Stop following' : 'Follow with the camera'}</button><button class="mini" id="gorders">New orders</button><button class="mini danger" id="gsell">Sell</button></div>`;
    return `<h2>${esc(g.name)}</h2><p>${G.name} ${draftTag(G.draft)} · sees ${G.sight} tiles · speed ${G.speed} tiles a tick · ${G.fail ? `fails ${Math.round(G.fail * 100)}% of the time` : 'never fails'}</p><p>${orders}. ${doing}.</p>
      <table><tbody><tr><td>Pirate boats sunk</td><td class="num">${esc(g.sunk || 0)}</td></tr><tr><td>Running cost last month</td><td class="num">${money(g.lastCost || 0)}</td></tr><tr><td>Resale value</td><td class="num">${money(Sim.guardValue(s, g))}</td></tr></tbody></table>
      <p class="cap">Ships within ${Sim.PROTECT_RANGE} tiles of it are guarded. A rival line pays you 5% of the value of a ship and cargo it saves for them.</p>
      <div class="row"><button class="mini" id="follow">${ui.follow === g.id ? 'Stop following' : 'Follow with the camera'}</button><button class="mini" id="gorders">New orders</button><button class="mini danger" id="gsell">Sell</button></div>`;
  }
  const p = (s.pirates || []).find(x => x.id === id);
  if (!p) return '<h2>Gone</h2><p class="cap">This boat is no longer on the water.</p>';
  const t = s.towns.find(x => x.id === p.town), prize = p.prize ? anyShip(p.prize) : null, target = p.target ? anyShip(p.target) : null;
  const doing = prize ? `${p.state === 'anchor' ? 'At anchor off ' + esc(t ? t.name : 'its town') + ', holding' : 'Taking home'} ${esc(prize.owner ? 'a ship of ' + (s.rivals.find(r => r.id === prize.owner) || { name: 'a rival line' }).name : prize.name)}`
    : p.state === 'chase' && target ? `Chasing ${esc(target.owner ? 'a ship of ' + (s.rivals.find(r => r.id === target.owner) || { name: 'a rival line' }).name : target.name)}` : p.state === 'flee' ? 'Fleeing a coast guard ship' : 'Looking for a loaded cargo ship';
  return `<h2>Pirate boat</h2><p>From ${esc(t ? t.name : 'the coast')}, which has missed ${t ? esc(t.misses || 0) : '?'} harbour board requests.</p><p>${doing}.</p>
    <p class="cap">Pirates raid loaded cargo ships near their town and hold them until they are bought back. A coast guard ship that reaches this boat sinks it and frees what it holds. Meeting ${esc(t ? t.name : 'the town')}'s requests on the harbour board brings its count down; at zero its pirates give up.</p>
    <div class="row"><button class="mini" id="follow">${ui.follow === p.id ? 'Stop following' : 'Follow with the camera'}</button></div>`;
}
function inspectBody() {
  const sel = ui.sel; if (!sel) return '<h2>Inspect</h2><p class="cap">Click the sea, a ship, a town, an industry or a terminal.</p>';
  if (sel.boat) return boatBody(sel.boat);
  if (sel.ship) {
    const rival = (s.rivalShips || []).find(x => x.id === sel.ship);
    if (rival) {
      const rv = s.rivals.find(r => r.id === rival.owner), r = Sim.routeOf(s, rival), S = SHIPS[rival.type];
      const t = r ? Sim.termById(s, r.stops[rival.si]) : null;
      return `<h2>${esc(rv ? rv.name : 'A rival line')}</h2><p>${S.name} ${draftTag(S.draft)} · ${S.cap} ${S.kind === 'pax' ? 'passengers' : 'capacity'}</p>
        <p>${r ? 'On its ' + esc(r.name) + ' service' : 'Between services'}${t ? (rival.state === 'dock' ? ', loading at ' + esc(t.name) : ', bound for ' + esc(t.name)) : ''}.</p>
        <p class="cap">A rival line's ship. Rivals pay your dock fee when they call at your terminals; Finance sets it.</p>
        <div class="row"><button class="mini" id="follow">${ui.follow === rival.id ? 'Stop following' : 'Follow with the camera'}</button></div>`;
    }
    const sh = Sim.shipById(s, sel.ship); if (!sh) return '<h2>Ship</h2><p class="cap">This ship has been sold.</p>';
    const S = SHIPS[sh.type], r = Sim.routeById(s, sh.route), load = Sim.cargoOnBoard(sh);
    const byC = {}; for (const pk of sh.cargo) byC[pk.c] = (byC[pk.c] || 0) + pk.amt;
    return `<h2>${esc(sh.name)}</h2><p>${S.name} ${draftTag(S.draft)} · ${S.cap} ${S.kind === 'pax' ? 'passengers' : 'capacity'} · speed ${S.speed} tiles a tick</p>
      <p class="${sh.state === 'lost' || sh.state === 'aground' || sh.seized ? 'warnline' : ''}">${esc(shipState(sh))}${sh.state === 'queue' ? ` (${Math.round(sh.wait / Sim.TPD)} days)` : ''}</p>
      ${sh.seized ? `<p class="cap">They want ${money(sh.seized.price)}${sh.seized.ransom ? ' in ransom for the passengers and ship' : ' to give the ship back'}. A coast guard ship that sinks their boat frees it for nothing.</p><div class="row"><button class="mini primary" id="ransom" ${sh.seized.price > s.money ? 'disabled' : ''}>Pay ${money(sh.seized.price)}</button></div>` : ''}
      <p>On board: ${load ? Object.entries(byC).map(([c, a]) => `${Math.round(a)} ${CARGO[c].unit} of ${CARGO[c].name.toLowerCase()}`).join(', ') : 'empty'} ${bar(load / S.cap)}</p>
      <table><tbody><tr><td>Route</td><td class="num">${r ? esc(r.name) : 'none'}</td></tr><tr><td>Income last month</td><td class="num">${money(sh.lastIncome)}</td></tr><tr><td>Running cost last month</td><td class="num">${money(sh.lastCost)}</td></tr>
      <tr><td>This year's pace</td><td class="num ${sh.yearProfit >= 0 ? 'up' : 'down'}">${money(sh.yearProfit)}</td></tr><tr><td>Resale value</td><td class="num">${money(Sim.shipValue(s, sh))}</td></tr></tbody></table>
      <div class="row"><button class="mini" id="follow">${ui.follow === sh.id ? 'Stop following' : 'Follow with the camera'}</button><button class="mini danger" id="sell">Sell</button></div>`;
  }
  const e = Sim.entityAt(s, sel.x, sel.y), i = sel.y * N + sel.x;
  if (e && e.kind === 'lock') {
    const lk = e.o;
    return `<h2>${esc(lk.name)}</h2><p>A lock through the rapids for small craft and coastal ships. It takes one ship at a time.</p>
      <table><tbody><tr><td>Ships through, all time</td><td class="num">${lk.passes.toLocaleString()}</td></tr><tr><td>Last month</td><td class="num">${(lk.lastPasses || 0).toLocaleString()}</td></tr><tr><td>Waiting now</td><td class="num">${lk.queue.length}</td></tr><tr><td>Upkeep</td><td class="num">${money(Sim.LOCK.upkeep)} a month</td></tr></tbody></table>`;
  }
  if (e && e.kind === 'defence') {
    const D = Sim.DEFENCES[e.o.type];
    return `<h2>${esc(e.o.name)}</h2><p class="cap">${D.name} · ${money(D.upkeep)} a month</p><p>${esc(DEFENCE_USE[e.o.type])}</p>
      ${Sim.coastalOn(s, 'erosion') ? '' : '<p class="cap">The coast does not erode in this company, so it guards nothing yet; a breakwater still shelters ships in storms.</p>'}
      <div class="row"><button class="mini" id="ddemo">Demolish (25% refund)</button></div>`;
  }
  if (e && e.kind === 'stack') return `<h2>Sea stack</h2><p>A column of rock standing in the sea, left where the waves cut through a headland.</p><p class="cap">No ship passes it. Stacks stand off rocky headlands; from the eleventh year, when the sea wears a high headland away, it can leave a new one behind.</p>`;
  if (e && e.kind === 'rapids') return `<h2>Rapids</h2><p>White water over rock. No ship can pass.</p><p class="cap">Build › Lock, on the middle of the river, opens it to small craft and coastal ships for ${money(Sim.LOCK.cost)}.</p>`;
  if (e && e.kind === 'term' && e.o.owner) {
    const t = e.o, rv = s.rivals.find(r => r.id === t.owner), c = Sim.catchment(s, t);
    return `<h2>${esc(t.name)}</h2><p><span class="k" style="background:${esc(rv ? rv.color : '#888')}"></span> A cargo terminal of ${esc(rv ? rv.name : 'a rival line')}.</p>
      <p>Reaches: ${c.inds.map(o => esc(o.name)).join(', ') || 'nothing'}</p>
      <p class="cap">Where your terminals reach the same producer, cargo splits by how often each line calls and what it charges (Finance › Your fares). It closes when no service of theirs uses it.</p>`;
  }
  if (e && e.kind === 'term') {
    const t = e.o, c = Sim.catchment(s, t), cls = Sim.depthClass(t.berthDepth);
    const fits = Object.values(SHIPS).filter(S => Sim.berthFits(s, t, S.draft) && (t.type === 'depot' || (S.kind === 'pax') === (t.type === 'paxterm'))).map(S => S.name);
    const routes = s.routes.filter(r => r.stops.includes(t.id));
    const acc = Sim.CARGO_KEYS.filter(k => Sim.accepts(s, t, k)).map(k => CARGO[k].name), sup = Sim.CARGO_KEYS.filter(k => Sim.supplies(s, t, k)).map(k => CARGO[k].name);
    const wait = Object.entries(t.waiting).filter(([, v]) => v >= 1);
    return `<h2>${esc(t.name)}</h2><p>${BUILD[t.type].name} · berth ${t.berthDepth.toFixed(1)} deep ${draftTag(Math.max(1, cls))} · ${esc(t.berths)} berth${t.berths > 1 ? 's' : ''}${t.deep ? ' · deep-water' : ''}</p>
      <p class="cap">${t.type === 'depot' ? 'Ships that can set out from here: ' : 'Ships that can call here: '}${fits.length ? fits.join(', ') : 'none'}</p>
      ${t.type !== 'depot' ? `<h3>Catchment</h3><p>${[...c.towns.map(o => `${esc(o.name)} (${o.pop.toLocaleString()})`), ...c.inds.map(o => esc(o.name))].join(', ') || 'Nothing in reach'}</p>
      <p>Supplies: ${sup.join(', ') || 'nothing'} · Accepts: ${acc.join(', ') || 'nothing'}</p>
      <h3>Waiting to be carried</h3><p>${wait.length ? wait.map(([k, v]) => `${Math.round(v)} ${CARGO[k].unit} of ${CARGO[k].name.toLowerCase()}`).join(', ') : 'Nothing waiting. Cargo appears once a route with a suitable ship calls here.'}</p>
      <p>${t.queue.length ? `<span class="warnline">${t.queue.length} ship${t.queue.length > 1 ? 's' : ''} waiting for a berth: add a berth.</span>` : `${t.docked.length} of ${esc(t.berths)} berths in use.`}</p>
      <p class="cap">Routes calling: ${routes.map(r => esc(r.name)).join(', ') || 'none'}</p>
      <div class="row"><button class="mini" id="berth" ${t.berths >= Sim.maxBerths(s) ? 'disabled' : ''}>Add berth ${money(Sim.BERTH_COST)}</button><button class="mini" id="deep" ${t.deep || !Sim.unlockedAt(s, Sim.DEEP_BERTH_UNLOCK) ? 'disabled' : ''}>${t.deep ? 'Deep-water berth built' : Sim.unlockedAt(s, Sim.DEEP_BERTH_UNLOCK) ? 'Deep-water berth ' + money(Sim.DEEP_BERTH_COST) : 'Deep berths unlock at ' + Sim.DEEP_BERTH_UNLOCK.toLocaleString()}</button></div>` : ''}
      <div class="row"><button class="mini danger" id="demo">Demolish</button></div>`;
  }
  if (e && e.kind === 'town') {
    const t = e.o, ls = t.lastServed || { pax: 0, goods: 0, food: 0 };
    const serving = s.terms.filter(x => !x.builtin && x.type !== 'depot' && Sim.catchment(s, x).towns.includes(t));
    return `<h2>${esc(t.name)}</h2><p class="big">${t.pop.toLocaleString()} <small>people · growing ${(t.growth * 100).toFixed(1)}% a month</small></p>
      <table><tbody><tr><td>Passengers made last month</td><td class="num">${(t.lastMade || 0).toLocaleString()}</td></tr><tr><td>…of which taken to a pier</td><td class="num">${(t.lastMovedPax || 0).toLocaleString()}</td></tr>
      <tr><td>Passengers arriving</td><td class="num">${Math.round(ls.pax * 2).toLocaleString()}</td></tr>${Sim.TOWN_CARGO.map(c => `<tr><td>${CARGO[c].name} delivered</td><td class="num">${Math.round(ls[c] || 0).toLocaleString()}</td></tr>`).join('')}</tbody></table>
      <p class="cap">Towns grow faster with passenger service, goods, food, fuel (double in winter), and the building materials cement and lumber. They accept passengers at piers, and goods, food, fuel, cement and lumber at docks.</p>
      <p class="cap">Served by: ${serving.map(x => esc(x.name)).join(', ') || 'nobody yet'}</p>`;
  }
  if (e && e.kind === 'ind') {
    const o = e.o, D = IND[o.type], cname = k => CARGO[k].name.toLowerCase(), amt = (v, k) => `${Math.round(v).toLocaleString()} ${CARGO[k].unit}`;
    const own = s.terms.filter(t => (t.builtin && t.ind === o.id) || (!t.builtin && t.type === 'cargoterm' && Sim.catchment(s, t).inds.includes(o)));
    const servedBy = own.map(t => { const rs = s.routes.filter(r => r.stops.includes(t.id)); return `<li>${esc(t.name)}${rs.length ? ' · ' + rs.map(r => esc(r.name)).join(', ') : ' · <span class="dim">no route calls here yet</span>'}</li>`; }).join('');
    const names = list => { const n = new Map(); for (const x of list) n.set(x.name, (n.get(x.name) || 0) + 1); return [...n].map(([k, c]) => esc(k) + (c > 1 ? ' ×' + c : '')).join(', '); };
    const buyers = k => { const parts = []; const inds = s.inds.filter(x => (IND[x.type].accepts || []).includes(k)); if (inds.length) parts.push(names(inds)); if (Sim.TOWN_CARGO.includes(k)) parts.push('every town with a cargo terminal'); return parts.join(', ') || 'nobody yet'; };
    const sm = Sim.seasonMult(s, D.makes);
    const inputs = D.base ? '' : `<h3>Takes</h3><table><thead><tr><th>Cargo</th><th class="num">Makes per unit</th><th class="num">Received last month</th></tr></thead><tbody>${D.accepts.map(k => `<tr><td><span class="k" style="background:${CARGO[k].color}"></span>${CARGO[k].name}</td><td class="num">${Sim.ratioOf(D, k).toFixed(1)} ${cname(D.makes)}</td><td class="num">${amt((o.lastReceived || {})[k] || 0, k)}</td></tr>`).join('')}</tbody></table>
      <p class="cap">Supplied by: ${D.accepts.map(k => `${cname(k)} from ${names(s.inds.filter(x => IND[x.type].makes === k)) || 'nowhere yet'}`).join('; ')}.</p>`;
    return `<h2>${esc(o.name)}</h2><p class="cap">${D.name}</p>${inputs}
      <h3>Makes</h3>
      ${D.base ? `<p>About ${amt(o.prod * sm, D.makes)} of ${cname(D.makes)} a month${sm !== 1 ? ` (${sm > 1 ? '+' : '−'}${Math.round(Math.abs(sm - 1) * 100)}% this ${Sim.seasonName(s)})` : ''}.</p><p>Carried last month: ${o.lastMade ? pct(o.lastMoved / o.lastMade) : 'nothing made'} ${bar(o.lastMade ? o.lastMoved / o.lastMade : 0, 'good')}</p>`
        : `<p>${CARGO[D.makes].name}: ${amt(o.pending, D.makes)} waiting to leave.</p>`}
      <p class="cap">Buyers of ${cname(D.makes)}: ${buyers(D.makes)}.</p>
      <h3>Served by</h3>${servedBy ? `<ul class="plain">${servedBy}</ul>` : `<p class="cap">${D.offshore ? 'Rigs have their own berth: send a feeder ship or tanker here.' : 'No cargo terminal within 5 tiles yet.'}</p>`}
      ${D.base ? '<p class="cap">Production grows when more than 60% is carried away.</p>' : ''}`;
  }
  const d = s.depth[i];
  const cinfo = Sim.coastInfo(s, sel.x, sel.y), amp = cinfo.amp;
  if (cinfo.stack) return `<h2>Sea stack</h2><p>A column of rock standing in the sea, left where the waves cut through a headland.</p><p class="cap">No ship passes it. Stacks stand off rocky headlands; from the eleventh year, when the sea wears a high headland away, it can leave a new one behind.</p>`;
  if (d > 0.2) return `<h2>${s.reef && s.reef[i] ? 'Reef' : ['Land', 'Open sea', 'River', 'Lake'][s.kind[i]]}</h2><p>Depth ${d.toFixed(1)} · ${DEPTH_CLASS[Sim.depthClass(d)]}${s.dredged[i] ? ' · dredged' : ''}${s.ice && s.ice[i] ? ' · frozen until April' : ''}</p>
    <p>Tide here: up to ${(Sim.TIDE_MAX * amp).toFixed(1)} at spring tides, ${(Sim.TIDE_MAX * Sim.NEAP * amp).toFixed(1)} at neaps${amp > 1.05 ? `: ${amp.toFixed(1)} times the open coast's, as the inlet funnels it` : ''}.</p>
    ${cinfo.silt ? `<p>Dredged from ${cinfo.silt.natural.toFixed(1)}. ${cinfo.silt.rate ? `Silt is filling it back at about ${cinfo.silt.rate.toFixed(2)} a month, faster after storms: ${d >= 2 ? `about ${Math.max(0, Math.ceil((d - 2) / cinfo.silt.rate))} months until coastal ships wait for the tide here` : d >= 0.6 ? `about ${Math.max(0, Math.ceil((d - 0.6) / cinfo.silt.rate))} months until small craft wait for the tide here` : 'nearly back to its natural depth'}. Dredging it again costs half.` : 'Silt does not refill channels in this company.'}</p>` : ''}
    ${s.reef && s.reef[i] ? '<p class="cap">Coral just under the surface: no ship crosses it at any tide. Ships go round through the passes, or you can dredge a new pass through it.</p>' : ''}
    <p>Fits: ${[1, 2, 3].filter(k => d >= NEED[k]).map(k => draftTag(k)).join(' ') || 'nothing at low water'}${[1, 2, 3].filter(k => d < NEED[k] && Sim.wetDepth(d, k, amp)).map(k => ' · ' + draftTag(k) + ' at high tide').join('')}</p>
    <p class="cap">Small craft need 0.6, coastal ships 2.0 and big ships 5.0. Depths are charted at low water. High water comes every two days; the tide is biggest at spring tides (the 1st and 16th of each month) and smallest at neaps a week later, and ships wait at anchor where they need it. Dredging deepens water to 2.6 or 5.6.</p>`;
  return `<h2>Shore</h2><p>Height ${(-d).toFixed(1)}</p>
    ${cinfo.due != null ? `<p class="bad">The sea will take this shore in ${Sim.dateStr({ month: cinfo.due })}${termAtTile(sel.x, sel.y) ? ', with what stands on it' : ''}. A seawall on this tile or the next one along the shore saves it.</p>` : cinfo.protectedBy ? '<p>A seawall guards this shore from erosion.</p>' : ''}
    <p class="cap">Terminals go on land with water at least 0.6 deep within two tiles of the quay.</p>`;
}
inspectPanel.wire = p => {
  const sel = ui.sel;
  p.querySelectorAll('[data-goland]').forEach(b => b.onclick = () => { ui.landSel = b.dataset.goland; openPanel('land'); });
  const q = id => p.querySelector(id);
  if (sel && sel.boat) {
    if (q('#follow')) q('#follow').onclick = () => { ui.follow = ui.follow === sel.boat ? null : sel.boat; renderPanel(true); };
    if (q('#gsell')) q('#gsell').onclick = () => { report(Sim.sellGuard(s, sel.boat), null); };
    if (q('#gorders')) q('#gorders').onclick = () => { const g = s.guards.find(x => x.id === sel.boat); if (!g) return; ui.cat = 'guard'; setTool({ kind: 'guard', arg: g.type }); ui.guard.reassign = g.id; ui.guard.posts = g.mode === 'post' ? g.posts.slice() : []; ui.guard.area = g.mode === 'patrol' ? g.area : null; renderToolbar(); };
    return;
  }
  if (sel && sel.ship) { if (q('#ransom')) q('#ransom').onclick = () => { report(Sim.payRansom(s, sel.ship), null); renderPanel(true); }; if (q('#sell')) q('#sell').onclick = () => { report(Sim.sellShip(s, sel.ship), null); }; if (q('#follow')) q('#follow').onclick = () => { ui.follow = ui.follow === sel.ship ? null : sel.ship; renderPanel(true); }; return; }
  const e = sel && Sim.entityAt(s, sel.x, sel.y);
  if (e && e.kind === 'defence' && q('#ddemo')) { q('#ddemo').onclick = () => { report(Sim.demolishDefence(s, e.o.id), 'Demolished'); renderPanel(true); }; return; }
  if (!e || e.kind !== 'term') return;
  if (q('#berth')) q('#berth').onclick = () => report(Sim.addBerth(s, e.o.id), 'Berth added');
  if (q('#deep')) q('#deep').onclick = () => report(Sim.deepBerth(s, e.o.id), 'Deep-water berth dredged');
  if (q('#demo')) q('#demo').onclick = () => { report(Sim.demolish(s, e.o.id), 'Demolished'); };   // a rival's or an oil rig's terminal has none
};
const anyShip = id => Sim.shipById(s, id) || (s.rivalShips || []).find(x => x.id === id) || anyBoat(id);   // yours or a rival's, or a coast guard ship or pirate boat
const anyBoat = id => (s.guards || []).find(x => x.id === id) || (s.pirates || []).find(x => x.id === id) || null;
function select(t) {
  ui.sel = t;
  if (t.ship || t.boat) { const sh = anyShip(t.ship || t.boat); R.sel = null; if (sh && ui.follow !== sh.id) lookAt(sh.x, sh.y); }
  else R.sel = t;
  openPanel('inspect');
}
function menuPanel() {
  return `<h2>Company</h2>
    <label class="field">Company name <input id="cname" value="${esc(s.companyName)}" maxlength="28" aria-describedby="cnamehint"></label><p class="cap" id="cnamehint">Any letters, numbers and punctuation except &lt; and &gt;.</p>
    <p class="cap" id="coastnow">This sea: ${esc(Sim.COASTS[Sim.coastOf(s)].name)}, ${s.regions ? 'regions' : 'open sea'}, map seed ${esc(s.seed)}. ${esc(Sim.COASTS[Sim.coastOf(s)].blurb)}</p>
    <h3>Save code</h3><p class="cap">The game autosaves in this browser every month. A save code moves your company to another computer.</p>
    <div class="row"><button class="mini" id="mk">Make save code</button><button class="mini" id="cp" disabled>Copy</button></div>
    <div class="row"><button class="mini" id="dl">Download save file</button><button class="mini" id="lf">Load save file</button></div>
    <p class="cap">A save file is the safest copy: browser storage can be cleared, and a save code only lives on the clipboard.</p>
    <textarea id="code" rows="4" placeholder="Paste a save code here to load it" spellcheck="false"></textarea>
    <div class="row"><button class="mini" id="ld">Load save code</button></div>
    <h3>New sea</h3><div class="row"><label class="field" style="flex:1;margin:0">Map seed <input id="seed" type="number" value="${(Math.random() * 1e6) | 0}"></label><button class="mini primary" id="nw">Start a new company</button></div>
    <div class="row"><label class="field" style="flex:1;margin:0">Map <select id="msize"><option value="regions" ${mapMode() === 'regions' ? 'selected' : ''}>Regions: a 100 × 100 home coast, buy the land around it</option><option value="open" ${mapMode() === 'open' ? 'selected' : ''}>Open sea: all 220 × 220 from the start</option></select></label></div>
    <div class="row"><label class="field" style="flex:1;margin:0">Coast <select id="mcoast">${Sim.COAST_IDS.map(k => `<option value="${k}" ${coastPick() === k ? 'selected' : ''}>${esc(Sim.COASTS[k].name)}</option>`).join('')}</select></label></div>
    <p class="cap" id="coastblurb">${esc(Sim.COASTS[coastPick()].blurb)}</p>
    <label class="chk"><input type="checkbox" id="msilt" ${coastalPick().silt ? 'checked' : ''}><span>Silt slowly refills dredged channels</span></label>
    <label class="chk"><input type="checkbox" id="meros" ${coastalPick().erosion ? 'checked' : ''}><span>Coastal erosion from the eleventh year, with seawalls, groins and breakwaters to fight it</span></label>
    <div class="row"><label class="field" style="flex:1;margin:0">Mode <select id="mmode"><option value="normal">Normal</option><option value="sandbox">Sandbox: unlimited money, everything unlocked</option>${Object.entries(Sim.SCENARIOS).map(([k, v]) => `<option value="sc:${k}">Scenario: ${esc(v.name)}</option>`).join('')}</select></label></div>
    <p class="cap" id="scbrief"></p>
    <p class="cap">Starting over replaces the autosave. Both maps are 220 × 220. With regions you start on the middle 100 × 100 and buy the 24 regions around it, two rings deep, from $${Sim.LAND_PRICE.toLocaleString()}; the open sea is yours from the first day, with about four times the towns of the home coast. Scenarios always use the mixed coast.</p>
    ${s.msLog && s.msLog.length ? `<h3>Your pace</h3><table>${s.msLog.map(m => `<tr><td>${esc(m.title)} (${m.at.toLocaleString()})</td><td class="num">${m.playSec ? Math.round(m.playSec / 60) + ' min of play' : 'not recorded'}</td></tr>`).join('')}</table><p class="cap">Play time counts only while the game runs unpaused.</p>` : ''}
    ${soundSettingsHtml()}
    <h3>Help</h3><div class="row"><button class="mini" id="help">Show controls and quick start</button><button class="mini" id="perfb">Performance overlay (F3)</button></div>
    <p class="cap">Coastwise ${VERSION} · save format ${Sim.SAVE_VERSION}</p>`;
}
menuPanel.wire = p => {
  // the same rule a save applies, so the name that is saved is the name that comes back
  p.querySelector('#cname').oninput = e => { const v = e.target.value, c = Sim.cleanName(v, 28); if (c !== v) e.target.value = c; };
  p.querySelector('#cname').onchange = e => { s.companyName = Sim.cleanName(e.target.value, 28).trim() || 'Coastwise Shipping'; e.target.value = s.companyName; refreshTop(); };
  p.querySelector('#mk').onclick = async () => {
    // the code is made in the background: keep the text box and Copy button it was made for, and only fill them if
    // they are still on screen (the player may have opened another panel meanwhile)
    const box = p.querySelector('#code'), cp = p.querySelector('#cp'), mk = p.querySelector('#mk');
    mk.disabled = true; box.value = ''; box.placeholder = 'Making a save code…';
    let code = null; try { code = await makeCode(); } catch (e) { if (box.isConnected) box.value = ''; toast('bad', 'The save code could not be made: ' + (e && e.message || e)); }
    if (mk.isConnected) mk.disabled = false;
    if (box.isConnected) box.placeholder = '';
    if (code && box.isConnected) { box.value = code; if (cp.isConnected) cp.disabled = false; }
  };
  p.querySelector('#cp').onclick = async () => { try { await navigator.clipboard.writeText(p.querySelector('#code').value); toast('info', 'Save code copied.'); } catch (e) { p.querySelector('#code').select(); toast('warn', 'Copy was blocked: the code is selected, press Ctrl+C.'); } };
  p.querySelector('#ld').onclick = async () => {
    const code = p.querySelector('#code').value.trim();
    try { start(await readCode(code)); toast('good', 'Company loaded.'); }
    catch (e) {
      if (e.size) { try { localStorage.setItem('wakeline-size', e.size); sessionStorage.setItem('wakeline-pending-code', code); location.reload(); } catch (x) { toast('bad', e.message + ', and this browser blocked the reload.'); } return; }
      toast('bad', e && (e.newer || e.size || e.damaged) ? e.message : 'That save code could not be read.');   // a damaged save says why
    }
  };
  p.querySelector('#mcoast').onchange = e => { p.querySelector('#coastblurb').textContent = Sim.COASTS[e.target.value].blurb; };
  p.querySelector('#nw').onclick = () => {
    const mapm = p.querySelector('#msize').value, mode = p.querySelector('#mmode').value, sandbox = mode === 'sandbox', scen = mode.startsWith('sc:') ? mode.slice(3) : null;
    const coast = scen ? 'classic' : p.querySelector('#mcoast').value;
    const seed = scen ? Sim.SCENARIOS[scen].seed : +p.querySelector('#seed').value || 1;
    if (scen && mapm === 'open') { toast('warn', 'Scenarios start on the home coast: pick Regions.'); return; }
    const silt = p.querySelector('#msilt').checked, erosion = p.querySelector('#meros').checked;
    try { localStorage.setItem('wakeline-map', mapm); if (!scen) localStorage.setItem('wakeline-coast', coast); localStorage.setItem('wakeline-coastal', JSON.stringify({ silt, erosion })); } catch (e) { /* storage blocked: the choice lasts for this company only */ }
    start(Sim.create(seed, { sandbox, scenario: scen, open: mapm === 'open', coast, silt, erosion })); openPanel(null);
    if (scen) modal(`<h1>${esc(Sim.SCENARIOS[scen].name)}</h1><p class="lede">${esc(Sim.SCENARIOS[scen].brief)}</p><p class="cap">Progress shows on the Harbour board.</p><div class="mrow"><button id="scgo" class="primary">Start</button></div>`, 'scenario').querySelector('#scgo').onclick = () => { ui.modal = null; $('#modal').hidden = true; };
    else showWelcome('started');
  };
  p.querySelector('#mmode').onchange = e => { const v = e.target.value; p.querySelector('#scbrief').textContent = v.startsWith('sc:') ? Sim.SCENARIOS[v.slice(3)].brief : ''; };
  wireSound(p);
  p.querySelector('#dl').onclick = () => downloadSave();
  p.querySelector('#lf').onclick = () => pickSaveFile(() => openPanel(null));
  p.querySelector('#perfb').onclick = () => perfToggle();
  p.querySelector('#help').onclick = () => showWelcome('help');
};

// ---------------------------------------------------------------- saves
async function gz(data, dir) { const CS = dir ? window.CompressionStream : window.DecompressionStream; return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CS('gzip'))).arrayBuffer()); }
function u8b64(u8) { let t = ''; for (let i = 0; i < u8.length; i += 8192) t += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(t); }
async function makeCode(json = Sim.serialize(s)) { return window.CompressionStream ? 'W1:' + u8b64(await gz(json, true)) : 'W0:' + btoa(unescape(encodeURIComponent(json))); }
async function readCode(code) {
  if (code.startsWith('W1:')) {
    const bin = atob(code.slice(3)), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    // a browser without DecompressionStream uses the game's own decoder
    return Sim.deserialize(new TextDecoder().decode(window.DecompressionStream ? await gz(u8, false) : Sim.gunzip(u8)));
  }
  if (code.startsWith('W0:')) return Sim.deserialize(decodeURIComponent(escape(atob(code.slice(3)))));
  return Sim.deserialize(code);
}
// returns whether the company is now saved in this browser
function autosave() {
  if (!Sim.healthy(s)) { if (!ui.badState) { ui.badState = true; toast('bad', 'Something has gone wrong with this company (its cash or date is not a number), so it was not saved over your last autosave. Download a save file and report the problem.'); } return false; }
  let data; try { data = Sim.serialize(s); } catch (e) { console.error(e); return false; }
  // this tab's own last good copy of its own company, kept in memory whether or not it may write the shared slot:
  // the crash screen offers it if a fresh save code cannot be made
  ui.lastGood = { json: data, name: s.companyName, date: Sim.dateStr(s) };
  if (ui.holdAutosave) return false;   // an unreadable save is still in the slot and could not be copied aside
  if (!ownSlot()) { slotLost(); return false; }   // another tab has the save slot now
  try {
    if (!ownSlot()) { slotLost(); return false; }   // checked again right before the write, with nothing in between
    localStorage.setItem(SAVE_KEY, data); const ok = localStorage.getItem(SAVE_KEY) === data; if (ok) storageWorks(); return ok;
  } catch (e) { warnStorage(e); return false; }
}
// One save slot per browser, so it belongs to the tab that last started or loaded a company there. A tab that has
// lost it (another tab started or loaded a company, even the same one) stops autosaving, so it can never write an
// older company over a newer one, and says so, offering a save file or to take the slot back.
const TAB_ID = Math.random().toString(36).slice(2) + Date.now().toString(36), OWNER_KEY = 'wakeline-save-owner';
function slotOwner() { try { return JSON.parse(localStorage.getItem(OWNER_KEY) || 'null'); } catch (e) { return null; } }
function ownSlot() { const o = slotOwner(); return !o || o.tab === TAB_ID; }
function takeSlot() {
  try { localStorage.setItem(OWNER_KEY, JSON.stringify({ tab: TAB_ID, company: s ? s.companyName : '', at: Date.now() })); } catch (e) { /* storage blocked: nothing to share */ }
  ui.slotLost = false; const n = document.getElementById('slotnote'); if (n) n.remove();
}
function slotLost() {
  if (ui.slotLost) return; ui.slotLost = true;
  const o = slotOwner(), n = document.createElement('div'); n.id = 'slotnote'; n.className = 'toast warn'; n.setAttribute('role', 'alert');
  n.innerHTML = `<span>Another tab ${o && o.company ? 'opened ' + esc(o.company) : 'opened a company'} and now saves to this browser, so this tab has stopped autosaving. Keep this company with a save file, or save it here instead (the other tab will stop).</span>
    <span class="row"><button class="mini" id="slotdl">Download save file</button><button class="mini" id="slottake">Save this one here</button></span>`;
  $('#toasts').prepend(n);
  n.querySelector('#slotdl').onclick = () => downloadSave();
  n.querySelector('#slottake').onclick = () => { takeSlot(); if (autosave()) toast('good', 'This company is saved in this browser again.'); };
}
window.addEventListener('storage', e => {
  if (!R) return;
  if (e.key === OWNER_KEY && s && !ownSlot()) slotLost();
  // another tab wrote the slot while this tab owns it (it checked ownership just before this tab took over): put this
  // tab's company back at once, so an interleaved write can never leave the older company in the slot
  if (e.key === SAVE_KEY && s && ownSlot() && !ui.holdAutosave && e.newValue != null) autosave();
});
// The autosave, if there is one. A save that cannot be opened (made by a newer version, say) is never lost: it stays
// in the autosave slot, untouched, until the player chooses to start a new company, and it is also copied to a slot
// of its own when there is room. Closing the page instead leaves it where a newer version will find it.
const UNREADABLE_KEY = 'wakeline-save-unreadable';
function loadAutosave() {
  let t = null, key = null;
  try {
    for (const k of [SAVE_KEY, localStorage.getItem('wakeline-size') === '160' ? 'wakeline-save-v1-160' : 'wakeline-save-v1', 'wakeline-save-v1']) { t = localStorage.getItem(k); if (t) { key = k; break; } }
  } catch (e) { return null; }
  if (!t) return null;
  try { return Sim.deserialize(t); }
  catch (e) {
    ui.unreadable = { text: t, key, msg: e.message, kept: null }; ui.holdAutosave = true;
    try {
      const slots = [UNREADABLE_KEY, ...[2, 3, 4, 5, 6, 7, 8, 9].map(n => UNREADABLE_KEY + '-' + n)];
      const k = slots.find(k => localStorage.getItem(k) === t) || slots.find(k => localStorage.getItem(k) == null);
      if (k) { if (localStorage.getItem(k) !== t) localStorage.setItem(k, t); ui.unreadable.kept = k; }
    } catch (e2) { /* no room for a copy: the dialog offers a download first */ }
    // with every recovery slot taken by other saves, none is replaced: the dialog offers a download first
    return null;
  }
}
function showUnreadable() {
  const u = ui.unreadable;
  const box = modal(`<h1>Your saved company could not be opened</h1><p class="lede">${esc(u.msg)}</p>
    <p>Nothing has been overwritten. ${u.kept ? 'A copy is also kept in this browser apart from the autosave, and you can download it as a save file. If you close the page now, the next version of Coastwise will find it where it was.' : 'This browser has no room for a second copy (or its recovery slots already hold other saves), so download it before starting a new company, or close the page and open it with a newer version of Coastwise.'}</p>
    ${u.kept ? '' : '<p class="cap"><label><input type="checkbox" id="uk-ok"> I have the downloaded file, or I don\'t need this company. Starting a new company replaces the only copy in this browser.</label></p>'}
    <div class="mrow"><button id="uk-dl"${u.kept ? '' : ' class="primary"'}>Download the saved company</button><button id="uk-new"${u.kept ? ' class="primary"' : ' disabled'}>${u.kept ? 'Start a new company' : 'Start without it (the autosave will replace it)'}</button></div>
`, 'unreadable');
  // A browser does not say whether a download finished or was cancelled, so asking for one changes nothing here:
  // without a copy in this browser, replacing the save waits for the player to say they have the file.
  box.querySelector('#uk-dl').onclick = () => { downloadText(`coastwise-unopened-${stamp()}.txt`, u.text);
    toast('info', u.kept ? 'Download requested. A copy is also kept in this browser.' : 'Download requested. Check that the file arrived before starting a new company: this browser has no other copy.'); };
  const ok = box.querySelector('#uk-ok'), go = box.querySelector('#uk-new');
  if (ok) ok.onchange = () => { go.disabled = !ok.checked; };
  go.onclick = () => { if (!u.kept && !(ok && ok.checked)) return; ui.holdAutosave = false; ui.unreadable = null; takeSlot(); autosave(); showWelcome('first'); };
}

// ---------------------------------------------------------------- modals
function modal(html, name) {
  ui.modal = name; const m = $('#modal'); m.hidden = false; m.querySelector('.box').innerHTML = html; syncInert(); focusModal();
  return m.querySelector('.box');
}
function focusModal() {
  const m = $('#modal'), first = m.querySelector('.box .primary:not([disabled])') || m.querySelector('.box button:not([disabled]), .box input, .box select');
  if (first) first.focus({ preventScroll: true });
}
// While a dialog is open, the page behind it can be neither clicked nor reached with the keyboard. Dialogs are closed
// in several places by hiding #modal, so this follows that attribute rather than each caller.
function syncInert() {
  const cr = document.getElementById('crash'), crashed = !!cr && !cr.hidden, open = crashed || !$('#modal').hidden;
  for (const el of document.body.children) if (el.tagName !== 'SCRIPT' && el.tagName !== 'STYLE') el.inert = crashed ? el !== cr : open && el.id !== 'modal';
}
new MutationObserver(syncInert).observe($('#modal'), { attributes: true, attributeFilter: ['hidden'] });
document.addEventListener('keydown', e => {   // Tab and Shift+Tab go round the dialog's own controls
  if (e.key !== 'Tab' || $('#modal').hidden) return;
  const f = [...$('#modal').querySelectorAll('button, input, select, textarea, a[href]')].filter(x => !x.disabled && x.getClientRects().length);
  if (!f.length) return;
  const i = f.indexOf(document.activeElement);
  if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
});
// the game-over dialog and the unreadable-save dialog only close through their own buttons: behind the second, a
// company would run with autosave held, and its progress would be lost on reload
function closeModal() { if (ui.modal === 'over' || ui.modal === 'unreadable' || ui.modal === 'glost') return; ui.modal = null; $('#modal').hidden = true; }
// mode 'first': a fresh company nobody has played yet; 'continue': a saved company is waiting, and other companies
// start from New sea, which says what happens to the autosave; 'help': opened from the Company menu, only closes
function showWelcome(mode) {
  const box = modal(`<h1>Coastwise</h1>
    <p class="lede">You run a shipping line on a coast of islands, rivers and lakes, starting in January 2026 with $250,000. For the first two years starter ships cost 40% less, running costs are 30% lower, loans are interest-free and the bank won't foreclose.</p>
    <ol class="qs">
      <li>The First steps card in the top left marks where to build and names the ships to buy; following it gives you two routes that make money. To plan your own, find two towns on the same water. Hovering over the sea shows its depth: small craft need 0.6, coastal ships 2.0 and big ships 5.0. Depths are given at low tide.</li>
      <li>Build a passenger terminal by each town and a shipyard on the same water. The white tile marks the berth, and its depth decides which ships can call.</li>
      <li>In the dock at the bottom, click Routes and pick a ship. Click the terminals in order on the map, then click "Open route + buy ship".</li>
      <li>Cargo works the same way. Ore and timber go to the factory, stone to the cement works, fish to the cannery and oil to the refinery; towns take what those make. Longer and faster trips pay more. Fish loses value after 6 days on board, 2% a day, but always pays at least a quarter of its price.</li>
      <li>Towns and industries you serve grow. Dredge channels or add berths when ships start queuing, and borrow from the bank if cash runs short.</li>
      <li>After two years rival lines arrive. They pay the dock fee you set in Finance to use your terminals, or build terminals of their own. Bigger lines follow as your company grows.</li>
      <li>Towns keep count of the harbour board requests you miss. From the third year, a town that reaches three turns to piracy: its boats raid loaded cargo ships and hold them for a price, and it sends out more each year. Coast guard ships, in the dock, sink them and guard ships nearby (tenders fail half the time, cutters one time in five, patrol boats never); meeting the town's requests wins it back.</li>
      <li>The greyed land around your coast is for sale in the Land panel, from $250,000 a region. Your ships can already sail there; buying a region lets you build in it.</li>
    </ol>
    ${TOUCH ? `<table class="keys"><tr><td>Tap</td><td>Use the tool; building and demolishing show the cost first, tap again to confirm</td></tr><tr><td>Two fingers</td><td>Drag to pan, pinch to zoom, twist to turn</td></tr>
      <tr><td>▲ ▼</td><td>Tilt the view (right edge)</td></tr><tr><td>Drag</td><td>Dredge or build up land over an area</td></tr></table>`
    : `<table class="keys"><tr><td>Right drag</td><td>Rotate and tilt</td><td>Wheel</td><td>Zoom</td></tr><tr><td>WASD / arrows</td><td>Pan</td><td>Middle drag</td><td>Pan</td></tr>
      <tr><td>Space · 1 2 3</td><td>Pause · speed</td><td>Enter</td><td>Open the route you're drawing</td></tr><tr><td>B</td><td>Demolish</td><td>Esc</td><td>Inspect tool</td></tr></table>`}
    ${mode === 'first' ? '<p class="cap">Sandbox: unlimited money, every ship unlocked and no foreclosure.</p>' : ''}
    <div class="mrow">${mode === 'help' ? '<button id="wc" class="primary">Back to company</button>' : mode === 'started' ? '<button id="wc" class="primary">Set sail</button>' : mode === 'continue' ? '<button id="wn">Start a different company…</button><button id="wc" class="primary">Continue your company</button>' : '<button id="ws">Sandbox instead</button><button id="wc" class="primary">Set sail</button>'}</div>
`, 'welcome');
  const ws = box.querySelector('#ws'); if (ws) ws.onclick = () => { start(Sim.create((Math.random() * 1e6) | 0, newOpts({ sandbox: true }))); ui.modal = null; $('#modal').hidden = true; toast('info', 'Sandbox company: unlimited money and every ship unlocked.'); };
  box.querySelector('#wc').onclick = () => { ui.modal = null; $('#modal').hidden = true; };
  const wn = box.querySelector('#wn'); if (wn) wn.onclick = () => { ui.modal = null; $('#modal').hidden = true; openPanel('menu'); };   // New sea explains what happens to the autosave
}
function showOver() {
  const box = modal(`<h1>The bank has the fleet</h1><p class="lede">${esc(s.companyName)} spent three months in the red with its loan maxed out. It delivered ${s.delivered.toLocaleString()} units.</p><div class="mrow"><button id="bn" class="primary">Start a new company</button></div>`, 'over');
  box.querySelector('#bn').onclick = () => { ui.modal = null; start(Sim.create((Math.random() * 1e6) | 0, newOpts())); $('#modal').hidden = true; };
}
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') { closeModal(); if (ui.modal) focusModal(); } });   // a dialog that stays keeps the focus

// ---------------------------------------------------------------- overlays
$('#ovl').addEventListener('change', e => setOverlay(e.target.value || null));
function routeProfitColor(r) {
  const v = r.yearProfit, m = Math.min(1, Math.abs(v) / 20000);
  // colour-blind-safe: blue makes money, red loses it, deeper with size
  return v >= 0 ? [0.45 - 0.18 * m, 0.6 - 0.14 * m, 0.8 - 0.1 * m, 1] : [0.85 - 0.01 * m, 0.4 - 0.21 * m, 0.3 - 0.15 * m, 1];
}
function setOverlay(o) {
  $('#ovl').value = o || '';
  let paint = null; const lg = $('#legend');
  if (o === 'catchment') {
    paint = new Map();
    for (const t of s.terms) { if (t.builtin || t.type === 'depot') continue; const r = BUILD[t.type].radius, col = t.type === 'paxterm' ? 'rgba(0,114,178,0.35)' : 'rgba(230,159,0,0.4)';
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = t.x + dx, y = t.y + dy; if (Sim.inMap(x, y)) paint.set(y * N + x, col); } }
    lg.hidden = false; lg.innerHTML = '<b>Catchment</b><span class="k" style="background:#0072b2"></span>passenger terminals <span class="k" style="background:#e69f00"></span>cargo terminals';
  } else if (o === 'demand') {
    paint = new Map();
    const mark = (o2, ok) => { const r = o2.kind === 'town' ? Sim.townRadius(o2) : 1; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = o2.x + dx, y = o2.y + dy; if (Sim.inMap(x, y) && s.depth[y * N + x] < 0.2) paint.set(y * N + x, ok ? 'rgba(69,117,180,0.5)' : 'rgba(215,48,39,0.45)'); } };
    for (const t of s.towns) mark(t, (t.lastMovedPax || 0) > 0);
    for (const o2 of s.inds) mark(o2, IND[o2.type].base ? o2.lastMoved > 0 : Object.keys(o2.lastReceived || {}).length > 0);
    lg.hidden = false; lg.innerHTML = '<b>Who is served</b><span class="k" style="background:#4575b4"></span>shipping last month <span class="k" style="background:#d73027"></span>not yet';
  } else if (o === 'chains') {
    const links = Sim.chainLinks(s);
    R.extraLines = links.map(l => { const pts = [], h = Math.min(4, 0.6 + Math.hypot(l.bx - l.ax, l.by - l.ay) * 0.08);
      for (let k = 0; k <= 12; k++) { const u = k / 12; pts.push(l.ax + (l.bx - l.ax) * u, 0.4 + Math.sin(u * Math.PI) * h, l.ay + (l.by - l.ay) * u); }
      return { pts: new Float32Array(pts), col: [...hex(CARGO[l.c].color), l.served ? 1 : 0.55] }; });
    lg.hidden = false; lg.innerHTML = '<b>Supply chains</b> producer to buyer, coloured by cargo: bright where one of your routes with ships can carry it (where its stop orders allow), faint where none does yet (the two nearest buyers shown)';
  } else if (o === 'coast') {
    paint = new Map();
    // bigger tides up the inlets, purple; dredged water silting, amber; shore guarded by a seawall, green; shore the
    // sea will take, red
    for (let i = 0; i < N * N; i++) {
      if (s.depth[i] > 0.2) { const a = Sim.ampAt(s, i); if (a > 1.1) paint.set(i, `rgba(118,42,131,${Math.min(0.55, (a - 1) * 0.45).toFixed(2)})`); if (s.dredged[i] && Sim.coastalOn(s, 'silt')) paint.set(i, 'rgba(240,200,60,0.6)'); }
      else if (Sim.isProtected(s, i % N, (i / N) | 0)) paint.set(i, 'rgba(26,152,80,0.55)');
    }
    for (const e of s.erode || []) paint.set(e.i, 'rgba(215,48,39,0.75)');
    lg.hidden = false; lg.innerHTML = `<b>Coastal change</b><span class="k" style="background:#d73027"></span>shore the sea takes next January <span class="k" style="background:#1a9850"></span>guarded by a seawall <span class="k" style="background:#f0c83c"></span>dredged, silting <span class="k" style="background:#762a83"></span>bigger tides${Sim.coastalOn(s, 'erosion') ? (s.month < Sim.ERODE_FROM ? ` · erosion starts in ${Sim.dateStr({ month: Sim.ERODE_FROM })}` : '') : ' · no erosion in this company'}`;
  } else if (o === 'depth') { lg.hidden = false; lg.innerHTML = '<b>Depth</b><span class="k" style="background:#d98c59"></span>too shallow <span class="k" style="background:#73d9c7"></span>small craft <span class="k" style="background:#338cd9"></span>coastal ships <span class="k" style="background:#14337f"></span>big ships'; }
  else if (o === 'profit') { lg.hidden = false; lg.innerHTML = '<b>Route profit</b> this year\'s pace: <span class="k" style="background:#4575b4"></span>making money <span class="k" style="background:#d73027"></span>losing money'; }
  else lg.hidden = true;
  if (o !== 'chains') R.extraLines = null;
  R.setOverlay(s, o, paint); R.lineSig = '';
  syncLines();
}

// ---------------------------------------------------------------- labels over the map
function updateLabels() {
  if (s.regions && (!ui.regionCache || ui.regionCacheFor !== s)) { ui.regionCache = Object.fromEntries(Sim.REGION_GRID.map(id => [id, { name: Sim.regionName(s, id) }])); ui.regionCacheFor = s; }
  const layer = $('#labels'), seen = new Set(), far = R.cam.dist > 70;
  const put = (key, x, y, z, html, cls) => {
    const p = R.project(x, y, z); seen.add(key);
    let el = ui.labels.get(key);
    if (!el) {
      el = document.createElement(cls === 'region' ? 'button' : 'div');
      if (cls !== 'region') el.setAttribute('aria-hidden', 'true'); else el.type = 'button';
      layer.appendChild(el); ui.labels.set(key, el);
    }
    const want = 'lbl ' + (cls || ''); if (el.className !== want) el.className = want;   // a region bought: its towns stop looking far away
    if (!p || p.x < -50 || p.y < -50 || p.x > innerWidth + 50 || p.y > innerHeight + 50) { el.hidden = true; return; }
    el.hidden = false; if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
    el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.opacity = Math.max(0.35, Math.min(1, 90 / p.d));
  };
  // first steps: where to build
  const gn = s.guide && s.guide.hidden ? null : Sim.guideNext(s), marks = gn && gn.at ? gn.at(s) : [];   // no marks while the card is hidden
  marks.forEach(([x, y], k) => { if (!s.terms.some(t => t.x === x && t.y === y)) put('g' + k, x + 0.5, Math.max(0, Sim.heightAt(s, x + 0.5, y + 0.5)) + 0.6, y + 0.5, gn.id === 'yard' || (gn.id === 'cterms' && s.suggest.cargo && x === s.suggest.cargo.yx && y === s.suggest.cargo.yy) ? 'Shipyard here' : 'Build here', 'guide'); });
  for (const t of s.towns) put('t' + t.id, t.x + 0.5, Math.max(0, Sim.heightAt(s, t.x + 0.5, t.y + 0.5)) + 1.3, t.y + 0.5, `${esc(t.name)}<small>${t.pop.toLocaleString()}</small>`, s.regions && !Sim.owns(s, t.x, t.y) ? 'away' : '');
  // regions for sale, clickable, from far enough out to see them
  if (s.regions && R.cam.dist > 45) for (const id of Sim.REGION_GRID) {
    if (s.regions.owned.includes(id)) continue;
    const r = Sim.regionRect(id), info = ui.regionCache && ui.regionCache[id];
    const nm = info ? info.name : id, cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
    put('r' + id, cx, 4, cy, `${esc(nm)}<small>${money(Sim.landPrice(s))} · click to see</small>`, 'region');
    const el = ui.labels.get('r' + id), say = `${nm}: for sale, ${money(Sim.landPrice(s))}. Open the Land panel`;
    if (el && el.getAttribute('aria-label') !== say) el.setAttribute('aria-label', say);
    if (el && !el.onclick) { el.dataset.region = id; el.onclick = () => { ui.landSel = id; openPanel('land'); }; }
  }
  if (!far) {
    for (const o of s.inds) put('i' + o.id, o.x + 0.5, Math.max(0.8, Sim.heightAt(s, o.x + 0.5, o.y + 0.5)) + 1.2, o.y + 0.5, esc(IND[o.type].name), 'ind');
    if (R.cam.dist < 40) for (const t of s.terms) if (!t.builtin) put('m' + t.id, t.x + 0.5, Math.max(0, Sim.heightAt(s, t.x + 0.5, t.y + 0.5)) + 0.9, t.y + 0.5, esc(t.name), 'term');
    // queues and holds stay visible from further out, because they are problems to fix
    for (const t of s.terms) if (t.queue && t.queue.length) put('q' + t.id, t.berth % N + 0.5, 1.6, ((t.berth / N) | 0) + 0.5, `${t.queue.length} waiting for a berth`, 'warn');
    for (const sh of s.ships) if (sh.hold === 'tide' || sh.hold === 'ice' || sh.hold === 'lock' || sh.state === 'aground') put('h' + sh.id, sh.x, 1.2, sh.y, sh.state === 'aground' ? 'Aground' : sh.hold === 'tide' ? 'Waiting for the tide' : sh.hold === 'ice' ? 'Frozen in' : 'Waiting at the lock', 'hold');
    for (const lk of s.locks || []) if (R.cam.dist < 55) put('k' + lk.id, lk.x + 0.5, 1.1, lk.y + 0.5, esc(lk.name) + (lk.queue.length ? `<small>${lk.queue.length} waiting</small>` : ''), 'term');
  }
  for (const [k, el] of ui.labels) if (!seen.has(k)) { el.remove(); ui.labels.delete(k); }
}


// ---------------------------------------------------------------- sound: synthesised in the browser, no audio files
// Interface sounds for builds, errors and good or bad news, plus ambient beds (made from filtered noise) that follow
// the camera and the weather. Starts on the first click or key press, because browsers block sound until then.
const audio = { ctx: null, master: null, vol: 0.5, muted: false, amb: {} };
try { const v = JSON.parse(localStorage.getItem('wakeline-sound') || 'null'); if (v) { audio.vol = +v.vol || 0; audio.muted = !!v.muted; } } catch (e) { /* storage blocked */ }
function audioInit() {
  if (audio.ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  try { audio.ctx = new AC(); } catch (e) { return; }
  const c = audio.ctx;
  audio.master = c.createGain(); audio.master.gain.value = audio.muted ? 0 : audio.vol; audio.master.connect(c.destination);
  const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const bed = (type, freq, q) => {
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(audio.master); src.start(); return { g, f };
  };
  for (const [k, type, freq, q] of WAKELINE_BEDS) audio.amb[k] = bed(type, freq, q);
}
const AUDIO_EVENTS = ['pointerdown', 'touchend', 'click', 'keydown'];
function unlockAudio() {
  audioInit(); if (!audio.ctx) return;
  if (audio.ctx.state === 'suspended') audio.ctx.resume().then(() => { if (audio.ctx.state === 'running') for (const n of AUDIO_EVENTS) window.removeEventListener(n, unlockAudio, true); }, () => {});
  else if (audio.ctx.state === 'running') for (const n of AUDIO_EVENTS) window.removeEventListener(n, unlockAudio, true);
}
for (const n of AUDIO_EVENTS) window.addEventListener(n, unlockAudio, true);
function blip(freq, dur, type, vol, slide, delay) {
  const c = audio.ctx; if (!c || audio.muted) return;
  const t0 = c.currentTime + (delay || 0), o = c.createOscillator(), g = c.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(audio.master); o.start(t0); o.stop(t0 + dur + 0.05);
}
const SFX = {
  ok: () => { blip(660, 0.08, 'triangle', 0.1); blip(990, 0.1, 'triangle', 0.08, 0, 0.06); },
  err: () => blip(240, 0.16, 'square', 0.05, 170),
  good: () => { blip(523, 0.1, 'sine', 0.1); blip(659, 0.1, 'sine', 0.1, 0, 0.09); blip(784, 0.16, 'sine', 0.1, 0, 0.18); },
  bad: () => blip(330, 0.32, 'sawtooth', 0.04, 190),
};
function sfx(k) { if (audio.ctx && !audio.muted && SFX[k]) SFX[k](); }
function chirp(base) { for (let k = 0, n = 2 + ((Math.random() * 3) | 0); k < n; k++) blip(base * (1 + Math.random() * 0.25), 0.07, 'sine', 0.025, base * 1.35, k * 0.11); }
function setVolume(v, muted) {
  audio.vol = v; audio.muted = muted;
  if (audio.master) audio.master.gain.value = muted ? 0 : v;
  try { localStorage.setItem('wakeline-sound', JSON.stringify({ vol: v, muted })); } catch (e) { /* storage blocked */ }
}
function ambience(dt) {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const a = wakelineAmbience();
  for (const k in audio.amb) { const g = audio.amb[k].g.gain, tgt = a[k] || 0; g.value += (tgt - g.value) * Math.min(1, dt * 1.5); }
  if (a.birds && Math.random() < dt * a.birds) chirp(a.birdPitch || 2600);
}
function soundSettingsHtml() {
  return `<h3>Sound</h3><div class="row"><label class="field inline" style="flex:1">Volume <input type="range" id="vol" min="0" max="100" value="${Math.round(audio.vol * 100)}"></label>
    <label class="field inline"><input type="checkbox" id="mute" ${audio.muted ? 'checked' : ''}> Mute</label></div>`;
}
function wireSound(p) {
  const v = p.querySelector('#vol'), m = p.querySelector('#mute');
  if (v) v.oninput = () => setVolume(v.value / 100, m.checked);
  if (m) m.onchange = () => { setVolume(v.value / 100, m.checked); if (!m.checked) sfx('ok'); };
}

const WAKELINE_BEDS = [['surf', 'lowpass', 520, 0.6], ['rain', 'bandpass', 4200, 0.4], ['wind', 'bandpass', 700, 0.6]];
function wakelineAmbience() {
  const zf = clamp(1 - (R.cam.dist - 10) / 120, 0.15, 1), sea = s.depth[clamp(Math.round(R.cam.z), 0, N - 1) * N + clamp(Math.round(R.cam.x), 0, N - 1)] > 0.2;
  return { surf: (sea ? 0.16 : 0.08) * zf + 0.03, rain: s.storm > 0 ? 0.2 : 0, wind: s.storm > 0 ? 0.14 : 0.03,
    birds: !ui.paused && !s.storm && Sim.season(s) !== 0 ? 0.35 * zf : 0, birdPitch: 1500 };
}
// a small card with the next first step, and a button that opens the right tools
function guideCard() {
  const next = Sim.guideNext(s), el = ui.guideEl || (ui.guideEl = Object.assign(document.createElement('div'), { id: 'guide', className: 'card' }));
  if (!el.isConnected) { document.body.appendChild(el); el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.cat) { ui.cat = b.dataset.cat; const nx = Sim.guideNext(s), at = nx && nx.at ? nx.at(s) : []; renderToolbar(); if (at.length) showSpot(at[0][0] + 0.5, at[0][1] + 0.5); } if (b.dataset.board) openPanel('board'); if (b.dataset.hide) { Sim.setGuide(s, false); el.hidden = true; toast('info', 'First steps hidden. They still count and pay; the Harbour board lists them and can show the card again.'); } }); }
  const key = next ? next.id + s.guide.done.length + (ui.modal ? 'm' : '') + (s.guide.hidden ? 'h' : '') + Sim.stepText(s, next) : '';   // the text too: a step can show progress
  if (key === ui.guideKey) return; ui.guideKey = key;
  el.hidden = !next || !!ui.modal || !!s.guide.hidden;
  if (next) el.innerHTML = `<b>First steps ${s.guide.done.length + 1} of ${Sim.GUIDE.length}</b><span>${esc(Sim.stepText(s, next))}</span><small>${esc(next.hint(s))}</small><div>${next.cat ? `<button class="mini" data-cat="${esc(next.cat)}">Show me</button>` : `<button class="mini" data-board="1">Harbour board</button>`}<button class="mini" data-hide="1">Hide</button></div>`;
}
function scenarioResult() {
  const sc = s.scenario; if (!sc || (!sc.done && !sc.failed) || sc.shown || ui.modal) return;
  sc.shown = true; const st = Sim.scenarioStatus(s);
  modal(`<h1>${sc.done ? 'Scenario won' : 'Scenario lost'}</h1><p class="lede">${esc(st.name)}: ${esc(st.goal)}, ${pct(st.progress)} reached.</p><p class="cap">You can keep sailing, or start another scenario from Company › New sea.</p><div class="mrow"><button id="scok" class="primary">Keep sailing</button></div>`, 'scenario').querySelector('#scok').onclick = () => { ui.modal = null; $('#modal').hidden = true; };
}

// ---------------------------------------------------------------- loop
function start(state) {
  s = state;
  for (const el of ui.labels.values()) el.remove(); ui.labels.clear(); clearToasts();
  R.sync(s, true);
  // open on your own first terminal; a new company on the first site First steps suggests; failing those, the biggest
  // town on land you own (the biggest in the whole world may be in a region you cannot build in yet)
  const mine = s.terms.find(t => !t.builtin && !t.owner && t.type !== 'depot'), g = s.suggest;
  const town = [...s.towns].filter(t => Sim.owns(s, t.x, t.y)).sort((a, b) => b.pop - a.pop)[0];
  const at = mine ? [mine.x, mine.y] : g && g.ax != null ? [g.ax, g.ay] : town ? [town.x, town.y] : [N / 2, N / 2];
  R.cam.x = at[0]; R.cam.z = at[1]; R.cam.dist = 55; R.cam.yaw = -0.6; R.cam.pitch = 0.9;
  ui.sel = null; R.sel = null; ui.route = null; R.draftLine = null; R.lineSig = ''; R.selRoute = null; ui.follow = null; ui.lastDay = s.day;
  ui.guard = null; ui.drag = null; ui.cam = null; ui.foldedCat = null; ui.cat = null; ui.armed = null; setOverlay(null);
  setTool({ kind: 'inspect' }); refreshTop(); renderSpeed(); updateStatus(); ui.guideKey = null; ui.orders = null; R.extraLines = null;
  if (ui.panel) renderPanel(true);
  // a tab holding an unreadable autosave is not saving, so it does not take the slot from a tab that is
  ui.badState = false; if (!ui.holdAutosave) takeSlot(); autosave();
}
let uiTimer = 0;

// ---------------------------------------------------------------- resilience: crash screen, storage, save files, performance overlay
const VERSION = '0.3.0';
const crash = { count: 0, shown: false, errors: [] };
window.addEventListener('error', e => { crash.errors.push(String(e.message || e)); if (crash.errors.length > 20) crash.errors.shift(); });
window.addEventListener('unhandledrejection', e => { crash.errors.push('promise: ' + ((e.reason && e.reason.message) || e.reason)); if (crash.errors.length > 20) crash.errors.shift(); });
const perf = { on: false, frame: [], tick: [], tpf: [], el: null, gpu: 'unknown', next: 0 };
function perfInit() {
  try { perf.on = new URLSearchParams(location.search).has('perf') || localStorage.getItem('wakeline-perf') === '1'; } catch (e) { /* storage blocked */ }
  try { const gl = R.gl, ext = gl.getExtension('WEBGL_debug_renderer_info'); perf.gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch (e) { /* not exposed */ }
  perf.el = document.createElement('div'); perf.el.id = 'perf'; perf.el.hidden = !perf.on; perf.el.setAttribute('role', 'status');
  perf.el.innerHTML = '<div id="perft"></div><button type="button" id="perfc">Copy report</button> <button type="button" id="perfx" aria-label="Close the performance overlay">Close</button>';
  document.body.appendChild(perf.el);
  perf.el.querySelector('#perfc').onclick = async () => { const t = JSON.stringify(perfReport(), null, 1); try { await navigator.clipboard.writeText(t); toast('info', 'Performance report copied.'); } catch (e) { downloadText('coastwise-performance.json', t); } };
  perf.el.querySelector('#perfx').onclick = () => perfToggle(false);
}
function perfToggle(on) { perf.on = on == null ? !perf.on : on; perf.el.hidden = !perf.on; try { localStorage.setItem('wakeline-perf', perf.on ? '1' : '0'); } catch (e) { /* storage blocked */ } }
const keep = (a, v, n) => { a.push(v); if (a.length > n) a.shift(); };
const stat = a => { if (!a.length) return { avg: 0, p95: 0, max: 0 }; const b = [...a].sort((x, y) => x - y); return { avg: a.reduce((x, y) => x + y, 0) / a.length, p95: b[Math.floor(b.length * 0.95)] || b[b.length - 1], max: b[b.length - 1] }; };
// perf.ticks counts every tick ever run; the sample list is capped, so its length cannot count ticks per frame
function timedTick() { const t0 = performance.now(); Sim.tick(s); keep(perf.tick, performance.now() - t0, 600); perf.ticks = (perf.ticks || 0) + 1; }
function perfFrame(ms, n) {
  keep(perf.frame, ms, 240); keep(perf.tpf, n, 240);
  if (!perf.on || performance.now() < perf.next) return;
  perf.next = performance.now() + 500;
  const f = stat(perf.frame), t = stat(perf.tick), gap = stat(perf.gap || []), tp = stat(perf.tpf);
  perf.el.querySelector('#perft').textContent =
    `${gap.avg ? Math.round(1000 / gap.avg) : 0} fps · frame work ${f.avg.toFixed(1)} ms (95% under ${f.p95.toFixed(1)}, worst ${f.max.toFixed(1)})\n` +
    `sim tick ${t.avg.toFixed(2)} ms (worst ${t.max.toFixed(1)}) · ${tp.avg.toFixed(1)} ticks a frame at ${ui.speed}×\n` +
    `${s.ships.length} ships · ${(s.rivalShips || []).length} rival ships · ${s.routes.length} routes · map ${Sim.N} × ${Sim.N}\n` +
    `GPU: ${perf.gpu} · ${innerWidth} × ${innerHeight} at ${devicePixelRatio}×`;
}
function perfReport() {
  const f = stat(perf.frame), t = stat(perf.tick), gap = stat(perf.gap || []);
  return { game: 'Coastwise', version: VERSION, saveFormat: Sim.SAVE_VERSION, when: new Date().toISOString(), userAgent: navigator.userAgent, gpu: perf.gpu,
    screen: innerWidth + 'x' + innerHeight + '@' + devicePixelRatio, map: Sim.N, speed: ui.speed, fps: gap.avg ? Math.round(1000 / gap.avg) : 0,
    frameMs: { avg: +f.avg.toFixed(2), p95: +f.p95.toFixed(2), max: +f.max.toFixed(2) }, tickMs: { avg: +t.avg.toFixed(3), max: +t.max.toFixed(2) },
    world: { ships: s.ships.length, rivalShips: (s.rivalShips || []).length, routes: s.routes.length }, date: Sim.dateStr(s) };
}
window.addEventListener('keydown', e => { if (R && e.key === 'F3' && !crash.shown) { e.preventDefault(); perfToggle(); } });

function downloadText(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
async function downloadSave() { downloadText(`coastwise-${stamp()}.txt`, await makeCode()); toast('good', 'Save file downloaded.'); }
function pickSaveFile(then) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.txt,.json,text/plain,application/json';
  inp.onchange = async () => { const f = inp.files && inp.files[0]; if (!f) return; try { start(await readCode((await f.text()).trim())); toast('good', 'Save file loaded.'); if (then) then(); } catch (e) { loadFailed(e, ''); } };
  inp.click();
}
function loadFailed(e, code) {
  if (e && e.size && code) { try { localStorage.setItem('wakeline-size', e.size); sessionStorage.setItem('wakeline-pending-code', code); location.reload(); return; } catch (x) { /* fall through */ } }
  toast('bad', e && (e.newer || e.size || e.damaged) ? e.message : 'That save could not be read.');
}
let storageWarned = false;
// An autosave that cannot be written leaves a notice that stays until one succeeds (a toast lasts seconds and the
// first failure comes while the welcome dialog is still open), with the save file and a retry to hand.
function warnStorage(e) {
  const full = e && (e.name === 'QuotaExceededError' || e.code === 22 || /quota/i.test(String(e.message)));
  const text = (full ? 'Autosave failed: the storage in this browser is full.' : 'Autosave is off: this browser blocks storage.') + ' Nothing is being saved in this browser. Download a save file to keep your progress.';
  let n = document.getElementById('storenote');
  if (!n) {
    n = document.createElement('div'); n.id = 'storenote'; n.className = 'toast bad'; n.setAttribute('role', 'alert');
    n.innerHTML = '<span></span><span class="row"><button class="mini" id="storedl">Download save file</button><button class="mini" id="storetry">Try saving again</button></span>';
    $('#toasts').prepend(n);
    n.querySelector('#storedl').onclick = () => downloadSave();
    n.querySelector('#storetry').onclick = () => { if (autosave()) toast('good', 'Saved in this browser again.'); };
  }
  n.firstChild.textContent = text;
  if (!storageWarned) { storageWarned = true; sfx('bad'); }
}
function storageWorks() { storageWarned = false; const n = document.getElementById('storenote'); if (n) n.remove(); }

function showCrash(err) {
  crash.shown = true; ui.paused = true;
  let box = document.getElementById('crash');
  if (!box) { box = document.createElement('div'); box.id = 'crash'; document.body.appendChild(box); }
  box.hidden = false;
  box.innerHTML = `<div class="cbox" role="alertdialog" aria-modal="true" aria-labelledby="crash-h">
    <h2 id="crash-h">Something went wrong</h2>
    <p>The game has paused so nothing else breaks. Your company is safe: copy the save code or download it as a file, then reload the page and load it from Company › Load save file.</p>
    <textarea id="crash-code" rows="3" readonly spellcheck="false">Making a save code…</textarea><p class="cnote" id="crash-src"></p>
    <div class="crow"><button type="button" id="crash-copy" disabled>Copy save code</button><button type="button" id="crash-dl" disabled>Download save file</button><button type="button" id="crash-rep">Copy error report</button></div>
    <div class="crow"><button type="button" id="crash-reload" class="primary">Reload the page</button><button type="button" id="crash-go">Try to keep playing</button></div>
    <p class="cnote">Error: ${String(err && err.message || err).replace(/[<&]/g, c => c === '<' ? '&lt;' : '&amp;')}</p></div>`;
  const ta = box.querySelector('#crash-code');
  // the copy and download buttons wait for a real save code (or the last autosave): never a placeholder or a message
  // Only ever this tab's own company: a fresh code, then an uncompressed one, then the copy this tab last saved; the
  // browser's shared autosave only if it is the same company (another tab may have put a different one there), and
  // always saying whose it is and from when.
  const src = box.querySelector('#crash-src');
  const ready = (code, from) => { ta.value = code; src.textContent = from; for (const id of ['#crash-copy', '#crash-dl']) box.querySelector(id).disabled = false; };
  const plain = json => 'W0:' + btoa(unescape(encodeURIComponent(json)));
  // Each copy is offered only after the game's own reader has opened it, so the code on offer always loads: the
  // company on screen if its cash and date are sound, then this tab's last good copy, then this company's autosave.
  const tries = [];
  let why = '';
  if (Sim.healthy(s)) { try { tries.push({ json: Sim.serialize(s), from: `${s.companyName}, ${Sim.dateStr(s)}: the company on screen now.` }); } catch (e) { why = 'it could not be written out'; } }
  else why = 'its cash or date is not a number';
  if (ui.lastGood) tries.push({ json: ui.lastGood.json, from: `${ui.lastGood.name}, ${ui.lastGood.date}: this tab's last good copy of its company (anything since is lost).` });
  let last = null; try { last = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { /* unreadable or blocked */ }
  const lastOk = last && last.seed === s.seed && last.companyName === s.companyName;
  if (lastOk) tries.push({ json: JSON.stringify(last), from: `${last.companyName}, ${Sim.dateStr(last)}: this company's last autosave (anything since is lost).` });
  crash.rescue = (async () => {
    for (const c of tries) {
      let code; try { code = await makeCode(c.json); } catch (e) { code = plain(c.json); }
      try { await readCode(code); } catch (e) { continue; }   // the reader refuses it: try the next copy
      ready(code, (why && !c.from.includes('on screen') ? 'The company on screen cannot be saved (' + why + '). Offered instead: ' : '') + c.from);
      return c.from;
    }
    ta.value = 'No copy of this company that the game can open again could be made' + (why ? ' (the company on screen: ' + why + ')' : '') + '. The browser\'s autosave holds ' + (last ? (lastOk ? 'this company, but it is damaged too' : 'a different company (' + String(last.companyName || '').replace(/[<>&]/g, '') + ')') : 'nothing') + ', so it is not offered here.';
    return null;
  })();
  box.querySelector('#crash-copy').onclick = async () => { try { await navigator.clipboard.writeText(ta.value); toast('info', 'Save code copied.'); } catch (e) { ta.select(); } };
  box.querySelector('#crash-dl').onclick = () => downloadText(`coastwise-rescue-${stamp()}.txt`, ta.value);
  box.querySelector('#crash-rep').onclick = async () => {
    const rep = JSON.stringify({ ...perfReport(), error: String(err && err.stack || err), recent: crash.errors }, null, 1);
    try { await navigator.clipboard.writeText(rep); toast('info', 'Error report copied. Paste it into a bug report.'); } catch (e) { downloadText('coastwise-error-report.json', rep); }
  };
  box.querySelector('#crash-reload').onclick = () => location.reload();
  box.querySelector('#crash-go').onclick = () => { box.hidden = true; crash.shown = false; crash.count = 0; ui.paused = false; syncInert(); };
  syncInert(); const first = box.querySelector('#crash-reload'); if (first) first.focus({ preventScroll: true });
}
function frame(now) {
  requestAnimationFrame(frame);
  if (R.lost) return;   // the graphics context is gone; see R.onRestored
  if (perf.lastNow) keep(perf.gap || (perf.gap = []), now - perf.lastNow, 240); perf.lastNow = now;
  if (crash.shown) return;   // frozen behind the crash screen
  const t0 = performance.now(), n0 = perf.ticks || 0;
  try { step(now); crash.count = 0; }
  catch (e) {
    console.error(e); crash.count++;
    if (crash.count >= 3) showCrash(e);   // three failed frames in a row: stop and protect the save
    else if (!ui.errShown) { ui.errShown = true; toast('bad', 'Something went wrong: ' + e.message); }
  }
  perfFrame(performance.now() - t0, (perf.ticks || 0) - n0);
}
function step(now) {
  const real = Math.max(0, (now - ui.last) / 1000), dt = Math.min(0.1, real); ui.last = now;
  keyCamera(dt);
  if (!ui.paused && !ui.modal) {
    // play time is real time, not the capped simulation step (at 5 frames a second that step would count half of
    // every minute); a gap over a second (a hidden tab, a stall) counts as one second, and hidden time not at all
    if (document.visibilityState !== 'hidden') s.playSec = (s.playSec || 0) + Math.min(1, real);
    ui.acc += dt * 1000 * ui.speed; let n = 0;
    while (ui.acc >= 100 && n < 12) { timedTick(); ui.acc -= 100; n++; }
    if (n === 12) ui.acc = 0;
  }
  if (ui.follow) { const sh = anyShip(ui.follow); if (sh) { R.cam.x += (sh.x - R.cam.x) * Math.min(1, dt * 3); R.cam.z += (sh.y - R.cam.z) * Math.min(1, dt * 3); } else ui.follow = null; }
  if (s.day !== ui.lastDay) { ui.lastDay = s.day; if (s.day % 30 === 0 && R.overlay && R.overlay !== 'depth' && R.overlay !== 'profit') setOverlay(R.overlay); }
  // the catchment overlay follows terminals as they are built and demolished (yours or a rival's), even while paused
  if (R.overlay === 'catchment') { const sig = s.terms.map(t => t.id).join(); if (sig !== ui.catchSig) { ui.catchSig = sig; setOverlay('catchment'); } }
  drainEvents();
  R.sync(s, false);
  R.draw(s, dt, ui.paused ? 1 : Math.min(1, ui.acc / 100), R.overlay === 'profit' ? routeProfitColor : null);
  updateLabels(); ambience(dt); guideCard(); scenarioResult();
  uiTimer += dt;
  if (uiTimer > 0.3) {
    uiTimer = 0; refreshTop();
    if (ui.panel && ui.panel !== 'menu') renderPanel(false);
    const sig = String(s.milestone); if (sig !== ui.lockSig) { ui.lockSig = sig; renderToolbar(); }
  }
}
$('#panel').addEventListener('pointerdown', () => { ui.panelDown = true; });
addEventListener('pointerup', () => { setTimeout(() => { ui.panelDown = false; }, 0); });
addEventListener('pointercancel', () => { ui.panelDown = false; });
const hdrObs = new ResizeObserver(() => document.documentElement.style.setProperty('--hdr', ($('#top').getBoundingClientRect().bottom + 8) + 'px'));
hdrObs.observe($('#top'));
{ const b = $('#top .btns'), more = () => b.classList.toggle('more', b.scrollWidth > b.clientWidth + 2 && b.scrollLeft + b.clientWidth < b.scrollWidth - 2);
  b.addEventListener('scroll', more, { passive: true }); new ResizeObserver(more).observe(b); }
// the overlay legend's height, so the First steps card sits below it rather than over it
new ResizeObserver(() => { const l = $('#legend'); document.documentElement.style.setProperty('--legh', l.hidden ? '0px' : (l.getBoundingClientRect().height + 6) + 'px'); }).observe($('#legend'));
try { R = new window.WakelineRenderer(cv); }
catch (e) {
  // Without the renderer nothing else can work: every game control is hidden and taken out of the tab order and the
  // accessibility tree, and only the explanation is left, announced and focused.
  for (const el of document.body.children) if (el.id !== 'fatal' && el.tagName !== 'SCRIPT') { el.inert = true; el.style.display = 'none'; el.setAttribute('aria-hidden', 'true'); }
  const f = $('#fatal'); f.hidden = false; f.setAttribute('role', 'alert'); f.tabIndex = -1;
  f.innerHTML = '<h2>Coastwise needs WebGL2</h2><p></p><p>Try an up-to-date Chrome, Edge, Firefox or Safari, and check that hardware acceleration is on in the browser\'s settings.</p>';
  f.querySelector('p').textContent = 'This browser did not provide it: ' + (e && e.message || e);
  f.focus({ preventScroll: true });
  return;
}
let pendingCode = null, pendingSeed = null, pendingMode = null;
try { pendingCode = sessionStorage.getItem('wakeline-pending-code'); pendingSeed = sessionStorage.getItem('wakeline-new-seed'); pendingMode = sessionStorage.getItem('wakeline-new-mode'); sessionStorage.removeItem('wakeline-new-mode'); sessionStorage.removeItem('wakeline-pending-code'); sessionStorage.removeItem('wakeline-new-seed'); } catch (e) { /* storage blocked */ }
let resume = false; try { resume = sessionStorage.getItem('wakeline-resume') === '1'; sessionStorage.removeItem('wakeline-resume'); } catch (e) { /* storage off */ }
const saved = pendingSeed ? null : loadAutosave();
start(saved || Sim.create(pendingSeed ? +pendingSeed : (Math.random() * 1e6) | 0, newOpts({ sandbox: pendingMode === 'sandbox' })));
if (pendingCode) readCode(pendingCode).then(st => { start(st); toast('good', 'Company loaded.'); }).catch(e => toast('bad', e && (e.newer || e.size || e.damaged) ? e.message : 'That save code could not be read.'));
ui.started = true; setTouchMode(TOUCH); document.body.classList.toggle('touch', TOUCH); $('#camctl').hidden = !TOUCH;
if (ui.unreadable) showUnreadable(); else if (resume && saved && !pendingCode) toast('info', 'The graphics restarted. Your company carries on where it was saved.'); else showWelcome(saved && !pendingCode ? 'continue' : 'first');
// when the browser gives the graphics back after taking them away (a phone asleep, another app), the company is saved
// and the page reloads straight into it
R.onRestored = () => {
  if (ui.unreadable) { location.reload(); return; }   // that save is untouched in its slot, and its dialog comes back
  if (autosave()) { try { sessionStorage.setItem('wakeline-resume', '1'); } catch (e) { /* storage off */ } location.reload(); return; }
  // the company could not be saved here (storage full or off): nothing is lost until the player has a copy
  setPaused(true);
  const box = modal(`<h1>The graphics stopped</h1><p class="lede">The browser took the graphics away and has given them back, but the page has to reload to draw again.</p>
    <p>This browser could not save your company, so download it first, then reload and open it with Company › Load save file.</p>
    <div class="mrow"><button id="gl-dl" class="primary">Download save file</button><button id="gl-re">Reload the page</button></div>`, 'glost');
  box.querySelector('#gl-dl').onclick = () => { downloadText(`coastwise-${stamp()}.json`, Sim.serialize(s)); box.querySelector('#gl-re').classList.add('primary'); };
  box.querySelector('#gl-re').onclick = () => location.reload();
};
window.wakeline = { get state() { return s; }, ui, R, Sim, setOverlay, setTool, renderToolbar, openPanel, select, start, makeCode, readCode, perfReport, perf, autosave, refreshTop, renderPanel, showWelcome, updateStatus };
perfInit();
requestAnimationFrame(frame);
})();
