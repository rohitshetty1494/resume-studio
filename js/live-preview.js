// Instant preview for builder résumés: the same content and template as the
// LaTeX output, drawn as HTML so it updates on every keystroke without using
// the compiler. The PDF tab shows the exact LaTeX result.

import { SECTION_TYPES } from './sections.js';
import { TEMPLATES, normaliseUrl } from './templates.js';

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

export function renderLiveHtml(doc, templateId, accent) {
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
      const items = (s.items || []).filter((i) => has(i.title) || has(i.subtitle) || i.bullets?.some(has));
      if (!items.length) return '';
      body = items.map((i) => {
        const bullets = (i.bullets || []).filter(has);
        const link = has(i.link) ? ` <span class="ext" title="${escHtml(normaliseUrl(i.link))}">↗</span>` : '';
        let head;
        if (t === 'compact') {
          const left = [`<b>${rich(i.title)}</b>`, has(i.subtitle) ? rich(i.subtitle) : ''].filter(Boolean).join(', ')
            + (has(i.location) ? ` | <i>${rich(i.location)}</i>` : '') + link;
          head = `<div class="lp-row"><span>${left}</span><span class="date">${rich(i.date)}</span></div>`;
        } else {
          head = `<div class="lp-row"><span class="title">${rich(i.title)}${link}</span><span class="date">${rich(i.date)}</span></div>`;
          if (has(i.subtitle) || has(i.location)) head += `<div class="lp-row sub"><span>${rich(i.subtitle)}</span><span class="loc">${rich(i.location)}</span></div>`;
        }
        return `<div class="lp-entry">${head}${bullets.length ? `<ul>${bullets.map((b) => `<li>${rich(b)}</li>`).join('')}</ul>` : ''}</div>`;
      }).join('');
    } else if (kind === 'keyvalue') {
      const rows = (s.items || []).filter((i) => has(i.label) || has(i.value));
      if (!rows.length) return '';
      body = `<div class="kv">${rows.map((r) => `<div class="kv-row"><span class="k">${rich(r.label)}${t === 'classic' || t === 'compact' ? (has(r.label) ? ':' : '') : ''}</span> <span class="v">${rich(r.value)}</span></div>`).join('')}</div>`;
    } else if (kind === 'list') {
      const items = (s.items || []).filter((i) => has(i.text));
      if (!items.length) return '';
      body = s.inline ? `<p>${items.map((i) => rich(i.text)).join(sep || ' · ')}</p>` : `<ul>${items.map((i) => `<li>${rich(i.text)}</li>`).join('')}</ul>`;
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
