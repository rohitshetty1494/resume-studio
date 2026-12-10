// Builder templates: turn the structured resume (header + ordered sections)
// into a complete LaTeX document. All templates are original and compile with
// pdfLaTeX on a standard TeX Live installation.

import { SECTION_TYPES } from './sections.js';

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

function renderSection(t, s) {
  const kind = SECTION_TYPES[s.type].kind;
  let body = '';
  if (kind === 'text') {
    if (!has(s.text)) return '';
    body = t.text(s.text.split(/\n\s*\n/).map(rich).join('\n\n'));
  } else if (kind === 'entries') {
    const items = (s.items || []).filter((i) => has(i.title) || has(i.subtitle) || i.bullets?.some(has));
    if (!items.length) return '';
    body = items.map((i) => {
      const bullets = (i.bullets || []).filter(has).map(rich);
      return t.entry({
        title: rich(i.title), subtitle: rich(i.subtitle), date: rich(i.date),
        location: rich(i.location), link: has(i.link) ? escUrl(normaliseUrl(i.link)) : '',
      }) + (bullets.length ? t.bullets(bullets) : '');
    }).join(t.entryGap ?? '\n');
  } else if (kind === 'keyvalue') {
    const rows = (s.items || []).filter((i) => has(i.label) || has(i.value));
    if (!rows.length) return '';
    body = t.keyvalue(rows.map((r) => ({ label: rich(r.label), value: rich(r.value) })));
  } else if (kind === 'list') {
    const items = (s.items || []).filter((i) => has(i.text)).map((i) => rich(i.text));
    if (!items.length) return '';
    body = s.inline ? t.inlineList(items) : t.bullets(items);
  }
  return `% ---- ${s.title.replace(/\n/g, ' ')} ----\n${t.section(rich(s.title))}\n${body}\n`;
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
  entry: ({ title, subtitle, date, location, link }) => {
    const t = `\\textbf{${title}}${link ? ` \\href{${link}}{\\footnotesize\\faExternalLink*}` : ''}`;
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
  entry: ({ title, subtitle, date, location, link }) => {
    const t = `{\\large\\bfseries ${title}}${link ? ` \\href{${link}}{\\textcolor{accent}{\\small\\faExternalLink*}}` : ''}`;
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
  entry: ({ title, subtitle, date, location, link }) => {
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
  entry: ({ title, subtitle, date, location, link }) => {
    const t = `\\textbf{${title}}${link ? ` \\href{${link}}{\\footnotesize\\color{accent}\\faExternalLink*}` : ''}`;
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

export function renderTemplate(doc, templateId = 'classic', options = {}) {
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
