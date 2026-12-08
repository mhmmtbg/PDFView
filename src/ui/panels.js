// Sol panel (küçük resimler, yer imleri, ekler, katmanlar, arama, imzalar) ve sağ panel (yorumlar, özellikler,
// karartma listesi), yapışkan not açılır penceresi.
import { h, $, $$, btn, contextMenu, dialog, toast, prompt, store, esc, confirm, busy } from './dom.js';
import { ic } from './icons.js';
import * as host from '../core/host.js';
import { TYPES, fmtDate, nowIso, bbox, FONTS, normRect } from '../annot/util.js';
import * as pages from '../ops/pages.js';
import * as convert from '../ops/convert.js';
import * as sign from '../ops/sign.js';
import { PDFName, PDFDict, PDFArray, PDFRef, PDFHexString, PDFString, PDFNumber } from '../core/doc.js';
import { MODES } from './shell.js';

let app;
let leftKind = null, rightKind = null, leftTok = 0, rightTok = 0;

export function init(a) {
  app = a;
  $('#lpClose').innerHTML = ic('x', 14); $('#lpClose').onclick = () => hideLeft();
  $('#rpClose').innerHTML = ic('x', 14); $('#rpClose').onclick = () => hideRight();
  app.on('docChanged', () => { refreshLeft(); refreshRight(); });
  app.on('model', () => { if (rightKind) refreshRight(); if (leftKind === 'thumbs') thumbsMarkObjs(); });
  app.on('selection', () => { if (rightKind === 'props') refreshRight(); if (rightKind === 'comments') markSelectedComment(); });
  app.on('page', (what) => { if (what === 'page' && leftKind === 'thumbs') markCurrentThumb(true); });
  const saved = store.get('leftPanel', 'thumbs');
  if (saved) leftKind = saved;
}

// ---------------- sol panel ----------------
export function showLeft(kind, arg) {
  if (leftKind === kind && !$('#leftpanel').hidden && arg === undefined) { hideLeft(); return; }
  leftKind = kind; store.set('leftPanel', kind);
  $('#leftpanel').hidden = false; $('#lpSplit').hidden = false;
  $$('#leftrail .tb').forEach((b) => b.classList.toggle('on', b.dataset.panel === kind));
  refreshLeft(arg);
  window.dispatchEvent(new Event('resize'));
}
export function hideLeft() {
  $('#leftpanel').hidden = true; $('#lpSplit').hidden = true;
  $$('#leftrail .tb').forEach((b) => b.classList.remove('on'));
  store.set('leftPanel', null);
  window.dispatchEvent(new Event('resize'));
}
export function toggleLeft() { if ($('#leftpanel').hidden) showLeft(leftKind || 'thumbs'); else hideLeft(); }

let lastDocForLeft = null, lastPdfForLeft = null;
export function refreshLeft(arg) {
  if ($('#leftpanel').hidden) {
    if (leftKind && app.doc && store.get('leftPanel', 'thumbs')) { $('#leftpanel').hidden = false; $('#lpSplit').hidden = false; $$('#leftrail .tb').forEach((b) => b.classList.toggle('on', b.dataset.panel === leftKind)); }
    else return;
  }
  const body = $('#lpBody'), acts = $('#lpActions');
  const titles = { thumbs: 'Sayfalar', bookmarks: 'Yer imleri', attachments: 'Ekler', layers: 'Katmanlar', search: 'Arama', signatures: 'İmzalar' };
  $('#lpTitle').textContent = titles[leftKind] || '';
  acts.innerHTML = '';
  const d = app.doc;
  if (!d) { body.innerHTML = '<div class="empty">Açık belge yok</div>'; lastDocForLeft = null; return; }
  if (leftKind === 'thumbs' && lastDocForLeft === d && lastPdfForLeft === d.pdf && body.querySelector('.thumbs') && arg === undefined) { markCurrentThumb(); thumbsMarkObjs(); thumbActions(acts); return; }
  lastDocForLeft = d; lastPdfForLeft = d.pdf;
  body.innerHTML = '';
  // eşzamansız çizimler: yalnız en son istek sonucu panele yazılır
  const tok = ++leftTok;
  const B = h('div'), A = h('div', { class: 'lp-actions' });
  const commit = () => { if (tok !== leftTok) return; body.innerHTML = ''; body.append(...B.childNodes); acts.innerHTML = ''; acts.append(...A.childNodes); };
  if (leftKind === 'thumbs') { thumbActions(acts); renderThumbs(body, d); return; }
  let pr;
  if (leftKind === 'bookmarks') pr = renderBookmarks(B, A, d);
  else if (leftKind === 'attachments') pr = renderAttachments(B, A, d);
  else if (leftKind === 'layers') pr = renderLayers(B, d);
  else if (leftKind === 'search') { renderSearch(body, d, arg); return; }
  else if (leftKind === 'signatures') pr = sign.renderPanel(app, B, d);
  Promise.resolve(pr).then(commit, (e) => { console.error(e); commit(); });
}

// ---- küçük resimler ----
let thumbSel = new Set(), thumbAnchor = null, thumbObs = null;
function thumbActions(acts) {
  acts.append(
    btn('rotateCcw', 'Seçili sayfaları sola döndür', () => pages.rotatePages(app, selPages(), -90), { cls: 'sm' }),
    btn('rotateCw', 'Seçili sayfaları sağa döndür', () => pages.rotatePages(app, selPages(), 90), { cls: 'sm' }),
    btn('trash', 'Seçili sayfaları sil', () => pages.deletePages(app, selPages()), { cls: 'sm' }),
    btn('more', 'Diğer', (e) => { const r = e.currentTarget.getBoundingClientRect(); thumbMenu({ clientX: r.left, clientY: r.bottom, preventDefault() {}, stopPropagation() {} }); }, { cls: 'sm' }),
  );
}
function selPages() { return thumbSel.size ? [...thumbSel].sort((a, b) => a - b) : [app.view.page - 1]; }

