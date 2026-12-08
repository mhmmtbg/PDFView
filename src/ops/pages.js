// Sayfa yönetimi: döndür, sil, taşı, ekle (boş / dosyadan / panodan), çoğalt, değiştir, ayıkla, böl, birleştir,
// kırp, boyutlandır ve "Sayfaları düzenle" ızgara görünümü.
import { PDFDocument, degrees, PDFName, PDFArray, PDFNumber, PDFDict, PDFRef } from '@cantoo/pdf-lib';
import { h, $, $$, btn, dialog, toast, busy, confirm, alertBox, contextMenu, store, esc } from '../ui/dom.js';
import { ic } from '../ui/icons.js';
import * as host from '../core/host.js';
import { saveLib } from '../core/doc.js';
import { imagesToPdfBytes } from './convert.js';

const sorted = (a) => [...new Set(a)].sort((x, y) => x - y);

// "1-3, 5, 8-" → [0,1,2,4,7,...]
export function parseRange(s, n) {
  s = String(s || '').trim().toLowerCase();
  if (!s || s === 'tümü' || s === 'hepsi' || s === 'all') return [...Array(n).keys()];
  if (s === 'tek') return [...Array(n).keys()].filter((i) => i % 2 === 0);
  if (s === 'çift') return [...Array(n).keys()].filter((i) => i % 2 === 1);
  const out = [];
  for (const part of s.split(/[,;\s]+/)) {
    if (!part) continue;
    const m = /^(\d*)\s*-\s*(\d*)$/.exec(part);
    if (m) { const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : n; for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= n) out.push(i - 1); }
    else if (/^\d+$/.test(part)) { const i = +part; if (i >= 1 && i <= n) out.push(i - 1); }
    else throw new Error('Geçersiz sayfa aralığı: ' + part);
  }
  return out;
}
export function rangeText(idx) {
  const a = sorted(idx); const out = [];
  for (let i = 0; i < a.length; i++) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(j > i ? `${a[i] + 1}-${a[j] + 1}` : `${a[i] + 1}`); i = j; }
  return out.join(', ');
}

// Sayfa ağacını verilen sırayla düz olarak yeniden kur (pdf-lib removePage sayfa nesnesini sildiği için kullanılmaz).
// Kaldırılan sayfalara giden başvurular (yer imleri, bağlantılar, adlandırılmış hedefler) en yakın kalan sayfaya yönlenir.
export function setPageOrder(lib, refs, removed = []) {
  const ctx = lib.context;
  const all = lib.getPages();
  for (const p of all) for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
    const nm = PDFName.of(k);
    if (!p.node.get(nm)) { const v = p.node.getInheritableAttribute(nm); if (v) p.node.set(nm, v); }
  }
  const pagesRef = lib.catalog.get(PDFName.of('Pages'));
  const pages = ctx.lookup(pagesRef);
  pages.set(PDFName.of('Kids'), ctx.obj(refs));
  pages.set(PDFName.of('Count'), PDFNumber.of(refs.length));
  for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) pages.delete(PDFName.of(k));
  for (const r of refs) ctx.lookup(r).set(PDFName.of('Parent'), pagesRef);
  if (removed.length) {
    const oldOrder = all.map((p) => p.ref);
    const keep = new Set(refs.map((r) => r.tag));
    const repl = new Map();
    for (const r of removed) {
      let i = oldOrder.findIndex((x) => x.tag === r.tag), j = i;
      while (j < oldOrder.length && !keep.has(oldOrder[j].tag)) j++;
      if (j >= oldOrder.length) { j = i; while (j >= 0 && !keep.has(oldOrder[j].tag)) j--; }
      if (j >= 0 && j < oldOrder.length) repl.set(r.tag, oldOrder[j]);
    }
    const fix = (o) => {
      if (o instanceof PDFArray) { for (let i = 0; i < o.size(); i++) { const v = o.get(i); if (v instanceof PDFRef && repl.has(v.tag)) o.set(i, repl.get(v.tag)); else if (v instanceof PDFArray || v instanceof PDFDict) fix(v); } }
      else if (o instanceof PDFDict) { for (const [k, v] of o.entries()) { if (k === PDFName.of('Parent') || k === PDFName.of('P')) continue; if (v instanceof PDFRef && repl.has(v.tag)) o.set(k, repl.get(v.tag)); else if (v instanceof PDFArray || v instanceof PDFDict) fix(v); } }
    };
    const removedTags = new Set(removed.map((r) => r.tag));
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (removedTags.has(ref.tag)) continue;
      if (obj instanceof PDFDict || obj instanceof PDFArray) fix(obj); else if (obj && obj.dict) fix(obj.dict);
    }
  }
}

// ---- temel işlemler ----
export async function rotatePages(app, idx, deg) {
  const d = app.doc; if (!d || !idx.length) return;
  await busy('Döndürülüyor…', () => d.mutate(idx.length > 1 ? `${idx.length} sayfayı döndür` : 'Sayfayı döndür', (lib) => {
    const pages = lib.getPages();
    for (const i of idx) { const p = pages[i]; p.setRotation(degrees((((p.getRotation().angle + deg) % 360) + 360) % 360)); }
  }));
}

export async function deletePages(app, idx) {
  const d = app.doc; if (!d) return;
  idx = sorted(idx);
  if (idx.length >= d.pageCount) { alertBox('Silinemez', 'Belgedeki tüm sayfalar silinemez; en az bir sayfa kalmalı.'); return; }
  if (idx.length > 1 && !(await confirm('Sayfaları sil', `${idx.length} sayfa (${rangeText(idx)}) silinsin mi?`, 'Sil'))) return;
  await busy('Siliniyor…', () => d.mutate(idx.length > 1 ? `${idx.length} sayfayı sil` : `Sayfa ${idx[0] + 1}'i sil`, (lib) => {
    const refs = lib.getPages().map((p) => p.ref);
    setPageOrder(lib, refs.filter((_, i) => !idx.includes(i)), idx.map((i) => refs[i]));
    return { order: [...Array(d.pageCount).keys()].filter((i) => !idx.includes(i)), keepPage: Math.min(idx[0] + 1, d.pageCount - idx.length) };
  }));
}

