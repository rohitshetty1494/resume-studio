// Importing existing LaTeX resumes.
//
// Fidelity rule: an imported document is never rewritten. It is only cut into
// pieces (preamble, header, one piece per section, tail) at positions chosen in
// the source, and joining the pieces in their original order gives back the
// source byte for byte. Edits and reorders change pieces; nothing else moves.

import { uid } from './sections.js';

// ---------- comment masking ----------

// Returns a copy of src with every comment replaced by spaces (newlines kept),
// so searches on the mask never match commented-out code and indices line up.
export function maskComments(src) {
  const out = src.split('');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === '%') {
      while (i < src.length && src[i] !== '\n') out[i++] = ' ';
    }
  }
  return out.join('');
}

// ---------- multi-file projects ----------

const TEXT_EXT = /\.(tex|cls|sty|bib|bst|txt|cfg|def|clo|ltx|bbx|cbx|lbx|dtx|ins|latexmkrc)$/i;
export const isTextPath = (p) => TEXT_EXT.test(p) || !/\.[a-z0-9]+$/i.test(p.split('/').pop());

const dirname = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');

function normPath(p) {
  const parts = [];
  for (const seg of p.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop(); else parts.push(seg);
  }
  return parts.join('/');
}

// Drops a single top-level folder shared by every file (as in many zip exports).
export function stripCommonRoot(files) {
  for (;;) {
    const firsts = new Set(files.map((f) => (f.path.includes('/') ? f.path.split('/')[0] : '')));
    if (firsts.size !== 1 || firsts.has('')) return files;
    const root = [...firsts][0] + '/';
    files = files.map((f) => ({ ...f, path: f.path.slice(root.length) }));
  }
}

export function findMainFile(files) {
  const tex = files.filter((f) => /\.tex$/i.test(f.path) && typeof f.text === 'string');
  const withClass = tex.filter((f) => /\\documentclass/.test(maskComments(f.text)) && /\\begin\s*\{document\}/.test(maskComments(f.text)));
  const pool = withClass.length ? withClass : tex;
  const preferred = ['main.tex', 'resume.tex', 'cv.tex'];
  pool.sort((a, b) => {
    const pa = preferred.indexOf(a.path.split('/').pop().toLowerCase());
    const pb = preferred.indexOf(b.path.split('/').pop().toLowerCase());
    return (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb) || a.path.split('/').length - b.path.split('/').length;
  });
  return pool[0] || null;
}

// Replaces \input{file} by the file's text when that file was uploaded, so all
// sections of a multi-file résumé become movable tiles. \input is plain textual
// inclusion in TeX, so the output does not change. \include is left alone.
export function flattenInputs(src, files, mainPath, depth = 0) {
  if (depth > 8) return src;
  const byPath = new Map(files.filter((f) => typeof f.text === 'string').map((f) => [normPath(f.path), f]));
  const base = dirname(mainPath);
  const mask = maskComments(src);
  const re = /\\input\s*\{([^}]+)\}/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(mask))) {
    const name = src.slice(m.index, m.index + m[0].length).match(/\{([^}]+)\}/)[1].trim();
    const candidates = [name, name + '.tex'].flatMap((n) => [normPath(base + n), normPath(n)]);
    const hit = candidates.map((c) => byPath.get(c)).find(Boolean);
    if (!hit || !/\.tex$/i.test(hit.path)) continue;
    let text = hit.text;
    const endInput = maskComments(text).search(/\\endinput(?![A-Za-z])/);
    if (endInput >= 0) text = text.slice(0, endInput);
    text = flattenInputs(text, files, hit.path, depth + 1);
    out += src.slice(last, m.index) + text.replace(/\n?$/, '');
    last = m.index + m[0].length;
  }
  return out + src.slice(last);
}

