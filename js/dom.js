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
  kebab: '<circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4l-1.1 1.1M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.1-1.1" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  unlink: '<path d="M9.5 14.5l-1.4 1.4a3 3 0 0 1-4.2-4.2l2.6-2.6M14.5 9.5l1.4-1.4a3 3 0 0 1 4.2 4.2l-2.6 2.6M4 4l16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  oneLine: '<rect x="3" y="9" width="8" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="13" y="9" width="8" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  twoLines: '<rect x="4" y="4" width="16" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="4" y="14" width="16" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  insertAbove: '<path d="M12 20V10M8 14l4-4 4 4M5 4h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  insertBelow: '<path d="M12 4v10M8 10l4 4 4-4M5 20h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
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

// ---------- kebab menu ----------
// A ⋮ button that opens a small menu of actions, each with an icon.
// items: [{ icon, label, onSelect, disabled, danger, checked } | '-' | null]
let openMenu = null;

export function closeMenu({ focus = false } = {}) {
  if (!openMenu) return;
  const { menu, btn, cleanup } = openMenu;
  openMenu = null;
  cleanup();
  menu.remove();
  btn.setAttribute('aria-expanded', 'false');
  btn.classList.remove('open');
  if (focus && btn.isConnected) btn.focus();
}

export function kebab(label, getItems, extra = {}) {
  const btn = h('button', {
    type: 'button', class: `icon-btn kebab ${extra.class || ''}`, title: label, 'aria-label': label,
    'aria-haspopup': 'menu', 'aria-expanded': 'false',
  }, icon('kebab', extra.size || 16));
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (openMenu?.btn === btn) closeMenu();
    else showMenu(btn, getItems().filter(Boolean), label);
  });
  btn.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && openMenu?.btn !== btn) {
      e.preventDefault();
      showMenu(btn, getItems().filter(Boolean), label);
    }
  });
  return btn;
}

function showMenu(btn, items, label) {
  closeMenu();
  // Separators only between groups that both have something in them.
  const cleaned = items.filter((it, i, a) => it !== '-' || (i > 0 && i < a.length - 1 && a[i - 1] !== '-'));
  const menu = h('div', { class: 'pop-menu', role: 'menu', 'aria-label': label },
    cleaned.map((it) => (it === '-'
      ? h('div', { class: 'pop-sep', role: 'separator' })
      : h('button', {
        type: 'button', role: it.checked != null ? 'menuitemcheckbox' : 'menuitem',
        'aria-checked': it.checked != null ? String(!!it.checked) : null,
        class: it.danger ? 'danger' : '', disabled: it.disabled, tabindex: '-1',
        onclick: (e) => { e.stopPropagation(); closeMenu(); it.onSelect(); },
      }, icon(it.icon, 15), h('span', { class: 'pop-label' }, it.label), it.checked ? icon('check', 14) : null))));
  document.body.append(menu);
  // Below the button (or above it near the bottom of the window), following
  // it while the page scrolls; closed once the button scrolls out of sight.
  const place = () => {
    const r = btn.getBoundingClientRect();
    if (!btn.isConnected || r.bottom < 0 || r.top > innerHeight) { closeMenu(); return; }
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const left = Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8));
    let top = r.bottom + 4;
    if (top + mh > innerHeight - 8 && r.top - mh - 4 > 8) top = r.top - mh - 4;
    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(8, top)}px`;
  };
  place();
  btn.setAttribute('aria-expanded', 'true');
  btn.classList.add('open');

  const buttons = () => [...menu.querySelectorAll('button:not([disabled])')];
  const move = (d) => {
    const bs = buttons();
    if (!bs.length) return;
    const i = bs.indexOf(document.activeElement);
    bs[(i + d + bs.length) % bs.length].focus();
  };
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Home') { e.preventDefault(); buttons()[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); buttons().at(-1)?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu({ focus: true }); }
    else if (e.key === 'Tab') closeMenu({ focus: true });
  });
  const outside = (e) => { if (!menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) closeMenu(); };
  const follow = (e) => { if (!menu.contains(e.target)) place(); };
  document.addEventListener('pointerdown', outside, true);
  addEventListener('scroll', follow, true);
  addEventListener('resize', follow);
  openMenu = {
    menu, btn,
    cleanup: () => {
      document.removeEventListener('pointerdown', outside, true);
      removeEventListener('scroll', follow, true);
      removeEventListener('resize', follow);
    },
  };
  buttons()[0]?.focus({ preventScroll: true });
}

// The "+" that sits on a thread line beside an item and adds a new one above it.
export function threadAdd(label, onClick) {
  return h('button', { type: 'button', class: 'thread-add', title: label, 'aria-label': label, onclick: onClick }, icon('plus', 10));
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
