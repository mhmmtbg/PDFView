// Uygulama denetleyicisi: belgeler / sekmeler, görünümler, araç seçimi, açma / kaydetme, klavye kısayolları
import { Doc, newBlankPdf, uid } from './core/doc.js';
import * as host from './core/host.js';
import { DocView } from './ui/docview.js';
import { h, $, btn, dialog, confirm, prompt, toast, busy, store, splitter, closeMenus, alertBox } from './ui/dom.js';
import { ic } from './ui/icons.js';
import { renderPage } from './annot/layer.js';
import { Interaction, MARKUP } from './annot/tools.js';
import { loadScreenFonts, TYPES, nowIso, normRect } from './annot/util.js';

const DEFAULT_OPTS = {
  highlight: { color: '#ffeb3b', opacity: 0.55 }, underline: { color: '#2e7d32', opacity: 1 }, strike: { color: '#d32f2f', opacity: 1 },
  squiggly: { color: '#d32f2f', opacity: 1 }, note: { color: '#ffd54f' }, ink: { color: '#1565c0', opacity: 1, width: 2 },
  line: { color: '#d32f2f', opacity: 1, width: 1.5 }, arrow: { color: '#d32f2f', opacity: 1, width: 1.5 },
  rect: { color: '#d32f2f', opacity: 1, width: 1.5, fill: null }, ellipse: { color: '#d32f2f', opacity: 1, width: 1.5, fill: null },
  polygon: { color: '#d32f2f', opacity: 1, width: 1.5, fill: null },
  freetext: { color: '#d32f2f', opacity: 1, font: 'sans', fontSize: 12, borderWidth: 1, borderColor: '#d32f2f', fill: '#ffffff', align: 'left' },
  text: { color: '#000000', opacity: 1, font: 'sans', fontSize: 11, align: 'left' },
  whiteout: { fill: '#ffffff' }, redact: {}, link: {}, field: { ftype: 'text' }, stamp: {},
};

export class App {
  constructor() {
    this.docs = [];
    this.doc = null; this.view = null;
    this.split = null; // ikinci bölme: {doc, view}
    this.tool = 'select';
    this.mode = null; // sağ raydaki araç kümesi: comment | edit | organize | fill | forms | protect | redact
    this._opts = store.get('toolOpts', {});
    this.author = store.get('author', '') || 'Kullanıcı';
    this.recent = store.get('recent', []);
    this.stickyTool = store.get('stickyTool', false);
    this.hiddenObj = null;
    this.ix = new Interaction(this);
    this.stamp = store.get('stamp', { label: 'ONAYLANDI', color: '#1e8e3e' });
    this.hooks = { docChanged: [], tool: [], selection: [], page: [], model: [] };
  }

  on(ev, fn) { this.hooks[ev].push(fn); }
  fire(ev, ...a) { for (const f of this.hooks[ev]) try { f(...a); } catch (e) { console.error(e); } }

  toolOpts(t) { return { ...DEFAULT_OPTS[t], ...(this._opts[t] || {}) }; }
  setToolOpt(t, k, v) { this._opts[t] = { ...(this._opts[t] || {}), [k]: v }; store.set('toolOpts', this._opts); }
  currentStamp() { return this.stamp; }

  // ---- belgeler ----
  async openBytes({ name, path, handle, bytes }, { activate = true } = {}) {
    if (path) {
      const ex = this.docs.find((d) => d.path && d.path.toLowerCase() === path.toLowerCase());
      if (ex) { this.activate(ex); return ex; }
    }
    if (!isPdf(bytes)) {
      const conv = await import('./ops/convert.js');
      const r = await conv.toPdfFromFile({ name, path, bytes });
      if (!r) return null;
      return this.openBytes({ name: r.name, bytes: r.bytes }, { activate });
    }
    const doc = new Doc({ name, path, handle, bytes });
    await busy('Açılıyor: ' + name, async () => {
      await doc.open((retry) => this.askPassword(name, retry));
    });
    this.addDoc(doc, activate);
    if (path) this.addRecent(path, name);
    if (doc.model.objs.length) toast(`${doc.model.objs.length} düzenlenebilir PDFView nesnesi yüklendi`);
    return doc;
  }

  async askPassword(name, retry) {
    const inp = h('input', { type: 'password', autocomplete: 'off' });
    const body = h('div', {}, h('div', { class: 'hint' }, retry ? 'Parola yanlış. Yeniden deneyin.' : `“${name}” parola korumalı.`), h('div', { class: 'row' }, h('label', {}, 'Parola'), inp));
    return dialog({ title: 'Parola gerekli', body, buttons: [{ label: 'Vazgeç', value: null }, { label: 'Aç', primary: true, action: () => inp.value }] });
  }

