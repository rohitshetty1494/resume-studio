// Rebuilds an editable résumé from positioned text: the text layer of a PDF
// (read with pdf.js) or the words recognised in a picture (Tesseract).
//
// A PDF or an image keeps no trace of the LaTeX (or Word file) it was made
// from, so the result is a builder résumé: the same words, in the same order
// and sections, laid out by the closest template. The steps:
//
//   runs   → text pieces with position, size and font style
//   lines  → runs on one baseline, split into cells at wide gaps
//   order  → page by page; two-column pages are read column by column
//   header → name, headline and contact details above the first heading
//   sections → headings found by name and by a shared heading style
//   items  → entries, bullets, skill rows or paragraphs, by section kind
//
// Everything here is plain data in, plain data out, so it is unit-tested in
// Node (tools/test-reader.mjs) as well as in the browser.

import { uid, SECTION_TYPES } from './sections.js';
import { readStyle } from './style-reader.js';

// ---------- text helpers ----------

const PUA = /[-]/;
// The last few (« © °) are how OCR tends to read a round bullet.
const BULLET_CHARS = '•◦▪▫‣●○■□∙⋅·➢➤►▶▸✓✔→»◆◇♦⁃∗*–—-«©°';
const BULLET_START = new RegExp(`^\\s*[${BULLET_CHARS.replace(/[-\]\\]/g, '\\$&')}](?:\\s+|(?=[\\p{Lu}\\d]))`, 'u');
const SEPARATORS = /\s*(?:\||•|·|⋄|◇|♦|◆|∙|⋅|‖|\s{3,})\s*/;

const clean = (s) => s.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
const letters = (s) => s.replace(/[^\p{L}]/gu, '');
const isUpper = (s) => { const l = letters(s); return l.length >= 2 && l === l.toUpperCase() && l !== l.toLowerCase(); };
const SMALL_WORDS = new Set(['and', 'of', 'the', 'in', 'for', 'to', 'at', 'on', 'a', 'an', '&']);

export function titleCase(s) {
  return s.toLowerCase().split(/(\s+)/).map((w, i) => (
    i > 0 && SMALL_WORDS.has(w) ? w : w.replace(/^(\p{L})/u, (c) => c.toUpperCase())
  )).join('');
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE_RE = new RegExp(`\\b(?:19|20)\\d{2}\\b|\\b\\d{1,2}[/.](?:19|20)?\\d{2}\\b|\\b(?:present|current|now|today|ongoing)\\b|\\b${MONTH}\\s*['’]?\\d{2}\\b`, 'i');

export function isDateLike(s) {
  const t = clean(s);
  if (!t || t.length > 40) return false;
  if (!DATE_RE.test(t)) return false;
  // Mostly date material: months, years, separators, a few words like "Present".
  const rest = t.replace(new RegExp(MONTH, 'gi'), '').replace(/\d+/g, '')
    .replace(/\b(present|current|now|today|ongoing|since|from|to|until|expected|exp|anticipated|graduated|graduation|summer|spring|fall|autumn|winter)\b/gi, '')
    .replace(/[\s.,/()'’–—-]+/g, '');
  return rest.length <= 4;
}

// ---------- section names ----------

const NAMES = {
  contact: 'contact|contacts|contact information|contact info|contact details|personal details|personal information|details|info|get in touch',
  summary: 'summary|profile|professional summary|professional profile|career summary|about|about me|objective|career objective|overview|personal statement|introduction|personal profile|executive summary|summary of qualifications|career profile',
  experience: 'experience|work experience|professional experience|relevant experience|employment|employment history|work history|career history|professional history|career|internships|internship experience|experience and internships|industry experience|teaching experience|research experience|work|positions',
  education: 'education|academic background|academics|qualifications|academic qualifications|education and training|education and qualifications|academic history|educational background|studies',
  projects: 'projects|personal projects|selected projects|academic projects|key projects|side projects|project experience|relevant projects|portfolio|open source',
  skills: 'skills|technical skills|core skills|key skills|skills and tools|tools|technologies|competencies|core competencies|expertise|areas of expertise|skill set|skillset|skills and expertise|technical proficiencies|programming skills|software|tools and technologies|skills and interests|additional skills|strengths|tech stack',
  certifications: 'certifications|certificates|certification|licenses|licences|licenses and certifications|licences and certifications|certifications and licenses|credentials|professional certifications|courses and certifications',
  awards: 'awards|honors|honours|achievements|awards and honors|awards and honours|honors and awards|honours and awards|accomplishments|scholarships|awards and achievements|key achievements|recognition',
  publications: 'publications|papers|research|talks|presentations|publications and talks|selected publications|conferences|patents',
  volunteering: 'volunteering|volunteer experience|volunteer work|volunteer|community involvement|community service|volunteering and community',
  leadership: 'leadership|activities|extracurricular activities|extracurriculars|leadership and activities|leadership experience|involvement|campus involvement|positions of responsibility|organizations|organisations|memberships|affiliations|professional affiliations|professional memberships',
  languages: 'languages|language skills|spoken languages|language',
  courses: 'courses|relevant coursework|coursework|training|professional development|relevant courses',
  interests: 'interests|hobbies|hobbies and interests|personal interests|interests and hobbies|other interests',
  references: 'references|referees',
};
const EXACT = new Map();
for (const [type, list] of Object.entries(NAMES)) for (const n of list.split('|')) EXACT.set(n, type);

const normTitle = (s) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L} ]+/gu, ' ').replace(/\s+/g, ' ').trim();

// Returns { type, exact } for text that reads like a section title, or null.
export function sectionTypeOf(text) {
  const n = normTitle(text);
  if (!n || n.length > 40 || n.split(' ').length > 5) return null;
  if (EXACT.has(n)) return { type: EXACT.get(n), exact: true };
  const rules = [
    [/volunteer/, 'volunteering'], [/experience|employment|work history/, 'experience'], [/education|academic/, 'education'],
    [/project/, 'projects'], [/certif|licen[cs]e/, 'certifications'], [/award|hono(u)?r|achievement/, 'awards'],
    [/publication|paper/, 'publications'], [/language/, 'languages'], [/skill|competenc|technolog/, 'skills'],
    [/interest|hobb/, 'interests'], [/course/, 'courses'], [/reference|referee/, 'references'],
    [/summary|profile|objective/, 'summary'], [/leadership|activit/, 'leadership'], [/contact/, 'contact'],
  ];
  for (const [re, type] of rules) if (re.test(n)) return { type, exact: false };
  return null;
}