export function detectCompiler(src, files = []) {
  const magic = src.match(/^%\s*!\s*TEX\s+(?:TS-)?program\s*=\s*(\w+)/im);
  if (magic) {
    const p = magic[1].toLowerCase();
    if (p.includes('xe')) return 'xelatex';
    if (p.includes('lua')) return 'lualatex';
    if (p.includes('pdf')) return 'pdflatex';
  }
  const all = [src, ...files.filter((f) => /\.(cls|sty)$/i.test(f.path) && f.text).map((f) => f.text)].map(maskComments).join('\n');
  if (/\\usepackage(\[[^\]]*\])?\{[^}]*\b(fontspec|unicode-math|polyglossia|xeCJK)\b/.test(all) ||
      /\\RequirePackage(\[[^\]]*\])?\{[^}]*\bfontspec\b/.test(all) ||
      /\\set(main|sans|mono)font\b/.test(all) || /\\newfontfamily\b/.test(all)) {
    return /\\directlua|luacode|luatexja/.test(all) ? 'lualatex' : 'xelatex';
  }
  if (/\\documentclass(\[[^\]]*\])?\{(awesome-cv|altacv)\}/.test(all)) return 'xelatex';
  return 'pdflatex';
}

// ---------- splitting a document into tiles ----------

function chooseSectionCommand(mask, from, to) {
  const re = /^[ \t]*\\([A-Za-z]*[Ss]ection\*?)(?![A-Za-z])/gm;
  re.lastIndex = from;
  const counts = new Map();
  let m;
  while ((m = re.exec(mask)) && m.index < to) {
    if (/^(sub|newsection|renewsection)/i.test(m[1]) || /^(title|sectionmark)/.test(m[1])) continue;
    counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  }
  let best = null;
  for (const [k, v] of counts) if (!best || v > counts.get(best)) best = k;
  if (best) return best;
  // fall back to subsections when a document has no top-level sections
  const re2 = /^[ \t]*\\(subsection\*?)(?![A-Za-z])/gm;
  re2.lastIndex = from;
  const m2 = re2.exec(mask);
  return m2 && m2.index < to ? m2[1] : null;
}

function lineStart(src, i) {
  return src.lastIndexOf('\n', i - 1) + 1;
}

