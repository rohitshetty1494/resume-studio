// Editor for builder résumés: a pinned header card plus section tiles that can
// be reordered by dragging, hidden, collapsed and edited. Each section's
// items hang off a thread line, as in a comment thread: the "+" on the line
// beside an item adds a new one above it. The ⋮ menu on every item moves it,
// switches it between one line and two, and gives any part of it a link.
// Fields are laid out the way the template prints them, line for line.

import { h, icon, iconButton, autosize, lineField, sortable, moveItem, kebab, threadAdd } from './dom.js';
import { SECTION_TYPES, CONTACT_TYPES, newItem, uid, bulletText, bulletLink } from './sections.js';
import { defaultLayout } from './templates.js';

const has = (v) => v != null && String(v).trim() !== '';

// ctx: { project, commit({ structural }), confirm(msg) }
export function renderBuilder(root, ctx) {
  const b = ctx.project.builder;
  const doc = b.doc;
  const change = () => ctx.commit({ structural: false });
  const restructure = () => ctx.commit({ structural: true });
  // How the chosen template sets entries out: 'two' (title and date, then
  // subtitle and location), 'one', or 'dateleft' (date in a left column).
  const entryDefault = defaultLayout(b.template, b.style);

  const field = (label, value, onInput, opts = {}) => {
    const id = `f-${uid()}`;
    const input = opts.multiline
      ? autosize(h('textarea', { id, rows: opts.rows || 1, placeholder: opts.placeholder || '', value }))
      : lineField({ id, placeholder: opts.placeholder || '', value, autocomplete: 'off' });
    input.addEventListener('input', () => onInput(input.value));
    return h('div', { class: `field ${opts.class || ''}` }, h('label', { for: id }, label), input);
  };

  const grip = (label) => h('span', { class: 'grip', title: `Drag to reorder ${label}`, 'aria-hidden': 'true' }, icon('grip', 14));

  // A URL field shown under the text it links.
  const linkField = (key, value, label, onInput, onRemove) => h('div', { class: 'link-field' },
    icon('link', 14),
    lineField({
      value, placeholder: 'https://…', 'aria-label': `Link for ${label}`, 'data-link-for': key, autocomplete: 'off',
      oninput: (e) => onInput(e.target.value),
    }),
    iconButton('close', `Remove the link from ${label}`, onRemove, { size: 14, class: 'link-remove' }));

  // ---------- menu items shared by every kind of item ----------
  // Moving stays in the menu, so it works from the keyboard too.
  const moveItems = (arr, i) => [
    { icon: 'up', label: 'Move up', disabled: i === 0, onSelect: () => { if (moveItem(arr, i, i - 1)) restructure(); } },
    { icon: 'down', label: 'Move down', disabled: i === arr.length - 1, onSelect: () => { if (moveItem(arr, i, i + 1)) restructure(); } },
  ];
  const linkItem = (on, label, add, remove) => (on
    ? { icon: 'unlink', label: `Remove link from ${label}`, onSelect: remove }
    : { icon: 'link', label: `Make ${label} a link`, onSelect: add });
  const layoutToggle = (current, set) => (current === 'two'
    ? { icon: 'oneLine', label: 'Show on one line', onSelect: () => set('one') }
    : { icon: 'twoLines', label: 'Show on two lines', onSelect: () => set('two') });
  // The last child of a thread: its "Add …" button.
  const threadEnd = (tag, button) => h(tag, { class: 'thread-end' }, button);
  const addButton = (label, onClick, small = false) => h('button', { type: 'button', class: `add-btn ${small ? 'small' : ''}`, onclick: onClick }, icon('plus', small ? 12 : 14), label);

  // ---------- header ----------
  const contacts = h('ul', { class: 'rows contacts thread' },
    doc.header.contacts.map((c, i) => {
      const label = (CONTACT_TYPES[c.type]?.label || 'contact').toLowerCase();
      const linkOn = c.link != null;
      return h('li', { class: 'row', dataset: { row: c.id } },
        threadAdd('Add a contact above', () => {
          const id = uid();
          doc.header.contacts.splice(i, 0, { id, type: 'website', value: '' });
          restructure();
          focusLater(`[data-row="${id}"] textarea`);
        }),
        grip('contact'),
        h('select', {
          'aria-label': 'Contact type',
          onchange: (e) => { c.type = e.target.value; restructure(); },
        }, Object.entries(CONTACT_TYPES).map(([k, t]) => h('option', { value: k, selected: k === c.type }, t.label))),
        h('div', { class: 'stack' },
          lineField({
            value: c.value, placeholder: CONTACT_TYPES[c.type]?.placeholder,
            'aria-label': `${CONTACT_TYPES[c.type]?.label || 'Contact'} value`,
            oninput: (e) => { c.value = e.target.value; change(); },
          }),
          linkOn ? linkField(`${c.id}:link`, c.link, `the ${label}`, (v) => { c.link = v; change(); }, () => { delete c.link; restructure(); }) : null),
        kebab('Contact options', () => [
          ...moveItems(doc.header.contacts, i),
          '-',
          linkItem(linkOn, `the ${label}`, () => { c.link = ''; restructure(); focusLater(`[data-link-for="${c.id}:link"]`); }, () => { delete c.link; restructure(); }),
        ]),
        iconButton('close', 'Remove contact', () => { doc.header.contacts.splice(i, 1); restructure(); }));
    }),
    threadEnd('li', addButton('Add contact', () => {
      const id = uid();
      doc.header.contacts.push({ id, type: 'website', value: '' });
      restructure();
      focusLater(`[data-row="${id}"] textarea`);
    })));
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
      contacts));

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
        iconButton('copy', 'Duplicate section', () => {
          const copy = JSON.parse(JSON.stringify(s));
          copy.id = uid();
          (copy.items || []).forEach((it) => { it.id = uid(); });
          doc.sections.splice(index + 1, 0, copy);
          restructure();
        }),
        iconButton('trash', 'Delete section', () => {
          if (ctx.confirm(`Delete the “${s.title}” section? You can undo this.`)) { doc.sections.splice(index, 1); restructure(); }
        }),
        kebab(`${s.title || 'Section'} options`, () => [
          ...moveItems(doc.sections, index),
          '-',
          ...sectionLayoutItems(s, type),
        ]))),
    body);
  }

  // Section menu: put every entry or row on one line or two at once.
  function sectionLayoutItems(s, type) {
    if (type.kind !== 'entries' && type.kind !== 'keyvalue') return [];
    const items = s.items || [];
    const fallback = type.kind === 'entries' ? entryDefault : 'one';
    const eff = (it) => (it.layout === 'one' || it.layout === 'two' ? it.layout : fallback === 'two' ? 'two' : 'one');
    const all = (l) => items.length > 0 && items.every((it) => eff(it) === l);
    const set = (l) => { items.forEach((it) => { it.layout = l; }); restructure(); };
    return [
      { icon: 'oneLine', label: 'All on one line', checked: all('one'), onSelect: () => set('one') },
      { icon: 'twoLines', label: 'All on two lines', checked: all('two'), onSelect: () => set('two') },
      items.some((it) => it.layout) ? {
        icon: 'reset', label: 'Use the template’s layout',
        onSelect: () => { items.forEach((it) => { delete it.layout; }); restructure(); },
      } : null,
    ];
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

  // ---------- entries ----------
  function entriesEditor(s, type) {
    const f = type.fields;
    const noun = f.title.toLowerCase();
    const add = (at) => {
      const it = newItem(s.type in SECTION_TYPES ? s.type : 'custom');
      s.items.splice(at, 0, it);
      restructure();
      focusLater(`[data-entry="${it.id}"] .c-title textarea`);
    };
    const wrap = h('div', { class: 'entries thread' },
      s.items.map((it, i) => entryCard(s, f, it, i, () => add(i))),
      threadEnd('div', addButton(`Add ${noun}`, () => add(s.items.length))));
    sortable(wrap, { item: '.entry', handle: '.entry-grip', onMove: (a, c) => { moveItem(s.items, a, c); restructure(); } });
    return wrap;
  }

  function entryCard(s, f, it, i, addAbove) {
    const eff = it.layout === 'one' || it.layout === 'two' ? it.layout : entryDefault;
    const summary = [it.title, it.subtitle].filter(Boolean).join(' — ') || `New ${f.title.toLowerCase()}`;
    const titleName = f.title.toLowerCase();
    const subName = f.subtitle.toLowerCase();
    // Projects and the like always have a link field; others get one on request.
    const titleLink = !!(f.link || has(it.link) || it.linkOn);
    const subLink = it.subLink != null;
    const removeTitleLink = () => { it.link = ''; delete it.linkOn; restructure(); };
    const removeSubLink = () => { delete it.subLink; restructure(); };

    const cell = (cls, label, prop, opts = {}, extra = null) => h('div', { class: `cell ${cls}` },
      field(label, it[prop] || '', (v) => { it[prop] = v; change(); }, opts), extra);
    const fields = h('div', {
      class: `entry-fields lay-${eff === 'two' ? 'two' : 'one'}${eff === 'dateleft' ? ' date-first' : ''}${f.location ? '' : ' no-loc'}`,
    },
    cell('c-title', f.title, 'title', {}, titleLink
      ? linkField(`${it.id}:title`, it.link || '', `the ${titleName}`, (v) => { it.link = v; change(); }, f.link ? () => { it.link = ''; restructure(); } : removeTitleLink)
      : null),
    f.date ? cell('c-date', f.date, 'date', { placeholder: f.date === 'Dates' ? 'Jan 2022 – Present' : '' }) : null,
    cell('c-sub', f.subtitle, 'subtitle', {}, subLink
      ? linkField(`${it.id}:sub`, it.subLink, `the ${subName}`, (v) => { it.subLink = v; change(); }, removeSubLink)
      : null),
    f.location ? cell('c-loc', f.location, 'location') : null);

    let bullets = null;
    if (f.bullets) {
      it.bullets ||= [];
      bullets = h('ul', { class: 'rows bullets thread' },
        it.bullets.map((bl, bi) => bulletRow(it, bl, bi)),
        threadEnd('li', addButton('Add bullet', () => {
          it.bullets.push('');
          restructure();
          focusLater(`[data-entry="${it.id}"] .bullet-text`, it.bullets.length - 1);
        }, true)));
      sortable(bullets, { item: '.row', handle: '.grip', onMove: (a, c) => { moveItem(it.bullets, a, c); restructure(); } });
    }

    return h('div', { class: 'entry', dataset: { entry: it.id } },
      threadAdd(`Add a ${titleName} above`, addAbove),
      h('div', { class: 'entry-head' },
        h('span', { class: 'entry-grip grip', title: 'Drag to reorder entry', 'aria-hidden': 'true' }, icon('grip', 14)),
        h('span', { class: 'entry-summary' }, summary),
        iconButton('copy', 'Duplicate entry', () => {
          s.items.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(it)), id: uid() });
          restructure();
        }),
        iconButton('trash', 'Delete entry', () => { s.items.splice(i, 1); restructure(); }),
        kebab('Entry options', () => [
          ...moveItems(s.items, i),
          '-',
          layoutToggle(eff === 'two' ? 'two' : 'one', (l) => { it.layout = l; restructure(); }),
          '-',
          f.link ? null : linkItem(titleLink, `the ${titleName}`, () => { it.linkOn = true; restructure(); focusLater(`[data-link-for="${it.id}:title"]`); }, removeTitleLink),
          linkItem(subLink, `the ${subName}`, () => { it.subLink = ''; restructure(); focusLater(`[data-link-for="${it.id}:sub"]`); }, removeSubLink),
        ])),
      fields,
      bullets ? h('div', { class: 'subhead' }, 'Bullet points') : null,
      bullets);
  }

  function bulletRow(it, bl, bi) {
    const link = bulletLink(bl);
    const setText = (v) => {
      const cur = it.bullets[bi];
      if (cur && typeof cur === 'object') cur.text = v;
      else it.bullets[bi] = v;
      change();
    };
    const addLink = () => {
      it.bullets[bi] = { text: bulletText(it.bullets[bi]), link: '' };
      restructure();
      focusLater(`[data-link-for="${it.id}:b${bi}"]`);
    };
    const removeLink = () => { it.bullets[bi] = bulletText(it.bullets[bi]); restructure(); };
    const sel = `[data-entry="${it.id}"] .bullet-text`;
    return h('li', { class: 'row' },
      threadAdd('Add a bullet above', () => { it.bullets.splice(bi, 0, ''); restructure(); focusLater(sel, bi); }),
      grip('bullet'),
      h('div', { class: 'stack' },
        autosize(h('textarea', {
          class: 'bullet-text', rows: 1, value: bulletText(bl), 'aria-label': `Bullet ${bi + 1}`, placeholder: 'What did you do, and what changed because of it?',
          oninput: (e) => setText(e.target.value),
          onkeydown: (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              it.bullets.splice(bi + 1, 0, '');
              restructure();
              focusLater(sel, bi + 1);
            } else if (e.key === 'Backspace' && e.target.value === '' && it.bullets.length > 0) {
              e.preventDefault();
              it.bullets.splice(bi, 1);
              restructure();
              focusLater(sel, Math.max(0, bi - 1));
            }
          },
        })),
        link != null ? linkField(`${it.id}:b${bi}`, link, 'this bullet', (v) => { it.bullets[bi].link = v; change(); }, removeLink) : null),
      kebab('Bullet options', () => [
        ...moveItems(it.bullets, bi),
        '-',
        linkItem(link != null, 'this bullet', addLink, removeLink),
      ]),
      iconButton('close', 'Remove bullet', () => { it.bullets.splice(bi, 1); restructure(); }));
  }

  // ---------- key–value rows (skills, languages) ----------
  function keyValueEditor(s, type) {
    const add = (at) => {
      const it = newItem(s.type);
      s.items.splice(at, 0, it);
      restructure();
      focusLater(`[data-row="${it.id}"] textarea`);
    };
    const ul = h('ul', { class: 'rows kv thread' },
      s.items.map((it, i) => {
        const eff = it.layout === 'two' ? 'two' : 'one';
        const linkOn = it.link != null;
        const removeLink = () => { delete it.link; restructure(); };
        return h('li', { class: `row kv-row lay-${eff}`, dataset: { row: it.id } },
          threadAdd('Add a row above', () => add(i)),
          grip('row'),
          h('div', { class: 'kv-fields' },
            lineField({ class: 'kv-label', value: it.label, placeholder: type.labels.label, 'aria-label': type.labels.label, oninput: (e) => { it.label = e.target.value; change(); } }),
            h('div', { class: 'stack' },
              lineField({ class: 'kv-value', value: it.value, placeholder: type.labels.value, 'aria-label': type.labels.value, oninput: (e) => { it.value = e.target.value; change(); } }),
              linkOn ? linkField(`${it.id}:link`, it.link, 'this row', (v) => { it.link = v; change(); }, removeLink) : null)),
          kebab('Row options', () => [
            ...moveItems(s.items, i),
            '-',
            layoutToggle(eff, (l) => { it.layout = l; restructure(); }),
            '-',
            linkItem(linkOn, `the ${type.labels.value.toLowerCase()}`, () => { it.link = ''; restructure(); focusLater(`[data-link-for="${it.id}:link"]`); }, removeLink),
          ]),
          iconButton('close', 'Remove row', () => { s.items.splice(i, 1); restructure(); }));
      }),
      threadEnd('li', addButton('Add row', () => add(s.items.length))));
    sortable(ul, { item: '.row', handle: '.grip', onMove: (a, c) => { moveItem(s.items, a, c); restructure(); } });
    return ul;
  }

  // ---------- plain lists (interests, courses) ----------
  function listEditor(s) {
    const add = (at) => {
      const it = newItem(s.type);
      s.items.splice(at, 0, it);
      restructure();
      focusLater(`[data-row="${it.id}"] textarea`);
    };
    const ul = h('ul', { class: 'rows thread' },
      s.items.map((it, i) => {
        const linkOn = it.link != null;
        const removeLink = () => { delete it.link; restructure(); };
        return h('li', { class: 'row', dataset: { row: it.id } },
          threadAdd('Add an item above', () => add(i)),
          grip('item'),
          h('div', { class: 'stack' },
            lineField({ value: it.text, 'aria-label': `Item ${i + 1}`, oninput: (e) => { it.text = e.target.value; change(); } }),
            linkOn ? linkField(`${it.id}:link`, it.link, 'this item', (v) => { it.link = v; change(); }, removeLink) : null),
          kebab('Item options', () => [
            ...moveItems(s.items, i),
            '-',
            linkItem(linkOn, 'this item', () => { it.link = ''; restructure(); focusLater(`[data-link-for="${it.id}:link"]`); }, removeLink),
          ]),
          iconButton('close', 'Remove item', () => { s.items.splice(i, 1); restructure(); }));
      }),
      threadEnd('li', addButton('Add item', () => add(s.items.length))));
    sortable(ul, { item: '.row', handle: '.grip', onMove: (a, c) => { moveItem(s.items, a, c); restructure(); } });
    return [
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!s.inline, onchange: (e) => { s.inline = e.target.checked; restructure(); } }), 'Show on one line'),
      ul,
    ];
  }

  // After a PDF or picture import: say what happened and offer the original.
  const imp = b.imported;
  const importNote = imp && !imp.dismissed ? h('div', { class: 'banner import' },
    h('span', {},
      h('strong', {}, `Rebuilt from ${imp.from}. `),
      imp.ocr
        ? `The text was recognised from the picture${imp.confidence ? ` (${imp.confidence}% average confidence)` : ''}, so check names, numbers and dates. `
        : 'The words, sections and order were read from the PDF. ',
      b.style
        ? 'Its look (fonts, sizes, colours, spacing and columns) was measured and rebuilt as the “Original” template; you can switch to another one under Template.'
        : 'A PDF or picture does not contain its LaTeX, so the layout now comes from the closest template; pick another one under Template if you prefer.'),
    ctx.project.original ? h('button', { type: 'button', class: 'btn', onclick: () => ctx.showOriginal() }, 'Compare with original') : null,
    h('button', { type: 'button', class: 'btn ghost', onclick: () => { imp.dismissed = true; ctx.commit({ structural: true, silent: true }); } }, 'Dismiss'),
  ) : null;

  root.replaceChildren(...[
    importNote,
    h('p', { class: 'format-tip' }, 'Formatting: ', h('code', {}, '**bold**'), ' ', h('code', {}, '*italic*'), ' ', h('code', {}, '[text](url)'),
      h('span', { class: 'tip-more' }, ' · ⋮ on any item moves it, changes its layout or adds a link')),
    header,
    list,
    doc.sections.length ? null : h('p', { class: 'empty-note' }, 'No sections yet. Add one from “Add section” in the left panel.'),
  ].filter(Boolean));
}

function focusLater(selector, index = 0) {
  requestAnimationFrame(() => {
    const els = document.querySelectorAll(selector);
    els[index]?.focus();
  });
}
