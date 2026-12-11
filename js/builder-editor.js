// Editor for builder résumés: a pinned header card plus section tiles that can
// be reordered (drag, or the up/down buttons), hidden, collapsed and edited.

import { h, icon, iconButton, autosize, lineField, sortable, moveItem } from './dom.js';
import { SECTION_TYPES, CONTACT_TYPES, newItem, uid } from './sections.js';

// ctx: { project, commit({ structural }), confirm(msg) }
export function renderBuilder(root, ctx) {
  const doc = ctx.project.builder.doc;
  const change = () => ctx.commit({ structural: false });
  const restructure = () => ctx.commit({ structural: true });

  const field = (label, value, onInput, opts = {}) => {
    const id = `f-${uid()}`;
    const input = opts.multiline
      ? autosize(h('textarea', { id, rows: opts.rows || 1, placeholder: opts.placeholder || '', value }))
      : lineField({ id, placeholder: opts.placeholder || '', value, autocomplete: 'off' });
    input.addEventListener('input', () => onInput(input.value));
    if (opts.onKeyDown) input.addEventListener('keydown', opts.onKeyDown);
    return h('div', { class: `field ${opts.class || ''}` }, h('label', { for: id }, label), input);
  };

  // reorder controls shared by every movable row
  const mover = (arr, index, label) => [
    iconButton('up', `Move ${label} up`, () => { if (moveItem(arr, index, index - 1)) restructure(); }, { disabled: index === 0 }),
    iconButton('down', `Move ${label} down`, () => { if (moveItem(arr, index, index + 1)) restructure(); }, { disabled: index === arr.length - 1 }),
  ];
  const grip = (label) => h('span', { class: 'grip', title: `Drag to reorder ${label}`, 'aria-hidden': 'true' }, icon('grip', 14));

  // ---------- header ----------
  const contacts = h('ul', { class: 'rows contacts' },
    doc.header.contacts.map((c, i) => h('li', { class: 'row', dataset: { id: c.id } },
      grip('contact'),
      h('select', {
        'aria-label': 'Contact type',
        onchange: (e) => { c.type = e.target.value; restructure(); },
      }, Object.entries(CONTACT_TYPES).map(([k, t]) => h('option', { value: k, selected: k === c.type }, t.label))),
      lineField({
        value: c.value, placeholder: CONTACT_TYPES[c.type]?.placeholder,
        'aria-label': `${CONTACT_TYPES[c.type]?.label || 'Contact'} value`,
        oninput: (e) => { c.value = e.target.value; change(); },
      }),
      ...mover(doc.header.contacts, i, 'contact'),
      iconButton('close', 'Remove contact', () => { doc.header.contacts.splice(i, 1); restructure(); }),
    )));
  sortable(contacts, { item: '.row', handle: '.grip', onMove: (f, t) => { moveItem(doc.header.contacts, f, t); restructure(); } });

  const header = h('section', { class: 'tile pinned', 'aria-label': 'Header' },
    h('div', { class: 'tile-head' },
      h('span', { class: 'tile-icon', 'aria-hidden': 'true' }, '◉'),
      h('h3', { class: 'tile-title-static' }, 'Header'),
      h('span', { class: 'pin-note' }, 'Always at the top')),
    h('div', { class: 'tile-body' },
      h('div', { class: 'grid-2' },
        field('Full name', doc.header.name, (v) => { doc.header.name = v; change(); }, { placeholder: 'Your Name' }),
        field('Headline', doc.header.headline, (v) => { doc.header.headline = v; change(); }, { placeholder: 'Role · speciality' })),
      h('div', { class: 'subhead' }, 'Contact details'),
      contacts,
      h('button', {
        type: 'button', class: 'add-btn',
        onclick: () => { doc.header.contacts.push({ id: uid(), type: 'website', value: '' }); restructure(); },
      }, icon('plus', 14), 'Add contact')));

  // ---------- sections ----------
  const list = h('div', { class: 'tiles', role: 'list', 'aria-label': 'Sections' },
    doc.sections.map((s, i) => sectionTile(s, i)));
  sortable(list, { item: '.tile', handle: '.tile-grip', onMove: (f, t) => { moveItem(doc.sections, f, t); restructure(); } });

  function sectionTile(s, index) {
    const type = SECTION_TYPES[s.type] || SECTION_TYPES.custom;
    const titleInput = h('input', {
      class: 'tile-title', type: 'text', value: s.title, 'aria-label': 'Section title',
      oninput: (e) => { s.title = e.target.value; change(); },
    });
    const body = s.collapsed ? null : h('div', { class: 'tile-body' }, sectionBody(s, type));
    return h('section', {
      class: `tile ${s.hidden ? 'is-hidden' : ''} ${s.collapsed ? 'is-collapsed' : ''}`,
      role: 'listitem', dataset: { section: s.id },
    },
    h('div', { class: 'tile-head' },
      h('span', { class: 'tile-grip grip', title: 'Drag to reorder section', 'aria-hidden': 'true' }, icon('grip', 16)),
      h('button', {
        type: 'button', class: 'icon-btn collapse', 'aria-expanded': String(!s.collapsed),
        'aria-label': `${s.collapsed ? 'Expand' : 'Collapse'} ${s.title}`,
        onclick: () => { s.collapsed = !s.collapsed; ctx.commit({ structural: true, silent: true }); },
      }, icon('chevron', 14)),
      h('span', { class: 'tile-icon', 'aria-hidden': 'true' }, type.icon),
      titleInput,
      h('span', { class: 'tile-type' }, type.label !== s.title ? type.label : ''),
      h('div', { class: 'tile-actions' },
        iconButton(s.hidden ? 'eyeOff' : 'eye', s.hidden ? 'Show in résumé' : 'Hide from résumé', () => { s.hidden = !s.hidden; restructure(); }, { pressed: String(!!s.hidden) }),
        ...mover(doc.sections, index, 'section'),
        iconButton('copy', 'Duplicate section', () => {
          const copy = JSON.parse(JSON.stringify(s));
          copy.id = uid();
          (copy.items || []).forEach((it) => { it.id = uid(); });
          doc.sections.splice(index + 1, 0, copy);
          restructure();
        }),
        iconButton('trash', 'Delete section', () => {
          if (ctx.confirm(`Delete the “${s.title}” section? You can undo this.`)) { doc.sections.splice(index, 1); restructure(); }
        }))),
    body);
  }

  function sectionBody(s, type) {
    if (type.kind === 'text') {
      return field('Text', s.text || '', (v) => { s.text = v; change(); }, { multiline: true, rows: 3, placeholder: 'A few sentences about you…' });
    }
    if (type.kind === 'entries') return entriesEditor(s, type);
    if (type.kind === 'keyvalue') return keyValueEditor(s, type);
    if (type.kind === 'list') return listEditor(s);
    return null;
  }

  function entriesEditor(s, type) {
    const f = type.fields;
    const ul = h('div', { class: 'entries' }, s.items.map((it, i) => {
      const summary = [it.title, it.subtitle].filter(Boolean).join(' — ') || `New ${f.title.toLowerCase()}`;
      const bullets = h('ul', { class: 'rows bullets' }, (it.bullets || []).map((b, bi) => h('li', { class: 'row' },
        grip('bullet'),
        autosize(h('textarea', {
          rows: 1, value: b, 'aria-label': `Bullet ${bi + 1}`, placeholder: 'What did you do, and what changed because of it?',
          oninput: (e) => { it.bullets[bi] = e.target.value; change(); },
          onkeydown: (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              it.bullets.splice(bi + 1, 0, '');
              restructure();
              focusLater(`[data-entry="${it.id}"] .bullets textarea`, bi + 1);
            } else if (e.key === 'Backspace' && e.target.value === '' && it.bullets.length > 0) {
              e.preventDefault();
              it.bullets.splice(bi, 1);
              restructure();
              focusLater(`[data-entry="${it.id}"] .bullets textarea`, Math.max(0, bi - 1));
            }
          },
        })),
        ...mover(it.bullets, bi, 'bullet'),
        iconButton('close', 'Remove bullet', () => { it.bullets.splice(bi, 1); restructure(); }))));
      sortable(bullets, { item: '.row', handle: '.grip', onMove: (a, b) => { moveItem(it.bullets, a, b); restructure(); } });

      return h('div', { class: 'entry', dataset: { entry: it.id } },
        h('div', { class: 'entry-head' },
          h('span', { class: 'entry-grip grip', title: 'Drag to reorder entry', 'aria-hidden': 'true' }, icon('grip', 14)),
          h('span', { class: 'entry-summary' }, summary),
          ...mover(s.items, i, 'entry'),
          iconButton('copy', 'Duplicate entry', () => {
            s.items.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(it)), id: uid() });
            restructure();
          }),
          iconButton('trash', 'Delete entry', () => { s.items.splice(i, 1); restructure(); })),
        h('div', { class: 'grid-2' },
          field(f.title, it.title, (v) => { it.title = v; change(); }),
          field(f.subtitle, it.subtitle, (v) => { it.subtitle = v; change(); }),
          f.date ? field(f.date, it.date, (v) => { it.date = v; change(); }, { placeholder: f.date === 'Dates' ? 'Jan 2022 – Present' : '' }) : null,
          f.location ? field(f.location, it.location, (v) => { it.location = v; change(); }) : null,
          f.link ? field(f.link, it.link, (v) => { it.link = v; change(); }, { placeholder: 'https://…', class: f.location ? 'span-2' : '' }) : null),
        f.bullets ? h('div', { class: 'subhead' }, 'Bullet points') : null,
        f.bullets ? bullets : null,
        f.bullets ? h('button', {
          type: 'button', class: 'add-btn small',
          onclick: () => { it.bullets.push(''); restructure(); focusLater(`[data-entry="${it.id}"] .bullets textarea`, it.bullets.length - 1); },
        }, icon('plus', 12), 'Add bullet') : null);
    }));
    sortable(ul, { item: '.entry', handle: '.entry-grip', onMove: (a, b) => { moveItem(s.items, a, b); restructure(); } });
    return [ul, h('button', {
      type: 'button', class: 'add-btn',
      onclick: () => { s.items.push(newItem(s.type in SECTION_TYPES ? s.type : 'custom')); restructure(); },
    }, icon('plus', 14), `Add ${f.title.toLowerCase()}`)];
  }

  function keyValueEditor(s, type) {
    const ul = h('ul', { class: 'rows kv' }, s.items.map((it, i) => h('li', { class: 'row' },
      grip('row'),
      lineField({ class: 'kv-label', value: it.label, placeholder: type.labels.label, 'aria-label': type.labels.label, oninput: (e) => { it.label = e.target.value; change(); } }),
      lineField({ value: it.value, placeholder: type.labels.value, 'aria-label': type.labels.value, oninput: (e) => { it.value = e.target.value; change(); } }),
      ...mover(s.items, i, 'row'),
      iconButton('close', 'Remove row', () => { s.items.splice(i, 1); restructure(); }))));
    sortable(ul, { item: '.row', handle: '.grip', onMove: (a, b) => { moveItem(s.items, a, b); restructure(); } });
    return [ul, h('button', { type: 'button', class: 'add-btn', onclick: () => { s.items.push(newItem(s.type)); restructure(); } }, icon('plus', 14), 'Add row')];
  }

  function listEditor(s) {
    const ul = h('ul', { class: 'rows' }, s.items.map((it, i) => h('li', { class: 'row' },
      grip('item'),
      lineField({ value: it.text, 'aria-label': `Item ${i + 1}`, oninput: (e) => { it.text = e.target.value; change(); } }),
      ...mover(s.items, i, 'item'),
      iconButton('close', 'Remove item', () => { s.items.splice(i, 1); restructure(); }))));
    sortable(ul, { item: '.row', handle: '.grip', onMove: (a, b) => { moveItem(s.items, a, b); restructure(); } });
    return [
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!s.inline, onchange: (e) => { s.inline = e.target.checked; restructure(); } }), 'Show on one line'),
      ul,
      h('button', { type: 'button', class: 'add-btn', onclick: () => { s.items.push(newItem(s.type)); restructure(); } }, icon('plus', 14), 'Add item'),
    ];
  }

  // After a PDF or picture import: say what happened and offer the original.
  const imp = ctx.project.builder.imported;
  const importNote = imp && !imp.dismissed ? h('div', { class: 'banner import' },
    h('span', {},
      h('strong', {}, `Rebuilt from ${imp.from}. `),
      imp.ocr
        ? `The text was recognised from the picture${imp.confidence ? ` (${imp.confidence}% average confidence)` : ''}, so check names, numbers and dates. `
        : 'The words, sections and order were read from the PDF. ',
      ctx.project.builder.style
        ? 'Its look (fonts, sizes, colours, spacing and columns) was measured and rebuilt as the “Original” template; you can switch to another one under Template.'
        : 'A PDF or picture does not contain its LaTeX, so the layout now comes from the closest template; pick another one under Template if you prefer.'),
    ctx.project.original ? h('button', { type: 'button', class: 'btn', onclick: () => ctx.showOriginal() }, 'Compare with original') : null,
    h('button', { type: 'button', class: 'btn ghost', onclick: () => { imp.dismissed = true; ctx.commit({ structural: true, silent: true }); } }, 'Dismiss'),
  ) : null;

  root.replaceChildren(...[
    importNote,
    h('p', { class: 'format-tip' }, 'Formatting: ', h('code', {}, '**bold**'), ' ', h('code', {}, '*italic*'), ' ', h('code', {}, '[text](url)')),
    header,
    list,
    doc.sections.length ? null : h('p', { class: 'empty-note' }, 'No sections yet. Add one from “Add section” in the left panel.'),
  ].filter(Boolean));
}

function focusLater(selector, index) {
  requestAnimationFrame(() => {
    const els = document.querySelectorAll(selector);
    els[index]?.focus();
  });
}
