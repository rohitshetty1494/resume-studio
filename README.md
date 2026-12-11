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
  a searchable library of sections to add, and the template picker. At first
  only the sample résumé exists, with large New and Upload buttons; once a
  résumé has been made or uploaded they become + and upload icons beside the
  panel title.
- **Layout**: the border between the editor and the preview can be dragged
  (it shows on hover; arrow keys move it when focused, double-click resets).
  Editor fields wrap long text and grow taller instead of running off the side.
- **Builder résumés**: a pinned header plus section tiles. Sections, entries,
  bullets, contacts and skill rows can all be reordered by dragging the grip,
  and hidden, duplicated or deleted. Undo/redo covers every change.
  - Each item's fields are laid out the way the template prints them. In a
    two-line entry, title and dates share the first row and subtitle and
    location the second, as on the page.
  - Every item has a **⋮ menu** (keyboard: arrow keys, Esc) with:
    - **Move up / Move down**.
    - **Show on one line / two lines**, for entries and skill rows. The PDF
      and the Live view follow, and a section's own menu sets all its items
      at once or goes back to the template's layout.
    - **Make … a link**, which adds a URL field under that text. It works for
      an entry's title or subtitle, a bullet, a skill row, a list item or a
      contact.
  - Items hang off a **thread line**, as in a comment thread. The **+** where
    an item joins the line adds a new one above it.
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
  and italic words, skill rows and links. Its look is measured too and becomes
  the **Original** template (picked by default, shown first under Template
  with a picture of the upload's first page): page size and margins, fonts,
  type sizes, line spacing, colours, heading rules and shaded bars, rail
  headings, entry layout, bullet glyphs and indents, and sidebar columns. The
  upload is kept under **Original** in the preview to compare against. See
  below for how it works.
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

### The Original template

`js/style-reader.js` measures the upload while it is read, and
`originalTemplate()` in `js/templates.js` turns the measurements into LaTeX
(`renderOriginalHtml()` in `js/live-preview.js` is its Live twin):

- **From the text**: paper size, margins, body size and line spacing (from
  lines that continue a paragraph), sizes and styles of the name, headline,
  contacts (separators, icons, line breaks), headings, entry titles, subtitles,
  dates and places; one-line, two-line or date-column entries; bullet glyph,
  label and text indents, and the gaps between items, entries and sections,
  all as distances between baselines. PDF font names are mapped to the same
  or a metric-compatible LaTeX font (`js/font-map.js`: Calibri → Carlito,
  Cambria → Caladea, Arial → Helvetica, Georgia → Gelasio, Lato, Roboto,
  Charter, Latin Modern, Garamond, …).
- **From a picture of each page** (pdf.js renders the PDF; OCR'd pictures are
  used as they are): text colours, ruled lines (position, weight, colour, full
  width or under the text), shaded heading bars, header banners and sidebar
  panels. For pictures, type sizes come from the ink height of the words and
  bold from the stroke width, as OCR reports neither.
- **Columns**: a sidebar keeps its sections (and a sidebar "Contact" block)
  in a `paracol` column of the measured width.

Distances are set baseline to baseline in LaTeX, so lines land where they were.
The fonts must exist in TeX Live, so an unusual font is replaced by the nearest
common one; the Live view uses the fonts this browser has, and the PDF view
shows the exact result.

Limits: OCR can misread characters (the import banner shows its confidence),
and decorations beyond rules, bars and panels (photos, icons drawn as
pictures, skill meters) are not copied. Check the result against **Original**.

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
| `js/templates.js` | Builder → LaTeX templates (Classic, Modern, Compact, Elegant, and Original built from an upload's measurements) |
| `js/live-preview.js`, `css/live.css` | HTML twin of each template for the Live view |
| `js/compile.js`, `js/quota.js` | Compile client and quota pacing |
| `js/visual-import.js` | PDF text layer and OCR → text runs; page pictures measured (colours, rules, shaded bars, stroke width); the original kept for comparison |
| `js/resume-reader.js` | Text runs → builder résumé (lines, columns, header, sections, entries) |
| `js/style-reader.js` | Measures an upload's look (page, fonts, sizes, colours, rules, spacing, columns) for the Original template |
| `js/font-map.js` | PDF font names → LaTeX font packages and CSS font stacks |
| `js/preview.js` | pdf.js rendering without flicker |
| `vendor/` | pdf.js 6.5 (Apache-2.0), fflate 0.8 (MIT), Tesseract.js 7.0 with its core and English data (Apache-2.0) |
| `tools/` | Tests, fixtures and the template compile script |
| `thumbs/` | Template thumbnails, made by `tools/compile-templates.mjs --thumbs` |

## Tests

```bash
node tools/test-import.mjs   # importer: exact round-trips, fields, reordering
node tools/test-quota.mjs    # quota windows and pacing
node tools/test-reader.mjs   # PDFs and pictures read back (templates must give the sample résumé exactly), and their measured look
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
