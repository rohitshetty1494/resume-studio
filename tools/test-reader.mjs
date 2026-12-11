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
import { renderTemplate } from '../js/templates.js';
import { fontFamilyOf } from '../js/font-map.js';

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

// ---- the look of the upload, for the "Original" template ----
// (Colours, rules and shaded bars come from page pictures in the browser;
// these runs-only tests check what the text alone tells.)

test('font names map to LaTeX font families', () => {
  const cases = {
    'ABCDEF+Calibri-Bold': 'calibri', TimesNewRomanPSMT: 'times', ArialMT: 'helvetica', 'LMRoman10-Regular': 'lmodern', CMBX12: 'lmodern',
    'LMSans10-Bold': 'lmsans', 'XCharter-Roman': 'charter', 'Lato-Regular': 'lato', 'Roboto-Medium': 'roboto', 'OpenSans-Regular': 'opensans',
    'SourceSansPro-Regular': 'sourcesans', 'EBGaramond-Regular': 'garamond', 'Georgia-Bold': 'georgia', 'Cambria': 'cambria', 'FontAwesome5Free-Solid': null,
  };
  for (const [name, fam] of Object.entries(cases)) assert.equal(fontFamilyOf(name), fam, name);
  assert.equal(fontFamilyOf('MysterySerif-Regular', true), 'times');
});

test('style: page, margins, fonts and sizes of the Modern template', () => {
  const { style: st } = read('template-modern');
  assert.deepEqual(st.paper, { w: 595.3, h: 841.9 });
  assert.equal(st.font.family, 'lato');
  assert.equal(st.font.size, 10);
  assert.ok(Math.abs(st.font.lead - 12) < 0.3, st.font.lead);
  for (const k of ['l', 'r']) assert.ok(Math.abs(st.margin[k] - 43.2) < 1.5, `${k} ${st.margin[k]}`); // 0.6in
  assert.ok(Math.abs(st.name.size - 26) < 0.6 && st.name.bold, JSON.stringify(st.name));
  assert.ok(st.heading.bold && st.heading.caps && Math.abs(st.heading.size - 12) < 0.6);
  assert.equal(st.entry.layout, 'two');
  assert.ok(st.entry.title.bold && Math.abs(st.entry.title.size - 12) < 0.6);
  assert.ok(st.contacts.icons);
});

test('style: left-rail headings (Elegant) and one-line entries (Compact)', () => {
  const el = read('template-elegant').style;
  assert.ok(el.heading.rail, 'rail headings');
  assert.equal(el.heading.rail.align, 'right');
  assert.ok(Math.abs(el.heading.rail.bodyX - 121.9) < 2, el.heading.rail.bodyX); // left margin 4.3cm
  assert.equal(el.font.family, 'charter');
  const co = read('template-compact').style;
  assert.equal(co.entry.layout, 'one');
  assert.deepEqual(co.paper, { w: 612, h: 792 });
  assert.equal(co.contacts.sep, '|');
});

test('style: sidebar columns keep their sections and the contact block', () => {
  const { doc, style: st } = read('sidebar-twocol');
  assert.equal(st.columns.side, 'left');
  assert.ok(st.columns.ratio > 0.2 && st.columns.ratio < 0.4, st.columns.ratio);
  assert.deepEqual(doc.sections.filter((s) => s.side).map((s) => s.title), ['Skills', 'Languages', 'Interests']);
  assert.equal(st.contacts.layout, 'section');
  const tex = renderTemplate(doc, 'original', { style: st });
  assert.match(tex, /\\begin\{paracol\}\{2\}/);
  const side = tex.slice(tex.indexOf('\\begin{paracol}'), tex.indexOf('\\switchcolumn'));
  assert.ok(side.includes('{Contact}') && side.includes('{Skills}') && !side.includes('{Experience}'));
});

test('style: dates in a left column (moderncv) and word-processor headings', () => {
  const mc = read('moderncv-style').style;
  assert.equal(mc.entry.layout, 'dateleft');
  assert.ok(mc.entry.dateWidth > 40 && mc.entry.dateWidth < 80, mc.entry.dateWidth);
  const ws = read('word-style').style;
  assert.equal(ws.font.family, 'helvetica');
  assert.ok(ws.heading.caps && ws.heading.bold);
  assert.equal(ws.contacts.sep, '|');
  assert.deepEqual(ws.contacts.breaks, [4]);
});

test('Original template: LaTeX carries the measured page and type', () => {
  const { doc, style: st } = read('template-modern');
  const tex = renderTemplate(doc, 'original', { style: st, accent: '#1F5F8B' });
  assert.match(tex, /paperwidth=595\.3pt,paperheight=841\.9pt/);
  assert.match(tex, /\\usepackage\[default\]\{lato\}/);
  assert.match(tex, /\\renewcommand\{\\normalsize\}\{\\fontsize\{10pt\}\{12pt\}/);
  assert.match(tex, /\\newcommand\{\\cvsection\}/);
  assert.match(tex, /\\definecolor\{accent\}\{HTML\}\{1F5F8B\}/);
  assert.ok(tex.includes('Senior Product Designer') && tex.includes('\\begin{cvitems}'));
  assert.ok(!/\\(bfseries|itshape|scshape|selectfont)[A-Za-z]/.test(tex.replace(/\\selectfont\\/g, '')), 'no font switch runs into the text');
  // Without a measured style, "original" falls back to a normal template.
  assert.match(renderTemplate(doc, 'original', {}), /template: Classic/);
});

test('layouts and links chosen in the editor reach every template', () => {
  const doc = sampleDoc();
  const exp = doc.sections.find((s) => s.type === 'experience');
  const skills = doc.sections.find((s) => s.type === 'skills');
  exp.items[0].layout = 'one';
  exp.items[0].subLink = 'northwind.example.com';
  exp.items[0].bullets[0] = { text: exp.items[0].bullets[0], link: 'example.com/report' };
  exp.items[1].layout = 'two';
  skills.items[1].layout = 'two';
  skills.items[2].link = 'https://github.com/alex';
  doc.header.contacts[4].link = 'alexmorgan.design/work';
  for (const id of ['classic', 'modern', 'compact', 'elegant']) {
    const tex = renderTemplate(doc, id);
    assert.match(tex, /\\href\{https:\/\/northwind\.example\.com\}\{Northwind Analytics\}/, id);
    assert.match(tex, /\\item \\href\{https:\/\/example\.com\/report\}\{Led the redesign/, id);
    assert.match(tex, /Northwind Analytics\}*[^\n]*\\textbar\{\}[^\n]*\\hfill/, `${id}: first job on one line`);
    assert.match(tex, /Bluefin Logistics[^\n]*\\\\\s*$/m, `${id}: second job on two lines`);
    assert.match(tex, /\\textbf\{Accessibility\}\\par\\nobreak\nWCAG 2\.2/, `${id}: two-line skills row`);
    assert.match(tex, /\\href\{https:\/\/github\.com\/alex\}\{HTML, CSS/, id);
    assert.match(tex, /\\href\{https:\/\/alexmorgan\.design\/work\}\{alexmorgan\.design\}/, id);
    assert.ok(!tex.includes('[object Object]'), id);
  }
  // The Original template follows the same choices.
  const { doc: d2, style } = read('template-modern');
  const e2 = d2.sections.find((s) => s.items?.some((i) => i.bullets?.length));
  e2.items[0].layout = 'one';
  const tex = renderTemplate(d2, 'original', { style });
  assert.match(tex, new RegExp(`${e2.items[0].subtitle.split(' ')[0]}[^\\n]*\\\\hfill`));
});

console.log(`${passed} tests passed`);