function renderThumbs(body, d) {
  thumbSel = new Set(); thumbAnchor = null;
  const wrap = h('div', { class: 'thumbs' });
  body.append(wrap);
  if (thumbObs) thumbObs.disconnect();
  const pdf = d.pdf;
  thumbObs = new IntersectionObserver((ents) => {
    for (const en of ents) if (en.isIntersecting) { thumbObs.unobserve(en.target); drawThumb(pdf, en.target, +en.target.dataset.i); }
  }, { root: body, rootMargin: '300px' });
  const W = 120;
  for (let i = 0; i < d.pageCount; i++) {
    const t = h('div', { class: 'thumb', dataset: { i }, draggable: 'true', title: `Sayfa ${i + 1}` });
    const im = h('div', { class: 'img', style: { width: W + 'px', height: Math.round(W * 1.3) + 'px' } });
    t.append(im, h('div', { class: 'no' }, d.pageLabels && d.pageLabels[i] && d.pageLabels[i] !== String(i + 1) ? `${d.pageLabels[i]} (${i + 1})` : String(i + 1)));
    t.onclick = (e) => thumbClick(e, i);
    t.ondblclick = () => { app.view.page = i + 1; };
    t.oncontextmenu = (e) => { if (!thumbSel.has(i)) { thumbSel = new Set([i]); markSel(); } thumbMenu(e); };
    t.ondragstart = (e) => { if (!thumbSel.has(i)) { thumbSel = new Set([i]); markSel(); } e.dataTransfer.setData('text/pv-pages', JSON.stringify({ doc: d.id, pages: [...thumbSel] })); e.dataTransfer.effectAllowed = 'copyMove'; };
    t.ondragover = (e) => {
      const types = [...e.dataTransfer.types];
      if (!types.includes('text/pv-pages') && !types.includes('Files')) return;
      e.preventDefault(); e.stopPropagation();
      const r = t.getBoundingClientRect(); const after = e.clientX > r.left + r.width / 2;
      $$('.thumb.drop-before, .thumb.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
      t.classList.add(after ? 'drop-after' : 'drop-before');
    };
    t.ondragleave = () => t.classList.remove('drop-before', 'drop-after');
    t.ondrop = async (e) => {
      e.preventDefault(); e.stopPropagation();
      const after = t.classList.contains('drop-after');
      t.classList.remove('drop-before', 'drop-after');
      const at = i + (after ? 1 : 0);
      if (e.dataTransfer.files.length) { await pages.insertFiles(app, at, [...e.dataTransfer.files]); return; }
      const data = JSON.parse(e.dataTransfer.getData('text/pv-pages') || 'null');
      if (!data) return;
      if (data.doc === d.id) pages.movePagesTo(app, data.pages, at);
      else { const src = app.docs.find((x) => x.id === data.doc); if (src) pages.copyFromDoc(app, src, data.pages, at); }
    };
    wrap.append(t);
    thumbObs.observe(t);
  }
  markCurrentThumb(true);
  thumbsMarkObjs();
}

async function drawThumb(pdf, el, i) {
  try {
    if (app.doc && app.doc.pdf !== pdf) return;
    const page = await pdf.getPage(i + 1);
    const rot = app.view && app.view.viewer ? app.view.viewer.pagesRotation : 0;
    const vp0 = page.getViewport({ scale: 1, rotation: (page.rotate + rot) % 360 });
    const W = 120, s = W / vp0.width, dpr = Math.min(2, devicePixelRatio || 1);
    const vp = page.getViewport({ scale: s * dpr, rotation: (page.rotate + rot) % 360 });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    c.style.width = W + 'px'; c.style.height = Math.round(vp0.height * s) + 'px';
    await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp, annotationMode: 1 }).promise;
    const im = el.querySelector('.img');
    im.style.height = 'auto'; im.innerHTML = ''; im.append(c);
  } catch (e) { /* belge değişti */ }
}

function thumbClick(e, i) {
  if (e.shiftKey && thumbAnchor != null) { thumbSel = new Set(); const [a, b] = [Math.min(thumbAnchor, i), Math.max(thumbAnchor, i)]; for (let k = a; k <= b; k++) thumbSel.add(k); }
  else if (e.ctrlKey || e.metaKey) { thumbSel.has(i) ? thumbSel.delete(i) : thumbSel.add(i); thumbAnchor = i; }
  else { thumbSel = new Set([i]); thumbAnchor = i; app.view.page = i + 1; }
  markSel();
}
function markSel() { $$('#lpBody .thumb').forEach((t) => t.classList.toggle('selected', thumbSel.has(+t.dataset.i))); }
function markCurrentThumb(scroll) {
  if (!app.view) return;
  const cur = app.view.page - 1;
  $$('#lpBody .thumb').forEach((t) => {
    const on = +t.dataset.i === cur;
    t.classList.toggle('current', on);
    if (on && scroll) { const b = $('#lpBody'), r = t.getBoundingClientRect(), br = b.getBoundingClientRect(); if (r.top < br.top || r.bottom > br.bottom) t.scrollIntoView({ block: 'nearest' }); }
  });
}
function thumbsMarkObjs() {
  const d = app.doc; if (!d) return;
  const pagesWith = new Set(d.model.objs.map((o) => o.page));
  $$('#lpBody .thumb').forEach((t) => { const n = t.querySelector('.no'); if (n) n.style.fontWeight = pagesWith.has(+t.dataset.i) ? '700' : ''; });
}
function thumbMenu(e) {
  const ps = selPages();
  const one = ps.length === 1;
  contextMenu(e, [
    { label: one ? `Sayfa ${ps[0] + 1}` : `${ps.length} sayfa seçili`, disabled: true },
    '-',
    { label: 'Sağa döndür', icon: 'rotateCw', action: () => pages.rotatePages(app, ps, 90) },
    { label: 'Sola döndür', icon: 'rotateCcw', action: () => pages.rotatePages(app, ps, -90) },
    { label: '180° döndür', action: () => pages.rotatePages(app, ps, 180) },
    '-',
    { label: 'Önüne boş sayfa ekle', icon: 'filePlus', action: () => pages.insertBlank(app, ps[0]) },
    { label: 'Arkasına boş sayfa ekle', icon: 'filePlus', action: () => pages.insertBlank(app, ps[ps.length - 1] + 1) },
    { label: 'Dosyadan sayfa ekle…', icon: 'fileUp', action: () => pages.insertFromFile(app, ps[ps.length - 1] + 1) },
    { label: 'Çoğalt', icon: 'copy', action: () => pages.duplicatePages(app, ps) },
    { label: 'Değiştir (başka dosyadan)…', icon: 'replace', action: () => pages.replaceDialog(app, ps) },
    '-',
    { label: 'Ayıkla…', icon: 'fileOutput', action: () => pages.extractPages(app, ps) },
    { label: 'Görsel olarak kaydet…', icon: 'fileImage', action: () => convert.exportPagesImage(app, ps) },
    { label: 'Kırp…', icon: 'crop', action: () => pages.cropDialog(app, { pages: ps }) },
    { label: 'Başa taşı', action: () => pages.movePagesTo(app, ps, 0) },
    { label: 'Sona taşı', action: () => pages.movePagesTo(app, ps, app.doc.pageCount) },
    '-',
    { label: 'Tüm sayfaları seç', action: () => { thumbSel = new Set([...Array(app.doc.pageCount).keys()]); markSel(); } },
    { label: 'Tek sayfaları seç', action: () => { thumbSel = new Set([...Array(app.doc.pageCount).keys()].filter((k) => k % 2 === 0)); markSel(); } },
    { label: 'Çift sayfaları seç', action: () => { thumbSel = new Set([...Array(app.doc.pageCount).keys()].filter((k) => k % 2 === 1)); markSel(); } },
    { label: 'Sil', icon: 'trash', action: () => pages.deletePages(app, ps) },
  ]);
}

