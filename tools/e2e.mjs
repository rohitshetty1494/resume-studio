// End-to-end test of the résumé editor in headless Chromium.
//
//   python3 -m http.server 4173 &   (from the repository root)
//   node tools/e2e.mjs [--real] [--base http://localhost:4173]
//
// The public compiler is mocked (Playwright route) so the run spends none of
// its fair-use quota. With --real, the upload-fidelity step compiles once on
// the real service. Playwright must be installed (or on NODE_PATH).
import { createRequire } from 'node:module';
import { writeFileSync, readFileSync, readdirSync, statSync, mkdtempSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { zipSync } from '../vendor/fflate/fflate.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; };
const BASE = arg('--base', 'http://localhost:4173') + '/';
const REAL = process.argv.includes('--real');
const FIX = new URL('./fixtures/', import.meta.url).pathname;
const SAMPLE_PDF = readFileSync(FIX + 'sample.pdf');
const OUT = mkdtempSync(join(tmpdir(), 'resume-e2e-'));
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const zipEntries = Object.fromEntries(walk(FIX + 'multi').map((p) => ['kim-lee-cv/' + relative(FIX + 'multi', p), readFileSync(p)]));
writeFileSync(join(OUT, 'multi.zip'), zipSync(zipEntries));

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const browser = await chromium.launch({ proxy, args: proxy ? ['--ignore-certificate-errors'] : [] });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

// ---- mock of the public compiler (no quota is spent) ----
const sent = [];
let mode = 'ok';
let realCompiles = 0;
await page.route('https://latex.ytotech.com/builds/sync', async (route) => {
  const req = route.request();
  assert.equal(req.method(), 'POST', 'no preflight: only POSTs reach the compiler');
  const form = await new Request('http://x/', { method: 'POST', headers: { 'content-type': req.headers()['content-type'] }, body: req.postDataBuffer() }).formData();
  const spec = JSON.parse(form.get('resources'));
  const files = spec.filter((r) => r.multipart).map((r) => r.path);
  const entry = { compiler: form.get('compiler'), main: spec.find((r) => r.main).content, files, at: Date.now() };
  sent.push(entry);
  const cors = { 'Access-Control-Allow-Origin': '*' };
  if (mode === 'real' && REAL) { realCompiles++; return route.continue(); }
  if (mode === '429') {
    return route.fulfill({ status: 429, headers: { ...cors, 'Retry-After': '30' }, contentType: 'application/json', body: JSON.stringify({ error: 'QUOTA_EXCEEDED', quota: { period: 'hour', limit: 40, retry_after: 30, banned: false } }) });
  }
  const opens = (entry.main.match(/\\begin\{itemize\}/g) || []).length;
  const closes = (entry.main.match(/\\end\{itemize\}/g) || []).length;
  if (opens !== closes) {
    const bad = entry.main.split('\n').findLastIndex((l) => l.includes('\\begin{itemize}')) + 1;
    return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: 'COMPILATION_ERROR', log_files: { '__main_document__.log': `! LaTeX Error: \\begin{itemize} on input line ${bad} ended by \\end{document}.\n\nl.${bad} \\end{document}\n` } }) });
  }
  return route.fulfill({ status: 201, headers: cors, contentType: 'application/pdf', body: SAMPLE_PDF });
});

const lastMain = () => sent[sent.length - 1].main;
const step = (n) => console.log('ok -', n);
const resetQuota = () => page.evaluate(() => localStorage.removeItem('resume-studio:quota'));
const status = () => page.$eval('#compile-status', (e) => ({ kind: e.dataset.kind, text: e.textContent.trim() }));

async function settle(expectError = false) {
  await page.waitForFunction(() => ['ok', 'error'].includes(document.querySelector('#compile-status').dataset.kind), null, { timeout: 60000 });
  const st = await status();
  if (expectError !== (st.kind === 'error')) console.log('STATUS', st, (await page.textContent('#error-panel')).replace(/\s+/g, ' '));
  assert.equal(st.kind, expectError ? 'error' : 'ok');
}
async function editAndCompile(fn, { expectError = false } = {}) {
  await resetQuota();
  const before = sent.length;
  await fn();
  await page.waitForFunction(() => document.querySelector('#compile-status').dataset.kind !== 'ok', null, { timeout: 3000 }).catch(() => {});
  await settle(expectError);
  assert.ok(sent.length > before, 'a compile request was sent');
}