  addDoc(doc, activate = true) {
    this.docs.push(doc);
    doc.view = this.makeView(doc);
    doc.on((what, info) => this.onDocEvent(doc, what, info));
    doc.view.setDocument(doc.pdf).then(() => this.fire('docChanged', doc));
    if (activate) this.activate(doc);
    else this.renderTabs();
  }

  makeView(doc) {
    const v = new DocView(doc, {
      onPageRendered: (i) => this.redrawPage(v, i),
      onTextLayer: (i) => { this.redrawPage(v, i); this.fire('page', 'textlayer', v, i); },
      onState: (what, x) => this.onViewState(v, what, x),
    });
    this.ix.attach(v);
    v.scroller.addEventListener('pointerdown', () => { if (this.view !== v) this.focusView(v); });
    this.initDrop(v.scroller);
    return v;
  }

  onDocEvent(doc, what, info) {
    if (what === 'dirty' || what === 'saved') { this.renderTabs(); this.updateTitle(); this.fire('docChanged', doc); }
    if (what === 'model') {
      this.redrawAll(doc);
      this.fire('model', doc);
      this.updateUi();
    }
    if (what === 'reload') {
      for (const v of this.viewsOf(doc)) v.setDocument(doc.pdf, info && info.keepPage != null ? info.keepPage : true).then(() => this.fire('docChanged', doc));
    }
  }

  viewsOf(doc) { return [doc.view, this.split && this.split.doc === doc ? this.split.view : null].filter(Boolean); }

  activate(doc) {
    if (this.ix.editing) this.ix.editing.commit();
    this.ix.cancelPlacing();
    this.doc = doc;
    this.view = doc ? doc.view : null;
    const views = $('#views');
    for (const d of this.docs) if (d.view.el.parentNode && d !== doc && !(this.split && this.split.doc === d)) d.view.el.remove();
    if (doc) {
      if (!doc.view.el.parentNode) views.prepend(doc.view.el);
      else if (views.firstChild !== doc.view.el && !(this.split)) views.prepend(doc.view.el);
      doc.view.el.hidden = false;
      $('#home').hidden = true;
      this.applyToolToView(doc.view);
      setTimeout(() => doc.view.scroller.focus({ preventScroll: true }), 0);
    } else {
      $('#home').hidden = false;
      this.fire('docChanged', null);
    }
    this.renderTabs(); this.updateTitle(); this.updateUi();
    this.fire('docChanged', doc);
  }

  focusView(v) {
    if (this.view === v) return;
    this.doc = v.doc; this.view = v;
    document.querySelectorAll('.docview').forEach((e) => e.classList.toggle('focus-pane', !!this.split && e === v.el));
    this.renderTabs(); this.updateTitle(); this.updateUi();
    this.fire('docChanged', v.doc);
  }

  async closeDoc(doc, force = false) {
    if (!doc) return true;
    if (doc.dirty && !force) {
      const r = await dialog({ title: 'Kaydedilmemiş değişiklikler', body: h('div', {}, `“${doc.name}” belgesindeki değişiklikler kaydedilsin mi?`),
        buttons: [{ label: 'Vazgeç', value: null }, { label: 'Kaydetme', value: 'no' }, { label: 'Kaydet', primary: true, value: 'yes' }] });
      if (!r) return false;
      if (r === 'yes' && !(await this.save(doc))) return false;
    }
    const i = this.docs.indexOf(doc);
    this.docs.splice(i, 1);
    if (this.split && this.split.doc === doc) this.closeSplit();
    doc.view.destroy();
    try { doc.pdf && doc.pdf.loadingTask.destroy(); } catch {}
    if (this.doc === doc) this.activate(this.docs[Math.min(i, this.docs.length - 1)] || null);
    else this.renderTabs();
    return true;
  }