export async function reorder(app, order, label = 'Sayfaları yeniden sırala') {
  const d = app.doc;
  await busy('Sıralanıyor…', () => d.mutate(label, (lib) => applyOrder(lib, order)));
}
function applyOrder(lib, order) {
  const refs = lib.getPages().map((p) => p.ref);
  setPageOrder(lib, order.map((o) => refs[o]));
  return { order };
}

export async function movePagesTo(app, idx, at) {
  const d = app.doc, n = d.pageCount;
  idx = sorted(idx);
  const rest = [...Array(n).keys()].filter((i) => !idx.includes(i));
  const pos = at - idx.filter((i) => i < at).length;
  const order = [...rest.slice(0, pos), ...idx, ...rest.slice(pos)];
  if (order.every((v, i) => v === i)) return;
  await reorder(app, order, idx.length > 1 ? `${idx.length} sayfayı taşı` : 'Sayfayı taşı');
}

export async function insertBlank(app, at, size) {
  const d = app.doc;
  await d.mutate('Boş sayfa ekle', (lib) => {
    const pages = lib.getPages();
    const ref = pages[Math.min(Math.max(0, at - 1), pages.length - 1)];
    const sz = size || (ref ? (() => { const b = ref.getCropBox(); const r = ref.getRotation().angle % 180; return r ? [b.height, b.width] : [b.width, b.height]; })() : [595.28, 841.89]);
    lib.insertPage(at, sz);
    const order = [...Array(d.pageCount).keys()]; order.splice(at, 0, -1);
    return { order, keepPage: at + 1 };
  });
}

