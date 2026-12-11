// Reads résumé PDFs and pictures into positioned text runs for resume-reader.js.
//
// PDFs with a text layer are read directly with pdf.js (exact words, fonts and
// link targets). Pictures, and scanned PDFs without a text layer, are read with
// Tesseract OCR, which runs in this browser: nothing is uploaded. Tesseract
// (about 7 MB) is loaded only the first time it is needed.

import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
import { readResume, pickAccent } from './resume-reader.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

export const isPdfName = (n) => /\.pdf$/i.test(n);
export const isImageName = (n) => /\.(png|jpe?g|webp|gif|bmp)$/i.test(n);

// ---------- PDF text layer ----------

async function pdfPages(bytes, onProgress) {
  const task = pdfjs.getDocument({ data: bytes.slice(), fontExtraProperties: true, isEvalSupported: false });
  let doc;
  try {
    doc = await task.promise;
  } catch (err) {
    task.destroy();
    throw new Error(err?.name === 'PasswordException'
      ? 'This PDF is password-protected. Remove the password (or print it to a new PDF) and upload it again.'
      : 'This PDF could not be opened. It may be damaged; try exporting it again.');
  }
  const pages = [];
  const colours = {};
  const names = Object.fromEntries(Object.entries(pdfjs.OPS).map(([k, v]) => [v, k]));
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      onProgress?.(`Reading page ${n} of ${doc.numPages}`, (n - 1) / doc.numPages);
      const page = await doc.getPage(n);
      const [vx0, vy0, vx1, vy1] = page.view;
      const width = vx1 - vx0;
      const height = vy1 - vy0;
      // Drawing commands: loading them also loads the fonts, so their real
      // names are known. Text colours are tallied to pick an accent colour.
      const ops = await page.getOperatorList();
      let fill = null;
      ops.fnArray.forEach((fn, i) => {
        const op = names[fn];
        if (op === 'setFillRGBColor' && typeof ops.argsArray[i]?.[0] === 'string') fill = ops.argsArray[i][0];
        else if (op === 'showText' && fill) colours[fill] = (colours[fill] || 0) + (ops.argsArray[i][0]?.length || 0);
      });
      const tc = await page.getTextContent();
      const fontName = (id) => {
        try { return page.commonObjs.get(id)?.name || ''; } catch { return ''; }
      };
      const runs = [];
      for (const it of tc.items) {
        if (!it.str) continue;
        const [a, b, c, d, e, f] = it.transform;
        if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0) continue; // rotated or mirrored text
        const size = Math.abs(d) || it.height;
        if (size < 2) continue;
        runs.push({ text: it.str, x0: e - vx0, x1: e - vx0 + it.width, y: height - (f - vy0), size, font: fontName(it.fontName) });
      }
      const links = (await page.getAnnotations()).filter((an) => an.subtype === 'Link' && an.url).map((an) => ({
        url: an.url, x0: an.rect[0] - vx0, x1: an.rect[2] - vx0, y0: height - (an.rect[3] - vy0), y1: height - (an.rect[1] - vy0),
      }));
      pages.push({ width, height, runs, links, page });
    }
  } catch (err) {
    task.destroy();
    throw err;
  }
  // Pages keep their pdf.js page for the OCR fallback; the caller destroys the task.
  return { pages, task, colours };
}

async function renderPdfPage(page, scale) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas;
}

// ---------- page pictures: colours, rules, shaded bars ----------

const hex2 = (v) => Math.round(v).toString(16).padStart(2, '0');
const toHex = ([r, g, b]) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

