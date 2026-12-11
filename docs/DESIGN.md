# Coastwise design notes

In Coastwise you run a shipping line on a coast of open sea, rivers, lakes and deep water. Towns and industries are placed by the map and grow on their own; you own the terminals, ships and routes that connect them. Ships move on water by A\* in 8 directions without cutting corners, and each ship's draft limits where it can go. Income is pay per delivery: amount × rate × distance × a lateness factor. Unlocks come from units delivered and from Harbour board requests.

Every number below is the current value in `sim.js`. Time runs at 10 ticks a day and 30 days a month; the game starts in January 2026 with $250,000.

## World

Every game runs on a 220 × 220 world. With regions (the default) its middle 100 × 100 is the home coast, generated exactly as the standard map always was, and two rings 30 tiles wide around it are generated afterwards (see Regions below). The open sea generates all 220 × 220 at once, as the old large map did. On the open sea the first routes are priced only between each town and its five nearest, and each producer and its five nearest buyers, which keeps a new map to about a second; the 100 and 160 maps still price every pair.

On the home coast the lowest 60% of heights become sea, lakes drain through rivers, and channels join every navigable body to the main sea. It starts with 10 to 12 towns; one each of factory, steel mill, refinery, sawmill, cement works and cannery; 2 or 3 each of mines, farms and fisheries, 1 to 3 forests, 1 or 2 quarries and 3 offshore oil rigs. Producers are placed in turns, so a crowded map still gets some of each. The open sea has about 45 towns and 41 industries.

Every map makes four guarantees (`mapGuarantees` in `sim.js`):

These hold for the home coast (and for the open sea, which is generated the same way at its own size).

1. The first passenger route is the pair of towns 8 to 60 tiles apart, with the ferry (river or coastal), that has the highest estimated monthly profit. It must make at least $300 a month at full running costs after a shipyard's upkeep.
2. The first cargo route runs from a mine, forest or farm to a buyer, with a barge or a feeder ship, chosen and checked the same way. Its terminal sites are kept clear of the passenger sites.
3. A town has a cargo-terminal site whose quay touches the main deep-water body.
4. The refinery has a cargo-terminal site in reach whose quay touches it too, so the first tanker has somewhere to go.

When deep water lies out of reach, generation carves one natural deep channel along existing water to the nearest suitable quay site. When a route guarantee fails, the map is regenerated from a seed derived from yours, so a seed always gives the same map. In tests, 40 of 40 seeds meet all four guarantees and 12 needed a regenerated map.

The estimate (`estimateRoute`) takes the supply in reach of each stop, the ship's capacity, the time each leg takes (late cargo pays less), running costs, pilots and terminal upkeep. Against full simulation it is usually within 20%. The route editor shows it while you pick stops. For more than one ship it gives each ship's round trip (`roundDays`, the same for one ship or five) and the time between evenly spaced sailings (`intervalDays`, the round trip divided by the fleet).

| Depth class | Minimum depth | Hulls |
| --- | --- | --- |
| Small craft | 0.6 | River ferry, barge, ice-class barge, hovercraft |
| Coastal | 2.0 | Coastal ferry, feeder ship, fast catamaran, coastal tanker, reefer, night ferry |
| Deep | 5.0 | Tanker, cruise ship, container ship, bulk carrier, ultra container ship |

The pusher convoy is a small craft too.

### Coasts

New sea offers seven kinds of coast (`COASTS` in `sim.js`), stored in the save as `coast`. Each changes the raw height field (`coastRaw`), the share of the map under water and how heights become land and sea (`coastShape`), then adds its own feature after the rivers are cut (`applyCoast`). The outer rings use the same three steps, so they match the home coast.