// ---- yer imleri ----
async function outlineTree(d) {
  const ol = await d.pdf.getOutline();
  const conv = async (items) => {
    const out = [];
    for (const it of items || []) {
      let page = null;
      try {
        let dest = it.dest;
        if (typeof dest === 'string') dest = await d.pdf.getDestination(dest);
        if (Array.isArray(dest) && dest[0]) page = typeof dest[0] === 'object' ? await d.pdf.getPageIndex(dest[0]) : dest[0];
      } catch {}
      out.push({ title: it.title, page, url: it.url || null, dest: it.dest, bold: it.bold, italic: it.italic, open: it.count > 0, children: await conv(it.items) });
    }
    return out;
  };
  return conv(ol);
}

async function renderBookmarks(body, acts, d) {
  const tree = await outlineTree(d);
  acts.append(btn('plus', 'Yer imi ekle (geçerli sayfa)', () => addBookmark(app), { cls: 'sm' }), btn('down', 'Tümünü genişlet', () => { $$('#lpBody .tree-children').forEach((c) => (c.hidden = false)); }, { cls: 'sm' }), btn('up', 'Tümünü daralt', () => { $$('#lpBody .tree-children').forEach((c) => (c.hidden = true)); }, { cls: 'sm' }));
  if (!tree.length) { body.append(h('div', { class: 'empty' }, 'Bu belgede yer imi yok.', h('br'), h('br'), h('button', { class: 'tb', onclick: () => addBookmark(app) }, 'Yer imi ekle'))); return; }
  const root = h('div', { class: 'tree' });
  const path = [];
  const build = (items, parent, prefix) => {
    items.forEach((it, i) => {
      const p = prefix.concat(i);
      const row = h('div', { class: 'tree-item', title: it.page != null ? `Sayfa ${it.page + 1}` : (it.url || '') });
      const tw = h('span', { class: 'tw' });
      const kids = h('div', { class: 'tree-children', hidden: !it.open });
      if (it.children.length) { tw.innerHTML = ic(it.open ? 'down' : 'right', 12); tw.onclick = (e) => { e.stopPropagation(); kids.hidden = !kids.hidden; tw.innerHTML = ic(kids.hidden ? 'right' : 'down', 12); }; }
      const t = h('span', { class: 't', style: { fontWeight: it.bold ? 700 : null, fontStyle: it.italic ? 'italic' : null } }, it.title);
      row.append(tw, t);
      row.onclick = () => { $$('#lpBody .tree-item.sel').forEach((x) => x.classList.remove('sel')); row.classList.add('sel'); if (it.dest) app.view.linkService.goToDestination(it.dest); else if (it.page != null) app.view.page = it.page + 1; else if (it.url) window.open(it.url); };
      row.oncontextmenu = (e) => contextMenu(e, [
        { label: 'Yeniden adlandır…', action: () => editOutline(d, tree, (tr) => { const node = nodeAt(tr, p); return prompt('Yer imini yeniden adlandır', 'Başlık', node.title).then((v) => { if (v == null) return false; node.title = v; }); }) },
        { label: 'Hedefi geçerli sayfa yap', action: () => editOutline(d, tree, (tr) => { const node = nodeAt(tr, p); node.page = app.view.page - 1; node.dest = null; node.url = null; }) },
        { label: 'Alt yer imi ekle', action: () => editOutline(d, tree, (tr) => prompt('Yeni yer imi', 'Başlık', 'Sayfa ' + app.view.page).then((v) => { if (v == null) return false; nodeAt(tr, p).children.push({ title: v, page: app.view.page - 1, children: [] }); nodeAt(tr, p).open = true; })) },
        { label: 'Yukarı taşı', disabled: i === 0, action: () => editOutline(d, tree, (tr) => { const arr = parentArr(tr, p); [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; }) },
        { label: 'Aşağı taşı', disabled: i === items.length - 1, action: () => editOutline(d, tree, (tr) => { const arr = parentArr(tr, p); [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; }) },
        { label: 'Kalın', checked: !!it.bold, action: () => editOutline(d, tree, (tr) => { nodeAt(tr, p).bold = !it.bold; }) },
        '-',
        { label: 'Sil', icon: 'trash', action: () => editOutline(d, tree, (tr) => { parentArr(tr, p).splice(i, 1); }) },
      ]);
      row.ondblclick = () => editOutline(d, tree, (tr) => prompt('Yer imini yeniden adlandır', 'Başlık', it.title).then((v) => { if (v == null) return false; nodeAt(tr, p).title = v; }));
      parent.append(row);
      if (it.children.length) { build(it.children, kids, p); parent.append(kids); }
    });
  };
  build(tree, root, path);
  body.append(root);
}
const nodeAt = (tr, p) => p.reduce((n, i, k) => (k === 0 ? tr[i] : n.children[i]), null);
const parentArr = (tr, p) => (p.length === 1 ? tr : nodeAt(tr, p.slice(0, -1)).children);

async function editOutline(d, tree, fn) {
  const tr = JSON.parse(JSON.stringify(tree));
  const r = await fn(tr);
  if (r === false) return;
  await writeOutline(d, tr);
}

export async function writeOutline(d, tree, label = 'Yer imlerini düzenle') {
  // varolan hedefleri sayfa indeksine çevrilmiş olarak yeniden yaz
  await d.mutate(label, async (lib) => {
    const ctx = lib.context;
    const pagesRefs = lib.getPages().map((p) => p.ref);
    const outRef = ctx.nextRef();
    const mk = (items, parentRef) => {
      const refs = items.map(() => ctx.nextRef());
      let total = 0;
      items.forEach((it, i) => {
        const dict = { Title: PDFHexString.fromText(it.title || ''), Parent: parentRef };
        if (i > 0) dict.Prev = refs[i - 1];
        if (i < items.length - 1) dict.Next = refs[i + 1];
        if (it.page != null && pagesRefs[it.page]) dict.Dest = [pagesRefs[Math.min(it.page, pagesRefs.length - 1)], PDFName.of('XYZ'), null, null, null];
        else if (it.url) dict.A = { S: 'URI', URI: PDFString.of(it.url) };
        if (it.bold || it.italic) dict.F = (it.italic ? 1 : 0) | (it.bold ? 2 : 0);
        if (it.children && it.children.length) {
          const sub = mk(it.children, refs[i]);
          dict.First = sub.refs[0]; dict.Last = sub.refs[sub.refs.length - 1];
          dict.Count = it.open ? sub.total : -sub.total;
          total += it.open ? sub.total : 0;
        }
        const o = ctx.obj(dict);
        if (dict.Dest) { const a = o.get(PDFName.of('Dest')); a.set(2, ctx.obj(null)); }
        ctx.assign(refs[i], o);
        total += 1;
      });
      return { refs, total };
    };
    if (!tree.length) { lib.catalog.delete(PDFName.of('Outlines')); return; }
    const top = mk(tree, outRef);
    ctx.assign(outRef, ctx.obj({ Type: 'Outlines', First: top.refs[0], Last: top.refs[top.refs.length - 1], Count: top.total }));
    lib.catalog.set(PDFName.of('Outlines'), outRef);
  });
  refreshLeft();
}

export async function addBookmark(a = app, pageIndex) {
  const d = a.doc; if (!d) return;
  const pi = pageIndex ?? a.view.page - 1;
  const sel = (window.getSelection() + '').trim();
  const v = await prompt('Yer imi ekle', 'Başlık', sel && sel.length < 120 ? sel : 'Sayfa ' + (pi + 1));
  if (v == null) return;
  const tree = await outlineTree(d);
  // sayfa sırasına göre doğru yere ekle (üst düzey)
  let at = tree.findIndex((x) => x.page != null && x.page > pi);
  if (at < 0) at = tree.length;
  tree.splice(at, 0, { title: v, page: pi, children: [] });
  await writeOutline(d, tree, 'Yer imi ekle');
  showLeft('bookmarks', null);
}

// ---- ekler ----
async function renderAttachments(body, acts, d) {
  acts.append(btn('plus', 'Ek dosya ekle', () => import('../ops/insert.js').then((m) => m.addAttachment(app)), { cls: 'sm' }));
  const att = (await d.pdf.getAttachments()) || {};
  const names = Object.keys(att);
  // dosya ekleri açıklamaları
  const annAtt = [];
  for (let i = 0; i < Math.min(d.pageCount, 500); i++) {
    const p = await d.pdf.getPage(i + 1);
    for (const a of await p.getAnnotations()) if (a.subtype === 'FileAttachment' && a.file) annAtt.push({ ...a.file, page: i });
  }
  if (!names.length && !annAtt.length) { body.append(h('div', { class: 'empty' }, 'Bu belgede ek dosya yok.')); return; }
  for (const k of names) body.append(attItem(d, att[k], k));
  for (const a of annAtt) body.append(attItem(d, a, null, a.page));
}
function attItem(d, a, key, page) {
  const it = h('div', { class: 'list-item', title: a.description || a.filename });
  it.innerHTML = ic('attach', 16) + `<div class="grow"><div>${esc(a.filename)}</div><div style="font-size:11px;color:var(--fg3)">${a.content ? (a.content.length / 1024).toFixed(1) + ' KB' : ''}${page != null ? ' · sayfa ' + (page + 1) : ''}</div></div>`;
  const save = () => host.saveAs(a.content, a.filename, 'application/octet-stream');
  const open = async () => { if (/\.pdf$/i.test(a.filename)) app.openBytes({ name: a.filename, bytes: a.content.slice() }); else save(); };
  it.ondblclick = open;
  it.oncontextmenu = (e) => contextMenu(e, [{ label: 'Aç', action: open }, { label: 'Farklı kaydet…', icon: 'save', action: save }, key ? { label: 'Sil', icon: 'trash', action: () => removeAttachment(d, key) } : null]);
  it.append(btn('save', 'Kaydet', save, { cls: 'sm' }));
  return it;
}
async function removeAttachment(d, key) {
  await d.mutate('Eki sil', async (lib) => {
    const names = lib.catalog.lookup(PDFName.of('Names'), PDFDict);
    const ef = names && names.lookup(PDFName.of('EmbeddedFiles'), PDFDict);
    const arr = ef && ef.lookup(PDFName.of('Names'), PDFArray);
    if (!arr) return;
    for (let i = 0; i < arr.size(); i += 2) {
      const nm = arr.lookup(i);
      if ((nm.decodeText ? nm.decodeText() : String(nm)) === key) { arr.remove(i); arr.remove(i); break; }
    }
  });
  refreshLeft();
}

// ---- katmanlar ----
async function renderLayers(body, d) {
  const cfg = await d.pdf.getOptionalContentConfig();
  const groups = cfg ? [...cfg] : [];
  if (!groups.length) { body.append(h('div', { class: 'empty' }, 'Bu belgede katman (isteğe bağlı içerik) yok.')); return; }
  for (const [id, g] of groups) {
    const cb = h('input', { type: 'checkbox', checked: g.visible });
    cb.onchange = () => {
      cfg.setVisibility(id, cb.checked);
      for (const v of app.viewsOf(d)) v.viewer.optionalContentConfigPromise = Promise.resolve(cfg);
    };
    body.append(h('label', { class: 'list-item' }, cb, ic('layers', 16), h('span', { class: 'grow' }, g.name || id)));
  }
}

// ---- arama (tüm sonuçlar) ----
const textCache = new WeakMap();
export async function pageTexts(d, prog) {
  if (textCache.has(d.pdf)) return textCache.get(d.pdf);
  const out = [];
  for (let i = 0; i < d.pageCount; i++) {
    const p = await d.pdf.getPage(i + 1);
    const tc = await p.getTextContent();
    let s = '';
    for (const it of tc.items) { s += it.str; if (it.hasEOL) s += '\n'; else if (it.str && !/\s$/.test(it.str)) s += ''; }
    out.push(s);
    if (prog) prog((i + 1) / d.pageCount);
  }
  textCache.set(d.pdf, out);
  return out;
}

function renderSearch(body, d, q0) {
  const q = h('input', { type: 'text', placeholder: 'Aranacak metin', value: q0 || '' });
  const cs = h('input', { type: 'checkbox' }), ww = h('input', { type: 'checkbox' });
  const res = h('div');
  const run = async () => {
    res.innerHTML = '';
    const term = q.value; if (!term) return;
    const texts = await busy('Aranıyor…', (p) => pageTexts(d, p));
    const esc2 = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(ww.checked ? `(?<![\\p{L}\\p{N}])${esc2}(?![\\p{L}\\p{N}])` : esc2, 'gu' + (cs.checked ? '' : 'i'));
    let n = 0;
    texts.forEach((t, i) => {
      for (const m of t.matchAll(re)) {
        n++;
        const a = Math.max(0, m.index - 30), b = Math.min(t.length, m.index + m[0].length + 30);
        const it = h('div', { class: 'list-item', style: { flexDirection: 'column', alignItems: 'flex-start', gap: '2px', cursor: 'default' } });
        it.innerHTML = `<div style="font-size:11px;color:var(--fg3)">Sayfa ${i + 1}</div><div style="white-space:normal">${esc(t.slice(a, m.index)).replace(/\n/g, ' ')}<b style="background:#ffeb3b;color:#000">${esc(m[0])}</b>${esc(t.slice(m.index + m[0].length, b)).replace(/\n/g, ' ')}</div>`;
        it.onclick = () => { app.view.page = i + 1; app.view.find(term, { caseSensitive: cs.checked, entireWord: ww.checked }); };
        res.append(it);
        if (n > 2000) return;
      }
    });
    res.prepend(h('div', { class: 'list-item', style: { color: 'var(--fg2)' } }, n ? `${n} sonuç` : 'Sonuç bulunamadı'));
  };
  q.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') run(); };
  body.append(h('div', { class: 'filters' }, q, btn('search', 'Ara', run)), h('div', { class: 'filters' }, h('label', { class: 'chk' }, cs, 'Büyük/küçük harf'), h('label', { class: 'chk' }, ww, 'Tam kelime')), res);
  setTimeout(() => q.focus(), 0);
  if (q0) run();
}

// ---------------- sağ panel ----------------
export function showRight(kind) {
  rightKind = kind;
  $('#rightpanel').hidden = false; $('#rpSplit').hidden = false;
  refreshRight();
  window.dispatchEvent(new Event('resize'));
}
export function hideRight() { $('#rightpanel').hidden = true; $('#rpSplit').hidden = true; rightKind = null; window.dispatchEvent(new Event('resize')); }
export function toggleRight() { if ($('#rightpanel').hidden) showRight(rightKind || 'comments'); else hideRight(); }

export function refreshRight() {
  if ($('#rightpanel').hidden) return;
  const body = $('#rpBody');
  const titles = { comments: 'Yorumlar', props: 'Özellikler', redact: 'Karartma işaretleri' };
  $('#rpTitle').textContent = titles[rightKind] || '';
  const keepScroll = body.scrollTop;
  body.innerHTML = '';
  if (!app.doc) { body.append(h('div', { class: 'empty' }, 'Açık belge yok')); return; }
  if (rightKind === 'comments') { const tok = ++rightTok; const B = h('div'); renderComments(B).then(() => { if (tok === rightTok) { body.innerHTML = ''; body.append(...B.childNodes); body.scrollTop = keepScroll; } }); return; }
  else if (rightKind === 'props') renderProps(body);
  else if (rightKind === 'redact') renderRedactList(body);
  body.scrollTop = keepScroll;
}

// ---- yorumlar ----
let cFilter = { q: '', type: '', author: '' };
let extCache = new WeakMap();
async function externalAnnots(d) {
  if (extCache.has(d.pdf)) return extCache.get(d.pdf);
  const out = [];
  const skip = new Set(['Link', 'Widget', 'Popup']);
  for (let i = 0; i < d.pageCount; i++) {
    const p = await d.pdf.getPage(i + 1);
    for (const a of await p.getAnnotations()) {
      if (skip.has(a.subtype) || a.inReplyTo) continue;
      out.push({ ext: true, id: a.id, page: i, subtype: a.subtype, contents: (a.contentsObj && a.contentsObj.str) || '', author: (a.titleObj && a.titleObj.str) || '', date: a.modificationDate || a.creationDate, rect: a.rect, color: a.color ? '#' + [...a.color].map((x) => x.toString(16).padStart(2, '0')).join('') : null });
    }
  }
  extCache.set(d.pdf, out);
  return out;
}
const EXT_LABEL = { Text: 'Not', Highlight: 'Vurgu', Underline: 'Altı çizili', StrikeOut: 'Üstü çizili', Squiggly: 'Dalgalı', FreeText: 'Metin yorumu', Ink: 'Kalem', Line: 'Çizgi', Square: 'Dikdörtgen', Circle: 'Elips', Polygon: 'Çokgen', PolyLine: 'Çoklu çizgi', Stamp: 'Damga', FileAttachment: 'Ek dosya', Caret: 'Ekleme işareti', Sound: 'Ses' };

async function renderComments(body) {
  const d = app.doc;
  const own = d.model.objs.filter((o) => TYPES[o.type].kind === 'annot' && o.type !== 'link');
  const ext = await externalAnnots(d).catch(() => []);
  if (app.doc !== d) return;
  const authors = [...new Set(own.map((o) => o.author).concat(ext.map((e) => e.author)).filter(Boolean))];
  const q = h('input', { type: 'text', placeholder: 'Yorumlarda ara', value: cFilter.q });
  q.oninput = () => { cFilter.q = q.value; renderList(); };
  q.onkeydown = (e) => e.stopPropagation();
  const ty = h('select', {}, h('option', { value: '' }, 'Tüm türler'), ...[...new Set(own.map((o) => TYPES[o.type].label).concat(ext.map((e) => EXT_LABEL[e.subtype] || e.subtype)))].map((t) => h('option', { value: t, selected: cFilter.type === t }, t)));
  ty.onchange = () => { cFilter.type = ty.value; renderList(); };
  const au = h('select', {}, h('option', { value: '' }, 'Tüm yazarlar'), ...authors.map((a) => h('option', { value: a, selected: cFilter.author === a }, a)));
  au.onchange = () => { cFilter.author = au.value; renderList(); };
  const tools = h('div', { class: 'filters' }, q);
  const tools2 = h('div', { class: 'filters' }, ty, au, btn('more', 'Diğer', (e) => contextMenu(e, [
    { label: 'Yorum özeti yazdır / kaydet (HTML)…', action: () => import('../ops/convert.js').then((m) => m.commentSummary(app)) },
    { label: 'Yorumları dışa aktar (XFDF)…', action: () => import('../ops/convert.js').then((m) => m.exportAs(app, 'xfdf')) },
    { label: 'Tüm PDFView yorumlarını sil', icon: 'trash', action: async () => { if (await confirm('Yorumları sil', 'Bu belgede PDFView ile eklenen tüm yorumlar silinsin mi?', 'Sil')) d.change('Tüm yorumları sil', (m) => { m.objs = m.objs.filter((o) => TYPES[o.type].kind !== 'annot'); }); } },
  ]), { cls: 'sm' }));
  const list = h('div');
  body.append(tools, tools2, list);
  const renderList = () => {
    list.innerHTML = '';
    const ql = cFilter.q.toLowerCase();
    const all = [...own.map((o) => ({ o })), ...ext.map((e) => ({ e }))].filter(({ o, e }) => {
      const lab = o ? TYPES[o.type].label : (EXT_LABEL[e.subtype] || e.subtype);
      const au2 = o ? o.author : e.author;
      const txt = ((o ? (o.contents || '') + ' ' + (o.text || '') + ' ' + (o.label || '') + (o.replies || []).map((r) => ' ' + r.text).join('') : e.contents) + ' ' + au2).toLowerCase();
      return (!cFilter.type || cFilter.type === lab) && (!cFilter.author || cFilter.author === au2) && (!ql || txt.includes(ql));
    }).sort((a, b) => (a.o || a.e).page - (b.o || b.e).page || (bbox2(b) - bbox2(a)));
    if (!all.length) { list.append(h('div', { class: 'empty' }, own.length + ext.length ? 'Filtreyle eşleşen yorum yok.' : 'Henüz yorum yok. Üstteki araçlarla vurgu, not, çizim ekleyin.')); return; }
    let lastPage = -1;
    for (const it of all) {
      const pg = (it.o || it.e).page;
      if (pg !== lastPage) { list.append(h('div', { class: 'mhead', style: { padding: '8px 10px 2px', fontSize: '11px', color: 'var(--fg3)' } }, `SAYFA ${pg + 1}`)); lastPage = pg; }
      list.append(it.o ? ownComment(it.o) : extComment(d, it.e));
    }
    markSelectedComment();
  };
  renderList();
}
function bbox2(x) { const o = x.o; if (o) { const b = bbox(o); return b[3]; } return x.e.rect ? x.e.rect[3] : 0; }

function ownComment(o) {
  const d = app.doc;
  const c = h('div', { class: 'comment', dataset: { id: o.id } });
  const hd = h('div', { class: 'hd' });
  hd.innerHTML = `<span class="swatch" style="background:${o.color || '#999'};width:10px;height:10px"></span><b>${esc(o.author || '')}</b><span>${esc(TYPES[o.type].label)}</span><span style="margin-left:auto">${esc(fmtDate(o.modified || o.date))}</span>`;
  c.append(hd);
  if (o.text && o.type !== 'freetext') c.append(h('div', { class: 'quote' }, '“' + o.text + '”'));
  if (o.type === 'freetext') c.append(h('div', { class: 'tx' }, o.text || ''));
  if (o.type === 'stamp') c.append(h('div', { class: 'quote' }, o.label));
  const tx = h('div', { class: 'tx' }, o.contents || '');
  if (o.contents) c.append(tx);
  for (const r of o.replies || []) {
    const rp = h('div', { class: 'reply' });
    rp.innerHTML = `<div class="hd"><b>${esc(r.author)}</b><span style="margin-left:auto">${esc(fmtDate(r.date))}</span></div><div class="tx">${esc(r.text)}</div>`;
    c.append(rp);
  }
  c.onclick = () => {
    d.selection.clear(); d.selection.add(o.id); app.selectionChanged();
    scrollToObj(o);
  };
  c.ondblclick = () => editComment(c, o);
  c.oncontextmenu = (e) => contextMenu(e, [
    { label: o.contents ? 'Yorumu düzenle' : 'Yorum yaz', icon: 'edit', action: () => editComment(c, o) },
    { label: 'Yanıtla', icon: 'comment', action: () => replyComment(c, o) },
    { label: 'Sil', icon: 'trash', action: () => { d.selection.clear(); d.change('Yorumu sil', (m) => { m.objs = m.objs.filter((x) => x.id !== o.id); }); } },
  ]);
  const act = h('div', { style: { display: 'flex', gap: '4px' } }, btn('', 'Yanıtla', (e) => { e.stopPropagation(); replyComment(c, o); }, { label: 'Yanıtla', cls: 'sm' }));
  c.append(act);
  return c;
}
function editComment(c, o) {
  const ta = h('textarea', {}); ta.value = o.contents || '';
  const ok = h('button', { class: 'tb primary sm' }, 'Kaydet');
  const box = h('div', {}, ta, h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '4px', marginTop: '4px' } }, h('button', { class: 'tb sm', onclick: () => box.remove() }, 'Vazgeç'), ok));
  ok.onclick = () => app.updateObj(o.id, { contents: ta.value }, 'Yorum');
  ta.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' && e.ctrlKey) ok.click(); };
  c.append(box); ta.focus();
}
function replyComment(c, o) {
  const ta = h('textarea', { placeholder: 'Yanıt yazın…' });
  const ok = h('button', { class: 'tb primary sm' }, 'Gönder');
  const box = h('div', { class: 'reply' }, ta, h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '4px', marginTop: '4px' } }, h('button', { class: 'tb sm', onclick: () => box.remove() }, 'Vazgeç'), ok));
  ok.onclick = () => { if (!ta.value.trim()) return; app.updateObj(o.id, { replies: [...(o.replies || []), { author: app.author, date: nowIso(), text: ta.value }] }, 'Yanıt'); };
  ta.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' && e.ctrlKey) ok.click(); };
  c.append(box); ta.focus();
}
function extComment(d, e) {
  const c = h('div', { class: 'comment' });
  c.innerHTML = `<div class="hd"><span class="swatch" style="background:${e.color || '#999'};width:10px;height:10px"></span><b>${esc(e.author)}</b><span>${esc(EXT_LABEL[e.subtype] || e.subtype)}</span><span style="margin-left:auto" title="Başka bir programla eklenmiş">🔒</span></div>${e.contents ? `<div class="tx">${esc(e.contents)}</div>` : ''}`;
  c.onclick = () => { app.view.page = e.page + 1; if (e.rect) scrollToRect(e.page, e.rect); };
  c.oncontextmenu = (ev) => contextMenu(ev, [
    { label: 'Sayfaya git', action: () => { app.view.page = e.page + 1; } },
    { label: 'Sil (dosyadan kaldır)', icon: 'trash', action: () => deleteExtAnnot(d, e) },
  ]);
  return c;
}
async function deleteExtAnnot(d, e) {
  const m = /^(\d+)R$/.exec(e.id || '');
  await d.mutate('Yorumu sil', async (lib) => {
    const page = lib.getPages()[e.page];
    const annots = page.node.Annots(); if (!annots) return;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const r = annots.get(i);
      if (r instanceof PDFRef && m && r.objectNumber === +m[1]) {
        annots.remove(i);
        // yanıtlarını ve açılır penceresini de kaldır
        for (let k = annots.size() - 1; k >= 0; k--) { const rr = annots.get(k); const dd = rr instanceof PDFRef ? lib.context.lookup(rr) : rr; if (dd instanceof PDFDict) { const irt = dd.get(PDFName.of('IRT')) || dd.get(PDFName.of('Parent')); if (irt instanceof PDFRef && irt.objectNumber === +m[1]) annots.remove(k); } }
      }
    }
  });
}