// ---------- fonts ----------

export function fontStyle(fontName = '') {
  const n = fontName.replace(/^[A-Z]{6}\+/, '');
  return {
    bold: /bold|black|heavy|semibold|demi/i.test(n) || /^(CMBX|CMB10|CMSSBX|SFBX|SFBI|SFSX|SFSB|ECBX|EC.*BX)/i.test(n),
    italic: /italic|oblique|slanted|-It$|-BoldIt|Ital/i.test(n) || /^(CMTI|CMSL|CMBXTI|CMBXSL|CMSSI|SFTI|SFSL|SFBI|SFSI|SFSO)/i.test(n),
    sc: /caps|smallcap|-SC$|SC\d*$|^CMCSC|^SFCC|^SFXC/i.test(n),
    icon: /awesome|fontawesome|icons?\b|academicons|dingbat|wingding|marvosym|^FA[A-Z0-9-]/i.test(n),
    serif: /^(CM(R|BX|TI|SL|CSC|B|U)|SF(RM|BX|TI|SL|CC|XC)|LMRoman|Times|Nimbus(Rom|Roman)|Garamond|EBGaramond|Georgia|Palatino|Pagella|Charter|XCharter|Cambria|BookAntiqua|Book|Minion|Libertin|Linux|Termes|Bitstream|Utopia|Crimson|Merriweather|Lora|Baskerville|Caslon|Spectral|PT ?Serif|Noto ?Serif|Source ?Serif|Didot|Bodoni|Constantia|Century)/i.test(n)
      || (/serif/i.test(n) && !/sans/i.test(n)),
  };
}

// ---------- lines ----------