| Coast | Land and sea | Feature |
| --- | --- | --- |
| Mixed (`classic`) | The original map, term for term | None |
| Fjords | A sharper fall to the sea; water 2.6 deep or more right at the shore; land 1.25 times as steep | About 9 inlets per 100 × 100, each walking 18 to 40 tiles uphill from the shore, 6.5 deep at the mouth and 3 at the head |
| Archipelago | Extra fine-grained noise and a weaker slope, so the land breaks into islands; 64% sea; sounds 1.1 to 10 deep | None |
| River delta | Low, flat land (0.6 plus 0.42 times the height); 56% sea on a gentle shelf | On a whole map, a trunk three tiles wide and 2.5 deep from the west edge to a fork 20 tiles from the sea, then four channels 2.3 deep fanning out to it; mud flats 0.55 deep (small craft at high tide only) in patches up to 6 tiles from the shore, never beside a channel |
| Reef coast | As the mixed coast | A reef two tiles wide, 6 and 7 tiles out from the shore, 0.22 deep (under `TIDAL_FLOOR`, so no ship crosses it at any tide) and broken where a noise field is high; behind it a lagoon no deeper than 1.8, except behind each pass, where deep water reaches the shore |
| Atolls | Volcanic islands: cones on a jittered 26-tile grid (radius 7 to 14), over a shore that keeps the home coast's west for towns; 66% sea, falling steeply into deep water | A fringing reef 2 tiles out round every island, with a shallow fringe 1.4 deep inside it, broken at passes; out in deep water (13 or more tiles from land), atolls of radius 6 to 10: a ring of reef 0.22 deep with sandy islets, one pass 5.8 deep and two 2.4 deep, round a lagoon 2.2 to 3.8 deep |
| Northern ice | As the mixed coast | From the first December (the winter a company starts in, January to March, stays open) to the end of March (`iceSeason`), every river and lake tile and every tile under 2.0 deep freezes (`s.ice`, worked out each month and on loading, not saved); `wetNow` is false on ice, so ships wait with `hold = 'ice'` |

Reef tiles are flagged in `s.reef`, saved with the other tile layers; dredging a reef tile clears the flag, and any reef tile that generation later digs through (a channel joining two waters, a deep harbour) is cleared too. In the renderer the depth texture carries ice in its green channel and reef in its blue, and the water shader draws them over the water. In tests 6 of 6 seeds of every coast meet all four map guarantees; the delta needs the most regenerated maps (about one in three).

Sea stacks (`s.stack`, saved) stand off rocky headlands on every coast but the delta and the archipelago: open water 0.6 to 8 deep with water on all eight sides, with land higher than 0.8 (2.2 on the fjords, 1.2 on the atolls) within three tiles but no more than 14 land tiles in that 7 × 7 square. About 4 per 100 × 100 (7 on the fjords), at least 7 tiles apart, none within 5 tiles of a site First steps marks or 3 of a town or industry; they are placed after the map guarantees are settled, and if one still spoils a guarantee that map has none. No ship passes a stack (`wetMax`, `wetNow`), and no berth sits on one. The renderer draws each as a column of rock with grass on top.

### Regions

The first ring is cut into eight regions: four sides 100 by 30 tiles and four corners 30 by 30. The second ring adds 16: four far sides 100 by 30 and twelve pieces 30 by 30, making a 5 × 5 grid. A region is bought in the Land panel when it touches one you own; the first costs $250,000 and each one after it 40% more up to the eighth, $8,595,000 for the first ring; past that each costs 10% more than the one before, from $3,690,000 to $15,410,000, $132,630,000 for the second ring. Building terminals, shipyards and locks and dredging need owned land (`placeCheck`, `lockCheck`, `dredgePlan`); ships sail anywhere, and a route may not stop at a terminal on land you do not own (an oil rig's own berth, say). Rivals build only on owned land, Harbour board requests come only from it, and new towns and industries appear only on it, up to 24 of each per 100 × 100 owned. Bought land counts in company value at its price.

Each ring's terrain continues the home coast's own height field past its edges (`expandFrom`, which grows a world one ring at a time: 100 to 160 to 220), blended over 12 tiles. The home coast falls from hills in the west to open sea in the east, so past its edges that slope folds back: the west ring runs down into valleys and lakes, and the east ring rises to a far shore with islands across the sound. Each ring then gets rivers from its high ground (six for the first, more for the wider second), its own channels to the sea (dug with a heap search that never cuts into the home coast), trees, and towns and industries at one and a half times the home coast's counts: 16 to 19 towns and 33 to 35 industries. Water behind the home coast's rapids is fenced off by a strip of shore wherever it reaches the edge, so a lock is still the only way in; ponds of under 16 tiles left cut off are filled in. Building the 220 × 220 world takes 300 to 600 ms.

An older save from a 100 × 100 map opens as the home coast of a new world, with every position moved 60 tiles in; a 160 × 160 save gains the second ring and moves 30 tiles in, keeping the regions it owned (an open sea stays all yours). Past the world's edge the renderer draws 64 tiles of shore that slope from the edge heights into the sea, with some noise for an uneven coast; nothing out there can be reached.

### Tides

Charted depths are at low water. High water comes once every two game days (`tide` in `sim.js`; two seconds at normal speed, so it can be seen). The range follows the moon (`springNeap`): at spring tides, the 1st and 16th of each 30-day month, the open coast's tide adds 0.8; at neap tides, a week later, `NEAP` (0.65) of that, 0.52. Water within 0.8 of a draft is tidal: paths may cross it, but a ship waits at anchor until the water is deep enough. Tidal water starts at 0.25 deep, so land never floods.

A long, narrow inlet funnels the tide and magnifies it, as in the Bay of Fundy. `coastFields` gives each tile of sea and tidal river a factor from 1 to 2.3 (`s.tideAmp`, saved, as hundredths over 1): enclosure is the share of 16 directions with land within 8 tiles, distance is the number of steps along tidal water from the open sea (enclosure under a third), and the factor is 1 + 1.3 × clamp((distance − 3) / 22) × clamp((enclosure − 0.45) / 0.4), smoothed over a 5 × 5 square. Lakes and water behind rapids keep the open coast's tide. `wetMax`, `wetNow`, `tidalTile` and berths (`berthFits`) all use the tile's own tide.

The route finder adds 1.5 to a step through tidal water and 6 to one that only spring tides cover, so ships go round where the detour is short. The route planner counts the expected wait (`tideWait`): each stretch of tidal water costs one wait for a high enough tide (for water only springs cover, the share of the lunar half-cycle it is shut, squared, times half of it), and a stretch too long to cross while the tide stays up costs a further wait for each high water it takes. The First steps routes are chosen on these estimates.

The renderer draws the water as a grid every two tiles, each point raised by the tile's factor (kept in the depth texture's alpha channel), so an inlet floods its shore further than the open coast; the wet shore, houses, trees and plinths follow the local high-water mark. The top bar names spring and neap tides.

