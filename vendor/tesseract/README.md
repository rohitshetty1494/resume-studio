# Tesseract.js (OCR), vendored

Used to read pictures of résumés, and scanned PDFs, in the browser. Loaded on
first use only.

| File | Source | Licence |
| --- | --- | --- |
| `tesseract.esm.min.js`, `worker.min.js` | [tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 `dist/` | Apache-2.0 (`LICENSE.md`) |
| `core/tesseract-core-simd-lstm.wasm.js`, `core/tesseract-core-lstm.wasm.js` | [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 7.0.0 (Tesseract OCR compiled to WebAssembly) | Apache-2.0 (`core/LICENSE`) |
| `lang/eng.traineddata.gz` | `@tesseract.js-data/eng` 1.0.0, `4.0.0_best_int` (from [tessdata_best](https://github.com/tesseract-ocr/tessdata_best)) | Apache-2.0 |

Only the two LSTM builds are kept: the SIMD build for current browsers and a
plain one for browsers without WebAssembly SIMD (`js/visual-import.js` picks
one). Source-map comments were removed from the minified files.
