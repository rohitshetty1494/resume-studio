// Compiles every builder template with the sample resume and writes PDFs + PNG previews.
// Usage: node tools/compile-templates.mjs <outdir> [--thumbs]
// --thumbs also refreshes thumbs/<template>.png
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { TEMPLATES, renderTemplate } from '../js/templates.js';
import { sampleDoc } from '../js/sections.js';

const out = process.argv[2] || 'out';
mkdirSync(out, { recursive: true });
const doc = sampleDoc();
for (const id of Object.keys(TEMPLATES)) {
  const tex = renderTemplate(doc, id);
  writeFileSync(`${out}/${id}.tex`, tex);
  const res = await fetch('https://latex.ytotech.com/builds/sync', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ compiler: 'pdflatex', resources: [{ main: true, content: tex }] }),
  });
  if (!res.ok || !res.headers.get('content-type')?.includes('pdf')) {
    const j = await res.json();
    const log = Object.values(j.log_files || {})[0] || j.logs;
    console.log(`${id}: FAILED\n` + log.split('\n').filter((l) => /^!|^l\.\d+/.test(l)).slice(0, 10).join('\n'));
    continue;
  }
  writeFileSync(`${out}/${id}.pdf`, Buffer.from(await res.arrayBuffer()));
  execFileSync('pdftoppm', ['-png', '-r', '60', '-f', '1', '-l', '1', `${out}/${id}.pdf`, `${out}/${id}`]);
  if (process.argv.includes('--thumbs')) {
    const thumb = new URL(`../thumbs/${id}`, import.meta.url).pathname;
    execFileSync('pdftoppm', ['-png', '-singlefile', '-scale-to-x', '360', '-scale-to-y', '-1', '-f', '1', '-l', '1', `${out}/${id}.pdf`, thumb]);
  }
  const pages = execFileSync('pdfinfo', [`${out}/${id}.pdf`]).toString().match(/Pages:\s+(\d+)/)[1];
  console.log(`${id}: ok, ${pages} page(s)`);
}
