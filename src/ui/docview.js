// Belge görünümü: pdf.js PDFViewer (sanallaştırılmış sayfa yükleme, metin katmanı, bağlantılar, form alanları, arama)
// üzerine PDFView açıklama katmanı. Her sekmenin kendi görünümü vardır; bölünmüş ekranda iki görünüm yan yana.
import { EventBus, PDFViewer, PDFLinkService, PDFFindController, ScrollMode, SpreadMode } from 'pdfjs-dist/web/pdf_viewer.mjs';
import { pdfjsLib } from '../core/pdfjs.js';
import { h } from './dom.js';

const l10n = {
  getLanguage: () => 'tr', getDirection: () => 'ltr',
  async get(ids, args, fallback) { return Array.isArray(ids) ? ids.map(() => fallback || '') : (fallback || ''); },
  async translate() {}, async translateOnce() {}, async destroy() {}, pause() {}, resume() {},
};

export { ScrollMode, SpreadMode };

export class DocView {
  constructor(doc, { onPageRendered, onTextLayer, onState }) {
    this.doc = doc;
    this.el = h('div', { class: 'docview', dataset: { doc: doc.id } });
    this.title = h('div', { class: 'pane-title', hidden: true });
    this.scroller = h('div', { class: 'viewer-scroll', tabindex: '0' });
    this.inner = h('div', { class: 'pdfViewer' });
    this.scroller.append(this.inner);
    this.el.append(this.title, h('div', { class: 'viewer-wrap' }, this.scroller));
    this.eventBus = new EventBus();
    this.linkService = new PDFLinkService({ eventBus: this.eventBus, externalLinkTarget: 2 });
    this.findController = new PDFFindController({ eventBus: this.eventBus, linkService: this.linkService, updateMatchesCountOnProgress: true });
    this.viewer = null;
    this.onPageRendered = onPageRendered; this.onTextLayer = onTextLayer; this.onState = onState;
    this.rotation = 0;
    this.hand = false;
    this.initHand();
    this.initZoomWheel();
  }

  create() {
    if (this.viewer) return;
    this.viewer = new PDFViewer({
      container: this.scroller, viewer: this.inner, eventBus: this.eventBus, linkService: this.linkService,
      findController: this.findController, l10n, textLayerMode: 1,
      annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS, annotationEditorMode: pdfjsLib.AnnotationEditorType.DISABLE,
      maxCanvasPixels: 2 ** 25, imageResourcesPath: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2222%22 height=%2222%22/%3E#', enableAutoLinking: true, supportsPinchToZoom: true,
    });
    this.linkService.setViewer(this.viewer);
    const eb = this.eventBus;
    eb.on('pagerendered', (e) => this.onPageRendered && this.onPageRendered(e.pageNumber - 1, e.source));
    eb.on('textlayerrendered', (e) => this.onTextLayer && this.onTextLayer(e.pageNumber - 1, e.source));
    eb.on('pagechanging', () => this.onState && this.onState('page'));
    eb.on('scalechanging', () => this.onState && this.onState('scale'));
    eb.on('rotationchanging', () => this.onState && this.onState('rotation'));
    eb.on('pagesinit', () => this.onState && this.onState('init'));
    eb.on('updatefindmatchescount', (e) => this.onState && this.onState('find', e.matchesCount));
    eb.on('updatefindcontrolstate', (e) => this.onState && this.onState('findstate', e));
  }

  async setDocument(pdf, keep) {
    this.create();
    const prev = keep && this.viewer.pdfDocument ? { page: this.viewer.currentPageNumber, scale: this.viewer.currentScaleValue, top: this.scroller.scrollTop, left: this.scroller.scrollLeft, rot: this.viewer.pagesRotation, scroll: this.viewer.scrollMode, spread: this.viewer.spreadMode } : null;
    const ready = new Promise((r) => this.eventBus.on('pagesinit', r, { once: true }));
    this.viewer.setDocument(pdf);
    this.linkService.setDocument(pdf, null);
    await ready;
    if (prev) {
      this.viewer.scrollMode = prev.scroll; this.viewer.spreadMode = prev.spread;
      this.viewer.pagesRotation = prev.rot;
      this.viewer.currentScaleValue = prev.scale;
      const n = Math.min(typeof keep === 'number' ? keep : prev.page, pdf.numPages);
      if (typeof keep === 'number') this.viewer.currentPageNumber = n;
      else { this.scroller.scrollTop = prev.top; this.scroller.scrollLeft = prev.left; }
    } else {
      let z = 'auto'; try { z = JSON.parse(localStorage.getItem('pv.defaultZoom')) || 'auto'; } catch {}
      this.viewer.currentScaleValue = isNaN(+z) ? z : +z;
    }
  }

