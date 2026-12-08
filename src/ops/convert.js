// Dönüştürme: PDF → Word / Excel / PowerPoint / görsel / metin / HTML / PDF-A / XFDF; görsel, metin, Office → PDF.
// Office kurulu bilgisayarda (PDFView.exe) Word/Excel/PowerPoint kendisi kullanılır (en yüksek doğruluk);
// değilse yerleşik dönüştürücüler çalışır.
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFArray, PDFDict, PDFRawStream, PDFRef, StandardFonts } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { zipSync, strToU8 } from 'fflate';
import { h, dialog, toast, busy, alertBox, esc, store } from '../ui/dom.js';
import { ic } from '../ui/icons.js';
import * as host from '../core/host.js';
import { fontBytes, pdfjsLib, b64ToBytes, assets } from '../core/pdfjs.js';
import { pageItems, toLines, toParagraphs, pageImages, imageBytes } from './text.js';
import { parseRange } from './pages.js';
import { TYPES, fmtDate, bbox } from '../annot/util.js';

const row = (label, el) => h('div', { class: 'row' }, h('label', {}, label), el);
const extOf = (n) => (String(n).match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
const IMG_EXT = ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'tif', 'tiff', 'svg'];
const OFFICE = { doc: 'word2pdf', docx: 'word2pdf', rtf: 'word2pdf', odt: 'word2pdf', xls: 'excel2pdf', xlsx: 'excel2pdf', ods: 'excel2pdf', csv: 'excel2pdf', ppt: 'ppt2pdf', pptx: 'ppt2pdf', odp: 'ppt2pdf' };

// ---------------- PDF'e ----------------
export async function toPdfFromFile({ name, path, bytes }) {
  const ext = extOf(name);
  if (IMG_EXT.includes(ext)) return { name: name.replace(/\.[^.]+$/, '') + '.pdf', bytes: await imagesToPdfBytes([{ name, bytes }]) };
  if (ext === 'txt' || ext === 'md' || ext === 'log' || ext === 'csv' && !host.native) return { name: name.replace(/\.[^.]+$/, '') + '.pdf', bytes: await textToPdfBytes(new TextDecoder().decode(bytes)) };
  if (ext === 'html' || ext === 'htm') return { name: name.replace(/\.[^.]+$/, '') + '.pdf', bytes: await htmlToPdfBytes(new TextDecoder().decode(bytes)) };
  if (OFFICE[ext]) {
    const r = await officeConvert(OFFICE[ext], { name, path, bytes }, 'pdf');
    if (r) return { name: name.replace(/\.[^.]+$/, '') + '.pdf', bytes: r };
    return null;
  }
  await alertBox('Desteklenmeyen dosya', `“${name}” açılamıyor. PDF, görsel (PNG, JPEG, GIF, BMP, WebP, TIFF), metin, HTML ve (Office kuruluysa) Word / Excel / PowerPoint dosyaları desteklenir.`);
  return null;
}

async function officeConvert(op, f, outExt) {
  const apps = await host.officeAvailable();
  const need = op.startsWith('word') || op === 'pdf2word' ? 'Word' : op.startsWith('excel') ? 'Excel' : 'PowerPoint';
  if (!host.native) { await alertBox('Office gerekli', 'Office dönüştürmesi yalnız PDFView.exe içinde, bilgisayarda Microsoft Office kuruluysa yapılır.'); return null; }
  if (!apps.includes(need)) { await alertBox('Office bulunamadı', `Bu dönüştürme için Microsoft ${need} gerekli; bilgisayarda bulunamadı.`); return null; }
  const tmp = await host.tmpDir();
  const stamp = Date.now().toString(36);
  let inPath = f.path;
  if (!inPath) { inPath = `${tmp}\\${stamp}-${f.name}`; await host.writePath(inPath, f.bytes); }
  const outPath = `${tmp}\\${stamp}-out.${outExt}`;
  const res = await busy(`Microsoft ${need} ile dönüştürülüyor… (bir dakika sürebilir)`, () => host.office(op, inPath, outPath));
  if (!res || !res.endsWith('ok')) { await alertBox('Dönüştürülemedi', res || 'Bilinmeyen hata'); return null; }
  return host.readPath(outPath);
}

// görselleri tarayıcıda çözüp PNG/JPEG'e çevir
export async function decodeImage(bytes, name) {
  const ext = extOf(name);
  if (ext === 'tif' || ext === 'tiff') { const { decodeTiff } = await import('./tiff.js'); return decodeTiff(bytes); }
  const type = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : 'image/' + (ext || 'png');
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const w = img.naturalWidth || 800, hh = img.naturalHeight || 600;
    if (ext === 'jpg' || ext === 'jpeg') return [{ w, h: hh, jpg: bytes }];
    if (ext === 'png') return [{ w, h: hh, png: bytes }];
    const c = document.createElement('canvas'); c.width = w; c.height = hh; c.getContext('2d').drawImage(img, 0, 0);
    const b = await new Promise((r) => c.toBlob(r, 'image/png'));
    return [{ w, h: hh, png: new Uint8Array(await b.arrayBuffer()) }];
  } finally { URL.revokeObjectURL(url); }
}