function markSelectedComment() {
  const d = app.doc; if (!d) return;
  $$('#rpBody .comment[data-id]').forEach((c) => {
    const on = d.selection.has(c.dataset.id);
    c.classList.toggle('sel', on);
    if (on) c.scrollIntoView({ block: 'nearest' });
  });
}

export function scrollToObj(o) {
  const b = bbox(o);
  scrollToRect(o.page, b);
}
function scrollToRect(page, r) {
  const v = app.view;
  const pv = v.pageView(page);
  if (!pv || !pv.div) { v.page = page + 1; return; }
  const [x, y] = pv.viewport.convertToViewportPoint(r[0], r[3]);
  const top = pv.div.offsetTop + y - v.scroller.clientHeight * 0.3;
  v.scroller.scrollTo({ top: Math.max(0, top), left: Math.max(0, pv.div.offsetLeft + x - 40) });
}

// ---- özellikler ----
function renderProps(body) {
  const sel = app.selectedObjs();
  const p = h('div', { class: 'props' });
  body.append(p);
  if (!sel.length) {
    p.append(h('div', { class: 'hint' }, 'Bir nesne seçin (seçim aracıyla tıklayın) ya da üst çubuktan bir araç seçin.'));
    p.append(h('h4', {}, 'Belge'));
    p.append(h('div', {}, `${app.doc.name}`), h('div', { class: 'hint' }, `${app.doc.pageCount} sayfa · ${app.doc.model.objs.length} düzenlenebilir nesne`));
    return;
  }
  if (sel.length > 1) {
    p.append(h('div', {}, `${sel.length} nesne seçili`));
    p.append(h('div', { class: 'row' }, h('button', { class: 'tb', onclick: () => app.deleteSelected() }, 'Seçilenleri sil')));
    p.append(alignTools(sel));
    return;
  }
  const o = sel[0];
  const T = TYPES[o.type];
  p.append(h('div', { style: { fontWeight: 600 } }, T.label), h('div', { class: 'hint' }, `Sayfa ${o.page + 1} · ${o.author || ''} · ${fmtDate(o.modified || o.date)}`));
  const set = (k, v, lbl) => app.updateObj(o.id, { [k]: v }, lbl || 'Özellik');
  const row = (label, el) => h('div', { class: 'row' }, h('label', {}, label), el);
  // konum ve boyut
  if (o.rect) {
    const r = normRect(o.rect);
    const nums = ['x', 'y', 'g', 'y2'].map(() => null);
    const mk = (val, fn) => { const i = h('input', { type: 'number', value: Math.round(val * 10) / 10, step: '1' }); i.onchange = () => fn(+i.value); i.onkeydown = (e) => e.stopPropagation(); return i; };
    p.append(h('h4', {}, 'Konum ve boyut (pt)'));
    p.append(row('Sol / alt', h('div', { style: { display: 'flex', gap: '4px', flex: 1 } }, mk(r[0], (v) => set('rect', [v, r[1], v + r[2] - r[0], r[3]], 'Konum')), mk(r[1], (v) => set('rect', [r[0], v, r[2], v + r[3] - r[1]], 'Konum')))));
    p.append(row('Gen. / yük.', h('div', { style: { display: 'flex', gap: '4px', flex: 1 } }, mk(r[2] - r[0], (v) => set('rect', [r[0], r[1], r[0] + v, r[3]], 'Boyut')), mk(r[3] - r[1], (v) => set('rect', [r[0], r[3] - v, r[2], r[3]], 'Boyut')))));
    void nums;
  }
  if (o.color !== undefined && !['image', 'signature', 'whiteout'].includes(o.type)) {
    const c = h('input', { type: 'color', value: o.color || '#000000' }); c.onchange = () => set('color', c.value, 'Renk');
    p.append(row('Renk', c));
  }
  if (['rect', 'ellipse', 'polygon', 'freetext', 'text', 'whiteout'].includes(o.type)) {
    const has = h('input', { type: 'checkbox', checked: !!o.fill });
    const c = h('input', { type: 'color', value: o.fill || '#ffffff' });
    has.onchange = () => set('fill', has.checked ? c.value : null, 'Dolgu'); c.onchange = () => set('fill', c.value, 'Dolgu');
    p.append(row('Dolgu', h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flex: 1 } }, has, c)));
  }
  if (o.opacity !== undefined && o.type !== 'note') {
    const r = h('input', { type: 'range', min: '0.1', max: '1', step: '0.05', value: o.opacity ?? 1 }); r.onchange = () => set('opacity', +r.value, 'Saydamlık');
    p.append(row('Saydamlık', r));
  }
  if (o.width !== undefined) {
    const w = h('input', { type: 'number', min: '0', max: '50', step: '0.5', value: o.width }); w.onchange = () => set('width', +w.value, 'Kalınlık'); w.onkeydown = (e) => e.stopPropagation();
    p.append(row('Çizgi kalınlığı', w));
  }
  if (['line', 'arrow', 'rect', 'ellipse'].includes(o.type)) {
    const dsh = h('input', { type: 'checkbox', checked: !!o.dash }); dsh.onchange = () => set('dash', dsh.checked, 'Kesikli');
    p.append(row('Kesikli çizgi', dsh));
  }
  if (['freetext', 'text', 'textedit'].includes(o.type)) {
    p.append(h('h4', {}, 'Metin'));
    const ta = h('textarea', {}); ta.value = o.text || ''; ta.onchange = () => set('text', ta.value, 'Metin'); ta.onkeydown = (e) => e.stopPropagation();
    p.append(row('İçerik', ta));
    const f = h('select', {}, ...Object.entries(FONTS).map(([k, v]) => h('option', { value: k, selected: o.font === k }, v.label))); f.onchange = () => set('font', f.value, 'Yazı tipi');
    p.append(row('Yazı tipi', f));
    const fs = h('input', { type: 'number', min: '4', max: '200', step: '0.5', value: o.fontSize || 12 }); fs.onchange = () => set('fontSize', +fs.value, 'Yazı boyutu'); fs.onkeydown = (e) => e.stopPropagation();
    p.append(row('Boyut', fs));
    const st = h('div', { style: { display: 'flex', gap: '8px' } },
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!o.bold, onchange: (e) => set('bold', e.target.checked, 'Kalın') }), 'Kalın'),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!o.italic, onchange: (e) => set('italic', e.target.checked, 'İtalik') }), 'İtalik'),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!o.underline, onchange: (e) => set('underline', e.target.checked, 'Altı çizili') }), 'Altı çizili'));
    p.append(row('Biçem', st));
    const al = h('select', {}, ...[['left', 'Sola'], ['center', 'Ortala'], ['right', 'Sağa']].map(([v, l]) => h('option', { value: v, selected: (o.align || 'left') === v }, l))); al.onchange = () => set('align', al.value, 'Hizalama');
    p.append(row('Hizalama', al));
    const lh = h('input', { type: 'number', min: '0.8', max: '3', step: '0.05', value: o.lineHeight || 1.18 }); lh.onchange = () => set('lineHeight', +lh.value, 'Satır aralığı'); lh.onkeydown = (e) => e.stopPropagation();
    p.append(row('Satır aralığı', lh));
    if (o.type === 'freetext') {
      const bw = h('input', { type: 'number', min: '0', max: '10', step: '0.5', value: o.borderWidth || 0 }); bw.onchange = () => set('borderWidth', +bw.value, 'Kenarlık'); bw.onkeydown = (e) => e.stopPropagation();
      p.append(row('Kenarlık', bw));
    }
    if (o.type === 'textedit') {
      const bg = h('input', { type: 'color', value: o.bg || '#ffffff' }); bg.onchange = () => set('bg', bg.value, 'Arka plan');
      p.append(row('Arka plan', bg));
    }
  }
  if (o.type === 'stamp') {
    const l = h('input', { type: 'text', value: o.label }); l.onchange = () => set('label', l.value, 'Damga'); l.onkeydown = (e) => e.stopPropagation();
    const s2 = h('input', { type: 'text', value: o.sub || '' }); s2.onchange = () => set('sub', s2.value, 'Damga'); s2.onkeydown = (e) => e.stopPropagation();
    p.append(row('Metin', l), row('Alt satır', s2));
  }
  if (o.type === 'link') {
    p.append(h('div', {}, o.url ? 'Web: ' + o.url : o.dest != null ? `Sayfa ${o.dest + 1}` : 'Hedef yok'), h('button', { class: 'tb', onclick: () => app.editLink(o) }, 'Bağlantıyı düzenle…'));
  }
  if (o.type === 'field') p.append(h('button', { class: 'tb', onclick: () => app.editField(o) }, 'Alan özellikleri…'));
  if (T.kind === 'annot' && o.type !== 'link') {
    p.append(h('h4', {}, 'Yorum'));
    const ta = h('textarea', { placeholder: 'Yorum metni' }); ta.value = o.contents || ''; ta.onchange = () => set('contents', ta.value, 'Yorum'); ta.onkeydown = (e) => e.stopPropagation();
    p.append(ta);
    const au = h('input', { type: 'text', value: o.author || '' }); au.onchange = () => set('author', au.value, 'Yazar'); au.onkeydown = (e) => e.stopPropagation();
    p.append(row('Yazar', au));
  }
  const lk = h('input', { type: 'checkbox', checked: !!o.locked }); lk.onchange = () => set('locked', lk.checked, 'Kilit');
  p.append(row('Kilitli', lk));
  p.append(h('div', { class: 'row' }, h('button', { class: 'tb', onclick: () => app.deleteSelected(), html: ic('trash', 16) }, 'Sil')));
}

