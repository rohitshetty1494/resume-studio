// Tiny DOM helpers and a drag-and-drop list reorderer.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const ICONS = {
  grip: '<circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/>',
  up: '<path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  down: '<path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  close: '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.1 4M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  chevron: '<path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  more: '<circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/>',
};

export function icon(name, size = 16) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor">${ICONS[name]}</svg>`;
  return span;
}

export function iconButton(name, label, onClick, extra = {}) {
  return h('button', { type: 'button', class: `icon-btn ${extra.class || ''}`, title: label, 'aria-label': label, onclick: onClick, disabled: extra.disabled, 'aria-pressed': extra.pressed }, icon(name, extra.size || 16));
}

export function autosize(el) {
  el.classList.add('autosize');
  el.addEventListener('input', () => fitHeight(el));
  requestAnimationFrame(() => fitHeight(el));
  return el;
}

// Grows a textarea to show all of its text.
export function fitHeight(el) {
  if (!el.isConnected || !el.offsetParent) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}

// Re-fits every auto-sized field under `root`, e.g. after the pane is resized.
export function refitAll(root = document) {
  for (const el of root.querySelectorAll('textarea.autosize')) fitHeight(el);
}

// A one-line value that wraps onto more lines when it is long: a textarea
// that grows with its text, where Enter does not add a line break.
export function lineField(attrs = {}) {
  const el = autosize(h('textarea', { rows: 1, spellcheck: 'false', ...attrs, class: `line-field ${attrs.class || ''}`.trim() }));
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) e.preventDefault(); });
  el.addEventListener('input', () => {
    if (/[\r\n]/.test(el.value)) {
      const at = el.selectionStart;
      el.value = el.value.replace(/\s*[\r\n]+\s*/g, ' ');
      el.setSelectionRange(Math.min(at, el.value.length), Math.min(at, el.value.length));
    }
  }, { capture: true });
  return el;
}

// Drag-and-drop reordering for the direct children of `list` that match
// `item`; dragging starts only from an element matching `handle`.
let drag = null;

export function sortable(list, { item, handle, onMove }) {
  // Only the grip handles are draggable, so text in inputs stays selectable.
  for (const hnd of list.querySelectorAll(handle)) {
    const it = hnd.closest(item);
    if (it?.parentElement === list && !it.classList.contains('locked')) hnd.draggable = true;
  }
  list.addEventListener('dragstart', (e) => {
    const hnd = e.target.closest?.(handle);
    const it = hnd?.closest(item);
    if (!it || it.parentElement !== list) return;
    e.stopPropagation();
    drag = { list, el: it, from: [...list.children].filter((c) => c.matches(item)).indexOf(it) };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/x-resume-tile', '');
    const r = it.getBoundingClientRect();
    e.dataTransfer.setDragImage(it, e.clientX - r.left, e.clientY - r.top);
    requestAnimationFrame(() => it.classList.add('dragging'));
  });
  const clear = () => list.querySelectorAll(':scope > .drop-before, :scope > .drop-after').forEach((c) => c.classList.remove('drop-before', 'drop-after'));
  const targetIndex = (y) => {
    const items = [...list.children].filter((c) => c.matches(item));
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) return { i, el: items[i], before: true };
    }
    return { i: items.length, el: items[items.length - 1], before: false };
  };
  list.addEventListener('dragover', (e) => {
    if (!drag || drag.list !== list) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    clear();
    const t = targetIndex(e.clientY);
    t.el?.classList.add(t.before ? 'drop-before' : 'drop-after');
  });
  list.addEventListener('dragleave', (e) => { if (!list.contains(e.relatedTarget)) clear(); });
  list.addEventListener('drop', (e) => {
    if (!drag || drag.list !== list) return;
    e.preventDefault();
    e.stopPropagation();
    clear();
    let to = targetIndex(e.clientY).i;
    const from = drag.from;
    if (to > from) to--;
    if (to !== from) onMove(from, to);
  });
  list.addEventListener('dragend', (e) => {
    const it = e.target.closest?.(item);
    if (it) it.classList.remove('dragging');
    clear();
    if (drag?.list === list) drag = null;
  });
}

export function moveItem(arr, from, to) {
  if (to < 0 || to >= arr.length || from === to) return false;
  const [x] = arr.splice(from, 1);
  arr.splice(to, 0, x);
  return true;
}

export function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
