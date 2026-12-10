// Renders compiled PDFs with pdf.js. New pages are drawn off-screen and swapped
// in at once, so the preview never flashes blank while you type.

import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

export class Preview {
  constructor(scrollEl, pagesEl) {
    this.scrollEl = scrollEl;
    this.pagesEl = pagesEl;
    this.zoom = 'fit';
    this.doc = null;
    this.renderToken = 0;
    this.pageCount = 0;
    let t;
    new ResizeObserver(() => {
      clearTimeout(t);
      t = setTimeout(() => { if (this.zoom === 'fit') this.render(); }, 120);
    }).observe(scrollEl);
  }

  async show(arrayBuffer) {
    const data = new Uint8Array(arrayBuffer.slice(0));
    const task = pdfjs.getDocument({ data, isEvalSupported: false });
    const doc = await task.promise;
    const oldTask = this.task;
    this.task = task;
    this.doc = doc;
    this.pageCount = doc.numPages;
    await this.render();
    oldTask?.destroy();
  }

  setZoom(z) {
    this.zoom = z;
    return this.render();
  }

  currentScale(page) {
    if (this.zoom !== 'fit') return this.zoom;
    const width = this.scrollEl.clientWidth - 48;
    return Math.max(0.3, Math.min(3, width / page.getViewport({ scale: 1 }).width));
  }

  async render() {
    if (!this.doc) return;
    const token = ++this.renderToken;
    const doc = this.doc;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const frag = document.createDocumentFragment();
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      if (token !== this.renderToken) return;
      const scale = this.currentScale(page);
      this.appliedScale = scale;
      const viewport = page.getViewport({ scale: scale * dpr });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
      canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
      canvas.className = 'pdf-page';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Page ${n} of ${doc.numPages}`);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, canvas }).promise;
      if (token !== this.renderToken) return;
      frag.append(canvas);
    }
    const top = this.scrollEl.scrollTop;
    this.pagesEl.replaceChildren(frag);
    this.scrollEl.scrollTop = top;
  }

  clear() {
    this.renderToken++;
    this.task?.destroy();
    this.task = null;
    this.doc = null;
    this.pageCount = 0;
    this.pagesEl.replaceChildren();
  }
}
