// Metin tanıma (OCR): Tesseract.js (gömülü; Türkçe + İngilizce, internet gerekmez). Taranmış sayfaların üzerine
// görünmez (Tr 3) metin katmanı eklenir: sayfa aranabilir, seçilebilir ve kopyalanabilir olur; görünüm değişmez.
import { PDFName } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { createWorker } from 'tesseract.js';
import { h, dialog, toast, busy, alertBox } from '../ui/dom.js';
import { fontBytes } from '../core/pdfjs.js';
import { parseRange } from './pages.js';
import { renderPageCanvas } from './convert.js';
import { contentsArray } from '../annot/bake.js';

let urls = null;
function ocrUrls() {
  if (urls) return urls;
  const el = document.getElementById('pv-ocr');
  if (!el) throw new Error('OCR bileşenleri bu derlemede yok');
  const A = JSON.parse(el.textContent);
  const pre = `self.__PV_LANG=${JSON.stringify({ tur: A.tur, eng: A.eng })};(function(){var f=self.fetch;self.fetch=function(u,o){var m=/pvlang\\/(\\w+)\\.traineddata\\.gz/.exec(String(u));if(m&&self.__PV_LANG[m[1]]){var s=atob(self.__PV_LANG[m[1]]),b=new Uint8Array(s.length);for(var i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return Promise.resolve(new Response(b,{status:200}));}return f(u,o);};})();\n`;
  urls = {
    worker: URL.createObjectURL(new Blob([pre + A.worker], { type: 'text/javascript' })),
    core: URL.createObjectURL(new Blob([A.core], { type: 'text/javascript' })),
  };
  return urls;
}

let worker = null, workerLang = null;
async function getWorker(lang, logger) {
  if (worker && workerLang === lang) { worker.__hold.log = logger; return worker; }
  if (worker) { await worker.terminate(); worker = null; }
  const u = ocrUrls();
  const hold = { log: logger };
  const w = await createWorker(lang.split('+'), 1, {
    workerPath: u.worker, corePath: u.core + '#tesseract-core-simd-lstm.wasm.js', langPath: 'https://pvlang', cacheMethod: 'none', gzip: true, workerBlobURL: false,
    logger: (m) => hold.log && hold.log(m),
  });
  w.__hold = hold;
  worker = w; workerLang = lang;
  return w;
}

// tuvaldeki metni tanı → [{text, bbox:{x0,y0,x1,y1}, size}] (piksel)
export async function recognizeCanvas(canvas, lang = 'tur+eng', prog) {
  const w = await getWorker(lang, (m) => { if (m.status === 'recognizing text' && prog) prog(m.progress); });
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: false });
  const words = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    for (const wd of l.words || []) if (wd.text && wd.text.trim() && wd.confidence > 20) words.push({ text: wd.text, bbox: wd.bbox, line: l.bbox, baseline: l.baseline });
  }
  return words;
}

// görünmez metin katmanını sayfaya ekle
export async function addOcrText(lib, page, words, { view, rot, imgW, imgH }) {
  if (!words.length) return;
  lib.registerFontkit(fontkit);
  if (!lib.__pvOcrFont) lib.__pvOcrFont = await lib.embedFont(fontBytes('LiberationSans-Regular'), { subset: true });
  const f = lib.__pvOcrFont;
  const [x0, y0, x1, y1] = view; const W = x1 - x0, H = y1 - y0;
  const r = ((rot % 360) + 360) % 360;
  // piksel (u sağa, v aşağı; görüntü döndürülmüş görünümde) → PDF
  const sw = r % 180 ? H : W, sh = r % 180 ? W : H;
  const kx = sw / imgW, ky = sh / imgH;
  const toPdf = (px, py) => {
    const u = px * kx, v = sh - py * ky; // ekranda dik çerçeve (y yukarı)
    if (r === 90) return [x1 - v, y0 + u];
    if (r === 180) return [x1 - u, y1 - v];
    if (r === 270) return [x0 + v, y1 - u];
    return [x0 + u, y0 + v];
  };
  const fn = page.node.newFontDictionary('PVOcr', f.ref).asString().slice(1);
  let s = 'q BT 3 Tr ';
  for (const wd of words) {
    const b = wd.bbox;
    const hpx = (wd.line ? wd.line.y1 - wd.line.y0 : b.y1 - b.y0);
    const size = Math.max(2, hpx * ky * 0.82);
    const [bx, by] = toPdf(b.x0, (wd.line ? wd.line.y1 : b.y1) - hpx * 0.2);
    const wPdf = (b.x1 - b.x0) * kx;
    const tw = f.widthOfTextAtSize(wd.text, size) || 1;
    const hs = Math.max(10, Math.min(400, (wPdf / tw) * 100));
    const a = [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]][r / 90];
    s += `/${fn} ${size.toFixed(2)} Tf ${hs.toFixed(1)} Tz ${a.join(' ')} ${bx.toFixed(2)} ${by.toFixed(2)} Tm ${f.encodeText(wd.text).toString()} Tj `;
  }
  s += 'ET Q\n';
  const ctx = lib.context;
  const ref = ctx.register(ctx.flateStream(s));
  page.node.set(PDFName.of('Contents'), ctx.obj([...contentsArray(page), ref]));
}

