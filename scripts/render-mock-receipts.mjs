// Renders the synthetic test receipts (apps/server/src/receipts/mock-receipts/*.html) to PNG photos
// in test-receipts/mock/, for the manual reading script (spec §14). Needs Chrome or Edge.
//   node scripts/render-mock-receipts.mjs
// The shops and receipts are made up. Real receipts go straight into test-receipts/ (git-ignored).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const source = join(root, 'apps/server/src/receipts/mock-receipts');
const out = join(root, 'test-receipts/mock');

/** Each window's height in CSS pixels: generous, since headless Chrome's page is shorter than its window. */
const HEIGHTS = { 'hypermart-1': 680, 'hypermart-2': 640, pharmacy: 560, 'minimart-faded': 440, restaurant: 460 };

const browsers = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const browser = browsers.find((b) => existsSync(b));
if (!browser) {
  console.error('No Chrome or Edge found. Set CHROME to its path.');
  process.exit(1);
}

mkdirSync(out, { recursive: true });
for (const file of readdirSync(source).filter((f) => f.endsWith('.html'))) {
  const name = file.replace(/\.html$/, '');
  const png = join(out, `${name}.png`);
  execFileSync(browser, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=2',
    `--window-size=520,${HEIGHTS[name] ?? 600}`,
    `--screenshot=${png}`,
    pathToFileURL(join(source, file)).href,
  ], { stdio: 'ignore' });
  console.log(`rendered ${png}`);
}