### The changing coast

New sea has two switches, both on to start with: silt and erosion (`s.coastal`). A save from before format 9 loads with both off.

Silt. `dredge` remembers each corner's height before its first dredge (`s.hc0`, saved). Each month (`siltMonth`) every remembered corner rises back toward that height by 0.035 times the average, over the water tiles beside it, of 0.35 plus 1.3 times its exposure (`s.expo`: how far the water runs toward the prevailing waves, out to 16 tiles, along three rays), times 0.7 in rivers and 0.25 in lakes, and 2.5 times as fast in a month with a storm. A corner with no water left beside it settles straight back. A tile none of whose corners is still dug out is no longer dredged. A typical channel cut from 1.0 to 2.6 in open water is tidal for coastal ships after about a year and a half and shut to them, even at spring tides, after about three and a half. Dredging water that is still marked dredged costs half. A deep-water berth's corners are forgotten: its upkeep keeps it dredged. Each month a route whose way between two stops silt has shut gets a warning, and one whose course now crosses a dredged tile shallower than its draft is told once a year.

Erosion starts in January of the eleventh year (`ERODE_FROM`, month 120); the month before, the player is warned. Each January (`erosionYear`) the stretches marked a year before go, unless a seawall guards them, and new ones are marked: half a percent of the sea shore that can erode, picked by score with some chance and spread at least 3 tiles apart. The score (`erosionScore`) is (0.15 + the greatest exposure of the sea beside it) × (water among its eight neighbours / 8)^1.5 × softness (1.4 below 1 high, 1 up to 2.5, 0.45 above; times 0.45 on the fjords, 1.4 on the delta, 1.2 on the archipelago, 0.8 on the atolls) × the defences nearby. Headlands, with water on most sides, wear fastest, so the coast straightens. Towns, industries, map edges and shore beside rivers and lakes only do not erode. A lost tile (`erodeTile`) drops to 0.8 deep: corners shared with a town, an industry or another building stay, and the others go deeper to make up for them, up to 3 (beyond that the tile stays). A high, rocky headland tip (five or more water neighbours) leaves a stack half the time. The sand goes down-drift (`depositSand`): along the shore in the direction the prevailing waves push it, up to two tiles of shallow sea 2 to 8 tiles away are raised by up to 0.45, never shallower than 0.35, never touching a berth, a lock or a terminal, and undone if they would cut any route (`shoal`). A terminal or shipyard on a lost tile goes with it (`loseTerminal`): its routes skip it (a route left with fewer than two stops closes and its ships are sold; ships bound for it sail on to their next stop), rival services that called there close, and half of what was spent on it (building, extra berths, a deep-water berth) is refunded. While pirates hold a ship on one of its routes it waits a year.

Sea defences (`DEFENCES`, `s.defences`): a seawall ($8,000, $60 a month) on the shore guards its own tile and the eight around it, and doubles the score of shore 2 to 6 tiles down-drift of it (within 2 tiles of the line). A groin ($5,000, $40) on the shore cuts the score of shore up to 4 tiles up-drift to 0.35 times and raises shore down-drift 1.6 times; each January it shoals the sea just up-drift of it by 0.3. A breakwater ($30,000, $150) is built up as land in open sea up to 4.5 deep with water on all eight sides (through `fill`, so it is refused where it would cut a route or touch a berth); ships within 5 tiles of it are not slowed by storms (`sheltered`), shore within 4 tiles of it scores 0.25 times, and each January the sea between it and the nearest shore shoals by 0.3, the last stretch to dry land, until a bar of sand ties it to the shore. Demolishing a defence refunds a quarter; one left standing in the water when the shore behind it goes is lost. The Coastal change overlay shows shore marked for the sea, shore a seawall guards, dredged water that is silting and where the tide is magnified; the Harbour board lists your buildings on marked shore.