export async function dialogOcr(app) { return dialogFn(app); }
export { dialogFn as dialog };
async function dialogFn(app) {
  const d = app.doc;
  const lang = h('select', {}, h('option', { value: 'tur+eng' }, 'Türkçe + İngilizce'), h('option', { value: 'tur' }, 'Türkçe'), h('option', { value: 'eng' }, 'İngilizce'));
  const rng = h('input', { type: 'text', value: 'tümü' }); rng.onkeydown = (e) => e.stopPropagation();
  const dpi = h('select', {}, h('option', { value: '200' }, '200 dpi (hızlı)'), h('option', { value: '300', selected: true }, '300 dpi (önerilen)'), h('option', { value: '400' }, '400 dpi (küçük yazı)'));
  const skip = h('input', { type: 'checkbox', checked: true });
  const row = (l, e) => h('div', { class: 'row' }, h('label', {}, l), e);
  const body = h('div', {}, row('Dil', lang), row('Sayfalar', rng), row('Çözünürlük', dpi), h('label', { class: 'chk' }, skip, 'Zaten metin içeren sayfaları atla'),
    h('div', { class: 'hint' }, 'Taranmış sayfalara görünmez metin katmanı eklenir; sayfa görünümü değişmez. Sayfa başına birkaç saniye sürer.'));
  if (!(await dialog({ title: 'Metin tanıma (OCR)', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Tanı', primary: true, value: true }] }))) return;
  try {
    const idx = parseRange(rng.value, d.pageCount);
    if (await d.flushForms()) await d.reload();
    const results = new Map();
    let cancelled = false;
    await busy('Metin tanınıyor…', async (prog) => {
      for (const [k, i] of idx.entries()) {
        const page = await d.pdf.getPage(i + 1);
        if (skip.checked) { const tc = await page.getTextContent(); if (tc.items.filter((x) => x.str.trim()).length > 8) { prog((k + 1) / idx.length, `Sayfa ${i + 1} atlandı (metin var)`); continue; } }
        prog(k / idx.length, `Sayfa ${i + 1} / ${d.pageCount} tanınıyor…`);
        const c = await renderPageCanvas(d.pdf, i, +dpi.value / 72, { annotations: false });
        const words = await recognizeCanvas(c, lang.value, (p) => prog((k + p) / idx.length));
        results.set(i, { words, view: page.view, rot: page.rotate, w: c.width, h: c.height });
      }
    });
    if (cancelled || !results.size) { toast(results.size ? 'İptal edildi' : 'Tanınacak sayfa yok (tümünde metin var)'); return; }
    let n = 0;
    await d.mutate('Metin tanıma (OCR)', async (lib) => {
      const pages = lib.getPages();
      for (const [i, r] of results) { await addOcrText(lib, pages[i], r.words, { view: r.view, rot: r.rot, imgW: r.w, imgH: r.h }); n += r.words.length; }
    });
    toast(`${results.size} sayfada ${n} sözcük tanındı`, 'ok');
  } catch (e) { console.error(e); alertBox('OCR başarısız', e.message || String(e)); }
}