// Looks at a picture of one page. k: canvas pixels per page unit. Every
// method takes and returns page units, like the text runs.
export function makeRaster(canvas, k) {
  const W = canvas.width;
  const H = canvas.height;
  const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const at = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const area = (x0, y0, x1, y1) => {
    const a = [Math.max(0, Math.floor(x0 * k)), Math.max(0, Math.floor(y0 * k)), Math.min(W - 1, Math.ceil(x1 * k)), Math.min(H - 1, Math.ceil(y1 * k))];
    return a[2] > a[0] && a[3] > a[1] ? a : null;
  };
  const samples = (a, max = 6000) => {
    const [x0, y0, x1, y1] = a;
    const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / max)));
    const out = [];
    for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) out.push(at(x, y));
    return out;
  };
  const backgroundOf = (px) => {
    const n = new Map();
    for (const p of px) { const q = (p[0] >> 4) * 256 + (p[1] >> 4) * 16 + (p[2] >> 4); n.set(q, (n.get(q) || 0) + 1); }
    const top = [...n.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const pick = px.filter((p) => (p[0] >> 4) * 256 + (p[1] >> 4) * 16 + (p[2] >> 4) === top);
    return [0, 1, 2].map((c) => pick.reduce((s, p) => s + p[c], 0) / pick.length);
  };
  const background = (x0, y0, x1, y1) => {
    const a = area(x0, y0, x1, y1);
    return a ? toHex(backgroundOf(samples(a))) : null;
  };
  // The colour of the ink in a box: its pixels furthest from the background
  // (edges of letters are blended with the paper).
  const colour = (x0, y0, x1, y1) => {
    const a = area(x0, y0, x1, y1);
    if (!a) return null;
    const px = samples(a, 12000);
    let bg = backgroundOf(px);
    // A small box can be mostly a solid glyph: then the paper is still white.
    if ((a[2] - a[0]) < (a[3] - a[1]) * 3 && bg[0] + bg[1] + bg[2] < 380) bg = [255, 255, 255];
    const ink = px.map((p) => [dist(p, bg), p]).filter(([d]) => d > 90).sort((p, q) => q[0] - p[0]);
    if (ink.length < 4) return null;
    const core = ink.slice(0, Math.max(3, Math.ceil(ink.length * 0.3))).map(([, p]) => p);
    return toHex([0, 1, 2].map((c) => core.reduce((s, p) => s + p[c], 0) / core.length));
  };
  const density = (x0, y0, x1, y1) => {
    const a = area(x0, y0, x1, y1);
    if (!a) return null;
    const px = samples(a, 12000);
    const bg = backgroundOf(px);
    return px.filter((p) => dist(p, bg) > 200).length / px.length;
  };

  // Average width of letter strokes in a box (in page units): bold type has
  // thicker strokes. Pixels count as ink when nearer the ink than the paper.
  const stroke = (x0, y0, x1, y1) => {
    const a = area(x0, y0, x1, y1);
    if (!a) return null;
    const px = samples(a, 12000);
    const bg = backgroundOf(px);
    const far = px.reduce((m, p) => Math.max(m, dist(p, bg)), 0);
    if (far < 120) return null;
    const cut = far * 0.5;
    let ink = 0;
    let runs = 0;
    for (let y = a[1]; y <= a[3]; y++) {
      let on = false;
      for (let x = a[0]; x <= a[2]; x++) {
        const p = at(x, y);
        const d = dist(p, bg);
        if (d >= cut) { ink++; if (!on) { runs++; on = true; } } else on = false;
      }
    }
    return runs ? ink / runs / k : null;
  };

  // Long runs of one colour in a row of pixels are rules or shaded bars;
  // letters never make runs that long.
  const minRun = Math.round(W * 0.12);
  const segs = [];
  for (let y = 0; y < H; y++) {
    let x = 0;
    while (x < W) {
      const c = at(x, y);
      if (dist(c, [255, 255, 255]) < 14) { x++; continue; }
      let e = x + 1;
      while (e < W && dist(at(e, y), c) < 24) e++;
      if (e - x >= minRun) segs.push({ y, x0: x, x1: e - 1, c });
      x = e;
    }
  }
  // Rows of the same colour stacked on each other make one rectangle. Text
  // inside a bar breaks its rows, so either end lining up is enough.
  const rects = [];
  for (const s of segs) {
    const r = rects.find((q) => q.y1 >= s.y - 2 && dist(q.c, s.c) < 30 && (Math.abs(q.x0 - s.x0) < 4 || Math.abs(q.x1 - s.x1) < 4));
    if (r) { r.y1 = s.y; r.x0 = Math.min(r.x0, s.x0); r.x1 = Math.max(r.x1, s.x1); r.n++; } else rects.push({ y0: s.y, y1: s.y, x0: s.x0, x1: s.x1, c: s.c, n: 1 });
  }
  // Thin lines: neighbouring rows over the same span, whatever their shade
  // (the edges of a thin rule are blended with the paper). Its colour is
  // that of its darkest row.
  const lineRows = [];
  for (const s of segs) {
    const r = lineRows.find((q) => q.y1 >= s.y - 1 && Math.abs(q.x0 - s.x0) < 4 && Math.abs(q.x1 - s.x1) < 4);
    const ink = dist(s.c, [255, 255, 255]);
    if (r) { r.y1 = s.y; r.w += ink / 765; if (ink > r.ink) { r.ink = ink; r.c = s.c; } } else lineRows.push({ y0: s.y, y1: s.y, x0: s.x0, x1: s.x1, c: s.c, ink, w: ink / 765 });
  }
  const u = (v) => v / k;
  const rules = [];
  for (const r of lineRows) {
    const h = r.y1 - r.y0 + 1;
    // Weight of the rule: rows counted by how dark they are, relative to its darkest row.
    const thick = u(Math.max(1, (r.w * 765) / Math.max(1, r.ink)));
    if (u(h) > 4.5 || r.ink < 60) continue;
    rules.push({ x0: u(r.x0), x1: u(r.x1 + 1), y: u((r.y0 + r.y1 + 1) / 2), h: thick, colour: toHex(r.c) });
  }
  const fills = [];
  for (const r of rects) {
    const h = r.y1 - r.y0 + 1;
    if (u(h) > 4.5) fills.push({ x0: u(r.x0), x1: u(r.x1 + 1), y0: u(r.y0), y1: u(r.y1 + 1), colour: toHex(r.c) });
  }
  return { colour, background, density, stroke, rules, fills };
}

