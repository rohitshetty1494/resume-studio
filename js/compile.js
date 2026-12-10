// Compiles LaTeX with a real TeX Live installation through LaTeX-on-HTTP
// (https://github.com/YtoTech/latex-on-http): the public instance by default,
// or a self-hosted one. The service accepts the main document plus extra files
// and returns a PDF, or a JSON error with the TeX log.
//
// Requests are sent as multipart/form-data: browsers send that without a CORS
// preflight, so each compile costs exactly one request against the quota, and
// quota denials (HTTP 429) arrive with a readable JSON body.

export const DEFAULT_ENDPOINT = 'https://latex.ytotech.com/builds/sync';

const dirname = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');

// The service always places the main document at the project root, so extra
// files are re-rooted relative to the main file's folder.
function rebase(path, mainDir) {
  if (!mainDir) return path;
  if (path.startsWith(mainDir)) return path.slice(mainDir.length);
  return null;
}

export function bytesToBase64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}

// Builds the multipart body: the main document inline in the `resources`
// JSON, every other file as its own binary part.
export function buildFormData({ source, compiler, resources = [], mainPath = 'main.tex' }) {
  const mainDir = dirname(mainPath);
  const spec = [{ main: true, content: source }];
  const form = new FormData();
  form.append('compiler', compiler || 'pdflatex');
  let n = 0;
  for (const r of resources) {
    const path = rebase(r.path, mainDir);
    if (!path || /(^|\/)\.|__MACOSX/.test(path)) continue;
    if (/\.(aux|log|out|toc|synctex\.gz|fls|fdb_latexmk|xdv)$/i.test(path)) continue;
    const part = `file${n++}`;
    const blob = typeof r.text === 'string'
      ? new Blob([r.text], { type: 'text/plain' })
      : new Blob([Uint8Array.from(atob(r.base64 || ''), (c) => c.charCodeAt(0))]);
    spec.push({ path, multipart: part });
    form.append(part, blob, path.split('/').pop());
  }
  form.append('resources', JSON.stringify(spec));
  return form;
}

// Pulls the useful lines out of a TeX log: "! message" + "l.<n> context",
// or file:line:error style messages.
export function parseLog(log = '') {
  const lines = log.split('\n');
  const errors = [];
  for (let i = 0; i < lines.length; i++) {
    const fle = lines[i].match(/^\.?\/?(.*?\.(?:tex|cls|sty)):(\d+):\s*(.*)$/);
    if (fle) {
      errors.push({ file: fle[1], line: Number(fle[2]), message: fle[3].trim() });
      continue;
    }
    if (lines[i].startsWith('! ')) {
      const err = { message: lines[i].slice(2).trim(), line: null, context: '' };
      for (let j = i + 1; j < Math.min(lines.length, i + 12); j++) {
        const m = lines[j].match(/^l\.(\d+)\s?(.*)$/);
        if (m) { err.line = Number(m[1]); err.context = m[2]; break; }
      }
      if (!errors.some((e) => e.line === err.line && e.message === err.message)) errors.push(err);
    }
  }
  const missing = log.match(/File `([^']+)' not found/);
  if (missing && !errors.some((e) => e.message.includes(missing[1]))) {
    errors.unshift({ message: `File \`${missing[1]}' not found. Upload it with your project.`, line: null });
  }
  return errors.slice(0, 20);
}

export const isPublicEndpoint = (endpoint) => !endpoint || endpoint === DEFAULT_ENDPOINT;

// Result: { ok: true, pdf, ms } | { ok: false, errors, log } |
// { ok: false, quota: { retryAfter, banned, period, limit } } | { ok: false, network: true }
export async function compile({ source, compiler, resources, mainPath, endpoint = DEFAULT_ENDPOINT }) {
  const started = performance.now();
  let res;
  try {
    res = await fetch(endpoint, { method: 'POST', body: buildFormData({ source, compiler, resources, mainPath }) });
  } catch (err) {
    return {
      ok: false,
      network: true,
      errors: [{ message: `Could not reach the LaTeX compiler (${new URL(endpoint).host}). Check your connection, then use Compile.` }],
      log: String(err),
    };
  }
  const ms = Math.round(performance.now() - started);
  const type = res.headers.get('content-type') || '';
  if (res.ok && type.includes('pdf')) return { ok: true, pdf: await res.arrayBuffer(), ms };
  let json = {};
  try { json = await res.json(); } catch { /* not JSON */ }
  if (res.status === 429) {
    const q = json.quota || {};
    const retryAfter = Number(q.retry_after || res.headers.get('Retry-After') || 60);
    return {
      ok: false,
      quota: { retryAfter, banned: !!q.banned, period: q.period || null, limit: q.limit || null },
      errors: [{ message: q.banned
        ? 'The free compiler has paused requests from your network for a while.'
        : `The free compiler's ${q.period || 'usage'} limit${q.limit ? ` (${q.limit} compiles)` : ''} is used up.` }],
      log: JSON.stringify(json, null, 2),
    };
  }
  const log = Object.values(json.log_files || {}).join('\n') || json.logs || '';
  const errors = parseLog(log);
  if (!errors.length) {
    const why = res.status === 413 ? 'The project is too large for the compiler.'
      : json.error ? `${json.error}${json.message ? `: ${json.message}` : ''}` : `Compiler returned HTTP ${res.status}`;
    errors.push({ message: why });
  }
  return { ok: false, errors, log, ms };
}