// Reads the {..} argument of a command at position i in the masked source.
export function readGroup(mask, i) {
  if (mask[i] !== '{') return null;
  let depth = 0;
  for (let j = i; j < mask.length; j++) {
    const c = mask[j];
    if (c === '\\') { j++; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return { start: i + 1, end: j };
  }
  return null;
}

function readBracket(mask, i) {
  if (mask[i] !== '[') return null;
  let depth = 0;
  for (let j = i; j < mask.length; j++) {
    const c = mask[j];
    if (c === '\\') { j++; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === ']' && depth === 0) return { start: i + 1, end: j };
  }
  return null;
}

export function sectionTitleSpan(body, cmd) {
  const mask = maskComments(body);
  const idx = mask.search(new RegExp(`\\\\${cmd.replace('*', '\\*')}(?![A-Za-z])`));
  if (idx < 0) return null;
  let i = idx + cmd.length + 1;
  while (/\s/.test(mask[i] || '')) i++;
  const br = readBracket(mask, i);
  if (br) { i = br.end + 1; while (/\s/.test(mask[i] || '')) i++; }
  return readGroup(mask, i);
}

// Plain-text approximation of a LaTeX snippet, for tile titles and labels.
export function latexToText(s = '') {
  return s
    .replace(/(^|[^\\])%.*$/gm, '$1')
    .replace(/\\(textbf|textit|emph|underline|textsc|text|mbox|uppercase|MakeUppercase|textmd|textsf|texttt|textrm)\s*\{([^{}]*)\}/g, '$2')
    .replace(/\\href\s*\{[^{}]*\}\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\([&%$#_{}])/g, '$1')
    .replace(/\\[A-Za-z]+\*?(\[[^\]]*\])?/g, '')
    .replace(/[{}$~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Are \begin / \end balanced inside a piece? Unbalanced pieces (e.g. a section
// that closes a two-column environment) cannot be moved without breaking the
// document, so the editor pins them in place.
export function isBalanced(text) {
  const mask = maskComments(text);
  const re = /\\(begin|end)\s*\{([^}]+)\}/g;
  const stack = [];
  let m;
  while ((m = re.exec(mask))) {
    if (m[1] === 'begin') stack.push(m[2]);
    else if (stack.pop() !== m[2]) return false;
  }
  if (stack.length) return false;
  let depth = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === '\\') { i++; continue; }
    if (mask[i] === '{') depth++;
    else if (mask[i] === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

export function splitDocument(src) {
  const mask = maskComments(src);
  const begin = /\\begin\s*\{document\}/.exec(mask);
  if (!begin) {
    return { preamble: src, header: '', sections: [], tail: '', sectionCmd: null, structured: false };
  }
  const bodyStart = begin.index + begin[0].length;
  const endRe = /\\end\s*\{document\}/g;
  endRe.lastIndex = bodyStart;
  let endIdx = src.length;
  let em;
  while ((em = endRe.exec(mask))) { endIdx = em.index; break; }

  const cmd = chooseSectionCommand(mask, bodyStart, endIdx);
  const starts = [];
  if (cmd) {
    const re = new RegExp(`^[ \\t]*\\\\${cmd.replace('*', '\\*')}(?![A-Za-z])`, 'gm');
    re.lastIndex = bodyStart;
    let m;
    while ((m = re.exec(mask)) && m.index < endIdx) {
      // take along banner comments written directly above the section command
      let start = m.index;
      for (;;) {
        if (start <= bodyStart) break;
        const prev = lineStart(src, start - 1);
        if (prev < bodyStart) break;
        const line = src.slice(prev, start - 1);
        if (/^\s*%/.test(line) && starts.every((s) => s < prev)) start = prev; else break;
      }
      starts.push(Math.max(start, bodyStart));
    }
  }

  const header = src.slice(bodyStart, starts.length ? starts[0] : endIdx);
  const sections = starts.map((s, i) => {
    const body = src.slice(s, i + 1 < starts.length ? starts[i + 1] : endIdx);
    const span = sectionTitleSpan(body, cmd);
    return {
      id: uid(),
      body,
      title: span ? latexToText(body.slice(span.start, span.end)) || 'Untitled section' : 'Untitled section',
      hidden: false,
    };
  });
  return {
    preamble: src.slice(0, bodyStart),
    header,
    sections,
    tail: src.slice(endIdx),
    sectionCmd: cmd,
    structured: true,
  };
}

export function joinDocument(doc) {
  if (!doc.structured) return doc.preamble;
  const visible = doc.sections.filter((s) => !s.hidden);
  let out = doc.preamble + doc.header;
  visible.forEach((s, i) => {
    out += s.body;
    if (i < visible.length - 1 && !s.body.endsWith('\n')) out += '\n';
  });
  // A hidden or moved final section may leave the last piece without a newline.
  const original = doc.sections[doc.sections.length - 1];
  if (visible.length && visible[visible.length - 1] !== original && !out.endsWith('\n')) out += '\n';
  return out + doc.tail;
}

export function refreshSectionTitle(doc, s) {
  const span = doc.sectionCmd ? sectionTitleSpan(s.body, doc.sectionCmd) : null;
  s.title = span ? latexToText(s.body.slice(span.start, span.end)) || 'Untitled section' : 'Untitled section';
}

const SNIPPETS = {
  text: () => 'Write a short paragraph here.\n',
  entries: () => String.raw`\textbf{Title} \hfill Dates\\
\textit{Subtitle} \hfill \textit{Location}
\begin{itemize}
  \item Describe what you did and the result.
\end{itemize}
`,
  keyvalue: () => String.raw`\textbf{Group}: item one, item two\\
\textbf{Group}: item three
`,
  list: () => String.raw`\begin{itemize}
  \item First item
\end{itemize}
`,
};

export function newSourceSection(doc, title, kind) {
  const cmd = doc.sectionCmd || 'section*';
  const body = `\n\\${cmd}{${title}}\n${(SNIPPETS[kind] || SNIPPETS.text)()}\n`;
  return { id: uid(), body, title, hidden: false };
}

// ---------- fields: editable text spans inside a piece ----------

// Formatting commands that belong to running text.
const INLINE_ARITY = {
  textbf: 1, textit: 1, emph: 1, underline: 1, textsc: 1, textsl: 1, texttt: 1, textsf: 1,
  textrm: 1, textmd: 1, textup: 1, text: 1, mbox: 1, uline: 1, small: 0, footnotesize: 0,
  scriptsize: 0, tiny: 0, normalsize: 0, large: 0, Large: 0, LARGE: 0, huge: 0, Huge: 0,
  bfseries: 0, itshape: 0, scshape: 0, mdseries: 0, upshape: 0, rmfamily: 0, sffamily: 0,
  ttfamily: 0, em: 0, bf: 0, it: 0, sc: 0, href: 2, url: 1, textcolor: 2, color: 1,
  ldots: 0, dots: 0, textbullet: 0, textbar: 0, cdot: 0, quad: 0, qquad: 0, enspace: 0,
  thinspace: 0, hfill: 0, hfil: 0, LaTeX: 0, TeX: 0, today: 0, textendash: 0, textemdash: 0,
  textperiodcentered: 0, slash: 0, MakeUppercase: 1, uppercase: 1, lowercase: 1, footnote: 1,
  raisebox: 2, fontawesome: 1, faicon: 1, icon: 1, textasciitilde: 0, textasciicircum: 0,
  textbackslash: 0, xspace: 0, space: 0, ensuremath: 1, textsuperscript: 1, textsubscript: 1,
  nobreak: 0, allowbreak: 0, linebreak: 0, sep: 0, mid: 0,
};

// Layout commands that carry no résumé text. Their arguments are skipped.
const SKIP_ARITY = {
  vspace: 1, hspace: 1, vskip: 0, hskip: 0, setlength: 2, addtolength: 2, label: 1,
  pagebreak: 0, newpage: 0, clearpage: 0, noindent: 0, centering: 0, raggedright: 0,
  raggedleft: 0, par: 0, smallskip: 0, medskip: 0, bigskip: 0, vfill: 0, newline: 0,
  fontsize: 2, selectfont: 0, titlerule: 0, rule: 2, includegraphics: 1, usepackage: 1,
  newcommand: 2, renewcommand: 2, def: 0, let: 0, setcounter: 2, input: 1, include: 1,
  phantom: 1, hrule: 0, vrule: 0, pagestyle: 1, thispagestyle: 1, definecolor: 3,
  colorbox: 1, fcolorbox: 2, columnbreak: 0, switchcolumn: 0, makeatletter: 0,
  makeatother: 0, linespread: 1, setlist: 1, hline: 0, cline: 1, toprule: 0, midrule: 0,
  bottomrule: 0, extracolsep: 1, strut: 0, null: 0, leavevmode: 0, ignorespaces: 0,
  unskip: 0, kern: 0, photo: 1, makecvheader: 0, makecvfooter: 3, makecvtitle: 0,
  resumeSubHeadingListStart: 0, resumeSubHeadingListEnd: 0, resumeItemListStart: 0,
  resumeItemListEnd: 0, vfil: 0, documentclass: 1, maketitle: 0, item: 0,
};

const isLetter = (c) => /[A-Za-z@]/.test(c || '');
const DIMENSION = /^\s*-?[\d.]+\s*(pt|in|cm|mm|em|ex|bp|sp|pc|dd)\s*$/;
const ONLY_MACROS = /^\s*(\\[A-Za-z@]+\s*)+$/;

export function prettyMacro(name) {
  const t = name.replace(/([a-z])([A-Z])/g, '$1 $2');
  return t[0].toUpperCase() + t.slice(1);
}

// Returns [{start, end, label, group, kind}] for the editable spans of `text`.
// kind: 'title' | 'arg' | 'bullet' | 'text'.
export function extractFields(text, sectionCmd) {
  const mask = maskComments(text);
  const fields = [];
  let groupCounter = 0;

  const skipWs = (i, allowNewline = true) => {
    for (;;) {
      while (i < mask.length && /[ \t]/.test(mask[i])) i++;
      if (allowNewline && mask[i] === '\n') {
        // stop at a blank line (paragraph break)
        let j = i + 1;
        while (j < mask.length && /[ \t]/.test(mask[j])) j++;
        if (mask[j] === '\n') return i;
        i = j;
        continue;
      }
      return i;
    }
  };

  const readName = (i) => {
    // i points after the backslash
    if (!isLetter(mask[i])) return { name: mask[i] || '', end: i + 1 };
    let j = i;
    while (isLetter(mask[j])) j++;
    return { name: mask.slice(i, j), end: j };
  };

  // Consumes up to `n` adjacent arguments ([..] and {..}); returns the end index.
  const skipArgs = (i, n, allowSpace) => {
    let count = 0;
    for (;;) {
      const k = allowSpace ? skipWs(i) : i;
      if (mask[k] === '[') { const b = readBracket(mask, k); if (!b) return i; i = b.end + 1; continue; }
      if (mask[k] === '{' && count < n) { const g = readGroup(mask, k); if (!g) return i; i = g.end + 1; count++; continue; }
      return i;
    }
  };

  // Does a span contain block structure that should be scanned instead of shown raw?
  const hasStructure = (a, b) => {
    const s = mask.slice(a, b);
    if (/\\(item|begin|end)(?![A-Za-z])/.test(s) || /\n[ \t]*\n/.test(s)) return true;
    const re = /\\([A-Za-z@]+)\*?\s*[{[]/g;
    let m;
    while ((m = re.exec(s))) {
      if (!(m[1] in INLINE_ARITY) && !(m[1] in SKIP_ARITY) && !/^fa[A-Z]/.test(m[1])) return true;
    }
    return false;
  };

  // "\textbf{\Huge \scshape Sam}" -> "Sam": strips wrappers that hold the
  // whole span, so a field shows the words and not the formatting around them.
  function narrow(s, e) {
    for (;;) {
      const t = mask.slice(s, e);
      const sw = /^\\([A-Za-z]+)(\s+|(?=\\))/.exec(t);
      if (sw && INLINE_ARITY[sw[1]] === 0 && !['hfill', 'hfil', 'quad', 'qquad', 'enspace', 'ldots', 'dots', 'textbullet', 'textbar', 'cdot', 'LaTeX', 'TeX', 'today'].includes(sw[1]) && e - s > sw[0].length) {
        s += sw[0].length;
        continue;
      }
      const wr = /^\\([A-Za-z]+)\{/.exec(t);
      if (wr && INLINE_ARITY[wr[1]] === 1) {
        const g = readGroup(mask, s + wr[0].length - 1);
        if (g && g.end === e - 1 && g.end > g.start) { s = g.start; e = g.end; continue; }
      }
      if (t[0] === '{') {
        const g = readGroup(mask, s);
        if (g && g.end === e - 1 && g.end > g.start) { s = g.start; e = g.end; continue; }
      }
      while (s < e && /\s/.test(mask[s])) s++;
      while (e > s && /\s/.test(mask[e - 1])) e--;
      return [s, e];
    }
  }

  function scan(a, b, ctx) {
    let i = a;
    let runStart = -1;
    let runEnd = -1;
    let runKind = ctx.kind || 'text';
    let runLabel = ctx.label || 'Text';

    const extend = (s, e) => { if (runStart < 0) runStart = s; runEnd = e; };
    const flush = () => {
      if (runStart >= 0) {
        let s = runStart;
        let e = runEnd;
        while (s < e && /\s/.test(mask[s])) s++;
        while (e > s && /\s/.test(mask[e - 1])) e--;
        [s, e] = narrow(s, e);
        if (/[A-Za-z0-9]/.test(latexToText(text.slice(s, e)) || text.slice(s, e).replace(/\\[A-Za-z]+/g, ''))) {
          fields.push({ start: s, end: e, label: runLabel, group: ctx.group ?? null, kind: runKind });
        }
      }
      runStart = runEnd = -1;
      runKind = ctx.kind || 'text';
      runLabel = ctx.label || 'Text';
    };

    while (i < b) {
      const c = mask[i];
      if (c === '\n') {
        const j = skipWs(i + 1, false);
        if (mask[j] === '\n') { flush(); i = j; continue; }
        i++;
        continue;
      }
      if (c === '\\') {
        const { name, end } = readName(i + 1);
        if (!isLetter(name[0])) {
          // escaped characters, \\ line breaks, \, spacing … belong to text
          let e = end;
          if (name === '\\') {
            const k = skipWs(e, false);
            if (mask[k] === '[') { const br = readBracket(mask, k); if (br) e = br.end + 1; }
            flush();
            i = e;
            continue;
          }
          extend(i, e);
          i = e;
          continue;
        }
        let j = end;
        if (mask[j] === '*') j++;
        if (name === 'item') {
          flush();
          j = skipWs(j, false);
          if (mask[j] === '[') { const br = readBracket(mask, j); if (br) j = br.end + 1; }
          runKind = 'bullet';
          runLabel = 'Bullet';
          i = j;
          continue;
        }
        if (name === 'begin' || name === 'end') {
          flush();
          const g = readGroup(mask, skipWs(j, false));
          j = g ? g.end + 1 : j;
          if (name === 'begin') j = skipArgs(j, 3, false);
          i = j;
          continue;
        }
        if (name in INLINE_ARITY || /^fa[A-Z]/.test(name)) {
          const e = skipArgs(j, INLINE_ARITY[name] ?? 0, false);
          if (name === 'hfill' || name === 'hfil') { flush(); i = e; continue; }
          extend(i, e);
          i = e;
          continue;
        }
        if (name in SKIP_ARITY) {
          flush();
          i = skipArgs(j, SKIP_ARITY[name], false);
          continue;
        }
        // A content macro such as \section, \resumeSubheading or \cventry:
        // each argument becomes a field; arguments with structure are scanned.
        flush();
        const group = `g${groupCounter++}`;
        const isSection = sectionCmd && (name === sectionCmd.replace('*', ''));
        let k = j;
        let argIndex = 0;
        const args = [];
        for (;;) {
          const p = skipWs(k);
          if (mask[p] === '[') { const br = readBracket(mask, p); if (!br) break; k = br.end + 1; continue; }
          if (mask[p] !== '{') break;
          const g = readGroup(mask, p);
          if (!g) break;
          args.push(g);
          k = g.end + 1;
        }
        for (const g of args) {
          argIndex++;
          const inner = text.slice(g.start, g.end);
          if (DIMENSION.test(inner) || ONLY_MACROS.test(inner)) continue;
          if (hasStructure(g.start, g.end)) {
            scan(g.start, g.end, { group: null, kind: 'text', label: 'Text' });
            continue;
          }
          let s = g.start;
          let e = g.end;
          while (s < e && /\s/.test(mask[s])) s++;
          while (e > s && /\s/.test(mask[e - 1])) e--;
          if (s === e && args.length < 2) continue;
          fields.push({
            start: s, end: e, group: isSection ? null : group,
            kind: isSection ? 'title' : 'arg',
            label: isSection ? 'Section title' : `${prettyMacro(name)} · ${argIndex}`,
            macro: name,
          });
        }
        i = k > j ? k : j;
        continue;
      }
      if (c === '{') {
        const g = readGroup(mask, i);
        if (!g) { i++; continue; }
        if (g.end > b) { i++; continue; }
        if (hasStructure(g.start, g.end) || (runStart < 0 && /\\\\/.test(mask.slice(g.start, g.end)))) {
          const inherit = { group: ctx.group, kind: runKind, label: runLabel };
          flush();
          scan(g.start, g.end, inherit);
        } else {
          extend(i, g.end + 1);
        }
        i = g.end + 1;
        continue;
      }
      if (c === '}') { flush(); i++; continue; }
      if (c === '$') {
        const dbl = mask[i + 1] === '$';
        let e = i + (dbl ? 2 : 1);
        while (e < b && !(mask[e] === '$' && mask[e - 1] !== '\\')) e++;
        e += dbl ? 2 : 1;
        extend(i, Math.min(e, b));
        i = Math.min(e, b);
        continue;
      }
      if (c === '&') { flush(); i++; continue; }
      if (/\s/.test(c)) { if (runStart >= 0) runEnd = i + 1; i++; continue; }
      extend(i, i + 1);
      i++;
    }
    flush();
  }

  scan(0, text.length, { group: null });
  fields.sort((x, y) => x.start - y.start);
  // drop overlaps defensively
  const out = [];
  let lastEnd = -1;
  for (const f of fields) {
    if (f.start < lastEnd) continue;
    out.push(f);
    lastEnd = Math.max(f.end, f.start);
  }
  return out;
}

// Applies a new value to one field and shifts the fields after it.
export function applyFieldEdit(text, fields, index, value) {
  const f = fields[index];
  const next = text.slice(0, f.start) + value + text.slice(f.end);
  const delta = value.length - (f.end - f.start);
  f.end = f.start + value.length;
  for (let i = index + 1; i < fields.length; i++) {
    fields[i].start += delta;
    fields[i].end += delta;
  }
  return next;
}

// ---------- import entry point ----------

export function importProject(files) {
  files = stripCommonRoot(files);
  const main = findMainFile(files);
  if (!main) throw new Error('No .tex file with \\documentclass was found in the upload.');
  const flattened = flattenInputs(main.text, files, main.path);
  const doc = splitDocument(flattened);
  const compiler = detectCompiler(flattened, files);
  // Everything except the main file is kept as a resource for compiling.
  const resources = files.filter((f) => f !== main);
  return { mainPath: main.path, doc, compiler, resources, wasFlattened: flattened !== main.text };
}