// A small picture of the first page, for the template card.
export function thumbnail(canvas, width = 300) {
  const t = document.createElement('canvas');
  t.width = width;
  t.height = Math.round((canvas.height / canvas.width) * width);
  const ctx = t.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', 0.82);
}

// Paper for a picture of a page: A4 or US Letter, whichever its shape is closer to.
function paperFor(w, h) {
  const ratio = h / w;
  return Math.abs(ratio - 11 / 8.5) < Math.abs(ratio - 297 / 210) ? { w: 612, h: 792 } : { w: 595.3, h: 841.9 };
}

// ---------- OCR ----------

let workerPromise = null;
let progressSink = null;

function simdSupported() {
  try {
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch { return false; }
}

async function ocrWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { default: Tesseract } = await import('../vendor/tesseract/tesseract.esm.min.js');
      const base = new URL('../vendor/tesseract/', import.meta.url).href;
      return Tesseract.createWorker('eng', 1, {
        workerPath: `${base}worker.min.js`,
        corePath: `${base}core/${simdSupported() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'}`,
        langPath: `${base}lang`,
        gzip: true,
        cacheMethod: 'none',
        logger: (m) => progressSink?.(m),
      });
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

const STATUS = {
  'loading tesseract core': 'Loading the text recogniser',
  'initializing tesseract': 'Loading the text recogniser',
  'loading language traineddata': 'Loading English text data',
  'initializing api': 'Starting the text recogniser',
  'recognizing text': 'Recognising text',
};

// Upscales small pictures: Tesseract reads best with letters 20–40 px tall.
async function prepareImage(source) {
  const bitmap = source instanceof HTMLCanvasElement ? source : await createImageBitmap(source);
  const w = bitmap.width;
  const h = bitmap.height;
  const scale = w < 1800 ? Math.min(3, 2200 / w) : 1;
  if (scale === 1 && source instanceof HTMLCanvasElement) return { canvas: source, scale: 1, width: w, height: h };
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return { canvas, scale, width: w, height: h };
}

function collectRuns(data, scale, dx, dy, out, stats) {
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        const lh = (line.rowAttributes?.row_height || (line.bbox.y1 - line.bbox.y0)) / scale;
        const size = Math.max(4, lh / 1.18);
        // One baseline for the whole line: per-word boxes drop below it for
        // letters such as g and p, which would split the line.
        const bl = line.baseline;
        const baseAt = (x) => (bl && bl.x1 > bl.x0 ? bl.y0 + ((bl.y1 - bl.y0) * (x - bl.x0)) / (bl.x1 - bl.x0) : line.bbox.y1);
        for (const w of line.words) {
          const text = w.text.trim();
          if (!text) continue;
          if (w.confidence < 35 && !/[\p{L}\d]{2}/u.test(text)) continue;
          if (/^[_\-—–=~.|]{2,}$/.test(text)) continue;
          stats.conf += w.confidence; stats.words++;
          // Type size from the word's ink height and the letters in it: capitals
          // and ascenders reach ~0.72 of the size, descenders drop ~0.21 below.
          const tall = /[A-Z0-9bdfhiklt(){}[\]/|!?'"&@#$%]/.test(text);
          const deep = /[gjpqy,;()[\]{}|]/.test(text);
          const share = (tall ? 0.72 : 0.5) + (deep ? 0.21 : 0);
          const ink = (w.bbox.y1 - w.bbox.y0) / scale / share;
          const run = {
            ink: Math.max(3, Math.min(ink, size * 2.2)),
            text, x0: (w.bbox.x0 + dx) / scale, x1: (w.bbox.x1 + dx) / scale, y: (baseAt((w.bbox.x0 + w.bbox.x1) / 2) + dy) / scale, size,
            bold: false, italic: false, sc: false, box: { y0: w.bbox.y0 + dy, y1: w.bbox.y1 + dy },
          };
          // Icons (envelope, phone, pin…) come out as one or two odd letters.
          if (/^[\p{L}\p{S}&@]{1,2}$/u.test(text) && w.confidence < (text === '&' ? 50 : 70) && !/^(a|i|I|A|&|of|to|in|at|on|or|by|is|we|my|it)$/.test(text)) run.glyph = 'sep';
          out.push(run);
        }
      }
    }
  }
}

