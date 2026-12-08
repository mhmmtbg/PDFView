// Görsel ekleme, bağlantılar, ek dosyalar
import { h, dialog, toast, alertBox } from '../ui/dom.js';
import * as host from '../core/host.js';
import { uid } from '../core/doc.js';
import { nowIso, normRect } from '../annot/util.js';
import { decodeImage } from './convert.js';

export async function fileToDataUrl(bytes, name) {
  const ext = (name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'data:image/jpeg;base64,' + b64(bytes);
  if (ext === 'png') return 'data:image/png;base64,' + b64(bytes);
  const [im] = await decodeImage(bytes, name);
  return 'data:image/png;base64,' + b64(im.png || im.jpg);
}
export function b64(bytes) {
  let s = ''; const C = 0x8000;
  for (let i = 0; i < bytes.length; i += C) s += String.fromCharCode.apply(null, bytes.subarray(i, i + C));
  return btoa(s);
}
export async function imageSize(src) { const im = new Image(); im.src = src; await im.decode(); return { w: im.naturalWidth, h: im.naturalHeight }; }

// görsel boyutunu sayfaya uygun başlangıç boyutuna indir (pt)
function fitSize(w, hh, maxW = 300, maxH = 300) { const s = Math.min(1, maxW / w, maxH / hh, 0.75); return { w: w * s, h: hh * s }; }

export async function pickImage(app) {
  const f = await host.openFiles({ title: 'Görsel seç', accept: 'image', multi: false });
  if (!f[0]) return;
  const src = await fileToDataUrl(f[0].bytes, f[0].name);
  const sz = await imageSize(src);
  const s = fitSize(sz.w, sz.h);
  app.ix.startPlacing({ type: 'image', src, w: s.w, h: s.h });
}

export async function imageObjFromFile(app, file, p) {
  const src = await fileToDataUrl(new Uint8Array(await file.arrayBuffer()), file.name);
  const sz = await imageSize(src); const s = fitSize(sz.w, sz.h);
  const rot = app.view.pageView(p.index).viewport.rotation;
  const w = rot % 180 ? s.h : s.w, hh = rot % 180 ? s.w : s.h;
  const o = { id: uid(), type: 'image', page: p.index, rect: [p.x - w / 2, p.y - hh / 2, p.x + w / 2, p.y + hh / 2], rot, src, opacity: 1, author: app.author, date: nowIso() };
  app.doc.change('Görsel ekle', (m) => m.objs.push(o));
  app.doc.selection = new Set([o.id]); app.selectionChanged();
}

export async function replaceImage(app, o) {
  const f = await host.openFiles({ title: 'Yeni görsel', accept: 'image', multi: false });
  if (!f[0]) return;
  const src = await fileToDataUrl(f[0].bytes, f[0].name);
  app.updateObj(o.id, { src }, 'Görseli değiştir');
}

// ---- bağlantılar ----
export async function editLink(app, o) {
  const d = app.doc;
  const kind = h('select', {}, h('option', { value: 'url' }, 'Web adresi'), h('option', { value: 'page' }, 'Bu belgede sayfa'));
  kind.value = o.dest != null ? 'page' : 'url';
  const url = h('input', { type: 'text', value: o.url || 'https://', placeholder: 'https://…' });
  const page = h('input', { type: 'number', min: '1', max: String(d.pageCount), value: String((o.dest ?? app.view.page - 1) + 1) });
  const r1 = h('div', { class: 'row' }, h('label', {}, 'Adres'), url), r2 = h('div', { class: 'row' }, h('label', {}, 'Sayfa'), page);
  const sync = () => { r1.hidden = kind.value !== 'url'; r2.hidden = kind.value !== 'page'; };
  kind.onchange = sync; sync();
  const body = h('div', {}, h('div', { class: 'row' }, h('label', {}, 'Bağlantı türü'), kind), r1, r2);
  const r = await dialog({ title: 'Bağlantı', body, buttons: [{ label: 'Bağlantıyı sil', value: 'del' }, { label: 'Vazgeç', value: null }, { label: 'Tamam', primary: true, value: 'ok' }] });
  if (r === 'del') { d.change('Bağlantıyı sil', (m) => { m.objs = m.objs.filter((x) => x.id !== o.id); }); return; }
  if (r !== 'ok') { if (!o.url && o.dest == null) d.change('Bağlantıyı sil', (m) => { m.objs = m.objs.filter((x) => x.id !== o.id); }); return; }
  if (kind.value === 'url') app.updateObj(o.id, { url: url.value.trim(), dest: null }, 'Bağlantı');
  else app.updateObj(o.id, { url: '', dest: Math.max(0, Math.min(d.pageCount - 1, +page.value - 1)) }, 'Bağlantı');
}

export async function linkFromSelection(app, view) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) return;
  const text = sel.toString().trim();
  const rects = [];
  for (const cr of sel.getRangeAt(0).getClientRects()) {
    if (cr.width < 1) continue;
    const p = view.hitPage(cr.left + cr.width / 2, cr.top + cr.height / 2); if (!p) continue;
    const a = view.toPdf(p.index, cr.left, cr.top), b = view.toPdf(p.index, cr.right, cr.bottom);
    rects.push({ page: p.index, r: normRect([a.x, a.y, b.x, b.y]) });
  }
  if (!rects.length) return;
  const page = rects[0].page;
  const r = rects.filter((x) => x.page === page).reduce((u, x) => [Math.min(u[0], x.r[0]), Math.min(u[1], x.r[1]), Math.max(u[2], x.r[2]), Math.max(u[3], x.r[3])], rects[0].r);
  const o = { id: uid(), type: 'link', page, rect: r, url: /^(https?:\/\/|www\.)/i.test(text) ? (text.startsWith('www.') ? 'https://' + text : text) : '', dest: null, author: app.author, date: nowIso() };
  app.doc.change('Bağlantı ekle', (m) => m.objs.push(o));
  sel.removeAllRanges();
  await editLink(app, o);
}

// ---- ek dosya ----
export async function addAttachment(app) {
  const d = app.doc;
  const files = await host.openFiles({ title: 'Eklenecek dosya', accept: 'all' });
  if (!files.length) return;
  await d.mutate(files.length > 1 ? `${files.length} ek dosya ekle` : 'Ek dosya ekle', async (lib) => {
    for (const f of files) await lib.attach(f.bytes, f.name, { mimeType: mime(f.name), creationDate: new Date(), modificationDate: new Date() });
  });
  toast(`${files.length} dosya eklendi`, 'ok');
  const { showLeft } = await import('../ui/panels.js');
  showLeft('attachments', null);
}
function mime(n) {
  const e = (n.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
  return { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain', csv: 'text/csv', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', zip: 'application/zip', xml: 'application/xml', json: 'application/json' }[e] || 'application/octet-stream';
}
void alertBox;