await page.goto(BASE);
await settle();
assert.ok(lastMain().includes('Alex Morgan'));
assert.ok(await page.isVisible('#live-scroll'));
assert.ok((await page.textContent('#live-scale')).includes('Alex Morgan'));
step('sample résumé: Live view shown, PDF built once');
assert.ok(await page.isVisible('#files-start'), 'zero state shows New / Upload buttons');
assert.ok(!(await page.isVisible('#files-tools')), 'no icon buttons in the zero state');
assert.ok(!(await page.textContent('#editor')).includes('null'), 'no stray "null" in the editor');
step('zero state: only the sample, with large New / Upload buttons');

// live view updates instantly, PDF follows after a pause
await resetQuota();
let before = sent.length;
await page.fill('#editor .tile.pinned .field :is(input, textarea) >> nth=0', 'Jordan Q. Example');
await page.waitForFunction(() => document.querySelector('#live-scale').textContent.includes('Jordan Q. Example'), null, { timeout: 1000 });
assert.equal(sent.length, before, 'no compile request while typing');
await settle();
assert.ok(lastMain().includes('Jordan Q. Example'));
step('typing updates the Live view at once; the PDF follows after a pause');

const order = () => [...lastMain().matchAll(/% ---- (.*) ----/g)].map((m) => m[1]);
// Picks an action from an item's ⋮ menu.
async function menuPick(kebabLocator, label) {
  await kebabLocator.click();
  await page.locator('.pop-menu button', { hasText: label }).click();
}
const o1 = order();
assert.equal(await page.locator('#editor [aria-label^="Move"]').count(), 0, 'no up/down arrow buttons');
await editAndCompile(() => menuPick(page.locator('[data-section] >> nth=0 >> .tile-head .kebab'), 'Move down'));
const o2 = order();
assert.deepEqual(o2.slice(0, 2), [o1[1], o1[0]]);
const liveOrder = await page.$$eval('#live-scale h2', (els) => els.map((e) => e.textContent));
assert.deepEqual(liveOrder.slice(0, 2), o2.slice(0, 2));
step(`move down: ${o1.slice(0, 2).join(',')} -> ${o2.slice(0, 2).join(',')} (Live view matches)`);

const lastTile = page.locator('.tiles > .tile').last();
await lastTile.scrollIntoViewIfNeeded();
await editAndCompile(async () => {
  const src = await lastTile.locator('.tile-grip').boundingBox();
  const dst = await page.locator('.tiles > .tile').nth(-2).boundingBox();
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
  await page.mouse.down();
  await page.mouse.move(src.x + 10, src.y - 20, { steps: 5 });
  await page.mouse.move(dst.x + 50, dst.y + 5, { steps: 15 });
  await page.mouse.up();
});
const o3 = order();
assert.deepEqual(o3.slice(-2), [o2[o2.length - 1], o2[o2.length - 2]]);
step(`drag and drop: "${o3[o3.length - 2]}" dragged above "${o3[o3.length - 1]}"`);

await page.fill('#section-search', 'cert');
assert.equal(await page.locator('#section-library .lib-item').count(), 1);
await page.click('#section-library .lib-item');
await editAndCompile(() => page.locator('.tiles > .tile').last().locator('.entry .field textarea').first().fill('AWS Solutions Architect'));
assert.ok(lastMain().includes('AWS Solutions Architect'));
step('search "cert" -> add Certifications -> fill -> compiled');

const firstBullet = page.locator('.bullets .bullet-text').first();
await firstBullet.click();
await firstBullet.press('End');
await editAndCompile(async () => { await firstBullet.press('Enter'); await page.keyboard.type('Inserted bullet via Enter'); });
assert.ok(lastMain().includes('Inserted bullet via Enter'));
step('Enter in a bullet inserts a new bullet below');

