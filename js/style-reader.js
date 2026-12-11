// Measures how an uploaded résumé looks, for the "Original" template: page
// size and margins, fonts, sizes, colours, heading rules, spacing, bullets
// and columns. resume-reader.js calls it with the lines it has read; the
// optional `raster` (pictures of the pages, from visual-import.js) adds what
// text alone cannot say: colours, ruled lines, shaded bars and boldness in
// OCR'd pictures. All lengths in the result are in PostScript points.

import { fontFamilyOf, FONTS } from './font-map.js';

const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const letters = (s) => s.replace(/[^\p{L}]/gu, '');
const isUpper = (s) => { const l = letters(s); return l.length >= 2 && l === l.toUpperCase() && l !== l.toLowerCase(); };
const DATEISH = /\b(?:19|20)\d{2}\b|\b(?:present|current|now|today)\b/i;

function median(xs) {
  const a = xs.filter((x) => Number.isFinite(x)).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
function majority(xs) {
  const a = xs.filter((x) => x != null);
  if (!a.length) return null;
  const n = new Map();
  for (const x of a) n.set(x, (n.get(x) || 0) + 1);
  return [...n.entries()].sort((p, q) => q[1] - p[1])[0][0];
}
const share = (xs, f) => (xs.length ? xs.filter(f).length / xs.length : 0);

// Paper for a picture: A4 or US Letter, whichever its shape is closer to.
function paperFor(page) {
  if (!page.unit || page.unit === 1) return { w: r1(page.width), h: r1(page.height) };
  return page.paper;
}

// Near-black and near-grey colours are snapped so tiny rendering differences
// do not make every line a colour of its own.
export function snapColour(hex) {
  if (!hex) return null;
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return null;
  let [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 26) {
    if (max < 64) return '#000000';
    const v = Math.round((r + g + b) / 3 / 8) * 8;
    r = g = b = Math.min(255, v);
  }
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}
const saturated = (hex) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
  return Math.max(r, g, b) - Math.min(r, g, b) >= 40;
};

