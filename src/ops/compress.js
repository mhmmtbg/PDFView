// Sıkıştırma: kullanılmayan nesneleri atma, nesne akışları, meta veri / küçük resim temizliği ve görselleri
// hedef çözünürlüğe indirip JPEG olarak yeniden sıkıştırma (yalnız küçülüyorsa değiştirilir).
import { PDFName, PDFNumber, PDFDict, PDFArray, PDFRawStream, PDFRef, decodePDFRawStream } from '@cantoo/pdf-lib';
import { h, dialog, toast, busy, alertBox } from '../ui/dom.js';
import { gc } from '../core/doc.js';

const fmt = (b) => b > 1048576 ? (b / 1048576).toFixed(2) + ' MB' : (b / 1024).toFixed(0) + ' KB';

export async function dialog_(app) { return run(app); }
export { run as dialog };
async function run(app) {
  const d = app.doc;
  const level = h('select', {},
    h('option', { value: 'low' }, 'Düşük — yalnız yapı temizliği (kayıpsız)'),
    h('option', { value: 'mid', selected: true }, 'Orta — görseller en çok 150 dpi, JPEG %75'),
    h('option', { value: 'high' }, 'Yüksek — görseller en çok 96 dpi, JPEG %60'),
    h('option', { value: 'custom' }, 'Özel'));
  const dpi = h('input', { type: 'number', value: '150', min: '36', max: '600' });
  const q = h('input', { type: 'number', value: '75', min: '10', max: '100' });
  const gray = h('input', { type: 'checkbox' });
  const meta = h('input', { type: 'checkbox', checked: true });
  const thumbs = h('input', { type: 'checkbox', checked: true });
  const row = (l, e) => h('div', { class: 'row' }, h('label', {}, l), e);
  const cust = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, row('En yüksek dpi', dpi), row('JPEG kalitesi (%)', q));
  const sync = () => { cust.hidden = level.value !== 'custom'; };
  level.onchange = sync; sync();
  const body = h('div', {}, h('div', { class: 'hint' }, `Şu anki boyut: ${fmt(d.bytes.length)}`), row('Düzey', level), cust, h('label', { class: 'chk' }, gray, 'Görselleri gri tonlamaya çevir'), h('label', { class: 'chk' }, meta, 'XMP meta verisini ve gömülü küçük resimleri kaldır'), h('label', { class: 'chk', hidden: true }, thumbs, ''));
  if (!(await dialog({ title: 'Boyutu küçült', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Sıkıştır', primary: true, value: true }] }))) return;
  const L = { low: null, mid: [150, 0.75], high: [96, 0.6], custom: [+dpi.value, +q.value / 100] }[level.value];
  const before = (await d.buildOutput()).length;
  let stats = { images: 0, saved: 0 };
  try {
    await busy('Sıkıştırılıyor…', (prog) => d.mutate('Sıkıştır', async (lib) => {
      if (meta.checked) {
        lib.catalog.delete(PDFName.of('Metadata'));
        for (const p of lib.getPages()) p.node.delete(PDFName.of('Thumb'));
        lib.catalog.delete(PDFName.of('PieceInfo'));
      }
      if (L) stats = await recompressImages(lib, { dpi: L[0], quality: L[1], gray: gray.checked }, prog);
      gc(lib);
    }));
    const after = (await d.buildOutput()).length;
    toast(`${fmt(before)} → ${fmt(after)} (%${Math.max(0, Math.round((1 - after / before) * 100))} küçüldü${stats.images ? `, ${stats.images} görsel yeniden sıkıştırıldı` : ''}). Kaydetmeyi unutmayın.`, 'ok', 6000);
  } catch (e) { console.error(e); alertBox('Sıkıştırılamadı', e.message); }
}

// her görselin sayfadaki en büyük gösterim boyutunu bulmak zor; sayfa boyutuna göre üst sınır kullanılır
async function recompressImages(lib, { dpi, quality, gray }, prog) {
  const ctx = lib.context;
  let maxSide = 0;
  for (const p of lib.getPages()) { const { width, height } = p.getSize(); maxSide = Math.max(maxSide, width, height); }
  const maxPx = Math.ceil(maxSide / 72 * dpi);
  const list = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const dct = obj.dict;
    if (dct.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    if (dct.get(PDFName.of('ImageMask'))) continue;
    list.push([ref, obj]);
  }
  let images = 0, saved = 0;
  for (const [k, [ref, st]] of list.entries()) {
    prog((k + 1) / list.length);
    try {
      const dct = st.dict;
      const W = dct.lookup(PDFName.of('Width')).asNumber(), H = dct.lookup(PDFName.of('Height')).asNumber();
      const bpc = dct.lookup(PDFName.of('BitsPerComponent'))?.asNumber?.() ?? 8;
      const filter = dct.lookup(PDFName.of('Filter'));
      const fname = filter instanceof PDFArray ? (filter.size() === 1 ? filter.lookup(0).asString() : 'multi') : filter ? filter.asString() : '';
      const cs = colorSpaceInfo(lib, dct.lookup(PDFName.of('ColorSpace')));
      if (!cs || bpc !== 8) continue;
      const scale = Math.min(1, maxPx / Math.max(W, H));
      let canvas;
      if (fname === '/DCTDecode') {
        if (scale > 0.95 && !gray && quality >= 0.8) continue;
        if (cs.n === 4) continue; // CMYK JPEG: tarayıcı çözümü güvenilir değil
        const blob = new Blob([st.getContents()], { type: 'image/jpeg' });
        const bmp = await createImageBitmap(blob);
        canvas = draw(bmp, Math.max(1, Math.round(W * scale)), Math.max(1, Math.round(H * scale)), gray);
      } else if (fname === '/FlateDecode' || fname === '') {
        if (cs.n !== 1 && cs.n !== 3) continue;
        if (dct.get(PDFName.of('DecodeParms'))) continue; // öngörülü (predictor) akışlar atlanır
        if (W * H < 40000) continue;
        const stride = cs.indexed ? 1 : cs.n;
        const raw = decodePDFRawStream(st).decode();
        if (raw.length < W * H * stride) continue;
        const id = new ImageData(W, H);
        for (let i = 0, j = 0; i < W * H; i++, j += stride) {
          if (cs.n === 1) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = raw[j]; }
          else if (cs.lut) { const c = raw[j]; id.data[i * 4] = cs.lut[c * 3]; id.data[i * 4 + 1] = cs.lut[c * 3 + 1]; id.data[i * 4 + 2] = cs.lut[c * 3 + 2]; }
          else { id.data[i * 4] = raw[j]; id.data[i * 4 + 1] = raw[j + 1]; id.data[i * 4 + 2] = raw[j + 2]; }
          id.data[i * 4 + 3] = 255;
        }
        const src = document.createElement('canvas'); src.width = W; src.height = H; src.getContext('2d').putImageData(id, 0, 0);
        canvas = draw(src, Math.max(1, Math.round(W * scale)), Math.max(1, Math.round(H * scale)), gray);
      } else continue;
      const out = new Uint8Array(await (await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality))).arrayBuffer());
      const old = st.getContents().length;
      if (out.length >= old * 0.9) continue;
      const nd = ctx.obj({ Type: 'XObject', Subtype: 'Image', Width: canvas.width, Height: canvas.height, BitsPerComponent: 8, ColorSpace: gray ? 'DeviceGray' : 'DeviceRGB', Filter: 'DCTDecode' });
      for (const key of ['SMask', 'Mask', 'Interpolate', 'Intent', 'Decode']) { const v = dct.get(PDFName.of(key)); if (v && key !== 'Decode') nd.set(PDFName.of(key), v); }
      ctx.assign(ref, PDFRawStream.of(nd, out));
      images++; saved += old - out.length;
    } catch (e) { console.warn('görsel sıkıştırma', e); }
  }
  return { images, saved };
}