export async function imagesToPdfBytes(files, { page = 'fit', margin = 0, dpi = 96 } = {}) {
  const lib = await PDFDocument.create();
  for (const f of files) {
    for (const im of await decodeImage(f.bytes, f.name)) {
      const emb = im.jpg ? await lib.embedJpg(im.jpg) : await lib.embedPng(im.png);
      let pw = im.w * 72 / dpi, ph = im.h * 72 / dpi;
      if (page === 'fit') { const p = lib.addPage([pw + 2 * margin, ph + 2 * margin]); p.drawImage(emb, { x: margin, y: margin, width: pw, height: ph }); continue; }
      let [W, H] = page === 'letter' ? [612, 792] : [595.28, 841.89];
      if (pw > ph) [W, H] = [H, W];
      const s = Math.min((W - 2 * margin) / pw, (H - 2 * margin) / ph, 1);
      const p = lib.addPage([W, H]);
      p.drawImage(emb, { x: (W - pw * s) / 2, y: (H - ph * s) / 2, width: pw * s, height: ph * s });
    }
  }
  return lib.save();
}

export async function imagesToPdfDialog(app) {
  const files = await host.openFiles({ title: 'PDF yapılacak görseller', accept: 'image' });
  if (!files.length) return;
  const page = h('select', {}, h('option', { value: 'fit' }, 'Görsel boyutunda'), h('option', { value: 'a4' }, 'A4 (sığdır)'), h('option', { value: 'letter' }, 'Letter (sığdır)'));
  const margin = h('input', { type: 'number', value: '0', min: '0' });
  const one = h('input', { type: 'checkbox', checked: true });
  const body = h('div', {}, h('div', { class: 'hint' }, `${files.length} görsel seçildi`), row('Sayfa boyutu', page), row('Kenar boşluğu (pt)', margin), h('label', { class: 'chk' }, one, 'Tek PDF\'te birleştir'));
  if (!(await dialog({ title: 'Görsellerden PDF', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Oluştur', primary: true, value: true }] }))) return;
  files.sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }));
  const groups = one.checked ? [files] : files.map((f) => [f]);
  for (const g of groups) {
    const bytes = await busy('PDF oluşturuluyor…', () => imagesToPdfBytes(g, { page: page.value, margin: +margin.value }));
    const d = await app.openBytes({ name: (g.length > 1 ? 'Görseller' : g[0].name.replace(/\.[^.]+$/, '')) + '.pdf', bytes });
    d && d.setDirty(true);
  }
}

export async function clipboardToPdf(app) {
  try {
    for (const it of await navigator.clipboard.read()) for (const t of it.types) if (t.startsWith('image/')) {
      const b = new Uint8Array(await (await it.getType(t)).arrayBuffer());
      const d = await app.openBytes({ name: 'Pano.pdf', bytes: await imagesToPdfBytes([{ name: 'pano.png', bytes: b }]) });
      d && d.setDirty(true); return;
    }
    toast('Panoda görsel yok');
  } catch (e) { toast('Panoya erişilemedi', 'err'); }
}

export async function textToPdfBytes(text, { fontSize = 10.5, font = 'LiberationSans-Regular', margin = 56 } = {}) {
  const lib = await PDFDocument.create();
  lib.registerFontkit(fontkit);
  const f = await lib.embedFont(fontBytes(font), { subset: true });
  const W = 595.28, H = 841.89, lh = fontSize * 1.35, maxW = W - 2 * margin;
  let page = lib.addPage([W, H]), y = H - margin - fontSize;
  const wrap = (line) => {
    const out = []; let cur = '';
    for (const w of line.replace(/\t/g, '    ').split(/(\s+)/)) {
      if (f.widthOfTextAtSize(cur + w, fontSize) > maxW && cur) { out.push(cur.trimEnd()); cur = w.trimStart(); }
      else cur += w;
      while (f.widthOfTextAtSize(cur, fontSize) > maxW) { let k = cur.length; while (k > 1 && f.widthOfTextAtSize(cur.slice(0, k), fontSize) > maxW) k--; out.push(cur.slice(0, k)); cur = cur.slice(k); }
    }
    out.push(cur); return out;
  };
  for (const para of text.replace(/\r/g, '').split('\n')) {
    for (const ln of wrap(para)) {
      if (y < margin) { page = lib.addPage([W, H]); y = H - margin - fontSize; }
      if (ln) page.drawText(ln, { x: margin, y, size: fontSize, font: f });
      y -= lh;
    }
  }
  return lib.save();
}
export async function textToPdfDialog(app) {
  const files = await host.openFiles({ title: 'Metin dosyası', accept: 'any', multi: false });
  if (!files[0]) return;
  const bytes = await textToPdfBytes(new TextDecoder().decode(files[0].bytes));
  const d = await app.openBytes({ name: files[0].name.replace(/\.[^.]+$/, '') + '.pdf', bytes }); d && d.setDirty(true);
}

// HTML → PDF: sayfa gizli çerçevede açılır, metin akışı yazdırılabilir PDF'e (basit; biçim korunmaz)
async function htmlToPdfBytes(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript').forEach((e) => e.remove());
  const blocks = [];
  doc.body && doc.body.querySelectorAll('h1,h2,h3,h4,p,li,pre,td,th,div:not(:has(*))').forEach((e) => { const t = e.textContent.replace(/\s+/g, ' ').trim(); if (t) blocks.push((e.tagName === 'LI' ? '• ' : '') + t); });
  return textToPdfBytes(blocks.join('\n\n') || (doc.body ? doc.body.textContent : html));
}

export async function officeToPdf(app) {
  const files = await host.openFiles({ title: 'Office belgesi', accept: 'office' });
  for (const f of files) {
    const r = await toPdfFromFile(f);
    if (r) { const d = await app.openBytes({ name: r.name, bytes: r.bytes }); d && d.setDirty(true); }
  }
}

// ---------------- PDF'ten ----------------
export async function exportDialog(app) {
  const kinds = [['docx', 'fileType', 'Word belgesi', '.docx — düzenlenebilir metin ve görseller'], ['xlsx', 'fileSheet', 'Excel çalışma kitabı', '.xlsx — tablolar ve sütunlar'], ['pptx', 'filePpt', 'PowerPoint sunusu', '.pptx — her sayfa bir slayt'], ['image', 'fileImage', 'Görsel', 'PNG, JPEG, TIFF'], ['txt', 'file', 'Düz metin', '.txt'], ['html', 'file', 'HTML sayfası', '.html'], ['pdfa', 'fileCheck', 'PDF/A', 'uzun süreli arşiv']];
  const grid = h('div', { class: 'tool-grid', style: { padding: 0 } });
  let pick = null;
  const r = dialog({ title: 'PDF\'i dışa aktar', body: grid, width: 560, buttons: [{ label: 'Kapat', value: null }] });
  for (const [k, icon, t, s] of kinds) {
    const b = h('button', { class: 'tool-card', type: 'button' }); b.innerHTML = `${ic(icon, 22)}<b>${esc(t)}</b><small>${esc(s)}</small>`;
    b.onclick = () => { pick = k; document.querySelector('#overlay .dialog')._close(k); };
    grid.append(b);
  }
  const k = await r;
  if (k) exportAs(app, k);
}

export async function exportAs(app, kind) {
  const d = app.doc; if (!d) return;
  const base = d.name.replace(/\.pdf$/i, '');
  try {
    if (kind === 'image') return exportPagesImage(app);
    if (kind === 'xfdf') { const x = toXfdf(d); await host.saveAs(strToU8(x), base + '.xfdf', 'application/vnd.adobe.xfdf'); return; }
    const rng = h('input', { type: 'text', value: 'tümü' });
    const extra = h('div');
    let useOffice = null, ocrFirst = null, imgs = null, cols = null;
    if (kind === 'docx') {
      const apps = host.native ? await host.officeAvailable() : [];
      useOffice = h('input', { type: 'checkbox', checked: apps.includes('Word'), disabled: !apps.includes('Word') });
      imgs = h('input', { type: 'checkbox', checked: true });
      extra.append(h('label', { class: 'chk' }, useOffice, 'Microsoft Word ile dönüştür (en iyi düzen korunumu)' + (apps.includes('Word') ? '' : ' — Word bulunamadı')), h('label', { class: 'chk' }, imgs, 'Görselleri de aktar (yerleşik dönüştürücü)'));
    }
    if (kind === 'xlsx') { cols = h('select', {}, h('option', { value: 'sheet' }, 'Her sayfa ayrı çalışma sayfası'), h('option', { value: 'one' }, 'Tümü tek çalışma sayfası')); extra.append(row('Yerleşim', cols)); }
    let dpi = null;
    if (kind === 'pptx') { dpi = h('select', {}, ...[96, 150, 200].map((v) => h('option', { value: v, selected: v === 150 }, v + ' dpi'))); extra.append(row('Görüntü kalitesi', dpi)); }
    const body = h('div', {}, row('Sayfalar', rng), extra);
    const titles = { docx: 'Word\'e aktar', xlsx: 'Excel\'e aktar', pptx: 'PowerPoint\'e aktar', txt: 'Metin olarak aktar', html: 'HTML olarak aktar', pdfa: 'PDF/A olarak kaydet' };
    if (!(await dialog({ title: titles[kind], body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Dışa aktar', primary: true, value: true }] }))) return;
    const pages = parseRange(rng.value, d.pageCount);
    if (kind === 'docx' && useOffice && useOffice.checked) {
      const out = await d.buildOutput();
      const r = await officeConvert('pdf2word', { name: base + '.pdf', bytes: out }, 'docx');
      if (r) await host.saveAs(r, base + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      return;
    }
    let bytes, name, mime;
    await busy('Dönüştürülüyor…', async (prog) => {
      if (kind === 'docx') { bytes = await toDocx(d, pages, { images: imgs.checked }, prog); name = base + '.docx'; mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'; }
      else if (kind === 'xlsx') { bytes = await toXlsx(d, pages, cols.value, prog); name = base + '.xlsx'; mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; }
      else if (kind === 'pptx') { bytes = await toPptx(d, pages, +dpi.value, prog); name = base + '.pptx'; mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'; }
      else if (kind === 'txt') { bytes = strToU8('﻿' + (await toText(d, pages, prog))); name = base + '.txt'; mime = 'text/plain'; }
      else if (kind === 'html') { bytes = strToU8(await toHtml(d, pages, prog)); name = base + '.html'; mime = 'text/html'; }
      else if (kind === 'pdfa') { bytes = await toPdfA(d); name = base + ' (PDF-A).pdf'; mime = 'application/pdf'; }
    });
    const t = await host.saveAs(bytes, name, mime, d.path || '');
    if (t) toast('Kaydedildi: ' + t.name, 'ok');
  } catch (e) { console.error(e); alertBox('Dışa aktarılamadı', e.message || String(e)); }
}

// ---- görsel ----
export async function exportPagesImage(app, pagesIdx) {
  const d = app.doc;
  const fmt = h('select', {}, h('option', { value: 'png' }, 'PNG'), h('option', { value: 'jpg' }, 'JPEG'), h('option', { value: 'tiff' }, 'TIFF (çok sayfalı)'));
  const dpi = h('select', {}, ...[72, 96, 150, 200, 300, 600].map((v) => h('option', { value: v, selected: v === 150 }, v + ' dpi')));
  const q = h('input', { type: 'range', min: '0.5', max: '1', step: '0.05', value: '0.9' });
  const rng = h('input', { type: 'text', value: pagesIdx ? pagesIdx.map((i) => i + 1).join(',') : 'tümü' });
  const ann = h('input', { type: 'checkbox', checked: true });
  const body = h('div', {}, row('Biçim', fmt), row('Çözünürlük', dpi), row('JPEG kalitesi', q), row('Sayfalar', rng), h('label', { class: 'chk' }, ann, 'Yorumları ve eklenen nesneleri de çiz'));
  if (!(await dialog({ title: 'Görsel olarak dışa aktar', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Dışa aktar', primary: true, value: true }] }))) return;
  const base = d.name.replace(/\.pdf$/i, '');
  try {
    const idx = parseRange(rng.value, d.pageCount);
    const files = [];
    await busy('Sayfalar çiziliyor…', async (prog) => {
      const pdf = ann.checked && d.model.objs.length ? await (await import('../core/pdfjs.js')).openPdf((await d.buildOutput()).slice()).promise : d.pdf;
      const tiffPages = [];
      for (const [k, i] of idx.entries()) {
        const c = await renderPageCanvas(pdf, i, +dpi.value / 72);
        if (fmt.value === 'tiff') { const ctx = c.getContext('2d'); tiffPages.push({ w: c.width, h: c.height, data: ctx.getImageData(0, 0, c.width, c.height).data, dpi: +dpi.value }); }
        else {
          const b = await new Promise((r) => c.toBlob(r, fmt.value === 'png' ? 'image/png' : 'image/jpeg', +q.value));
          files.push({ name: `${base}${idx.length > 1 ? '_' + String(i + 1).padStart(String(d.pageCount).length, '0') : ''}.${fmt.value}`, bytes: new Uint8Array(await b.arrayBuffer()) });
        }
        prog((k + 1) / idx.length);
      }
      if (fmt.value === 'tiff') { const { encodeTiff } = await import('./tiff.js'); files.push({ name: base + '.tiff', bytes: encodeTiff(tiffPages) }); }
      if (pdf !== d.pdf) pdf.loadingTask.destroy();
    });
    if (files.length === 1) { const t = await host.saveAs(files[0].bytes, files[0].name, fmt.value === 'png' ? 'image/png' : fmt.value === 'jpg' ? 'image/jpeg' : 'image/tiff', d.path || ''); if (t) toast('Kaydedildi', 'ok'); }
    else { const r = await host.saveMany(files, base + '_görseller.zip'); if (r) toast(`${files.length} görsel kaydedildi`, 'ok'); }
  } catch (e) { alertBox('Hata', e.message); }
}

export async function renderPageCanvas(pdf, i, scale, { annotations = true } = {}) {
  const page = await pdf.getPage(i + 1);
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  const MAX = 16384 * 16384 / 4;
  let s = 1; if (vp.width * vp.height > MAX) s = Math.sqrt(MAX / (vp.width * vp.height));
  const v2 = s < 1 ? page.getViewport({ scale: scale * s }) : vp;
  c.width = Math.ceil(v2.width); c.height = Math.ceil(v2.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvas: c, canvasContext: ctx, viewport: v2, intent: 'print', annotationMode: annotations ? pdfjsLib.AnnotationMode.ENABLE_STORAGE : pdfjsLib.AnnotationMode.DISABLE }).promise;
  return c;
}

// ---- metin ----
async function toText(d, idx, prog) {
  let out = '';
  for (const [k, i] of idx.entries()) {
    const p = await d.pdf.getPage(i + 1);
    const lines = toLines(await pageItems(p, { fonts: false }));
    out += lines.map((l) => l.text).join('\r\n') + (k < idx.length - 1 ? '\r\n\f\r\n' : '\r\n');
    prog((k + 1) / idx.length);
  }
  return out;
}

async function toHtml(d, idx, prog) {
  let body = '';
  for (const [k, i] of idx.entries()) {
    const p = await d.pdf.getPage(i + 1);
    const paras = toParagraphs(toLines(await pageItems(p)));
    const sizes = paras.map((x) => x.size).sort((a, b) => a - b); const med = sizes[Math.floor(sizes.length / 2)] || 11;
    body += `<section class="page" id="p${i + 1}">\n`;
    for (const P of paras) {
      const tag = P.size > med * 1.6 ? 'h1' : P.size > med * 1.25 ? 'h2' : P.bold && P.text.length < 120 && P.size >= med ? 'h3' : 'p';
      body += `<${tag}>${P.lines.map((l) => esc(l.text).replace(/\t/g, ' &emsp; ')).join(tag === 'p' ? ' ' : ' ')}</${tag}>\n`;
    }
    body += '</section>\n';
    prog((k + 1) / idx.length);
  }
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${esc(d.name)}</title><style>body{font-family:Segoe UI,Arial,sans-serif;max-width:860px;margin:30px auto;padding:0 20px;line-height:1.5;color:#222}section.page{border-bottom:1px dashed #ccc;padding-bottom:20px;margin-bottom:20px}</style></head><body>\n${body}</body></html>`;
}

// ---- Word (.docx) ----
const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
async function toDocx(d, idx, { images = true } = {}, prog) {
  const media = {}; let rels = ''; let rid = 10; let body = '';
  const p1 = await d.pdf.getPage(idx[0] + 1);
  const [x0, y0, x1, y1] = p1.view;
  const pw = Math.round((x1 - x0) * 20), ph = Math.round((y1 - y0) * 20);
  const mL = 1134, mR = 1134, mT = 1134, mB = 1134;
  for (const [k, i] of idx.entries()) {
    const page = await d.pdf.getPage(i + 1);
    const items = await pageItems(page);
    const lines = toLines(items);
    const paras = toParagraphs(lines);
    const sizes = paras.map((x) => x.size).sort((a, b) => a - b); const med = sizes[Math.floor(sizes.length / 2)] || 11;
    // görseller: üst kenara göre metinle birlikte sırala
    let ims = [];
    if (images) {
      try {
        for (const im of await pageImages(page, pdfjsLib.OPS)) {
          const w = im.rect[2] - im.rect[0], hh = im.rect[3] - im.rect[1];
          if (w < 12 || hh < 12 || im.mask) continue;
          const b = await imageBytes(page, im, 'image/png');
          if (b) ims.push({ top: im.rect[3], w, h: hh, bytes: b.bytes });
        }
      } catch (e) { console.warn('görsel', e); }
    }
    const blocks = [...paras.map((p) => ({ top: p.top, p })), ...ims.map((m) => ({ top: m.top, m }))].sort((a, b) => b.top - a.top);
    const contentW = (pw - mL - mR) / 20;
    for (const B of blocks) {
      if (B.m) {
        const name = `image${rid}.png`; media['word/media/' + name] = B.m.bytes;
        const id = 'rId' + rid++;
        rels += `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`;
        const s = Math.min(1, contentW / B.m.w);
        const cx = Math.round(B.m.w * s * 12700), cy = Math.round(B.m.h * s * 12700);
        body += `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${rid}" name="Resim ${rid}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${rid}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
        continue;
      }
      const P = B.p;
      const style = P.size > med * 1.6 ? 'Heading1' : P.size > med * 1.25 ? 'Heading2' : null;
      const ind = Math.max(0, Math.round((P.x0 - x0) * 20) - mL);
      const center = Math.abs(((P.x0 + P.maxX) / 2) - (x0 + x1) / 2) < 12 && P.maxX - P.x0 < (x1 - x0) * 0.7;
      let ppr = `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}<w:spacing w:after="${Math.round(P.size * 6)}"/>${center ? '<w:jc w:val="center"/>' : ind > 200 && !center ? `<w:ind w:left="${ind}"/>` : ''}</w:pPr>`;
      let runs = '';
      P.lines.forEach((L, li) => {
        if (li) runs += /\t/.test(L.text) ? '<w:r><w:br/></w:r>' : '<w:r><w:t xml:space="preserve"> </w:t></w:r>';
        let cur = null, txt = '';
        const flush = () => { if (!txt) return; runs += `<w:r><w:rPr>${cur.bold ? '<w:b/>' : ''}${cur.italic ? '<w:i/>' : ''}<w:rFonts w:ascii="${cur.font === 'serif' ? 'Times New Roman' : cur.font === 'mono' ? 'Courier New' : 'Arial'}" w:hAnsi="${cur.font === 'serif' ? 'Times New Roman' : cur.font === 'mono' ? 'Courier New' : 'Arial'}"/><w:sz w:val="${Math.max(8, Math.round(cur.size * 2))}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(txt)}</w:t></w:r>`; txt = ''; };
        for (const c of L.chunks) {
          if (c.gap) { flush(); runs += '<w:r><w:tab/></w:r>'; continue; }
          const key = c.bold + '|' + c.italic + '|' + c.font + '|' + Math.round(c.size);
          if (!cur || cur.key !== key) { flush(); cur = { key, bold: c.bold, italic: c.italic, font: c.font, size: c.size }; }
          txt += c.str;
        }
        flush();
      });
      body += `<w:p>${ppr}${runs}</w:p>`;
    }
    if (k < idx.length - 1) body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    prog((k + 1) / idx.length);
  }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="${pw}" w:h="${ph}"${pw > ph ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${mT}" w:right="${mR}" w:bottom="${mB}" w:left="${mL}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:lang w:val="tr-TR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/></w:rPr></w:style></w:styles>`;
  const files = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`),
    'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEsc(d.name.replace(/\.pdf$/i, ''))}</dc:title><dc:creator>PDFView</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`),
    'word/document.xml': strToU8(doc),
    'word/styles.xml': strToU8(styles),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels}</Relationships>`),
    ...media,
  };
  return zipSync(files, { level: 6 });
}

// ---- Excel (.xlsx) ----
function colName(n) { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function parseNum(s) {
  const t = s.trim();
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) || /^-?\d+,\d+$/.test(t)) return +t.replace(/\./g, '').replace(',', '.');
  if (/^-?\d+(\.\d+)?$/.test(t)) return +t;
  return null;
}
async function pageTable(page) {
  const lines = toLines(await pageItems(page, { fonts: false }));
  // sütun sınırları: boşlukla ayrılmış parçaların sol kenarları kümelenir
  const cells = lines.map((L) => {
    const segs = []; let cur = null;
    for (const c of L.chunks) {
      if (c.gap) { cur = null; continue; }
      if (cur && c.x - (cur.x1) < L.size * 1.2) { cur.t += (c.x - cur.x1 > L.size * 0.18 ? ' ' : '') + c.str; cur.x1 = c.x + c.w; }
      else { cur = { x: c.x, x1: c.x + c.w, t: c.str }; segs.push(cur); }
    }
    return segs;
  });
  const xs = cells.flat().map((s) => s.x).sort((a, b) => a - b);
  const cols = [];
  for (const x of xs) { const c = cols.find((k) => Math.abs(k.x - x) < 14); if (c) { c.x = (c.x * c.n + x) / (c.n + 1); c.n++; } else cols.push({ x, n: 1 }); }
  const good = cols.filter((c) => c.n >= Math.max(2, lines.length * 0.08)).sort((a, b) => a.x - b.x);
  const colOf = (x) => { let best = 0, bd = Infinity; good.forEach((c, i) => { const dd = Math.abs(c.x - x); if (dd < bd) { bd = dd; best = i; } }); return good.length ? best : 0; };
  return cells.map((segs) => { const r = []; for (const s of segs) { let ci = colOf(s.x); while (r[ci] != null) ci++; r[ci] = s.t.trim(); } return r; });
}
async function toXlsx(d, idx, mode, prog) {
  const sheets = [];
  let all = [];
  for (const [k, i] of idx.entries()) {
    const rows = await pageTable(await d.pdf.getPage(i + 1));
    if (mode === 'one') { all = all.concat(rows, [[]]); } else sheets.push({ name: 'Sayfa ' + (i + 1), rows });
    prog((k + 1) / idx.length);
  }
  if (mode === 'one') sheets.push({ name: 'Tümü', rows: all });
  const sheetXml = (rows) => {
    let x = '';
    rows.forEach((r, ri) => {
      if (!r || !r.length) { x += `<row r="${ri + 1}"/>`; return; }
      x += `<row r="${ri + 1}">`;
      r.forEach((v, ci) => { if (v == null || v === '') return; const ref = colName(ci) + (ri + 1); const n = parseNum(v); x += n != null ? `<c r="${ref}"><v>${n}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`; });
      x += '</row>';
    });
    const maxC = Math.max(1, ...rows.map((r) => (r ? r.length : 0)));
    const widths = [...Array(maxC).keys()].map((c) => Math.min(60, Math.max(8, ...rows.map((r) => (r && r[c] ? String(r[c]).length + 2 : 0)))));
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${x}</sheetData></worksheet>`;
  };
  const files = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`),
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s.rows)); });
  return zipSync(files, { level: 6 });
}

// ---- PowerPoint (.pptx): her sayfa bir slayt (görüntü + aranabilir not) ----
async function toPptx(d, idx, dpi, prog) {
  const p1 = await d.pdf.getPage(idx[0] + 1);
  const vp = p1.getViewport({ scale: 1 });
  const cx = Math.round(vp.width * 12700), cy = Math.round(vp.height * 12700);
  const files = {};
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const out = await d.buildOutput();
  const { openPdf } = await import('../core/pdfjs.js');
  const pdf = d.model.objs.length ? await openPdf(out.slice()).promise : d.pdf;
  for (const [k, i] of idx.entries()) {
    const c = await renderPageCanvas(pdf, i, dpi / 72);
    const b = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88))).arrayBuffer());
    files[`ppt/media/image${k + 1}.jpeg`] = b;
    const page = await d.pdf.getPage(i + 1);
    const pv = page.getViewport({ scale: 1 });
    const s = Math.min(vp.width / pv.width, vp.height / pv.height);
    const w = Math.round(pv.width * s * 12700), hh = Math.round(pv.height * s * 12700);
    const ox = Math.round((cx - w) / 2), oy = Math.round((cy - hh) / 2);
    files[`ppt/slides/slide${k + 1}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr><p:pic><p:nvPicPr><p:cNvPr id="2" name="Sayfa ${i + 1}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${ox}" y="${oy}"/><a:ext cx="${w}" cy="${hh}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
    files[`ppt/slides/_rels/slide${k + 1}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${k + 1}.jpeg"/></Relationships>`);
    prog((k + 1) / idx.length);
  }
  if (pdf !== d.pdf) pdf.loadingTask.destroy();
  const n = idx.length;
  files['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${[...Array(n).keys()].map((k) => `<Override PartName="/ppt/slides/slide${k + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}</Types>`);
  files['_rels/.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`);
  files['ppt/presentation.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${[...Array(n).keys()].map((k) => `<p:sldId id="${256 + k}" r:id="rId${k + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
  files['ppt/_rels/presentation.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>${[...Array(n).keys()].map((k) => `<Relationship Id="rId${k + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${k + 1}.xml"/>`).join('')}</Relationships>`);
  const emptyTree = '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>';
  files['ppt/slideMasters/slideMaster1.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS}>${emptyTree}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`);
  files['ppt/slideMasters/_rels/slideMaster1.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`);
  files['ppt/slideLayouts/slideLayout1.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS} type="blank" preserve="1">${emptyTree.replace('<p:cSld>', '<p:cSld name="Boş">')}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
  files['ppt/slideLayouts/_rels/slideLayout1.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`);
  const clr = (n2, v) => `<a:${n2}><a:srgbClr val="${v}"/></a:${n2}>`;
  files['ppt/theme/theme1.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="PDFView"><a:themeElements><a:clrScheme name="PDFView"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>${clr('dk2', '44546A')}${clr('lt2', 'E7E6E6')}${clr('accent1', '4472C4')}${clr('accent2', 'ED7D31')}${clr('accent3', 'A5A5A5')}${clr('accent4', 'FFC000')}${clr('accent5', '5B9BD5')}${clr('accent6', '70AD47')}${clr('hlink', '0563C1')}${clr('folHlink', '954F72')}</a:clrScheme><a:fontScheme name="PDFView"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="PDFView"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`);
  return zipSync(files, { level: 0 });
}

// ---- PDF/A-2b (en iyi çaba) ----
async function toPdfA(d) {
  const out = await d.buildOutput({ security: null });
  const lib = await PDFDocument.load(out, { updateMetadata: false });
  const ctx = lib.context;
  const icc = b64ToBytes(assets().icc || '');
  const iccRef = ctx.register(ctx.flateStream(icc, { N: 3 }));
  const oi = ctx.obj({ Type: 'OutputIntent', S: 'GTS_PDFA1', OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'), Info: PDFString.of('sRGB IEC61966-2.1'), DestOutputProfile: iccRef });
  lib.catalog.set(PDFName.of('OutputIntents'), ctx.obj([ctx.register(oi)]));
  const title = lib.getTitle() || d.name.replace(/\.pdf$/i, '');
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  lib.setTitle(title); lib.setProducer('PDFView'); lib.setModificationDate(new Date());
  const xmp = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance><dc:format>application/pdf</dc:format><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(title)}</rdf:li></rdf:Alt></dc:title><xmp:CreatorTool>PDFView</xmp:CreatorTool><xmp:ModifyDate>${now}</xmp:ModifyDate><xmp:MetadataDate>${now}</xmp:MetadataDate><pdf:Producer>PDFView</pdf:Producer></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  const meta = ctx.stream(strToU8(xmp), { Type: 'Metadata', Subtype: 'XML' });
  lib.catalog.set(PDFName.of('Metadata'), ctx.register(meta));
  // PDF/A'da yasak öğeler: JavaScript, gömülü dosyalar (2b'de PDF/A olmayan), şifreleme
  lib.catalog.delete(PDFName.of('OpenAction'));
  const names = lib.catalog.lookup(PDFName.of('Names'));
  if (names instanceof PDFDict) { names.delete(PDFName.of('JavaScript')); names.delete(PDFName.of('EmbeddedFiles')); }
  // gömülmemiş yazı tipi uyarısı
  let unembedded = 0;
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('FontDescriptor')) {
      if (!obj.get(PDFName.of('FontFile')) && !obj.get(PDFName.of('FontFile2')) && !obj.get(PDFName.of('FontFile3'))) unembedded++;
    }
  }
  if (unembedded) toast(`Uyarı: ${unembedded} yazı tipi gömülü değil; tam PDF/A uyumu için kaynak belgeyi yazı tipleri gömülü üretin.`, 'err', 7000);
  return lib.save({ useObjectStreams: false });
}

// ---- XFDF ve yorum özeti ----
function toXfdf(d) {
  const map = { highlight: 'highlight', underline: 'underline', strike: 'strikeout', squiggly: 'squiggly', note: 'text', freetext: 'freetext', ink: 'ink', line: 'line', arrow: 'line', rect: 'square', ellipse: 'circle', polygon: 'polygon', stamp: 'stamp' };
  let x = `<?xml version="1.0" encoding="UTF-8"?>\n<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve"><annots>\n`;
  for (const o of d.model.objs) {
    const t = map[o.type]; if (!t) continue;
    const b = bbox(o);
    x += `<${t} page="${o.page}" rect="${b.map((v) => v.toFixed(2)).join(',')}" color="${(o.color || '#000000').toUpperCase()}" title="${xmlEsc(o.author || '')}" name="${o.id}" opacity="${o.opacity ?? 1}"${o.rects ? ` coords="${o.rects.flatMap((r) => [r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]]).map((v) => v.toFixed(2)).join(',')}"` : ''}>${o.contents ? `<contents>${xmlEsc(o.contents)}</contents>` : ''}</${t}>\n`;
  }
  return x + '</annots>\n</xfdf>\n';
}

export async function commentSummary(app) {
  const d = app.doc;
  const objs = d.model.objs.filter((o) => TYPES[o.type].kind === 'annot').sort((a, b) => a.page - b.page);
  let html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>Yorum özeti — ${esc(d.name)}</title><style>body{font:14px Segoe UI,Arial,sans-serif;max-width:800px;margin:30px auto;color:#222}h1{font-size:20px}h2{font-size:15px;border-bottom:1px solid #ddd;padding-bottom:4px;margin-top:24px}.c{padding:6px 0;border-bottom:1px solid #f0f0f0}.m{color:#777;font-size:12px}.q{color:#555;font-style:italic}</style></head><body><h1>Yorum özeti: ${esc(d.name)}</h1><div class="m">${new Date().toLocaleString('tr-TR')} · ${objs.length} yorum</div>`;
  let last = -1;
  for (const o of objs) {
    if (o.page !== last) { html += `<h2>Sayfa ${o.page + 1}</h2>`; last = o.page; }
    html += `<div class="c"><div class="m">${esc(TYPES[o.type].label)} · ${esc(o.author || '')} · ${esc(fmtDate(o.modified || o.date))}</div>${o.text ? `<div class="q">“${esc(o.text)}”</div>` : ''}${o.contents ? `<div>${esc(o.contents)}</div>` : ''}${(o.replies || []).map((r) => `<div style="margin-left:16px">↳ <b>${esc(r.author)}</b>: ${esc(r.text)}</div>`).join('')}</div>`;
  }
  html += '</body></html>';
  await host.saveAs(strToU8(html), d.name.replace(/\.pdf$/i, '') + ' - yorum özeti.html', 'text/html');
}

export { toText, toDocx, toXlsx, toPptx };