// Bands of ink that no recognised word covers. Tesseract's page layout step
// sometimes drops large display text, such as a big coloured name.
function missedBands(canvas, runs) {
  const { width, height } = canvas;
  const px = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height).data;
  const rows = new Uint32Array(height);
  for (let y = 0; y < height; y++) {
    let n = 0;
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) if (Math.min(px[i], px[i + 1], px[i + 2]) < 170) n++;
    rows[y] = n;
  }
  const min = Math.max(3, width * 0.003);
  const bands = [];
  let start = -1;
  let gap = 0;
  for (let y = 0; y <= height; y++) {
    const ink = y < height && rows[y] >= min;
    if (ink) { if (start < 0) start = y; gap = 0; } else if (start >= 0 && ++gap > 3) { bands.push([start, y - gap]); start = -1; gap = 0; }
  }
  return bands.filter(([y0, y1]) => {
    const h = y1 - y0 + 1;
    if (h < 14 || h > height * 0.2) return false; // rules, specks, photos
    const covered = runs.some((r) => Math.min(y1, r.box.y1) - Math.max(y0, r.box.y0) > h * 0.4);
    return !covered;
  }).slice(0, 8);
}

// Recognises one picture and returns a page of runs in the picture's pixels.
async function ocrPage(source, label, onProgress) {
  const { canvas, scale, width, height } = await prepareImage(source);
  progressSink = (m) => onProgress?.(`${STATUS[m.status] || 'Reading'}${m.status === 'recognizing text' && label ? ` ${label}` : ''}`, m.progress);
  const worker = await ocrWorker();
  // A resolution hint also stops Tesseract logging its own estimate.
  await worker.setParameters({ tessedit_pageseg_mode: '3', user_defined_dpi: '300' });
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false });
  const runs = [];
  const stats = { conf: 0, words: 0 };
  collectRuns(data, scale, 0, 0, runs, stats);
  const bands = missedBands(canvas, runs);
  if (bands.length) {
    progressSink = null;
    onProgress?.('Checking large text', 1);
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
    for (const [y0, y1] of bands) {
      const pad = Math.round((y1 - y0) * 0.35) + 6;
      const strip = document.createElement('canvas');
      strip.width = canvas.width;
      strip.height = y1 - y0 + 2 * pad;
      const sctx = strip.getContext('2d');
      sctx.fillStyle = '#fff';
      sctx.fillRect(0, 0, strip.width, strip.height);
      sctx.drawImage(canvas, 0, y0 - pad, canvas.width, strip.height, 0, 0, strip.width, strip.height);
      const res = await worker.recognize(strip, {}, { blocks: true, text: false });
      const found = [];
      collectRuns(res.data, scale, 0, y0 - pad, found, { conf: 0, words: 0 });
      runs.push(...found.filter((r) => r.glyph || /\p{L}{2}/u.test(r.text)));
    }
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
  }
  progressSink = null;
  for (const r of runs) delete r.box;
  return { width, height, runs, links: [], confidence: stats.words ? stats.conf / stats.words : 0, canvas, scale };
}

