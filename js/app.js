import { h, icon, download, refitAll } from './dom.js';
import { store } from './store.js';
import { SECTION_TYPES, newSection, sampleDoc, blankDoc, uid } from './sections.js';
import { TEMPLATES, ORIGINAL, renderTemplate } from './templates.js';
import { importProject, joinDocument, newSourceSection, isTextPath, splitDocument } from './latex-import.js';
import { compile, DEFAULT_ENDPOINT, bytesToBase64, isPublicEndpoint } from './compile.js';
import { quota } from './quota.js';
import { renderLiveHtml } from './live-preview.js';
import { Preview } from './preview.js';
import { renderBuilder } from './builder-editor.js';
import { renderLatex } from './latex-editor.js';
import { unzipSync, zipSync, strToU8 } from '../vendor/fflate/fflate.mjs';

const $ = (s) => document.querySelector(s);

const state = {
  projects: [],
  project: null,
  ui: { fullSource: false },
  history: [],
  future: [],
  lastPdf: null,
  lastSourceKey: null,
  settings: { endpoint: '' },
  previewMode: 'live',
  zoom: 'fit',
};

const preview = new Preview($('#preview-scroll'), $('#pages'));
const originalPreview = new Preview($('#original-scroll'), $('#original-pages'));

// ---------- helpers ----------

function toast(msg, kind = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.className = 'toast'; }, 3800);
}

const confirmBox = (msg) => window.confirm(msg);

function relTime(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}

const slug = (s) => (s || 'resume').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'resume';

function sourceOf(p) {
  if (p.kind === 'builder') return renderTemplate(p.builder.doc, p.builder.template, { accent: p.builder.accent, style: p.builder.style });
  return joinDocument(p.latex.doc);
}

// The "Original" template exists only for résumés read from a PDF or picture.
const hasOriginalLook = (b) => b.template === 'original' && !!b.style;
function templateName(b) {
  return hasOriginalLook(b) ? ORIGINAL.name : TEMPLATES[b.template]?.name || 'Classic';
}
function defaultAccent(b) {
  if (hasOriginalLook(b)) return b.style.accent && b.style.accent !== '#000000' ? b.style.accent : '#000000';
  return (TEMPLATES[b.template] || TEMPLATES.classic).defaultAccent;
}

function describe(p) {
  return p.kind === 'builder'
    ? `${p.original ? `From ${p.builder.imported?.ocr ? 'picture' : 'PDF'}` : 'Builder'} · ${templateName(p.builder)}`
    : `LaTeX · ${p.latex.compiler}`;
}

// ---------- persistence & history ----------

let saveTimer;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 350);
}
async function save() {
  clearTimeout(saveTimer);
  if (!state.project) return;
  state.project.updatedAt = Date.now();
  await store.putProject(state.project);
  const i = state.projects.findIndex((p) => p.id === state.project.id);
  if (i >= 0) state.projects[i] = state.project;
  renderFileList();
}

const snapshot = () => JSON.stringify(state.project);
let historyTimer;
let pendingSnapshot = null;
function recordHistory(before) {
  // Typing is grouped into one undo step per pause.
  if (pendingSnapshot == null) pendingSnapshot = before;
  clearTimeout(historyTimer);
  historyTimer = setTimeout(flushHistory, 600);
}
function flushHistory() {
  clearTimeout(historyTimer);
  if (pendingSnapshot != null && pendingSnapshot !== snapshot()) {
    state.history.push(pendingSnapshot);
    if (state.history.length > 100) state.history.shift();
    state.future = [];
  }
  pendingSnapshot = null;
  updateUndoButtons();
}
let lastSnapshot = null;

function commit({ structural = false, silent = false } = {}) {
  const p = state.project;
  if (!silent) {
    recordHistory(lastSnapshot);
    if (p.kind === 'latex') p.latex.edited = true;
  }
  lastSnapshot = snapshot();
  scheduleSave();
  if (structural) renderEditor();
  if (p.kind === 'builder' && (!silent || structural)) renderLive();
  if (!silent) scheduleCompile();
  if (structural) renderSidebarPanels();
  updateToolbar();
}

function undo() {
  flushHistory();
  if (!state.history.length) return;
  state.future.push(snapshot());
  restore(state.history.pop());
}
function redo() {
  if (!state.future.length) return;
  state.history.push(snapshot());
  restore(state.future.pop());
}
function restore(json) {
  const p = JSON.parse(json);
  state.project = p;
  lastSnapshot = json;
  scheduleSave();
  renderAll();
  scheduleCompile(0);
}
function updateUndoButtons() {
  $('#btn-undo').disabled = !state.history.length && pendingSnapshot == null;
  $('#btn-redo').disabled = !state.future.length;
}

// ---------- live preview (builder résumés) ----------

let liveFrame = 0;
function renderLive() {
  cancelAnimationFrame(liveFrame);
  liveFrame = requestAnimationFrame(() => {
    const p = state.project;
    if (!p || p.kind !== 'builder') return;
    const page = renderLiveHtml(p.builder.doc, p.builder.template, p.builder.accent, p.builder.style);
    const holder = $('#live-scale');
    holder.replaceChildren(page);
    fitLive();
  });
}

function fitLive() {
  const holder = $('#live-scale');
  const page = holder.firstElementChild;
  if (!page || $('#live-scroll').hidden) return;
  const natural = page.offsetWidth;
  const avail = $('#live-scroll').clientWidth - 48;
  const scale = state.zoom === 'fit' ? Math.max(0.3, Math.min(3, avail / natural)) : state.zoom * (72 / 96);
  holder.style.transform = `scale(${scale})`;
  holder.style.width = `${natural}px`;
  holder.parentElement.style.height = `${page.offsetHeight * scale + 48}px`;
  holder.parentElement.style.width = `${Math.max(natural * scale + 48, 0)}px`;
  const pages = Math.max(1, Math.ceil((page.scrollHeight - 2) / page.offsetHeight));
  if (state.previewMode === 'live') $('#page-count').textContent = `≈ ${pages} page${pages === 1 ? '' : 's'}`;
}
new ResizeObserver(() => fitLive()).observe($('#live-scroll'));

