// İmza: çizerek / yazarak / görselden e-imza (kayıtlı imzalar), baş harfler, doldurma işaretleri (✓ ✗ ●), tarih;
// X.509 sertifikasıyla (.p12 / .pfx) dijital imza (PKCS#7, adbe.pkcs7.detached) ve imza doğrulama.
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFArray, PDFDict, PDFNumber, PDFRef, PDFContentStream } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import forge from 'node-forge';
import { h, $, dialog, dropdown, toast, busy, alertBox, store, esc, btn, contextMenu } from '../ui/dom.js';
import { ic } from '../ui/icons.js';
import * as host from '../core/host.js';
import { fontBytes } from '../core/pdfjs.js';
import { nowIso } from '../annot/util.js';
import { fileToDataUrl, imageSize } from './insert.js';

// ---------------- e-imza ----------------
export function signMenu(app, anchor, { initials = false } = {}) {
  const key = initials ? 'initials' : 'signatures';
  const list = store.get(key, []);
  const r = anchor.getBoundingClientRect();
  const items = [{ head: initials ? 'Baş harfler' : 'Kayıtlı imzalar' }];
  for (const s of list) items.push({ label: s.label || 'İmza', icon: 'sign', action: () => place(app, s, initials) });
  if (!list.length) items.push({ label: '(henüz yok)', disabled: true });
  items.push('-', { label: initials ? 'Baş harf ekle…' : 'İmza ekle…', icon: 'plus', action: () => createDialog(app, initials) });
  if (list.length) items.push({ label: 'Kayıtlıları yönet…', icon: 'settings', action: () => manageDialog(key) });
  items.push('-', { label: 'Sertifikayla dijital imza…', icon: 'cert', action: () => digitalSignDialog(app) });
  dropdown(items, r.left, r.bottom + 2);
}

function place(app, s, initials) {
  const maxW = initials ? 60 : 160, maxH = initials ? 30 : 50;
  const k = Math.min(maxW / s.w, maxH / s.h);
  app.ix.startPlacing({ type: 'signature', src: s.src, w: s.w * k, h: s.h * k });
}

