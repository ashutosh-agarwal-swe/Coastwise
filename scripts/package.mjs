// Builds dist/Coastwise-<version>.zip: the four game files, ready to unzip and play offline, with the README and
// every guide and image the documents link to, so no link in it is broken.
// Uses the system zip command (present on macOS, Linux and GitHub's runners).
import { mkdirSync, rmSync, cpSync, readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const name = 'Coastwise', stage = path.join(root, 'dist', name);
rmSync(path.join(root, 'dist'), { recursive: true, force: true }); mkdirSync(stage, { recursive: true });
const files = ['index.html', 'sim.js', 'render.js', 'ui.js', 'README.md', 'LICENSE', 'CONTRIBUTING.md', 'PLAYTESTING.md', 'docs/DESIGN.md', 'docs/DECISIONS.md', 'docs/images'];
for (const f of files) { mkdirSync(path.dirname(path.join(stage, f)), { recursive: true }); cpSync(path.join(root, f), path.join(stage, f), { recursive: true }); }
// every relative link in every packaged Markdown file must point at a file in the package
const walk = d => readdirSync(d).flatMap(n => { const p = path.join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const broken = [];
for (const md of walk(stage).filter(f => f.endsWith('.md'))) {
  const text = readFileSync(md, 'utf8').replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');   // code is not a link
  for (const m of text.matchAll(/\]\(<?([^)\s#>]+)>?(?:#[^)]*)?\)|\bsrc="([^"#]+)"/g)) {
    const l = decodeURI(m[1] || m[2]);
    if (/^[a-z][a-z0-9+.-]*:/i.test(l) || l.startsWith('/')) continue;   // web links and site paths
    if (!existsSync(path.resolve(path.dirname(md), l))) broken.push(path.relative(stage, md) + ' → ' + l);
  }
}
if (broken.length) { console.error('Packaged documents link to files not in the package:\n  ' + [...new Set(broken)].join('\n  ')); process.exit(1); }
const zip = `${name}-${version}.zip`;
const r = spawnSync('zip', ['-qr', zip, name], { cwd: path.join(root, 'dist'), stdio: 'inherit' });
if (r.status !== 0) { console.error('zip failed'); process.exit(1); }
console.log('dist/' + zip);
