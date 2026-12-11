// Saves the text runs of the PDF and picture fixtures to tools/fixtures/runs/,
// for tools/test-reader.mjs. PDFs go through pdf.js and pictures through
// Tesseract, in Chromium, exactly as in the app.
//
//   python3 -m http.server 4173 &   (from the repository root)
//   node tools/extract-runs.mjs [--base http://localhost:4173]
//
// Playwright must be installed (or on NODE_PATH).
import { createRequire } from 'node:module';
import { readdirSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');

const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; };
const BASE = arg('--base', 'http://localhost:4173');
const FIX = new URL('./fixtures/', import.meta.url).pathname;
const jobs = [
  ['sample', '/tools/fixtures/sample.pdf'],
  ...readdirSync(FIX + 'pdf').filter((f) => f.endsWith('.pdf') && f !== 'scanned.pdf').map((f) => [f.replace(/\.pdf$/, ''), `/tools/fixtures/pdf/${f}`]),
  ...readdirSync(FIX + 'img').map((f) => [`ocr-${f.replace(/\.[^.]+$/, '')}`, `/tools/fixtures/img/${f}`]),
];

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`${BASE}/tools/fixtures/word-style.html`);
for (const [name, url] of jobs) {
  const pages = await page.evaluate(async (file) => {
    const m = await import('/js/visual-import.js');
    const blob = await (await fetch(file)).blob();
    const r = await m.readResumeFiles([new File([blob], file.split('/').pop(), { type: blob.type })], { keepPages: true });
    return r.pages;
  }, url);
  writeFileSync(`${FIX}runs/${name}.json`, JSON.stringify(pages));
  console.log(`${name}: ${pages.reduce((n, p) => n + p.runs.length, 0)} runs`);
}
await browser.close();
