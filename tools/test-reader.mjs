// Tests for reading résumés back from PDFs and pictures (js/resume-reader.js).
// Usage: node tools/test-reader.mjs [--verbose]
//
// The inputs are text runs saved from real files in tools/fixtures (PDFs read
// by pdf.js, pictures read by Tesseract) with tools/extract-runs.mjs, so this
// runs in plain Node. The four built-in templates were compiled from the
// sample résumé, so reading them back must give the sample résumé exactly.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { readResume, isDateLike, sectionTypeOf, fontStyle, titleCase, pickAccent } from '../js/resume-reader.js';
import { sampleDoc } from '../js/sections.js';

const verbose = process.argv.includes('--verbose');
const dir = new URL('./fixtures/runs/', import.meta.url).pathname;
const read = (name, opts) => readResume(JSON.parse(readFileSync(dir + name + '.json', 'utf8')), opts);
let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; if (verbose) console.log('ok -', name); } catch (err) { console.log('FAIL -', name); throw err; }
};

// Drops ids and editor-only flags so documents can be compared.
const plain = (doc) => ({
  header: { name: doc.header.name, headline: doc.header.headline, contacts: doc.header.contacts.map(({ type, value }) => ({ type, value })) },
  sections: doc.sections.map((s) => ({
    title: s.title, type: s.type,
    ...(s.text != null ? { text: s.text } : {}),
    ...(s.items ? { items: s.items.map(({ id, ...rest }) => rest) } : {}),
  })),
});
const entry = (doc, section, i = 0) => doc.sections.find((s) => s.title === section).items[i];

test('helpers: dates, section names, fonts, title case, accent', () => {
  for (const d of ['Mar 2022 – Present', '2015 – 2019', 'Aug. 2019 -- May 2023', '2023', 'Jun 2023 — Present', 'Summer 2021', '05/2020 - 08/2021']) assert.ok(isDateLike(d), d);
  for (const d of ['Berlin, DE', 'Acme Corp', 'Senior Product Designer', 'Python, SQL, Scala', 'May Lee']) assert.ok(!isDateLike(d), d);
  assert.deepEqual(sectionTypeOf('WORK EXPERIENCE'), { type: 'experience', exact: true });
  assert.deepEqual(sectionTypeOf('Licenses & Certifications'), { type: 'certifications', exact: true });
  assert.equal(sectionTypeOf('Volunteer Experience').type, 'volunteering');
  assert.equal(sectionTypeOf('Built an internal search service handling 2M queries per day'), null);
  assert.ok(fontStyle('ABCDEF+CMBX10').bold && fontStyle('LiberationSans-Bold').bold && !fontStyle('CMR10').bold);
  assert.ok(fontStyle('XCharter-Italic').italic && fontStyle('CMTI10').italic && fontStyle('SFSI1095').italic);
  assert.ok(fontStyle('LMRomanCaps10-Regular').sc && fontStyle('CMCSC10').sc);
  assert.ok(fontStyle('FontAwesome6Free-Regular').icon && fontStyle('CMR10').serif && !fontStyle('NimbusSanL-Regu').serif);
  assert.equal(titleCase('LEADERSHIP & ACTIVITIES'), 'Leadership & Activities');
  assert.equal(pickAccent({ '#1f5f8b': 139, '#5a6270': 190, '#000000': 1284 }), '#1F5F8B');
  assert.equal(pickAccent({ '#000000': 997 }), '#000000');
  assert.equal(pickAccent({}), null);
});

const expected = plain(sampleDoc());
for (const [name, template] of [['sample', 'classic'], ['template-modern', 'modern'], ['template-compact', 'compact'], ['template-elegant', 'elegant']]) {
  test(`${name}.pdf reads back as the sample résumé, template ${template}`, () => {
    const r = read(name);
    assert.deepEqual(plain(r.doc), expected);
    assert.equal(r.template, template);
  });
}

test('word processor PDF: caps headings, drawn bullets, two-line entries', () => {
  const { doc, template } = read('word-style');
  assert.equal(template, 'modern');
  assert.equal(doc.header.name, 'Priya Shah');
  assert.deepEqual(doc.header.contacts.map((c) => c.type), ['email', 'phone', 'location', 'linkedin']);
  assert.deepEqual(doc.sections.map((s) => [s.title, s.type]), [['Professional Summary', 'summary'], ['Work Experience', 'experience'], ['Education', 'education'], ['Certifications', 'certifications'], ['Skills', 'skills']]);
  assert.deepEqual(entry(doc, 'Work Experience', 1), {
    id: entry(doc, 'Work Experience', 1).id, title: 'Registered Nurse', subtitle: 'St. Brendan’s Hospital', date: 'Jun 2015 – Feb 2020', location: 'Hamilton, ON', link: '',
    bullets: ['Cared for up to six patients per shift on a busy surgical unit.', 'Super-user for the bedside barcode scanning pilot.'],
  });
  assert.equal(entry(doc, 'Education', 1).subtitle, 'McMaster University');
  assert.deepEqual(doc.sections[4].items.map((i) => `${i.label}: ${i.value}`), ['Clinical: Medication safety, triage, patient education', 'Systems: Epic, Cerner, SQL, Excel']);
});

