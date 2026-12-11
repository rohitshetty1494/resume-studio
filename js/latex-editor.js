// Editor for imported LaTeX documents. Each section of the source is a tile.
// "Fields" view edits only the text inside the LaTeX (macro arguments, bullets,
// plain text); "LaTeX" view edits the tile's source directly. Nothing outside
// what you edit is ever rewritten.

import { h, icon, iconButton, autosize, lineField, sortable, moveItem, kebab } from './dom.js';
import {
  extractFields, applyFieldEdit, isBalanced, refreshSectionTitle, latexToText, joinDocument, splitDocument,
} from './latex-import.js';
import { uid } from './sections.js';

// ctx: { project, commit({ structural }), confirm(msg), ui: { fullSource } }
export function renderLatex(root, ctx) {
  const L = ctx.project.latex;
  const doc = L.doc;
  const change = () => ctx.commit({ structural: false });
  const restructure = () => ctx.commit({ structural: true });
  L.views ||= {};

  if (ctx.ui.fullSource || !doc.structured) {
    const ta = h('textarea', {
      class: 'code full', spellcheck: 'false', 'aria-label': 'Full LaTeX source',
      value: joinDocument(doc),
      oninput: (e) => {
        L.doc = splitDocument(e.target.value);
        change();
      },
    });
    root.replaceChildren(...[
      doc.structured ? null : h('p', { class: 'banner warn' }, 'This file has no \\begin{document}, so it is shown as plain source.'),
      ta,
    ].filter(Boolean));
    return;
  }

  const sourceTile = (key, title, getText, setText, opts = {}) => {
    const collapsed = L.views[key + ':collapsed'] ?? opts.collapsed ?? false;
    const view = L.views[key] || opts.defaultView || 'fields';
    const head = h('div', { class: 'tile-head' },
      opts.grip ? h('span', { class: 'tile-grip grip', title: 'Drag to reorder section', 'aria-hidden': 'true' }, icon('grip', 16)) : null,
      opts.locked ? h('span', { class: 'lock', title: opts.lockReason }, icon('lock', 14)) : null,
      h('button', {
        type: 'button', class: 'icon-btn collapse', 'aria-expanded': String(!collapsed), 'aria-label': `${collapsed ? 'Expand' : 'Collapse'} ${title}`,
        onclick: () => { L.views[key + ':collapsed'] = !collapsed; ctx.commit({ structural: true, silent: true }); },
      }, icon('chevron', 14)),
      h('h3', { class: 'tile-title-static', dataset: { titleFor: key } }, title),
      opts.note ? h('span', { class: 'pin-note' }, opts.note) : null,
      h('div', { class: 'tile-actions' },
        opts.fieldsAllowed === false ? null : h('div', { class: 'seg', role: 'group', 'aria-label': 'Editing view' },
          h('button', { type: 'button', 'aria-pressed': String(view === 'fields'), onclick: () => { L.views[key] = 'fields'; ctx.commit({ structural: true, silent: true }); } }, 'Fields'),
          h('button', { type: 'button', 'aria-pressed': String(view === 'latex'), onclick: () => { L.views[key] = 'latex'; ctx.commit({ structural: true, silent: true }); } }, 'LaTeX')),
        ...(opts.actions || [])));
    let body = null;
    if (!collapsed) {
      body = h('div', { class: 'tile-body' });
      if (view === 'latex' || opts.fieldsAllowed === false) {
        body.append(autosize(h('textarea', {
          class: 'code', spellcheck: 'false', 'aria-label': `${title} LaTeX`, value: getText(),
          oninput: (e) => { setText(e.target.value); opts.onTextChange?.(); change(); },
        })));
      } else {
        body.append(fieldsView(key, getText, setText, opts));
      }
    }
    return h('section', {
      class: `tile ${opts.hidden ? 'is-hidden' : ''} ${collapsed ? 'is-collapsed' : ''} ${opts.locked ? 'locked' : ''} ${opts.pinned ? 'pinned' : ''}`,
      role: opts.grip ? 'listitem' : null, dataset: { section: key },
    }, head, body);
  };

  function fieldsView(key, getText, setText, opts) {
    const text = getText();
    const fields = extractFields(text, doc.sectionCmd);
    if (!fields.length) {
      return h('p', { class: 'empty-note' }, 'No editable text found here. Switch to the LaTeX view to edit this part.');
    }
    const wrap = h('div', { class: 'fields' });
    let card = null;
    let cardGroup = null;
    fields.forEach((f, idx) => {
      const value = text.slice(f.start, f.end);
      const multiline = value.includes('\n') || value.length > 70 || f.kind === 'bullet' || f.kind === 'text';
      const id = `lf-${uid()}`;
      const input = multiline
        ? autosize(h('textarea', { id, rows: 1, value, spellcheck: 'true' }))
        : lineField({ id, value, autocomplete: 'off' });
      input.addEventListener('input', () => {
        setText(applyFieldEdit(getText(), fields, idx, input.value));
        if (f.kind === 'title') {
          opts.onTextChange?.();
          const t = root.querySelector(`[data-title-for="${key}"]`);
          if (t) t.textContent = latexToText(input.value) || 'Untitled section';
        }
        change();
      });
      const label = f.kind === 'arg' ? `Argument ${f.label.split('·').pop().trim()}` : f.label;
      const row = h('div', { class: `field lf lf-${f.kind}` }, h('label', { for: id }, label), input);
      if (f.group) {
        if (cardGroup !== f.group) {
          card = h('div', { class: 'macro-card' }, h('div', { class: 'macro-name' }, h('code', {}, `\\${f.macro}`)));
          cardGroup = f.group;
          wrap.append(card);
        }
        card.append(row);
      } else {
        card = null;
        cardGroup = null;
        wrap.append(row);
      }
    });
    return wrap;
  }

  // ---------- preamble + header ----------
  const preamble = sourceTile('preamble', 'Document setup (preamble)', () => doc.preamble, (v) => { doc.preamble = v; }, {
    collapsed: true, fieldsAllowed: false, pinned: true, note: 'Packages, layout and macros',
  });
  const header = sourceTile('header', 'Header', () => doc.header, (v) => { doc.header = v; }, {
    pinned: true, note: 'Always at the top',
  });

  // ---------- sections ----------
  const list = h('div', { class: 'tiles', role: 'list', 'aria-label': 'Sections' });
  doc.sections.forEach((s, i) => {
    const locked = !isBalanced(s.body);
    const canMove = (to) => !locked && to >= 0 && to < doc.sections.length && isBalanced(doc.sections[to].body);
    list.append(sourceTile(s.id, s.title, () => s.body, (v) => { s.body = v; }, {
      grip: !locked,
      locked,
      lockReason: 'This section opens or closes a LaTeX environment shared with other sections (for example a column layout), so it stays in place.',
      hidden: s.hidden,
      onTextChange: () => refreshSectionTitle(doc, s),
      actions: [
        iconButton(s.hidden ? 'eyeOff' : 'eye', s.hidden ? 'Show in résumé' : 'Hide from résumé', () => { s.hidden = !s.hidden; restructure(); }, { pressed: String(!!s.hidden) }),
        iconButton('copy', 'Duplicate section', () => {
          const copy = { ...s, id: uid(), body: s.body.endsWith('\n') ? s.body : s.body + '\n' };
          doc.sections.splice(i + 1, 0, copy);
          restructure();
        }, { disabled: locked }),
        iconButton('trash', 'Delete section', () => {
          if (ctx.confirm(`Delete the “${s.title}” section? You can undo this.`)) { doc.sections.splice(i, 1); restructure(); }
        }, { disabled: locked }),
        kebab(`${s.title} options`, () => [
          { icon: 'up', label: 'Move up', disabled: !canMove(i - 1), onSelect: () => { if (canMove(i - 1) && moveItem(doc.sections, i, i - 1)) restructure(); } },
          { icon: 'down', label: 'Move down', disabled: !canMove(i + 1), onSelect: () => { if (canMove(i + 1) && moveItem(doc.sections, i, i + 1)) restructure(); } },
        ]),
      ],
    }));
  });
  sortable(list, {
    item: '.tile', handle: '.tile-grip',
    onMove: (from, to) => {
      if (!isBalanced(doc.sections[to].body)) return;
      moveItem(doc.sections, from, to);
      restructure();
    },
  });

  root.replaceChildren(...[
    h('p', { class: 'banner' },
      h('strong', {}, `Imported from ${L.mainPath}. `),
      L.edited ? 'Compiled from your source with your edits applied.' : 'Compiled exactly as uploaded; nothing has been rewritten.',
      L.wasFlattened ? ' Files pulled in with \\input were inlined so their sections can be reordered.' : ''),
    preamble,
    header,
    list,
    doc.sections.length ? null : h('p', { class: 'empty-note' }, 'No sections were detected. Use the LaTeX view, or “Full source” in the toolbar.'),
  ].filter(Boolean));
}