async function createDialog(app, initials) {
  let mode = 'type';
  const seg = h('div', { class: 'seg' });
  const panes = {};
  const name = h('input', { type: 'text', value: initials ? app.author.split(/\s+/).map((x) => x[0] || '').join('').toUpperCase() : app.author, placeholder: 'Adınız' });
  name.onkeydown = (e) => e.stopPropagation();
  const fonts = ['Dancing Script', 'Great Vibes', 'PV Serif', 'PV Sans'];
  let font = fonts[0];
  const typed = h('div', { class: 'typed-sigs' });
  const renderTyped = () => { typed.innerHTML = ''; for (const f of fonts) { const b = h('button', { type: 'button', class: f === font ? 'on' : '', style: { fontFamily: `"${f}"`, fontStyle: f.startsWith('PV') ? 'italic' : 'normal' } }, name.value || 'İmza'); b.onclick = () => { font = f; renderTyped(); }; typed.append(b); } };
  name.oninput = renderTyped;
  const color = h('select', {}, h('option', { value: '#1a237e' }, 'Lacivert'), h('option', { value: '#000000' }, 'Siyah'), h('option', { value: '#1565c0' }, 'Mavi'), h('option', { value: '#b71c1c' }, 'Kırmızı'));
  panes.type = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, h('div', { class: 'row' }, h('label', {}, 'Ad'), name), typed);
  const pad = h('canvas', { class: 'sig-pad', width: 520, height: 180 });
  const clear = h('button', { class: 'tb', type: 'button' }, 'Temizle');
  panes.draw = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, pad, h('div', { style: { display: 'flex', justifyContent: 'space-between' } }, h('span', { class: 'hint' }, 'Fare ya da dokunmatik ekranla çizin'), clear));
  let imgSrc = null;
  const imgBtn = h('button', { class: 'tb', type: 'button' }, 'Görsel seç…');
  const imgPrev = h('img', { style: { maxWidth: '100%', maxHeight: '140px', display: 'none', background: '#fff', border: '1px solid var(--line2)' } });
  const rmBg = h('input', { type: 'checkbox', checked: true });
  imgBtn.onclick = async () => { const f = await host.openFiles({ accept: 'image', multi: false }); if (f[0]) { imgSrc = await fileToDataUrl(f[0].bytes, f[0].name); imgPrev.src = imgSrc; imgPrev.style.display = 'block'; } };
  panes.image = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, imgBtn, imgPrev, h('label', { class: 'chk' }, rmBg, 'Beyaz arka planı saydam yap'));
  const host2 = h('div');
  for (const [k, l] of [['type', 'Yaz'], ['draw', 'Çiz'], ['image', 'Görsel']]) {
    const b = h('button', { type: 'button', class: k === mode ? 'on' : '' }, l);
    b.onclick = () => { mode = k; [...seg.children].forEach((x) => x.classList.toggle('on', x === b)); host2.innerHTML = ''; host2.append(panes[k]); };
    seg.append(b);
  }
  host2.append(panes.type);
  const save = h('input', { type: 'checkbox', checked: true });
  const body = h('div', {}, seg, host2, h('div', { class: 'row' }, h('label', {}, 'Mürekkep rengi'), color), h('label', { class: 'chk' }, save, 'Sonraki kullanım için kaydet'));
  // çizim
  const ctx = pad.getContext('2d');
  let drawing = false, last = null, strokes = 0;
  const pos = (e) => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
  pad.onpointerdown = (e) => { drawing = true; last = pos(e); pad.setPointerCapture(e.pointerId); strokes++; ctx.beginPath(); ctx.arc(last[0], last[1], 1.3, 0, 7); ctx.fillStyle = color.value; ctx.fill(); };
  pad.onpointermove = (e) => { if (!drawing) return; const p = pos(e); ctx.strokeStyle = color.value; ctx.lineWidth = 2.6 + (e.pressure && e.pointerType === 'pen' ? e.pressure * 2 : 0); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p; };
  pad.onpointerup = () => { drawing = false; };
  clear.onclick = () => { ctx.clearRect(0, 0, pad.width, pad.height); strokes = 0; };
  setTimeout(renderTyped, 0);
  await document.fonts.load('40px "Dancing Script"').catch(() => {}); await document.fonts.load('40px "Great Vibes"').catch(() => {});
  const ok = await dialog({ title: initials ? 'Baş harf oluştur' : 'İmza oluştur', body, width: 580, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Tamam', primary: true, value: true }] });
  if (!ok) return;
  let src;
  if (mode === 'type') {
    const c = document.createElement('canvas'); const fs = 96; const cx = c.getContext('2d');
    const fam = `${font.startsWith('PV') ? 'italic ' : ''}${fs}px "${font}"`;
    await document.fonts.load(fam).catch(() => {});
    cx.font = fam; const w = Math.ceil(cx.measureText(name.value || 'İmza').width) + 40;
    c.width = w; c.height = Math.ceil(fs * 1.6);
    const c2 = c.getContext('2d'); c2.font = fam; c2.fillStyle = color.value; c2.textBaseline = 'middle'; c2.fillText(name.value || 'İmza', 20, c.height / 2);
    src = trim(c);
  } else if (mode === 'draw') {
    if (!strokes) { toast('Önce imzanızı çizin'); return; }
    src = trim(pad);
  } else {
    if (!imgSrc) { toast('Önce görsel seçin'); return; }
    const im = new Image(); im.src = imgSrc; await im.decode();
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const cx = c.getContext('2d'); cx.drawImage(im, 0, 0);
    if (rmBg.checked) { const d = cx.getImageData(0, 0, c.width, c.height); for (let i = 0; i < d.data.length; i += 4) { const l = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3; if (l > 225) d.data[i + 3] = 0; else if (l > 180) d.data[i + 3] = Math.round(255 * (225 - l) / 45); } cx.putImageData(d, 0, 0); }
    src = trim(c);
  }
  if (!src) { toast('İmza boş'); return; }
  const sz = await imageSize(src);
  const s = { src, w: sz.w, h: sz.h, label: (mode === 'type' ? name.value : mode === 'draw' ? 'Çizilmiş imza' : 'Görsel imza') + ' · ' + new Date().toLocaleDateString('tr-TR') };
  if (save.checked) { const key = initials ? 'initials' : 'signatures'; const L = store.get(key, []); L.unshift(s); store.set(key, L.slice(0, 8)); }
  place(app, s, initials);
}

// boş kenarları kırp, PNG veri adresi döndür
function trim(c) {
  const cx = c.getContext('2d'); const { data, width: W, height: H } = cx.getImageData(0, 0, c.width, c.height);
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const p = 4; x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); x1 = Math.min(W - 1, x1 + p); y1 = Math.min(H - 1, y1 + p);
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o.toDataURL('image/png');
}