  // ---- bölünmüş görünüm ----
  async toggleSplit(otherDoc) {
    if (this.split) { this.closeSplit(); return; }
    if (!this.doc) return;
    const other = otherDoc || this.docs.find((d) => d !== this.doc) || this.doc;
    const v = other === this.doc ? this.makeView(other) : other.view;
    if (other === this.doc) await v.setDocument(other.pdf);
    this.split = { doc: other, view: v, own: other === this.doc };
    if (other !== this.doc) other.view.el.hidden = false;
    $('#views').append(v.el);
    for (const vv of [this.doc.view, v]) { vv.title.hidden = false; vv.title.textContent = vv.doc.name; }
    this.focusView(this.doc.view);
    document.querySelectorAll('.docview').forEach((e) => e.classList.toggle('focus-pane', e === this.view.el));
    this.updateUi();
  }
  closeSplit() {
    if (!this.split) return;
    const s = this.split; this.split = null;
    if (s.own) s.view.destroy(); else s.view.el.remove();
    document.querySelectorAll('.docview').forEach((e) => { e.classList.remove('focus-pane'); });
    for (const d of this.docs) d.view.title.hidden = true;
    if (this.view === s.view) this.activate(s.doc); else this.activate(this.doc);
  }

  // ---- çizim ----
  redrawPage(view, i, temp, extra) {
    const pv = view.pageView(i);
    if (!pv || !pv.div || !pv.pdfPage) return;
    const doc = view.doc;
    let objs = doc.objsOn(i);
    if (temp) { const ids = new Set(temp.map((t) => t.id)); objs = objs.filter((o) => !ids.has(o.id)).concat(temp.filter((t) => t.page === i)); }
    if (this.hiddenObj) objs = objs.filter((o) => o.id !== this.hiddenObj);
    if (this.hideAnnots) objs = objs.filter((o) => TYPES[o.type].kind !== 'annot');
    const layer = renderPage(pv, objs, temp ? new Set() : doc.selection, extra);
    if (layer) layer.classList.toggle('capture', !!(this.ix.placing || ['rect', 'ellipse', 'line', 'arrow', 'ink', 'whiteout', 'redact', 'link', 'freetext', 'text', 'note', 'stamp', 'polygon', 'field', 'cropbox'].includes(this.tool)));
    this.fire('page', 'drawn', view, i);
  }
  redrawAll(doc) {
    for (const v of this.viewsOf(doc)) {
      if (!v.viewer || !v.viewer.pdfDocument) continue;
      for (let i = 0; i < doc.pageCount; i++) { const pv = v.pageView(i); if (pv && pv.div && pv.div.querySelector('.canvasWrapper')) this.redrawPage(v, i); }
    }
  }

  selectionChanged() { if (this.doc) this.redrawAll(this.doc); this.fire('selection', this.doc); this.updateUi(); }
  selectedObjs() { return this.doc ? [...this.doc.selection].map((id) => this.doc.getObj(id)).filter(Boolean) : []; }

  // ---- araçlar ----
  setTool(t) {
    if (this.ix.editing) this.ix.editing.commit();
    if (this.ix.poly) this.ix.finishPolygon(this.view, false);
    this.ix.cancelPlacing();
    this.tool = t;
    for (const v of this.allViews()) this.applyToolToView(v);
    this.fire('tool', t);
    this.updateUi();
  }
  allViews() { return [...this.docs.map((d) => d.view), this.split && this.split.own ? this.split.view : null].filter(Boolean); }
  applyToolToView(v) {
    v.setHand(this.tool === 'hand');
    this.ix.updateCapture(v);
    v.scroller.querySelectorAll('.pv-layer').forEach((l) => l.classList.toggle('capture', !!(this.ix.placing || ['rect', 'ellipse', 'line', 'arrow', 'ink', 'whiteout', 'redact', 'link', 'freetext', 'text', 'note', 'stamp', 'polygon', 'field', 'cropbox'].includes(this.tool))));
  }

  // ---- kaydetme ----
  async save(doc = this.doc, { as = false, copy = false, flatten = false } = {}) {
    if (!doc) return false;
    if (this.ix.editing) this.ix.editing.commit();
    const canDirect = !as && !copy && !flatten && (doc.path || doc.handle) && !doc.untitled;
    try {
      const out = await busy('Kaydediliyor…', () => doc.buildOutput({ flatten }));
      if (canDirect) {
        await busy('Yazılıyor…', () => host.saveTo(doc, out));
        doc.markSaved();
        toast('Kaydedildi: ' + doc.name, 'ok');
        return true;
      }
      let name = doc.name.replace(/\.pdf$/i, '') + (copy ? ' (kopya)' : flatten ? ' (düzleştirilmiş)' : '') + '.pdf';
      const t = await host.saveAs(out, name, 'application/pdf', doc.path || '');
      if (!t) return false;
      if (!copy && !flatten) { doc.markSaved(t); if (t.path) this.addRecent(t.path, t.name); }
      toast('Kaydedildi: ' + t.name, 'ok');
      return true;
    } catch (e) {
      console.error(e);
      alertBox('Kaydedilemedi', String(e && e.message || e));
      return false;
    }
  }