  get page() { return this.viewer ? this.viewer.currentPageNumber : 1; }
  set page(n) { if (this.viewer) this.viewer.currentPageNumber = Math.max(1, Math.min(n, this.doc.pageCount)); }
  get scale() { return this.viewer ? this.viewer.currentScale : 1; }
  setScale(v) {
    if (!this.viewer) return;
    if (typeof v === 'number') v = Math.max(0.1, Math.min(v, 16));
    this.viewer.currentScaleValue = v;
  }
  zoomBy(f, anchor) {
    if (!this.viewer) return;
    const s0 = this.viewer.currentScale, s1 = Math.max(0.1, Math.min(16, s0 * f));
    if (anchor) {
      const r = this.scroller.getBoundingClientRect();
      const ax = anchor.x - r.left, ay = anchor.y - r.top;
      const x = this.scroller.scrollLeft + ax, y = this.scroller.scrollTop + ay;
      this.viewer.currentScale = s1;
      const k = this.viewer.currentScale / s0;
      this.scroller.scrollLeft = x * k - ax; this.scroller.scrollTop = y * k - ay;
    } else this.viewer.currentScale = s1;
  }
  rotate(d) { if (this.viewer) this.viewer.pagesRotation = (this.viewer.pagesRotation + d + 360) % 360; }
  pageView(i) { return this.viewer && this.viewer.getPageView(i); }
  pageDiv(i) { const v = this.pageView(i); return v && v.div; }

  // ekran noktası → sayfa ve PDF koordinatı
  hitPage(clientX, clientY) {
    if (!this.viewer) return null;
    const el = document.elementFromPoint(clientX, clientY);
    const pd = el && el.closest && el.closest('.page');
    if (!pd || !this.inner.contains(pd)) return null;
    const i = +pd.dataset.pageNumber - 1;
    return { index: i, ...this.toPdf(i, clientX, clientY) };
  }
  toPdf(i, clientX, clientY) {
    const v = this.pageView(i);
    const r = v.div.getBoundingClientRect();
    const [x, y] = v.viewport.convertToPdfPoint(clientX - r.left - v.div.clientLeft, clientY - r.top - v.div.clientTop);
    return { x, y };
  }
  toClient(i, x, y) {
    const v = this.pageView(i);
    const r = v.div.getBoundingClientRect();
    const [vx, vy] = v.viewport.convertToViewportPoint(x, y);
    return { x: r.left + v.div.clientLeft + vx, y: r.top + v.div.clientTop + vy };
  }

  find(query, { caseSensitive = false, entireWord = false, highlightAll = true, again = false, back = false } = {}) {
    this.eventBus.dispatch('find', { source: this, type: again ? 'again' : '', query, caseSensitive, entireWord, highlightAll, findPrevious: back, matchDiacritics: false });
  }
  clearFind() { this.eventBus.dispatch('findbarclose', { source: this }); }

  initHand() {
    let drag = null;
    this.scroller.addEventListener('pointerdown', (e) => {
      const tmpHand = e.button === 1 || (e.button === 0 && this.spaceDown);
      if (!(this.hand && e.button === 0) && !tmpHand) return;
      if (e.target.closest('input, textarea, select, .annotationLayer a, .annotationLayer section[class*="Widget"]')) return;
      e.preventDefault();
      drag = { x: e.clientX, y: e.clientY, l: this.scroller.scrollLeft, t: this.scroller.scrollTop };
      this.scroller.classList.add('dragging');
      this.scroller.setPointerCapture(e.pointerId);
    });
    this.scroller.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.scroller.scrollLeft = drag.l - (e.clientX - drag.x);
      this.scroller.scrollTop = drag.t - (e.clientY - drag.y);
    });
    const end = () => { drag = null; this.scroller.classList.remove('dragging'); };
    this.scroller.addEventListener('pointerup', end);
    this.scroller.addEventListener('pointercancel', end);
  }
  setHand(on) { this.hand = on; this.scroller.classList.toggle('hand', on); }

  initZoomWheel() {
    this.scroller.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022));
      this.zoomBy(f, { x: e.clientX, y: e.clientY });
    }, { passive: false });
  }

  destroy() {
    try { this.viewer && this.viewer.setDocument(null); } catch {}
    this.el.remove();
  }
}