// ---------- resizable editor / preview ----------

const SPLIT_KEY = 'resume-studio:split';
const MIN_PANE = 320;
function applySplit(ratio) {
  const app = $('.app');
  if (ratio == null) {
    app.style.removeProperty('--editor-fr');
    app.style.removeProperty('--preview-fr');
  } else {
    app.style.setProperty('--editor-fr', `${ratio}fr`);
    app.style.setProperty('--preview-fr', `${1 - ratio}fr`);
  }
  $('#splitter').setAttribute('aria-valuenow', String(Math.round((ratio ?? 0.49) * 100)));
}
function splitBounds() {
  const ed = $('.editor-pane').getBoundingClientRect();
  const pv = $('.preview-pane').getBoundingClientRect();
  const total = ed.width + pv.width;
  return { left: ed.left, total, min: Math.min(0.45, MIN_PANE / total), max: Math.max(0.55, 1 - MIN_PANE / total) };
}
function setSplit(ratio, persist = true) {
  const b = splitBounds();
  const r = Math.max(b.min, Math.min(b.max, ratio));
  applySplit(r);
  if (persist) localStorage.setItem(SPLIT_KEY, String(r));
}
{
  const saved = parseFloat(localStorage.getItem(SPLIT_KEY));
  if (saved > 0 && saved < 1) applySplit(saved);
  const bar = $('#splitter');
  bar.setAttribute('aria-valuemin', '20');
  bar.setAttribute('aria-valuemax', '80');
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('dragging-split');
    document.body.classList.add('resizing');
    const b = splitBounds();
    const move = (ev) => setSplit((ev.clientX - b.left) / b.total);
    const up = () => {
      bar.classList.remove('dragging-split');
      document.body.classList.remove('resizing');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
      refitAll($('#editor'));
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  });
  bar.addEventListener('dblclick', () => { localStorage.removeItem(SPLIT_KEY); applySplit(null); });
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const b = splitBounds();
    const now = $('.editor-pane').getBoundingClientRect().width / b.total;
    setSplit(now + (e.key === 'ArrowLeft' ? -0.03 : 0.03));
  });
}

// Long values wrap, so field heights change when the editor's width does.
{
  let lastWidth = 0;
  new ResizeObserver(([entry]) => {
    const w = Math.round(entry.contentRect.width);
    if (w === lastWidth) return;
    lastWidth = w;
    refitAll($('#editor'));
  }).observe($('#editor-scroll'));
}

