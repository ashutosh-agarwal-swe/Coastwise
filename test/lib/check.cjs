// Tiny assertion helper shared by every test: prints "ok" or "FAIL" and marks the process as failed.
'use strict';
let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg);
  else { failures++; console.error('  FAIL ' + msg); process.exitCode = 1; }
  return !!cond;
}
check.failures = () => failures;
module.exports = check;