### Rapids and locks

Generation puts two rapids (five on the large sea) across narrow stretches of river, each a band from bank to bank that no ship passes. A lock on the middle tile ($25,000, $200 a month) lets small craft and coastal ships through, one at a time, each passage taking 6 ticks; ships queue in arrival order. Rapids never sit within 5 tiles of a town or industry, so a lock can open up an inland lake, a factory or a forest.

## Cargo and pay

| Cargo | Rate per unit per tile | Days before pay drops |
| --- | --- | --- |
| Passengers | 0.32 | 8 |
| Food | 0.45 | 12 |
| Goods | 0.55 | 15 |
| Fuel | 0.50 | 18 |
| Steel | 0.48 | 25 |
| Timber | 0.36 | 25 |
| Ore | 0.34 | 30 |
| Oil | 0.40 | 30 |
| Fish | 0.58 | 6 |
| Cement | 0.50 | 30 |
| Lumber | 0.46 | 25 |
| Stone | 0.30 | 35 |

Pay = amount × rate × max(4, distance) × time factor. The time factor drops 2% for each day past the grace period, to a floor of 25%. Cargo collects only at terminals that a suitable ship calls at, and a terminal holds at most 3,000 units of each cargo.

## Industries and towns

Before the season is applied, a mine makes 210 ore a month, a forest 180 timber, a farm 195 food, a quarry 240 stone, a fishery 165 fish and an oil rig 450 oil.

| Processor | Takes | Makes | Per unit taken |
| --- | --- | --- | --- |
| Steel mill | Ore | Steel | 0.7 |
| Factory | Ore, timber, steel | Goods | 0.5, 0.6, 1.1 |
| Refinery | Oil | Fuel | 0.6 |
| Sawmill | Timber | Lumber | 0.75 |
| Cement works | Stone | Cement | 0.6 |
| Cannery | Fish | Food | 0.9 |

Towns make pop ÷ 250 passengers a day, times the season. Monthly growth is 0.1% + 0.8% × passenger service + 0.5% × goods service + 0.5% × food service + 0.3% × fuel service (0.6% in winter) + 0.3% × cement service + 0.3% × lumber service, up to 30,000 people. Towns take goods, food, fuel, cement and lumber at cargo terminals. Fish keeps only 6 days before its pay drops, so a fishery wants a cannery or town close by.

A new town appears every 7 months and a new industry every 10 months, on land you own, up to 24 of each per 100 × 100 owned. When a chain loses its last processor or producer, one is founded the next month.

## Ships

| Ship | Carries | Capacity | Draft | Speed (tiles per tick) | Price | Running cost per month | Unlocks at (delivered) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| River ferry | Passengers | 35 | Small | 0.30 | $14,000 | $250 | 0 |
| River barge | Ore, timber, food, goods, steel, stone, fish, cement, lumber | 90 | Small | 0.24 | $16,000 | $280 | 0 |
| Coastal ferry | Passengers | 140 | Coastal | 0.42 | $48,000 | $1,100 | 0 |
| Feeder ship | Every cargo except passengers | 260 | Coastal | 0.36 | $52,000 | $1,200 | 0 |
| Tanker | Oil, fuel | 900 | Deep | 0.40 | $120,000 | $2,600 | 5,000 |
| Cruise ship | Passengers | 520 | Deep | 0.55 | $180,000 | $4,200 | 25,000 |
| Container ship | Goods, food, timber, steel, lumber, cement, fish | 900 | Deep | 0.48 | $160,000 | $3,600 | 25,000 |
| Fast catamaran | Passengers | 160 | Coastal | 0.80 | $120,000 | $3,000 | 80,000 |
| Coastal tanker | Oil, fuel | 380 | Coastal | 0.36 | $68,000 | $1,500 | 2,500 |
| Pusher convoy | Ore, stone, timber, lumber, cement, steel, food | 230 | Small | 0.22 | $42,000 | $650 | 10,000 |
| Reefer | Fish, food | 240 | Coastal | 0.56 | $82,000 | $1,900 | 10,000 |
| Night ferry | Passengers | 340 | Coastal | 0.46 | $115,000 | $2,500 | 50,000 |
| Bulk carrier | Ore, stone, timber, cement, steel | 1500 | Deep | 0.38 | $200,000 | $4,100 | 120,000 |
| Ultra container ship | Goods, food, lumber, cement, steel, fish | 2600 | Deep | 0.50 | $400,000 | $8,200 | 200,000 |
| Ice-class barge | As the river barge | 70 | Small | 0.22 | $30,000 | $520 | 0 (ice coast only) |
| Hovercraft | Passengers | 50 | Small | 0.62 | $60,000 | $1,500 | 2,500 |

