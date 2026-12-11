// The version shown in the game (ui.js) must match package.json, so bug reports name the right release.
const check = require('./lib/check.cjs');
const fs = require('fs'), path = require('path');
const pkg = require('../package.json');
const ui = fs.readFileSync(path.join(__dirname, '..', 'ui.js'), 'utf8');
const m = ui.match(/const VERSION = '([^']+)'/);
check(m && m[1] === pkg.version, 'ui.js VERSION (' + (m && m[1]) + ') matches package.json (' + pkg.version + ')');