// ⋮ menu and thread lines on the sample's first job
const job = page.locator('.entry', { has: page.locator('.entry-summary', { hasText: 'Northwind' }) });
await editAndCompile(() => menuPick(job.locator('.entry-head .kebab'), 'Show on one line'));
assert.equal(await job.locator('.entry-fields.lay-one').count(), 1, 'editor shows the entry on one line');
assert.match(lastMain(), /Northwind Analytics\} \\textbar\{\} \\textit\{\\small Berlin, DE\}\\hfill\{\}Mar 2022/);
assert.ok(await page.locator('#live-scale .lp-row.one', { hasText: 'Northwind Analytics' }).count(), 'Live view shows it on one line');
await menuPick(job.locator('.entry-head .kebab'), 'Make the company a link');
assert.ok(await page.evaluate(() => document.activeElement?.dataset.linkFor?.endsWith(':sub')), 'the new URL field has focus');
await editAndCompile(() => page.keyboard.type('northwind.example.com'));
assert.ok(lastMain().includes('\\href{https://northwind.example.com}{Northwind Analytics}'));
const bullet2 = job.locator('.bullets .row').nth(1);
await bullet2.locator('.thread-add').click();
await editAndCompile(() => page.keyboard.type('Added from the thread'));
const jobBullets = await job.locator('.bullet-text').evaluateAll((els) => els.map((e) => e.value));
assert.equal(jobBullets[1], 'Added from the thread', 'thread + adds a bullet above');
await menuPick(job.locator('.bullets .row').nth(0).locator('.kebab'), 'Make this bullet a link');
await editAndCompile(() => page.keyboard.type('example.com/report'));
assert.ok(lastMain().includes('\\item \\href{https://example.com/report}{Led the redesign'));
const skillRow = page.locator('.kv-row', { has: page.locator('.kv-label') }).filter({ has: page.locator('textarea[aria-label="Group"]') }).nth(1);
await editAndCompile(() => menuPick(skillRow.locator('.kebab'), 'Show on two lines'));
assert.ok(lastMain().includes('\\textbf{Accessibility}\\par\\nobreak'), 'two-line skills row');
assert.equal(await page.locator('.kv-row.lay-two').count(), 1);
const contact = page.locator('.contacts .row').nth(4);
await menuPick(contact.locator('.kebab'), 'Make the website a link');
await editAndCompile(() => page.keyboard.type('alexmorgan.design/work'));
assert.ok(lastMain().includes('\\href{https://alexmorgan.design/work}{alexmorgan.design}'));
step('⋮ menu: one-line entry, company / bullet / contact links, two-line skills row; thread + adds above');

const firstTitle = o3[0];
await editAndCompile(() => page.click('.tiles > .tile >> nth=0 >> [aria-label="Hide from résumé"]'));
assert.ok(!order().includes(firstTitle));
await editAndCompile(() => page.click('#btn-undo'));
assert.ok(order().includes(firstTitle));
step('hide removes a section; undo brings it back');

for (const t of ['Modern', 'Compact', 'Elegant', 'Classic']) {
  await editAndCompile(() => page.click(`.tpl-card:has-text("${t}")`));
  assert.ok(lastMain().includes(`template: ${t}`));
  assert.ok(await page.$(`#live-scale .lp-${t.toLowerCase()}`));
}
await page.click('.tpl-card:has-text("Elegant")');
await settle();
await page.screenshot({ path: join(OUT, 'builder-live.png') });
step('template switch updates Live view and PDF source');

// pacing: without resetting the quota, the next automatic PDF waits
await page.fill('#editor .tile.pinned .field :is(input, textarea) >> nth=1', 'Paced headline');
await page.waitForFunction(() => document.querySelector('#compile-status').dataset.kind === 'wait', null, { timeout: 8000 });
const paced = await status();
before = sent.length;
await page.click('#btn-recompile');
await settle();
assert.equal(sent.length, before + 1);
step(`pacing: "${paced.text}" — Update PDF builds at once`);

// 429: the app stops, explains, and does not retry in a loop
mode = '429';
await resetQuota();
before = sent.length;
await page.fill('#editor .tile.pinned .field :is(input, textarea) >> nth=1', 'Over quota');
await page.waitForSelector('#error-panel:not([hidden])', { timeout: 15000 });
const quotaText = (await page.textContent('#error-panel')).replace(/\s+/g, ' ');
assert.ok(quotaText.includes('Free compiler limit reached'), quotaText);
await page.waitForTimeout(6000);
assert.equal(sent.length, before + 1, 'exactly one request, no retry loop');
assert.equal((await status()).kind, 'wait');
step(`429 handled: one request, then "${(await status()).text}"`);
mode = 'ok';

await page.click('[data-preview="pdf"]');
await page.waitForTimeout(500);
assert.ok(await page.isVisible('#preview-scroll'));
await page.evaluate(() => localStorage.removeItem('resume-studio:quota'));
await page.click('[data-preview="live"]');

