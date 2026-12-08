// Karartma: alanları işaretle (çizerek, seçili metinden, arayarak, sayfanın tamamı), sonra kalıcı uygula.
// Uygulama: işaretli sayfa yüksek çözünürlükte görüntüye çizilir, işaretli alanlar siyaha boyanır ve sayfanın içeriği
// bu görüntüyle değiştirilir; böylece o sayfadaki metin, görsel ve çizimler dosyadan gerçekten silinir. Alanla kesişen
// açıklamalar da kaldırılır. İsteğe bağlı olarak sayfa OCR ile yeniden aranabilir yapılır.
import { PDFName, PDFArray, PDFDict, PDFRef } from '@cantoo/pdf-lib';
import { h, dialog, toast, busy, alertBox, confirm } from '../ui/dom.js';
import { uid } from '../core/doc.js';
import { normRect, nowIso } from '../annot/util.js';
import { pageItems } from './text.js';
import { parseRange } from './pages.js';
import { renderPageCanvas } from './convert.js';

export function markSelection(app, view) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) return;
  const text = sel.toString().trim();
  const objs = [];
  for (const cr of sel.getRangeAt(0).getClientRects()) {
    if (cr.width < 1 || cr.height < 1) continue;
    const p = view.hitPage(cr.left + cr.width / 2, cr.top + cr.height / 2); if (!p) continue;
    const a = view.toPdf(p.index, cr.left, cr.top), b = view.toPdf(p.index, cr.right, cr.bottom);
    objs.push({ id: uid(), type: 'redact', page: p.index, rect: normRect([a.x, a.y, b.x, b.y]), text, color: '#000000', author: app.author, date: nowIso() });
  }
  sel.removeAllRanges();
  if (!objs.length) return;
  app.doc.change('Karartma işareti', (m) => m.objs.push(...objs));
  if (app.mode !== 'redact') app.setMode('redact', true);
  toast(`${objs.length} alan işaretlendi — uygulamak için “Karartmayı uygula”`);
}

const PATTERNS = {
  tckn: { label: 'T.C. kimlik numarası', re: '\\b[1-9]\\d{10}\\b' },
  email: { label: 'E-posta adresi', re: '[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+' },
  phone: { label: 'Telefon numarası', re: '(\\+90\\s?)?\\(?0?\\d{3}\\)?[\\s.-]?\\d{3}[\\s.-]?\\d{2}[\\s.-]?\\d{2}' },
  iban: { label: 'IBAN', re: '\\bTR\\d{2}[\\s]?(\\d{4}[\\s]?){5}\\d{2}\\b' },
  date: { label: 'Tarih', re: '\\b\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}\\b' },
  card: { label: 'Kart numarası', re: '\\b(?:\\d[ -]?){15,16}\\b' },
};