The ice-class barge sails through winter ice (`iceClass`). The hovercraft (`hover`) moves wherever water is navigable at high tide (`wetMax`), so it never waits for the tide or the ice. On the ice coast the Coast guard tray adds the icebreaker ($60,000, $1,400 a month, small craft, speed 0.45), which fights no pirates and guards no ships: tiles within 1.5 of it are cleared of ice as it sails and stay open for 30 days after it last passed (`breakIce`, `ICE_LANE`, saved as `iceOpen`), so a route it sails at least once a month stays open. Rival lines cannot buy one, but their ships use its lanes. Ships and coast guard types with a `coasts` list are sold only on those coasts (`soldHere`), and the trays hide them elsewhere.

## Construction

| Item | Cost | Upkeep per month | Notes |
| --- | --- | --- | --- |
| Passenger terminal | $15,000 | $250 | Catchment radius 4 |
| Cargo terminal | $20,000 | $350 | Catchment radius 5 |
| Shipyard | $10,000 | $100 | Ships are bought here |
| Extra berth | $12,000 | +$150 | Up to 3 berths; 4 from 10,000 delivered, 5 from 120,000 |
| Deep-water berth | $25,000 | +$200 | Unlocks at 5,000 delivered |
| Dredging to 2.6 deep | $2,500 per tile | | |
| Dredging to 5.6 deep | $9,000 per tile | | Unlocks at 25,000 delivered |
| Building up land to 0.6 high | $2,000 per tile + $1,500 per unit of depth | | Refused where it would cut a route or make a berth shallower |
| A region of land | $250,000, then 40% more each up to the eighth and 10% more each after | | Regions map only |

A town adds 1 + ⌊√pop ÷ 14⌋ to a terminal's catchment radius.

Terrain heights live on tile corners, so deepening one tile also lowers the corners it shares with its neighbours. Dredging therefore skips water that shares a corner with a town or industry tile. Building up land raises corners the same way, and so can make a neighbouring berth shallower or close a channel; `fill` applies the change, checks every berth's depth class and every route's paths, and puts everything back if either got worse.

## Finance, gentle start and progress

You can borrow up to $300,000 in $25,000 steps at 0.5% a month. The game ends after 3 months below $0 with the loan maxed out.

| Rule | Years 1 and 2 | Year 3 | Year 4 on |
| --- | --- | --- | --- |
| Starter ships | 40% off | Discount fades to 0 | Full price |
| Ship running costs | 30% off | Discount fades to 0 | Full cost |
| Loan interest | None | Rises to 0.5% a month | 0.5% a month |
| Foreclosure on a maxed-out loan | Never | After 3 months in the red | After 3 months in the red |

| Units delivered | Milestone | Grant | Unlocks |
| --- | --- | --- | --- |
| 500 | First voyages | $5,000 | A first grant |
| 1,000 | Ferry line | $8,000 | A grant |
| 2,500 | Coastal line | $15,000 | Coastal tanker, hovercraft |
| 5,000 | Harbour line | $40,000 | Tanker, deep-water berths, cutter |
| 10,000 | River company | $50,000 | Pusher convoy, reefer, a fourth berth per terminal |
| 15,000 | Port company | $60,000 | A bigger grant |
| 25,000 | Shipping house | $80,000 | Cruise ship, container ship, deep dredging, patrol boat |
| 35,000 | Coastwise trader | $90,000 | A bigger grant |
| 50,000 | Fleet operator | $100,000 | Night ferry |
| 65,000 | Merchant fleet | $120,000 | A bigger grant |
| 80,000 | Sea lane | $150,000 | Fast catamaran |
| 120,000 | Bulk trader | $180,000 | Bulk carrier, a fifth berth per terminal |
| 160,000 | Trading house | $210,000 | A bigger grant |
| 200,000 | Global carrier | $250,000 | Ultra container ship |
| 275,000 | Line of the tides | $280,000 | A bigger grant |
| 350,000 | Ocean line | $300,000 | A bigger grant |
| 600,000 | Shipping empire | $400,000 | A bigger grant |
| 1,000,000 | Admiral of the coast | $600,000 | A bigger grant |
| 1,500,000 | Legend of the sea | $1,000,000 | A bigger grant |
| 2,500,000 | Master of the seven seas | $1,500,000 | The last title |