// ---- upload: real compiler, exact fidelity ----
mode = 'real';
const original = readFileSync(FIX + 'subheading-style.tex', 'utf8');
await editAndCompile(() => page.setInputFiles('#file-input', FIX + 'subheading-style.tex'));
assert.equal(lastMain(), original);
assert.ok(await page.isHidden('#preview-seg'), 'LaTeX projects show only the PDF');
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-pdf')]);
await dl.saveAs(join(OUT, 'uploaded-app.pdf'));
mode = 'ok';
await page.screenshot({ path: join(OUT, 'latex-import.png') });
step(`uploaded .tex sent byte-for-byte to the ${REAL ? 'real' : 'mocked'} compiler`);

const idx = await page.$$eval('.lf :is(input, textarea)', (els) => els.findIndex((e) => e.value === 'Acme Corp'));
await editAndCompile(() => page.locator('.lf :is(input, textarea)').nth(idx).fill('Acme Corporation'));
assert.equal(lastMain(), original.replace('{Acme Corp}', '{Acme Corporation}'));
step('field edit changes only that argument in the source');

await editAndCompile(() => menuPick(page.locator('[data-section]:has(h3:text-is("Technical Skills")) .tile-head .kebab'), 'Move up'));
const m = lastMain();
assert.ok(m.indexOf('\\section{Technical Skills}') < m.indexOf('\\section{Projects}'));
assert.equal(m.length, original.length + 'oration'.length);
step('moving an imported section keeps every byte');

await page.click('[data-section]:has(h3:text-is("Education")) .seg button:text("LaTeX")');
const ta = page.locator('[data-section]:has(h3:text-is("Education")) textarea.code');
await editAndCompile(async () => { await ta.click(); await page.keyboard.press('End'); await page.keyboard.type('\\begin{itemize}'); }, { expectError: true });
const errText = (await page.textContent('#error-panel')).replace(/\s+/g, ' ');
assert.ok(/Line \d+ ?Go to (Technical Skills|Education)/.test(errText), errText);
await page.screenshot({ path: join(OUT, 'latex-error.png') });
step('LaTeX error shown, with its line mapped to a section: ' + errText.match(/Go to [A-Za-z ]+/)[0]);
before = sent.length;
await page.click('#btn-undo');
await settle();
assert.equal(sent.length, before, 'source is back to the last good PDF: nothing to compile');
assert.ok(await page.isHidden('#error-panel'));
step('undo fixes it: error panel closes, no compile needed (PDF already current)');

await editAndCompile(() => page.setInputFiles('#file-input', join(OUT, 'multi.zip')));
const last = sent[sent.length - 1];
assert.equal(last.compiler, 'xelatex');
assert.ok(last.files.includes('mycv.cls'), last.files.join(','));
assert.equal(await page.locator('.tiles > .tile').count(), 3);
step('zip upload: xelatex, mycv.cls sent as a file part, 3 section tiles');

await page.reload();
await settle();
assert.equal(await page.locator('#file-list .file').count(), 3);
step('reload keeps all three résumés');
assert.ok(!(await page.isVisible('#files-start')) && await page.isVisible('#files-tools'), 'icon buttons beside the title once résumés exist');
step('after creating or uploading: plus / upload icons beside the title');

{
  const width = () => page.locator('.editor-pane').evaluate((e) => e.getBoundingClientRect().width);
  const w0 = await width();
  const bar = await page.locator('#splitter').boundingBox();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + 200);
  await page.mouse.down();
  await page.mouse.move(bar.x - 120, bar.y + 200, { steps: 6 });
  await page.mouse.up();
  const w1 = await width();
  assert.ok(Math.abs(w0 - 120 - w1) < 8, `editor ${w0} -> ${w1}`);
  const [sw, cw] = await page.locator('#editor-scroll').evaluate((e) => [e.scrollWidth, e.clientWidth]);
  assert.ok(sw <= cw + 1, `editor content fits its width (${sw} > ${cw})`);
  await page.locator('#splitter').dblclick();
  step(`divider drag resizes the editor (${Math.round(w0)} -> ${Math.round(w1)} px); content still fits`);
}