function setPreviewMode(mode) {
  const p = state.project;
  if (mode === 'original' && !p?.original) mode = 'live';
  if (p?.kind !== 'builder' && mode !== 'original') mode = 'pdf';
  state.previewMode = mode;
  $('#preview-seg').hidden = p?.kind !== 'builder';
  $('#btn-original').hidden = !p?.original;
  document.querySelectorAll('#preview-seg [data-preview]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preview === mode)));
  $('#live-scroll').hidden = mode !== 'live';
  $('#preview-scroll').hidden = mode !== 'pdf';
  $('#original-scroll').hidden = mode !== 'original';
  if (mode === 'live') {
    renderLive();
  } else if (mode === 'original') {
    showOriginal();
  } else {
    $('#page-count').textContent = preview.pageCount ? `${preview.pageCount} page${preview.pageCount === 1 ? '' : 's'}` : '';
    // Looking at the PDF is a request to see it current.
    if (pdfStale()) runCompile({ manual: true });
  }
}

// ---------- the uploaded original (PDF and picture imports) ----------

let originalFor = null;
const IMG_PAGE_PT = 600; // pictures are zoomed as if they were a page this wide

function base64Bytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function showOriginal() {
  const p = state.project;
  const files = p?.original?.files || [];
  $('#page-count').textContent = files.length ? 'Your upload' : '';
  if (originalFor === p.id) { fitOriginalImages(); return; }
  originalFor = p.id;
  const pdf = files.find((f) => /pdf/i.test(f.type) || /\.pdf$/i.test(f.name));
  try {
    if (pdf) {
      await originalPreview.show(base64Bytes(pdf.base64).buffer);
      if (state.zoom !== 'fit') originalPreview.setZoom(state.zoom);
    } else {
      originalPreview.clear();
      $('#original-pages').replaceChildren(...files.map((f, i) => h('img', {
        class: 'original-img', src: `data:${f.type || 'image/png'};base64,${f.base64}`,
        alt: files.length > 1 ? `Uploaded picture ${i + 1} of ${files.length}` : 'Uploaded picture',
        onload: fitOriginalImages,
      })));
      fitOriginalImages();
    }
  } catch (err) {
    console.error(err);
    $('#original-pages').replaceChildren(h('p', { class: 'empty-note' }, 'The original file could not be shown.'));
  }
}

function fitOriginalImages() {
  const avail = $('#original-scroll').clientWidth - 48;
  for (const img of document.querySelectorAll('#original-pages .original-img')) {
    img.style.width = `${Math.max(120, state.zoom === 'fit' ? avail : IMG_PAGE_PT * state.zoom)}px`;
  }
}
new ResizeObserver(() => { if (state.previewMode === 'original') fitOriginalImages(); }).observe($('#original-scroll'));

// ---------- compiling ----------
//
// The free public compiler has a strict fair-use quota (see quota.js), so PDF
// builds are paced: they run after a pause in editing, no faster than the
// quota allows, and never retried in a loop. A self-hosted compiler is used
// without pacing.

const usingPublic = () => isPublicEndpoint(state.settings.endpoint);
let compileTimer;
let tickTimer;

function compileKey(p) {
  const compiler = p.kind === 'builder' ? 'pdflatex' : p.latex.compiler;
  const resources = p.kind === 'latex' ? p.latex.resources : [];
  return `${compiler}\n${resources.map((r) => r.path + ':' + (r.text?.length ?? r.base64?.length)).join(',')}\n${sourceOf(p)}`;
}
const pdfStale = () => !!state.project && (!state.lastPdf || compileKey(state.project) !== state.lastSourceKey);

function scheduleCompile(idle) {
  clearTimeout(compileTimer);
  clearInterval(tickTimer);
  if (!state.project) return;
  if (!pdfStale()) { setStatus('ok', 'PDF up to date'); showErrors(null); return; }
  if (compileKey(state.project) === state.lastFailedKey) return;
  const builderLive = state.project.kind === 'builder' && state.previewMode !== 'pdf'; // PDF not on screen
  const pause = idle ?? (usingPublic() ? (builderLive ? 4000 : 2500) : 900);
  const at = Date.now() + pause;
  const next = usingPublic() ? quota.nextAllowed({ auto: true }) : { at: 0, wait: 0 };
  const when = Math.max(at, next.at);
  const show = () => {
    const secs = Math.ceil((when - Date.now()) / 1000);
    if (secs <= Math.ceil(pause / 1000)) setStatus('pending', builderLive ? 'PDF will update' : 'Changes pending…');
    else if (next.reason === 'pace') setStatus('wait', `PDF updates in ${fmtWait(secs)}`);
    else setStatus('wait', `PDF paused: free compiler limit, ${fmtWait(secs)}`);
  };
  show();
  if (when - Date.now() > pause) tickTimer = setInterval(show, 1000);
  compileTimer = setTimeout(() => { clearInterval(tickTimer); runCompile({ auto: true }); }, when - Date.now());
}

function fmtWait(secs) {
  if (secs < 60) return `${secs} s`;
  if (secs < 3600) return `${Math.ceil(secs / 60)} min`;
  return `${Math.round(secs / 360) / 10} h`;
}

function setStatus(kind, text) {
  const el = $('#compile-status');
  el.dataset.kind = kind;
  el.querySelector('.label').textContent = text;
}

function updateQuotaInfo() {
  const info = $('#quota-info');
  if (!usingPublic()) { info.textContent = `Using your compile server: ${state.settings.endpoint}`; return; }
  const u = quota.usage();
  const hour = u.find((w) => w.name === 'hour');
  const day = u.find((w) => w.name === 'day');
  const blocked = quota.blockedUntil() - Date.now();
  info.textContent = blocked > 0
    ? `The public compiler asked this browser to wait ${fmtWait(Math.ceil(blocked / 1000))}.`
    : `Public compiler: about ${Math.max(0, hour.remaining)} of ${hour.limit} PDFs left this hour, ${Math.max(0, day.remaining)} today (counted in this browser).`;
}

// One compile at a time: edits made while compiling trigger one follow-up.
let compiling = false;
let rerunQueued = null;

async function runCompile({ manual = false, auto = false } = {}) {
  if (compiling) {
    rerunQueued = { manual: manual || !!rerunQueued?.manual, auto: !manual };
    return;
  }
  clearTimeout(compileTimer);
  clearInterval(tickTimer);
  const p = state.project;
  if (!p) return;
  const key = compileKey(p);
  if (state.lastPdf && key === state.lastSourceKey) { setStatus('ok', 'PDF up to date'); showErrors(null); return; }
  if (!manual && key === state.lastFailedKey) return;
  if (usingPublic()) {
    const next = quota.nextAllowed({ auto: !manual });
    if (next.wait > 0) {
      if (auto) { scheduleCompile(0); return; }
      setStatus('wait', `PDF paused: free compiler limit, ${fmtWait(Math.ceil(next.wait / 1000))}`);
      toast(`The free compiler's ${next.reason === 'blocked' ? 'pause' : next.reason + ' limit'} is reached. The PDF can update again in ${fmtWait(Math.ceil(next.wait / 1000))}${state.project.kind === 'builder' ? '; the Live view keeps working' : ''}.`, 'warn');
      scheduleCompile(0);
      return;
    }
    quota.record();
  }
  compiling = true;
  setStatus('busy', 'Building PDF…');
  const source = sourceOf(p);
  try {
    const result = await compile({
      source,
      compiler: p.kind === 'builder' ? 'pdflatex' : p.latex.compiler,
      resources: p.kind === 'latex' ? p.latex.resources : [],
      mainPath: p.kind === 'latex' ? p.latex.mainPath : 'main.tex',
      endpoint: state.settings.endpoint || DEFAULT_ENDPOINT,
    });
    if (state.project !== p) return;
    if (result.quota) {
      quota.block(result.quota.retryAfter);
      showErrors(result, source);
      scheduleCompile(0);
      return;
    }
    if (rerunQueued) return;
    if (result.ok) {
      state.lastSourceKey = key;
      state.lastPdf = result.pdf;
      $('#preview-empty').hidden = true;
      try {
        await preview.show(result.pdf);
      } catch (err) {
        console.error(err);
        setStatus('error', 'Preview failed');
        return;
      }
      setStatus('ok', `PDF built in ${(result.ms / 1000).toFixed(1)} s`);
      if (state.previewMode === 'pdf') $('#page-count').textContent = `${preview.pageCount} page${preview.pageCount === 1 ? '' : 's'}`;
      showErrors(null);
    } else {
      if (!result.network) state.lastFailedKey = key;
      setStatus('error', result.network ? 'Offline' : 'LaTeX error');
      if (!state.lastPdf) $('#preview-empty').hidden = true;
      showErrors(result, source);
    }
  } finally {
    compiling = false;
    updateQuotaInfo();
    if (rerunQueued) {
      const next = rerunQueued;
      rerunQueued = null;
      if (next.manual) runCompile({ manual: true }); else scheduleCompile();
    }
  }
}

// Finds which tile holds a line of the compiled source.
function locateLine(source, line) {
  const p = state.project;
  if (!line) return null;
  if (p.kind === 'builder') {
    const lines = source.split('\n').slice(0, line);
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = lines[i].match(/^% ---- (.*) ----$/);
      if (m) {
        const s = p.builder.doc.sections.find((x) => !x.hidden && x.title.replace(/\n/g, ' ') === m[1]);
        if (s) return { id: s.id, title: s.title };
      }
    }
    return null;
  }
  const doc = p.latex.doc;
  if (!doc.structured) return null;
  let off = 0;
  for (let i = 1; i < line; i++) {
    off = source.indexOf('\n', off) + 1;
    if (off === 0) return null;
  }
  let at = doc.preamble.length;
  if (off < at) return { id: 'preamble', title: 'Document setup' };
  at += doc.header.length;
  if (off < at) return { id: 'header', title: 'Header' };
  for (const s of doc.sections.filter((x) => !x.hidden)) {
    at += s.body.length + (s.body.endsWith('\n') ? 0 : 1);
    if (off < at) return { id: s.id, title: s.title };
  }
  return null;
}