test('one-file LaTeX template (\\resumeSubheading style)', () => {
  const { doc } = read('subheading-style');
  assert.equal(doc.header.name, 'Sam Rivera');
  assert.deepEqual(doc.header.contacts.map((c) => `${c.type}=${c.value}`), ['phone=555-010-4477', 'email=sam@example.com', 'website=example.com/sam']);
  const job = entry(doc, 'Experience');
  assert.deepEqual([job.title, job.subtitle, job.date, job.location], ['Software Engineer', 'Acme Corp', 'Jun 2023 – Present', 'Chicago, IL']);
  assert.equal(job.bullets[0], 'Built an internal **search** service handling 2M queries/day');
  const proj = entry(doc, 'Projects');
  assert.deepEqual([proj.title, proj.subtitle, proj.date], ['Trailmap', 'React, Go, PostgreSQL', 'Jan 2022']);
  assert.equal(doc.sections.at(-1).title, 'Technical Skills');
  assert.equal(doc.sections.at(-1).items[1].value, 'Git, Docker, Kubernetes');
});

test('moderncv: dates in a left column, icons, title under the name', () => {
  const { doc } = read('moderncv-style');
  assert.equal(doc.header.headline, 'Backend Developer');
  assert.deepEqual(doc.header.contacts.map((c) => `${c.type}=${c.value}`), ['email=jo@example.com']);
  const job = entry(doc, 'Experience');
  assert.deepEqual([job.title, job.subtitle, job.date, job.location], ['Backend Developer', 'Initech', '2020–2024', 'Austin']);
  assert.deepEqual(job.bullets, ['Built billing APIs.', 'Designed idempotent payment retries', 'On-call lead for 6 services']);
  assert.deepEqual(doc.sections[2].items.map((i) => [i.label, i.value]), [['English', 'Native'], ['Korean', 'Fluent']]);
});

test('two-column sidebar layout: columns read separately, contact block joins the header', () => {
  const { doc, stats } = read('sidebar-twocol');
  assert.ok(stats.columns);
  assert.equal(doc.header.headline, 'Data Engineer');
  assert.deepEqual(doc.header.contacts.map((c) => c.type), ['email', 'phone', 'location', 'github']);
  assert.deepEqual(doc.sections.map((s) => s.type), ['summary', 'experience', 'education', 'skills', 'languages', 'interests']);
  assert.deepEqual(entry(doc, 'Experience').bullets, [
    'Rebuilt the nightly warehouse load in Airflow and dbt, cutting runtime from 5 hours to 70 minutes.',
    'Introduced data contracts for 14 upstream teams, reducing broken loads by 80%.',
  ]);
  assert.deepEqual(doc.sections.at(-1).items.map((i) => i.text), ['Cycling', 'chess', 'community radio']);
});

// OCR runs carry no font styles and a few misread characters, so these check
// the structure and the fields that matter most.
test('picture of the Modern template (OCR)', () => {
  const { doc } = read('ocr-modern-150dpi', { ocr: true });
  assert.equal(doc.header.name, 'Alex Morgan');
  assert.deepEqual(doc.header.contacts.map((c) => `${c.type}=${c.value}`).filter((c) => !c.startsWith('phone')),
    ['email=alex.morgan@example.com', 'location=Berlin, Germany', 'linkedin=linkedin.com/in/alexmorgan', 'website=alexmorgan.design']);
  assert.deepEqual(doc.sections.map((s) => s.type), expected.sections.map((s) => s.type));
  const job = entry(doc, 'Experience');
  assert.deepEqual([job.title, job.subtitle, job.location], ['Senior Product Designer', 'Northwind Analytics', 'Berlin, DE']);
  assert.equal(job.bullets.length, 3);
  assert.match(doc.sections[0].text, /^Product designer with 7 years .* I turn messy workflows/);
});

test('screenshot of a word-processor résumé (OCR)', () => {
  const { doc } = read('ocr-word-style-screenshot', { ocr: true });
  assert.equal(doc.header.name, 'Priya Shah');
  const jobs = doc.sections[1].items;
  assert.deepEqual(jobs.map((j) => [j.title, j.subtitle, j.location]), [['Clinical Informatics Specialist', 'Lakeshore General Hospital', 'Toronto, ON'], ['Registered Nurse', 'St. Brendan\'s Hospital', 'Hamilton, ON']]);
  assert.ok(jobs.every((j) => j.bullets.length === 2 && j.bullets.every((b) => !/^[«©°]/.test(b))));
});

test('low-resolution scan of a LaTeX résumé (OCR)', () => {
  const { doc } = read('ocr-subheading-110dpi', { ocr: true });
  assert.deepEqual(doc.sections.map((s) => s.type), ['education', 'experience', 'projects', 'skills']);
  const job = entry(doc, 'Experience');
  assert.deepEqual([job.title, job.subtitle], ['Software Engineer', 'Acme Corp']);
  assert.equal(job.bullets.length, 2);
});

console.log(`${passed} tests passed`);