function draw(src, w, hh, gray) {
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, hh);
  x.imageSmoothingQuality = 'high';
  if (gray) x.filter = 'grayscale(1)';
  x.drawImage(src, 0, 0, w, hh);
  return c;
}

function colorSpaceInfo(lib, cs) {
  if (!cs) return null;
  if (cs instanceof PDFRef) cs = lib.context.lookup(cs);
  const nm = (v) => (v && v.asString ? v.asString() : '');
  if (nm(cs) === '/DeviceRGB' || nm(cs) === '/CalRGB') return { n: 3 };
  if (nm(cs) === '/DeviceGray' || nm(cs) === '/CalGray') return { n: 1 };
  if (nm(cs) === '/DeviceCMYK') return { n: 4 };
  if (cs instanceof PDFArray) {
    const k = nm(cs.lookup(0));
    if (k === '/ICCBased') { const st = cs.lookup(1); const N = st.dict.lookup(PDFName.of('N'))?.asNumber?.(); return N === 1 || N === 3 || N === 4 ? { n: N } : null; }
    if (k === '/CalRGB') return { n: 3 }; if (k === '/CalGray') return { n: 1 };
    if (k === '/Indexed') {
      const base = colorSpaceInfo(lib, cs.lookup(1)); if (!base || base.n !== 3) return null;
      const lutObj = cs.lookup(3);
      let lut = lutObj instanceof PDFRawStream ? decodePDFRawStream(lutObj).decode() : lutObj && lutObj.asBytes ? lutObj.asBytes() : null;
      if (!lut) return null;
      return { n: 3, lut, indexed: true, nComp: 1 };
    }
  }
  return null;
}
void PDFNumber; void PDFDict;