async function manageDialog(key) {
  const L = store.get(key, []);
  const list = h('div', { class: 'sig-list' });
  const render = () => { list.innerHTML = ''; L.forEach((s, i) => { const it = h('div', { class: 'sig-item', title: s.label }, h('img', { src: s.src })); const del = btn('trash', 'Sil', () => { L.splice(i, 1); store.set(key, L); render(); }, { cls: 'sm del' }); it.append(del); list.append(it); }); if (!L.length) list.append(h('div', { class: 'empty' }, 'Kayıtlı imza yok')); };
  render();
  await dialog({ title: 'Kayıtlı imzalar', body: list, width: 560 });
}

// ---- doldurma işaretleri ve tarih ----
export function placeMark(app, t) {
  const shape = { check: 'check', cross: 'cross', dot: 'dot' }[t];
  const o = app.toolOpts('text');
  app.ix.startPlacing({ tpl: { type: 'mark', shape, color: o.color || '#000000' }, w: 12, h: 12, repeat: true });
}
export function placeDate(app) {
  const t = new Date().toLocaleDateString('tr-TR');
  const o = app.toolOpts('text');
  const fs = o.fontSize || 11;
  app.ix.startPlacing({ tpl: { type: 'text', text: t, font: o.font || 'sans', fontSize: fs, color: o.color || '#000000', autoSize: true }, w: fs * 5.6, h: fs * 1.5 });
}

// ---------------- dijital imza ----------------
const u8 = (v) => { if (!v) return ''; try { return forge.util.decodeUtf8(v); } catch { return v; } };
export async function digitalSignDialog(app) {
  const d = app.doc;
  let p12 = null;
  const fileBtn = h('button', { class: 'tb', type: 'button', html: ic('cert', 16) }, 'Sertifika dosyası seç (.p12 / .pfx)…');
  fileBtn.onclick = async () => { const f = await host.openFiles({ title: 'Sertifika', accept: 'pem', multi: false }); if (f[0]) { p12 = f[0].bytes; fileBtn.lastChild.textContent = '✓ ' + f[0].name; } };
  const pw = h('input', { type: 'password', autocomplete: 'off' });
  const reason = h('input', { type: 'text', value: 'Belgeyi onaylıyorum' });
  const loc = h('input', { type: 'text', value: '' });
  const visible = h('input', { type: 'checkbox', checked: true });
  const page = h('input', { type: 'number', min: '1', max: String(d.pageCount), value: String(app.view.page) });
  const pos = h('select', {}, h('option', { value: 'br' }, 'Sağ alt'), h('option', { value: 'bl' }, 'Sol alt'), h('option', { value: 'tr' }, 'Sağ üst'), h('option', { value: 'tl' }, 'Sol üst'));
  for (const e of [pw, reason, loc]) e.onkeydown = (ev) => ev.stopPropagation();
  const row = (l, e) => h('div', { class: 'row' }, h('label', {}, l), e);
  const body = h('div', {}, fileBtn, row('Sertifika parolası', pw), row('Neden', reason), row('Konum', loc), h('label', { class: 'chk' }, visible, 'Görünür imza kutusu ekle'), row('Sayfa', page), row('Konum (sayfada)', pos),
    h('div', { class: 'hint' }, 'İmzalanan belge yeni bir dosya olarak kaydedilir. İmzadan sonra yapılacak değişiklikler imzayı geçersiz kılar; önce tüm düzenlemeleri bitirin. Akıllı kart / e-imza kartı (PKCS#11) bu sürümde desteklenmez.'));
  if (!(await dialog({ title: 'Sertifikayla dijital imza', body, width: 560, buttons: [{ label: 'Vazgeç', value: false }, { label: 'İmzala ve kaydet', primary: true, value: true }] }))) return;
  if (!p12) { alertBox('Sertifika yok', 'Bir .p12 / .pfx sertifika dosyası seçin.'); return; }
  try {
    const { key, cert, chain } = readP12(p12, pw.value);
    const cn = u8((cert.subject.getField('CN') || {}).value) || 'İmzalayan';
    const out = await busy('İmzalanıyor…', async () => {
      const base = await d.buildOutput();
      return signPdf(base, { key, cert, chain, reason: reason.value, location: loc.value, name: cn, visible: visible.checked ? { page: Math.max(0, Math.min(d.pageCount - 1, +page.value - 1)), pos: pos.value } : null });
    });
    const t = await host.saveAs(out, d.name.replace(/\.pdf$/i, '') + ' (imzalı).pdf', 'application/pdf', d.path || '');
    if (t) {
      toast('İmzalandı ve kaydedildi: ' + t.name, 'ok');
      const nd = await app.openBytes({ name: t.name, path: t.path || null, handle: t.handle || null, bytes: out });
      if (nd) { const { showLeft } = await import('../ui/panels.js'); showLeft('signatures', null); }
    }
  } catch (e) { console.error(e); alertBox('İmzalanamadı', e.message || String(e)); }
}