  async openDialog() {
    const files = await host.openFiles({ title: 'PDF aç', accept: 'any' });
    for (const f of files) {
      try { await this.openBytes(f); } catch (e) { if (String(e.message) !== 'İptal edildi') alertBox('Açılamadı', f.name + '\n' + (e.message || e)); }
    }
  }

  async openPath(p) {
    try {
      const bytes = await host.readPath(p);
      await this.openBytes({ name: host.baseName(p), path: p, bytes });
    } catch (e) {
      if (String(e.message) !== 'İptal edildi') alertBox('Açılamadı', p + '\n' + (e.message || e));
      this.recent = this.recent.filter((r) => r.path !== p); store.set('recent', this.recent); this.fire('docChanged', this.doc);
    }
  }

  addRecent(path, name) {
    this.recent = [{ path, name, t: Date.now() }, ...this.recent.filter((r) => r.path !== path)].slice(0, 20);
    store.set('recent', this.recent);
  }

  async newBlank() {
    const bytes = await newBlankPdf();
    const doc = await this.openBytes({ name: 'Adsız ' + (this.docs.filter((d) => d.untitled).length + 1) + '.pdf', bytes });
    if (doc) doc.setDirty(true);
  }

  // ---- arayüz güncelleme ----
  updateTitle() {
    const d = this.doc;
    host.setTitle(d ? `${d.dirty ? '• ' : ''}${d.name} — PDFView` : 'PDFView');
  }
  updateUi() { this.fire('selection', this.doc); }

  renderTabs() {
    const bar = $('#tabbar');
    bar.innerHTML = '';
    const home = h('div', { class: 'tab home' + (!this.doc ? ' active' : ''), title: 'Giriş' });
    home.innerHTML = ic('home', 16) + '<span class="name">Giriş</span>';
    home.onclick = () => this.activate(null);
    bar.append(home);
    for (const d of this.docs) {
      const t = h('div', { class: 'tab' + (d === this.doc ? ' active' : ''), title: d.path || d.name, draggable: 'true' });
      t.append(h('span', { class: 'name' }, d.name));
      if (d.dirty) t.append(h('span', { class: 'dirty', title: 'Kaydedilmemiş değişiklik' }));
      const x = h('button', { class: 'close', title: 'Kapat (Ctrl+W)', html: ic('x', 14) });
      x.onclick = (e) => { e.stopPropagation(); this.closeDoc(d); };
      t.append(x);
      t.onclick = () => this.activate(d);
      t.onauxclick = (e) => { if (e.button === 1) this.closeDoc(d); };
      t.oncontextmenu = (e) => this.tabMenu(e, d);
      t.ondragstart = (e) => { e.dataTransfer.setData('text/pv-tab', d.id); };
      t.ondragover = (e) => { if (e.dataTransfer.types.includes('text/pv-tab')) { e.preventDefault(); t.classList.add('drag-over'); } };
      t.ondragleave = () => t.classList.remove('drag-over');
      t.ondrop = (e) => {
        t.classList.remove('drag-over');
        const id = e.dataTransfer.getData('text/pv-tab'); const src = this.docs.find((x) => x.id === id);
        if (!src || src === d) return;
        e.preventDefault();
        this.docs.splice(this.docs.indexOf(src), 1); this.docs.splice(this.docs.indexOf(d), 0, src); this.renderTabs();
      };
      bar.append(t);
    }
    const plus = h('button', { class: 'tb sm', title: 'Aç (Ctrl+O)', html: ic('plus', 16), style: { alignSelf: 'center', marginLeft: '4px' } });
    plus.onclick = () => this.openDialog();
    bar.append(plus);
  }

  tabMenu(e, d) {
    import('./ui/dom.js').then(({ contextMenu }) => contextMenu(e, [
      { label: 'Kaydet', icon: 'save', action: () => this.save(d) },
      { label: 'Farklı kaydet…', action: () => this.save(d, { as: true }) },
      { label: 'Klasörde göster', disabled: !d.path || !host.native, action: () => host.showInFolder(d.path) },
      '-',
      { label: 'Yan yana göster', icon: 'split2', disabled: d === this.doc && this.docs.length < 1, action: () => { if (this.split) this.closeSplit(); this.toggleSplit(d === this.doc ? this.doc : d); } },
      '-',
      { label: 'Kapat', icon: 'x', action: () => this.closeDoc(d) },
      { label: 'Diğerlerini kapat', action: async () => { for (const x of this.docs.slice()) if (x !== d && !(await this.closeDoc(x))) break; } },
      { label: 'Tümünü kapat', action: () => this.closeAll() },
    ]));
  }

