# Contributing to Coastwise

Bug reports, playtest notes and pull requests are welcome.

## Reporting a bug

Use the bug report form under Issues, and attach your save file (Company › Download save file) so anyone can load your exact game. After a crash, also paste the crash screen's "Copy error report". For slowness, press F3, wait ten seconds during the slow moment and paste "Copy report".

## Making a change

1. Fork, then create a branch from `main`.
2. `npm install`, then `npm run serve` and open http://localhost:8080. There is no build step.
3. Keep the simulation in `sim.js` free of the DOM, so it keeps running in Node.
4. Balance numbers live in the constants at the top of `sim.js`. If you change one, say why in the pull request and run `npm test` to see the scripted runs.
5. Run `npm run check`, `npm run lint`, `npm test` and, for anything visible, `npm run test:browser`. Lint is blocking in CI and releases. Add a test for new behaviour: Node tests for the simulation (`test/*.js`), browser tests for input and screens (`test/browser*.mjs`).
6. Before a release, run the play sessions in `test/play/` (see its README): long scripted play-throughs with an audit after every month, which find what the suites do not.
7. If you change what a save contains, follow "Changing the save format" in the README: add a fixture saved by the old version first.

## Style

Plain JavaScript (ES2022) in classic scripts, two-space indents, no libraries in the game itself. Tests may use Node built-ins and Playwright. Interface text uses plain words and real numbers. Avoid bold lead-ins, em dashes and filler.

By contributing, you agree that your contribution is licensed under the MIT license.