function readP12(bytes, password) {
  const der = forge.util.binary.raw.encode(bytes);
  let p12;
  try { p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), password); }
  catch (e) { throw new Error('Sertifika açılamadı (parola yanlış ya da dosya bozuk): ' + e.message); }
  const keys = [...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []), ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [])];
  const certs = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  if (!keys.length || !certs.length) throw new Error('Dosyada özel anahtar ya da sertifika bulunamadı');
  const key = keys[0].key;
  // anahtarla eşleşen sertifika
  let cert = certs[0].cert;
  for (const c of certs) if (c.cert.publicKey && c.cert.publicKey.n && key.n && c.cert.publicKey.n.equals(key.n)) cert = c.cert;
  return { key, cert, chain: certs.map((c) => c.cert).filter((c) => c !== cert) };
}

const SIG_LEN = 16384; // imza için ayrılan bayt (hex olarak iki katı)
async function signPdf(bytes, { key, cert, chain, reason, location, name, visible }) {
  const lib = await PDFDocument.load(bytes, { updateMetadata: false });
  lib.registerFontkit(fontkit);
  const ctx = lib.context;
  const pages = lib.getPages();
  const now = new Date();
  const sigDict = ctx.obj({
    Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached',
    ByteRange: [0, 9999999999, 9999999999, 9999999999],
    Contents: PDFHexString.of('0'.repeat(SIG_LEN * 2)),
    Reason: PDFHexString.fromText(reason || ''), Location: PDFHexString.fromText(location || ''), Name: PDFHexString.fromText(name), M: PDFString.fromDate(now),
  });
  const sigRef = ctx.register(sigDict);
  const pi = visible ? visible.page : 0;
  const page = pages[pi];
  let rect = [0, 0, 0, 0];
  let ap = null;
  if (visible) {
    const cb = page.getCropBox(); const W = 200, H = 58, m = 24;
    const x = visible.pos.endsWith('r') ? cb.x + cb.width - W - m : cb.x + m;
    const y = visible.pos.startsWith('b') ? cb.y + m : cb.y + cb.height - H - m;
    rect = [x, y, x + W, y + H];
    const f = await lib.embedFont(fontBytes('LiberationSans-Regular'), { subset: true });
    const fb = await lib.embedFont(fontBytes('LiberationSans-Bold'), { subset: true });
    const lines = [[fb, 9, 'Dijital olarak imzalayan:'], [f, 9, name], [f, 8, now.toLocaleString('tr-TR')], [f, 8, reason || '']];
    let s = '0.12 0.3 0.6 RG 1 w 0.5 0.5 199 57 re S BT ';
    lines.forEach(([ff, sz, t], i) => { if (t) s += `/${ff === fb ? 'FB' : 'F'} ${sz} Tf 0.1 0.1 0.1 rg 1 0 0 1 6 ${46 - i * 12} Tm ${ff.encodeText(t).toString()} Tj `; });
    s += 'ET';
    ap = ctx.register(ctx.flateStream(s, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, W, H], Resources: ctx.obj({ Font: { F: f.ref, FB: fb.ref } }) }));
  }
  const widget = ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', Rect: rect, V: sigRef, T: PDFHexString.fromText('İmza' + Date.now()), F: 132, P: page.ref, ...(ap ? { AP: { N: ap } } : {}) });
  const wRef = ctx.register(widget);
  page.node.addAnnot(wRef);
  let acro = lib.catalog.lookup(PDFName.of('AcroForm'));
  if (!(acro instanceof PDFDict)) { acro = ctx.obj({ Fields: [] }); lib.catalog.set(PDFName.of('AcroForm'), ctx.register(acro)); }
  let fields = acro.lookup(PDFName.of('Fields'));
  if (!(fields instanceof PDFArray)) { fields = ctx.obj([]); acro.set(PDFName.of('Fields'), fields); }
  fields.push(wRef);
  acro.set(PDFName.of('SigFlags'), PDFNumber.of(3));
  const pdf = await lib.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  // yer tutucuları bul
  const txt = new TextDecoder('latin1').decode(pdf);
  const brIdx = txt.lastIndexOf('/ByteRange');
  const brStart = txt.indexOf('[', brIdx), brEnd = txt.indexOf(']', brStart);
  const cIdx = txt.indexOf('/Contents', brIdx - 4000 > 0 ? brIdx - 4000 : 0);
  let cStart = txt.indexOf('<', txt.indexOf('/Contents <' + '0'.repeat(16)) >= 0 ? txt.indexOf('/Contents <' + '0'.repeat(16)) : cIdx);
  const cEnd = txt.indexOf('>', cStart) + 1;
  if (brStart < 0 || cStart < 0 || cEnd - cStart !== SIG_LEN * 2 + 2) throw new Error('İmza yer tutucusu bulunamadı');
  const range = [0, cStart, cEnd, pdf.length - cEnd];
  let brStr = `[${range.join(' ')}]`;
  const space = brEnd - brStart + 1;
  if (brStr.length > space) throw new Error('ByteRange sığmadı');
  brStr = brStr + ' '.repeat(space - brStr.length);
  const out = pdf.slice();
  for (let i = 0; i < brStr.length; i++) out[brStart + i] = brStr.charCodeAt(i);
  // imzalanacak veri
  const data = new Uint8Array(range[1] + range[3]);
  data.set(out.subarray(0, range[1]), 0); data.set(out.subarray(range[2]), range[1]);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(forge.util.binary.raw.encode(data));
  p7.addCertificate(cert);
  for (const c of chain) p7.addCertificate(c);
  p7.addSigner({ key, certificate: cert, digestAlgorithm: forge.pki.oids.sha256, authenticatedAttributes: [{ type: forge.pki.oids.contentType, value: forge.pki.oids.data }, { type: forge.pki.oids.messageDigest }, { type: forge.pki.oids.signingTime, value: now }] });
  p7.sign({ detached: true });
  const asn = p7.toAsn1();
  // forge imzacının yayımcı adını yeniden kodlarken ASCII dışı karakterleri bozar: sertifikadaki özgün ASN.1 kullanılır
  try {
    const tbs = cert.tbsCertificate;
    const issuerRaw = tbs.value[tbs.value[0].tagClass === forge.asn1.Class.CONTEXT_SPECIFIC ? 3 : 2];
    const sd = asn.value[1].value[0];
    const sis = sd.value[sd.value.length - 1];
    for (const si of sis.value) si.value[1].value[0] = issuerRaw;
  } catch (e) { console.warn('yayımcı adı', e); }
  const der = forge.asn1.toDer(asn).getBytes();
  if (der.length > SIG_LEN) throw new Error('İmza çok büyük');
  let hex = ''; for (let i = 0; i < der.length; i++) hex += der.charCodeAt(i).toString(16).padStart(2, '0');
  hex = hex.padEnd(SIG_LEN * 2, '0');
  for (let i = 0; i < hex.length; i++) out[cStart + 1 + i] = hex.charCodeAt(i);
  return out;
}