function showErrors(result, source) {
  const panel = $('#error-panel');
  if (!result) { panel.hidden = true; panel.replaceChildren(); return; }
  const items = result.errors.map((e) => {
    const where = locateLine(source, e.line);
    return h('li', {},
      h('div', { class: 'err-msg' }, e.message),
      e.context ? h('code', { class: 'err-ctx' }, e.context) : null,
      h('div', { class: 'err-meta' },
        e.line ? `Line ${e.line}` : '',
        where ? h('button', { type: 'button', class: 'link', onclick: () => revealTile(where.id) }, `Go to ${where.title}`) : null));
  });
  const quotaHelp = result.quota ? h('li', {},
    h('div', { class: 'err-msg' }, `The PDF will update again in ${fmtWait(result.quota.retryAfter)}.`),
    h('div', { class: 'err-ctx' }, state.project.kind === 'builder'
      ? 'Your edits are saved and the Live view keeps updating. For unlimited PDFs, set your own compile server in the settings (gear icon).'
      : 'Your edits are saved. For unlimited PDFs, set your own compile server in the settings (gear icon).')) : null;
  panel.replaceChildren(
    h('div', { class: 'err-head' },
      h('strong', {}, result.quota ? 'Free compiler limit reached' : result.network ? 'Could not compile' : 'LaTeX could not build the PDF'),
      h('span', {}, state.lastPdf ? 'The preview shows the last version that compiled.' : ''),
      result.log ? h('button', {
        type: 'button', class: 'btn small',
        onclick: () => download(`${slug(state.project.name)}.log`, result.log, 'text/plain'),
      }, 'Download log') : null,
      h('button', { type: 'button', class: 'btn small', onclick: () => runCompile({ manual: true }) }, 'Retry')),
    h('ul', { class: 'err-list' }, items, quotaHelp));
  panel.hidden = false;
}

function revealTile(id) {
  const p = state.project;
  if (p.kind === 'latex') {
    state.ui.fullSource = false;
    p.latex.views ||= {};
    p.latex.views[id + ':collapsed'] = false;
    p.latex.views[id] = 'latex';
  } else {
    const s = p.builder.doc.sections.find((x) => x.id === id);
    if (s) s.collapsed = false;
  }
  renderEditor();
  updateToolbar();
  const el = document.querySelector(`[data-section="${CSS.escape(id)}"]`);
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1400);
  }
}

// ---------- rendering ----------

function renderAll() {
  setPreviewMode(state.project?.kind === 'builder' ? state.previewMode : 'pdf');
  renderFileList();
  renderSidebarPanels();
  renderEditor();
  updateToolbar();
}

function renderEditor() {
  const root = $('#editor');
  const scroller = $('#editor-scroll');
  const top = scroller.scrollTop;
  const active = document.activeElement;
  const activeKey = active?.id;
  if (!state.project) { root.replaceChildren(); return; }
  const ctx = {
    project: state.project, commit, confirm: confirmBox, ui: state.ui,
    showOriginal: () => { setPreviewMode('original'); showPreviewOnMobile(); },
  };
  if (state.project.kind === 'builder') renderBuilder(root, ctx);
  else renderLatex(root, ctx);
  scroller.scrollTop = top;
  if (activeKey && document.getElementById(activeKey) == null) active?.blur?.();
}

function updateToolbar() {
  const p = state.project;
  if (!p) return;
  const name = $('#doc-name');
  if (document.activeElement !== name) name.value = p.name;
  $('#mode-badge').textContent = p.kind === 'builder' ? 'Builder' : `LaTeX · ${p.latex.compiler}`;
  const fs = $('#btn-full-source');
  fs.hidden = p.kind !== 'latex';
  fs.setAttribute('aria-pressed', String(state.ui.fullSource));
  $('#btn-convert').hidden = p.kind !== 'builder';
  updateUndoButtons();
}

// The first-run sample résumé. Older saves have no flag, so its name counts too.
const isStarter = (p) => !!p.starter || (p.kind === 'builder' && !p.original && p.name === 'Sample résumé' && p.starter !== false);

function renderFileList() {
  // Zero state (only the sample): large New/Upload buttons. Once a résumé has
  // been made or uploaded, they shrink to icons beside the panel title.
  const zero = state.projects.every(isStarter);
  $('#files-start').hidden = !zero;
  $('#files-tools').hidden = zero;
  const ul = $('#file-list');
  ul.replaceChildren(...state.projects.map((p) => {
    const active = state.project?.id === p.id;
    return h('li', { class: `file ${active ? 'active' : ''}` },
      h('button', {
        type: 'button', class: 'file-open', 'aria-current': active ? 'true' : null,
        onclick: () => openProject(p.id),
      },
      h('span', { class: 'file-name' }, p.name),
      h('span', { class: 'file-meta' }, `${describe(p)} · ${relTime(p.updatedAt)}`)),
      h('details', { class: 'menu' },
        h('summary', { 'aria-label': `Actions for ${p.name}`, title: 'More actions' }, icon('more', 16)),
        h('div', { class: 'menu-pop' },
          h('button', { type: 'button', onclick: (e) => { e.target.closest('details').open = false; renameProject(p.id); } }, 'Rename'),
          h('button', { type: 'button', onclick: (e) => { e.target.closest('details').open = false; duplicateProject(p.id); } }, 'Duplicate'),
          h('button', { type: 'button', onclick: async (e) => { e.target.closest('details').open = false; const x = await store.getProject(p.id); download(`${slug(x.name)}.resume.json`, JSON.stringify(x, null, 2), 'application/json'); } }, 'Save backup (.json)'),
          h('button', { type: 'button', class: 'danger', onclick: (e) => { e.target.closest('details').open = false; deleteProject(p.id); } }, 'Delete'))));
  }));
  if (!state.projects.length) ul.append(h('li', { class: 'empty-note' }, 'No résumés yet.'));
}

