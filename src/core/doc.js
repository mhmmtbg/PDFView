// Belge modeli: çalışma baytları (pdf.js ile görüntülenen), pdf-lib belgesi (işlemler için, gerektiğinde),
// düzenlenebilir nesne modeli (açıklamalar, metin kutuları, görseller, imzalar …) ve geri al / yinele geçmişi.
//
// Sayfa işlemleri (döndür, sil, sırala, ekle, birleştir, kırp, filigran …) baytları hemen değiştirir. Açıklamalar ve
// eklenen nesneler kaydedilene kadar modelde düzenlenebilir kalır; kaydederken gerçek PDF açıklaması / sayfa içeriği
// olarak yazılır. PDFView'in yazdığı nesneler dosyada /PVData ile işaretlenir, yeniden açılınca yine düzenlenebilir.
import { PDFDocument, PDFName, PDFRef, PDFDict, PDFArray, PDFString, PDFHexString, PDFNumber } from '@cantoo/pdf-lib';
import { openPdf } from './pdfjs.js';

let seq = 0;
export const uid = () => 'o' + Date.now().toString(36) + (++seq).toString(36);
const clone = (o) => JSON.parse(JSON.stringify(o));

export class Doc {
  constructor({ name, path = null, handle = null, bytes }) {
    this.id = 'd' + (++seq);
    this.name = name || 'Adsız.pdf';
    this.path = path; this.handle = handle;
    this.bytes = bytes;
    this.pdf = null; this.lib = null;
    this.model = { objs: [] };
    this.history = []; this.future = [];
    this.dirty = false; this.savedAt = null;
    this.password = null; this.security = null; this.wasEncrypted = false;
    this.listeners = new Set();
    this.selection = new Set();
    this.view = null;
    this.untitled = !path && !handle;
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what, info) { for (const f of this.listeners) try { f(what, info); } catch (e) { console.error(e); } }

  get pageCount() { return this.pdf ? this.pdf.numPages : 0; }

  // ---- yükleme ----
  async loadPdf(askPassword) {
    let pw = this.password;
    for (;;) {
      try {
        const task = openPdf(this.bytes.slice(), pw ?? undefined);
        const pdf = await task.promise;
        if (pw != null && this.password == null) this.password = pw;
        return pdf;
      } catch (e) {
        if (e && e.name === 'PasswordException') {
          pw = await askPassword(e.code === 2);
          if (pw == null) throw new Error('İptal edildi');
          continue;
        }
        throw e;
      }
    }
  }

  async open(askPassword) {
    let pdf = await this.loadPdf(askPassword);
    // Şifreli belge: çalışma kopyası şifresiz tutulur, kaydederken güvenlik yeniden uygulanır
    const info = await pdf.getMetadata().catch(() => null);
    if (this.password != null || (info && info.info && info.info.EncryptFilterName)) {
      try {
        const lib = await PDFDocument.load(this.bytes, { password: this.password ?? '', updateMetadata: false });
        this.wasEncrypted = true;
        this.security = { userPassword: this.password || '', ownerPassword: this.password || '', permissions: null, keep: true };
        this.bytes = await lib.save({ useObjectStreams: true });
        await pdf.loadingTask.destroy();
        this.password = null;
        pdf = await this.loadPdf(askPassword);
      } catch (e) { console.warn('şifre çözme', e); }
    }
    this.pdf = pdf;
    this.watchForms(pdf);
    // PDFView nesneleri: dosyadan modele al (yeniden düzenlenebilir)
    const custom = info && info.info && info.info.Custom;
    if (custom && (custom instanceof Map ? custom.get('PVObjs') : custom.PVObjs)) {
      try { await this.importObjects(); } catch (e) { console.warn('nesne içe alma', e); }
    }
    this.history = []; this.future = []; this.dirty = false;
  }

  async importObjects() {
    const { importPV } = await import('../annot/bake.js');
    const lib = await PDFDocument.load(this.bytes, { updateMetadata: false, ignoreEncryption: true });
    const objs = await importPV(lib);
    if (!objs.length) return;
    this.model.objs = objs;
    this.bytes = await saveLib(lib);
    await this.pdf.loadingTask.destroy();
    this.pdf = await this.loadPdf(() => null);
    this.watchForms(this.pdf);
  }

  async getLib() {
    if (!this.lib) this.lib = await PDFDocument.load(this.bytes, { updateMetadata: false, ignoreEncryption: true });
    return this.lib;
  }

  // pdf.js form alanlarına girilen değerler baytlara yazılır
  async flushForms() {
    if (!this.pdf || !this.formsDirty) return false;
    const out = await this.pdf.saveDocument();
    this.bytes = new Uint8Array(out);
    this.lib = null;
    this.formsDirty = false;
    try { this.pdf.annotationStorage.resetModified(); } catch {}
    return true;
  }
  watchForms(pdf) {
    this.formsDirty = false;
    pdf.annotationStorage.onSetModified = () => { this.formsDirty = true; this.setDirty(true); this.emit('forms'); };
  }

  snapshot() { return { bytes: this.bytes, model: clone(this.model) }; }

  async restore(s) {
    const reload = s.bytes !== this.bytes;
    this.bytes = s.bytes; this.model = s.model; this.lib = null;
    this.selection.clear();
    if (reload) await this.reload();
    this.emit('model');
  }

