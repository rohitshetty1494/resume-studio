// Instant preview for builder résumés: the same content and template as the
// LaTeX output, drawn as HTML so it updates on every keystroke without using
// the compiler. The PDF tab shows the exact LaTeX result.

import { SECTION_TYPES, bulletText, bulletLink } from './sections.js';
import { TEMPLATES, normaliseUrl } from './templates.js';
import { FONTS } from './font-map.js';

const escHtml = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const has = (v) => v != null && String(v).trim() !== '';

function rich(s = '') {
  const re = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(s))) {
    out += escHtml(s.slice(last, m.index));
    if (m[1] !== undefined) out += `<b>${rich(m[1])}</b>`;
    else if (m[2] !== undefined) out += `<i>${rich(m[2])}</i>`;
    else out += `<a>${escHtml(m[3])}</a>`;
    last = re.lastIndex;
  }
  return out + escHtml(s.slice(last));
}

// A link shows as underlined text; hovering it shows where it goes.
const lk = (html, url) => (has(url) && html ? `<a class="lk" title="${escHtml(normaliseUrl(url))}">${html}</a>` : html);
const bulletsOf = (it) => (it.bullets || []).filter((b) => has(bulletText(b))).map((b) => lk(rich(bulletText(b)), bulletLink(b)));
const entryShown = (i) => has(i.title) || has(i.subtitle) || (i.bullets || []).some((b) => has(bulletText(b)));

const ICON = {
  email: '✉', phone: '☎', location: '⌖', website: '◍', linkedin: 'in', github: '⌥', other: '•',
};

function contactText(c) {
  let v = String(c.value).trim();
  if (['website', 'linkedin', 'github'].includes(c.type)) v = v.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  return escHtml(v);
}

export const PAGE = {
  classic: { w: 210, h: 297 }, modern: { w: 210, h: 297 }, elegant: { w: 210, h: 297 }, compact: { w: 215.9, h: 279.4 },
};

export function renderLiveHtml(doc, templateId, accent, style = null) {
  if (templateId === 'original' && style) return renderOriginalHtml(doc, style, accent);
  const t = TEMPLATES[templateId] ? templateId : 'classic';
  const icons = t === 'modern' || t === 'elegant';
  const sep = { classic: '<span class="sep">·</span>', modern: '', compact: '<span class="sep">|</span>', elegant: '' }[t];
  const contacts = (doc.header.contacts || []).filter((c) => has(c.value))
    .map((c) => `<span class="c">${icons ? `<span class="ci">${ICON[c.type] || '•'}</span>` : ''}${contactText(c)}</span>`)
    .join(sep);
  const name = escHtml(doc.header.name) || 'Your Name';
  const headline = has(doc.header.headline) ? `<div class="headline">${rich(doc.header.headline)}</div>` : '';
  const header = `<header class="lp-header"><div class="name">${name}</div>${headline}${t === 'elegant' ? '<hr>' : ''}${contacts ? `<div class="contacts">${contacts}</div>` : ''}</header>`;

  const sections = doc.sections.filter((s) => !s.hidden && SECTION_TYPES[s.type]).map((s) => {
    const kind = SECTION_TYPES[s.type].kind;
    let body = '';
    if (kind === 'text') {
      if (!has(s.text)) return '';
      body = s.text.split(/\n\s*\n/).map((p) => `<p>${rich(p)}</p>`).join('');
    } else if (kind === 'entries') {
      const items = (s.items || []).filter(entryShown);
      if (!items.length) return '';
      body = items.map((i) => {
        const bullets = bulletsOf(i);
        const link = has(i.link) ? ` <span class="ext" title="${escHtml(normaliseUrl(i.link))}">↗</span>` : '';
        const sub = lk(rich(i.subtitle), i.subLink);
        const layout = i.layout === 'one' || i.layout === 'two' ? i.layout : (t === 'compact' ? 'one' : 'two');
        let head;
        if (layout === 'one') {
          const left = [`<span class="title">${rich(i.title)}</span>${link}`, has(i.subtitle) ? `<span class="sub">${sub}</span>` : ''].filter((x) => x && x !== '<span class="title"></span>').join(', ')
            + (has(i.location) ? ` | <span class="loc">${rich(i.location)}</span>` : '');
          head = `<div class="lp-row one"><span>${left}</span><span class="date">${rich(i.date)}</span></div>`;
        } else {
          head = `<div class="lp-row"><span class="title">${rich(i.title)}${link}</span><span class="date">${rich(i.date)}</span></div>`;
          if (has(i.subtitle) || has(i.location)) head += `<div class="lp-row sub"><span>${sub}</span><span class="loc">${rich(i.location)}</span></div>`;
        }
        return `<div class="lp-entry">${head}${bullets.length ? `<ul>${bullets.map((b) => `<li>${b}</li>`).join('')}</ul>` : ''}</div>`;
      }).join('');
    } else if (kind === 'keyvalue') {
      const rows = (s.items || []).filter((i) => has(i.label) || has(i.value));
      if (!rows.length) return '';
      body = `<div class="kv">${rows.map((r) => (r.layout === 'two'
        ? `<div class="kv-row two">${has(r.label) ? `<div class="k">${rich(r.label)}</div>` : ''}<div class="v">${lk(rich(r.value), r.link)}</div></div>`
        : `<div class="kv-row"><span class="k">${rich(r.label)}${t === 'classic' || t === 'compact' ? (has(r.label) ? ':' : '') : ''}</span> <span class="v">${lk(rich(r.value), r.link)}</span></div>`)).join('')}</div>`;
    } else if (kind === 'list') {
      const items = (s.items || []).filter((i) => has(i.text));
      if (!items.length) return '';
      body = s.inline ? `<p>${items.map((i) => lk(rich(i.text), i.link)).join(sep || ' · ')}</p>` : `<ul>${items.map((i) => `<li>${lk(rich(i.text), i.link)}</li>`).join('')}</ul>`;
    }
    return `<section class="lp-section" data-section="${escHtml(s.id)}"><h2>${rich(s.title)}</h2><div class="lp-body">${body}</div></section>`;
  }).join('');

  const page = document.createElement('div');
  page.className = `lp-page lp-${t}`;
  page.style.setProperty('--accent', accent || TEMPLATES[t].defaultAccent);
  page.style.setProperty('--page-w', `${PAGE[t].w}mm`);
  page.style.setProperty('--page-h', `${PAGE[t].h}mm`);
  page.innerHTML = header + sections;
  return page;
}

