// Shared setup for the browser tests: finds Playwright, launches a headless browser with software WebGL,
// and gives paths for the game page and for screenshots (test-output/, ignored by git).
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import check from './check.cjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..', '..');
export const GAME_URL = pathToFileURL(path.join(ROOT, 'index.html')).href;
export const OUT = path.join(ROOT, 'test-output');
mkdirSync(OUT, { recursive: true });
export const shot = name => path.join(OUT, name);
export { check };

// PLAYWRIGHT_MODULE lets a machine without the npm package point at another copy.
const pw = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
export const BROWSER = process.env.BROWSER || 'chromium';

export async function launch() {
  const type = pw[BROWSER] || (pw.default && pw.default[BROWSER]);
  if (!type) throw new Error('Unknown browser ' + BROWSER);
  const opts = { headless: true };
  if (BROWSER === 'chromium') {
    // software WebGL2, so the tests run on machines with no GPU (CI runners included)
    opts.args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
    if (process.env.CHROME_PATH) opts.executablePath = process.env.CHROME_PATH;
  }
  // With software graphics a frame can take a second on a slow machine (some builds draw through llvmpipe rather
  // than SwiftShader), so pages get longer to load and actions longer to wait than Playwright's defaults
  const browser = await type.launch(opts), newContext = browser.newContext.bind(browser);
  browser.newContext = async o => { const c = await newContext(o); c.setDefaultNavigationTimeout(120000); c.setDefaultTimeout(60000); return c; };
  return browser;
}

// Collects page errors and console errors; network failures for the optional web font are ignored. Pass a shared
// list to collect several pages' errors in one place: the list itself fills as errors arrive, so keep it (copying
// it with ...watchErrors(p) would copy an empty list and miss every later error).
// Only the optional web font may fail to load (tests block it, and the game falls back to system fonts): a failed
// request for anything else, the game's own files above all, is an error, whatever the network code.
const OPTIONAL = /^https?:\/\/fonts\.(googleapis|gstatic)\.com\//;
export function watchErrors(page, errs = []) {
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const url = (m.location() && m.location().url) || '';
    if (OPTIONAL.test(url) && /Failed to load resource/.test(m.text())) return;
    errs.push(m.text() + (url ? ' [' + url + ']' : ''));
  });
  page.on('requestfailed', r => { if (!OPTIONAL.test(r.url())) errs.push('request failed: ' + r.url() + ' (' + ((r.failure() && r.failure().errorText) || 'unknown') + ')'); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message + '\n' + e.stack));
  return errs;
}

export function finish(errs) {
  check(errs.length === 0, 'no page errors' + (errs.length ? ':\n' + errs.join('\n') : ''));
}