// ---------------- doğrulama ----------------
export async function verifyAll(bytes) {
  const txt = new TextDecoder('latin1').decode(bytes);
  const res = [];
  const re = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g;
  let m;
  while ((m = re.exec(txt))) {
    const br = m.slice(1, 5).map(Number);
    const r = { byteRange: br, ok: false, covers: br[2] + br[3] === bytes.length };
    try {
      const hex = txt.slice(br[1] + 1, br[2] - 1).replace(/[^0-9a-f]/gi, '');
      let bin = ''; for (let i = 0; i + 1 < hex.length; i += 2) bin += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
      const asn = forge.asn1.fromDer(bin, { strict: false, parseAllBytes: false });
      const p7 = forge.pkcs7.messageFromAsn1(asn);
      const cert = p7.certificates[0];
      const signer = p7.rawCapture;
      r.name = cert ? u8((cert.subject.getField('CN') || {}).value) : '';
      r.issuer = cert ? u8((cert.issuer.getField('CN') || {}).value) : '';
      r.validFrom = cert && cert.validity.notBefore; r.validTo = cert && cert.validity.notAfter;
      const data = new Uint8Array(br[1] + br[3]); data.set(bytes.subarray(br[0], br[0] + br[1]), 0); data.set(bytes.subarray(br[2], br[2] + br[3]), br[1]);
      const digestOid = forge.asn1.derToOid(signer.digestAlgorithm);
      const algo = { [forge.pki.oids.sha256]: 'SHA-256', [forge.pki.oids.sha1]: 'SHA-1', [forge.pki.oids.sha384]: 'SHA-384', [forge.pki.oids.sha512]: 'SHA-512' }[digestOid] || 'SHA-256';
      const dig = new Uint8Array(await crypto.subtle.digest(algo, data));
      const digStr = String.fromCharCode(...dig);
      const attrs = signer.authenticatedAttributes;
      let md = null, time = null;
      if (attrs) for (const a of attrs) {
        const oid = forge.asn1.derToOid(a.value[0].value);
        if (oid === forge.pki.oids.messageDigest) md = a.value[1].value[0].value;
        if (oid === forge.pki.oids.signingTime) { try { time = forge.asn1.utcTimeToDate(a.value[1].value[0].value); } catch {} }
      }
      r.time = time;
      r.digestOk = md ? md === digStr : false;
      // imza değeri: doğrulanmış öznitelikler kümesi üzerinde
      if (cert && attrs) {
        const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attrs);
        const bytesToVerify = forge.asn1.toDer(set).getBytes();
        const mdAlg = forge.md[algo.replace('-', '').toLowerCase()] || forge.md.sha256;
        const mdx = mdAlg.create(); mdx.update(bytesToVerify);
        try { r.sigOk = cert.publicKey.verify(mdx.digest().bytes(), signer.signature); } catch { r.sigOk = false; }
      }
      r.ok = r.digestOk && r.sigOk;
    } catch (e) { r.error = e.message; }
    res.push(r);
  }
  return res;
}