function alignTools(sel) {
  const al = (fn, lbl) => app.doc.change(lbl, (m) => { const bbs = sel.map(bbox); const ref = fn(bbs); for (const [i, o] of sel.entries()) { const b = bbs[i]; const [dx, dy] = ref(b); const x = m.objs.find((q) => q.id === o.id); Object.assign(x, movedSync(x, dx, dy)); } });
  return h('div', { class: 'tb-group', style: { flexWrap: 'wrap' } },
    h('button', { class: 'tb', onclick: () => al((bs) => { const L = Math.min(...bs.map((b) => b[0])); return (b) => [L - b[0], 0]; }, 'Sola hizala') }, 'Sola hizala'),
    h('button', { class: 'tb', onclick: () => al((bs) => { const R = Math.max(...bs.map((b) => b[2])); return (b) => [R - b[2], 0]; }, 'Sağa hizala') }, 'Sağa hizala'),
    h('button', { class: 'tb', onclick: () => al((bs) => { const T = Math.max(...bs.map((b) => b[3])); return (b) => [0, T - b[3]]; }, 'Üste hizala') }, 'Üste hizala'),
    h('button', { class: 'tb', onclick: () => al((bs) => { const B = Math.min(...bs.map((b) => b[1])); return (b) => [0, B - b[1]]; }, 'Alta hizala') }, 'Alta hizala'));
}
import { moved as movedSync } from '../annot/util.js';