export function readStyle(info) {
  const { pages, lines, headings, headerLines, header: hm, sections: sm, ocr, raster, template, oneLine, serif, isBullet } = info;
  // OCR sizes are rough; the ink height of the words is a better measure.
  const sz = (l) => (ocr && l.inkSize ? l.inkSize : l.size);
  let bodySize = info.bodySize;
  if (ocr) {
    const counted = lines.filter((l) => l.inkSize && Math.abs(l.size - info.bodySize) < 1.5);
    const n = counted.reduce((a, l) => a + l.text.length, 0);
    if (n) bodySize = counted.reduce((a, l) => a + l.inkSize * l.text.length, 0) / n;
  }
  const p0 = pages[0];
  const unit = p0.unit || 1; // points per page unit
  const pt = (v) => r1(v * unit);
  const paper = paperFor(p0);
  const L0 = lines.filter((l) => l.page === 0);
  const W = p0.width;
  const ras = (page) => raster?.[page] || null;

  // ---------- colours and weight from the page pictures ----------
  const cellSize = (cell) => {
    const sp = (cell?.spans || []).filter((x) => sz(x) && x.text.trim() && x.text.trim() !== '•');
    const n = sp.reduce((a, x) => a + x.text.length, 0);
    const v = (x) => (ocr && x.ink ? x.ink : sz(x));
    return n ? sp.reduce((a, x) => a + v(x) * x.text.length, 0) / n : null;
  };
  const boxOf = (l, cell) => {
    const c = cell || { x0: l.x0, x1: l.x1 };
    return [c.x0, l.y - sz(l) * 0.78, c.x1, l.y + sz(l) * 0.12];
  };
  const colourOf = (l, cell) => {
    const r = ras(l.page);
    // An icon or a bullet alone says little about the text's colour.
    if (cell && cell.text.length <= 2) cell = l.cells.reduce((a, x) => (x.text.length > a.text.length ? x : a), cell);
    return r ? snapColour(r.colour(...boxOf(l, cell))) : null;
  };
  // Stroke width relative to the type size: higher for bold.
  const inkOf = (l, cell) => {
    const r = ras(l.page);
    const w = r?.stroke ? r.stroke(...boxOf(l, cell)) : null;
    return w == null ? null : w / (cellSize(cell) || sz(l));
  };
  const isHead = (l) => headings.has(l);
  const bodyLines = lines.filter((l) => !isHead(l) && l !== hm.nameLine && Math.abs(sz(l) - bodySize) < (ocr ? 1.5 : 0.8));
  const bodyInk = median(bodyLines.slice(0, 40).map((l) => inkOf(l, l.cells[0]))) || null;
  // OCR gives no font styles: a line whose strokes are much darker than body
  // text is bold.
  const boldOf = (l, cell) => {
    if (!ocr) {
      if (!cell) return l.bold;
      const sp = cell.spans.filter((x) => x.text.trim());
      return sp.length > 0 && sp.filter((x) => x.bold).reduce((n, x) => n + x.text.length, 0) / sp.reduce((n, x) => n + x.text.length, 0) > 0.6;
    }
    const ink = inkOf(l, cell);
    return ink != null && bodyInk != null && ink > bodyInk * 1.25;
  };
  const italicOf = (l, cell) => {
    if (!cell) return l.italic;
    const sp = cell.spans.filter((x) => x.text.trim());
    return sp.length > 0 && sp.filter((x) => x.italic).reduce((n, x) => n + x.text.length, 0) / sp.reduce((n, x) => n + x.text.length, 0) > 0.6;
  };
  const textStyle = (l, cell) => ({
    size: pt(cellSize(cell) || sz(l)),
    bold: !!boldOf(l, cell),
    italic: !!italicOf(l, cell),
    sc: !!(cell ? cell.spans.filter((x) => x.text.trim()).every((x) => x.sc) : l.sc),
    caps: isUpper(cell ? cell.text : l.text),
    colour: colourOf(l, cell),
  });

  // ---------- page and margins ----------
  const usable = L0.length ? L0 : lines;
  const minX = Math.min(...usable.map((l) => l.x0));
  const maxX = Math.max(...usable.map((l) => l.x1));
  const first = usable[0];
  const minPt = 18;
  const margin = {
    l: clamp(pt(minX), minPt, 120),
    r: clamp(pt(W - maxX), minPt, 120),
    t: clamp(pt(first.y - sz(first) * 0.75), minPt, 120),
  };
  const lastOnFull = pages.length > 1 ? Math.max(...L0.map((l) => l.y)) : null;
  margin.b = clamp(lastOnFull != null ? pt(p0.height - lastOnFull) - 4 : Math.min(margin.t, margin.l), minPt, 110);
  const areaCx = (minX + maxX) / 2;
  const alignOf = (ls) => {
    const xs = ls.filter(Boolean);
    if (!xs.length) return 'left';
    const votes = xs.map((l) => {
      const cx = (l.x0 + l.x1) / 2;
      if (Math.abs(cx - areaCx) < W * 0.035 && l.x0 > minX + W * 0.06) return 'center';
      if (l.x1 > maxX - 3 && l.x0 > areaCx) return 'right';
      return 'left';
    });
    return majority(votes);
  };

  // ---------- line spacing ----------
  const deltas = [];
  const flow = []; // lines that continue a paragraph or bullet: no gap between items
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1];
    const b = lines[i];
    if (a.page !== b.page || a.col !== b.col || isHead(a) || isHead(b)) continue;
    if (Math.abs(sz(a) - sz(b)) > 0.6 || Math.abs(sz(b) - bodySize) > 1.3) continue;
    const d = (b.y - a.y) * (bodySize / sz(b));
    if (d > bodySize * 0.95 && d < bodySize * 1.75) {
      deltas.push(d);
      if (!isBullet(b) && b.cells.length === 1 && Math.abs(b.x0 - a.textX0) < sz(b) * 0.8) flow.push(d);
    }
  }
  deltas.sort((a, b) => a - b);
  flow.sort((a, b) => a - b);
  const pool = flow.length ? flow : deltas;
  const lead = pt(pool.length ? median(pool.slice(0, Math.max(1, Math.ceil(pool.length * 0.5)))) : bodySize * 1.2);
  const size = pt(bodySize);

  // ---------- fonts ----------
  const famTally = (ls) => {
    const n = new Map();
    for (const l of ls) {
      const f = fontFamilyOf(l.font || '', serif);
      if (f) n.set(f, (n.get(f) || 0) + l.text.length);
    }
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  };
  const fallback = ocr ? 'helvetica' : serif === false ? 'helvetica' : template === 'modern' || template === 'compact' ? 'helvetica' : 'lmodern';
  const bodyFamily = famTally(bodyLines) || famTally(lines) || fallback;
  const headFamily = famTally([...headings]) || bodyFamily;
  const nameFamily = famTally([hm.nameLine].filter(Boolean)) || headFamily;
  const switchTo = (fam) => (FONTS[fam]?.kind && FONTS[fam].kind !== FONTS[bodyFamily]?.kind ? FONTS[fam].kind : null);

  // ---------- colours of plain text ----------
  const textColour = majority(bodyLines.slice(0, 30).map((l) => colourOf(l, l.cells[0]))) || '#000000';

  // ---------- header ----------
  const nameLine = hm.nameLine || first;
  const name = { ...textStyle(nameLine, nameLine.cells[0]), align: alignOf([nameLine]) };
  name.family = switchTo(nameFamily);
  const hl = (hm.headlineLines || [])[0];
  const headline = hl ? { ...textStyle(hl, hl.cells[0]), align: alignOf([hl]), d: pt(hl.y - nameLine.y) } : null;
  const cls = (hm.contactLines || []).filter((c) => c.line !== nameLine);
  const cl0 = cls[0]?.line;
  const sepMark = majority(cls.flatMap((c) => c.line.seps)) || null;
  const icons = cls.some((c) => c.line.icons > 0 && (!ocr || c.line.glyphs >= c.count * 0.6));
  const prevOfContacts = hl && cl0 && hl.y < cl0.y ? hl : nameLine;
  let contacts = null;
  if (cl0) {
    const shared = hl && cl0 === hl && cl0.cells.length > 1;
    const cc = shared ? cl0.cells.at(-1) : cl0.cells[0];
    const right = cls.every((c) => c.line.x0 > areaCx - W * 0.05 && c.line.x1 > maxX - 4) && name.align === 'left' && cl0.y < nameLine.y + sz(nameLine) * 1.2;
    contacts = {
      ...textStyle(cl0, cc),
      bold: false, caps: false,
      align: right ? 'right' : alignOf(cls.map((c) => c.line)),
      layout: shared && cc.x0 > areaCx ? 'headline' : right ? 'side' : 'below',
      sep: icons && !sepMark ? '' : sepMark || (cls.some((c) => c.count > 1) ? '' : null),
      icons,
      breaks: cls.map((c) => c.count),
      d: right ? 0 : pt(cl0.y - prevOfContacts.y),
      between: cls.length > 1 ? pt(median(cls.slice(1).map((c, i) => c.line.y - cls[i].line.y))) : null,
    };
    if (contacts.sep == null) contacts.sep = '';
  }
  const headerFill = (() => {
    const fills = ras(0)?.fills || [];
    const f = fills.find((x) => x.y0 <= nameLine.y - sz(nameLine) * 0.5 && x.y1 >= nameLine.y && x.x1 - x.x0 > W * 0.5);
    return f ? { colour: snapColour(f.colour), y0: pt(f.y0), y1: pt(f.y1), x0: pt(f.x0), x1: pt(f.x1) } : null;
  })();

  // ---------- headings ----------
  const H = [...headings].sort((a, b) => a.page - b.page || a.y - b.y);
  const hStyle = H.length ? H.map((l) => textStyle(l, l.cells[0])) : [];
  const heading = {
    size: pt(median(H.map((l) => sz(l))) || bodySize * 1.2),
    bold: share(hStyle, (s) => s.bold) > 0.5,
    italic: share(hStyle, (s) => s.italic) > 0.5,
    sc: share(hStyle, (s) => s.sc) > 0.5,
    caps: share(hStyle, (s) => s.caps) > 0.5,
    colour: majority(hStyle.map((s) => s.colour)),
    align: alignOf(H.filter((l) => !l.rail && l.col !== 1 && l.col !== 2)),
    family: switchTo(headFamily),
    rule: null,
    fill: null,
    rail: null,
  };
  const plainColour = !heading.colour || heading.colour === textColour;
  if (heading.size - size < 0.4 && !heading.bold && !heading.caps && !heading.sc && plainColour && !H.some((l) => l.rail)) heading.bold = true;
  // Ruled lines and shaded bars beside each heading.
  const rules = [];
  const fills = [];
  for (const l of H) {
    const r = ras(l.page);
    if (!r) continue;
    const cx0 = l.col === 0 ? minX : l.x0;
    const near = r.rules.filter((x) => x.y > l.y - sz(l) * 2.2 && x.y < l.y + sz(l) * 1.3 && x.x1 > l.x0 && x.x0 < l.x1 + W * 0.5 && x.x1 - x.x0 > sz(l) * 2);
    if (near.length) {
      const best = near.reduce((a, x) => (Math.abs(x.y - (l.y - sz(l) * 0.3)) < Math.abs(a.y - (l.y - sz(l) * 0.3)) ? x : a));
      const pos = best.y > l.y - sz(l) * 0.35 ? 'below' : 'above';
      const colW = (l.col === 0 ? maxX - minX : Math.max(...lines.filter((x) => x.col === l.col && x.page === l.page).map((x) => x.x1)) - cx0);
      const extent = best.x0 > l.x1 - 1 ? 'inline' : (best.x1 - best.x0 >= colW * 0.7 ? 'full' : 'text');
      rules.push({ pos, gap: pt(best.y - l.y), w: clamp(pt(best.h), 0.3, 3), colour: snapColour(best.colour), extent });
    }
    const f = r.fills.find((x) => x.y0 <= l.y - sz(l) * 0.6 && x.y1 >= l.y + sz(l) * 0.05 && x.y1 - x.y0 < sz(l) * 3.5 && x.x0 <= l.x0 + 2 && x.x1 >= l.x1 - 2);
    if (f) fills.push({ colour: snapColour(f.colour), padX: pt(l.x0 - f.x0), padT: pt(l.y - sz(l) * 0.75 - f.y0), padB: pt(f.y1 - l.y) });
  }
  if (H.length && rules.length >= Math.max(1, H.length * 0.5)) {
    const pos = majority(rules.map((x) => x.pos));
    const rs = rules.filter((x) => x.pos === pos);
    heading.rule = {
      pos, extent: majority(rs.map((x) => x.extent)),
      gap: r1(median(rs.map((x) => x.gap))), w: r1(median(rs.map((x) => x.w))), colour: majority(rs.map((x) => x.colour)),
    };
  }
  if (H.length && fills.length >= Math.max(1, H.length * 0.5)) {
    heading.fill = { colour: majority(fills.map((x) => x.colour)), padX: r1(clamp(median(fills.map((x) => x.padX)), 0, 20)), padT: r1(clamp(median(fills.map((x) => x.padT)), 0, 12)), padB: r1(clamp(median(fills.map((x) => x.padB)), 0, 12)) };
  }
  // Spacing around headings, as distances between baselines.
  const prevIn = (l) => {
    const i = lines.indexOf(l);
    for (let j = i - 1; j >= 0; j--) if (lines[j].page === l.page && lines[j].col === l.col && !lines[j].rail) return lines[j];
    return null;
  };
  const nextIn = (l) => {
    const i = lines.indexOf(l);
    for (let j = i + 1; j < lines.length; j++) if (lines[j].page === l.page && (lines[j].col === l.col || l.rail)) return lines[j];
    return null;
  };
  const firstHead = H[0];
  const befores = H.filter((l) => l !== firstHead).map((l) => { const p = prevIn(l); return p && !headings.has(p) ? l.y - p.y : null; }).filter((d) => d > 0 && d < bodySize * 6);
  const afters = H.map((l) => { const n = nextIn(l); return n && !headings.has(n) ? n.y - l.y : null; }).filter((d) => d != null && d >= 0 && d < bodySize * 5);
  heading.before = pt(median(befores) ?? bodySize * 2.2);
  // Section bodies indented from their headings.
  const indents = sm.filter((s) => s.head && !s.head.rail && s.lines.length).map((s) => Math.min(...s.lines.filter((l) => l.page === s.head.page && l.col === s.head.col).map((l) => l.x0)) - s.head.x0).filter((d) => Number.isFinite(d));
  heading.indent = r1(clamp(pt(median(indents) ?? 0), 0, 60));
  if (heading.indent < 2.5) heading.indent = 0;
  heading.after = pt(median(afters) ?? bodySize * 1.5);
  const lastHeader = headerLines.filter((l) => l.page === 0 && l.y < (firstHead?.y ?? Infinity)).at(-1);
  const headerAfter = firstHead && lastHeader && firstHead.page === 0 ? pt(firstHead.y - lastHeader.y) : heading.before;
  // Headings in a left rail beside the text.
  const railH = H.filter((l) => l.rail);
  if (railH.length >= 2 && railH.length >= H.length * 0.6) {
    const bodyX = median(railH.map((l) => nextIn(l)?.x0).filter(Boolean));
    const hx0 = Math.min(...railH.map((l) => l.x0));
    const x1s = railH.map((l) => l.x1);
    const rightAligned = Math.max(...x1s) - Math.min(...x1s) < 3 && Math.max(...railH.map((l) => l.x0)) - hx0 > 3;
    const gap = rightAligned ? bodyX - Math.max(...x1s) : Math.min(14, (bodyX - hx0) * 0.12);
    heading.rail = { width: pt(bodyX - hx0 - gap), gap: pt(gap), align: rightAligned ? 'right' : 'left', bodyX: pt(bodyX) };
    heading.after = 0;
  }

  // ---------- entries ----------
  const entrySecs = sm.filter((s) => s.section.items && s.section.items[0] && 'title' in s.section.items[0]);
  const heads = [];
  const subs = [];
  const dates = [];
  const titleGaps = [];
  const twoGaps = [];
  let dateLeft = 0;
  let dateWidth = [];
  let datePos = [];
  for (const s of entrySecs) {
    const ls = s.lines.filter((l) => !isBullet(l));
    if (!ls.length) continue;
    const t = ls[0];
    heads.push(t);
    const sig = (l) => `${boldOf(l, l.cells[0])}|${italicOf(l, l.cells[0])}|${Math.round(cellSize(l.cells[0]) || sz(l))}`;
    const tsig = sig(t);
    const base = Math.min(...s.lines.map((l) => l.x0));
    for (let i = 0; i < s.lines.length; i++) {
      const l = s.lines[i];
      if (isBullet(l)) continue;
      const lead0 = l.cells[0];
      if (l.cells.length > 1 && DATEISH.test(lead0.text) && lead0.text.length < 30) { dateLeft++; dateWidth.push(l.cells[1].x0 - base); }
      for (const c of l.cells.slice(1)) if (DATEISH.test(c.text) && c.text.length < 34) { dates.push(textStyle(l, c)); datePos.push(c.x1 > maxX - 6 ? 'right' : 'inline'); }
      if (i > 0 && sig(l) === tsig && Math.abs(l.x0 - t.x0) < 3) {
        const p = s.lines[i - 1];
        if (p.page === l.page) titleGaps.push(l.y - p.y);
      } else if (i > 0 && !isBullet(s.lines[i - 1]) && sig(s.lines[i - 1]) === tsig) {
        subs.push(l);
        if (s.lines[i - 1].page === l.page) twoGaps.push(l.y - s.lines[i - 1].y);
      }
    }
  }
  const headLine = heads[0];
  const sub = subs[0];
  const locs = subs.filter((l) => l.cells.length > 1 && !DATEISH.test(l.cells.at(-1).text)).map((l) => textStyle(l, l.cells.at(-1)));
  const entry = {
    layout: dateLeft >= Math.max(2, heads.length * 0.5) ? 'dateleft' : oneLine ? 'one' : 'two',
    title: headLine ? { ...textStyle(headLine, headLine.cells[0]) } : { size, bold: true, italic: false, sc: false, caps: false, colour: null },
    sub: sub ? { ...textStyle(sub, sub.cells[0]) } : { size, bold: false, italic: true, sc: false, caps: false, colour: null },
    loc: locs.length ? { ...locs[0], italic: share(locs, (d) => d.italic) > 0.5, colour: majority(locs.map((d) => d.colour)) } : null,
    date: dates.length ? { ...dates[0], bold: share(dates, (d) => d.bold) > 0.5, italic: share(dates, (d) => d.italic) > 0.5, colour: majority(dates.map((d) => d.colour)) } : { size, bold: false, italic: false, sc: false, caps: false, colour: null },
    gap: titleGaps.length ? r1(clamp(pt(median(titleGaps)) - lead, -2, 30)) : r1(lead * 0.35),
    twoGap: twoGaps.length ? r1(clamp(pt(median(twoGaps)) - lead, -3, 12)) : 0,
    dateWidth: dateWidth.length ? pt(median(dateWidth)) : null,
  };
  if (headLine?.cells[0] && entry.title.caps && !isUpper(headLine.cells[0].text.slice(0, 1) + 'X')) entry.title.caps = false;

  // ---------- bullets ----------
  const bl = [];
  const glyphs = [];
  const topGaps = [];
  const itemGaps = [];
  let indent = [];
  let labelIndent = [];
  for (const s of sm) {
    const base = Math.min(...s.lines.map((l) => l.x0));
    s.lines.forEach((l, i) => {
      if (!isBullet(l)) return;
      bl.push(l);
      const g = l.text.trim()[0];
      glyphs.push(g);
      indent.push(l.textX0 - base);
      labelIndent.push(l.x0 - base);
      const p = s.lines[i - 1];
      if (p && p.page === l.page) {
        if (isBullet(p)) itemGaps.push(l.y - p.y);
        else if (!isBullet(p) && i > 0) {
          // A continuation line of the bullet above: not a gap between items.
          const q = s.lines.slice(0, i).reverse().find((x) => isBullet(x));
          if (!q || Math.abs(p.x0 - q.textX0) > sz(p)) topGaps.push(l.y - p.y);
        }
      }
    });
  }
  const glyph = majority(glyphs) || '•';
  const bullet = {
    glyph,
    indent: r1(clamp(pt(median(indent) ?? bodySize), 0, 80)),
    labelIndent: r1(clamp(pt(median(labelIndent) ?? 0), 0, 60)),
    top: topGaps.length ? r1(clamp(pt(median(topGaps)) - lead, -2, 12)) : 0,
    item: itemGaps.length ? r1(clamp(pt(median(itemGaps)) - lead, -2, 10)) : 0,
    colour: bl.length && ras(bl[0].page) ? snapColour(ras(bl[0].page).colour(bl[0].x0, bl[0].y - sz(bl[0]) * 0.6, Math.min(bl[0].textX0, bl[0].x0 + sz(bl[0])), bl[0].y)) : null,
  };
  if (!glyphs.length && indent.length === 0) bullet.indent = r1(size * 1.2);

  // ---------- skills-style rows ----------
  const kvSecs = sm.filter((s) => s.section.items && s.section.items[0] && 'label' in s.section.items[0]);
  const kvLines = kvSecs.flatMap((s) => s.lines.slice(0, 3));
  const kvTable = share(kvLines, (l) => l.cells.length >= 2) > 0.5;
  const kvBase = kvSecs.length ? Math.min(...kvSecs[0].lines.map((l) => l.x0)) : 0;
  const keyvalue = {
    layout: kvTable ? 'table' : 'inline',
    labelBold: kvLines.length ? share(kvLines, (l) => l.cells[0].spans.find((x) => x.text.trim())?.bold) > 0.5 || (ocr && share(kvLines, (l) => boldOf(l, l.cells[0])) > 0.5) : true,
    labelItalic: kvLines.length ? share(kvLines, (l) => l.cells[0].spans.find((x) => x.text.trim())?.italic) > 0.5 : false,
    colon: kvLines.length ? share(kvLines, (l) => /:/.test(l.cells[0].text)) > 0.5 : true,
    labelWidth: kvTable ? r1(clamp(pt(median(kvLines.filter((l) => l.cells.length >= 2).map((l) => l.cells[1].x0 - kvBase))), 30, 260)) : null,
  };
  const listLines = sm.filter((s) => s.section.items && s.section.items[0] && 'text' in s.section.items[0]).flatMap((s) => s.lines);
  const inlineSep = majority(listLines.flatMap((l) => l.seps)) || (listLines.some((l) => /,/.test(l.text)) ? ',' : '·');

  // ---------- two columns ----------
  let columns = null;
  const colChars = (c) => lines.filter((l) => l.col === c).reduce((n, l) => n + l.text.length, 0);
  if (lines.some((l) => l.col === 1) && lines.some((l) => l.col === 2)) {
    const sideCol = colChars(1) <= colChars(2) ? 1 : 2;
    const mainCol = sideCol === 1 ? 2 : 1;
    const ext = (c) => {
      const ls = lines.filter((l) => l.col === c && l.page === 0);
      return [Math.min(...ls.map((l) => l.x0)), Math.max(...ls.map((l) => l.x1))];
    };
    const [sx0, sx1] = ext(sideCol);
    const [mx0, mx1] = ext(mainCol);
    const side = sideCol === 1 ? 'left' : 'right';
    const textW = maxX - minX;
    const sideW = side === 'left' ? Math.max(sx1, mx0 - 12) - minX : maxX - Math.min(sx0, mx1 + 12);
    const gap = side === 'left' ? mx0 - Math.max(...lines.filter((l) => l.col === sideCol && l.page === 0).map((l) => l.x1)) : Math.min(...lines.filter((l) => l.col === sideCol && l.page === 0).map((l) => l.x0)) - mx1;
    const panel = (ras(0)?.fills || []).find((f) => f.y1 - f.y0 > p0.height * 0.35 && (side === 'left' ? f.x0 < sx0 && f.x1 > sx1 - 4 && f.x1 < mx0 + 4 : f.x1 > sx1 && f.x0 < sx0 + 4 && f.x0 > mx1 - 4));
    columns = {
      side,
      ratio: r1(clamp((sideW - gap / 2) / textW, 0.15, 0.5) * 100) / 100,
      gap: r1(clamp(pt(gap), 6, 60)),
      fill: panel ? { colour: snapColour(panel.colour), x0: pt(panel.x0), x1: pt(panel.x1) } : null,
    };
    for (const s of sm) if (s.head?.col === sideCol) s.section.side = true;
  }
  // A "Contact" block in the sidebar stays there.
  const cs = hm.contactSection;
  if (columns && cs?.lines?.length && cs.head && (cs.head.col === 1 || cs.head.col === 2) && cs.head.col !== (columns.side === 'left' ? 2 : 1)) {
    const l = cs.lines[0];
    contacts = {
      ...textStyle(l, l.cells[0]), bold: false, italic: false, caps: false,
      align: 'left', layout: 'section', title: cs.title.replace(/:$/, ''), sep: '', icons: cs.lines.some((x) => x.icons > 0),
      breaks: [], d: 0, between: cs.lines.length > 1 ? pt(median(cs.lines.slice(1).map((x, i) => x.y - cs.lines[i].y))) : null,
    };
  }

  // ---------- accent ----------
  const coloured = [heading.colour, name.colour, heading.rule?.colour, entry.date.colour, entry.title.colour].filter((c) => saturated(c));
  const accent = majority(coloured) || heading.colour || name.colour || '#000000';

  return {
    version: 1,
    source: ocr ? 'picture' : 'pdf',
    paper,
    margin,
    font: { family: bodyFamily, size, lead },
    colour: { text: textColour === '#000000' ? null : textColour },
    name, headline, contacts,
    header: { fill: headerFill, after: headerAfter },
    heading,
    entry,
    bullet,
    keyvalue,
    list: { sep: inlineSep },
    columns,
    accent: snapColour(accent),
  };
}