// ---------- Original: the measured look of an uploaded résumé ----------
// Mirrors originalTemplate() in templates.js with CSS. Distances between
// baselines become margins: a line's baseline sits about LH/2 + 0.33·size
// below the top of its line box.

const BULLET_CSS = { '-': '–', '*': '∗' };
const SEP_CSS = { '|': '|', '·': '·', '•': '•' };
const hexDist = (a, b) => {
  const p = (h) => [1, 3, 5].map((i) => parseInt(String(h).slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]);
};
const P = (v) => `${Math.round((+v || 0) * 100) / 100}pt`;

function renderOriginalHtml(doc, st, accent) {
  const own = st.accent && st.accent !== '#000000' ? st.accent : null;
  const colour = (hex, accentable = false) => {
    if (!hex || !/^#[0-9A-F]{6}$/i.test(hex)) return accentable && !own ? 'var(--accent)' : null;
    if (own ? hexDist(hex, own) < 48 : accentable && hex === '#000000') return 'var(--accent)';
    if (st.colour.text ? hexDist(hex, st.colour.text) < 30 : hex === '#000000') return null;
    return hex;
  };
  const body = st.font.size;
  const lead = st.font.lead;
  const H = st.heading;
  const E = st.entry;
  const B = st.bullet;
  const K = st.keyvalue;
  const N = st.name;
  const C = st.contacts;
  const HL = st.headline;
  const rail = H.rail;
  const cols = st.columns;
  const base = (sz) => 0.33 * sz; // how far a baseline sits below the middle of its line box
  // Margin that puts a line of size sn (line height ln) D below a line of size sp (line height lp).
  const gap = (D, sp, lp, sn, ln) => D - lp / 2 + base(sp) - ln / 2 - base(sn);
  const css = (s, col) => [
    s.size ? `font-size:${P(s.size)}` : '', s.bold ? 'font-weight:700' : '', s.italic ? 'font-style:italic' : '',
    s.sc ? 'font-variant:small-caps' : '', s.caps ? 'text-transform:uppercase' : '', col ? `color:${col}` : '',
  ].filter(Boolean).join(';');
  const span = (html, s, col) => (html ? `<span style="${css(s, col)}">${html}</span>` : '');
  const fam = (k) => (k === 'sf' ? 'font-family:Helvetica,Arial,sans-serif;' : k === 'rm' ? 'font-family:"Latin Modern Roman",Georgia,serif;' : '');

  // header
  const nameLH = N.size * 1.15;
  const items = (doc.header.contacts || []).filter((c) => has(c.value))
    .map((c) => `<span class="c">${C?.icons ? `<span class="ci">${ICON[c.type] || '•'}</span>` : ''}${contactText(c)}</span>`);
  const sepHtml = C?.sep ? `<span class="sep">${escHtml(SEP_CSS[C.sep] || C.sep)}</span>` : '<span class="sep sp"></span>';
  const groups = [];
  const breaks = C?.breaks?.length ? C.breaks : [items.length];
  let i = 0;
  breaks.forEach((n, k) => { const end = k === breaks.length - 1 ? items.length : i + n; if (i < end) groups.push(items.slice(i, end)); i = end; });
  const cStyle = C ? css({ ...C, bold: false, italic: C.italic, sc: false, caps: false }, colour(C.colour)) : '';
  const contactsHtml = groups.map((g) => `<div class="cl">${g.join(sepHtml)}</div>`).join('');
  const nameHtml = `<div class="name" style="${fam(N.family)}${css(N, colour(N.colour, true))};line-height:${P(nameLH)};text-align:${N.align}">${escHtml(doc.header.name) || 'Your Name'}</div>`;
  const hlSize = HL?.size || body;
  const hlHtml = has(doc.header.headline) ? `<div class="headline" style="${HL ? css(HL, colour(HL.colour)) : ''};line-height:${P(hlSize * 1.2)};margin-top:${P(gap(HL?.d || body * 1.6, N.size, nameLH, hlSize, hlSize * 1.2))};text-align:${HL?.align || N.align}">${rich(doc.header.headline)}</div>` : '';
  let header;
  const cBetween = C?.between || (C ? C.size * 1.25 : 12);
  if (C?.layout === 'side') {
    header = `<header class="lp-header" style="display:flex;justify-content:space-between;gap:12pt"><div>${nameHtml}${hlHtml}</div><div class="oc-contacts" style="${cStyle};line-height:${P(cBetween)};text-align:right">${contactsHtml}</div></header>`;
  } else if (C?.layout === 'headline') {
    header = `<header class="lp-header">${nameHtml}<div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:${P(gap(HL?.d || body * 1.6, N.size, nameLH, hlSize, hlSize * 1.2))}"><div style="${HL ? css(HL, colour(HL.colour)) : ''}">${rich(doc.header.headline)}</div><div style="${cStyle}">${groups.flat().join(sepHtml)}</div></div></header>`;
  } else {
    const prevSize = hlHtml ? hlSize : N.size;
    const prevLH = hlHtml ? hlSize * 1.2 : nameLH;
    const cTop = C ? gap(C.d || cBetween, prevSize, prevLH, C.size, cBetween) : 4;
    header = `<header class="lp-header">${nameHtml}${hlHtml}${items.length && C?.layout !== 'section' ? `<div class="oc-contacts" style="${cStyle};line-height:${P(cBetween)};margin-top:${P(cTop)};text-align:${C?.align || N.align}">${contactsHtml}</div>` : ''}</header>`;
  }

  // headings
  const hLH = H.size * 1.2;
  const r = H.rule;
  const hStyle = [fam(H.family), css({ ...H }, colour(H.colour, true)), `line-height:${P(hLH)}`, `text-align:${H.align}`];
  let hBottom = H.after; // distance from the heading's baseline to the next line's
  if (H.fill) hStyle.push(`background:${H.fill.colour};padding:${P(H.fill.padT * 0.6)} ${P(H.fill.padX)} ${P(H.fill.padB * 0.6)}`);
  let ruleCss = '';
  if (r && !rail) {
    const rc = colour(r.colour, true) || st.colour.text || '#000';
    if (r.pos === 'above') ruleCss = `border-top:${P(r.w)} solid ${rc};padding-top:${P(Math.max(0, -r.gap - r.w / 2 - (hLH / 2 + base(H.size) - 0)))}`;
    else if (r.extent === 'inline') ruleCss = 'display:flex;align-items:center;gap:.5em';
    else {
      const pad = Math.max(0, r.gap - r.w / 2 - (hLH / 2 - base(H.size)));
      ruleCss = r.extent === 'text' ? '' : `border-bottom:${P(r.w)} solid ${rc};padding-bottom:${P(pad)}`;
      hBottom = H.after - (hLH / 2 - base(H.size)) - pad - r.w;
    }
  }
  const hMarginBottom = rail ? 0 : (r && r.pos !== 'above' && r.extent !== 'inline' && r.extent !== 'text' ? hBottom - (lead / 2 + base(body)) : gap(H.after, H.size, hLH, body, lead));
  const heading = (title, first) => {
    const before = first ? st.header.after : H.before;
    const mt = gap(before, body, lead, H.size, hLH);
    let inner = rich(title);
    if (r?.extent === 'inline' && !rail) inner = `<span>${inner}</span><span style="flex:1;border-top:${P(r.w)} solid ${colour(r.colour, true) || '#000'}"></span>`;
    if (r?.extent === 'text' && !rail) inner = `<span style="border-bottom:${P(r.w)} solid ${colour(r.colour, true) || '#000'};padding-bottom:${P(Math.max(0, r.gap - r.w / 2 - (hLH / 2 - base(H.size))))}">${inner}</span>`;
    return `<h2 style="${hStyle.join(';')};${ruleCss};margin:${P(rail ? 0 : mt)} 0 ${P(hMarginBottom)}">${inner}</h2>`;
  };

  // section bodies
  const metaCss = (s, col) => css({ ...s }, col);
  const entryHtml = (it) => {
    const lay = it.layout === 'one' || it.layout === 'two' ? it.layout : E.layout;
    const T = has(it.title) ? `<span style="${metaCss(E.title, colour(E.title.colour))}">${lk(rich(it.title), it.link)}</span>` : '';
    const S = has(it.subtitle) ? `<span style="${metaCss(E.sub, colour(E.sub.colour))}">${lk(rich(it.subtitle), it.subLink)}</span>` : '';
    const D = has(it.date) ? `<span style="${metaCss(E.date, colour(E.date.colour))};white-space:nowrap">${rich(it.date)}</span>` : '';
    const Ls = E.loc || E.date;
    const L = has(it.location) ? `<span style="${metaCss(Ls, colour(Ls.colour))};white-space:nowrap">${rich(it.location)}</span>` : '';
    if (lay === 'one') return `<div class="row1">${[T, S].filter(Boolean).join(', ')}${L ? ` | ${L}` : ''}<span class="fill"></span>${D}</div>`;
    if (lay === 'dateleft') return `<div style="display:grid;grid-template-columns:${P(E.dateWidth || 60)} 1fr"><span>${D}</span><span class="row1">${[T, S].filter(Boolean).join(', ')}<span class="fill"></span>${L}</span></div>`;
    return `<div class="row1">${T}<span class="fill"></span>${D}</div>${S || L ? `<div class="row1" style="margin-top:${P(E.twoGap)}">${S}<span class="fill"></span>${L}</div>` : ''}`;
  };
  const bulletsHtml = (list) => `<ul style="margin-top:${P(B.top)}">${list.map((b) => `<li style="margin-top:${P(B.item)}">${b}</li>`).join('')}</ul>`;
  const sectionHtml = (s, first) => {
    const kind = SECTION_TYPES[s.type].kind;
    let out = '';
    if (kind === 'text') {
      if (!has(s.text)) return '';
      out = s.text.split(/\n\s*\n/).map((p) => `<p>${rich(p)}</p>`).join('');
    } else if (kind === 'entries') {
      const its = (s.items || []).filter(entryShown);
      if (!its.length) return '';
      out = its.map((x, n) => { const bs = bulletsOf(x); return `<div class="lp-entry" style="${n ? `margin-top:${P(E.gap)}` : ''}">${entryHtml(x)}${bs.length ? bulletsHtml(bs) : ''}</div>`; }).join('');
    } else if (kind === 'keyvalue') {
      const rows = (s.items || []).filter((x) => has(x.label) || has(x.value));
      if (!rows.length) return '';
      const lbl = (l) => (has(l) ? `<span style="${K.labelBold ? 'font-weight:700' : K.labelItalic ? 'font-style:italic' : ''}">${rich(l)}${K.colon ? ':' : ''}</span>` : '');
      const val = (x) => lk(rich(x.value), x.link);
      const lblTwo = (l) => (has(l) ? `<div style="${K.labelBold ? 'font-weight:700' : K.labelItalic ? 'font-style:italic' : ''}">${rich(l)}</div>` : '');
      out = rows.map((x) => {
        if (x.layout === 'two') return `${lblTwo(x.label)}<div>${val(x)}</div>`;
        return K.layout === 'table' && K.labelWidth
          ? `<div style="display:grid;grid-template-columns:${P(K.labelWidth)} 1fr">${lbl(x.label) || '<span></span>'}<span>${val(x)}</span></div>`
          : `<div>${lbl(x.label)} ${val(x)}</div>`;
      }).join('');
    } else if (kind === 'list') {
      const its = (s.items || []).filter((x) => has(x.text));
      if (!its.length) return '';
      const sep = st.list?.sep;
      out = s.inline ? `<p>${its.map((x) => lk(rich(x.text), x.link)).join(!sep || sep === ',' ? ', ' : ` ${escHtml(sep)} `)}</p>` : bulletsHtml(its.map((x) => lk(rich(x.text), x.link)));
    }
    const bodyStyle = H.indent && !rail ? `margin-left:${P(H.indent)}` : '';
    if (rail) {
      return `<section class="lp-section" data-section="${escHtml(s.id)}" style="display:grid;grid-template-columns:${P(rail.width)} 1fr;column-gap:${P(rail.gap)};margin-top:${P(gap(first ? st.header.after : H.before, body, lead, body, lead))}"><div style="${hStyle.join(';')};line-height:${P(lead)};text-align:${rail.align}">${rich(s.title)}</div><div class="lp-body">${out}</div></section>`;
    }
    return `<section class="lp-section" data-section="${escHtml(s.id)}">${heading(s.title, first)}<div class="lp-body" style="${bodyStyle}">${out}</div></section>`;
  };
  const contactSection = (first) => {
    if (C?.layout !== 'section' || !items.length) return '';
    return `<section class="lp-section">${heading(C.title, first)}<div class="lp-body" style="${cStyle};line-height:${P(C.between || lead)}">${items.map((x) => `<div>${x}</div>`).join('')}</div></section>`;
  };
  const run = (list, withContact) => {
    let first = true;
    const parts = [];
    if (withContact) { const c = contactSection(true); if (c) { parts.push(c); first = false; } }
    for (const s of list) { const h = sectionHtml(s, first); if (h) { parts.push(h); first = false; } }
    return parts.join('');
  };
  const secs = doc.sections.filter((s) => !s.hidden && SECTION_TYPES[s.type]);
  let main;
  if (cols) {
    const side = secs.filter((s) => s.side);
    const rest = secs.filter((s) => !s.side);
    const sideHtml = `<div>${run(side, true)}</div>`;
    const mainHtml = `<div>${run(rest, false)}</div>`;
    const ratio = cols.ratio;
    main = `<div style="display:grid;grid-template-columns:${cols.side === 'left' ? `${ratio}fr ${1 - ratio}fr` : `${1 - ratio}fr ${ratio}fr`};column-gap:${P(cols.gap)}">${cols.side === 'left' ? sideHtml + mainHtml : mainHtml + sideHtml}</div>`;
  } else {
    main = run(secs, false);
  }

  const page = document.createElement('div');
  page.className = 'lp-page lp-original';
  page.style.setProperty('--accent', accent || own || '#000000');
  page.style.setProperty('--page-w', P(st.paper.w));
  page.style.setProperty('--page-h', P(st.paper.h));
  const left = rail ? rail.bodyX : st.margin.l;
  page.style.padding = `${P(st.margin.t)} ${P(st.margin.r)} ${P(st.margin.b)} ${P(left)}`;
  page.style.fontFamily = (FONTS[st.font.family] || FONTS.lmodern).css;
  page.style.fontSize = P(body);
  page.style.lineHeight = P(lead);
  if (st.colour.text) page.style.color = st.colour.text;
  const bulletGlyph = BULLET_CSS[B.glyph] || B.glyph || '•';
  const fills = [];
  if (st.header.fill) { const f = st.header.fill; fills.push(`<div class="fillbox" style="left:${P(f.x0)};top:${P(f.y0)};width:${P(f.x1 - f.x0)};height:${P(f.y1 - f.y0)};background:${f.colour}"></div>`); }
  if (cols?.fill) fills.push(`<div class="fillbox" style="left:${P(cols.fill.x0)};top:0;bottom:0;width:${P(cols.fill.x1 - cols.fill.x0)};background:${cols.fill.colour}"></div>`);
  const headerHtml = rail ? `<div style="margin-left:-${P(rail.bodyX - st.margin.l)}">${header}</div>` : header;
  page.innerHTML = `<style>
.lp-original .fillbox { position: absolute; z-index: 0; }
.lp-original > :not(.fillbox):not(style) { position: relative; z-index: 1; }
.lp-original .row1 { display: flex; align-items: baseline; gap: 0 .4em; }
.lp-original .row1 .fill { flex: 1; }
.lp-original .lp-header .cl { display: block; }
.lp-original .sep { margin: 0 .6em; }
.lp-original .sep.sp { margin: 0 .55em; }
.lp-original ul { list-style: none; padding-left: ${P(B.indent)}; margin: 0; }
.lp-original li { position: relative; margin: 0; }
.lp-original li::before { content: "${bulletGlyph.replace(/["\\]/g, '\\$&')}"; position: absolute; left: ${P(B.labelIndent - B.indent)}; ${B.colour ? `color: ${colour(B.colour) || 'inherit'};` : ''} }
.lp-original p { margin: 0; }
</style>${fills.join('')}${headerHtml}${main}`;
  return page;
}