// Section library + template panel (left sidebar)
function renderSidebarPanels() {
  renderLibrary();
  renderTemplatePanel();
}

function renderLibrary() {
  const q = $('#section-search').value.trim().toLowerCase();
  const p = state.project;
  const used = new Set(p?.kind === 'builder' ? p.builder.doc.sections.map((s) => s.type) : []);
  const usedTitles = new Set(p?.kind === 'latex' ? p.latex.doc.sections.map((s) => s.title.toLowerCase()) : []);
  const entries = Object.entries(SECTION_TYPES).filter(([k, t]) =>
    !q || t.label.toLowerCase().includes(q) || t.keywords.includes(q) || t.description.toLowerCase().includes(q) || k.includes(q));
  const ul = $('#section-library');
  ul.replaceChildren(...entries.map(([k, t]) => {
    const already = used.has(k) || usedTitles.has(t.label.toLowerCase());
    return h('li', {},
      h('button', { type: 'button', class: 'lib-item', onclick: () => addSection(k) },
        h('span', { class: 'lib-icon', 'aria-hidden': 'true' }, t.icon),
        h('span', { class: 'lib-text' },
          h('span', { class: 'lib-name' }, t.label, already && k !== 'custom' ? h('span', { class: 'lib-used' }, 'in use') : null),
          h('span', { class: 'lib-desc' }, t.description)),
        h('span', { class: 'lib-add', 'aria-hidden': 'true' }, icon('plus', 14))));
  }));
  if (!entries.length) {
    ul.append(h('li', { class: 'empty-note' }, `No section matches “${q}”. `,
      h('button', { type: 'button', class: 'link', onclick: () => addSection('custom', $('#section-search').value.trim()) }, `Add “${$('#section-search').value.trim()}” as a custom section`)));
  }
}

function addSection(type, customTitle) {
  const p = state.project;
  if (!p) return;
  const t = SECTION_TYPES[type];
  let id;
  if (p.kind === 'builder') {
    const s = newSection(type);
    if (customTitle) s.title = customTitle;
    p.builder.doc.sections.push(s);
    id = s.id;
  } else {
    if (!p.latex.doc.structured) { toast('This file has no sections to add to. Edit it in Full source.', 'warn'); return; }
    const s = newSourceSection(p.latex.doc, customTitle || t.label, t.kind);
    p.latex.doc.sections.push(s);
    p.latex.views ||= {};
    p.latex.views[s.id] = 'latex';
    state.ui.fullSource = false;
    id = s.id;
  }
  commit({ structural: true });
  $('#section-search').value = '';
  renderLibrary();
  toast(`Added “${customTitle || t.label}”. Drag it or use the arrows to move it.`);
  revealTile(id);
}

function renderTemplatePanel() {
  const panel = $('#template-body');
  const p = state.project;
  if (!p) { panel.replaceChildren(); return; }
  if (p.kind === 'latex') {
    $('#template-heading').textContent = 'Document';
    panel.replaceChildren(
      h('p', { class: 'hint' }, 'The layout comes from your uploaded LaTeX, so it is reproduced exactly.'),
      h('label', { class: 'field' }, h('span', {}, 'Compiler'),
        h('select', {
          onchange: (e) => { p.latex.compiler = e.target.value; commit({ structural: true }); },
        }, ['pdflatex', 'xelatex', 'lualatex'].map((c) => h('option', { value: c, selected: c === p.latex.compiler }, c)))),
      h('div', { class: 'subhead' }, `Project files (${p.latex.resources.length + 1})`),
      h('ul', { class: 'res-list' },
        h('li', {}, h('code', {}, p.latex.mainPath), h('span', { class: 'res-tag' }, 'main')),
        p.latex.resources.map((r, i) => h('li', {}, h('code', {}, r.path),
          h('button', {
            type: 'button', class: 'icon-btn', 'aria-label': `Remove ${r.path}`, title: 'Remove file',
            onclick: () => { if (confirmBox(`Remove ${r.path} from the project?`)) { p.latex.resources.splice(i, 1); commit({ structural: true }); } },
          }, icon('close', 12))))),
      h('button', { type: 'button', class: 'add-btn', onclick: () => pickFiles('add') }, icon('plus', 14), 'Add files (class, fonts, images)'));
    return;
  }
  $('#template-heading').textContent = 'Template';
  const b = p.builder;
  const accent = b.accent || defaultAccent(b);
  const originalCard = b.style ? h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(b.template === 'original'), class: 'tpl-card tpl-original', title: ORIGINAL.description,
    onclick: () => { b.template = 'original'; b.accent = null; commit({ structural: true }); },
  },
  b.style.thumb ? h('img', { src: b.style.thumb, alt: '' }) : h('span', { class: 'tpl-ph' }, 'Aa'),
  h('span', {}, 'Original')) : null;
  panel.replaceChildren(
    h('div', { class: 'tpl-grid', role: 'radiogroup', 'aria-label': 'Template' },
      originalCard,
      Object.values(TEMPLATES).map((t) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(b.template === t.id), class: 'tpl-card', title: t.description,
        onclick: () => { b.template = t.id; b.accent = null; commit({ structural: true }); },
      },
      h('img', { src: `thumbs/${t.id}.png`, alt: '', loading: 'lazy' }),
      h('span', {}, t.name)))),
    h('div', { class: 'accent-row' },
      h('span', { class: 'subhead' }, 'Accent colour'),
      ['#000000', '#1F5F8B', '#2F6B4F', '#8A3B2E', '#6B4C9A', '#B4532A'].map((c) => h('button', {
        type: 'button', class: 'swatch', style: { background: c }, 'aria-label': `Accent ${c}`, 'aria-pressed': String(accent.toUpperCase() === c),
        onclick: () => { b.accent = c; commit({ structural: true }); },
      })),
      h('input', {
        type: 'color', value: accent.length === 7 ? accent : '#000000', 'aria-label': 'Custom accent colour',
        onchange: (e) => { b.accent = e.target.value.toUpperCase(); commit({ structural: true }); },
      })));
}

// ---------- projects ----------

