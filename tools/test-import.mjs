// Tests for the LaTeX importer. Usage: node tools/test-import.mjs [--verbose]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import assert from 'node:assert/strict';
import {
  importProject, splitDocument, joinDocument, extractFields, applyFieldEdit, isBalanced,
  detectCompiler, maskComments,
} from '../js/latex-import.js';

const verbose = process.argv.includes('--verbose');
const dir = new URL('./fixtures/', import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const load = (paths, root) => paths.map((p) => ({ path: relative(root, p), text: readFileSync(p, 'utf8') }));

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

// 1. Every single-file fixture round-trips byte for byte.
for (const f of ['subheading-style.tex', 'moderncv-style.tex', 'two-column.tex']) {
  test(`round-trip ${f}`, () => {
    const src = readFileSync(dir + f, 'utf8');
    const doc = splitDocument(src);
    assert.equal(joinDocument(doc), src);
    // fields cover only real text and never overlap
    for (const part of [doc.header, ...doc.sections.map((s) => s.body)]) {
      const fields = extractFields(part, doc.sectionCmd);
      for (let i = 1; i < fields.length; i++) assert.ok(fields[i].start >= fields[i - 1].end);
      // writing every field back unchanged leaves the text unchanged
      let t = part;
      fields.forEach((fl, i) => { t = applyFieldEdit(t, fields, i, t.slice(fl.start, fl.end)); });
      assert.equal(t, part);
    }
    if (verbose) {
      console.log('  sectionCmd:', doc.sectionCmd, ' sections:', doc.sections.map((s) => s.title));
      for (const part of [doc.header, ...doc.sections.map((s) => s.body)]) {
        for (const fl of extractFields(part, doc.sectionCmd)) console.log(`    [${fl.kind}] ${fl.label}: ${JSON.stringify(part.slice(fl.start, fl.end))}`);
        console.log('    --');
      }
    }
  });
}

test('subheading-style: sections, banners and titles', () => {
  const src = readFileSync(dir + 'subheading-style.tex', 'utf8');
  const doc = splitDocument(src);
  assert.equal(doc.sectionCmd, 'section');
  assert.deepEqual(doc.sections.map((s) => s.title), ['Education', 'Experience', 'Projects', 'Technical Skills']);
  assert.ok(doc.sections[1].body.startsWith('%-----------EXPERIENCE-----------\n\\section{Experience}'));
  assert.ok(doc.sections.every((s) => isBalanced(s.body)));
  const exp = doc.sections[1].body;
  const values = extractFields(exp, 'section').map((f) => exp.slice(f.start, f.end));
  assert.deepEqual(values, [
    'Experience', 'Software Engineer', 'Jun 2023 -- Present', 'Acme Corp', 'Chicago, IL',
    'Built an internal \\textbf{search} service handling 2M queries/day',
    'Reduced build times by 40\\% by caching dependencies',
  ]);
  const head = extractFields(doc.header, 'section').map((f) => doc.header.slice(f.start, f.end));
  assert.ok(head.some((v) => v.includes('Sam Rivera')), head.join(' | '));
});

test('subheading-style: editing a field changes only that text', () => {
  const src = readFileSync(dir + 'subheading-style.tex', 'utf8');
  const doc = splitDocument(src);
  const s = doc.sections[1];
  const fields = extractFields(s.body, 'section');
  const i = fields.findIndex((f) => s.body.slice(f.start, f.end) === 'Acme Corp');
  s.body = applyFieldEdit(s.body, fields, i, 'Acme Corporation & Sons');
  const out = joinDocument(doc);
  assert.equal(out, src.replace('{Acme Corp}', '{Acme Corporation & Sons}'));
  // later fields still point at the right text after the shift
  assert.equal(s.body.slice(fields[i + 1].start, fields[i + 1].end), 'Chicago, IL');
});

test('subheading-style: reordering keeps every byte, just moved', () => {
  const src = readFileSync(dir + 'subheading-style.tex', 'utf8');
  const doc = splitDocument(src);
  const [edu, exp, proj, skills] = doc.sections;
  doc.sections = [skills, exp, edu, proj];
  const out = joinDocument(doc);
  assert.equal(out.length, src.length + (proj.body.endsWith('\n') ? 0 : 1));
  assert.ok(out.indexOf('\\section{Technical Skills}') < out.indexOf('\\section{Experience}'));
  assert.ok(out.indexOf('\\section{Education}') < out.indexOf('\\section{Projects}'));
  assert.ok(out.trimEnd().endsWith('\\end{document}'));
  doc.sections = [edu, exp, proj, skills];
  assert.equal(joinDocument(doc), src);
});

test('hiding a section removes only that section', () => {
  const src = readFileSync(dir + 'subheading-style.tex', 'utf8');
  const doc = splitDocument(src);
  doc.sections[2].hidden = true;
  const out = joinDocument(doc);
  assert.ok(!out.includes('\\section{Projects}'));
  assert.equal(out, src.replace(doc.sections[2].body, ''));
});

test('multi-file project: main detection, \\input flattening, compiler', () => {
  const files = load(walk(dir + 'multi'), dir + 'multi');
  const p = importProject(files);
  assert.equal(p.mainPath, 'resume.tex');
  assert.equal(p.compiler, 'xelatex');
  assert.ok(p.wasFlattened);
  assert.deepEqual(p.doc.sections.map((s) => s.title), ['Summary', 'Experience', 'Skills']);
  assert.equal(p.doc.sectionCmd, 'cvsection');
  const all = joinDocument(p.doc);
  assert.ok(!all.includes('must not appear'));
  assert.ok(!/\\input\{sections/.test(all));
  const exp = p.doc.sections[1].body;
  const vals = extractFields(exp, 'cvsection').map((f) => exp.slice(f.start, f.end));
  assert.deepEqual(vals.slice(0, 5), ['Experience', 'Data Engineer', 'Globex', 'Seoul, KR', '2021 - Present']);
  assert.ok(vals.some((v) => v.includes('Migrated 300 nightly jobs')));
  // the experience banner comment travels with its section
  assert.ok(exp.trimStart().startsWith('%---'));
});

test('zip with a single root folder', () => {
  const files = load(walk(dir + 'multi'), dir).map((f) => ({ ...f, path: 'export/' + f.path }));
  const p = importProject(files);
  assert.equal(p.mainPath, 'resume.tex');
  assert.ok(p.resources.some((r) => r.path === 'mycv.cls'));
});

test('moderncv: nested itemize inside an argument', () => {
  const src = readFileSync(dir + 'moderncv-style.tex', 'utf8');
  const doc = splitDocument(src);
  const exp = doc.sections[0].body;
  const vals = extractFields(exp, 'section').map((f) => exp.slice(f.start, f.end));
  assert.ok(vals.includes('Designed idempotent payment retries'));
  assert.ok(vals.includes('Initech'));
  assert.ok(vals.includes('Built billing APIs.'));
});

test('two-column: sections that straddle an environment are flagged', () => {
  const src = readFileSync(dir + 'two-column.tex', 'utf8');
  const doc = splitDocument(src);
  assert.equal(doc.sectionCmd, 'section*');
  assert.deepEqual(doc.sections.map((s) => isBalanced(s.body)), [true, false, true]);
  assert.equal(joinDocument(doc), src);
});

test('documents without \\begin{document} become a single raw piece', () => {
  const doc = splitDocument('just text');
  assert.equal(doc.structured, false);
  assert.equal(joinDocument(doc), 'just text');
});

test('comments are ignored when detecting structure', () => {
  const src = '\\documentclass{article}\n% \\usepackage{fontspec}\n\\begin{document}\n% \\section{Fake}\n\\section{Real}\nx\n\\end{document}\n';
  assert.equal(detectCompiler(src), 'pdflatex');
  const doc = splitDocument(src);
  assert.deepEqual(doc.sections.map((s) => s.title), ['Real']);
  assert.equal(maskComments('a % b\nc').length, 'a % b\nc'.length);
});

console.log(`\n${passed} tests passed`);