  pushHistory(label, snap) {
    this.history.push({ label, ...snap });
    if (this.history.length > 60) this.history.shift();
    // bayt anlık görüntülerini sınırla (bellek): eski girişlerin baytlarını tutmaya devam et ama en çok 25 farklı bayt dizisi
    const distinct = new Set(this.history.map((h) => h.bytes));
    if (distinct.size > 25) {
      const first = this.history.findIndex((h) => h.bytes !== this.history[0].bytes);
      this.history.splice(0, Math.max(1, first));
    }
    this.future = [];
    this.setDirty(true);
  }

  async undo() {
    const h = this.history.pop(); if (!h) return false;
    this.future.push({ label: h.label, ...this.snapshot() });
    await this.restore(h);
    this.setDirty(true);
    return h.label;
  }
  async redo() {
    const h = this.future.pop(); if (!h) return false;
    this.history.push({ label: h.label, ...this.snapshot() });
    await this.restore(h);
    this.setDirty(true);
    return h.label;
  }

  setDirty(v) { if (this.dirty !== v) { this.dirty = v; this.emit('dirty'); } }

  // ---- model değişikliği (açıklamalar vb.) ----
  change(label, fn) {
    const snap = this.snapshot();
    const r = fn(this.model);
    this.pushHistory(label, snap);
    this.emit('model');
    return r;
  }
  objsOn(page) { return this.model.objs.filter((o) => o.page === page); }
  getObj(id) { return this.model.objs.find((o) => o.id === id); }

  // ---- bayt değişikliği (sayfa işlemleri) ----
  // fn(lib) → { order?: yeni sayfa sırası (eski indeksler, -1 = yeni sayfa) }
  async mutate(label, fn) {
    await this.flushForms();
    const snap = this.snapshot();
    const lib = await this.getLib();
    let res;
    try {
      res = (await fn(lib)) || {};
    } catch (e) {
      this.lib = null;
      throw e;
    }
    this.bytes = await saveLib(lib);
    this.lib = null; // pdf-lib belgesi kaydettikten sonra yeniden ayrıştırılır (tutarlılık)
    if (res.order) {
      // yeni sıra: res.order[yeni] = eski (-1: yeni sayfa). Çoğaltılan sayfaların nesneleri de çoğaltılır.
      const used = new Set();
      const out = [];
      res.order.forEach((old, ni) => {
        if (old < 0) return;
        for (const o of this.model.objs) if (o.page === old) {
          if (!used.has(o.id)) { used.add(o.id); out.push({ ...o, page: ni }); }
          else out.push({ ...JSON.parse(JSON.stringify(o)), id: uid(), page: ni });
        }
      });
      this.model.objs = out;
      this.selection.clear();
    }
    this.pushHistory(label, snap);
    await this.reload(res.keepPage);
    this.emit('model');
    return res;
  }

  async reload(keepPage) {
    const old = this.pdf;
    this.pdf = await this.loadPdf(() => null);
    this.watchForms(this.pdf);
    this.emit('reload', { keepPage });
    if (old) setTimeout(() => old.loadingTask.destroy(), 1000);
  }

  // ---- kaydetme ----
  async buildOutput({ flatten = false, security } = {}) {
    await this.flushForms();
    const sec = security !== undefined ? security : this.security;
    if (!this.model.objs.length && !sec && !flatten) return this.bytes;
    const { bakeAll } = await import('../annot/bake.js');
    const lib = await PDFDocument.load(this.bytes, { updateMetadata: false, ignoreEncryption: true });
    await bakeAll(lib, this.model.objs, { flatten });
    if (sec) lib.encrypt({ userPassword: sec.userPassword || '', ownerPassword: sec.ownerPassword || sec.userPassword || '', permissions: sec.permissions || undefined, algorithm: sec.algorithm || 'AES-256' });
    return saveLib(lib, { keepAll: !!sec });
  }

  markSaved(target) {
    if (target) { this.path = target.path || null; this.handle = target.handle || null; this.name = target.name || this.name; this.untitled = false; }
    this.savedAt = Date.now();
    this.setDirty(false);
    this.emit('saved');
  }
}

// erişilemeyen nesneleri at (silinen sayfaların içeriği dosyada kalmasın) ve kaydet
export async function saveLib(lib, { keepAll = false } = {}) {
  if (!keepAll) gc(lib);
  const out = await lib.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  return out;
}

export function gc(lib) {
  const ctx = lib.context;
  const seen = new Set();
  const stack = [];
  const push = (o) => { if (o) stack.push(o); };
  push(ctx.trailerInfo.Root); push(ctx.trailerInfo.Info); push(ctx.trailerInfo.Encrypt);
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof PDFRef) {
      const k = o.tag; if (seen.has(k)) continue; seen.add(k);
      push(ctx.lookup(o));
    } else if (o instanceof PDFDict) {
      for (const [, v] of o.entries()) push(v);
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) push(o.get(i));
    } else if (o && o.dict instanceof PDFDict) {
      for (const [, v] of o.dict.entries()) push(v);
    }
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
}

export async function newBlankPdf(w = 595.28, h = 841.89, n = 1) {
  const lib = await PDFDocument.create();
  for (let i = 0; i < n; i++) lib.addPage([w, h]);
  return lib.save();
}

export { PDFName, PDFString, PDFHexString, PDFNumber, PDFDict, PDFArray, PDFRef, PDFDocument };