export async function verifyDialog(app) {
  const { showLeft } = await import('../ui/panels.js');
  showLeft('signatures', null);
}

export async function renderPanel(app, body, d) {
  const res = await verifyAll(d.bytes);
  if (!res.length) { body.append(h('div', { class: 'empty' }, 'Bu belgede dijital imza yok.', h('br'), h('br'), h('button', { class: 'tb', onclick: () => digitalSignDialog(app) }, 'Sertifikayla imzala…'))); return; }
  if (d.dirty) body.append(h('div', { class: 'props' }, h('div', { class: 'hint' }, 'Belgede kaydedilmemiş değişiklik var; doğrulama son açılan/kaydedilen hâle göredir.')));
  res.forEach((r, i) => {
    const ok = r.ok && (r.covers || i < res.length - 1);
    const c = h('div', { class: 'comment' });
    c.innerHTML = `<div class="hd"><span style="color:${r.ok ? 'var(--ok)' : 'var(--danger)'};font-weight:700">${r.ok ? '✔' : '✖'}</span><b>${esc(r.name || 'Bilinmeyen imzalayan')}</b></div>
      <div class="tx">${r.ok ? 'İmza geçerli: belge imzadan sonra değiştirilmemiş.' : r.error ? 'İmza okunamadı: ' + esc(r.error) : 'İmza GEÇERSİZ: belge imzadan sonra değiştirilmiş ya da imza bozuk.'}</div>
      ${r.ok && !r.covers ? '<div class="quote">Bu imzadan sonra belgeye ekleme yapılmış (artımlı güncelleme).</div>' : ''}
      <div class="quote">Veren: ${esc(r.issuer || '-')} · ${r.time ? 'İmza zamanı: ' + esc(new Date(r.time).toLocaleString('tr-TR')) : ''}</div>
      <div class="quote">Sertifika güvenilirliği (kök sertifika zinciri) çevrimdışı doğrulanmadı.</div>`;
    void ok;
    body.append(c);
  });
}

void PDFContentStream; void PDFRef; void $; void nowIso; void contextMenu;