export async function searchDialog(app) {
  const d = app.doc;
  const q = h('input', { type: 'text', placeholder: 'Aranacak sözcük ya da ifade' });
  q.onkeydown = (e) => e.stopPropagation();
  const mode = h('select', {}, h('option', { value: 'text' }, 'Sözcük / ifade'), h('option', { value: 'list' }, 'Birden çok sözcük (her satıra bir)'), h('option', { value: 'regex' }, 'Düzenli ifade'), ...Object.entries(PATTERNS).map(([k, p]) => h('option', { value: 'p:' + k }, 'Kalıp: ' + p.label)));
  const ta = h('textarea', { style: { height: '80px' }, hidden: true }); ta.onkeydown = (e) => e.stopPropagation();
  const cs = h('input', { type: 'checkbox' }), ww = h('input', { type: 'checkbox' });
  mode.onchange = () => { ta.hidden = mode.value !== 'list'; q.hidden = mode.value !== 'text' && mode.value !== 'regex'; };
  const rng = h('input', { type: 'text', value: 'tümü' });
  const row = (l, e) => h('div', { class: 'row' }, h('label', {}, l), e);
  const body = h('div', {}, row('Ara', mode), q, ta, h('label', { class: 'chk' }, cs, 'Büyük/küçük harf duyarlı'), h('label', { class: 'chk' }, ww, 'Tam sözcük'), row('Sayfalar', rng));
  if (!(await dialog({ title: 'Ara ve karartma için işaretle', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Ara ve işaretle', primary: true, value: true }] }))) return;
  let res = [];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let src;
  if (mode.value === 'text') src = esc(q.value);
  else if (mode.value === 'regex') src = q.value;
  else if (mode.value === 'list') src = ta.value.split('\n').map((x) => x.trim()).filter(Boolean).map(esc).join('|');
  else src = PATTERNS[mode.value.slice(2)].re;
  if (!src) return;
  if (ww.checked && (mode.value === 'text' || mode.value === 'list')) src = `(?<![\\p{L}\\p{N}])(?:${src})(?![\\p{L}\\p{N}])`;
  let re;
  try { re = new RegExp(src, 'gu' + (cs.checked ? '' : 'i')); } catch (e) { alertBox('Geçersiz ifade', e.message); return; }
  const idx = parseRange(rng.value, d.pageCount);
  await busy('Aranıyor…', async (prog) => {
    for (const [k, i] of idx.entries()) {
      const page = await d.pdf.getPage(i + 1);
      res = res.concat(findRects(await pageItems(page, { fonts: false }), re).map((r) => ({ ...r, page: i })));
      prog((k + 1) / idx.length);
    }
  });
  if (!res.length) { toast('Eşleşme bulunamadı'); return; }
  const objs = res.map((r) => ({ id: uid(), type: 'redact', page: r.page, rect: r.rect, text: r.text, color: '#000000', author: app.author, date: nowIso() }));
  d.change(`${objs.length} karartma işareti`, (m) => m.objs.push(...objs));
  toast(`${objs.length} eşleşme işaretlendi`, 'ok');
  if (app.mode !== 'redact') app.setMode('redact', true);
}

// metin öğelerinde eşleşmelerin yaklaşık dikdörtgenleri (karakter genişliği orantılı)
export function findRects(items, re) {
  let full = ''; const map = [];
  for (const it of items) {
    for (let k = 0; k < it.str.length; k++) map.push({ it, k });
    full += it.str;
    if (it.eol) { full += '\n'; map.push(null); } else { full += ' '; map.push(null); }
  }
  const out = [];
  for (const m of full.matchAll(re)) {
    if (!m[0]) continue;
    const parts = new Map();
    for (let p = m.index; p < m.index + m[0].length; p++) { const e = map[p]; if (!e) continue; if (!parts.has(e.it)) parts.set(e.it, [e.k, e.k]); else parts.get(e.it)[1] = e.k; }
    for (const [it, [a, b]] of parts) {
      const n = Math.max(1, it.str.length);
      const cw = it.w / n;
      const asc = (it.ascent || 0.9) * it.size, desc = Math.abs(it.descent || -0.25) * it.size;
      const ang = it.angle * Math.PI / 180, co = Math.cos(ang), si = Math.sin(ang);
      const u0 = a * cw - 0.5, u1 = (b + 1) * cw + 0.5;
      const pts = [[u0, -desc], [u1, -desc], [u0, asc], [u1, asc]].map(([u, v]) => [it.x + u * co - v * si, it.y + u * si + v * co]);
      out.push({ rect: [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))], text: m[0] });
    }
  }
  return out;
}

export async function markPagesDialog(app) {
  const d = app.doc;
  const rng = h('input', { type: 'text', value: String(app.view.page) });
  rng.onkeydown = (e) => e.stopPropagation();
  if (!(await dialog({ title: 'Sayfaları tamamen karart', body: h('div', { class: 'row' }, h('label', {}, 'Sayfalar'), rng), buttons: [{ label: 'Vazgeç', value: false }, { label: 'İşaretle', primary: true, value: true }] }))) return;
  const idx = parseRange(rng.value, d.pageCount);
  const objs = [];
  for (const i of idx) { const p = await d.pdf.getPage(i + 1); objs.push({ id: uid(), type: 'redact', page: i, rect: p.view.slice(), color: '#000000', author: app.author, date: nowIso(), text: 'Sayfanın tamamı' }); }
  d.change('Sayfa karartma işareti', (m) => m.objs.push(...objs));
}

export async function apply(app) {
  const d = app.doc;
  const marks = d.model.objs.filter((o) => o.type === 'redact');
  if (!marks.length) { toast('Karartma işareti yok. Önce alanları işaretleyin.'); return; }
  const pagesSet = [...new Set(marks.map((o) => o.page))].sort((a, b) => a - b);
  const dpi = h('select', {}, h('option', { value: '200' }, '200 dpi'), h('option', { value: '300', selected: true }, '300 dpi'), h('option', { value: '400' }, '400 dpi'));
  const ocr = h('input', { type: 'checkbox', checked: true });
  const body = h('div', {}, h('div', {}, `${marks.length} işaret, ${pagesSet.length} sayfa.`), h('div', { class: 'hint' }, 'İşaretli sayfaların içeriği görüntüye dönüştürülür ve işaretli alanlar kalıcı olarak silinir. Bu sayfalarda metin seçimi ancak OCR ile geri gelir. Kaydedince geri alınamaz.'),
    h('div', { class: 'row' }, h('label', {}, 'Görüntü kalitesi'), dpi), h('label', { class: 'chk' }, ocr, 'Karartılan sayfaları OCR ile yeniden aranabilir yap (Türkçe + İngilizce)'));
  if (!(await dialog({ title: 'Karartmayı uygula', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Kalıcı olarak uygula', primary: true, value: true }] }))) return;
  try {
    if (await d.flushForms()) await d.reload();
    const scale = +dpi.value / 72;
    const imgs = new Map();
    await busy('Karartılıyor…', async (prog) => {
      for (const [k, pi] of pagesSet.entries()) {
        const page = await d.pdf.getPage(pi + 1);
        const c = await renderPageCanvas(d.pdf, pi, scale, { annotations: true });
        const vp = page.getViewport({ scale });
        // sayfa görünümü döndürülmüşse çizim de döndürülmüş gelir; döndürmesiz çiz
        const c0 = c;
        const ctx = c0.getContext('2d'); ctx.fillStyle = '#000';
        for (const o of marks.filter((m) => m.page === pi)) {
          const r = normRect(o.rect);
          const pts = [[r[0], r[1]], [r[2], r[3]], [r[0], r[3]], [r[2], r[1]]].map(([x, y]) => vp.convertToViewportPoint(x, y));
          const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
          ctx.fillRect(Math.floor(Math.min(...xs)) - 1, Math.floor(Math.min(...ys)) - 1, Math.ceil(Math.max(...xs) - Math.min(...xs)) + 2, Math.ceil(Math.max(...ys) - Math.min(...ys)) + 2);
        }
        const jpg = new Uint8Array(await (await new Promise((r) => c0.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer());
        imgs.set(pi, { jpg, rot: page.rotate, view: page.view, canvas: ocr.checked ? c0 : null });
        prog((k + 1) / pagesSet.length * (ocr.checked ? 0.5 : 1));
      }
    });
    let ocrWords = new Map();
    if (ocr.checked) {
      const { recognizeCanvas } = await import('./ocr.js');
      await busy('Metin tanınıyor (OCR)…', async (prog) => {
        let k = 0;
        for (const [pi, im] of imgs) { ocrWords.set(pi, await recognizeCanvas(im.canvas, 'tur+eng', (p) => prog((k + p) / imgs.size))); k++; }
      });
    }
    await busy('Sayfalar yazılıyor…', () => d.mutate('Karartmayı uygula', async (lib) => {
      const pages = lib.getPages();
      const { addOcrText } = await import('./ocr.js');
      for (const [pi, im] of imgs) {
        const page = pages[pi];
        const emb = await lib.embedJpg(im.jpg);
        // görüntü döndürülmüş görünümde çizildi: döndürmesiz koordinatlara geri eşle
        const [x0, y0, x1, y1] = im.view; const W = x1 - x0, H = y1 - y0;
        const r = ((im.rot % 360) + 360) % 360;
        const M = r === 0 ? [W, 0, 0, H, x0, y0] : r === 90 ? [0, H, -W, 0, x1, y0] : r === 180 ? [-W, 0, 0, -H, x1, y1] : [0, -H, W, 0, x0, y1];
        const ctx = lib.context;
        const res = ctx.obj({ XObject: { PVRed: emb.ref } });
        page.node.set(PDFName.of('Resources'), res);
        const s = `q ${M.map((v) => +v.toFixed(4)).join(' ')} cm /PVRed Do Q\n`;
        page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(s)));
        // işaretlerle kesişen açıklamaları kaldır
        const annots = page.node.Annots();
        if (annots) {
          const rs = marks.filter((m) => m.page === pi).map((m) => normRect(m.rect));
          for (let i = annots.size() - 1; i >= 0; i--) {
            const a = annots.lookup(i); if (!(a instanceof PDFDict)) continue;
            const R = a.lookup(PDFName.of('Rect')); if (!(R instanceof PDFArray)) continue;
            const ar = normRect(R.asArray().map((x) => x.asNumber ? x.asNumber() : 0));
            if (rs.some((q) => ar[0] < q[2] && ar[2] > q[0] && ar[1] < q[3] && ar[3] > q[1])) annots.remove(i);
          }
        }
        if (ocrWords.has(pi)) await addOcrText(lib, page, ocrWords.get(pi), { view: im.view, rot: r, imgW: im.canvas.width, imgH: im.canvas.height });
      }
    }));
    d.change('Karartma işaretlerini temizle', (m) => { m.objs = m.objs.filter((o) => o.type !== 'redact'); });
    d.history.pop(); // işaret temizliği ayrı geri alma adımı olmasın
    toast(`${pagesSet.length} sayfada karartma uygulandı`, 'ok');
  } catch (e) { console.error(e); alertBox('Karartma uygulanamadı', e.message); }
}
void PDFRef; void confirm;
