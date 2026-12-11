// Replaces the YOUR-USER placeholder in links and badges with your GitHub user or organisation name.
//   node scripts/set-owner.mjs my-github-name
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const owner = process.argv[2];
if (!owner || !/^[A-Za-z0-9-]+$/.test(owner)) { console.error('Usage: node scripts/set-owner.mjs <github-user-or-org>'); process.exit(1); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skip = new Set(['node_modules', 'test-output', 'dist', '.git', 'fixtures']);
let n = 0;
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(md|json|ya?ml)$/.test(name)) continue;
    const t = readFileSync(p, 'utf8');
    if (t.includes('YOUR-USER')) { writeFileSync(p, t.split('YOUR-USER').join(owner)); n++; console.log('updated', path.relative(root, p)); }
  }
})(root);
console.log(n ? `Done: ${n} files now point at github.com/${owner}.` : 'Nothing to replace.');