function newProjectRecord(fields) {
  const now = Date.now();
  return { id: uid() + uid(), createdAt: now, updatedAt: now, ...fields };
}

async function addProject(p) {
  await store.putProject(p);
  state.projects.unshift(p);
  await openProject(p.id);
}

async function openProject(id) {
  if (state.project?.id === id) return;
  await save();
  flushHistory();
  const p = await store.getProject(id);
  if (!p) return;
  state.project = p;
  state.history = [];
  state.future = [];
  pendingSnapshot = null;
  lastSnapshot = snapshot();
  state.ui.fullSource = false;
  state.lastPdf = null;
  state.lastSourceKey = null;
  state.lastFailedKey = null;
  state.previewMode = p.kind === 'builder' ? 'live' : 'pdf';
  preview.clear();
  originalPreview.clear();
  originalFor = null;
  $('#preview-empty').hidden = false;
  $('#page-count').textContent = '';
  showErrors(null);
  await store.setMeta('lastOpen', id);
  renderAll();
  closeSidebarOnMobile();
  scheduleCompile(0);
}

async function renameProject(id) {
  const p = id === state.project?.id ? state.project : await store.getProject(id);
  const name = window.prompt('Rename résumé', p.name);
  if (!name?.trim()) return;
  p.name = name.trim();
  if (p === state.project) { commit({ silent: true }); await save(); } else { await store.putProject(p); }
  state.projects = await store.listProjects();
  renderFileList();
  updateToolbar();
}

async function duplicateProject(id) {
  if (state.project?.id === id) await save();
  const p = await store.getProject(id);
  const copy = { ...JSON.parse(JSON.stringify(p)), id: uid() + uid(), name: `${p.name} (copy)`, createdAt: Date.now(), updatedAt: Date.now(), starter: false };
  await addProject(copy);
  toast('Duplicated.');
}

async function deleteProject(id) {
  const p = state.projects.find((x) => x.id === id);
  if (!confirmBox(`Delete “${p?.name}”? This cannot be undone.`)) return;
  await store.deleteProject(id);
  state.projects = state.projects.filter((x) => x.id !== id);
  if (state.project?.id === id) {
    state.project = null;
    if (state.projects.length) await openProject(state.projects[0].id);
    else await createBuilder({ name: 'Sample résumé', start: 'sample', template: 'classic', starter: true });
  }
  renderFileList();
}

async function createBuilder({ name, start, template, starter = false }) {
  const p = newProjectRecord({
    name: name || 'Untitled résumé',
    starter,
    kind: 'builder',
    builder: { doc: start === 'blank' ? blankDoc() : sampleDoc(), template: template || 'classic', accent: null },
  });
  await addProject(p);
}

// ---------- uploads ----------

const decoder = new TextDecoder('utf-8', { fatal: true });
function decodeText(bytes) {
  try { return decoder.decode(bytes); } catch { return new TextDecoder('latin1').decode(bytes); }
}

async function readUploads(fileList) {
  const files = [];
  for (const f of fileList) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const path = f.webkitRelativePath || f.name;
    if (/\.zip$/i.test(f.name)) {
      const entries = unzipSync(bytes);
      for (const [p, data] of Object.entries(entries)) {
        if (p.endsWith('/') || /(^|\/)(__MACOSX|\.DS_Store)/.test(p)) continue;
        files.push(isTextPath(p) ? { path: p, text: decodeText(data) } : { path: p, base64: bytesToBase64(data) });
      }
    } else {
      files.push(isTextPath(path) ? { path, text: decodeText(bytes) } : { path, base64: bytesToBase64(bytes) });
    }
  }
  return files;
}

let pickMode = 'import';
function pickFiles(mode) {
  pickMode = mode;
  const input = $('#file-input');
  input.value = '';
  input.click();
}

const PDF_RE = /\.pdf$/i;
const IMAGE_RE = /\.(png|jpe?g|webp|gif|bmp)$/i;

function setBusy(on, title = 'Reading your résumé') {
  $('#busy').hidden = !on;
  if (on) {
    $('#busy-title').textContent = title;
    $('#busy-step').textContent = 'Starting…';
    $('#busy-bar').style.width = '0';
  }
}