// ---- karartma listesi ----
function renderRedactList(body) {
  const d = app.doc;
  const marks = d.model.objs.filter((o) => o.type === 'redact');
  const p = h('div', { class: 'props' });
  p.append(h('div', { class: 'hint' }, 'İşaretlenen alanlar “Karartmayı uygula” ile kalıcı olarak silinir: o bölgedeki metin, görsel ve çizimler dosyadan çıkarılır, yerine siyah kutu konur. Bu işlem geri alınabilir ama kaydedildikten sonra geri getirilemez.'));
  p.append(h('div', {}, `${marks.length} işaret`));
  body.append(p);
  for (const o of marks) {
    const it = h('div', { class: 'list-item' });
    it.innerHTML = ic('redact', 16) + `<span class="grow">Sayfa ${o.page + 1}${o.text ? ' · “' + esc(o.text.slice(0, 40)) + '”' : ''}</span>`;
    it.onclick = () => { d.selection = new Set([o.id]); app.selectionChanged(); scrollToObj(o); };
    it.append(btn('x', 'İşareti kaldır', (e) => { e.stopPropagation(); d.change('İşareti kaldır', (m) => { m.objs = m.objs.filter((x) => x.id !== o.id); }); }, { cls: 'sm' }));
    body.append(it);
  }
  if (marks.length) body.append(h('div', { class: 'props' }, h('button', { class: 'tb primary', onclick: () => import('../ops/redact.js').then((m) => m.apply(app)) }, 'Karartmayı uygula')));
}

