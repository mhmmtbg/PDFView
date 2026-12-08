// Tasarım öğeleri: filigran (metin / görsel), üstbilgi-altbilgi (sayfa numarası, tarih, Bates), arka plan.
// Her öğe sayfaya ayrı içerik akışı olarak eklenir ve /PVDesign ile işaretlenir; "Tasarım öğelerini kaldır" ile silinir.
import { PDFName, PDFArray, PDFDict, PDFRef, PDFString, PDFHexString } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { h, dialog, toast, busy, alertBox, store, $ } from '../ui/dom.js';
import * as host from '../core/host.js';
import { fontBytes } from '../core/pdfjs.js';
import { hexToRgb, frameOf, fontFile, FONTS } from '../annot/util.js';
import { parseRange } from './pages.js';
import { contentsArray } from '../annot/bake.js';
import { fileToDataUrl, imageSize } from './insert.js';

const n = (v) => (Math.round(v * 1000) / 1000).toString();
const rgb = (hex) => hexToRgb(hex).map(n).join(' ');
const row = (label, el) => h('div', { class: 'row' }, h('label', {}, label), el);
const MM = 72 / 25.4;

// sayfanın görünür alanı ve ekrana göre dik çerçevesi
function pageFrame(page) {
  const cb = page.getCropBox(), mb = page.getMediaBox();
  const x0 = Math.max(cb.x, mb.x), y0 = Math.max(cb.y, mb.y), x1 = Math.min(cb.x + cb.width, mb.x + mb.width), y1 = Math.min(cb.y + cb.height, mb.y + mb.height);
  return frameOf({ rect: [x0, y0, x1, y1], rot: page.getRotation().angle });
}

function addDesignStream(lib, page, kind, ops, front) {
  const ctx = lib.context;
  const ref = ctx.register(ctx.flateStream(ops));
  const cur = contentsArray(page);
  let arr;
  if (front) { const q = ctx.register(ctx.flateStream('q\n')), Q = ctx.register(ctx.flateStream('Q\n')); arr = [q, ...cur, Q, ref]; }
  else arr = [ref, ...cur];
  page.node.set(PDFName.of('Contents'), ctx.obj(arr));
  const list = page.node.lookup(PDFName.of('PVDesign'));
  const ent = ctx.obj({ K: PDFName.of(kind), S: ref });
  if (list instanceof PDFArray) list.push(ent); else page.node.set(PDFName.of('PVDesign'), ctx.obj([ent]));
}

export async function removeDesign(lib, kinds) {
  let count = 0;
  for (const page of lib.getPages()) {
    const list = page.node.lookup(PDFName.of('PVDesign'));
    if (!(list instanceof PDFArray)) continue;
    const keep = [], rm = new Set();
    for (let i = 0; i < list.size(); i++) {
      const e = list.lookup(i); const k = e.get(PDFName.of('K')).asString().slice(1);
      if (!kinds || kinds.includes(k)) { rm.add(e.get(PDFName.of('S')).tag); count++; } else keep.push(e);
    }
    if (!rm.size) continue;
    page.node.set(PDFName.of('Contents'), lib.context.obj(contentsArray(page).filter((r) => !(r instanceof PDFRef && rm.has(r.tag)))));
    if (keep.length) page.node.set(PDFName.of('PVDesign'), lib.context.obj(keep)); else page.node.delete(PDFName.of('PVDesign'));
  }
  return count;
}

