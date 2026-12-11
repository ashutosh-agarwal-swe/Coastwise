# Play sessions

Long, scripted play-throughs in headless Chromium that look for errors the unit and browser suites would not reach.
They take minutes each with software WebGL, so they are not part of `npm test`; run them before a release.

```sh
node test/play/company.mjs 8 120              # a company growing for ten years (seed, months), audited every month
node test/play/first-steps-by-clicks.mjs 5    # all nine First steps, by clicks only
node test/play/regions-locks-scenario.mjs     # a lock, a region, a ferry across the border, a scenario's end, by clicks
node test/play/saves.mjs 6 36                 # save code, autosave and reload, save file through the Company menu
node test/play/every-mode.mjs                 # open sea, sandbox and each scenario for two years
node test/play/phone.mjs                      # 390 x 844 with touch
node test/play/edge-cases.mjs                 # the inspector on everything, the bank, demolishing, selling, game over
node test/play/monkey.mjs 3 300 42            # random buttons, keys, map clicks and drags (map seed, actions, action seed)
```

Each session ends with PASSED or FAILED and sets the exit code. A failure is an audit problem, a page error, an action
that threw, or a step the session set out to do that did not happen; a step the seed cannot exercise is reported as
incomplete and fails the session too.

`lib.mjs` holds the autopilot (it builds the guided routes, more ferries and supply chains, buys ships and land,
dredges, fills, locks rapids and changes route options) and the audit run after each month or every few actions:
page and console errors, money and ledgers that are not numbers, ships sailing on land or off the map, ships on
routes that are gone, dry berths, ships docked that no longer exist, routes with missing stops, and NaN, undefined
or [object Object] anywhere on screen.