// ---------------- yapışkan not penceresi ----------------
export function openNote(a, v, o, isNew) {
  closeNotes();
  const pv = v.pageView(o.page); if (!pv || !pv.div) return;
  const b = bbox(o);
  const [x, y] = pv.viewport.convertToViewportPoint(b[2], b[3]);
  const [x2] = pv.viewport.convertToViewportPoint(b[0], b[1]);
  const pop = h('div', { class: 'note-pop' });
  const left = Math.min(Math.max(x, x2) + 8, pv.div.clientWidth - 250);
  Object.assign(pop.style, { left: Math.max(4, left) + 'px', top: Math.max(4, y) + 'px' });
  const hd = h('div', { class: 'nh' }, h('span', {}, `${o.author || ''} · ${fmtDate(o.modified || o.date)}`));
  const x0 = h('button', { class: 'tb sm', title: 'Kapat', html: ic('x', 12) });
  hd.append(x0);
  const ta = h('textarea', { placeholder: 'Yorum yazın…' }); ta.value = o.contents || '';
  pop.append(hd, ta);
  if (o.replies && o.replies.length) for (const r of o.replies) pop.append(h('div', { style: { padding: '4px 8px', borderTop: '1px solid #e8dc8f', fontSize: '12px' } }, h('b', {}, r.author + ': '), r.text));
  pv.div.append(pop);
  let done = false;
  const close = () => {
    if (done) return; done = true;
    const val = ta.value;
    pop.remove();
    if (val !== (o.contents || '')) a.updateObj(o.id, { contents: val }, 'Yorum');
  };
  x0.onclick = close;
  ta.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) close(); };
  ta.onblur = () => setTimeout(() => { if (!pop.contains(document.activeElement)) close(); }, 100);
  pop.onpointerdown = (e) => e.stopPropagation();
  // sürükle
  hd.onpointerdown = (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, l0 = pop.offsetLeft, t0 = pop.offsetTop;
    const mv = (ev) => { pop.style.left = l0 + ev.clientX - sx + 'px'; pop.style.top = t0 + ev.clientY - sy + 'px'; };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  setTimeout(() => ta.focus(), 0);
  openNoteClose = close;
}
let openNoteClose = null;
function closeNotes() { if (openNoteClose) { openNoteClose(); openNoteClose = null; } }

export { MODES, PDFNumber };