// A PDF or picture has no LaTeX inside, so it is read as text and rebuilt as
// an editable builder résumé; the upload is kept to compare against.
async function importVisual(fileList) {
  const all = [...fileList].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const pdfs = all.filter((f) => PDF_RE.test(f.name));
  const files = pdfs.length ? [pdfs[0]] : all;
  setBusy(true, pdfs.length ? 'Reading your PDF' : files.length > 1 ? `Reading ${files.length} pictures` : 'Reading your picture');
  try {
    const { readResumeFiles } = await import('./visual-import.js');
    const res = await readResumeFiles(files, {
      onProgress: (step, frac) => {
        $('#busy-step').textContent = step;
        if (frac != null) $('#busy-bar').style.width = `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
      },
    });
    const p = newProjectRecord({
      name: files[0].name.replace(/\.[^.]+$/, ''),
      kind: 'builder',
      builder: {
        doc: res.doc, template: res.style ? 'original' : res.template, accent: res.style ? null : res.accent, style: res.style || null,
        imported: { from: files.map((f) => f.name).join(', '), ocr: res.stats.ocr, confidence: res.stats.confidence, template: res.template },
      },
      original: { files: res.originals },
    });
    setBusy(false);
    await addProject(p);
    const n = res.doc.sections.length;
    toast(`Read ${n} section${n === 1 ? '' : 's'} from ${files.length > 1 ? `${files.length} pictures` : files[0].name}. Compare with “Original” and fix anything that was misread.`);
    if (all.length > files.length) setTimeout(() => toast(`Only ${files[0].name} was read; the other files were left out. Upload pictures on their own to read them as pages.`, 'warn'), 4000);
  } finally {
    setBusy(false);
  }
}

async function handleUpload(fileList, mode = 'import') {
  if (!fileList.length) return;
  try {
    const names = [...fileList].map((f) => f.name);
    const visual = names.every((n) => PDF_RE.test(n) || IMAGE_RE.test(n));
    // A picture the open LaTeX résumé uses (\includegraphics{photo}) is a project file, not a résumé.
    const usedByLatex = state.project?.kind === 'latex'
      && names.every((n) => sourceOf(state.project).includes(n.replace(/\.[^.]+$/, '')));
    if (visual && mode !== 'add' && !usedByLatex) {
      await importVisual(fileList);
      return;
    }
    if (names.length === 1 && /\.json$/i.test(names[0])) {
      const p = JSON.parse(await fileList[0].text());
      if (!p.kind || !(p.builder || p.latex)) throw new Error('This JSON is not a Resume Studio backup.');
      await addProject({ ...p, id: uid() + uid(), updatedAt: Date.now() });
      toast(`Opened “${p.name}”.`);
      return;
    }
    const files = await readUploads(fileList);
    const hasMain = files.some((f) => /\.tex$/i.test(f.path) && /\\documentclass/.test(f.text || ''));
    if (mode === 'add' || (!hasMain && state.project?.kind === 'latex' && files.length)) {
      if (state.project?.kind !== 'latex') throw new Error('Extra files can only be added to an uploaded LaTeX résumé.');
      const res = state.project.latex.resources;
      for (const f of files) {
        const i = res.findIndex((r) => r.path === f.path);
        if (i >= 0) res[i] = f; else res.push(f);
      }
      commit({ structural: true });
      toast(`Added ${files.length} file${files.length === 1 ? '' : 's'} to the project.`);
      return;
    }
    if (!hasMain) {
      if (names.some((n) => /\.docx?$/i.test(n))) throw new Error('Word files cannot be read directly. Save the résumé as a PDF in Word (File → Save As → PDF) and upload that.');
      throw new Error('No résumé found. Upload a .tex file (with \\documentclass), an Overleaf .zip, a PDF or a picture.');
    }
    const imported = importProject(files);
    const base = imported.mainPath.split('/').pop().replace(/\.tex$/i, '');
    const zipName = names.length === 1 && /\.zip$/i.test(names[0]) ? names[0].replace(/\.zip$/i, '') : base;
    const p = newProjectRecord({
      name: zipName,
      kind: 'latex',
      latex: {
        doc: imported.doc,
        compiler: imported.compiler,
        mainPath: imported.mainPath,
        resources: imported.resources,
        wasFlattened: imported.wasFlattened,
        edited: false,
        views: {},
      },
    });
    await addProject(p);
    const n = imported.doc.sections.length;
    toast(`Imported ${imported.mainPath}: ${n} section${n === 1 ? '' : 's'}, compiling with ${imported.compiler}.`);
  } catch (err) {
    console.error(err);
    toast(err.message || String(err), 'error');
  }
}

// ---------- downloads ----------

async function downloadPdf() {
  if (pdfStale() && !compiling) await runCompile({ manual: true });
  if (!state.lastPdf) { toast('The PDF has not been built yet. Fix any LaTeX errors, then try again.', 'warn'); return; }
  if (pdfStale()) toast('Downloaded the last PDF that built; it does not include your latest changes yet.', 'warn');
  download(`${slug(state.project.name)}.pdf`, new Blob([state.lastPdf], { type: 'application/pdf' }));
}

function downloadTex() {
  const p = state.project;
  const name = p.kind === 'latex' ? p.latex.mainPath.split('/').pop() : `${slug(p.name)}.tex`;
  download(name, sourceOf(p), 'text/x-tex');
}

function downloadZip() {
  const p = state.project;
  const entries = {};
  const main = p.kind === 'latex' ? p.latex.mainPath : 'main.tex';
  entries[main] = strToU8(sourceOf(p));
  if (p.kind === 'latex') {
    for (const r of p.latex.resources) {
      entries[r.path] = typeof r.text === 'string' ? strToU8(r.text) : Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
    }
  }
  download(`${slug(p.name)}.zip`, new Blob([zipSync(entries)], { type: 'application/zip' }));
}

function convertToLatex() {
  const p = state.project;
  if (!confirmBox('Make a LaTeX copy of this résumé? The copy is edited as LaTeX source (fields + code), and this builder version stays as it is.')) return;
  const tex = sourceOf(p);
  const doc = splitDocument(tex);
  addProject(newProjectRecord({
    name: `${p.name} (LaTeX)`,
    kind: 'latex',
    latex: { doc, compiler: 'pdflatex', mainPath: 'main.tex', resources: [], wasFlattened: false, edited: false, views: {} },
  }));
}

// ---------- new-résumé dialog ----------

function openNewDialog() {
  const dlg = $('#new-dialog');
  const grid = dlg.querySelector('.tpl-grid');
  grid.replaceChildren(...Object.values(TEMPLATES).map((t, i) => h('label', { class: 'tpl-card big' },
    h('input', { type: 'radio', name: 'template', value: t.id, checked: i === 0 }),
    h('img', { src: `thumbs/${t.id}.png`, alt: '' }),
    h('span', { class: 'tpl-name' }, t.name),
    h('span', { class: 'tpl-desc' }, t.description))));
  dlg.querySelector('form').reset();
  dlg.showModal();
}

$('#new-dialog form').addEventListener('submit', async (e) => {
  const form = e.target;
  if (e.submitter?.value !== 'create') return;
  e.preventDefault();
  const data = new FormData(form);
  $('#new-dialog').close();
  await createBuilder({ name: data.get('name')?.trim() || 'Untitled résumé', start: data.get('start'), template: data.get('template') });
});

// ---------- wiring ----------

function closeSidebarOnMobile() { document.body.classList.remove('sidebar-open'); }
function showPreviewOnMobile() {
  if (window.matchMedia('(max-width: 920px)').matches) document.querySelector('[data-view-btn="preview"]')?.click();
}

$('#btn-new').addEventListener('click', openNewDialog);
$('#btn-upload').addEventListener('click', () => pickFiles('import'));
$('#btn-new-icon').addEventListener('click', openNewDialog);
$('#btn-upload-icon').addEventListener('click', () => pickFiles('import'));
$('#file-input').addEventListener('change', (e) => handleUpload([...e.target.files], pickMode));
$('#section-search').addEventListener('input', renderLibrary);
$('#section-search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('#section-library .lib-item, #section-library .link')?.click(); }
});
$('#doc-name').addEventListener('input', (e) => {
  if (!state.project) return;
  state.project.name = e.target.value || 'Untitled résumé';
  commit({ silent: true });
});
$('#btn-undo').addEventListener('click', undo);
$('#btn-redo').addEventListener('click', redo);
$('#btn-full-source').addEventListener('click', () => {
  state.ui.fullSource = !state.ui.fullSource;
  renderEditor();
  updateToolbar();
});
$('#btn-convert').addEventListener('click', convertToLatex);
$('#btn-pdf').addEventListener('click', downloadPdf);
$('#dl-pdf').addEventListener('click', downloadPdf);
$('#dl-tex').addEventListener('click', downloadTex);
$('#dl-zip').addEventListener('click', downloadZip);
$('#dl-json').addEventListener('click', () => download(`${slug(state.project.name)}.resume.json`, JSON.stringify(state.project, null, 2), 'application/json'));
document.querySelectorAll('.menu-pop button').forEach((b) => b.addEventListener('click', () => { b.closest('details').open = false; }));
// Zoom is kept in PDF units (1 = 72 dpi) and shared by both views.
function currentZoom() {
  if (state.previewMode === 'original') {
    const img = $('#original-pages .original-img');
    return img ? img.getBoundingClientRect().width / IMG_PAGE_PT : (originalPreview.appliedScale || 1);
  }
  if (state.previewMode === 'live') {
    const m = /scale\(([\d.]+)\)/.exec($('#live-scale').style.transform);
    return m ? Number(m[1]) * (96 / 72) : 1;
  }
  return preview.appliedScale || 1;
}
function setZoom(z) {
  state.zoom = z;
  fitLive();
  preview.setZoom(z);
  originalPreview.setZoom(z);
  fitOriginalImages();
}
$('#zoom-in').addEventListener('click', () => setZoom(Math.min(3, currentZoom() * 1.2)));
$('#zoom-out').addEventListener('click', () => setZoom(Math.max(0.3, currentZoom() / 1.2)));
$('#zoom-fit').addEventListener('click', () => setZoom('fit'));
document.querySelectorAll('#preview-seg [data-preview]').forEach((b) => b.addEventListener('click', () => setPreviewMode(b.dataset.preview)));
$('#live-scale').addEventListener('click', (e) => {
  const sec = e.target.closest('[data-section]');
  if (sec) revealTile(sec.dataset.section);
});
$('#settings-menu').addEventListener('toggle', (e) => {
  if (!e.target.open) return;
  updateQuotaInfo();
  $('#endpoint-input').value = state.settings.endpoint || '';
});
async function saveEndpoint(value) {
  const v = value.trim();
  if (v && !/^https?:\/\/[^\s]+$/i.test(v)) { toast('Enter a full URL, e.g. http://localhost:8088/builds/sync', 'error'); return; }
  state.settings.endpoint = v === DEFAULT_ENDPOINT ? '' : v;
  await store.setMeta('settings', state.settings);
  $('#settings-menu').open = false;
  updateCompileNote();
  toast(state.settings.endpoint ? 'Using your compile server.' : 'Using the free public compiler.');
  state.lastFailedKey = null;
  runCompile({ manual: true });
}
$('#endpoint-save').addEventListener('click', () => saveEndpoint($('#endpoint-input').value));
$('#endpoint-reset').addEventListener('click', () => saveEndpoint(''));
$('#endpoint-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveEndpoint(e.target.value); } });
function updateCompileNote() {
  const host = usingPublic() ? null : (() => { try { return new URL(state.settings.endpoint).host; } catch { return state.settings.endpoint; } })();
  $('#compile-note').innerHTML = host
    ? `PDFs are built by your compile server at <code>${host.replace(/[<>&]/g, '')}</code>. Résumés are kept only in this browser.`
    : 'PDFs are built with TeX Live by <a href="https://github.com/YtoTech/latex-on-http" target="_blank" rel="noopener">LaTeX-on-HTTP</a>: your résumé source is sent there to compile, and is otherwise kept only in this browser.';
}
$('#btn-recompile').addEventListener('click', () => runCompile({ manual: true }));
$('#btn-menu').addEventListener('click', () => document.body.classList.toggle('sidebar-open'));
$('#scrim').addEventListener('click', closeSidebarOnMobile);
document.querySelectorAll('[data-view-btn]').forEach((b) => b.addEventListener('click', () => {
  document.body.dataset.view = b.dataset.viewBtn;
  document.querySelectorAll('[data-view-btn]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  if (b.dataset.viewBtn === 'preview') preview.render();
}));
document.addEventListener('click', (e) => {
  document.querySelectorAll('details.menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; });
});

document.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    save();
    runCompile({ manual: true });
    return;
  }
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if (mod && e.key.toLowerCase() === 'z' && !typing) {
    e.preventDefault();
    if (e.shiftKey) redo(); else undo();
  } else if (mod && e.key.toLowerCase() === 'y' && !typing) {
    e.preventDefault();
    redo();
  }
});

// Drop files anywhere to import them.
let dragDepth = 0;
const isFileDrag = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => { if (!isFileDrag(e)) return; dragDepth++; document.body.classList.add('file-drag'); });
window.addEventListener('dragleave', (e) => { if (!isFileDrag(e)) return; if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('file-drag'); } });
window.addEventListener('dragover', (e) => { if (isFileDrag(e)) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('file-drag');
  handleUpload([...e.dataTransfer.files]);
});

window.addEventListener('beforeunload', () => { save(); });

// ---------- start ----------

(async function start() {
  document.body.dataset.view = 'edit';
  const settings = await store.getMeta('settings');
  if (settings) Object.assign(state.settings, settings);
  const params = new URLSearchParams(location.search);
  if (params.get('endpoint')) state.settings.endpoint = params.get('endpoint');
  updateCompileNote();
  state.projects = await store.listProjects();
  if (!state.projects.length) {
    await createBuilder({ name: 'Sample résumé', start: 'sample', template: 'classic', starter: true });
    return;
  }
  const last = await store.getMeta('lastOpen');
  await openProject(state.projects.some((p) => p.id === last) ? last : state.projects[0].id);
}());
