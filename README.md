# Resume Studio: LaTeX résumé editor

A LaTeX résumé editor that runs entirely in the browser. It is a static site
with no build step: plain ES modules plus two vendored libraries, so the
repository root can be served as is (GitHub Pages: *Settings → Pages → Deploy
from a branch → `main` / root*).

Run it locally:

```bash
python3 -m http.server 4173
```

then open http://localhost:4173/.

## What it does

- **Left panel**: résumé files (new, upload, rename, duplicate, back up, delete),
  a searchable library of sections to add, and the template picker.
- **Builder résumés**: a pinned header plus section tiles. Sections, entries,
  bullets, contacts and skill rows can all be reordered by dragging the grip or
  with the up/down buttons, and hidden, duplicated or deleted. Undo/redo covers
  every change.
- **Uploaded LaTeX** (`.tex`, an Overleaf source `.zip`, or a multi-file
  selection): the source is compiled exactly as uploaded. It is cut into tiles
  at its section commands (`\section`, `\cvsection`, …) without rewriting
  anything, so joining the tiles in their original order gives back the file
  byte for byte. Tiles can be reordered, hidden and edited, either through
  **Fields** (macro arguments, bullets and text, each edit touching only its
  own characters) or as raw **LaTeX**. `\input` files are inlined (TeX treats
  them as plain text inclusion), custom classes, fonts and images are sent
  along, and XeLaTeX/LuaLaTeX are detected.
- **Uploaded PDFs and pictures** (`.pdf`, `.png`, `.jpg`, `.webp`; several
  pictures are read as pages in name order): a PDF or a picture does not
  contain its LaTeX, so it cannot be copied exactly. It is read instead and
  rebuilt as an editable builder résumé: name, headline, contact details,
  sections, entries (title, company, dates, place), bullets with their bold
  and italic words, skill rows and links. The closest template and the
  accent colour are picked from the file. The upload is kept under
  **Original** in the preview to compare against. See below for how it works.
- **Preview**: builder résumés get an instant HTML **Live** view of the chosen
  template that updates on every keystroke. The **PDF** view is the real
  LaTeX output. Uploaded LaTeX is always shown as the real PDF.
- **Downloads**: PDF, `.tex`, a project `.zip` for Overleaf, and a `.json` backup.

Everything is stored in the browser (IndexedDB). The LaTeX source is sent
only to the compile server.

## Reading PDFs and pictures

`js/visual-import.js` turns the upload into positioned text runs and
`js/resume-reader.js` rebuilds the résumé from them.

- **PDFs with text** are read with pdf.js: every piece of text with its
  position, size and real font name (bold, italic, small caps, icon fonts),
  link targets, and text colours.
- **Pictures, and scanned PDFs without text**, are read with
  [Tesseract.js](https://github.com/naptha/tesseract.js) OCR, in the browser:
  nothing is uploaded. The 7 MB recogniser loads only the first time it is
  needed. Small pictures are enlarged first, and bands of ink that the
  page-layout step skipped (large display names) are read again on their own.
- **Rebuilding** groups runs into lines, splits lines into cells at wide gaps
  and at tab stops (a column of dates), reads two-column pages column by
  column, and finds headings by name ("Work Experience", "Licenses &
  Certifications", …) and by a shared heading style. Each section is then
  parsed by kind: entries with one- or two-line headers, bullets (drawn as
  characters or only indented), skill rows, lists and paragraphs.

Limits: the built-in templates are one-column, so a sidebar becomes ordinary
sections, and OCR can misread characters (the import banner shows its
confidence). Check the result against **Original**.

## Compiling and the public quota

PDFs are built by [LaTeX-on-HTTP](https://github.com/YtoTech/latex-on-http).
The free public instance allows, per IP, **2/s, 6/min, 40/h, 150/day, 400/week**,
and bans clients that keep sending requests after being refused
([docs](https://latex.ytotech.com/docs/api/rate-limiting/)). The app therefore:

- sends `multipart/form-data`, so there is no CORS preflight: one request per compile;
- counts compiles locally (`js/quota.js`), because the service does not expose
  its rate-limit headers to browsers, and paces automatic PDF builds across the hour,
  keeping a reserve for the Update PDF button;
- never retries a 429: it honours `retry_after` and shows a countdown.

For unlimited, instant PDFs, run your own instance (`docker compose up` in the
LaTeX-on-HTTP repository) and enter `http://localhost:8088/builds/sync` under
the gear icon. The URL can also be passed as `?endpoint=…`. Self-hosted
servers are used without pacing.

## Files

| Path | Role |
| --- | --- |
| `js/app.js` | State, file list, uploads, compile scheduling, preview, downloads |
| `js/builder-editor.js` | Builder tiles (header, sections, entries, bullets) |
| `js/latex-editor.js` | Tiles for uploaded LaTeX (Fields / LaTeX views, full source) |
| `js/latex-import.js` | Splitting, `\input` flattening, field extraction, compiler detection |
| `js/templates.js` | Builder → LaTeX templates (Classic, Modern, Compact, Elegant) |
| `js/live-preview.js`, `css/live.css` | HTML twin of each template for the Live view |
| `js/compile.js`, `js/quota.js` | Compile client and quota pacing |
| `js/visual-import.js` | PDF text layer and OCR → text runs; the original kept for comparison |
| `js/resume-reader.js` | Text runs → builder résumé (lines, columns, header, sections, entries) |
| `js/preview.js` | pdf.js rendering without flicker |
| `vendor/` | pdf.js 6.5 (Apache-2.0), fflate 0.8 (MIT), Tesseract.js 7.0 with its core and English data (Apache-2.0) |
| `tools/` | Tests, fixtures and the template compile script |
| `thumbs/` | Template thumbnails, made by `tools/compile-templates.mjs --thumbs` |

## Tests

```bash
node tools/test-import.mjs   # importer: exact round-trips, fields, reordering
node tools/test-quota.mjs    # quota windows and pacing
node tools/test-reader.mjs   # PDFs and pictures read back (templates must give the sample résumé exactly)
python3 -m http.server 4173 &
node tools/e2e.mjs           # browser (needs Playwright), compiler mocked; add --real for one real compile
node tools/compile-templates.mjs /tmp/tpl --thumbs   # 4 real compiles
node tools/extract-runs.mjs  # refresh tools/fixtures/runs from the PDFs and pictures (server running)
```

`tools/fixtures/pdf` and `tools/fixtures/img` hold résumés as PDFs and
pictures: the four templates, the LaTeX fixtures below compiled to PDF, a
word-processor layout (`word-style.html` printed by Chromium), a scan, a
screenshot and lower-resolution renders. All content is fictional.

The fixtures in `tools/fixtures/` are small original documents written to imitate
common résumé structures: custom `\resumeSubheading`-style macros, a
multi-file class with `\cvsection` and XeLaTeX fonts, moderncv, and a
two-column layout.
