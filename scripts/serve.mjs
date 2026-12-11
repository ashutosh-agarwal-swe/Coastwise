// A tiny static server for local play and testing: npm run serve, then open http://localhost:8080
// (Opening index.html straight from disk also works; a server matches how GitHub Pages serves the game.)
// It serves only the four game files, the ones GitHub Pages publishes, and listens on this machine only.
// HOST=0.0.0.0 npm run serve opens it to the local network (a phone on the same Wi-Fi, say); PORT changes the port.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = +process.env.PORT || 8080, host = process.env.HOST || '127.0.0.1';
const PUBLIC = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/sim.js', 'sim.js'], ['/render.js', 'render.js'], ['/ui.js', 'ui.js'],
]);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

export function handler(req, res) {
  // every step of reading the request is inside the handler, so a malformed address is a 400, never a crash
  let file;
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }).end(); return; }
    const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    file = PUBLIC.get(name);
  } catch { res.writeHead(400).end('Bad request'); return; }
  if (!file) { res.writeHead(404).end('Not found'); return; }
  readFile(path.join(root, file)).then(
    body => res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(req.method === 'HEAD' ? undefined : body),
    () => res.writeHead(404).end('Not found'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer(handler).listen(port, host, () => console.log(`Serving the game on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}${host === '0.0.0.0' ? ' (and on this machine\'s network address)' : ''}`));
}