// ---------- entry point ----------

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// files: File objects (one PDF, or pictures of the pages in order).
// Returns { doc, template, stats, originals: [{ name, type, base64 }] }.
export async function readResumeFiles(files, { onProgress, keepPages = false } = {}) {
  const pages = [];
  const originals = [];
  const colours = {};
  let ocr = false;
  const confidences = [];
  const rasters = [];
  let thumb = null;
  const look = (canvas, k) => {
    if (rasters.length < 3) rasters.push(makeRaster(canvas, k));
    if (!thumb) thumb = thumbnail(canvas);
  };
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    originals.push({ name: file.name, type: file.type || (isPdfName(file.name) ? 'application/pdf' : 'image/png'), base64: toBase64(bytes) });
    if (isPdfName(file.name)) {
      onProgress?.('Opening the PDF', 0);
      const { pages: pp, task, colours: cc } = await pdfPages(bytes, onProgress);
      for (const [k, v] of Object.entries(cc)) colours[k] = (colours[k] || 0) + v;
      try {
        const chars = pp.reduce((n, p) => n + p.runs.reduce((m, r) => m + r.text.trim().length, 0), 0);
        if (chars >= 40 * pp.length) {
          pages.push(...pp.map(({ page, ...rest }) => rest));
          onProgress?.('Measuring the layout', 1);
          for (const p of pp.slice(0, 3)) look(await renderPdfPage(p.page, 2), 2);
        } else {
          // A scan: the pages are pictures, so read them with OCR.
          ocr = true;
          for (const [i, p] of pp.entries()) {
            const canvas = await renderPdfPage(p.page, 2.5);
            const res = await ocrPage(canvas, `on page ${i + 1} of ${pp.length}`, onProgress);
            const k = p.width / res.width;
            pages.push({ width: p.width, height: p.height, links: p.links, runs: res.runs.map((r) => ({ ...r, x0: r.x0 * k, x1: r.x1 * k, y: r.y * k, size: r.size * k })) });
            look(res.canvas, res.canvas.width / p.width);
            confidences.push(res.confidence);
          }
        }
      } finally {
        task.destroy();
      }
    } else if (isImageName(file.name)) {
      ocr = true;
      const blob = new Blob([bytes], { type: file.type || 'image/png' });
      const n = files.filter((f) => isImageName(f.name)).indexOf(file);
      const total = files.filter((f) => isImageName(f.name)).length;
      const res = await ocrPage(blob, total > 1 ? `in picture ${n + 1} of ${total}` : '', onProgress);
      const paper = paperFor(res.width, res.height);
      pages.push({ width: res.width, height: res.height, runs: res.runs, links: [], unit: paper.w / res.width, paper });
      look(res.canvas, res.scale);
      confidences.push(res.confidence);
    }
  }
  onProgress?.('Arranging sections', 1);
  const result = readResume(pages, { ocr, raster: rasters });
  result.accent = ocr ? null : pickAccent(colours);
  if (result.style) {
    result.style.thumb = thumb;
    // The accent the template recolours: the uploaded résumé's own colour.
    if (!result.accent || result.accent === '#000000') result.accent = result.style.accent || result.accent;
    else result.style.accent = result.accent;
  }
  result.stats.confidence = confidences.length ? Math.round(confidences.reduce((a, b) => a + b, 0) / confidences.length) : null;
  if (!result.stats.lines) throw new Error(ocr ? 'No text could be read from this picture. Try a sharper, straight-on image.' : 'No text could be read from this PDF.');
  if (keepPages) result.pages = pages;
  return { ...result, originals };
}

// Text runs of a PDF, for tests and debugging.
export async function pdfRuns(bytes) {
  const { pages, task } = await pdfPages(bytes);
  task.destroy();
  return pages.map(({ page, ...rest }) => rest);
}