function dedupe(runs) {
  // Some PDFs fake bold by drawing the same text twice, offset by a hair.
  const seen = new Set();
  return runs.filter((r) => {
    const k = `${r.text}|${Math.round(r.x0)}|${Math.round(r.y)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function makeLine(runs, page, col, stops = []) {
  runs.sort((a, b) => a.x0 - b.x0);
  const cells = [];
  let cell = null;
  let prev = null;
  for (const r of runs) {
    const size = Math.max(r.size, prev?.size || 0);
    const gap = prev ? r.x0 - prev.x1 : 0;
    const atStop = prev && gap > 0.4 * size && stops.some((x) => Math.abs(x - r.x0) <= 1.2);
    if (r.glyph === 'sep' && prev) { prev = r; cell = null; continue; } // an icon between items
    if (!cell || gap > 1.5 * size || atStop || prev?.glyph === 'sep' && cell.spans.length && cell.spans.at(-1).text !== '•') {
      cell = { x0: r.x0, x1: r.x1, spans: [] };
      cells.push(cell);
    } else if (gap > 0.13 * Math.min(r.size, prev.size) && !/\s$/.test(cell.spans.at(-1)?.text || '') && !/^\s/.test(r.text)) {
      cell.spans.push({ text: ' ', bold: r.bold && prev.bold, italic: r.italic && prev.italic });
    }
    cell.spans.push({ text: r.text, bold: r.bold, italic: r.italic, sc: r.sc, size: r.size, ink: r.ink });
    cell.x1 = Math.max(cell.x1, r.x1);
    prev = r;
  }
  for (const c of cells) c.text = clean(c.spans.map((s) => s.text).join(''));
  const kept = cells.filter((c) => c.text);
  if (!kept.length) return null;
  let chars = 0; let bold = 0; let italic = 0; let sc = 0; let sizeW = 0;
  for (const r of runs) {
    const n = r.text.trim().length;
    if (!n || r.glyph) continue;
    chars += n; sizeW += n * r.size;
    if (r.bold) bold += n;
    if (r.italic) italic += n;
    if (r.sc) sc += n;
  }
  // Where the words start, after any bullet glyph.
  const textRuns = runs.filter((r) => r.text.trim() && !r.glyph && !(r.text.trim().length === 1 && BULLET_CHARS.includes(r.text.trim())));
  let textX0 = (textRuns[0] || runs[0]).x0;
  const lead = textRuns[0]?.text.match(BULLET_START);
  if (lead) textX0 += (textRuns[0].x1 - textRuns[0].x0) * (lead[0].length / textRuns[0].text.length);
  const main = runs.reduce((a, r) => (r.size > a.size && r.text.trim() ? r : a), runs[0]);
  // The font most of the line is set in, icons drawn between items and the
  // separator characters used between them (for the Original template).
  const byFont = new Map();
  for (const r of runs) if (!r.glyph && r.font) byFont.set(r.font, (byFont.get(r.font) || 0) + r.text.trim().length);
  const font = [...byFont.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const seps = runs.filter((r) => !r.glyph).map((r) => r.text).join(' ').match(/(?:^|\s)[|·•⋄◇♦◆∙⋅‖/–—](?=\s|$)/g)?.map((x) => x.trim()) || [];
  const inked = runs.filter((r) => r.ink && r.text.trim() && !r.glyph);
  const inkN = inked.reduce((n, r) => n + r.text.length, 0);
  return {
    page, col, font, seps,
    inkSize: inkN ? inked.reduce((n, r) => n + r.ink * r.text.length, 0) / inkN : null,
    icons: runs.filter((r) => r.icon).length,
    glyphs: runs.filter((r) => r.glyph === 'sep').length,
    y: main.y,
    x0: kept[0].x0,
    x1: kept.at(-1).x1,
    textX0,
    size: chars ? sizeW / chars : main.size,
    bold: chars > 0 && bold / chars > 0.8,
    italic: chars > 0 && italic / chars > 0.8,
    sc: chars > 0 && sc / chars > 0.8,
    cells: kept,
    text: kept.map((c) => c.text).join('   '),
  };
}

function groupRuns(runs) {
  const sorted = [...runs].sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const groups = [];
  for (const r of sorted) {
    let g = null;
    for (let i = groups.length - 1; i >= 0 && i >= groups.length - 4; i--) {
      const tol = 0.45 * Math.min(groups[i].size, r.size) + 0.5;
      if (Math.abs(groups[i].y - r.y) <= tol) { g = groups[i]; break; }
    }
    if (!g) { g = { y: r.y, size: r.size, runs: [] }; groups.push(g); }
    g.runs.push(r);
    if (r.size > g.size && r.text.trim()) { g.size = r.size; g.y = r.y; }
  }
  for (const g of groups) g.runs.sort((a, b) => a.x0 - b.x0);
  return groups;
}

// Tab stops: x positions where several lines start and where text inside
// other lines resumes after a gap, as in a column of dates beside entries.
function findStops(groups) {
  const starts = new Map();
  const inner = new Map();
  const key = (x) => Math.round(x);
  for (const g of groups) {
    const first = g.runs.find((r) => r.glyph !== 'sep');
    if (first) starts.set(key(first.x0), (starts.get(key(first.x0)) || 0) + 1);
    for (let i = 1; i < g.runs.length; i++) {
      const r = g.runs[i];
      if (r.x0 - g.runs[i - 1].x1 > 0.4 * r.size) inner.set(key(r.x0), (inner.get(key(r.x0)) || 0) + 1);
    }
  }
  const near = (m, x) => (m.get(x) || 0) + (m.get(x - 1) || 0) + (m.get(x + 1) || 0);
  return [...inner.keys()].filter((x) => near(inner, x) >= 2 && near(starts, x) >= 2);
}

function groupLines(runs, page, col) {
  const groups = groupRuns(runs);
  const stops = findStops(groups);
  return groups.map((g) => makeLine(g.runs, page, col, stops)).filter(Boolean).sort((a, b) => a.y - b.y);
}

// Finds a vertical gutter that splits a page into two columns of real text.
function findGutter(runs, width) {
  const items = runs.filter((r) => r.text.trim());
  if (items.length < 12) return null;
  const total = items.reduce((n, r) => n + r.text.length, 0);
  let best = null;
  for (let x = Math.round(width * 0.2); x <= width * 0.8; x += 1) {
    let cross = 0; let left = 0; let right = 0;
    for (const r of items) {
      if (r.x0 < x - 0.5 && r.x1 > x + 0.5) cross++;
      else if (r.x1 <= x) left += r.text.length; else right += r.text.length;
    }
    const ok = cross <= Math.max(1, items.length * 0.02) && left > total * 0.18 && right > total * 0.18;
    if (!ok) { if (best?.open) best.open = false; continue; }
    if (best?.open && x === best.end + 1) { best.end = x; continue; }
    const cand = { start: x, end: x, open: true, cross };
    if (!best || (best.end - best.start) < 1) best = cand;
    else if (!best.open) { if (cand.end - cand.start >= best.end - best.start) best = cand; }
  }
  if (!best || best.end - best.start < 6) return null;
  const mid = (best.start + best.end) / 2;
  // Each side must hold several lines of words, not just a column of dates.
  const side = (fn) => groupLines(items.filter(fn), 0, 0).filter((l) => !isDateLike(l.text) && letters(l.text).length > 3).length;
  if (side((r) => r.x1 <= mid) < 4 || side((r) => r.x0 >= mid) < 4) return null;
  return mid;
}

// Puts one page's runs into reading order, column by column where needed.
function pageLines(page, index) {
  // Space characters are dropped: gaps between runs say where spaces and columns are.
  const runs = dedupe(page.runs.filter((r) => r.text.trim()));
  const gutter = findGutter(runs, page.width);
  if (gutter == null) return groupLines(runs, index, 0);
  const crossing = runs.filter((r) => r.x0 < gutter - 0.5 && r.x1 > gutter + 0.5);
  const left = runs.filter((r) => r.x1 <= gutter + 0.5 && !crossing.includes(r));
  const right = runs.filter((r) => r.x0 >= gutter - 0.5 && !crossing.includes(r) && !left.includes(r));
  const topOf = (rs) => Math.min(...rs.filter((r) => r.text.trim()).map((r) => r.y - r.size));
  const colTop = Math.max(topOf(left), topOf(right));
  const above = [...crossing, ...left, ...right].filter((r) => r.y < colTop);
  const inCols = (rs) => rs.filter((r) => r.y >= colTop);
  const leftLines = groupLines(inCols(left), index, 1);
  const rightLines = groupLines(inCols(right), index, 2);
  const chars = (ls) => ls.reduce((n, l) => n + l.text.length, 0);
  // The wider (main) column first: its sections usually lead a one-column résumé.
  const cols = chars(leftLines) >= chars(rightLines) ? [leftLines, rightLines] : [rightLines, leftLines];
  return [
    ...groupLines(above, index, 0),
    ...cols[0], ...cols[1],
    ...groupLines(crossing.filter((r) => r.y >= colTop), index, 3),
  ];
}

// ---------- header ----------

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
const URLISH = /^(https?:\/\/)?(www\.)?[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/i;
const PREFIX = /^(e-?mail|mail|phone|tel|telephone|mobile|mob|cell|web|website|site|portfolio|linkedin|github|address|location|[tmepw])\s*:\s*/i;

function classify(raw) {
  const t = clean(raw.replace(PREFIX, ''));
  if (!t) return null;
  const email = t.match(EMAIL);
  if (email && email[0].length >= t.length - 8) return { type: 'email', value: email[0] };
  if (/linkedin\.com/i.test(t)) return { type: 'linkedin', value: t.replace(/^https?:\/\/(www\.)?/i, '') };
  if (/github\.com/i.test(t)) return { type: 'github', value: t.replace(/^https?:\/\/(www\.)?/i, '') };
  if (URLISH.test(t) && !/\s/.test(t)) return { type: 'website', value: t.replace(/^https?:\/\//i, '') };
  const digits = t.replace(/\D/g, '').length;
  if (digits >= 7 && /^[+(]?[\d\s().\-–/]+$/.test(t)) return { type: 'phone', value: t };
  return { type: null, value: t };
}

const isPlace = (t) => t.length <= 48 && !/\d{3,}/.test(t) && /^\p{Lu}[\p{L}.'’ -]+(,\s*\p{L}[\p{L}.'’ -]*){1,2}$/u.test(t);
const looksLikePlace = (t) => t.length <= 48 && !/\d{3,}/.test(t)
  && (/^\p{Lu}[\p{L}.'’ -]+(,\s*\p{L}[\p{L}.'’ -]*){1,2}$/u.test(t) || /^\p{Lu}[\p{L}'’-]+(\s\p{Lu}[\p{L}'’-]+)?$/u.test(t));

// Picks emails, links and phone numbers out of text that has no separators
// between them (common in OCR, where icons turn into stray letters).
const CONTACT_PART = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?:\/\/)?(?:www\.)?(?:[\w-]+\.)+(?:com|org|net|io|dev|design|me|co|uk|de|ca|ai|app|info|edu|gov|xyz|site|page|tech|in|eu|us|fr|nl|au)(?:\/[^\s,;|]*)?|[+(]?\d[\d\s().\-–/]{5,}\d/gi;
function splitContacts(text) {
  const found = [...text.matchAll(CONTACT_PART)];
  if (!found.length) return [text];
  const out = [];
  let last = 0;
  // Leftover icon debris such as "@Q" in front of "Berlin, Germany".
  const rest = (t) => clean(t).replace(/^(?:\S{1,2}\s+)+(?=\S{3})/u, '');
  for (const m of found) {
    const before = rest(text.slice(last, m.index));
    if (before.length > 2) out.push(before);
    let v = m[0];
    // An icon glued to the front: "Malex@…", "Mlinkedin.com/…".
    const known = v.search(/linkedin\.com|github\.com/i);
    if (known > 0) v = v.slice(known);
    else if (/^\p{Lu}\p{Ll}[\p{Ll}\d.+-]*@/u.test(v)) v = v.slice(1);
    out.push(clean(v));
    last = m.index + m[0].length;
  }
  const tail = rest(text.slice(last));
  if (tail.length > 2) out.push(tail);
  return out;
}

function contactTokens(line) {
  const tokens = [];
  for (const [ci, cell] of line.cells.entries()) {
    const parts = cell.text.split(SEPARATORS).map(clean).filter((p) => p && !BULLET_START.test(`${p} X`) || (p && p.length > 1));
    let offset = 0;
    for (const p of parts.flatMap(splitContacts)) {
      const at = cell.text.indexOf(p, offset);
      offset = at + p.length;
      const frac0 = at / Math.max(1, cell.text.length);
      const frac1 = (at + p.length) / Math.max(1, cell.text.length);
      tokens.push({ text: p.replace(/^[•·|]\s*/, ''), cell: ci, x0: cell.x0 + frac0 * (cell.x1 - cell.x0), x1: cell.x0 + frac1 * (cell.x1 - cell.x0) });
    }
  }
  for (const t of tokens) t.alone = tokens.filter((u) => u.cell === t.cell).length === 1 && line.cells.length > 1;
  return tokens.filter((t) => t.text);
}

function linkFor(token, line, links) {
  return links.find((l) => l.page === line.page && l.y0 - 2 <= line.y && l.y1 + 2 >= line.y - line.size * 0.6
    && l.x0 - 2 <= (token.x0 + token.x1) / 2 && l.x1 + 2 >= (token.x0 + token.x1) / 2)?.url;
}

function toContact(token, line, links) {
  let c = classify(token.text);
  if (!c) return null;
  const url = linkFor(token, line, links);
  // A link replaces the visible text only when that text is a label such as
  // "LinkedIn" or "Portfolio", not an address of its own.
  if (url && (!c.type || !/[.@\d]/.test(c.value)) && !/^tel:/i.test(url)) {
    const u = url.replace(/^mailto:/i, '');
    const byUrl = classify(u);
    if (byUrl?.type) c = { type: byUrl.type, value: byUrl.type === 'website' ? u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '') : byUrl.value };
  }
  return c;
}

function isContactLine(line, links) {
  const tokens = contactTokens(line);
  const typed = tokens.map((t) => toContact(t, line, links)).filter((c) => c?.type);
  return typed.length > 0 && typed.length >= tokens.length * 0.34;
}

function parseHeader(lines, links, meta = {}) {
  const header = { name: '', headline: '', contacts: [] };
  if (!lines.length) return header;
  const candidates = lines.slice(0, 6).filter((l) => !isContactLine(l, links) && letters(l.cells[0].text).length >= 2);
  const nameLine = candidates.reduce((a, l) => (l.size > a.size + 0.5 ? l : a), candidates[0] || lines[0]);
  const nameCell = nameLine.cells[0];
  header.name = isUpper(nameCell.text) ? titleCase(nameCell.text) : nameCell.text;
  meta.nameLine = nameLine;
  meta.headlineLines = [];
  meta.contactLines = [];
  const headline = [];
  let lastHeadSize = 0;
  for (const line of lines) {
    const rest = line === nameLine ? { ...line, cells: line.cells.slice(1) } : line;
    if (!rest.cells.length) continue;
    const tokens = contactTokens(rest);
    const contacts = tokens.map((t) => ({ t, c: toContact(t, rest, links) }));
    const typed = contacts.filter((x) => x.c?.type).length;
    const before = header.contacts.length;
    const kept = () => { if (header.contacts.length > before) meta.contactLines.push({ line, count: header.contacts.length - before }); };
    if (typed && typed >= tokens.length * 0.34) {
      for (const { t, c } of contacts) {
        if (!c) continue;
        if (!c.type && t.alone && !isPlace(c.value)) { headline.push(c.value); meta.headlineLines.push(line); continue; }
        const type = c.type || (looksLikePlace(c.value) && !header.contacts.some((x) => x.type === 'location') ? 'location' : 'other');
        header.contacts.push({ id: uid(), type, value: c.value });
      }
      kept();
    } else if (tokens.length > 1 && tokens.every((t) => looksLikePlace(t.text) || classify(t.text)?.type)) {
      for (const t of tokens) header.contacts.push({ id: uid(), type: classify(t.text)?.type || 'location', value: classify(t.text)?.value || t.text });
      kept();
    } else {
      if (line !== nameLine) meta.headlineLines.push(line);
      const text = rest.cells.map((c) => c.text).join(' · ');
      if (headline.length && Math.abs(rest.size - lastHeadSize) < 0.3) headline[headline.length - 1] += ` ${text}`;
      else headline.push(text);
      lastHeadSize = rest.size;
    }
  }
  header.headline = headline.join(' · ');
  return header;
}

// ---------- sections ----------

const styleKey = (l) => `${Math.round(l.size * 2) / 2}|${l.bold}|${l.sc}|${isUpper(l.text)}|${l.italic}`;

function headingCandidate(l) {
  const t = l.cells.length === 1 ? l.cells[0].text : '';
  if (!t || t.length > 45 || t.split(' ').length > 6) return false;
  if (BULLET_START.test(t) || /[.,;]$/.test(t) || isDateLike(t) || EMAIL.test(t)) return false;
  return letters(t).length >= 3;
}

// Splits "Experience   Senior Designer …" rows of a left-rail layout into a
// heading line and the line beside it.
function splitRailHeadings(lines) {
  const out = [];
  let rails = 0;
  for (const l of lines) {
    const first = l.cells[0];
    const st = l.cells.length > 1 ? sectionTypeOf(first.text) : null;
    if (st?.exact && first.x1 < l.cells[1].x0 - l.size) {
      rails++;
      out.push({ ...l, cells: [first], x1: first.x1, text: first.text, bold: first.spans.every((s) => s.bold || !s.text.trim()), sc: first.spans.every((s) => s.sc || !s.text.trim()), rail: true });
      const rest = l.cells.slice(1);
      out.push({ ...l, cells: rest, x0: rest[0].x0, textX0: rest[0].x0, text: rest.map((c) => c.text).join('   ') });
    } else out.push(l);
  }
  return { lines: out, rails };
}

function findHeadings(lines, bodySize, nameLine, ocr) {
  const cands = lines.filter((l) => l !== nameLine && headingCandidate(l));
  const groups = new Map();
  for (const l of cands) {
    const k = styleKey(l);
    if (!groups.has(k)) groups.set(k, { lines: [], hits: 0, size: l.size });
    const g = groups.get(k);
    g.lines.push(l);
    if (sectionTypeOf(l.text)) g.hits++;
  }
  const styled = (l) => l.size > bodySize * 1.06 || l.bold || l.sc || isUpper(l.text) || l.rail;
  let best = null;
  for (const g of groups.values()) {
    if (!g.hits || !styled(g.lines[0])) continue;
    if (!best || g.hits > best.hits || (g.hits === best.hits && g.size > best.size)) best = g;
  }
  const set = new Set();
  if (best) for (const l of best.lines) set.add(l);
  // A known section name with heading-like styling counts even in another style.
  // OCR reports no styles (and misreads small capitals), so there the name alone counts.
  for (const l of cands) if (sectionTypeOf(l.text)?.exact && (styled(l) || l.rail || ocr)) set.add(l);
  if (!best && !set.size) {
    // No known names: fall back to a repeated, emphasised style.
    for (const g of groups.values()) {
      if (g.lines.length >= 2 && (g.size > bodySize * 1.1 || isUpper(g.lines[0].text) || g.lines[0].sc)) for (const l of g.lines) set.add(l);
    }
  }
  return set;
}

// ---------- section bodies ----------

const startsLower = (t) => /^[\p{Ll}(]/u.test(t);

function bulletText(line) {
  const t = line.text;
  if (!BULLET_START.test(t)) return null;
  return clean(t.replace(BULLET_START, ''));
}

// Rich text for a line: bold or italic stretches inside it become **…** / *…*
// (a whole line in bold or italics is just the line's style, so it is left plain).
function richText(line, stripBullet = false) {
  const spans = line.cells.flatMap((c, i) => (i ? [{ text: '   ' }, ...c.spans] : c.spans));
  const words = spans.filter((x) => x.text.trim());
  const allBold = words.every((x) => x.bold);
  const allItalic = words.every((x) => x.italic);
  const close = (t, mark) => t.replace(/(\s*)$/, `${mark}$1`);
  let out = '';
  let b = false;
  let it = false;
  for (const x of spans) {
    if (!x.text.trim()) { out += x.text; continue; }
    const wantB = !allBold && !!x.bold;
    const wantI = !allItalic && !!x.italic;
    if (it && (!wantI || (b && !wantB))) { out = close(out, '*'); it = false; }
    if (b && !wantB) { out = close(out, '**'); b = false; }
    if (wantB && !b) { out += '**'; b = true; }
    if (wantI && !it) { out += '*'; it = true; }
    out += x.text.replace(/\*/g, '∗');
  }
  if (it) out = close(out, '*');
  if (b) out = close(out, '**');
  out = clean(out);
  if (stripBullet) out = clean(out.replace(BULLET_START, ''));
  return out;
}

const unmark = (t) => clean(t.replace(/\*+/g, ''));

function joinText(a, b) {
  if (/[\p{L}]-$/u.test(a) && startsLower(b)) return a.slice(0, -1) + b;
  return `${a} ${b}`;
}

// OCR reads a capital I standing alone as a bar: "| turn messy workflows".
const fixBars = (t) => t.replace(/(^|\s)\|(?=\s+\p{Ll})/gu, '$1I');


function bodyStats(lines) {
  const base = Math.min(...lines.map((l) => l.x0));
  const right = Math.max(...lines.map((l) => l.x1));
  return { base, right };
}

function parseText(lines) {
  let text = '';
  for (const l of lines) text = text ? joinText(text, richText(l, true)) : richText(l, true);
  return text;
}

function parseList(lines) {
  const parts = lines.map((l) => richText(l, true)).join(', ').split(/\s*(?:[,;•·|]|\s{3,})\s*/).map(clean).filter(Boolean);
  return parts.map((text) => ({ id: uid(), text }));
}

function parseKeyValue(lines, type) {
  const rows = [];
  const { right } = bodyStats(lines);
  let prevFull = false;
  let valueX = null; // where the last row's value starts, for lines that wrap under it
  for (const l of lines) {
    const full = l.x1 > right - 2 * l.size;
    const text = richText(l, true).replace(/\s{3,}/g, '   ');
    const plain = unmark(text);
    const colon = plain.indexOf(':');
    if (l.cells.length >= 2 && !BULLET_START.test(l.text) && l.cells[0].text.length <= 40) {
      rows.push({ id: uid(), label: clean(l.cells[0].text.replace(/:$/, '')), value: clean(l.cells.slice(1).map((c) => c.text).join(', ')) });
      valueX = l.cells[1].x0;
    } else if (rows.length && valueX != null && l.cells.length === 1 && Math.abs(l.x0 - valueX) < l.size * 1.2) {
      rows.at(-1).value = joinText(rows.at(-1).value, text);
    } else if (colon > 0 && colon <= 40 && plain.slice(0, colon).split(' ').length <= 5) {
      const ci = text.indexOf(':');
      const label = unmark(text.slice(0, ci));
      const value = clean(text.slice(ci + 1).replace(/^\*+\s*/, ''));
      rows.push({ id: uid(), label, value: /^\*+[^*]*\*+$/.test(value) ? unmark(value) : value });
      valueX = null;
    } else if (rows.length && (startsLower(plain) || /,$/.test(rows.at(-1).value) || prevFull)) {
      rows.at(-1).value = joinText(rows.at(-1).value, text);
    } else if (type === 'languages') {
      for (const part of plain.split(/\s*[,;•·|]\s*/).filter(Boolean)) {
        const m = part.match(/^(.+?)\s*(?:\((.+)\)|[–—-]\s*(.+))$/);
        rows.push({ id: uid(), label: m ? clean(m[1]) : part, value: m ? clean(m[2] || m[3]) : '' });
      }
    } else {
      rows.push({ id: uid(), label: '', value: text });
    }
    prevFull = full;
  }
  return rows;
}

// Splits a title cell such as "Backend Developer, Initech, Austin" or
// "Trailmap | React, Go" using its bold and italic stretches.
function splitTitle(cell) {
  const spans = cell.spans.filter((s) => s.text.trim());
  if (spans.length < 2) return null;
  const firstBold = !!spans[0].bold;
  if (!firstBold || spans.every((s) => s.bold)) return null;
  let i = 0;
  let title = '';
  while (i < cell.spans.length && (cell.spans[i].bold || !cell.spans[i].text.trim())) title += cell.spans[i++].text;
  const rest = cell.spans.slice(i);
  const italic = clean(rest.filter((s) => s.italic).map((s) => s.text).join(''));
  const plain = clean(rest.filter((s) => !s.italic).map((s) => s.text).join('')).replace(/^[,|·–—-]\s*|\s*[,|·–—-]$/g, '').replace(/\s*[,|]\s*[,|]\s*/g, ', ');
  title = clean(title).replace(/[,|·–—-]$/, '').trim();
  if (italic) {
    const it = italic.replace(/^[,|]\s*|[,|]$/g, '').trim();
    const other = plain.replace(/^[,|·]\s*/, '').replace(/\s*[,|·]$/, '');
    // "Role, Company | City" sets the place in italics; "Role, Company, City" the company.
    if ((isPlace(it) || /^(remote|hybrid|on-?site)$/i.test(it)) && !isPlace(other)) return { title, subtitle: other, location: it };
    return { title, subtitle: it, location: other };
  }
  const parts = plain.replace(/^[,|·–—-]\s*/, '');
  return { title, subtitle: parts, location: '' };
}

function headerParts(line) {
  let cells = line.cells.map((c) => ({ ...c, text: clean(c.text.replace(BULLET_START, '')) })).filter((c) => c.text);
  const out = { title: '', subtitle: '', date: '', location: '' };
  if (cells.length > 1 && isDateLike(cells[0].text) && !isDateLike(cells[1].text)) out.date = cells.shift().text;
  while (cells.length > 1) {
    const last = cells.at(-1).text;
    if (isDateLike(last) && !out.date) out.date = last;
    else if (!out.location && last.length <= 40) out.location = last;
    else break;
    cells.pop();
  }
  if (!cells.length) return out;
  out.title = cells[0].text;
  out.subtitle = cells.slice(1).map((c) => c.text).join(', ');
  if (!out.subtitle) {
    const s = splitTitle(cells[0]);
    if (s) {
      out.title = s.title; out.subtitle = s.subtitle;
      if (s.location) out.location = out.location ? `${s.location}, ${out.location}` : s.location;
    } else if (/\s\|\s/.test(out.title)) {
      const [a, ...rest] = out.title.split(/\s\|\s/);
      out.title = a; out.subtitle = rest.join(' | ');
    }
  }
  // "Role – 2020 – 2023" or "Role (2019 – 2021)" written in one cell.
  if (!out.date) {
    const m = out.title.match(/^(.*?)(?:\s+[|–—-]\s+|\s*\(|,\s+)((?:[A-Za-z]{3,9}\.?\s*)?(?:19|20)\d{2}(?:\s*[–—-]+\s*(?:(?:[A-Za-z]{3,9}\.?\s*)?(?:19|20)\d{2}|present|current|now))?)\)?$/i);
    if (m && m[1].length > 2) { out.title = clean(m[1]); out.date = clean(m[2]); }
  }
  return out;
}

// The style of a line's first cell: entries repeat it, subtitles differ from it.
function styleSig(l) {
  const spans = l.cells[0].spans.filter((x) => x.text.trim());
  const n = spans.reduce((a, x) => a + x.text.length, 0) || 1;
  const share = (k) => spans.filter((x) => x[k]).reduce((a, x) => a + x.text.length, 0) / n;
  return `${share('bold') > 0.6}|${share('italic') > 0.6}|${Math.round(l.size)}`;
}

function parseEntries(lines, ctx) {
  const items = [];
  const { base, right } = bodyStats(lines);
  let cur = null;
  let last = null;
  let lastKind = null;
  const newEntry = (l) => {
    cur = { id: uid(), title: '', subtitle: '', date: '', location: '', link: '', bullets: [], sig: styleSig(l), heads: 0 };
    items.push(cur);
    return cur;
  };
  for (const l of lines) {
    const full = last && last.x1 > right - 2.5 * last.size;
    const bt = bulletText(l);
    if (bt != null) {
      if (!cur) newEntry(l);
      cur.bullets.push(richText(l, true));
      lastKind = 'bullet'; last = l;
      continue;
    }
    const aligned = last && Math.abs(l.x0 - last.textX0) <= 0.8 * l.size;
    if (lastKind === 'bullet' && aligned && l.cells.length === 1 && (ctx.glyphBullets || full || startsLower(l.text))) {
      cur.bullets[cur.bullets.length - 1] = joinText(cur.bullets.at(-1), richText(l));
      last = l;
      continue;
    }
    // Indented lines are bullets where bullets are not drawn as text (or OCR missed them).
    if ((!ctx.glyphBullets || ctx.ocr) && cur && l.cells.length === 1 && l.x0 > base + 0.7 * l.size && !l.bold && lastKind) {
      if (lastKind === 'bullet' && aligned && full) cur.bullets[cur.bullets.length - 1] = joinText(cur.bullets.at(-1), richText(l));
      else cur.bullets.push(richText(l));
      lastKind = 'bullet'; last = l;
      continue;
    }
    const prose = l.cells.length === 1 && !l.bold && !l.italic && (l.text.length > 64 || /[.!?]$/.test(l.text)) && !isDateLike(l.text);
    if (prose && cur?.title) {
      if (lastKind === 'prose' && full) cur.bullets[cur.bullets.length - 1] = joinText(cur.bullets.at(-1), richText(l));
      else cur.bullets.push(richText(l));
      lastKind = 'prose'; last = l;
      continue;
    }
    const p = headerParts(l);
    // Without font styles (OCR) every line looks alike, so style says nothing.
    const sameAsTitle = !ctx.ocr && cur && styleSig(l) === cur.sig && !cur.subtitle;
    if (!cur || lastKind === 'bullet' || lastKind === 'prose' || (p.date && cur.date) || (cur.title && cur.subtitle) || sameAsTitle) {
      newEntry(l);
      Object.assign(cur, { title: p.title, subtitle: p.subtitle, date: p.date, location: p.location });
    } else {
      cur.subtitle = [p.title, p.subtitle].filter(Boolean).join(', ');
      if (p.date && !cur.date) cur.date = p.date;
      else if (p.date) cur.subtitle = [cur.subtitle, p.date].filter(Boolean).join(', ');
      if (p.location && !cur.location) cur.location = p.location;
      else if (p.location) cur.subtitle = [cur.subtitle, p.location].filter(Boolean).join(', ');
    }
    const url = ctx.links.find((k) => k.page === l.page && !/^mailto:/i.test(k.url) && k.y0 - 2 <= l.y && k.y1 + 2 >= l.y - l.size * 0.6 && k.x0 < l.x1 && k.x1 > l.x0)?.url;
    if (url && !cur.link) cur.link = url.replace(/\/$/, '');
    cur.heads++;
    lastKind = 'head'; last = l;
  }
  for (const it of items) { ctx.heads.push(it.heads); delete it.sig; delete it.heads; }
  return items;
}

function buildSection(type, title, lines, ctx) {
  const t = SECTION_TYPES[type] ? type : 'custom';
  const s = { id: uid(), type: t, title, hidden: false, collapsed: false };
  const kind = SECTION_TYPES[t].kind;
  if (kind === 'text') { s.text = fixBars(parseText(lines)); return s; }
  if (kind === 'list') { s.items = parseList(lines); s.inline = lines.length <= 2; return s; }
  if (kind === 'keyvalue') { s.items = parseKeyValue(lines, t); return s; }
  s.items = parseEntries(lines, ctx);
  for (const it of s.items) it.bullets = it.bullets.map(fixBars);
  const fields = SECTION_TYPES[t].fields;
  for (const it of s.items) {
    if (!fields.location && it.location) { it.subtitle = [it.subtitle, it.location].filter(Boolean).join(', '); it.location = ''; }
    if (!fields.link) it.link = '';
  }
  if (!fields.bullets && s.items.some((i) => i.bullets.length)) s.type = 'custom';
  return s;
}

// Picks the section kind for content under a heading we could not name.
function guessType(lines) {
  const bullets = lines.filter((l) => bulletText(l) != null).length;
  const dated = lines.filter((l) => l.cells.length > 1 && l.cells.some((c) => isDateLike(c.text))).length;
  if (!bullets && !dated && lines.every((l) => l.cells.length === 1)) {
    const colon = lines.filter((l) => /^[^:]{1,40}:/.test(l.text)).length;
    if (colon >= Math.max(1, lines.length * 0.6)) return 'skills';
    return 'summary';
  }
  return 'custom';
}

// ---------- template ----------

function guessTemplate({ fonts, rails, bodySize, heads }) {
  if (rails >= 2) return 'elegant';
  const serif = fonts.serif >= fonts.sans;
  const oneLine = heads.length >= 2 && heads.filter((n) => n <= 1).length / heads.length > 0.7;
  if (!serif) return bodySize < 9.6 || oneLine ? 'compact' : 'modern';
  return 'classic';
}

// The accent: the most-used clearly coloured text colour, or black when the
// résumé has none (so a black-and-white original stays black and white).
export function pickAccent(colours) {
  let best = null;
  for (const [hex, n] of Object.entries(colours)) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!m) continue;
    const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    if (sat < 0.3 || max < 0.15 || max > 0.92 && min > 0.75 || n < 8) continue;
    if (!best || n > best.n) best = { hex, n };
  }
  if (best) return best.hex.toUpperCase();
  return Object.keys(colours).length ? '#000000' : null;
}

// ---------- main ----------

const NOISE = /^(page\s*)?\d+\s*(\/|of)\s*\d+$|^\d{1,2}$|^[_\-—–=~.·•\s]{3,}$/i;

// pages: [{ width, height, runs: [{ text, x0, x1, y, size, font, bold?, italic?, sc? }], links: [{ x0, y0, x1, y1, url }] }]
// y grows downwards; y is the text baseline. Returns { doc, template, stats }.
export function readResume(pages, { ocr = false, debug = null, raster = null } = {}) {
  const fonts = { serif: 0, sans: 0 };
  const links = [];
  pages.forEach((p, i) => {
    for (const k of p.links || []) links.push({ ...k, page: i });
    for (const r of p.runs) {
      const st = r.font != null ? fontStyle(r.font) : {};
      r.bold ??= !!st.bold; r.italic ??= !!st.italic; r.sc ??= !!st.sc;
      if (st.icon || r.glyph === 'sep' || (PUA.test(r.text) && r.text.trim().length <= 2)) {
        if (st.icon || PUA.test(r.text) || ocr) r.icon = true;
        r.glyph = 'sep'; r.text = '•';
      }
      if (ocr) r.size = Math.round(r.size); // OCR sizes are estimates: compare them coarsely
      if (r.font != null && !st.icon) fonts[st.serif ? 'serif' : 'sans'] += r.text.length;
    }
  });
  let lines = pages.flatMap((p, i) => pageLines(p, i)
    .filter((l) => !(NOISE.test(l.text) && (l.y > p.height * 0.9 || l.y < p.height * 0.06)))
    .filter((l) => !NOISE.test(l.text) || /\d{4}/.test(l.text)));
  const railed = splitRailHeadings(lines);
  lines = railed.lines;
  if (!lines.length) return { doc: { header: { name: '', headline: '', contacts: [] }, sections: [] }, template: 'classic', stats: { lines: 0, sections: 0 } };

  // Body size: the size most characters are set in.
  const hist = new Map();
  for (const l of lines) { const k = Math.round(l.size * 2) / 2; hist.set(k, (hist.get(k) || 0) + l.text.length); }
  const bodySize = [...hist.entries()].sort((a, b) => b[1] - a[1])[0][0];

  // The name: the largest text near the top of the first page.
  const top = lines.filter((l) => l.page === 0).slice(0, 8);
  const nameLine = top.reduce((a, l) => (l.size > a.size + 0.5 && letters(l.cells[0].text).length >= 2 ? l : a), top[0]);
  const headings = findHeadings(lines, bodySize, nameLine, ocr);

  if (debug) debug.lines = lines.map((l) => ({ ...l, heading: headings.has(l) }));
  const ctx = { links, ocr, heads: [], glyphBullets: lines.filter((l) => bulletText(l) != null).length >= 2 };
  const headerLines = [];
  const sections = [];
  const seen = new Set();
  let current = null;
  for (const l of lines) {
    if (headings.has(l)) {
      seen.add(l.col);
      current = { title: l.text, lines: [], head: l };
      sections.push(current);
      continue;
    }
    // Text above the first heading of its column (or of the page, without
    // columns) belongs to the header: name, headline, contact details.
    const started = l.col === 1 || l.col === 2 ? seen.has(l.col) : seen.size > 0;
    if (!started || !current) headerLines.push(l);
    else current.lines.push(l);
  }

  const headerMeta = {};
  const header = parseHeader(headerLines, links, headerMeta);
  const secMeta = [];
  const doc = { header, sections: [] };
  for (const s of sections) {
    const named = sectionTypeOf(s.title);
    // ALL-CAPS titles read better in title case; OCR also mixes cases ("ProJects").
    const title = isUpper(s.title) || (ocr && /\p{Ll}\p{Lu}/u.test(s.title)) ? titleCase(s.title.replace(/:$/, '')) : s.title.replace(/:$/, '');
    if (named?.type === 'contact') {
      headerMeta.contactSection = { title, head: s.head, lines: s.lines };
      for (const l of s.lines) {
        for (const t of contactTokens(l)) {
          const c = toContact(t, l, links);
          if (!c) continue;
          header.contacts.push({ id: uid(), type: c.type || (looksLikePlace(c.value) ? 'location' : 'other'), value: c.value });
        }
      }
      continue;
    }
    if (!s.lines.length) continue;
    const type = named?.type || guessType(s.lines);
    const built = buildSection(type, title, s.lines, ctx);
    doc.sections.push(built);
    secMeta.push({ section: built, head: s.head, lines: s.lines });
  }
  if (!header.contacts.length) header.contacts.push({ id: uid(), type: 'email', value: '' });

  const template = guessTemplate({ fonts, rails: railed.rails, bodySize, heads: ctx.heads });
  const oneLine = ctx.heads.length >= 2 && ctx.heads.filter((n) => n <= 1).length / ctx.heads.length > 0.7;
  let style = null;
  try {
    style = readStyle({
      pages, lines, headings, headerLines, header: headerMeta, sections: secMeta, bodySize, ocr, raster, template, oneLine,
      serif: fonts.serif + fonts.sans ? fonts.serif >= fonts.sans : null, isBullet: (l) => bulletText(l) != null,
    });
  } catch (err) {
    if (debug) debug.styleError = err;
  }
  const entries = doc.sections.reduce((n, s) => n + (SECTION_TYPES[s.type].kind === 'entries' ? s.items.length : 0), 0);
  const bullets = doc.sections.reduce((n, s) => n + (s.items || []).reduce((m, i) => m + (i.bullets?.length || 0), 0), 0);
  return {
    doc,
    template,
    style,
    stats: { pages: pages.length, lines: lines.length, sections: doc.sections.length, entries, bullets, ocr, columns: lines.some((l) => l.col === 2) },
  };
}
