// Builder templates: turn the structured resume (header + ordered sections)
// into a complete LaTeX document. All templates are original and compile with
// pdfLaTeX on a standard TeX Live installation.

import { SECTION_TYPES, bulletText, bulletLink } from './sections.js';
import { FONTS } from './font-map.js';

// ---------- text helpers ----------

const TEX_ESCAPES = {
  '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', '$': '\\$', '#': '\\#',
  '_': '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
};

export function esc(s = '') {
  return String(s)
    .replace(/[\\&%$#_{}~^]/g, (c) => TEX_ESCAPES[c])
    .replace(/ /g, '~')
    .replace(/\r?\n/g, ' ');
}

export function escUrl(u = '') {
  return String(u).trim().replace(/\\/g, '/').replace(/([%#{}])/g, '\\$1');
}

export function normaliseUrl(u = '') {
  const v = String(u).trim();
  if (!v) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return v;
  return 'https://' + v;
}

// Escapes user text but keeps a little Markdown-style formatting:
// **bold**, *italic* and [text](url).
export function rich(s = '') {
  const re = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(s))) {
    out += esc(s.slice(last, m.index));
    if (m[1] !== undefined) out += `\\textbf{${rich(m[1])}}`;
    else if (m[2] !== undefined) out += `\\textit{${rich(m[2])}}`;
    else out += `\\href{${escUrl(normaliseUrl(m[4]))}}{${esc(m[3])}}`;
    last = re.lastIndex;
  }
  return out + esc(s.slice(last));
}

// Separator between inline items: a line may break after it, never before it.
const SEP = (mark) => mark ? `\\unskip\\nobreak\\hskip0.6em ${mark}\\hskip0.6em plus 0.2em\\relax ` : '\\hskip1.1em plus 0.3em\\relax ';

const has = (v) => v != null && String(v).trim() !== '';

// ---------- contacts ----------

const CONTACT_ICON = {
  email: '\\faEnvelope', phone: '\\faPhone', location: '\\faMapMarker*', website: '\\faGlobe',
  linkedin: '\\faLinkedin', github: '\\faGithub', other: '\\faInfoCircle',
};

function contactLink(c) {
  if (has(c.link)) return normaliseUrl(c.link);
  const v = String(c.value).trim();
  if (c.type === 'email') return `mailto:${v}`;
  if (c.type === 'phone') return `tel:${v.replace(/[^\d+]/g, '')}`;
  if (['website', 'linkedin', 'github'].includes(c.type)) return normaliseUrl(v);
  if (c.type === 'other' && /^(https?:\/\/|www\.)/i.test(v)) return normaliseUrl(v);
  return '';
}

function contactText(c) {
  let v = String(c.value).trim();
  if (['website', 'linkedin', 'github'].includes(c.type)) v = v.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  return esc(v);
}

function contactItems(header, { icons }) {
  return (header.contacts || [])
    .filter((c) => has(c.value))
    .map((c) => {
      const link = contactLink(c);
      const text = link ? `\\href{${escUrl(link)}}{${contactText(c)}}` : contactText(c);
      return `\\mbox{${icons ? `{\\small${CONTACT_ICON[c.type] || CONTACT_ICON.other}}\\,` : ''}${text}}`;
    });
}

// ---------- shared body ----------

function visibleSections(doc) {
  return doc.sections.filter((s) => !s.hidden && SECTION_TYPES[s.type]);
}

// Wraps already-escaped text in a link when the item has one.
const linked = (tex, url) => (has(url) && tex ? `\\href{${escUrl(normaliseUrl(url))}}{${tex}}` : tex);

// Rows that sit on two lines: the label, then the value under it.
const keyvalueTwo = (rows) => rows.map((r) => `${r.label ? `\\textbf{${r.label}}\\par\\nobreak\n` : ''}${r.value}\\par`).join('\n\\vspace{2pt}\n');

// Which layout entries take when they have none of their own.
export function defaultLayout(templateId, style) {
  if (templateId === 'original' && style) return style.entry?.layout === 'one' ? 'one' : style.entry?.layout === 'dateleft' ? 'dateleft' : 'two';
  return templateId === 'compact' ? 'one' : 'two';
}

function renderSection(t, s) {
  const kind = SECTION_TYPES[s.type].kind;
  let body = '';
  if (kind === 'text') {
    if (!has(s.text)) return '';
    body = t.text(s.text.split(/\n\s*\n/).map(rich).join('\n\n'));
  } else if (kind === 'entries') {
    const items = (s.items || []).filter((i) => has(i.title) || has(i.subtitle) || i.bullets?.some((b) => has(bulletText(b))));
    if (!items.length) return '';
    body = items.map((i) => {
      const bullets = (i.bullets || []).filter((b) => has(bulletText(b))).map((b) => linked(rich(bulletText(b)), bulletLink(b)));
      return t.entry({
        title: rich(i.title), subtitle: linked(rich(i.subtitle), i.subLink), date: rich(i.date),
        location: rich(i.location), link: has(i.link) ? escUrl(normaliseUrl(i.link)) : '',
        layout: i.layout === 'one' || i.layout === 'two' ? i.layout : null,
      }) + (bullets.length ? t.bullets(bullets) : '');
    }).join(t.entryGap ?? '\n');
  } else if (kind === 'keyvalue') {
    const rows = (s.items || []).filter((i) => has(i.label) || has(i.value));
    if (!rows.length) return '';
    // Runs of one-line rows keep the template's look; two-line rows stack.
    const runs = [];
    for (const r of rows) {
      const two = r.layout === 'two';
      if (!runs.length || runs.at(-1).two !== two) runs.push({ two, rows: [] });
      runs.at(-1).rows.push({ label: rich(r.label), value: linked(rich(r.value), r.link) });
    }
    body = runs.map((r) => (r.two ? (t.keyvalueTwo || keyvalueTwo)(r.rows) : t.keyvalue(r.rows))).join('\n');
  } else if (kind === 'list') {
    const items = (s.items || []).filter((i) => has(i.text)).map((i) => linked(rich(i.text), i.link));
    if (!items.length) return '';
    body = s.inline ? t.inlineList(items) : t.bullets(items);
  }
  return `% ---- ${s.title.replace(/\n/g, ' ')} ----\n${t.section(rich(s.title))}\n${t.wrapBody ? t.wrapBody(body) : body}\n`;
}

const COMMON_PACKAGES = String.raw`\usepackage[T1]{fontenc}
\usepackage[utf8]{inputenc}
\usepackage{xcolor}
\usepackage{enumitem}
\usepackage{titlesec}
\usepackage{tabularx}
\usepackage{fontawesome5}
\usepackage[hidelinks]{hyperref}
\urlstyle{same}
\input{glyphtounicode}
\pdfgentounicode=1
\pagestyle{empty}
\setlength{\parindent}{0pt}
\setlength{\tabcolsep}{0pt}
\newlist{cvitems}{itemize}{1}`;

function accentDef(hex) {
  return `\\definecolor{accent}{HTML}{${String(hex || '#000000').replace('#', '').toUpperCase()}}`;
}

// ---------- templates ----------

// An entry on one line: "Title, Subtitle | Location ........ Date".
const oneLine = (title, sub, loc, date) => `${[title, sub].filter(Boolean).join(', ')}${loc ? ` \\textbar{} ${loc}` : ''}${date ? `\\hfill{}${date}` : ''}\\par`;

const classic = {
  id: 'classic',
  name: 'Classic',
  description: 'Centred serif header, small-caps headings. Traditional and ATS-friendly.',
  defaultAccent: '#000000',
  preamble: (o) => String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[margin=0.65in,top=0.55in,bottom=0.55in]{geometry}
\usepackage{lmodern}
${COMMON_PACKAGES}
${accentDef(o.accent)}
\setlist[cvitems]{label=\textbullet, leftmargin=1.3em, topsep=2pt, itemsep=1pt, parsep=0pt, partopsep=0pt}
\titleformat{\section}{\large\scshape\raggedright\color{accent}}{}{0em}{}[\vspace{-3pt}\titlerule]
\titlespacing*{\section}{0pt}{9pt}{5pt}`,
  header: (h) => {
    const contacts = contactItems(h, { icons: false });
    return [
      '\\begin{center}',
      `  {\\Huge\\scshape ${esc(h.name) || 'Your Name'}}\\\\[5pt]`,
      has(h.headline) ? `  {\\normalsize ${rich(h.headline)}}\\\\[3pt]` : '',
      contacts.length ? `  \\small ${contacts.join(SEP('$\\cdot$'))}` : '',
      '\\end{center}',
      '\\vspace{-8pt}',
    ].filter(Boolean).join('\n');
  },
  section: (title) => `\\section*{${title}}`,
  entry: ({ title, subtitle, date, location, link, layout }) => {
    const t = `\\textbf{${title}}${link ? ` \\href{${link}}{\\footnotesize\\faExternalLink*}` : ''}`;
    if (layout === 'one') return oneLine(t, subtitle && `\\textit{${subtitle}}`, location && `\\textit{\\small ${location}}`, date);
    const rows = [`  ${t} & ${date} \\\\`];
    if (subtitle || location) rows.push(`  \\textit{${subtitle}} & \\textit{\\small ${location}} \\\\`);
    return `\\begin{tabularx}{\\linewidth}[t]{@{}X r@{}}\n${rows.join('\n')}\n\\end{tabularx}\\vspace{1pt}`;
  },
  bullets: (items) => `\\begin{cvitems}\n${items.map((i) => `  \\item ${i}`).join('\n')}\n\\end{cvitems}`,
  entryGap: '\n\\vspace{4pt}\n',
  keyvalue: (rows) => rows.map((r) => `\\textbf{${r.label}}${r.label ? ': ' : ''}${r.value}\\par`).join('\n\\vspace{1pt}\n'),
  inlineList: (items) => items.join(' \\enspace$\\cdot$\\enspace ') + '\\par',
  text: (t) => `${t}\\par`,
};

const modern = {
  id: 'modern',
  name: 'Modern',
  description: 'Clean sans-serif, coloured headings and contact icons.',
  defaultAccent: '#1F5F8B',
  preamble: (o) => String.raw`\documentclass[10pt,a4paper]{article}
\usepackage[margin=0.6in,top=0.5in,bottom=0.5in]{geometry}
\usepackage[default]{lato}
${COMMON_PACKAGES}
${accentDef(o.accent)}
\definecolor{muted}{HTML}{5A6270}
\setlist[cvitems]{label={\color{accent}\textbullet}, leftmargin=1.2em, topsep=2pt, itemsep=1.5pt, parsep=0pt, partopsep=0pt}
\titleformat{\section}{\color{accent}\bfseries\large}{}{0em}{\MakeUppercase}[{\color{accent!30}\vspace{-4pt}\titlerule[0.8pt]}]
\titlespacing*{\section}{0pt}{11pt}{6pt}`,
  header: (h) => {
    const contacts = contactItems(h, { icons: true });
    return [
      `{\\fontsize{26}{30}\\selectfont\\bfseries\\color{accent} ${esc(h.name) || 'Your Name'}}\\par`,
      has(h.headline) ? `\\vspace{3pt}{\\large\\color{muted} ${rich(h.headline)}}\\par` : '',
      contacts.length ? `\\vspace{7pt}{\\raggedright\\small ${contacts.join(SEP(''))}\\par}` : '',
      '\\vspace{2pt}',
    ].filter(Boolean).join('\n');
  },
  section: (title) => `\\section*{${title}}`,
  entry: ({ title, subtitle, date, location, link, layout }) => {
    const t = `{\\large\\bfseries ${title}}${link ? ` \\href{${link}}{\\textcolor{accent}{\\small\\faExternalLink*}}` : ''}`;
    if (layout === 'one') return oneLine(t, subtitle && `\\textcolor{muted}{${subtitle}}`, location && `\\textcolor{muted}{\\small ${location}}`, date && `\\textcolor{accent}{\\small\\bfseries ${date}}`);
    const rows = [`  ${t} & \\textcolor{accent}{\\small\\bfseries ${date}} \\\\`];
    if (subtitle || location) rows.push(`  \\textcolor{muted}{${subtitle}} & \\textcolor{muted}{\\small ${location}} \\\\`);
    return `\\begin{tabularx}{\\linewidth}[t]{@{}X r@{}}\n${rows.join('\n')}\n\\end{tabularx}`;
  },
  bullets: (items) => `\\begin{cvitems}\n${items.map((i) => `  \\item ${i}`).join('\n')}\n\\end{cvitems}`,
  entryGap: '\n\\vspace{6pt}\n',
  keyvalue: (rows) => `\\begin{tabularx}{\\linewidth}[t]{@{}p{3.2cm}X@{}}\n${rows.map((r) => `  \\textbf{${r.label}} & ${r.value} \\\\[2pt]`).join('\n')}\n\\end{tabularx}`,
  inlineList: (items) => items.join('\\hspace{0.5em}{\\color{accent}\\textbullet}\\hspace{0.5em}') + '\\par',
  text: (t) => `${t}\\par`,
};

const compact = {
  id: 'compact',
  name: 'Compact',
  description: 'Dense one-line entries and tight margins. Fits more on one page.',
  defaultAccent: '#222222',
  preamble: (o) => String.raw`\documentclass[10pt,letterpaper]{article}
\usepackage[margin=0.5in]{geometry}
\usepackage{helvet}
\renewcommand{\familydefault}{\sfdefault}
${COMMON_PACKAGES}
${accentDef(o.accent)}
\setlist[cvitems]{label=--, leftmargin=1.1em, topsep=1pt, itemsep=0pt, parsep=0pt, partopsep=0pt}
\titleformat{\section}{\color{accent}\bfseries\small}{}{0em}{\MakeUppercase}[\vspace{1.5pt}\titlerule]
\titlespacing*{\section}{0pt}{7pt}{3pt}`,
  header: (h) => {
    const contacts = contactItems(h, { icons: false });
    const left = `{\\LARGE\\bfseries ${esc(h.name) || 'Your Name'}}${has(h.headline) ? `\\\\[2pt]{\\small ${rich(h.headline)}}` : ''}`;
    const right = contacts.length ? `{\\raggedright\\small ${contacts.join(SEP('\\textbar'))}}` : '';
    return `\\begin{tabularx}{\\linewidth}[t]{@{}X@{}}\n  ${left} \\\\[3pt]\n  ${right}\n\\end{tabularx}\\vspace{-2pt}`;
  },
  section: (title) => `\\section*{${title}}`,
  entry: ({ title, subtitle, date, location, link, layout }) => {
    if (layout === 'two') {
      const rows = [`  \\textbf{${title}}${link ? ` \\href{${link}}{\\scriptsize\\faExternalLink*}` : ''} & {\\small ${date}} \\\\`];
      if (subtitle || location) rows.push(`  ${subtitle} & \\textit{\\small ${location}} \\\\`);
      return `\\begin{tabularx}{\\linewidth}[t]{@{}X r@{}}\n${rows.join('\n')}\n\\end{tabularx}`;
    }
    const parts = [`\\textbf{${title}}`];
    if (subtitle) parts.push(subtitle);
    let left = parts.join(', ');
    if (location) left += ` \\textbar{} \\textit{${location}}`;
    if (link) left += ` \\href{${link}}{\\scriptsize\\faExternalLink*}`;
    return `${left}\\hfill{\\small ${date}}\\par`;
  },
  bullets: (items) => `\\begin{cvitems}\n${items.map((i) => `  \\item ${i}`).join('\n')}\n\\end{cvitems}`,
  entryGap: '\n\\vspace{2pt}\n',
  keyvalue: (rows) => rows.map((r) => `\\textbf{${r.label}}${r.label ? ': ' : ''}${r.value}\\par`).join('\n'),
  inlineList: (items) => items.join(', ') + '\\par',
  text: (t) => `${t}\\par`,
};

const elegant = {
  id: 'elegant',
  name: 'Elegant',
  description: 'Serif with section titles in a left rail. Calm and editorial.',
  defaultAccent: '#8A3B2E',
  preamble: (o) => String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[left=4.3cm,right=1.7cm,top=1.6cm,bottom=1.6cm]{geometry}
\usepackage{XCharter}
${COMMON_PACKAGES}
${accentDef(o.accent)}
\definecolor{muted}{HTML}{6B6B6B}
\setlist[cvitems]{label={\color{accent}\textbullet}, leftmargin=1.1em, topsep=2pt, itemsep=1pt, parsep=0pt, partopsep=0pt}
\titleformat{\section}[leftmargin]{\normalfont\scshape\color{accent}\filleft}{}{0pt}{}
\titlespacing*{\section}{2.9cm}{10pt}{0.45cm}
\newlength{\railwidth}\setlength{\railwidth}{3.35cm}`,
  header: (h) => {
    const contacts = contactItems(h, { icons: true });
    return [
      '\\hspace*{-\\railwidth}\\begin{minipage}{\\dimexpr\\linewidth+\\railwidth\\relax}',
      `  {\\fontsize{24}{28}\\selectfont\\color{accent} ${esc(h.name) || 'Your Name'}}\\par`,
      has(h.headline) ? `  \\vspace{2pt}{\\large\\itshape\\color{muted} ${rich(h.headline)}}\\par` : '',
      '  \\vspace{6pt}{\\color{accent!40}\\rule{\\linewidth}{0.6pt}}\\par\\vspace{4pt}',
      contacts.length ? `  {\\raggedright\\small ${contacts.join(SEP(''))}\\par}` : '',
      '\\end{minipage}',
      '\\vspace{4pt}',
    ].filter(Boolean).join('\n');
  },
  section: (title) => `\\section*{${title}}`,
  entry: ({ title, subtitle, date, location, link, layout }) => {
    const t = `\\textbf{${title}}${link ? ` \\href{${link}}{\\footnotesize\\color{accent}\\faExternalLink*}` : ''}`;
    if (layout === 'one') return oneLine(t, subtitle && `\\textit{${subtitle}}`, location && `{\\small\\color{muted} ${location}}`, date && `{\\small\\color{muted} ${date}}`);
    const rows = [`  ${t} & {\\small\\color{muted} ${date}} \\\\`];
    if (subtitle || location) rows.push(`  \\textit{${subtitle}} & {\\small\\color{muted} ${location}} \\\\`);
    return `\\begin{tabularx}{\\linewidth}[t]{@{}X r@{}}\n${rows.join('\n')}\n\\end{tabularx}`;
  },
  bullets: (items) => `\\begin{cvitems}\n${items.map((i) => `  \\item ${i}`).join('\n')}\n\\end{cvitems}`,
  entryGap: '\n\\vspace{5pt}\n',
  keyvalue: (rows) => `\\begin{tabularx}{\\linewidth}[t]{@{}p{2.8cm}X@{}}\n${rows.map((r) => `  \\textit{${r.label}} & ${r.value} \\\\[2pt]`).join('\n')}\n\\end{tabularx}`,
  inlineList: (items) => items.join(' \\enspace{\\color{accent}$\\cdot$}\\enspace ') + '\\par',
  text: (t) => `${t}\\par`,
};

export const TEMPLATES = { classic, modern, compact, elegant };

// ---------- Original: the look of an uploaded résumé ----------
//
// Built from the measurements style-reader.js takes of an uploaded PDF or
// picture (style.*, all lengths in points): page, margins, fonts, sizes,
// colours, heading rules and bars, spacing, bullets and columns. Distances
// are set from baseline to baseline, so lines land where they were.

export const ORIGINAL = {
  id: 'original',
  name: 'Original',
  description: 'The layout of the résumé you uploaded: its fonts, sizes, colours, spacing and columns.',
};

const BULLET_TEX = {
  '•': '\\textbullet', '●': '\\textbullet', '◦': '$\\circ$', '○': '$\\circ$', '▪': '{\\tiny$\\blacksquare$}', '■': '{\\scriptsize$\\blacksquare$}',
  '▫': '{\\tiny$\\square$}', '□': '$\\square$', '–': '\\textendash', '—': '\\textemdash', '-': '-', '➢': '\\ding{226}', '➤': '$\\blacktriangleright$',
  '►': '$\\blacktriangleright$', '▶': '$\\blacktriangleright$', '▸': '$\\blacktriangleright$', '‣': '$\\blacktriangleright$', '✓': '\\checkmark',
  '✔': '\\checkmark', '→': '$\\rightarrow$', '»': '\\guillemotright', '◆': '$\\blacklozenge$', '♦': '$\\blacklozenge$', '◇': '$\\lozenge$',
  '∗': '$\\ast$', '*': '$\\ast$', '·': '$\\cdot$', '∙': '$\\cdot$', '⋅': '$\\cdot$', '«': '\\guillemotleft', '©': '\\textcopyright', '°': '\\textdegree',
};
const SEP_TEX = {
  '|': '\\textbar', '·': '$\\cdot$', '•': '\\textbullet', '⋄': '$\\diamond$', '◇': '$\\diamond$', '♦': '$\\blacklozenge$', '◆': '$\\blacklozenge$',
  '∙': '$\\cdot$', '⋅': '$\\cdot$', '‖': '$\\|$', '/': '/', '–': '\\textendash', '—': '\\textemdash',
};

const ptx = (v) => `${(Math.round((+v || 0) * 100) / 100)}pt`;
const hexDist = (a, b) => {
  const p = (h) => [1, 3, 5].map((i) => parseInt(String(h).slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]);
};

function originalTemplate(st, accentHex) {
  const body = st.font.size;
  const lead = st.font.lead;
  const ownAccent = st.accent && st.accent !== '#000000' ? st.accent : null;
  const defs = [];
  const named = new Map();
  // Elements in the original's accent colour follow the chosen accent. A
  // black-and-white original lets the accent recolour its name and headings.
  const colour = (hex, { accentable = false } = {}) => {
    if (!hex || !/^#[0-9A-F]{6}$/i.test(hex)) return accentable && !ownAccent ? 'accent' : null;
    if (ownAccent ? hexDist(hex, ownAccent) < 48 : accentable && hex === '#000000') return 'accent';
    if (st.colour.text ? hexDist(hex, st.colour.text) < 30 : hex === '#000000') return null;
    if (!named.has(hex)) {
      const n = `oc${named.size + 1}`;
      named.set(hex, n);
      defs.push(`\\definecolor{${n}}{HTML}{${hex.slice(1)}}`);
    }
    return named.get(hex);
  };
  const c = {
    name: colour(st.name.colour, { accentable: true }),
    headline: colour(st.headline?.colour),
    contacts: colour(st.contacts?.colour),
    heading: colour(st.heading.colour, { accentable: true }),
    rule: st.heading.rule ? colour(st.heading.rule.colour, { accentable: true }) : null,
    hfill: st.heading.fill ? colour(st.heading.fill.colour) || 'black' : null,
    title: colour(st.entry.title.colour),
    sub: colour(st.entry.sub.colour),
    date: colour(st.entry.date.colour),
    loc: colour(st.entry.loc?.colour ?? st.entry.date.colour),
    bullet: colour(st.bullet.colour),
    headerFill: st.header.fill ? colour(st.header.fill.colour) || 'black' : null,
    sideFill: st.columns?.fill ? colour(st.columns.fill.colour) : null,
  };
  // Font switches end with {} so the text after them is not read as part
  // of a command name (\\bfseries{}Senior, not \\bfseriesSenior).
  const fmt = (s, col, family) => {
    const f = [
      family === 'sf' ? '\\sffamily' : family === 'rm' ? '\\rmfamily' : '',
      s.size && Math.abs(s.size - body) > 0.25 ? `\\fontsize{${ptx(s.size)}}{${ptx(s.size * 1.2)}}\\selectfont` : '',
      s.bold ? '\\bfseries' : '', s.italic ? '\\itshape' : '', s.sc ? '\\scshape' : '',
      col ? `\\color{${col}}` : '',
    ].join('');
    return f ? `${f}{}` : '';
  };
  const styled = (text, s, col, family) => {
    if (!text) return '';
    const f = fmt(s, col, family);
    const t = s.caps ? `\\MakeUppercase{${text}}` : text;
    // \\leavevmode first: a colour set before a table cell's paragraph starts
    // would push that row down by a line.
    return f ? `{\\leavevmode${f}${t}}` : t;
  };
  const alignCmd = (a) => (a === 'center' ? '\\centering' : a === 'right' ? '\\raggedleft' : '\\raggedright');
  const H = st.heading;
  const rail = H.rail;
  const cols = st.columns;
  const geometry = rail
    ? { l: rail.bodyX, r: st.margin.r }
    : { l: st.margin.l, r: st.margin.r };
  const railOffset = rail ? rail.bodyX - st.margin.l : 0;

  // Heading macro: \cvsection{baseline distance from the line above}{title}
  const hs = H.size;
  const hfmt = fmt({ ...H, caps: false }, c.heading, H.family);
  const hcaps = (x) => (H.caps ? `\\MakeUppercase{${x}}` : x);
  const afterGap = ptx(H.after - lead);
  let cvsection;
  if (rail) {
    cvsection = String.raw`\titleformat{\section}[leftmargin]{\normalfont${hfmt}${rail.align === 'right' ? '\\filleft' : '\\filright'}}{}{0pt}{${H.caps ? '\\MakeUppercase' : ''}}
\titlespacing*{\section}{${ptx(rail.width)}}{${ptx(Math.max(0, H.before - lead))}}{${ptx(rail.gap)}}
\newcommand{\cvsection}[2]{\section*{#2}}`;
  } else if (H.fill) {
    const f = H.fill;
    const pad = Math.max(1, (f.padT + f.padB) / 2);
    cvsection = String.raw`\newcommand{\cvsection}[2]{\par\vspace{\dimexpr#1-${ptx(lead + pad)}\relax}{\setlength{\fboxsep}{${ptx(pad)}}\noindent\colorbox{${c.hfill}}{\makebox[\dimexpr\linewidth-2\fboxsep\relax][${H.align === 'center' ? 'c' : H.align === 'right' ? 'r' : 'l'}]{\hspace*{${ptx(Math.max(0, f.padX - pad))}}${hfmt}${hcaps('#2')}\rule[-${ptx(hs * 0.3)}]{0pt}{0pt}}}\par}\nobreak\vspace{${ptx(H.after - lead - pad)}}}`;
  } else {
    const r = H.rule;
    // Font and colour switch inside the paragraph (a colour set between
    // paragraphs would add an item to the page), then the line spacing again.
    const line = String.raw`\begingroup\lineskiplimit=-\maxdimen${alignCmd(H.align)}\leavevmode${hfmt}\fontsize{${ptx(hs)}}{#1}\selectfont`;
    const dp = hs * 0.3;
    if (!r) {
      cvsection = String.raw`\newcommand{\cvsection}[2]{\par${line} ${hcaps('#2')}\par\endgroup\nobreak\vspace{${afterGap}}}`;
    } else if (r.pos === 'above') {
      const up = -r.gap; // the rule is this far above the heading's baseline
      cvsection = String.raw`\newcommand{\cvsection}[2]{\par\ifdim\prevdepth>0pt\vskip-\prevdepth\fi\vspace{\dimexpr#1-${ptx(up + r.w / 2)}\relax}{\color{${c.rule || 'black'}}\hrule height ${ptx(r.w)}}\prevdepth=0pt
  \begingroup\lineskiplimit=-\maxdimen${alignCmd(H.align)}\leavevmode${hfmt}\fontsize{${ptx(hs)}}{${ptx(Math.max(1, up - r.w / 2))}}\selectfont ${hcaps('#2')}\par\endgroup\nobreak\vspace{${afterGap}}}`;
    } else if (r.extent === 'inline') {
      const cy = -r.gap; // height of the rule's centre above the baseline
      cvsection = String.raw`\newcommand{\cvsection}[2]{\par${line} ${hcaps('#2')}\hspace{0.5em}{\color{${c.rule || 'black'}}\leaders\hrule height ${ptx(cy + r.w / 2)} depth ${ptx(-(cy - r.w / 2))}\hfill}\par\endgroup\nobreak\vspace{${afterGap}}}`;
    } else {
      const ruleBox = r.extent === 'text'
        ? (H.align === 'center' ? String.raw`\moveright\dimexpr(\linewidth-\wd0)/2\relax\vbox{\hrule width\wd0 height ${ptx(r.w)}}` : String.raw`\hrule width\wd0 height ${ptx(r.w)}`)
        : String.raw`\hrule height ${ptx(r.w)}`;
      cvsection = String.raw`\newcommand{\cvsection}[2]{\par${line}\setbox0=\hbox{${hcaps('#2')}}\leavevmode\usebox0\rule[-${ptx(dp)}]{0pt}{0pt}\par\endgroup
  \nointerlineskip\vspace{${ptx(r.gap - r.w / 2 - dp)}}{\color{${c.rule || 'black'}}${ruleBox}}\prevdepth=0pt\nobreak\vspace{${ptx(H.after - r.gap - r.w / 2 - lead)}}}`;
    }
  }

  const b = st.bullet;
  const label = BULLET_TEX[b.glyph] || esc(b.glyph || '•');
  const labelSep = Math.max(1, Math.min(b.indent - b.labelIndent - 2, body * 0.45));
  const labelWidth = Math.max(0, b.indent - b.labelIndent - labelSep);
  const E = st.entry;
  const K = st.keyvalue;
  const N = st.name;
  const C = st.contacts;
  const HL = st.headline;
  let firstHeading = true;
  // A table hangs from its first row, so TeX would measure the next line from
  // there. Measure from its last row instead (whose depth is the strut's).
  const endTable = `\\par\\prevdepth=${ptx(lead * 0.3)}\\relax`;

  const t = {
    id: 'original',
    name: 'Original',
    defaultAccent: ownAccent || '#000000',
    columns: cols,
    preamble: (o) => {
      const fills = [];
      if (st.header.fill) {
        const f = st.header.fill;
        fills.push(String.raw`\AddToShipoutPictureBG*{\AtPageUpperLeft{\put(${(f.x0).toFixed(1)},${(-f.y1).toFixed(1)}){\color{${c.headerFill}}\rule{${ptx(f.x1 - f.x0)}}{${ptx(f.y1 - f.y0)}}}}}`);
      }
      if (cols?.fill && c.sideFill) {
        fills.push(String.raw`\AddToShipoutPictureBG{\AtPageLowerLeft{\put(${cols.fill.x0.toFixed(1)},0){\color{${c.sideFill}}\rule{${ptx(cols.fill.x1 - cols.fill.x0)}}{\paperheight}}}}`);
      }
      return String.raw`\documentclass{article}
\usepackage[paperwidth=${ptx(st.paper.w)},paperheight=${ptx(st.paper.h)},left=${ptx(geometry.l)},right=${ptx(geometry.r)},top=${ptx(st.margin.t)},bottom=${ptx(st.margin.b)}]{geometry}
${(FONTS[st.font.family] || FONTS.lmodern).tex}
${COMMON_PACKAGES}
\usepackage{amssymb}
\usepackage{pifont}
${cols ? '\\usepackage{paracol}' : ''}
${fills.length ? '\\usepackage{eso-pic}' : ''}
${accentDef(o.accent)}
${defs.join('\n')}
${st.colour.text ? `\\definecolor{bodytext}{HTML}{${st.colour.text.slice(1)}}` : ''}
\renewcommand{\normalsize}{\fontsize{${ptx(body)}}{${ptx(lead)}}\selectfont}
\setlength{\topskip}{0pt}
\setlength{\parskip}{0pt}
\raggedbottom
\setlist[cvitems]{label={${c.bullet ? `\\color{${c.bullet}}` : ''}${label}}, align=left, leftmargin=${ptx(b.indent)}, labelindent=${ptx(b.labelIndent)}, labelwidth=${ptx(labelWidth)}, labelsep=${ptx(labelSep)}, topsep=0pt, itemsep=${ptx(b.item)}, parsep=0pt, partopsep=0pt}
${cvsection}
${H.indent && !rail ? String.raw`\newenvironment{cvbody}{\begin{list}{}{\setlength{\leftmargin}{${ptx(H.indent)}}\setlength{\topsep}{0pt}\setlength{\partopsep}{0pt}\setlength{\parsep}{0pt}\setlength{\itemsep}{0pt}\setlength{\labelwidth}{0pt}\setlength{\labelsep}{0pt}}\item\relax}{\end{list}}` : ''}
${fills.join('\n')}`.replace(/\n{3,}/g, '\n\n');
    },
    begin: () => `\\normalsize${st.colour.text ? '\\color{bodytext}' : ''}`,
    // Contact details set as a section of their own (in a sidebar).
    contactSection: (h) => {
      if (C?.layout !== 'section') return '';
      const items = contactItems(h, { icons: C.icons });
      if (!items.length) return '';
      const cfmt = fmt({ ...C, bold: false, italic: false, sc: false }, c.contacts);
      return `% ---- ${C.title} ----\n${t.section(esc(C.title))}\n{\\raggedright\\leavevmode${cfmt}${C.between ? `\\fontsize{${ptx(C.size)}}{${ptx(C.between)}}\\selectfont` : ''}${items.join('\\\\\n')}\\par}\n`;
    },
    header: (h) => {
      if (C?.layout === 'section') h = { ...h, contacts: [] };
      const name = styled(esc(h.name) || 'Your Name', N, c.name, N.family);
      const headline = has(h.headline) && HL ? styled(rich(h.headline), { ...HL, size: HL.size }, c.headline) : (has(h.headline) ? rich(h.headline) : '');
      const items = C ? contactItems(h, { icons: C.icons }) : contactItems(h, { icons: false });
      const sep = C?.sep ? SEP(SEP_TEX[C.sep] || esc(C.sep)) : SEP('');
      // Contacts keep their original line breaks; added ones join the last line.
      const groups = [];
      const breaks = C?.breaks?.length ? C.breaks : [items.length];
      let i = 0;
      breaks.forEach((n, k) => { const end = k === breaks.length - 1 ? items.length : i + n; if (i < end) groups.push(items.slice(i, end)); i = end; });
      const cfmt = C ? fmt({ ...C, bold: false, italic: false, sc: false }, c.contacts) : '\\small';
      const contactLines = groups.map((g) => g.join(sep)).join('\\\\\n  ');
      const cBetween = C?.between || (C ? C.size * 1.25 : 12);
      if (C?.layout === 'side') {
        return [
          '\\noindent\\begin{minipage}[t]{0.6\\linewidth}\\raggedright',
          `  {\\fontsize{${ptx(N.size)}}{${ptx(N.size * 1.15)}}\\selectfont\\leavevmode${name}\\par}`,
          headline ? `  {\\fontsize{${ptx(HL?.size || body)}}{${ptx(HL?.d || N.size)}}\\selectfont\\lineskiplimit=-\\maxdimen\\leavevmode ${headline}\\par}` : '',
          '\\end{minipage}\\hfill\\begin{minipage}[t]{0.38\\linewidth}\\raggedleft',
          contactLines ? `  {\\leavevmode${cfmt}\\fontsize{${ptx(C.size)}}{${ptx(cBetween)}}\\selectfont ${contactLines}\\par}` : '',
          '\\end{minipage}\\par',
        ].filter(Boolean).join('\n');
      }
      const al = alignCmd(N.align);
      if (C?.layout === 'headline') {
        return [
          `{${al}\\fontsize{${ptx(N.size)}}{${ptx(N.size * 1.15)}}\\selectfont\\leavevmode${name}\\par}`,
          `{\\raggedright\\fontsize{${ptx(HL?.size || body)}}{${ptx(HL?.d || body * 1.6)}}\\selectfont\\lineskiplimit=-\\maxdimen\\leavevmode ${headline}\\hfill{${cfmt}${contactLines.replace(/\\\\\n\s*/g, sep)}}\\par}`,
        ].join('\n');
      }
      const lines = [
        `{${al}\\fontsize{${ptx(N.size)}}{${ptx(N.size * 1.15)}}\\selectfont\\leavevmode${name}\\par}`,
        headline ? `{${alignCmd(HL?.align || N.align)}\\fontsize{${ptx(HL?.size || body)}}{${ptx(HL?.d || body * 1.6)}}\\selectfont\\lineskiplimit=-\\maxdimen\\leavevmode ${headline}\\par}` : '',
        contactLines ? `{${alignCmd(C?.align || N.align)}${C && C.d > cBetween + 0.5 ? `\\vspace{${ptx(C.d - cBetween)}}` : ''}\\leavevmode${cfmt}\\fontsize{${ptx(C?.size || body)}}{${ptx(C?.d && C.d <= cBetween + 0.5 ? C.d : cBetween)}}\\selectfont\\lineskiplimit=-\\maxdimen ${contactLines}\\par}` : '',
      ].filter(Boolean);
      const block = lines.join('\n');
      return rail ? `\\hspace*{-${ptx(railOffset)}}\\begin{minipage}{\\dimexpr\\linewidth+${ptx(railOffset)}\\relax}\n${block}\n\\end{minipage}\\par` : block;
    },
    resetFirst: () => { firstHeading = true; },
    section: (title) => {
      const before = firstHeading ? st.header.after : H.before;
      const extra = firstHeading && rail ? `\\vspace{${ptx(Math.max(0, st.header.after - lead))}}\n` : '';
      firstHeading = false;
      return `${extra}\\cvsection{${ptx(before)}}{${title}}`;
    },
    entry: ({ title, subtitle, date, location, link, layout }) => {
      const lay = layout || E.layout;
      const T = styled(title, E.title, c.title);
      const tl = link && T ? `\\href{${link}}{${T}}` : T;
      const S = styled(subtitle, E.sub, c.sub);
      const D = styled(date, E.date, c.date);
      const L = styled(location, E.loc || E.date, c.loc);
      if (lay === 'one') {
        let left = [tl, S].filter(Boolean).join(', ');
        if (L) left += ` \\textbar{} ${L}`;
        return `${left}${D ? `\\hfill${D}` : ''}\\par`;
      }
      if (lay === 'dateleft') {
        const w = E.dateWidth || 60;
        const rows = [`  ${D} & ${[tl, S].filter(Boolean).join(', ')}${L ? `\\hfill${L}` : ''} \\\\`];
        return `\\begin{tabularx}{\\linewidth}[t]{@{}p{${ptx(w)}}X@{}}\n${rows.join('\n')}\n\\end{tabularx}${endTable}`;
      }
      const rows = [`  ${tl} & ${D} \\\\${S || L ? (E.twoGap ? `[${ptx(E.twoGap)}]` : '') : ''}`];
      if (S || L) rows.push(`  ${S} & ${L} \\\\`);
      return `\\begin{tabularx}{\\linewidth}[t]{@{}X r@{}}\n${rows.join('\n')}\n\\end{tabularx}${endTable}`;
    },
    bullets: (items) => `${b.top ? `\\vspace{${ptx(b.top)}}` : ''}\\begin{cvitems}\n${items.map((i) => `  \\item ${i}`).join('\n')}\n\\end{cvitems}`,
    entryGap: `\n\\vspace{${ptx(E.gap)}}\n`,
    keyvalue: (rows) => {
      const lbl = (l) => (l ? `${K.labelBold ? `\\textbf{${l}}` : K.labelItalic ? `\\textit{${l}}` : l}${K.colon ? ':' : ''}` : '');
      if (K.layout === 'table' && K.labelWidth) {
        return `\\begin{tabularx}{\\linewidth}[t]{@{}p{${ptx(K.labelWidth)}}X@{}}\n${rows.map((r) => `  ${lbl(r.label)} & ${r.value} \\\\`).join('\n')}\n\\end{tabularx}${endTable}`;
      }
      return rows.map((r) => `${lbl(r.label)}${r.label ? ' ' : ''}${r.value}\\par`).join('\n');
    },
    keyvalueTwo: (rows) => {
      const lbl = (l) => (K.labelBold ? `\\textbf{${l}}` : K.labelItalic ? `\\textit{${l}}` : l);
      return rows.map((r) => `${r.label ? `${lbl(r.label)}\\par\\nobreak\n` : ''}${r.value}\\par`).join('\n');
    },
    inlineList: (items) => {
      const sep = st.list?.sep;
      return items.join(!sep || sep === ',' ? ', ' : ` ${SEP_TEX[sep] || esc(sep)} `) + '\\par';
    },
    text: (x) => `${x}\\par`,
    wrapBody: H.indent && !rail ? (x) => `\\begin{cvbody}\n${x}\n\\end{cvbody}` : null,
  };
  return t;
}

function renderOriginal(doc, style, accent) {
  const t = originalTemplate(style, accent);
  const opts = { accent: accent || t.defaultAccent };
  const secs = visibleSections(doc);
  const run = (list, lead = null) => { t.resetFirst(); return [lead?.(), ...list.map((s) => renderSection(t, s))].filter(Boolean).join('\n'); };
  let body;
  if (t.columns) {
    const side = secs.filter((s) => s.side);
    const main = secs.filter((s) => !s.side);
    const [left, right] = t.columns.side === 'left' ? [side, main] : [main, side];
    const contact = () => t.contactSection(doc.header);
    body = String.raw`\columnratio{${t.columns.side === 'left' ? t.columns.ratio : Math.round((1 - t.columns.ratio) * 100) / 100}}
\setlength{\columnsep}{${ptx(t.columns.gap)}}
\begin{paracol}{2}
${t.columns.side === 'left' ? run(left, contact) : run(left)}
\switchcolumn
${t.columns.side === 'left' ? run(right) : run(right, contact)}
\end{paracol}`;
  } else {
    body = run(secs);
  }
  return `% Generated by Resume Studio · template: Original (copied from your upload)
${t.preamble(opts)}

\\begin{document}
${t.begin()}
${t.header(doc.header)}

${body}
\\end{document}
`;
}

export function renderTemplate(doc, templateId = 'classic', options = {}) {
  if (templateId === 'original' && options.style) return renderOriginal(doc, options.style, options.accent);
  const t = TEMPLATES[templateId] || classic;
  const opts = { accent: options.accent || t.defaultAccent };
  const body = visibleSections(doc).map((s) => renderSection(t, s)).filter(Boolean).join('\n');
  return `% Generated by Resume Studio · template: ${t.name}
${t.preamble(opts)}

\\begin{document}

${t.header(doc.header)}

${body}
\\end{document}
`;
}