## Seasons and rivals

| Output | Winter | Spring | Summer | Autumn |
| --- | --- | --- | --- | --- |
| Passengers | ×0.75 | ×1.0 | ×1.45 | ×0.95 |
| Food | ×0.5 | ×0.9 | ×1.0 | ×1.7 |
| Timber | ×1.2 | ×1.0 | ×0.9 | ×1.0 |
| Oil | ×1.15 | ×1.0 | ×0.9 | ×1.0 |
| Ore | ×0.9 | ×1.0 | ×1.05 | ×1.05 |
| Stone | ×0.85 | ×1.0 | ×1.05 | ×1.05 |
| Fish | ×0.7 | ×1.0 | ×1.2 | ×1.0 |

Each winter day has a 3.5% chance of a storm lasting 2 to 4 days, slowing coastal and deep-water ships by a quarter.

After the gentle start, every 4 months a rival line looks for a service. It estimates each candidate's monthly profit from the supply in reach, the distance, its ship's capacity, running costs and your dock fees, and starts only one that should pay: either between two of your terminals that trade with each other, or from a cargo terminal of its own that it builds beside a mine, forest or farm no terminal reaches yet. Up to three rivals run up to three services each, starting with $150,000 each, at first; competition then grows with the company (below). A rival keeps a service for at least two years and closes it if it lost money over the past year (the sum of its last 12 monthly results, as for the All in the black challenge; the Routes panel's yearly pace is a smoothed figure); its own terminal closes when no service uses it. A service closed for losing money is remembered (`s.rivalShun`, by the berths it ran between, or for a rival's own terminal by the producer it served) and no line tries it again for ten years: the estimate that started it would only start it again. Rival ships use your berths, take up to half of the waiting cargo and pay a dock fee per call.

Where several terminals reach the same producer, its output splits between them by service: ships on the route times 30, divided by the route's length, and for your terminals times the pull of your fare level. You cannot route through, extend or demolish a rival's terminal.

| Fare level | Pay | Pull on shared cargo |
| --- | --- | --- |
| Low | ×0.85 | ×1.35 |
| Standard | ×1.0 | ×1.0 |
| High | ×1.2 | ×0.7 |

Competition grows with the company. A level is reached when units delivered, passengers carried or company value passes its threshold, whichever comes first, and never drops. The player is told when it happens, and Finance shows the level and what brings the next one. A new line arrives once every line already here runs two services; otherwise the smallest line grows. Rivals' fleets are capped at (2 + your ships ÷ 6 + owned area) × (1 + level ÷ 2) + 3 × level ships, times two.

| Level | Units or passengers | Company value | Rival lines | Services each | Looks every | Ships per service | Pull on shared cargo | Starting capital |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Local lines | 0 | $0 | 3 | 3 | 4 months | 1 (2 on rivers) | ×1.0 | $150,000 |
| Regional competition | 250,000 | $500,000 | 4 | 4 | 3 months | 1 (2 on rivers) | ×1.1 | $300,000 |
| National carriers | 500,000 | $750,000 | 5 | 5 | 3 months | 2 (3 on rivers) | ×1.2 | $450,000 |
| Global giants | 1,000,000 | $1,000,000 | 6 | 6 | 2 months | 2 (3 on rivers) | ×1.35 | $600,000 |

| Dock fee | Per call | Share of the rival's takings | Effect on new rivals |
| --- | --- | --- | --- |
| Low | $100 | 2% | All may enter |
| Standard | $250 | 5% | All may enter |
| High | $600 | 12% | 60% are put off |

## Routes and ports

### Orders

Each stop can wait for a full load, for 1 to 60 days, and can load and unload everything, nothing or one cargo; a ship only loads cargo that a later stop will unload. A timetabled route spaces departures from its first stop at the measured round-trip time divided by the number of ships, holding a ship for at most one gap.

### Pilots

By default a route takes a pilot at every call: $25 for small craft, $60 for coastal ships and $150 for big ships, and ships move at 80% speed for the first three and last four tiles of each leg. Without pilots there is no fee or slowdown, but each call has a 3% chance of running aground: three days lost and repairs of 8% of the ship's price.

### Queues

A terminal with every berth busy queues arriving ships at anchor; the map labels each queue, and the terminal inspector suggests adding a berth.

### Deep-water payback

`test/systems.js` builds the first deep-water investment on ten maps: a cargo terminal with a deep-water berth by the refinery, a shipyard with a deep-water berth, and a tanker from the nearest oil rig. The ship and the two berths ($170,000) pay back in a median of 23 months, between 17 and 27 on every map. The test fails if the median goes over 24 months.