export async function insertBlankDialog(app) {
  const d = app.doc;
  const where = h('select', {}, h('option', { value: 'after' }, 'Geçerli sayfadan sonra'), h('option', { value: 'before' }, 'Geçerli sayfadan önce'), h('option', { value: 'end' }, 'Belgenin sonuna'), h('option', { value: 'start' }, 'Belgenin başına'));
  const size = h('select', {}, ...Object.keys(SIZES).map((k) => h('option', { value: k }, k)));
  const orient = h('select', {}, h('option', { value: 'p' }, 'Dikey'), h('option', { value: 'l' }, 'Yatay'));
  const count = h('input', { type: 'number', value: '1', min: '1', max: '500' });
  const body = h('div', {}, row('Konum', where), row('Boyut', size), row('Yönlendirme', orient), row('Adet', count));
  if (!(await dialog({ title: 'Boş sayfa ekle', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Ekle', primary: true, value: true }] }))) return;
  const cur = app.view.page - 1;
  const at = { after: cur + 1, before: cur, end: d.pageCount, start: 0 }[where.value];
  let sz = size.value === 'Geçerli sayfa ile aynı' ? null : SIZES[size.value].slice();
  if (sz && orient.value === 'l') sz.reverse();
  const n = Math.max(1, Math.min(500, +count.value || 1));
  await d.mutate(n > 1 ? `${n} boş sayfa ekle` : 'Boş sayfa ekle', (lib) => {
    const pages = lib.getPages();
    const ref = pages[Math.min(Math.max(0, at - 1), pages.length - 1)];
    const b = ref.getCropBox(); const s2 = sz || (ref.getRotation().angle % 180 ? [b.height, b.width] : [b.width, b.height]);
    for (let k = 0; k < n; k++) lib.insertPage(at + k, s2);
    const order = [...Array(d.pageCount).keys()]; order.splice(at, 0, ...Array(n).fill(-1));
    return { order, keepPage: at + 1 };
  });
}
export const SIZES = { 'Geçerli sayfa ile aynı': null, A4: [595.28, 841.89], A3: [841.89, 1190.55], A5: [419.53, 595.28], Letter: [612, 792], Legal: [612, 1008], B5: [498.9, 708.66] };
const row = (label, el) => h('div', { class: 'row' }, h('label', {}, label), el);

// dosyalardan sayfa ekleme (PDF ya da görsel)
export async function insertFromFile(app, at) {
  const files = await host.openFiles({ title: 'Eklenecek dosyaları seçin', accept: 'any' });
  if (!files.length) return;
  if (at == null) at = app.view.page;
  await insertFiles(app, at, files);
}
export async function insertFiles(app, at, files) {
  const d = app.doc;
  const srcs = [];
  for (const f of files) {
    const bytes = f.bytes || new Uint8Array(await f.arrayBuffer());
    srcs.push(await toPdfBytes(app, { name: f.name, bytes }));
  }
  const ok = srcs.filter(Boolean);
  if (!ok.length) return;
  await busy('Sayfalar ekleniyor…', () => d.mutate('Dosyadan sayfa ekle', async (lib) => {
    let k = at; const order = [...Array(d.pageCount).keys()];
    for (const b of ok) {
      const src = await PDFDocument.load(b, { ignoreEncryption: true, updateMetadata: false });
      const copied = await lib.copyPages(src, src.getPageIndices());
      for (const p of copied) { lib.insertPage(k, p); order.splice(k, 0, -1); k++; }
    }
    return { order, keepPage: at + 1 };
  }));
  toast(`${files.length} dosyadan sayfalar eklendi`, 'ok');
}
async function toPdfBytes(app, f) {
  const { isPdf } = await import('../app.js');
  if (isPdf(f.bytes)) {
    try { await PDFDocument.load(f.bytes, { updateMetadata: false }); return f.bytes; }
    catch (e) {
      if (/encrypt/i.test(e.message)) {
        const pw = await app.askPassword(f.name, false); if (pw == null) return null;
        const l = await PDFDocument.load(f.bytes, { password: pw, updateMetadata: false }); return l.save();
      }
      return f.bytes;
    }
  }
  const { toPdfFromFile } = await import('./convert.js');
  const r = await toPdfFromFile(f);
  return r && r.bytes;
}
export async function insertClipboard(app) {
  try {
    const items = await navigator.clipboard.read();
    for (const it of items) for (const t of it.types) if (t.startsWith('image/')) {
      const b = new Uint8Array(await (await it.getType(t)).arrayBuffer());
      await insertFiles(app, app.view.page, [{ name: 'pano.png', bytes: b }]); return;
    }
    toast('Panoda görsel yok');
  } catch (e) { toast('Panoya erişilemedi: ' + e.message, 'err'); }
}

export async function copyFromDoc(app, src, idx, at) {
  const d = app.doc;
  const out = await src.buildOutput();
  await busy('Sayfalar kopyalanıyor…', () => d.mutate('Sayfaları kopyala', async (lib) => {
    const s = await PDFDocument.load(out, { ignoreEncryption: true, updateMetadata: false });
    const copied = await lib.copyPages(s, sorted(idx));
    const order = [...Array(d.pageCount).keys()];
    copied.forEach((p, k) => { lib.insertPage(at + k, p); order.splice(at + k, 0, -1); });
    return { order };
  }));
}

export async function duplicatePages(app, idx) {
  const d = app.doc; idx = sorted(idx);
  await d.mutate('Sayfayı çoğalt', async (lib) => {
    const copied = await lib.copyPages(lib, idx);
    const at = idx[idx.length - 1] + 1;
    const refs = lib.getPages().map((p) => p.ref);
    for (const p of copied) lib.addPage(p);
    const nrefs = refs.slice(); nrefs.splice(at, 0, ...copied.map((p) => p.ref));
    setPageOrder(lib, nrefs);
    const order = [...Array(d.pageCount).keys()]; order.splice(at, 0, ...idx);
    return { order, keepPage: at + 1 };
  });
}

export async function replaceDialog(app, idx) {
  const d = app.doc;
  idx = idx || [app.view.page - 1];
  const files = await host.openFiles({ title: 'Yeni sayfaların alınacağı dosya', accept: 'any', multi: false });
  if (!files[0]) return;
  const bytes = await toPdfBytes(app, files[0]); if (!bytes) return;
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const orig = h('input', { type: 'text', value: rangeText(idx) });
  const from = h('input', { type: 'text', value: `1-${Math.min(src.getPageCount(), idx.length)}` });
  const body = h('div', {}, h('div', { class: 'hint' }, `“${files[0].name}” · ${src.getPageCount()} sayfa`), row('Değiştirilecek sayfalar', orig), row('Yerine gelecekler', from));
  if (!(await dialog({ title: 'Sayfaları değiştir', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Değiştir', primary: true, value: true }] }))) return;
  try {
    const a = sorted(parseRange(orig.value, d.pageCount)), b = parseRange(from.value, src.getPageCount());
    if (a.length !== b.length) throw new Error(`Sayfa sayıları eşleşmiyor (${a.length} ↔ ${b.length})`);
    await busy('Değiştiriliyor…', () => d.mutate('Sayfaları değiştir', async (lib) => {
      const copied = await lib.copyPages(src, b);
      const order = [...Array(d.pageCount).keys()];
      const refs = lib.getPages().map((p) => p.ref);
      for (const p of copied) lib.addPage(p);
      const nrefs = refs.slice(); const removed = [];
      a.forEach((pi, k) => { removed.push(refs[pi]); nrefs[pi] = copied[k].ref; order[pi] = -1; });
      setPageOrder(lib, nrefs, removed);
      return { order };
    }));
  } catch (e) { alertBox('Değiştirilemedi', e.message); }
}

export async function rotateDialog(app) {
  const d = app.doc;
  const r = h('input', { type: 'text', value: 'tümü' });
  const dir = h('select', {}, h('option', { value: '90' }, 'Saat yönünde 90°'), h('option', { value: '-90' }, 'Saat yönünün tersine 90°'), h('option', { value: '180' }, '180°'));
  const which = h('select', {}, h('option', { value: 'all' }, 'Tüm sayfalar (aralıktaki)'), h('option', { value: 'odd' }, 'Yalnız tek sayfalar'), h('option', { value: 'even' }, 'Yalnız çift sayfalar'), h('option', { value: 'land' }, 'Yalnız yatay sayfalar'), h('option', { value: 'port' }, 'Yalnız dikey sayfalar'));
  const body = h('div', {}, row('Sayfalar', r), h('div', { class: 'hint' }, 'ör. 1-3, 5, 8-  · “tümü”, “tek”, “çift”'), row('Yön', dir), row('Uygula', which));
  if (!(await dialog({ title: 'Sayfaları döndür', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Döndür', primary: true, value: true }] }))) return;
  try {
    let idx = parseRange(r.value, d.pageCount);
    if (which.value !== 'all') {
      const out = [];
      for (const i of idx) {
        const p = await d.pdf.getPage(i + 1); const vp = p.getViewport({ scale: 1 });
        if ((which.value === 'odd' && i % 2 === 0) || (which.value === 'even' && i % 2 === 1) || (which.value === 'land' && vp.width > vp.height) || (which.value === 'port' && vp.height >= vp.width)) out.push(i);
      }
      idx = out;
    }
    if (idx.length) await rotatePages(app, idx, +dir.value);
  } catch (e) { alertBox('Hata', e.message); }
}

// ---- ayıkla ----
export async function extractDialog(app) {
  const d = app.doc;
  return extractPages(app, [app.view.page - 1], true);
}
export async function extractPages(app, idx, ask = true) {
  const d = app.doc;
  const r = h('input', { type: 'text', value: rangeText(idx) });
  const sep = h('input', { type: 'checkbox' });
  const del = h('input', { type: 'checkbox' });
  const body = h('div', {}, row('Sayfalar', r), h('label', { class: 'chk' }, sep, 'Her sayfayı ayrı dosya olarak kaydet'), h('label', { class: 'chk' }, del, 'Ayıkladıktan sonra bu belgeden sil'));
  if (ask && !(await dialog({ title: 'Sayfaları ayıkla', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Ayıkla', primary: true, value: true }] }))) return;
  let list;
  try { list = sorted(parseRange(r.value, d.pageCount)); } catch (e) { alertBox('Hata', e.message); return; }
  if (!list.length) return;
  const base = d.name.replace(/\.pdf$/i, '');
  await busy('Ayıklanıyor…', async () => {
    const out = await d.buildOutput();
    const src = await PDFDocument.load(out, { ignoreEncryption: true, updateMetadata: false });
    if (sep.checked) {
      const files = [];
      for (const i of list) { const n = await PDFDocument.create(); for (const p of await n.copyPages(src, [i])) n.addPage(p); files.push({ name: `${base} - sayfa ${i + 1}.pdf`, bytes: await n.save() }); }
      const res = await host.saveMany(files, base + ' - sayfalar.zip');
      if (res) toast(`${files.length} dosya kaydedildi`, 'ok');
    } else {
      const n = await PDFDocument.create();
      for (const p of await n.copyPages(src, list)) n.addPage(p);
      const bytes = await n.save();
      await app.openBytes({ name: `${base} - sayfa ${rangeText(list).replace(/, /g, ',')}.pdf`, bytes });
      app.doc.setDirty(true);
    }
  });
  if (del.checked && list.length < d.pageCount) { app.activate(d); await deletePages(app, list); }
}

// ---- böl ----
export async function splitDialog(app) {
  const d = app.doc;
  const mode = h('select', {}, h('option', { value: 'n' }, 'Her N sayfada bir'), h('option', { value: 'ranges' }, 'Sayfa aralıklarına göre'), h('option', { value: 'size' }, 'En büyük dosya boyutuna göre'), h('option', { value: 'bm' }, 'Üst düzey yer imlerine göre'));
  const n = h('input', { type: 'number', value: '1', min: '1' });
  const ranges = h('input', { type: 'text', placeholder: 'ör. 1-3; 4-10; 11-' });
  const mb = h('input', { type: 'number', value: '5', min: '0.1', step: '0.5' });
  const rows = { n: row('Sayfa sayısı', n), ranges: row('Aralıklar', ranges), size: row('En fazla (MB)', mb), bm: h('div', { class: 'hint' }, 'Her üst düzey yer imi yeni bir dosya başlatır.') };
  const box = h('div');
  const upd = () => { box.innerHTML = ''; box.append(rows[mode.value]); };
  mode.onchange = upd; upd();
  const body = h('div', {}, h('div', { class: 'hint' }, `${d.name} · ${d.pageCount} sayfa`), row('Bölme ölçütü', mode), box, h('div', { class: 'hint' }, 'Parçalar seçeceğiniz klasöre “ad_parça1.pdf …” olarak kaydedilir (tarayıcıda ZIP).'));
  if (!(await dialog({ title: 'Belgeyi böl', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Böl', primary: true, value: true }] }))) return;
  try {
    const N = d.pageCount;
    let groups = [];
    if (mode.value === 'n') { const k = Math.max(1, +n.value | 0); for (let i = 0; i < N; i += k) groups.push([...Array(Math.min(k, N - i)).keys()].map((x) => x + i)); }
    else if (mode.value === 'ranges') groups = ranges.value.split(/[;|]/).map((s) => s.trim()).filter(Boolean).map((s) => parseRange(s, N)).filter((g) => g.length);
    else if (mode.value === 'bm') {
      const ol = (await d.pdf.getOutline()) || [];
      const starts = [];
      for (const it of ol) { try { let dest = it.dest; if (typeof dest === 'string') dest = await d.pdf.getDestination(dest); if (dest) starts.push(typeof dest[0] === 'object' ? await d.pdf.getPageIndex(dest[0]) : dest[0]); } catch {} }
      const st = sorted([0, ...starts]);
      for (let i = 0; i < st.length; i++) groups.push([...Array((st[i + 1] ?? N) - st[i]).keys()].map((x) => x + st[i]));
    }
    const base = d.name.replace(/\.pdf$/i, '');
    await busy('Bölünüyor…', async (prog) => {
      const out = await d.buildOutput();
      const src = await PDFDocument.load(out, { ignoreEncryption: true, updateMetadata: false });
      const files = [];
      if (mode.value === 'size') {
        const limit = Math.max(0.05, +mb.value) * 1048576;
        let cur = await PDFDocument.create(), curPages = [];
        for (let i = 0; i < N; i++) {
          const test = await PDFDocument.create();
          for (const p of await test.copyPages(src, [...curPages, i])) test.addPage(p);
          const sz = (await test.save()).length;
          if (sz > limit && curPages.length) { const f = await PDFDocument.create(); for (const p of await f.copyPages(src, curPages)) f.addPage(p); files.push(await f.save()); curPages = [i]; }
          else curPages.push(i);
          prog((i + 1) / N);
        }
        if (curPages.length) { const f = await PDFDocument.create(); for (const p of await f.copyPages(src, curPages)) f.addPage(p); files.push(await f.save()); }
        void cur;
      } else {
        for (const [k, g] of groups.entries()) { const f = await PDFDocument.create(); for (const p of await f.copyPages(src, g)) f.addPage(p); files.push(await f.save()); prog((k + 1) / groups.length); }
      }
      const res = await host.saveMany(files.map((b, k) => ({ name: `${base}_parça${k + 1}.pdf`, bytes: b })), base + '_parçalar.zip');
      if (res) toast(`${files.length} parça kaydedildi`, 'ok');
    });
  } catch (e) { alertBox('Bölünemedi', e.message); }
}

// ---- birleştir ----
export async function mergeDialog(app) {
  const items = app.docs.map((d) => ({ name: d.name, doc: d, pages: d.pageCount }));
  const list = h('div', { style: { border: '1px solid var(--line)', borderRadius: '6px', minHeight: '160px', maxHeight: '46vh', overflow: 'auto' } });
  const render = () => {
    list.innerHTML = '';
    if (!items.length) list.append(h('div', { class: 'empty' }, 'Dosya ekleyin ya da buraya sürükleyin.'));
    items.forEach((it, i) => {
      const r = h('div', { class: 'list-item', draggable: 'true' });
      r.innerHTML = ic('file', 16) + `<span class="grow">${esc(it.name)}</span><span style="color:var(--fg3);font-size:12px">${it.pages != null ? it.pages + ' sayfa' : ''}</span>`;
      const rng = h('input', { type: 'text', value: it.range || '', placeholder: 'tümü', title: 'Sayfa aralığı', style: { width: '80px', height: '24px', border: '1px solid var(--line2)', borderRadius: '4px', background: 'var(--bg2)', padding: '0 4px' } });
      rng.oninput = () => (it.range = rng.value); rng.onkeydown = (e) => e.stopPropagation();
      r.append(rng, btn('up', 'Yukarı', () => { if (i > 0) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; render(); } }, { cls: 'sm' }), btn('down', 'Aşağı', () => { if (i < items.length - 1) { [items[i + 1], items[i]] = [items[i], items[i + 1]]; render(); } }, { cls: 'sm' }), btn('x', 'Kaldır', () => { items.splice(i, 1); render(); }, { cls: 'sm' }));
      r.ondragstart = (e) => e.dataTransfer.setData('text/pv-merge', String(i));
      r.ondragover = (e) => e.preventDefault();
      r.ondrop = (e) => { e.preventDefault(); const from = +e.dataTransfer.getData('text/pv-merge'); if (isNaN(from)) return; const [x] = items.splice(from, 1); items.splice(i, 0, x); render(); };
      list.append(r);
    });
  };
  const addFiles = async (files) => {
    for (const f of files) {
      const bytes = f.bytes || new Uint8Array(await f.arrayBuffer());
      const b = await toPdfBytes(app, { name: f.name, bytes });
      if (!b) continue;
      let pages = null; try { pages = (await PDFDocument.load(b, { ignoreEncryption: true, updateMetadata: false })).getPageCount(); } catch {}
      items.push({ name: f.name, bytes: b, pages });
    }
    render();
  };
  list.ondragover = (e) => e.preventDefault();
  list.ondrop = (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } };
  const add = h('button', { class: 'tb', type: 'button', html: ic('plus', 16) }, 'Dosya ekle…');
  add.onclick = async () => addFiles(await host.openFiles({ title: 'Birleştirilecek dosyalar', accept: 'any' }));
  const bm = h('input', { type: 'checkbox', checked: true });
  const body = h('div', {}, h('div', { style: { display: 'flex', gap: '8px' } }, add, h('button', { class: 'tb', onclick: () => { items.sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true })); render(); } }, 'Ada göre sırala')), list, h('label', { class: 'chk' }, bm, 'Her dosya için yer imi oluştur'), h('div', { class: 'hint' }, 'Sürükleyerek sıralayın. Görsel, metin ve (exe + Office ile) Office dosyaları da eklenebilir.'));
  render();
  if (!(await dialog({ title: 'Dosyaları birleştir', body, width: 620, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Birleştir', primary: true, value: true }] }))) return;
  if (!items.length) return;
  try {
    const bytes = await busy('Birleştiriliyor…', async (prog) => {
      const out = await PDFDocument.create();
      const marks = [];
      for (const [k, it] of items.entries()) {
        const b = it.doc ? await it.doc.buildOutput() : it.bytes;
        const src = await PDFDocument.load(b, { ignoreEncryption: true, updateMetadata: false });
        const idx = it.range ? parseRange(it.range, src.getPageCount()) : src.getPageIndices();
        marks.push({ title: it.name.replace(/\.[^.]+$/, ''), page: out.getPageCount() });
        for (const p of await out.copyPages(src, idx)) out.addPage(p);
        prog((k + 1) / items.length);
      }
      if (bm.checked) writeSimpleOutline(out, marks);
      return saveLib(out);
    });
    const doc = await app.openBytes({ name: 'Birleştirilmiş.pdf', bytes });
    if (doc) doc.setDirty(true);
  } catch (e) { alertBox('Birleştirilemedi', e.message); }
}

export function writeSimpleOutline(lib, marks) {
  const ctx = lib.context;
  if (!marks.length) return;
  const pages = lib.getPages();
  const outRef = ctx.nextRef();
  const refs = marks.map(() => ctx.nextRef());
  marks.forEach((m, i) => {
    const d = { Title: hexText(m.title), Parent: outRef, Dest: [pages[m.page].ref, PDFName.of('Fit')] };
    if (i > 0) d.Prev = refs[i - 1];
    if (i < marks.length - 1) d.Next = refs[i + 1];
    ctx.assign(refs[i], ctx.obj(d));
  });
  ctx.assign(outRef, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: marks.length }));
  lib.catalog.set(PDFName.of('Outlines'), outRef);
}
import { PDFHexString as HX } from '@cantoo/pdf-lib';
const hexText = (s) => HX.fromText(s);

// ---- kırp ----
export async function cropDialog(app, { page, rect, pages: pg } = {}) {
  const d = app.doc;
  const cur = page ?? app.view.page - 1;
  const p = await d.pdf.getPage(cur + 1);
  const [vx0, vy0, vx1, vy1] = p.view;
  const mmPt = 72 / 25.4;
  let m = rect ? { l: rect[0] - vx0, b: rect[1] - vy0, r: vx1 - rect[2], t: vy1 - rect[3] } : { l: 0, b: 0, r: 0, t: 0 };
  const inp = (k) => { const i = h('input', { type: 'number', step: '0.5', min: '0', value: (Math.max(0, m[k]) / mmPt).toFixed(1) }); i.onkeydown = (e) => e.stopPropagation(); return i; };
  const L = inp('l'), R = inp('r'), T = inp('t'), B = inp('b');
  const rng = h('input', { type: 'text', value: pg ? rangeText(pg) : rect ? String(cur + 1) : 'tümü' });
  const auto = h('button', { class: 'tb', type: 'button' }, 'Beyaz kenarları bul');
  auto.onclick = async () => { const a = await whiteMargins(p); L.value = (a.l / mmPt).toFixed(1); R.value = (a.r / mmPt).toFixed(1); T.value = (a.t / mmPt).toFixed(1); B.value = (a.b / mmPt).toFixed(1); };
  const tool = h('button', { class: 'tb', type: 'button', html: ic('crop', 16) }, 'Sayfada çiz');
  const body = h('div', {},
    h('div', { class: 'hint' }, `Sayfa ${cur + 1}: ${((vx1 - vx0) / mmPt).toFixed(0)} × ${((vy1 - vy0) / mmPt).toFixed(0)} mm. Kenar boşlukları (mm):`),
    row('Üst', T), row('Alt', B), row('Sol', L), row('Sağ', R),
    h('div', { style: { display: 'flex', gap: '8px' } }, auto, tool),
    row('Sayfalar', rng), h('div', { class: 'hint' }, 'Kırpma görünür alanı değiştirir (CropBox). İçerik silinmez; kırpmayı geri almak için Geri al ya da kenarları 0 yapın.'));
  let drawn = false;
  tool.onclick = () => { drawn = true; document.querySelector('#overlay .dialog')?._close(null); app.setTool('cropbox'); toast('Sayfada kırpılacak alanı çizin'); };
  const ok = await dialog({ title: 'Sayfaları kırp', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Kırp', primary: true, value: true }] });
  if (!ok || drawn) return;
  if (app.tool === 'cropbox') app.setTool('select');
  try {
    const idx = parseRange(rng.value, d.pageCount);
    const mm = { l: +L.value * mmPt, r: +R.value * mmPt, t: +T.value * mmPt, b: +B.value * mmPt };
    await busy('Kırpılıyor…', () => d.mutate('Sayfaları kırp', (lib) => {
      const pages = lib.getPages();
      for (const i of idx) {
        const pp = pages[i]; const mb = pp.getMediaBox();
        const cb = pp.getCropBox();
        // görünüm (pdf.js view) = CropBox ∩ MediaBox; kenarlar bu kutudan ölçülür
        const base = { x: Math.max(cb.x, mb.x), y: Math.max(cb.y, mb.y) };
        const w = Math.min(cb.x + cb.width, mb.x + mb.width) - base.x, hh = Math.min(cb.y + cb.height, mb.y + mb.height) - base.y;
        // döndürülmüş sayfalarda kenar adları ekrana göre
        const rot = pp.getRotation().angle % 360;
        let { l, r, t, b } = mm;
        if (rot === 90) [l, t, r, b] = [b, l, t, r]; else if (rot === 180) [l, t, r, b] = [r, b, l, t]; else if (rot === 270) [l, t, r, b] = [t, r, b, l];
        if (l + r >= w || t + b >= hh) throw new Error(`Sayfa ${i + 1} için kenarlar çok büyük`);
        pp.setCropBox(base.x + l, base.y + b, w - l - r, hh - t - b);
      }
    }));
  } catch (e) { alertBox('Kırpılamadı', e.message); }
}
async function whiteMargins(page) {
  const vp = page.getViewport({ scale: 0.5 });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d');
  await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
  const { data, width: W, height: H } = ctx.getImageData(0, 0, c.width, c.height);
  const blank = (x, y) => { const k = (y * W + x) * 4; return data[k] > 245 && data[k + 1] > 245 && data[k + 2] > 245; };
  let t = 0, b = H - 1, l = 0, r = W - 1;
  const rowBlank = (y) => { for (let x = 0; x < W; x += 2) if (!blank(x, y)) return false; return true; };
  const colBlank = (x) => { for (let y = 0; y < H; y += 2) if (!blank(x, y)) return false; return true; };
  while (t < b && rowBlank(t)) t++; while (b > t && rowBlank(b)) b--; while (l < r && colBlank(l)) l++; while (r > l && colBlank(r)) r--;
  const pad = 4, k = 1 / 0.5;
  return { t: Math.max(0, t - pad) * k, b: Math.max(0, H - 1 - b - pad) * k, l: Math.max(0, l - pad) * k, r: Math.max(0, W - 1 - r - pad) * k };
}

// ---- sayfa boyutu / ölçek ----
export async function resizeDialog(app) {
  const d = app.doc;
  const size = h('select', {}, ...Object.keys(SIZES).filter((k) => SIZES[k]).map((k) => h('option', { value: k }, k)), h('option', { value: 'custom' }, 'Özel (mm)'));
  const cw = h('input', { type: 'number', value: '210' }), ch = h('input', { type: 'number', value: '297' });
  const orient = h('select', {}, h('option', { value: 'auto' }, 'Sayfaya göre'), h('option', { value: 'p' }, 'Dikey'), h('option', { value: 'l' }, 'Yatay'));
  const fit = h('select', {}, h('option', { value: 'fit' }, 'İçeriği sığacak şekilde ölçekle'), h('option', { value: 'none' }, 'Ölçekleme (ortala)'));
  const rng = h('input', { type: 'text', value: 'tümü' });
  const body = h('div', {}, row('Yeni boyut', size), row('Özel gen. × yük.', h('div', { style: { display: 'flex', gap: '4px', flex: 1 } }, cw, ch)), row('Yönlendirme', orient), row('İçerik', fit), row('Sayfalar', rng));
  if (!(await dialog({ title: 'Sayfa boyutunu değiştir', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Uygula', primary: true, value: true }] }))) return;
  try {
    const idx = parseRange(rng.value, d.pageCount);
    const mm = 72 / 25.4;
    let base = size.value === 'custom' ? [+cw.value * mm, +ch.value * mm] : SIZES[size.value];
    await busy('Boyutlandırılıyor…', () => d.mutate('Sayfa boyutu', (lib) => {
      const pages = lib.getPages();
      for (const i of idx) {
        const p = pages[i];
        const cb = p.getCropBox();
        const rot = p.getRotation().angle % 180;
        let [W, H] = base;
        const land = rot ? cb.height > cb.width : cb.width > cb.height;
        if ((orient.value === 'auto' && land) || orient.value === 'l') [W, H] = [Math.max(W, H), Math.min(W, H)]; else [W, H] = [Math.min(W, H), Math.max(W, H)];
        if (rot) [W, H] = [H, W];
        const s = fit.value === 'fit' ? Math.min(W / cb.width, H / cb.height) : 1;
        const tx = (W - cb.width * s) / 2 - cb.x * s, ty = (H - cb.height * s) / 2 - cb.y * s;
        transformPage(lib, p, [s, 0, 0, s, tx, ty]);
        p.setMediaBox(0, 0, W, H); p.setCropBox(0, 0, W, H);
        for (const k of ['TrimBox', 'BleedBox', 'ArtBox']) p.node.delete(PDFName.of(k));
      }
    }));
  } catch (e) { alertBox('Hata', e.message); }
}

// sayfa içeriğini ve açıklamalarını bir matrisle dönüştür
export function transformPage(lib, page, m) {
  const ctx = lib.context;
  const pre = ctx.register(ctx.flateStream(`q ${m.map((v) => +v.toFixed(5)).join(' ')} cm\n`));
  const post = ctx.register(ctx.flateStream('Q\n'));
  const c = page.node.get(PDFName.of('Contents'));
  const arr = [];
  if (c) { const v = c instanceof PDFRef ? ctx.lookup(c) : c; if (v instanceof PDFArray) for (let i = 0; i < v.size(); i++) arr.push(v.get(i)); else arr.push(c); }
  page.node.set(PDFName.of('Contents'), ctx.obj([pre, ...arr, post]));
  const tp = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const annots = page.node.Annots();
  if (!annots) return;
  for (let i = 0; i < annots.size(); i++) {
    const a = annots.lookup(i); if (!(a instanceof PDFDict)) continue;
    for (const key of ['Rect', 'QuadPoints', 'L', 'Vertices', 'InkList', 'CL']) {
      const v = a.lookup(PDFName.of(key)); if (!(v instanceof PDFArray)) continue;
      const fix = (arr2) => { for (let k = 0; k + 1 < arr2.size(); k += 2) { const x = arr2.lookup(k), y = arr2.lookup(k + 1); if (!(x instanceof PDFNumber)) { if (x instanceof PDFArray) fix(x); continue; } const [nx, ny] = tp(x.asNumber(), y.asNumber()); arr2.set(k, PDFNumber.of(nx)); arr2.set(k + 1, PDFNumber.of(ny)); } };
      if (key === 'InkList') { for (let k = 0; k < v.size(); k++) { const s = v.lookup(k); if (s instanceof PDFArray) fix(s); } } else fix(v);
    }
    // görünüm akışı Rect'e eşlendiği için ayrıca dönüştürmeye gerek yok
  }
}

// ---------------- Sayfaları düzenle (ızgara) ----------------
let org = null;
export function openOrganize(app) {
  closeOrganize(app);
  const d = app.doc; if (!d) return;
  const wrap = h('div', { class: 'organize' });
  const grid = h('div', { class: 'thumbs' });
  const sel = new Set(); let anchor = null;
  let size = store.get('orgSize', 160);
  const bar = h('div', { style: { position: 'sticky', top: '0', zIndex: 3, display: 'flex', gap: '4px', alignItems: 'center', padding: '6px 12px', background: 'var(--bg)', borderBottom: '1px solid var(--line)' } });
  const info = h('span', { style: { color: 'var(--fg2)', marginLeft: '8px' } });
  const ps = () => (sel.size ? sorted([...sel]) : []);
  const needSel = (fn) => () => { if (!sel.size) { toast('Önce sayfa seçin (tıklayın; Ctrl/Shift ile çoklu)'); return; } fn(ps()); };
  const zoom = h('input', { type: 'range', min: '90', max: '320', value: size, title: 'Küçük resim boyutu', style: { width: '120px' } });
  zoom.oninput = () => { size = +zoom.value; store.set('orgSize', size); build(); };
  bar.append(
    btn('filePlus', 'Boş sayfa ekle', () => insertBlank(app, sel.size ? Math.max(...sel) + 1 : d.pageCount), { label: 'Ekle' }),
    btn('fileUp', 'Dosyadan ekle', () => insertFromFile(app, sel.size ? Math.max(...sel) + 1 : d.pageCount), { label: 'Dosyadan' }),
    btn('rotateCcw', 'Sola döndür', needSel((p) => rotatePages(app, p, -90))), btn('rotateCw', 'Sağa döndür', needSel((p) => rotatePages(app, p, 90))),
    btn('trash', 'Sil', needSel((p) => deletePages(app, p))), btn('fileOutput', 'Ayıkla', needSel((p) => extractPages(app, p)), { label: 'Ayıkla' }),
    btn('copy', 'Çoğalt', needSel((p) => duplicatePages(app, p))), btn('replace', 'Değiştir', needSel((p) => replaceDialog(app, p)), { label: 'Değiştir' }),
    btn('split', 'Böl', () => splitDialog(app), { label: 'Böl' }), btn('combine', 'Birleştir', () => mergeDialog(app), { label: 'Birleştir' }),
    h('div', { class: 'sep' }), btn('', 'Tümünü seç', () => { for (let i = 0; i < d.pageCount; i++) sel.add(i); mark(); }, { label: 'Tümünü seç' }), info, h('div', { class: 'spacer', style: { flex: 1 } }), zoom);
  wrap.append(bar, grid);
  app.view.el.querySelector('.viewer-wrap').append(wrap);
  const mark = () => { $$('.thumb', grid).forEach((t) => t.classList.toggle('selected', sel.has(+t.dataset.i))); info.textContent = sel.size ? `${sel.size} sayfa seçili` : `${d.pageCount} sayfa`; };
  let obs = null;
  const build = () => {
    grid.innerHTML = '';
    if (obs) obs.disconnect();
    const pdf = d.pdf;
    obs = new IntersectionObserver((ents) => { for (const en of ents) if (en.isIntersecting) { obs.unobserve(en.target); drawOrg(pdf, en.target, +en.target.dataset.i, size); } }, { root: wrap, rootMargin: '400px' });
    for (let i = 0; i < d.pageCount; i++) {
      const t = h('div', { class: 'thumb', dataset: { i }, draggable: 'true' });
      t.append(h('div', { class: 'img', style: { width: size + 'px', height: Math.round(size * 1.3) + 'px' } }), h('div', { class: 'no' }, String(i + 1)));
      const tools = h('div', { class: 'tools' }, btn('rotateCcw', 'Sola döndür', (e) => { e.stopPropagation(); rotatePages(app, [i], -90); }, { cls: 'sm' }), btn('rotateCw', 'Sağa döndür', (e) => { e.stopPropagation(); rotatePages(app, [i], 90); }, { cls: 'sm' }), btn('trash', 'Sil', (e) => { e.stopPropagation(); deletePages(app, [i]); }, { cls: 'sm' }), btn('plus', 'Arkasına boş sayfa', (e) => { e.stopPropagation(); insertBlank(app, i + 1); }, { cls: 'sm' }));
      t.append(tools);
      t.onclick = (e) => {
        if (e.shiftKey && anchor != null) { sel.clear(); for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) sel.add(k); }
        else if (e.ctrlKey || e.metaKey) { sel.has(i) ? sel.delete(i) : sel.add(i); anchor = i; }
        else { sel.clear(); sel.add(i); anchor = i; }
        mark();
      };
      t.ondblclick = () => { app.setMode(null); app.view.page = i + 1; };
      t.oncontextmenu = (e) => {
        if (!sel.has(i)) { sel.clear(); sel.add(i); mark(); }
        const p = ps();
        contextMenu(e, [
          { label: 'Sağa döndür', icon: 'rotateCw', action: () => rotatePages(app, p, 90) }, { label: 'Sola döndür', icon: 'rotateCcw', action: () => rotatePages(app, p, -90) },
          { label: 'Sil', icon: 'trash', action: () => deletePages(app, p) }, { label: 'Çoğalt', icon: 'copy', action: () => duplicatePages(app, p) },
          { label: 'Ayıkla…', icon: 'fileOutput', action: () => extractPages(app, p) }, { label: 'Değiştir…', icon: 'replace', action: () => replaceDialog(app, p) },
          { label: 'Kırp…', icon: 'crop', action: () => cropDialog(app, { pages: p }) },
          '-', { label: 'Önüne boş sayfa', action: () => insertBlank(app, p[0]) }, { label: 'Arkasına boş sayfa', action: () => insertBlank(app, p[p.length - 1] + 1) },
          { label: 'Başa taşı', action: () => movePagesTo(app, p, 0) }, { label: 'Sona taşı', action: () => movePagesTo(app, p, d.pageCount) },
        ]);
      };
      t.ondragstart = (e) => { if (!sel.has(i)) { sel.clear(); sel.add(i); mark(); } e.dataTransfer.setData('text/pv-pages', JSON.stringify({ doc: d.id, pages: ps() })); };
      t.ondragover = (e) => { e.preventDefault(); const r = t.getBoundingClientRect(); $$('.drop-before,.drop-after', grid).forEach((x) => x.classList.remove('drop-before', 'drop-after')); t.classList.add(e.clientX > r.left + r.width / 2 ? 'drop-after' : 'drop-before'); };
      t.ondragleave = () => t.classList.remove('drop-before', 'drop-after');
      t.ondrop = async (e) => {
        e.preventDefault(); const after = t.classList.contains('drop-after'); t.classList.remove('drop-before', 'drop-after');
        const at = i + (after ? 1 : 0);
        if (e.dataTransfer.files.length) { await insertFiles(app, at, [...e.dataTransfer.files]); return; }
        const data = JSON.parse(e.dataTransfer.getData('text/pv-pages') || 'null'); if (!data) return;
        if (data.doc === d.id) await movePagesTo(app, data.pages, at); else { const src = app.docs.find((x) => x.id === data.doc); if (src) await copyFromDoc(app, src, data.pages, at); }
        sel.clear();
      };
      grid.append(t);
      obs.observe(t);
    }
    mark();
  };
  build();
  const off = d.on((what) => { if (what === 'reload') { sel.clear(); build(); } });
  org = { wrap, off, doc: d };
  wrap.tabIndex = 0;
  wrap.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete') && sel.size) { e.preventDefault(); deletePages(app, ps()); }
    if (e.key === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); for (let i = 0; i < d.pageCount; i++) sel.add(i); mark(); }
  });
}
async function drawOrg(pdf, el, i, W) {
  try {
    const page = await pdf.getPage(i + 1);
    const vp0 = page.getViewport({ scale: 1 });
    const s = W / Math.max(vp0.width, vp0.height * 0.77), dpr = Math.min(2, devicePixelRatio || 1);
    const vp = page.getViewport({ scale: s * dpr });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    c.style.width = Math.round(vp.width / dpr) + 'px'; c.style.height = Math.round(vp.height / dpr) + 'px';
    await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp }).promise;
    const im = el.querySelector('.img'); im.style.height = 'auto'; im.style.width = 'auto'; im.innerHTML = ''; im.append(c);
  } catch {}
}
export function closeOrganize() { if (org) { org.wrap.remove(); org.off(); org = null; } }

export { imagesToPdfBytes };