// ---- PDF and picture imports: rebuilt as editable builder résumés ----
const fullName = () => page.locator('#editor .field :is(input, textarea)').first().inputValue();
const liveText = () => page.textContent('#live-scale');
await page.setInputFiles('#file-input', FIX + 'pdf/word-style.pdf');
await page.waitForSelector('.banner.import', { timeout: 30000 });
assert.equal(await fullName(), 'Priya Shah');
assert.match(await liveText(), /Lakeshore General Hospital/);
assert.match(await liveText(), /Clinical Informatics Specialist/);
assert.match(await page.textContent('#file-list [aria-current="true"]'), /From PDF · Original/);
assert.equal(await page.locator('.tiles > .tile').count(), 5);
await page.click('.banner.import >> text=Compare with original');
await page.waitForSelector('#original-pages canvas.pdf-page');
assert.equal(await page.isVisible('#original-scroll'), true);
await page.screenshot({ path: join(OUT, 'pdf-import-original.png') });
await page.click('#preview-seg [data-preview="live"]');
await settle();
step('PDF upload rebuilt as an editable résumé (5 sections); Original shows the uploaded PDF');

// The upload's own look is a template: picked by default, with a picture of the page.
{
  const card = page.locator('.tpl-card.tpl-original');
  assert.equal(await card.getAttribute('aria-checked'), 'true');
  assert.match(await card.locator('img').getAttribute('src'), /^data:image\/jpeg;base64,/);
  assert.equal(await page.locator('#live-scale .lp-original').count(), 1);
  const tex = lastMain();
  assert.match(tex, /template: Original/);
  assert.match(tex, /\\usepackage\{helvet\}/);
  assert.match(tex, /paperwidth=595(\.\d+)?pt/);
  assert.match(tex, /Clinical Informatics Specialist/);
  await editAndCompile(() => page.click('.tpl-card[title^="Centred serif"]'));
  assert.match(lastMain(), /template: Classic/);
  assert.match(await page.textContent('#file-list [aria-current="true"]'), /From PDF · Classic/);
  await editAndCompile(() => card.click());
  assert.match(lastMain(), /template: Original/);
  await page.screenshot({ path: join(OUT, 'original-template.png') });
  step('the upload\'s look is the "Original" template (picked by default; switching away and back works)');
}

const ocrStart = Date.now();
await page.setInputFiles('#file-input', FIX + 'img/word-style-screenshot.png');
await page.waitForSelector('#busy:not([hidden])');
await page.waitForFunction(() => document.querySelector('#busy').hidden && document.querySelector('.banner.import')?.textContent.includes('word-style-screenshot'), null, { timeout: 120000 });
assert.equal(await fullName(), 'Priya Shah');
assert.match(await liveText(), /Registered Nurse/);
assert.match(await page.textContent('.banner.import'), /recognised from the picture \(\d+% average confidence\)/);
await page.click('.banner.import >> text=Compare with original');
await page.waitForSelector('#original-pages img.original-img');
await page.click('.banner.import >> text=Dismiss');
assert.equal(await page.locator('.banner.import').count(), 0);
step(`picture read with OCR in the browser in ${((Date.now() - ocrStart) / 1000).toFixed(1)} s; Original shows the picture`);

await page.setInputFiles('#file-input', FIX + 'pdf/scanned.pdf');
await page.waitForFunction(() => document.querySelector('#busy').hidden && document.querySelector('.banner.import')?.textContent.includes('scanned.pdf'), null, { timeout: 120000 });
assert.equal(await fullName(), 'Sam Rivera');
assert.match(await page.textContent('.banner.import'), /recognised from the picture/);
assert.match(await liveText(), /Software Engineer/);
step('scanned PDF (pages are pictures, no text) falls back to OCR');

writeFileSync(join(OUT, 'x.pdf'), '%PDF-1.4');
await page.setInputFiles('#file-input', join(OUT, 'x.pdf'));
await page.waitForSelector('.toast.show.error');
assert.match(await page.textContent('#toast'), /could not be opened/);
step('a damaged PDF gets a plain explanation');

await page.click('#file-list .file >> nth=2 >> .file-open');
await settle();
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(400);
await page.screenshot({ path: join(OUT, 'mobile-edit.png') });
await page.click('[data-view-btn="preview"]');
await page.waitForTimeout(800);
await page.screenshot({ path: join(OUT, 'mobile-preview.png') });
step('mobile edit / preview views render');

console.log(`real compiler requests: ${realCompiles}; screenshots in ${OUT}`);
const unexpected = errors.filter((e) => !/Failed to load resource|could not be opened/.test(e));
console.log(unexpected.length ? 'PAGE ERRORS:\n' + unexpected.join('\n') : 'no unexpected page errors');
if (unexpected.length) process.exitCode = 1;
await browser.close();