## First steps, scenarios and challenges

Nine first steps (`GUIDE`) run from a pier by a town to 5,000 units delivered, with rewards of $5,000 to $10,000 (nothing in sandbox). They name the towns, industries and ships of the guaranteed routes and mark each site on the map; the shipyard site is one that both first ships can reach, or a second one is marked for the cargo ship. Played through on ten maps, the guided company makes $1,000 to $4,900 a month on average from month 4, and $1,800 to $8,000 in year 4 at full costs. Scenarios (`SCENARIOS`) are a fixed seed, starting money, a goal and a deadline: Ferry company allows passenger ships only, and Market leader brings rivals in from month 6, counting a month towards its streak only while a rival runs ships. The challenges are described below. Sound is synthesised in the browser: surf that grows louder over water and when zoomed in, gulls in fair weather, rain and wind in storms, and short tones for actions and news.

## Modes, inspector and colour

Sandbox mode (`create(seed, { sandbox: true })`) unlocks every ship and upgrade, tops cash up to $1 billion each month and skips foreclosure; it is saved with the company. Clicking an industry shows what it takes and makes, the conversion ratio for each input, who supplies it, who buys its output, and which of your terminals and routes serve it. Overlays use blue for served or profitable and red for not, and blue and orange for passenger and cargo catchments, so they stay readable for the common forms of colour blindness.

Fifteen optional challenges (`CHALLENGES`) are checked as each month ends, so a test that looks at "the month" sees the one just run. Ten are regular: Fleet of twenty, All in the black, Upriver, Cruise line, Top of the market, Debt free, Millionaire (a company value of $1,000,000), Full manifest (every cargo delivered once), Mixed fleet (eight kinds of ship at once) and Pirate hunter (10 pirate boats sunk by your coast guard; `piratesSunk` keeps the tally when ships are sold). Five are marked `hard` and listed apart, for a very large company or many years of play: Armada (50 ships), Ferry fleet (250,000 passengers), Landowner (every region; regions map only, about $141 million of land), Ten good years (120 months with money in the bank) and Multimillionaire ($10,000,000).

Design decisions for the next work are in [DECISIONS.md](DECISIONS.md).

## Architecture

`sim.js` is a deterministic simulation with no DOM. It is built once per map size (`Sim.sized(100)`, `Sim.sized(160)`, `Sim.sized(220)`), because each world asks the next smaller copy for what it surrounds. It holds world generation, the water graph, A\* with a path cache, production, ships, rivals, the economy and saves. The route finder's step costs (`costClass`: impassable, a lock, water only spring tides cover, tidal water, water just deep enough, open water) are kept per draft class in `s.stepCost` beside the connected waters and updated with them. The path cache holds only what a fresh search would find: when any tile's step cost changes for a draft class, every cached path for that class is dropped. So a game that runs on and the same game saved and loaded, which starts with an empty cache, choose the same courses tick for tick. Silt rarely moves a tile across a cost threshold, so most months drop nothing. The connected waters (`s.comp`, one labelling per draft class) are kept up to date piece by piece (`updateComps`): a class whose passable water did not change is left alone, water added joins (and merges) the waters beside it, and only water taken away makes that class be worked out again. A winter's erosion, and a month's silt (taken a 16 × 16 block of dredged corners at a time), change many tiles: they measure the routes once, at the end, and the sand it moves checks that each route stays open by the components alone, without a search. A coast guard ship posted between ports takes its legs from the path cache, and a chasing boat keeps its course while it still ends within a tile of its quarry. Terminal catchments are cached for a day. 220 ships on the large sea simulate at about 0.04 ms a tick in Node.

The Harbour board pays only for what your own ships do. Each terminal remembers where its waiting cargo came from (`t.src`), and when one of your ships loads, the industry or town it came from is credited (`carried`, `lastCarried`); a rival loading at the same quay reduces the stock without crediting you. A carry request is met when your ships loaded 60% of last month's output, and a passenger-service request when your ships carried passengers from the town; a delivery request counts only your deliveries. The cash history records each month's closing balance, after its grants, refunds and interest.

