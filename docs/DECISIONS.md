# Design decisions

Decisions made on 2026-12-06 that set the direction for the next work, with dated rows added since. The decisions are as they were made; the "built" notes in brackets describe the game as it is now, and their counts (first steps, challenges) are taken from `GUIDE` and `CHALLENGES` in `sim.js`.

| Area | Decision |
| --- | --- |
| Pacing | A skilled player reaches 25,000 units delivered (Shipping house) in about 2 to 3 hours. At 1× a game year is 6 real minutes and the scripted company gets there around year 5, so the early game needs slowing once a human run is timed. Tides in 0.2 widened where ships can go and sped the scripted company up further; Company › Your pace now records play time at each milestone |
| Endgame | Scenarios with goals and deadlines, optional challenges, and open sandbox play after the last unlock (built: 3 scenarios, 15 challenges: ten regular, five hard) |
| Difficulty | Sandbox mode (built) alongside the normal rules; no Hard mode or sliders for now |
| First hour | Guided first goals that tick themselves off, taught through the Harbour board (built: 9 first steps) |
| Sound | Interface sounds plus ambient sound that follows the camera; no music (built, synthesised in the browser) |
| Devices | Desktop first, tablets best-effort, phones not supported (built: bigger touch targets on coarse pointers) |
| Colour | Colour-blind-safe palettes by default for everyone (built) |
| Rivals | Real pressure: rivals pick profitable routes, stay, build their own terminals and compete on price (built) |
| Route orders | Wait for a full load, timetables, and per-stop cargo filters (built) |
| Phase 2 | Two tides a game day (±0.4 depth); ships wait at anchor for high tide with a visible label; locks, pilots, and berth queues shown on the map and in route panels (built) |
| Map fairness | Every map guarantees a good first route near the start (built). Since 2026-12-08: a passenger route and a cargo route that make money, which the first steps lead to |
| Supply chains | An industry inspector, a supply-chain overlay and a chain diagram panel (all built) |
| Deep water | Every map has a deep-water site near a town and one by the refinery (built), and a first deep-water route should pay back its ship and berth within about 2 game years (built and tested: a median of 23 months over ten maps) |
| Long game (2026-12-08) | Twelve milestones up to 1,500,000 units, six more ships, five more industries and four more cargos, and more towns and producers per map, so there is always a next goal (built in 0.3.0) |
| Competition (2026-12-08) | Rivals grow with the company: more lines, services, ships and pull as units, passengers or value pass 250,000, 500,000 and 1,000,000 (built in 0.3.0) |
| Expansion (2026-12-08) | Buy land around the home coast a region at a time, from $250,000, as in a city builder; ships sail anywhere and building needs owned land (built in 0.3.0: eight regions around a 100 × 100 home coast in a 160 × 160 world) |
| Coasts (2026-12-10) | Six kinds of coast to choose for a new sea (mixed, fjords, archipelago, river delta, reef, northern ice) and a 220 × 220 world with a second ring of 16 regions; land past the first ring rises 10% a region; an icebreaker, an ice-class barge and a hovercraft for the new coasts (built, unreleased) |
| Changing coasts (2026-12-10) | From a coasts-and-waves lecture: spring and neap tides, magnified up long inlets; silt that refills dredged channels; erosion from the eleventh year that straightens the coast and can take buildings after a year's warning (half refunded), answered by seawalls, groins and breakwaters; sea stacks; a seventh coast of atolls. Silt and erosion are on for new companies, with a switch each, and off for saves made before them. Left out: tsunamis (destruction no one can prepare for), rip currents (they matter to swimmers, not ships), global sea-level change and ocean circulation (too slow or too large for this map) (built) |

## Order

1. Quick wins (built): Sandbox mode, colour-safe palettes, map guarantees, the industry inspector.
2. Rivals and route orders (built in 0.2.0).
3. Guided first goals (built in 0.2.0).
4. Phase 2: depth and ports (built in 0.2.0).
5. Version 0.3.0 (built): regions, new chains and ships, twelve milestones, rising competition.
6. Next: a timed human run to set the pacing, including land prices against what a human company earns.