// ---------------- filigran ----------------
export async function watermarkDialog(app) {
  const d = app.doc;
  const S = store.get('wm', { text: 'GİZLİ', font: 'sans', bold: true, size: 72, color: '#c62828', opacity: 0.25, angle: 45, pos: 'c', front: true, kind: 'text', scale: 50 });
  const kind = h('select', {}, h('option', { value: 'text' }, 'Metin'), h('option', { value: 'image' }, 'Görsel'));
  kind.value = S.kind;
  const text = h('input', { type: 'text', value: S.text });
  const font = h('select', {}, ...Object.entries(FONTS).map(([k, f]) => h('option', { value: k, selected: S.font === k }, f.label)));
  const bold = h('input', { type: 'checkbox', checked: S.bold });
  const size = h('input', { type: 'number', value: S.size, min: '6', max: '400' });
  const color = h('input', { type: 'color', value: S.color });
  const opacity = h('input', { type: 'range', min: '0.05', max: '1', step: '0.05', value: S.opacity });
  const angle = h('input', { type: 'number', value: S.angle, min: '-180', max: '180' });
  const pos = h('select', {}, ...[['c', 'Orta'], ['t', 'Üst'], ['b', 'Alt'], ['tl', 'Sol üst'], ['tr', 'Sağ üst'], ['bl', 'Sol alt'], ['br', 'Sağ alt'], ['tile', 'Döşe (tekrarla)']].map(([v, l]) => h('option', { value: v, selected: S.pos === v }, l)));
  const front = h('select', {}, h('option', { value: '1' }, 'İçeriğin önünde'), h('option', { value: '0' }, 'İçeriğin arkasında'));
  front.value = S.front ? '1' : '0';
  const scale = h('input', { type: 'number', value: S.scale, min: '1', max: '100' });
  const rng = h('input', { type: 'text', value: 'tümü' });
  let img = null;
  const imgBtn = h('button', { class: 'tb', type: 'button' }, 'Görsel seç…');
  imgBtn.onclick = async () => { const f = await host.openFiles({ accept: 'image', multi: false }); if (f[0]) { img = await fileToDataUrl(f[0].bytes, f[0].name); imgBtn.textContent = '✓ ' + f[0].name; preview(); } };
  const prevC = h('canvas', { width: 220, height: 300, style: { border: '1px solid var(--line2)', background: '#fff', alignSelf: 'center' } });
  const textRows = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, row('Metin', text), row('Yazı tipi', font), row('Kalın', bold), row('Boyut (pt)', size), row('Renk', color));
  const imgRows = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, row('Görsel', imgBtn), row('Ölçek (% sayfa)', scale));
  const sync = () => { textRows.hidden = kind.value !== 'text'; imgRows.hidden = kind.value !== 'image'; preview(); };
  const left = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 } }, row('Tür', kind), textRows, imgRows, row('Saydamlık', opacity), row('Açı (°)', angle), row('Konum', pos), row('Katman', front), row('Sayfalar', rng));
  const body = h('div', { style: { display: 'flex', gap: '16px' } }, left, prevC);
  const pg = await d.pdf.getPage(app.view.page);
  const vp0 = pg.getViewport({ scale: 1 });
  const sc = Math.min(220 / vp0.width, 300 / vp0.height);
  const vp = pg.getViewport({ scale: sc });
  prevC.width = Math.ceil(vp.width); prevC.height = Math.ceil(vp.height);
  const base = document.createElement('canvas'); base.width = prevC.width; base.height = prevC.height;
  await pg.render({ canvas: base, canvasContext: base.getContext('2d'), viewport: vp }).promise;
  let imgEl = null;
  async function preview() {
    const c = prevC.getContext('2d');
    c.clearRect(0, 0, prevC.width, prevC.height);
    if (front.value === '1') c.drawImage(base, 0, 0);
    c.save(); c.globalAlpha = +opacity.value;
    const W = prevC.width, H = prevC.height;
    const draw = (cx, cy) => {
      c.save(); c.translate(cx, cy); c.rotate(-(+angle.value) * Math.PI / 180);
      if (kind.value === 'text') { c.fillStyle = color.value; c.font = `${bold.checked ? 700 : 400} ${+size.value * sc}px "${FONTS[font.value].css}"`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text.value, 0, 0); }
      else if (imgEl) { const w = W * (+scale.value / 100), hh = w * imgEl.naturalHeight / imgEl.naturalWidth; c.drawImage(imgEl, -w / 2, -hh / 2, w, hh); }
      c.restore();
    };
    if (kind.value === 'image' && img && (!imgEl || imgEl._src !== img)) { imgEl = new Image(); imgEl._src = img; imgEl.src = img; await imgEl.decode().catch(() => {}); }
    for (const [x, y] of anchors(pos.value, W, H, Math.max(W, H) * 0.12)) draw(x, y);
    c.restore();
    if (front.value === '0') { c.globalCompositeOperation = 'multiply'; c.drawImage(base, 0, 0); c.globalCompositeOperation = 'source-over'; }
  }
  for (const e of [kind, text, font, bold, size, color, opacity, angle, pos, front, scale]) { e.addEventListener('input', sync); e.addEventListener('change', sync); }
  text.onkeydown = (e) => e.stopPropagation();
  sync();
  if (!(await dialog({ title: 'Filigran ekle', body, width: 640, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Uygula', primary: true, value: true }] }))) return;
  const opts = { kind: kind.value, text: text.value, font: font.value, bold: bold.checked, size: +size.value, color: color.value, opacity: +opacity.value, angle: +angle.value, pos: pos.value, front: front.value === '1', scale: +scale.value };
  store.set('wm', opts);
  if (opts.kind === 'image' && !img) { alertBox('Görsel yok', 'Önce bir görsel seçin.'); return; }
  try {
    const idx = parseRange(rng.value, d.pageCount);
    await busy('Filigran ekleniyor…', () => d.mutate('Filigran ekle', async (lib) => {
      lib.registerFontkit(fontkit);
      const f = opts.kind === 'text' ? await lib.embedFont(fontBytes(fontFile(opts.font, opts.bold, false)), { subset: true }) : null;
      let im = null;
      if (opts.kind === 'image') { const b = Uint8Array.from(atob(img.split(',')[1]), (ch) => ch.charCodeAt(0)); im = /jpe?g/.test(img.slice(0, 30)) ? await lib.embedJpg(b) : await lib.embedPng(b); }
      const pages = lib.getPages();
      for (const i of idx) {
        const page = pages[i]; const F = pageFrame(page);
        const gs = page.node.newExtGState('PVWm', lib.context.register(lib.context.obj({ Type: 'ExtGState', ca: opts.opacity, CA: opts.opacity })));
        let s = `q ${F.m.map(n).join(' ')} cm /${gs.asString().slice(1)} gs `;
        const a = (opts.angle * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
        if (f) {
          const fn = page.node.newFontDictionary('PVWmF', f.ref).asString().slice(1);
          const tw = f.widthOfTextAtSize(opts.text, opts.size), capH = opts.size * 0.7;
          for (const [cx, cyTop] of anchors(opts.pos, F.w, F.h, Math.max(F.w, F.h) * 0.12)) {
            const cy = F.h - cyTop;
            s += `q 1 0 0 1 ${n(cx)} ${n(cy)} cm ${n(co)} ${n(si)} ${n(-si)} ${n(co)} 0 0 cm BT /${fn} ${n(opts.size)} Tf ${rgb(opts.color)} rg 1 0 0 1 ${n(-tw / 2)} ${n(-capH / 2)} Tm ${f.encodeText(opts.text).toString()} Tj ET Q `;
          }
        } else {
          const xn = page.node.newXObject('PVWmI', im.ref).asString().slice(1);
          const w = F.w * opts.scale / 100, hh = w * im.height / im.width;
          for (const [cx, cyTop] of anchors(opts.pos, F.w, F.h, Math.max(F.w, F.h) * 0.12)) {
            const cy = F.h - cyTop;
            s += `q 1 0 0 1 ${n(cx)} ${n(cy)} cm ${n(co)} ${n(si)} ${n(-si)} ${n(co)} 0 0 cm ${n(w)} 0 0 ${n(hh)} ${n(-w / 2)} ${n(-hh / 2)} cm /${xn} Do Q `;
          }
        }
        addDesignStream(lib, page, 'Watermark', s + 'Q\n', opts.front);
      }
    }));
    toast('Filigran eklendi', 'ok');
  } catch (e) { alertBox('Filigran eklenemedi', e.message); }
}

// konum → çapa noktaları (sol üst köşe orijinli, y aşağı)
function anchors(pos, W, H, m) {
  switch (pos) {
    case 't': return [[W / 2, m]]; case 'b': return [[W / 2, H - m]];
    case 'tl': return [[m * 1.6, m]]; case 'tr': return [[W - m * 1.6, m]];
    case 'bl': return [[m * 1.6, H - m]]; case 'br': return [[W - m * 1.6, H - m]];
    case 'tile': { const out = []; const sx = W / 2.2, sy = H / 3.2; for (let y = sy / 2; y < H; y += sy) for (let x = sx / 2 + ((Math.round(y / sy) % 2) * sx / 2); x < W + sx / 2; x += sx) out.push([x, y]); return out; }
    default: return [[W / 2, H / 2]];
  }
}

// ---------------- üstbilgi / altbilgi ----------------
export async function headerFooterDialog(app, { preset } = {}) {
  const d = app.doc;
  const S = store.get('hf', { tl: '', tc: '', tr: '', bl: '', bc: '', br: 'Sayfa <<n>> / <<N>>', font: 'sans', size: 9, color: '#000000', mt: 12, mb: 12, ml: 20, mr: 20, start: 1, batesPrefix: '', batesDigits: 6, batesStart: 1, batesSuffix: '' });
  if (preset === 'pageno') Object.assign(S, { tl: '', tc: '', tr: '', bl: '', bc: '<<n>>', br: '' });
  if (preset === 'bates') Object.assign(S, { tl: '', tc: '', tr: '', bl: '', bc: '', br: '<<bates>>' });
  const inp = (k) => { const i = h('input', { type: 'text', value: S[k], placeholder: '' }); i.onkeydown = (e) => e.stopPropagation(); return i; };
  const slots = { tl: inp('tl'), tc: inp('tc'), tr: inp('tr'), bl: inp('bl'), bc: inp('bc'), br: inp('br') };
  const grid = h('div', { style: { display: 'grid', gridTemplateColumns: '80px 1fr 1fr 1fr', gap: '6px', alignItems: 'center' } },
    h('span'), h('b', {}, 'Sol'), h('b', {}, 'Orta'), h('b', {}, 'Sağ'),
    h('span', {}, 'Üstbilgi'), slots.tl, slots.tc, slots.tr, h('span', {}, 'Altbilgi'), slots.bl, slots.bc, slots.br);
  let focusEl = slots.br;
  Object.values(slots).forEach((e) => e.addEventListener('focus', () => (focusEl = e)));
  const tok = (t, l) => { const b = h('button', { class: 'tb sm', type: 'button', title: 'Etkin kutuya ekle' }, l); b.onclick = () => { const s = focusEl.selectionStart ?? focusEl.value.length; focusEl.value = focusEl.value.slice(0, s) + t + focusEl.value.slice(s); focusEl.focus(); }; return b; };
  const toks = h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } }, tok('<<n>>', 'Sayfa no'), tok('<<N>>', 'Toplam sayfa'), tok('<<date>>', 'Tarih'), tok('<<time>>', 'Saat'), tok('<<file>>', 'Dosya adı'), tok('<<bates>>', 'Bates no'), tok('<<author>>', 'Yazar'));
  const font = h('select', {}, ...Object.entries(FONTS).map(([k, f]) => h('option', { value: k, selected: S.font === k }, f.label)));
  const size = h('input', { type: 'number', value: S.size, min: '4', max: '72' });
  const color = h('input', { type: 'color', value: S.color });
  const num = (k) => h('input', { type: 'number', value: S[k], min: '0', step: '1' });
  const mt = num('mt'), mb = num('mb'), ml = num('ml'), mr = num('mr');
  const start = h('input', { type: 'number', value: S.start, min: '0' });
  const bp = inp('batesPrefix'), bs = inp('batesSuffix'), bd = h('input', { type: 'number', value: S.batesDigits, min: '1', max: '12' }), bst = h('input', { type: 'number', value: S.batesStart, min: '0' });
  const rng = h('input', { type: 'text', value: 'tümü' });
  const replace = h('input', { type: 'checkbox', checked: true });
  const body = h('div', {}, grid, toks,
    h('fieldset', {}, h('legend', {}, 'Biçim'), row('Yazı tipi', font), row('Boyut (pt)', size), row('Renk', color)),
    h('fieldset', {}, h('legend', {}, 'Kenar boşlukları (mm)'), h('div', { style: { display: 'grid', gridTemplateColumns: 'auto 1fr auto 1fr', gap: '6px', alignItems: 'center' } }, 'Üst', mt, 'Alt', mb, 'Sol', ml, 'Sağ', mr)),
    h('fieldset', {}, h('legend', {}, 'Numaralandırma'), row('İlk sayfa no', start), row('Bates öneki', bp), row('Bates soneki', bs), row('Bates basamak', bd), row('Bates başlangıç', bst)),
    row('Sayfalar', rng), h('label', { class: 'chk' }, replace, 'Önceki üstbilgi/altbilgiyi değiştir'));
  const title = preset === 'pageno' ? 'Sayfa numarası ekle' : preset === 'bates' ? 'Bates numaralandırma' : 'Üstbilgi ve altbilgi';
  if (!(await dialog({ title, body, width: 680, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Uygula', primary: true, value: true }] }))) return;
  const o = { ...Object.fromEntries(Object.entries(slots).map(([k, e]) => [k, e.value])), font: font.value, size: +size.value, color: color.value, mt: +mt.value, mb: +mb.value, ml: +ml.value, mr: +mr.value, start: +start.value, batesPrefix: bp.value, batesSuffix: bs.value, batesDigits: +bd.value, batesStart: +bst.value };
  store.set('hf', o);
  try {
    const idx = parseRange(rng.value, d.pageCount);
    const now = new Date();
    await busy('Ekleniyor…', () => d.mutate(title, async (lib) => {
      if (replace.checked) await removeDesign(lib, ['HeaderFooter']);
      lib.registerFontkit(fontkit);
      const f = await lib.embedFont(fontBytes(fontFile(o.font, false, false)), { subset: true });
      const pages = lib.getPages();
      idx.forEach((i, k) => {
        const page = pages[i]; const F = pageFrame(page);
        const vars = { n: String(o.start + k), N: String(idx.length + o.start - 1), date: now.toLocaleDateString('tr-TR'), time: now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }), file: d.name, author: app.author, bates: o.batesPrefix + String(o.batesStart + k).padStart(o.batesDigits, '0') + o.batesSuffix };
        const fill = (t) => t.replace(/<<(\w+)>>/g, (m, k2) => vars[k2] ?? m);
        const fn = page.node.newFontDictionary('PVHf', f.ref).asString().slice(1);
        let s = `q ${F.m.map(n).join(' ')} cm BT /${fn} ${n(o.size)} Tf ${rgb(o.color)} rg `;
        const yT = F.h - o.mt * MM - o.size * 0.8, yB = o.mb * MM;
        for (const [key, y] of [['tl', yT], ['tc', yT], ['tr', yT], ['bl', yB], ['bc', yB], ['br', yB]]) {
          const t = fill(o[key]); if (!t) continue;
          const w = f.widthOfTextAtSize(t, o.size);
          const x = key[1] === 'l' ? o.ml * MM : key[1] === 'c' ? (F.w - w) / 2 : F.w - o.mr * MM - w;
          s += `1 0 0 1 ${n(x)} ${n(y)} Tm ${f.encodeText(t).toString()} Tj `;
        }
        addDesignStream(lib, page, 'HeaderFooter', s + 'ET Q\n', true);
      });
    }));
    toast(title + ' uygulandı', 'ok');
  } catch (e) { alertBox('Uygulanamadı', e.message); }
}

// ---------------- arka plan ----------------
export async function backgroundDialog(app) {
  const d = app.doc;
  const kind = h('select', {}, h('option', { value: 'color' }, 'Renk'), h('option', { value: 'image' }, 'Görsel'));
  const color = h('input', { type: 'color', value: '#fff8e1' });
  const opacity = h('input', { type: 'range', min: '0.05', max: '1', step: '0.05', value: '1' });
  const fit = h('select', {}, h('option', { value: 'stretch' }, 'Sayfayı kapla'), h('option', { value: 'fit' }, 'Sığdır (oranı koru)'));
  let img = null;
  const imgBtn = h('button', { class: 'tb', type: 'button' }, 'Görsel seç…');
  imgBtn.onclick = async () => { const f = await host.openFiles({ accept: 'image', multi: false }); if (f[0]) { img = await fileToDataUrl(f[0].bytes, f[0].name); imgBtn.textContent = '✓ ' + f[0].name; } };
  const rng = h('input', { type: 'text', value: 'tümü' });
  const body = h('div', {}, row('Tür', kind), row('Renk', color), row('Görsel', imgBtn), row('Yerleşim', fit), row('Saydamlık', opacity), row('Sayfalar', rng), h('div', { class: 'hint' }, 'Arka plan içeriğin arkasına eklenir; beyaz dolgulu sayfalarda görünmeyebilir.'));
  if (!(await dialog({ title: 'Arka plan', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Uygula', primary: true, value: true }] }))) return;
  if (kind.value === 'image' && !img) { alertBox('Görsel yok', 'Önce bir görsel seçin.'); return; }
  try {
    const idx = parseRange(rng.value, d.pageCount);
    await busy('Arka plan ekleniyor…', () => d.mutate('Arka plan', async (lib) => {
      let im = null;
      if (kind.value === 'image') { const b = Uint8Array.from(atob(img.split(',')[1]), (ch) => ch.charCodeAt(0)); im = /jpe?g/.test(img.slice(0, 30)) ? await lib.embedJpg(b) : await lib.embedPng(b); }
      const pages = lib.getPages();
      for (const i of idx) {
        const page = pages[i]; const F = pageFrame(page);
        const gs = page.node.newExtGState('PVBg', lib.context.register(lib.context.obj({ Type: 'ExtGState', ca: +opacity.value, CA: +opacity.value }))).asString().slice(1);
        let s = `q ${F.m.map(n).join(' ')} cm /${gs} gs `;
        if (im) {
          const xn = page.node.newXObject('PVBgI', im.ref).asString().slice(1);
          let w = F.w, hh = F.h, x = 0, y = 0;
          if (fit.value === 'fit') { const sc = Math.min(F.w / im.width, F.h / im.height); w = im.width * sc; hh = im.height * sc; x = (F.w - w) / 2; y = (F.h - hh) / 2; }
          s += `${n(w)} 0 0 ${n(hh)} ${n(x)} ${n(y)} cm /${xn} Do `;
        } else s += `${rgb(color.value)} rg 0 0 ${n(F.w)} ${n(F.h)} re f `;
        addDesignStream(lib, page, 'Background', s + 'Q\n', false);
      }
    }));
  } catch (e) { alertBox('Uygulanamadı', e.message); }
}

export async function removeDialog(app) {
  const d = app.doc;
  const cb = (l) => h('input', { type: 'checkbox', checked: true, 'data-k': l });
  const wm = cb('Watermark'), hf = cb('HeaderFooter'), bg = cb('Background');
  const body = h('div', {}, h('div', { class: 'hint' }, 'Yalnız PDFView ile eklenen tasarım öğeleri kaldırılabilir.'), h('label', { class: 'chk' }, wm, 'Filigranlar'), h('label', { class: 'chk' }, hf, 'Üstbilgi / altbilgi / sayfa numaraları'), h('label', { class: 'chk' }, bg, 'Arka planlar'));
  if (!(await dialog({ title: 'Tasarım öğelerini kaldır', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Kaldır', primary: true, value: true }] }))) return;
  const kinds = [wm, hf, bg].filter((x) => x.checked).map((x) => x.dataset.k);
  let c = 0;
  await d.mutate('Tasarım öğelerini kaldır', async (lib) => { c = await removeDesign(lib, kinds); });
  toast(c ? `${c} öğe kaldırıldı` : 'Kaldırılacak öğe bulunamadı');
}

void PDFDict; void PDFString; void PDFHexString; void imageSize; void $;