  async closeAll() { for (const x of this.docs.slice()) if (!(await this.closeDoc(x))) return false; return true; }

  onViewState(v, what, x) {
    if (v !== this.view) return;
    this.fire('page', what, v, x);
  }

  // ---- sürükle-bırak ----
  initDrop(el) {
    let hint = null, depth = 0;
    const isFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    el.addEventListener('dragenter', (e) => { if (!isFiles(e)) return; depth++; if (!hint) { hint = h('div', { class: 'dropzone-hint' }, 'Açmak için bırakın'); el.parentNode.append(hint); } });
    el.addEventListener('dragleave', () => { if (--depth <= 0 && hint) { hint.remove(); hint = null; depth = 0; } });
    el.addEventListener('dragover', (e) => { if (isFiles(e)) e.preventDefault(); });
    el.addEventListener('drop', async (e) => {
      if (!isFiles(e)) return;
      e.preventDefault(); e.stopPropagation();
      if (hint) { hint.remove(); hint = null; } depth = 0;
      const files = [...e.dataTransfer.files];
      // görsel bırakıldıysa ve bir belge açıksa: sayfaya görsel olarak yerleştir
      if (this.doc && files.length === 1 && /^image\//.test(files[0].type) && el.classList.contains('viewer-scroll')) {
        const p = this.view.hitPage(e.clientX, e.clientY);
        if (p) { const { imageObjFromFile } = await import('./ops/insert.js'); await imageObjFromFile(this, files[0], p); return; }
      }
      for (const f of files) {
        try { await this.openBytes({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); } catch (er) { if (String(er.message) !== 'İptal edildi') alertBox('Açılamadı', f.name + '\n' + (er.message || er)); }
      }
    });
  }

  // ---- nesne işlemleri ----
  deleteSelected() {
    const d = this.doc; if (!d || !d.selection.size) return;
    const ids = new Set(d.selection);
    d.selection.clear();
    d.change('Sil', (m) => { m.objs = m.objs.filter((o) => !ids.has(o.id)); });
    this.selectionChanged();
  }
  copySelected(cut) {
    const objs = this.selectedObjs(); if (!objs.length) return false;
    this.clipboard = JSON.parse(JSON.stringify(objs));
    if (cut) this.deleteSelected();
    return true;
  }
  paste() {
    const d = this.doc; if (!d || !this.clipboard) return false;
    const page = this.view.page - 1;
    const sameP = this.clipboard.every((o) => o.page === page);
    const objs = this.clipboard.map((o) => { const c = JSON.parse(JSON.stringify(o)); c.id = uid(); c.page = page; c.date = nowIso(); return c; });
    const off = sameP ? 12 : 0;
    import('./annot/util.js').then(({ moved }) => {
      const out = objs.map((o) => moved(o, off, -off));
      d.change('Yapıştır', (m) => m.objs.push(...out));
      d.selection = new Set(out.map((o) => o.id)); this.selectionChanged();
      this.clipboard = out;
    });
    return true;
  }
  nudge(dx, dy) {
    const objs = this.selectedObjs(); if (!objs.length) return;
    import('./annot/util.js').then(({ moved }) => {
      this.doc.change('Taşı', (m) => { for (const o of objs) { const i = m.objs.findIndex((x) => x.id === o.id); if (i >= 0 && !o.locked) m.objs[i] = moved(m.objs[i], dx, dy); } });
    });
  }
  updateObj(id, patch, label = 'Özellik') {
    const d = this.doc; if (!d) return;
    d.change(label, (m) => { const o = m.objs.find((x) => x.id === id); if (o) Object.assign(o, patch, { modified: nowIso() }); });
  }

  async undo() { if (this.doc) { const l = await this.doc.undo(); if (l) toast('Geri alındı: ' + l); } }
  async redo() { if (this.doc) { const l = await this.doc.redo(); if (l) toast('Yinelendi: ' + l); } }

  setAuthor(a) { this.author = a || 'Kullanıcı'; store.set('author', this.author); }
}

export function isPdf(b) {
  if (!b || b.length < 5) return false;
  const n = Math.min(b.length, 1024);
  for (let i = 0; i < n - 4; i++) if (b[i] === 0x25 && b[i + 1] === 0x50 && b[i + 2] === 0x44 && b[i + 3] === 0x46 && b[i + 4] === 0x2d) return true;
  return false;
}

export { MARKUP, loadScreenFonts, normRect };