Loading a save checks it in two passes before it replaces anything (`precheckSave`, then `checkSave` after the upgrade steps): required lists and map layers of the right size; finite cash, date, seed and counters; known kinds of ship, building and industry, whole-number ids and positions on the map; routes that stop at terminals that exist and ships on routes that exist. A save that fails is refused with the reason (`e.damaged`), and the open company and its autosave are untouched. Before any of that, `checkShape` walks the whole file: text is allowed only under keys that hold text (names, request text, dates, milestone titles, challenge dates) or a plain word (a kind, a state, a cargo), and anything else that is text where a number, flag or list belongs refuses the save, as does a field called `__proto__`. Each route's stop orders are checked (`checkOrders`): a full-load flag, a whole-number wait from 1 to 60 days and cargo filters of known cargo. Board requests, the milestone log, the cash history and the numbers the town and terminal panels show must be numbers (`checkNumbers`). Names keep ordinary punctuation, so a company called Harbour & Sound comes back as typed; only angle brackets and control characters are dropped, by the same rule (`cleanName`) the Company name field applies as you type. Any colour that is not plain hex is replaced. The interface escapes every value it puts in the page. Before each autosave, `healthy` checks cash and the date are still numbers, and the crash screen offers a copy only after the game's own reader has opened it: the company on screen if it is sound, then the tab's last good copy, then the company's autosave.

The browser has one autosave slot. `wakeline-save-owner` records which tab last started or loaded a company; any other tab stops autosaving and offers a save file or to take the slot back, and tabs hear of each other through the storage event.

`render.js` is hand-written WebGL2. The terrain mesh has two points per tile edge; between the simulation's corner heights it follows a Catmull-Rom curve, clamped to each tile's own range, so hills are rounded and shores curve. The ground is coloured per pixel from its height, slope, a tree-cover texture and the season, with variation from a tiling noise texture made once at start; a ground texture carries only what belongs to tiles (fields, overlays, region shading and borders) and is blended over it. The water plane rises with the tide, from 0 at low water to a drawn high-water mark of 0.3 (the simulation's tide is 0.8; the drawing is smaller so low shores and towns are not flooded), and its colour, transparency and shore foam come from the water's depth over the drawn ground. Ships, wakes and rapids foam ride the water; houses and trees stand above the drawn high-water mark, and industries and town centres on low ground get a stone plinth. Ships, trees (conifers on high ground and in about half the lowland woods, broadleaf trees elsewhere, bare in winter and coloured in autumn) and buildings are instanced.

`ui.js` handles input, the route editor, panels, saves, the crash screen and the performance overlay. The frame loop runs up to 12 simulation ticks a frame.

## Save format

The Harbour board asks a town to grow by a quarter only when that stays within the 30,000 a town can reach. A stop that loads nothing cannot also wait for a full load (`setOrder` clears the wait and says why).

A save is the simulation state as JSON with typed arrays base64-encoded, less what can be worked out again: depth follows from the corner heights and occupancy from where the towns and industries stand, so neither is written out, and a byte layer with few marked tiles is written as just those tiles (a 10-year company on the large map saves in about 540 KB instead of 1.35 MB); save codes gzip it where the browser supports CompressionStream (`W1:`) and fall back to plain base64 (`W0:`). The format version is `SAVE_VERSION` in `sim.js`:

| Version | Introduced by | Upgrade on load |
| --- | --- | --- |
| 1 | Phase 1 and the gentle start | Adds rivals, dock fees, storms, fuel service and the map size |
| 2 | Phases 3 and 4 | Adds an empty rapids layer and no locks, pilots on every route, default orders, standard fares and rival capital; first steps start off |
| 3 | Version 0.2 | Adds the new cargos to ledgers and town tallies, recounts milestones on the longer list without paying them, and sets the competition level |
| 4 | Version 0.3, before regions | A 100 × 100 save opens as the home coast of a new world; a 160 × 160 save stays an open sea |
| 5 | Regions | Adds empty pirate and coast guard lists |
| 6 | Pirates and the coast guard | Opens as the mixed coast with no reefs; a 160 × 160 save gains the second ring |
| 7 | Coasts and the 220 × 220 world | Milestones re-counted on the 20 (new ones already passed pay no grant); pirate tally from its coast guard ships |
| 8 | 20 milestones and 15 challenges | Silt and erosion off; no defences or stacks; the tide factors and exposure worked out from the coast |
| 9 | The changing coast: spring and neap tides, tide factors, exposure, stacks, silt, erosion and sea defences | Nothing: the depth and occupancy layers it carries are used as they are |
| 10 | Depth and occupancy no longer written out (worked out on loading, with `depthFix` and `occFix` for the tiles that differ) | Nothing |
| 11 | Mostly empty byte layers (dredged, rapids, reef, stacks, trees, tide factors) written as their marked tiles | Current |

`test/fixtures/` holds a save from each version, and `npm test` loads every one.

## Roadmap

Phases 1 to 4, the design decisions of 2026-12-06 and version 0.3 (regions, new chains and ships, twelve milestones, rising competition) are built. Next: a timed human run to set the pacing, and a check of land prices against how fast a human company earns. Ideas after that: port upgrades, ship ageing, contracts and spot prices, and canals the player can dig.
