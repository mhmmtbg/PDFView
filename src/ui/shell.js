// Arayüz kabuğu: menüler, araç çubukları, sağ/sol raylar, paneller, durum çubuğu, giriş ekranı, bul çubuğu, kısayollar
import { h, $, $$, btn, dropdown, contextMenu, dialog, toast, store, splitter, closeMenus, alertBox, prompt, busy, esc } from './dom.js';
import { ic } from './icons.js';
import * as host from '../core/host.js';
import { ScrollMode, SpreadMode } from './docview.js';
import { MARKUP } from '../annot/tools.js';
import { TYPES, PALETTE, FONTS } from '../annot/util.js';
import { STAMPS } from '../annot/layer.js';
import * as panels from './panels.js';
import * as pages from '../ops/pages.js';
import * as design from '../ops/design.js';
import * as security from '../ops/security.js';
import * as convert from '../ops/convert.js';
import * as insert from '../ops/insert.js';
import * as sign from '../ops/sign.js';
import * as printer from '../ops/print.js';
import * as redact from '../ops/redact.js';
import * as forms from '../ops/forms.js';
import * as compress from '../ops/compress.js';
import * as ocr from '../ops/ocr.js';
import * as edittext from '../ops/edittext.js';
import * as info from '../ops/info.js';

let app;
const need = () => { if (!app.doc) { toast('Önce bir PDF açın'); return false; } return true; };
const withDoc = (fn) => () => { if (need()) return fn(); };

// ---- sağ raydaki araç kümeleri (Acrobat'taki "Araçlar") ----
export const MODES = {
  comment: { label: 'Yorum', icon: 'comment', tools: ['highlight', 'underline', 'strike', 'squiggly', '|', 'note', 'freetext', '|', 'ink', 'line', 'arrow', 'rect', 'ellipse', 'polygon', '|', 'stamp'], panel: 'comments' },
  edit: { label: 'PDF düzenle', icon: 'edit', tools: ['edittext', 'text', 'image', 'link', 'whiteout'], panel: 'props', extra: 'edit' },
  organize: { label: 'Sayfaları düzenle', icon: 'pages', organize: true },
  fill: { label: 'Doldur ve imzala', icon: 'fill', tools: ['text', 'check', 'cross', 'dot', 'date', '|', 'sign', 'initials'], panel: 'props' },
  forms: { label: 'Form hazırla', icon: 'forms', tools: ['f:text', 'f:checkbox', 'f:radio', 'f:combo', 'f:list', 'f:date', 'f:signature', 'f:button'], panel: 'props', extra: 'forms' },
  protect: { label: 'Koru', icon: 'lock', extra: 'protect' },
  redact: { label: 'Karart', icon: 'redact', tools: ['redact'], extra: 'redact', panel: 'redact' },
  export: { label: 'Dışa aktar', icon: 'export', action: () => convert.exportDialog(app) },
  combine: { label: 'Birleştir', icon: 'combine', action: () => pages.mergeDialog(app), noDoc: true },
  compress: { label: 'Sıkıştır', icon: 'compress', action: () => compress.dialog(app) },
  ocr: { label: 'Metin tanıma', icon: 'ocr', action: () => ocr.dialog(app) },
  more: { label: 'Diğer', icon: 'more', menu: () => moreMenu() },
};

const TOOL_DEF = {
  select: { icon: 'select', label: 'Seç', kb: 'V' }, hand: { icon: 'hand', label: 'El aracı', kb: 'H' },
  highlight: { icon: 'highlight', label: 'Vurgula', kb: 'U' }, underline: { icon: 'underline', label: 'Altını çiz' }, strike: { icon: 'strike', label: 'Üstünü çiz' },
  squiggly: { icon: 'squiggly', label: 'Dalgalı altı çizili' }, note: { icon: 'note', label: 'Yapışkan not', kb: 'S' },
  freetext: { icon: 'text', label: 'Metin yorumu (kutu)' }, ink: { icon: 'pen', label: 'Kalem (serbest çizim)', kb: 'P' },
  line: { icon: 'line', label: 'Çizgi' }, arrow: { icon: 'arrow', label: 'Ok' }, rect: { icon: 'rect', label: 'Dikdörtgen' },
  ellipse: { icon: 'ellipse', label: 'Elips' }, polygon: { icon: 'polygon', label: 'Çokgen (çift tık: bitir)' }, stamp: { icon: 'stamp', label: 'Damga' },
  edittext: { icon: 'edit', label: 'Metni düzenle' }, text: { icon: 'text', label: 'Metin ekle', kb: 'T' }, image: { icon: 'image', label: 'Görsel ekle' },
  link: { icon: 'link', label: 'Bağlantı' }, whiteout: { icon: 'whiteout', label: 'Beyaz örtü (alanı kapat)' }, redact: { icon: 'redact', label: 'Karartma için işaretle' },
  check: { icon: 'check', label: 'Onay işareti ✓' }, cross: { icon: 'x', label: 'Çarpı ✗' }, dot: { icon: 'radio', label: 'Nokta ●' }, date: { icon: 'date', label: 'Tarih' },
  sign: { icon: 'sign', label: 'İmzala' }, initials: { icon: 'penTool', label: 'Baş harfler' },
  'f:text': { icon: 'field', label: 'Metin alanı' }, 'f:checkbox': { icon: 'checkbox', label: 'Onay kutusu' }, 'f:radio': { icon: 'radio', label: 'Seçenek düğmesi' },
  'f:combo': { icon: 'combo', label: 'Açılır liste' }, 'f:list': { icon: 'scroll', label: 'Liste kutusu' }, 'f:date': { icon: 'date', label: 'Tarih alanı' },
  'f:signature': { icon: 'sign', label: 'İmza alanı' }, 'f:button': { icon: 'rect', label: 'Düğme' },
};

export function init(a) {
  app = a;
  buildMenus();
  buildToolbar();
  buildRails();
  buildStatus();
  buildHome();
  buildFind();
  panels.init(app);
  initKeys();
  initTheme();
  splitter($('#lpSplit'), $('#leftpanel'), 'left', 'lp');
  splitter($('#rpSplit'), $('#rightpanel'), 'right', 'rp');
  app.on('docChanged', () => { updateToolbar(); updateStatus(); buildHome(); renderSubbar(); });
  app.on('tool', () => { updateToolbar(); renderSubbar(); });
  app.on('selection', () => { updateToolbar(); updateStatus(); if (app.mode && MODES[app.mode] && MODES[app.mode].tools) refreshToolOptions(); });
  app.on('model', () => { updateStatus(); updateToolbar(); });
  app.on('page', (what) => { if (what === 'page' || what === 'scale' || what === 'init' || what === 'rotation') { updateStatus(); updateToolbar(); } });
  app.initDrop($('#home'));
  app.textDialog = (o) => textDialog(o);
  app.editLink = (o) => insert.editLink(app, o);
  app.editField = (o) => forms.editField(app, o);
  app.openNote = (v, o, isNew) => panels.openNote(app, v, o, isNew);
  app.objContextMenu = objContextMenu;
  app.textContextMenu = textContextMenu;
  app.pageContextMenu = pageContextMenu;
  app.onCropDrawn = (page, rect) => pages.cropDialog(app, { page, rect });
  app.setMode = setMode;
  app.redactCountChanged = () => panels.refreshRight();
  app.activate(null);
}

// ---------------- menüler ----------------
function menuDefs() {
  const d = app.doc, v = app.view;
  const zoom = (x) => () => v && v.setScale(x);
  return [
    ['Dosya', [
      { label: 'Aç…', icon: 'open', kb: 'Ctrl+O', action: () => app.openDialog() },
      { label: 'Son açılanlar', disabled: !app.recent.length, sub: () => app.recent.slice(0, 12).map((r) => ({ label: r.name + '  —  ' + r.path, action: () => app.openPath(r.path) })).concat(['-', { label: 'Listeyi temizle', action: () => { app.recent = []; store.set('recent', []); buildHome(); } }]) },
      { label: 'Oluştur', icon: 'filePlus', sub: [
        { label: 'Boş PDF', icon: 'file', kb: 'Ctrl+N', action: () => app.newBlank() },
        { label: 'Görsellerden PDF…', icon: 'fileImage', action: () => convert.imagesToPdfDialog(app) },
        { label: 'Dosyaları tek PDF\'te birleştir…', icon: 'combine', action: () => pages.mergeDialog(app) },
        { label: 'Office belgesinden PDF… (Word, Excel, PowerPoint)', icon: 'fileType', action: () => convert.officeToPdf(app) },
        { label: 'Metin dosyasından PDF…', icon: 'fileType', action: () => convert.textToPdfDialog(app) },
        { label: 'Panodaki görselden PDF', icon: 'paste', action: () => convert.clipboardToPdf(app) },
      ] },
      '-',
      { label: 'Kaydet', icon: 'save', kb: 'Ctrl+S', disabled: !d, action: () => app.save() },
      { label: 'Farklı kaydet…', kb: 'Ctrl+Shift+S', disabled: !d, action: () => app.save(d, { as: true }) },
      { label: 'Kopya olarak kaydet…', disabled: !d, action: () => app.save(d, { copy: true }) },
      { label: 'Düzleştirerek kaydet… (yorumlar sayfaya işlenir)', disabled: !d, action: () => app.save(d, { flatten: true }) },
      { label: 'Dışa aktar', icon: 'export', disabled: !d, sub: [
        { label: 'Word belgesi (.docx)…', icon: 'fileType', action: () => convert.exportAs(app, 'docx') },
        { label: 'Excel çalışma kitabı (.xlsx)…', icon: 'fileSheet', action: () => convert.exportAs(app, 'xlsx') },
        { label: 'PowerPoint sunusu (.pptx)…', icon: 'filePpt', action: () => convert.exportAs(app, 'pptx') },
        { label: 'Görsel (PNG / JPEG / TIFF)…', icon: 'fileImage', action: () => convert.exportAs(app, 'image') },
        { label: 'Düz metin (.txt)…', icon: 'file', action: () => convert.exportAs(app, 'txt') },
        { label: 'HTML sayfası…', icon: 'file', action: () => convert.exportAs(app, 'html') },
        { label: 'PDF/A (arşiv)…', icon: 'fileCheck', action: () => convert.exportAs(app, 'pdfa') },
        '-', { label: 'Yorumları dışa aktar (XFDF)…', action: () => convert.exportAs(app, 'xfdf') },
      ] },
      '-',
      { label: 'Yazdır…', icon: 'print', kb: 'Ctrl+P', disabled: !d, action: () => printer.printDialog(app) },
      { label: 'Belge özellikleri…', icon: 'info', kb: 'Ctrl+D', disabled: !d, action: () => info.propertiesDialog(app) },
      { label: 'Klasörde göster', disabled: !d || !d.path || !host.native, action: () => host.showInFolder(d.path) },
      '-',
      { label: 'Kapat', kb: 'Ctrl+W', disabled: !d, action: () => app.closeDoc(d) },
      { label: 'Tümünü kapat', disabled: !app.docs.length, action: () => app.closeAll() },
    ]],
    ['Düzenle', [
      { label: 'Geri al' + (d && d.history.length ? ': ' + d.history[d.history.length - 1].label : ''), icon: 'undo', kb: 'Ctrl+Z', disabled: !d || !d.history.length, action: () => app.undo() },
      { label: 'Yinele' + (d && d.future.length ? ': ' + d.future[d.future.length - 1].label : ''), icon: 'redo', kb: 'Ctrl+Y', disabled: !d || !d.future.length, action: () => app.redo() },
      '-',
      { label: 'Kes', kb: 'Ctrl+X', disabled: !d || !d.selection.size, action: () => app.copySelected(true) },
      { label: 'Kopyala', icon: 'copy', kb: 'Ctrl+C', disabled: !d, action: () => copyAny() },
      { label: 'Yapıştır', icon: 'paste', kb: 'Ctrl+V', disabled: !d || !app.clipboard, action: () => app.paste() },
      { label: 'Sil', icon: 'trash', kb: 'Del', disabled: !d || !d.selection.size, action: () => app.deleteSelected() },
      { label: 'Tümünü seç', kb: 'Ctrl+A', disabled: !d, action: () => selectAll() },
      '-',
      { label: 'Bul…', icon: 'search', kb: 'Ctrl+F', disabled: !d, action: () => openFind() },
      { label: 'Gelişmiş arama (tüm sayfalar, liste)…', icon: 'findFile', kb: 'Ctrl+Shift+F', disabled: !d, action: () => panels.showLeft('search') },
      '-',
      { label: 'Tercihler…', icon: 'settings', kb: 'Ctrl+K', action: () => prefsDialog() },
    ]],
    ['Görünüm', [
      { label: 'Yakınlaştır', icon: 'zoomIn', kb: 'Ctrl++', disabled: !v, action: () => v.zoomBy(1.2) },
      { label: 'Uzaklaştır', icon: 'zoomOut', kb: 'Ctrl+-', disabled: !v, action: () => v.zoomBy(1 / 1.2) },
      { label: 'Gerçek boyut (%100)', kb: 'Ctrl+1', disabled: !v, action: zoom(1) },
      { label: 'Sayfaya sığdır', kb: 'Ctrl+0', disabled: !v, action: zoom('page-fit') },
      { label: 'Genişliğe sığdır', kb: 'Ctrl+2', disabled: !v, action: zoom('page-width') },
      { label: 'Yüksekliğe sığdır', disabled: !v, action: zoom('page-height') },
      '-',
      { label: 'Görünümü döndür (saat yönü)', icon: 'rotateCw', kb: 'Ctrl+Shift++', disabled: !v, action: () => v.rotate(90) },
      { label: 'Görünümü döndür (saat yönü tersi)', icon: 'rotateCcw', kb: 'Ctrl+Shift+-', disabled: !v, action: () => v.rotate(-90) },
      { label: 'Sayfa görünümü', disabled: !v, sub: () => [
        { label: 'Tek sayfa', checked: v.viewer.scrollMode === ScrollMode.PAGE && v.viewer.spreadMode === SpreadMode.NONE, action: () => { v.viewer.scrollMode = ScrollMode.PAGE; v.viewer.spreadMode = SpreadMode.NONE; } },
        { label: 'Sürekli kaydırma', checked: v.viewer.scrollMode === ScrollMode.VERTICAL && v.viewer.spreadMode === SpreadMode.NONE, action: () => { v.viewer.scrollMode = ScrollMode.VERTICAL; v.viewer.spreadMode = SpreadMode.NONE; } },
        { label: 'İki sayfa', checked: v.viewer.scrollMode === ScrollMode.PAGE && v.viewer.spreadMode !== SpreadMode.NONE, action: () => { v.viewer.scrollMode = ScrollMode.PAGE; v.viewer.spreadMode = SpreadMode.ODD; } },
        { label: 'İki sayfa, sürekli', checked: v.viewer.scrollMode === ScrollMode.VERTICAL && v.viewer.spreadMode === SpreadMode.ODD, action: () => { v.viewer.scrollMode = ScrollMode.VERTICAL; v.viewer.spreadMode = SpreadMode.ODD; } },
        { label: 'Kitap görünümü (kapak ayrı)', checked: v.viewer.spreadMode === SpreadMode.EVEN, action: () => { v.viewer.scrollMode = ScrollMode.VERTICAL; v.viewer.spreadMode = SpreadMode.EVEN; } },
        '-',
        { label: 'Yatay kaydırma', checked: v.viewer.scrollMode === ScrollMode.HORIZONTAL, action: () => { v.viewer.spreadMode = SpreadMode.NONE; v.viewer.scrollMode = ScrollMode.HORIZONTAL; } },
        { label: 'Sarmalı (yan yana dizilmiş)', checked: v.viewer.scrollMode === ScrollMode.WRAPPED, action: () => { v.viewer.scrollMode = ScrollMode.WRAPPED; } },
      ] },
      { label: 'Git', disabled: !v, sub: [
        { label: 'İlk sayfa', icon: 'first', kb: 'Home', action: () => { v.page = 1; } },
        { label: 'Önceki sayfa', icon: 'left', kb: 'Sol ok', action: () => { v.page = v.page - 1; } },
        { label: 'Sonraki sayfa', icon: 'right', kb: 'Sağ ok', action: () => { v.page = v.page + 1; } },
        { label: 'Son sayfa', icon: 'last', kb: 'End', action: () => { v.page = app.doc.pageCount; } },
        { label: 'Sayfaya git…', kb: 'Ctrl+G', action: () => goToPage() },
      ] },
      '-',
      { label: 'Sol panel', icon: 'panelLeft', kb: 'F4', checked: !$('#leftpanel').hidden, action: () => panels.toggleLeft() },
      { label: 'Sağ panel', icon: 'panelRight', checked: !$('#rightpanel').hidden, action: () => panels.toggleRight() },
      { label: 'Araçlar rayı', checked: !$('#rightrail').hidden, action: () => { $('#rightrail').hidden = !$('#rightrail').hidden; store.set('rail', !$('#rightrail').hidden); } },
      { label: 'Yorumları gizle', checked: !!app.hideAnnots, disabled: !d, action: () => { app.hideAnnots = !app.hideAnnots; app.redrawAll(d); } },
      { label: 'Form alanlarını vurgula', checked: !!document.body.classList.contains('hl-forms'), action: () => document.body.classList.toggle('hl-forms') },
      '-',
      { label: 'Tam ekran', icon: 'maximize', kb: 'F11', action: () => toggleFull() },
      { label: 'Okuma modu (panelleri gizle)', kb: 'Ctrl+H', action: () => readingMode() },
      { label: 'Tema', sub: [
        { label: 'Aydınlık', checked: document.documentElement.dataset.theme === 'light', action: () => setTheme('light') },
        { label: 'Karanlık', checked: document.documentElement.dataset.theme === 'dark', action: () => setTheme('dark') },
        { label: 'Sayfaları da karart (gece okuma)', checked: !!document.body.classList.contains('invert-pages'), action: () => document.body.classList.toggle('invert-pages') },
      ] },
    ]],
    ['Araçlar', [
      { head: 'Yorum ve düzenleme' },
      ...['comment', 'edit', 'organize', 'fill', 'forms', 'protect', 'redact'].map((k) => ({ label: MODES[k].label, icon: MODES[k].icon, disabled: !d, action: () => setMode(k) })),
      '-', { head: 'Belge' },
      { label: 'Birleştir…', icon: 'combine', action: () => pages.mergeDialog(app) },
      { label: 'Böl…', icon: 'split', disabled: !d, action: () => pages.splitDialog(app) },
      { label: 'Sayfaları ayıkla…', icon: 'fileOutput', disabled: !d, action: () => pages.extractDialog(app) },
      { label: 'Sayfa ekle', icon: 'filePlus', disabled: !d, sub: [
        { label: 'Boş sayfa…', action: () => pages.insertBlankDialog(app) },
        { label: 'Dosyadan…', action: () => pages.insertFromFile(app) },
        { label: 'Panodan (görsel)', action: () => pages.insertClipboard(app) },
      ] },
      { label: 'Sayfaları değiştir (başka dosyadan)…', icon: 'replace', disabled: !d, action: () => pages.replaceDialog(app) },
      { label: 'Sayfaları döndür…', icon: 'rotateCw', disabled: !d, action: () => pages.rotateDialog(app) },
      { label: 'Sayfaları kırp…', icon: 'crop', disabled: !d, action: () => pages.cropDialog(app) },
      { label: 'Sayfa boyutunu değiştir / ölçekle…', icon: 'gridLarge', disabled: !d, action: () => pages.resizeDialog(app) },
      '-', { head: 'Tasarım' },
      { label: 'Filigran…', icon: 'watermark', disabled: !d, action: () => design.watermarkDialog(app) },
      { label: 'Üstbilgi ve altbilgi…', icon: 'header', disabled: !d, action: () => design.headerFooterDialog(app) },
      { label: 'Sayfa numarası ekle…', icon: 'hash', disabled: !d, action: () => design.headerFooterDialog(app, { preset: 'pageno' }) },
      { label: 'Bates numaralandırma…', icon: 'hash', disabled: !d, action: () => design.headerFooterDialog(app, { preset: 'bates' }) },
      { label: 'Arka plan…', icon: 'background', disabled: !d, action: () => design.backgroundDialog(app) },
      { label: 'Tasarım öğelerini kaldır…', disabled: !d, action: () => design.removeDialog(app) },
      '-', { head: 'Güvenlik ve çıktı' },
      { label: 'Parola ile şifrele…', icon: 'lock', disabled: !d, action: () => security.encryptDialog(app) },
      { label: 'Güvenliği kaldır', icon: 'unlock', disabled: !d, action: () => security.removeSecurity(app) },
      { label: 'Gizli bilgileri temizle (meta veri, ekler, betikler)…', icon: 'shield', disabled: !d, action: () => security.sanitizeDialog(app) },
      { label: 'Dijital imza (sertifika)…', icon: 'cert', disabled: !d, action: () => sign.digitalSignDialog(app) },
      { label: 'İmzaları doğrula', icon: 'fileCheck', disabled: !d, action: () => sign.verifyDialog(app) },
      { label: 'Sıkıştır / boyutu küçült…', icon: 'compress', disabled: !d, action: () => compress.dialog(app) },
      { label: 'Metin tanıma (OCR)…', icon: 'ocr', disabled: !d, action: () => ocr.dialog(app) },
      { label: 'Ek dosya ekle…', icon: 'attach', disabled: !d, action: () => insert.addAttachment(app) },
      { label: 'Yer imi ekle', icon: 'bookmark', kb: 'Ctrl+B', disabled: !d, action: () => panels.addBookmark(app) },
      { label: 'İki belgeyi karşılaştır…', icon: 'split2', disabled: app.docs.length < 1, action: () => info.compareDialog(app) },
      { label: 'Ölç (mesafe)', icon: 'line', disabled: !d, action: () => info.measureTool(app) },
    ]],
    ['Pencere', [
      { label: 'Bölünmüş görünüm (yan yana)', icon: 'split2', checked: !!app.split, disabled: !d, action: () => app.toggleSplit() },
      { label: 'Sonraki sekme', kb: 'Ctrl+Tab', disabled: app.docs.length < 2, action: () => cycleTab(1) },
      { label: 'Önceki sekme', kb: 'Ctrl+Shift+Tab', disabled: app.docs.length < 2, action: () => cycleTab(-1) },
      '-',
      ...app.docs.map((x) => ({ label: x.name + (x.dirty ? ' •' : ''), checked: x === app.doc, action: () => app.activate(x) })),
      app.docs.length ? '-' : null,
      { label: 'Giriş ekranı', icon: 'home', action: () => app.activate(null) },
    ]],
    ['Yardım', [
      { label: 'Klavye kısayolları', kb: 'F1', action: () => shortcutsDialog() },
      { label: 'PDFView hakkında', icon: 'info', action: () => aboutDialog() },
    ]],
  ];
}

function buildMenus() {
  const nav = $('#menus');
  nav.innerHTML = '';
  let names = menuDefs().map((m) => m[0]);
  for (const [i, name] of names.entries()) {
    const b = h('button', { class: 'menu-btn', type: 'button' }, name);
    const open = () => {
      const was = b.classList.contains('open');
      closeMenus();
      if (was) return;
      b.classList.add('open');
      const r = b.getBoundingClientRect();
      dropdown(menuDefs()[i][1], r.left, r.bottom + 2, { onclose: () => b.classList.remove('open') });
      document.querySelectorAll('.dropdown').forEach((d) => { d._onclose = () => b.classList.remove('open'); });
    };
    b.addEventListener('mousedown', (e) => { e.preventDefault(); open(); });
    b.addEventListener('mouseenter', () => { if ($$('.menu-btn.open').length && !b.classList.contains('open')) open(); });
    nav.append(b);
  }
}

// ---------------- araç çubuğu ----------------
let tbRefs = {};
function buildToolbar() {
  const tb = $('#toolbar');
  tb.innerHTML = '';
  const add = (...e) => tb.append(...e);
  tbRefs = {};
  const B = (key, icon, title, fn, opts) => (tbRefs[key] = btn(icon, title, fn, opts));
  add(B('open', 'open', 'Aç', () => app.openDialog(), { kb: 'Ctrl+O' }), B('save', 'save', 'Kaydet', () => app.save(), { kb: 'Ctrl+S' }), B('print', 'print', 'Yazdır', withDoc(() => printer.printDialog(app)), { kb: 'Ctrl+P' }));
  add(h('div', { class: 'sep' }));
  add(B('undo', 'undo', 'Geri al', () => app.undo(), { kb: 'Ctrl+Z' }), B('redo', 'redo', 'Yinele', () => app.redo(), { kb: 'Ctrl+Y' }));
  add(h('div', { class: 'sep' }));
  add(B('select', 'select', 'Seçim aracı', () => app.setTool('select'), { kb: 'V' }), B('hand', 'hand', 'El aracı', () => app.setTool('hand'), { kb: 'H' }));
  add(h('div', { class: 'sep' }));
  add(B('zoomOut', 'zoomOut', 'Uzaklaştır', () => app.view && app.view.zoomBy(1 / 1.2), { kb: 'Ctrl+-' }));
  const zsel = h('select', { class: 'zoombox', title: 'Yakınlaştırma' });
  for (const [v, l] of [['auto', 'Otomatik'], ['page-fit', 'Sayfaya sığdır'], ['page-width', 'Genişliğe sığdır'], ['page-actual', 'Gerçek boyut'], ['0.5', '%50'], ['0.75', '%75'], ['1', '%100'], ['1.25', '%125'], ['1.5', '%150'], ['2', '%200'], ['3', '%300'], ['4', '%400'], ['custom', '']]) zsel.append(h('option', { value: v }, l));
  zsel.onchange = () => { if (app.view && zsel.value !== 'custom') app.view.setScale(isNaN(+zsel.value) ? zsel.value : +zsel.value); app.view && app.view.scroller.focus(); };
  tbRefs.zoom = zsel;
  add(zsel, B('zoomIn', 'zoomIn', 'Yakınlaştır', () => app.view && app.view.zoomBy(1.2), { kb: 'Ctrl++' }));
  add(h('div', { class: 'sep' }));
  add(B('prev', 'up', 'Önceki sayfa', () => app.view && (app.view.page = app.view.page - 1)), B('next', 'down', 'Sonraki sayfa', () => app.view && (app.view.page = app.view.page + 1)));
  const pin = h('input', { type: 'text', title: 'Sayfa numarası' });
  pin.onkeydown = (e) => { if (e.key === 'Enter') { const n = parseInt(pin.value); if (app.view && n) app.view.page = n; app.view && app.view.scroller.focus(); } e.stopPropagation(); };
  tbRefs.pageIn = pin; tbRefs.pageCount = h('span', {}, '/ 0');
  add(h('div', { class: 'pagebox' }, pin, tbRefs.pageCount));
  add(h('div', { class: 'sep' }));
  add(B('rotL', 'rotateCcw', 'Görünümü sola döndür', () => app.view && app.view.rotate(-90)), B('rotR', 'rotateCw', 'Görünümü sağa döndür', () => app.view && app.view.rotate(90)));
  add(h('div', { class: 'sep' }));
  // hızlı yorum araçları
  for (const t of ['highlight', 'note', 'ink', 'text']) add(B('q:' + t, TOOL_DEF[t].icon, TOOL_DEF[t].label, () => quickTool(t), { kb: TOOL_DEF[t].kb }));
  add(B('sign', 'sign', 'İmzala', withDoc(() => sign.signMenu(app, tbRefs.sign))));
  add(h('div', { class: 'spacer' }));
  add(B('find', 'search', 'Bul', withDoc(() => openFind()), { kb: 'Ctrl+F' }));
  add(B('split', 'split2', 'Bölünmüş görünüm', withDoc(() => app.toggleSplit())));
  updateToolbar();
}

function quickTool(t) {
  if (!need()) return;
  if (t === 'text' && app.mode !== 'fill' && app.mode !== 'edit') setMode('fill', true);
  else if (t !== 'text' && app.mode !== 'comment') setMode('comment', true);
  app.setTool(app.tool === t ? 'select' : t);
}

function updateToolbar() {
  const d = app.doc, v = app.view;
  for (const k of ['save', 'print', 'zoomIn', 'zoomOut', 'prev', 'next', 'rotL', 'rotR', 'find', 'split', 'sign', 'select', 'hand']) if (tbRefs[k]) tbRefs[k].disabled = !d;
  for (const k of Object.keys(tbRefs)) if (k.startsWith('q:')) { tbRefs[k].disabled = !d; tbRefs[k].classList.toggle('on', app.tool === k.slice(2)); }
  if (tbRefs.undo) { tbRefs.undo.disabled = !d || !d.history.length; tbRefs.undo.title = 'Geri al' + (d && d.history.length ? ': ' + d.history[d.history.length - 1].label : '') + ' (Ctrl+Z)'; }
  if (tbRefs.redo) { tbRefs.redo.disabled = !d || !d.future.length; tbRefs.redo.title = 'Yinele' + (d && d.future.length ? ': ' + d.future[d.future.length - 1].label : '') + ' (Ctrl+Y)'; }
  tbRefs.select && tbRefs.select.classList.toggle('on', app.tool === 'select');
  tbRefs.hand && tbRefs.hand.classList.toggle('on', app.tool === 'hand');
  tbRefs.split && tbRefs.split.classList.toggle('on', !!app.split);
  if (tbRefs.zoom) {
    tbRefs.zoom.disabled = !v;
    if (v && v.viewer) {
      const sv = v.viewer.currentScaleValue;
      const opt = [...tbRefs.zoom.options].find((o) => o.value === String(sv));
      const custom = tbRefs.zoom.querySelector('option[value=custom]');
      if (opt) { tbRefs.zoom.value = opt.value; custom.textContent = ''; }
      else { custom.textContent = '%' + Math.round(v.scale * 100); tbRefs.zoom.value = 'custom'; }
    }
  }
  if (tbRefs.pageIn) {
    tbRefs.pageIn.disabled = !d;
    if (document.activeElement !== tbRefs.pageIn) tbRefs.pageIn.value = d && v ? (pageLabel(v.page) || v.page) : '';
    tbRefs.pageCount.textContent = d ? '/ ' + d.pageCount : '/ 0';
  }
  // sağ ray
  $$('#rightrail .tb').forEach((b) => { b.classList.toggle('on', b.dataset.mode === app.mode); b.disabled = !d && !MODES[b.dataset.mode]?.noDoc; });
  $$('#subbar .tb[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === app.tool));
}
function pageLabel(n) { const L = app.doc && app.doc.pageLabels; return L && L[n - 1] && L[n - 1] !== String(n) ? L[n - 1] : null; }

// ---------------- raylar ----------------
function buildRails() {
  const L = $('#leftrail');
  L.innerHTML = '';
  for (const [k, icon, title] of [['thumbs', 'pages', 'Sayfa küçük resimleri'], ['bookmarks', 'bookmark', 'Yer imleri'], ['attachments', 'attach', 'Ekler'], ['layers', 'layers', 'Katmanlar'], ['search', 'search', 'Arama sonuçları'], ['signatures', 'cert', 'İmzalar']]) {
    const b = btn(icon, title, () => panels.showLeft(k)); b.dataset.panel = k; L.append(b);
  }
  const R = $('#rightrail');
  R.innerHTML = '';
  for (const [k, m] of Object.entries(MODES)) {
    const b = h('button', { class: 'tb', type: 'button', title: m.label, dataset: { mode: k } });
    b.innerHTML = ic(m.icon, 20) + `<span>${esc(m.label)}</span>`;
    b.onclick = () => {
      if (m.menu) { const r = b.getBoundingClientRect(); dropdown(m.menu(), r.left - 230, r.top); return; }
      if (m.action) { if (m.noDoc || need()) m.action(); return; }
      if (!need()) return;
      setMode(app.mode === k ? null : k);
    };
    R.append(b);
  }
  if (store.get('rail', true) === false) R.hidden = true;
}

function moreMenu() {
  return [
    { label: 'Filigran…', icon: 'watermark', action: withDoc(() => design.watermarkDialog(app)) },
    { label: 'Üstbilgi ve altbilgi…', icon: 'header', action: withDoc(() => design.headerFooterDialog(app)) },
    { label: 'Sayfa numarası…', icon: 'hash', action: withDoc(() => design.headerFooterDialog(app, { preset: 'pageno' })) },
    { label: 'Arka plan…', icon: 'background', action: withDoc(() => design.backgroundDialog(app)) },
    '-',
    { label: 'Böl…', icon: 'split', action: withDoc(() => pages.splitDialog(app)) },
    { label: 'Sayfaları ayıkla…', icon: 'fileOutput', action: withDoc(() => pages.extractDialog(app)) },
    { label: 'Kırp…', icon: 'crop', action: withDoc(() => pages.cropDialog(app)) },
    { label: 'Sayfa boyutu / ölçek…', icon: 'gridLarge', action: withDoc(() => pages.resizeDialog(app)) },
    '-',
    { label: 'Dijital imza (sertifika)…', icon: 'cert', action: withDoc(() => sign.digitalSignDialog(app)) },
    { label: 'Ek dosya ekle…', icon: 'attach', action: withDoc(() => insert.addAttachment(app)) },
    { label: 'Belge özellikleri…', icon: 'info', action: withDoc(() => info.propertiesDialog(app)) },
    { label: 'Karşılaştır…', icon: 'split2', action: () => info.compareDialog(app) },
    { label: 'Yazdır…', icon: 'print', action: withDoc(() => printer.printDialog(app)) },
  ];
}

// ---------------- araç kümesi (alt çubuk) ----------------
export function setMode(k, keepTool) {
  if (app.mode === 'organize' && k !== 'organize') pages.closeOrganize(app);
  if (app.mode === 'edit' && k !== 'edit') edittext.stop(app);
  app.mode = k;
  if (!keepTool) app.setTool('select');
  if (k === 'organize') pages.openOrganize(app);
  if (k && MODES[k].panel) panels.showRight(MODES[k].panel);
  renderSubbar();
  updateToolbar();
}

function renderSubbar() {
  const sb = $('#subbar');
  const k = app.mode;
  if (!k || !app.doc) { sb.hidden = true; sb.innerHTML = ''; return; }
  const m = MODES[k];
  sb.hidden = false; sb.innerHTML = '';
  sb.append(h('b', { style: { marginRight: '10px' } }, m.label));
  for (const t of m.tools || []) {
    if (t === '|') { sb.append(h('div', { class: 'sep' })); continue; }
    const def = TOOL_DEF[t];
    const b = btn(def.icon, def.label, () => onSubTool(t, b), { kb: def.kb });
    b.dataset.tool = t;
    if (t === 'stamp') { b.innerHTML += ic('down', 12).replace('class="ic"', 'class="ic caret"'); }
    if (t === 'sign' || t === 'initials') b.append(h('span', {}, def.label));
    sb.append(b);
  }
  if (m.tools) { sb.append(h('div', { class: 'sep' })); sb.append(toolOptions()); }
  if (m.extra === 'edit') {
    sb.append(h('div', { class: 'sep' }));
    sb.append(btn('crop', 'Sayfaları kırp', () => pages.cropDialog(app), { label: 'Kırp' }));
    sb.append(btn('watermark', 'Filigran', () => design.watermarkDialog(app), { label: 'Filigran' }));
    sb.append(btn('header', 'Üstbilgi / altbilgi', () => design.headerFooterDialog(app), { label: 'Üst/alt bilgi' }));
    sb.append(btn('background', 'Arka plan', () => design.backgroundDialog(app), { label: 'Arka plan' }));
  }
  if (m.extra === 'forms') {
    sb.append(h('div', { class: 'sep' }));
    sb.append(btn('scan', 'Alanları otomatik bul', () => forms.autoDetect(app), { label: 'Otomatik algıla' }));
    sb.append(btn('eye', 'Önizleme', () => forms.preview(app), { label: 'Önizleme' }));
  }
  if (m.extra === 'protect') {
    sb.append(btn('lock', 'Parola ile şifrele', () => security.encryptDialog(app), { label: 'Şifrele' }));
    sb.append(btn('key', 'İzinleri kısıtla', () => security.encryptDialog(app, { restrictOnly: true }), { label: 'Düzenlemeyi kısıtla' }));
    sb.append(btn('unlock', 'Güvenliği kaldır', () => security.removeSecurity(app), { label: 'Güvenliği kaldır' }));
    sb.append(h('div', { class: 'sep' }));
    sb.append(btn('redact', 'Karartma', () => setMode('redact'), { label: 'Karart' }));
    sb.append(btn('shield', 'Gizli bilgileri temizle', () => security.sanitizeDialog(app), { label: 'Gizli bilgileri temizle' }));
    sb.append(btn('cert', 'Dijital imza', () => sign.digitalSignDialog(app), { label: 'Sertifikayla imzala' }));
  }
  if (m.extra === 'redact') {
    sb.append(btn('search', 'Metin ara ve karart', () => redact.searchDialog(app), { label: 'Ara ve işaretle' }));
    sb.append(btn('pages', 'Sayfanın tamamını işaretle', () => redact.markPagesDialog(app), { label: 'Sayfa işaretle' }));
    sb.append(h('div', { class: 'sep' }));
    sb.append(btn('check', 'İşaretlenenleri kalıcı olarak uygula', () => redact.apply(app), { label: 'Karartmayı uygula', cls: 'primary' }));
  }
  sb.append(h('div', { class: 'spacer' }));
  const keep = h('label', { class: 'chk', title: 'İşlem sonrası araç seçili kalsın' }, h('input', { type: 'checkbox', checked: app.stickyTool, onchange: (e) => { app.stickyTool = e.target.checked; store.set('stickyTool', app.stickyTool); } }), 'Aracı koru');
  if (m.tools) sb.append(keep);
  sb.append(btn('x', 'Kapat', () => setMode(null)));
  updateToolbar();
}

async function refreshToolOptions() {
  const old = document.querySelector('#subbar .tb-group');
  if (old) old.replaceWith(toolOptions());
}

async function onSubTool(t, b) {
  if (t === 'stamp') { stampMenu(b); return; }
  if (t === 'image') { insert.pickImage(app); return; }
  if (t === 'sign') { sign.signMenu(app, b); return; }
  if (t === 'initials') { sign.signMenu(app, b, { initials: true }); return; }
  if (t === 'check' || t === 'cross' || t === 'dot') { sign.placeMark(app, t); return; }
  if (t === 'date') { sign.placeDate(app); return; }
  if (t.startsWith('f:')) { app.setToolOpt('field', 'ftype', t.slice(2)); app.setTool('field'); app.fieldTool = t; updateToolbar(); $$('#subbar .tb[data-tool]').forEach((x) => x.classList.toggle('on', x.dataset.tool === t)); return; }
  if (t === 'edittext') { app.setTool(app.tool === 'edittext' ? 'select' : 'edittext'); if (app.tool === 'edittext') edittext.start(app); else edittext.stop(app); return; }
  app.setTool(app.tool === t ? 'select' : t);
}

function stampMenu(b) {
  const r = b.getBoundingClientRect();
  const custom = store.get('customStamps', []);
  const items = [{ head: 'Hazır damgalar' }, ...STAMPS.map((s) => ({ label: s.label, checked: app.stamp.label === s.label && !app.stamp.src, action: () => { app.stamp = { ...s }; store.set('stamp', app.stamp); app.setTool('stamp'); } }))];
  items.push({ label: 'Tarih ve adla: ONAYLANDI', action: () => { app.stamp = { label: 'ONAYLANDI', color: '#1e8e3e', sub: `${app.author} · ${new Date().toLocaleDateString('tr-TR')}` }; app.setTool('stamp'); } });
  if (custom.length) { items.push('-', { head: 'Özel damgalar' }); for (const c of custom) items.push({ label: c.label, action: () => { app.stamp = c; app.setTool('stamp'); } }); }
  items.push('-', { label: 'Özel damga oluştur…', icon: 'plus', action: () => customStampDialog() });
  dropdown(items, r.left, r.bottom + 2);
}

async function customStampDialog() {
  const label = h('input', { type: 'text', value: 'KONTROL EDİLDİ' });
  const sub = h('input', { type: 'text', value: '', placeholder: 'ör. ad, tarih (boş bırakılabilir)' });
  const color = h('input', { type: 'color', value: '#1a73e8' });
  const imgBtn = h('button', { class: 'tb', type: 'button' }, 'Görselden damga…');
  let img = null;
  imgBtn.onclick = async () => { const f = await host.openFiles({ accept: 'image', multi: false }); if (f[0]) { img = await insert.fileToDataUrl(f[0].bytes, f[0].name); imgBtn.textContent = '✓ ' + f[0].name; } };
  const body = h('div', {}, h('div', { class: 'row' }, h('label', {}, 'Metin'), label), h('div', { class: 'row' }, h('label', {}, 'Alt satır'), sub), h('div', { class: 'row' }, h('label', {}, 'Renk'), color), h('div', { class: 'row' }, h('label', {}, 'ya da'), imgBtn));
  const ok = await dialog({ title: 'Özel damga', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Kaydet ve kullan', primary: true, value: true }] });
  if (!ok) return;
  let st;
  if (img) { const d = await insert.imageSize(img); const sc = Math.min(1, 160 / d.w); st = { label: label.value || 'Görsel damga', src: img, w: d.w * sc, h: d.h * sc }; }
  else st = { label: label.value.toUpperCase(), sub: sub.value, color: color.value };
  const list = store.get('customStamps', []); list.push(st); store.set('customStamps', list);
  app.stamp = st; store.set('stamp', st); app.setTool('stamp');
}

// araç seçenekleri (renk, saydamlık, kalınlık, yazı)
function toolOptions() {
  const t = app.tool;
  const wrap = h('div', { class: 'tb-group' });
  const key = TYPES[t] ? t : null;
  const sel = app.selectedObjs();
  const target = sel.length === 1 ? sel[0] : null;
  const k = target ? target.type : key;
  if (!k || !['highlight', 'underline', 'strike', 'squiggly', 'note', 'ink', 'line', 'arrow', 'rect', 'ellipse', 'polygon', 'freetext', 'text'].includes(k)) {
    wrap.append(h('span', { style: { color: 'var(--fg3)', fontSize: '12px' } }, 'Bir araç seçin; renk ve kalınlık burada görünür.'));
    return wrap;
  }
  const o = target || app.toolOpts(k);
  const set = (prop, val) => {
    if (target) app.updateObj(target.id, { [prop]: val });
    else app.setToolOpt(k, prop, val);
    if (!target) for (const s of app.selectedObjs()) if (s.type === k) app.updateObj(s.id, { [prop]: val });
  };
  const cb = h('button', { class: 'tb', title: 'Renk' }, h('span', { class: 'swatch', style: { background: o.color || '#000' } }));
  cb.onclick = () => colorMenu(cb, o.color, (c) => { set('color', c); cb.firstChild.style.background = c; });
  wrap.append(cb);
  if (k !== 'note') {
    const op = h('select', { class: 'zoombox', title: 'Saydamlık', style: { width: '68px' } });
    for (const v of [1, 0.85, 0.7, 0.55, 0.4, 0.25]) op.append(h('option', { value: v, selected: Math.abs((o.opacity ?? 1) - v) < 0.05 }, Math.round(v * 100) + '%'));
    op.onchange = () => set('opacity', +op.value);
    wrap.append(op);
  }
  if (['ink', 'line', 'arrow', 'rect', 'ellipse', 'polygon'].includes(k)) {
    const w = h('select', { class: 'zoombox', title: 'Çizgi kalınlığı', style: { width: '62px' } });
    for (const v of [0.5, 1, 1.5, 2, 3, 4, 6, 8, 12]) w.append(h('option', { value: v, selected: (o.width || 1.5) === v }, v + ' pt'));
    w.onchange = () => set('width', +w.value);
    wrap.append(w);
  }
  if (['rect', 'ellipse', 'polygon', 'freetext', 'text'].includes(k)) {
    const fb = h('button', { class: 'tb', title: 'Dolgu rengi', html: ic('background', 16) }, h('span', { class: 'swatch', style: { background: o.fill || 'transparent' } }));
    fb.onclick = () => colorMenu(fb, o.fill, (c) => { set('fill', c); fb.lastChild.style.background = c || 'transparent'; }, true);
    wrap.append(fb);
  }
  if (k === 'freetext' || k === 'text') {
    const fsel = h('select', { class: 'zoombox', style: { width: '104px' }, title: 'Yazı tipi' });
    for (const [fk, f] of Object.entries(FONTS)) fsel.append(h('option', { value: fk, selected: o.font === fk }, f.label.split(' ')[0]));
    fsel.onchange = () => set('font', fsel.value);
    const fs = h('select', { class: 'zoombox', style: { width: '60px' }, title: 'Yazı boyutu' });
    for (const v of [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 60, 72]) fs.append(h('option', { value: v, selected: (o.fontSize || 12) === v }, v));
    fs.onchange = () => set('fontSize', +fs.value);
    const bB = btn('', 'Kalın', () => { set('bold', !o.bold); }, { label: 'B', cls: o.bold ? 'on' : '' }); bB.style.fontWeight = 700;
    const iB = btn('', 'İtalik', () => { set('italic', !o.italic); }, { label: 'I', cls: o.italic ? 'on' : '' }); iB.style.fontStyle = 'italic';
    const uB = btn('', 'Altı çizili', () => { set('underline', !o.underline); }, { label: 'U', cls: o.underline ? 'on' : '' }); uB.style.textDecoration = 'underline';
    const al = h('select', { class: 'zoombox', style: { width: '74px' }, title: 'Hizalama' });
    for (const [v, l] of [['left', 'Sola'], ['center', 'Ortala'], ['right', 'Sağa']]) al.append(h('option', { value: v, selected: (o.align || 'left') === v }, l));
    al.onchange = () => set('align', al.value);
    wrap.append(fsel, fs, bB, iB, uB, al);
  }
  return wrap;
}

export function colorMenu(anchor, current, onPick, allowNone) {
  const r = anchor.getBoundingClientRect();
  const m = h('div', { class: 'dropdown', style: { left: r.left + 'px', top: r.bottom + 2 + 'px', minWidth: '0', padding: '8px' } });
  const pal = h('div', { class: 'palette', style: { width: '172px' } });
  for (const c of PALETTE) { const b = h('button', { style: { background: c }, class: c === current ? 'on' : '', title: c }); b.onclick = () => { closeMenus(); onPick(c); }; pal.append(b); }
  const custom = h('input', { type: 'color', value: current || '#000000', style: { width: '100%', marginTop: '6px', height: '26px' } });
  custom.onchange = () => { closeMenus(); onPick(custom.value); };
  m.append(pal, custom);
  if (allowNone) { const nb = h('button', { class: 'mi', style: { marginTop: '4px' } }, 'Dolgu yok'); nb.onclick = () => { closeMenus(); onPick(null); }; m.append(nb); }
  closeMenus();
  document.body.append(m);
  const close = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', close, true); } };
  setTimeout(() => document.addEventListener('mousedown', close, true), 0);
}

// ---------------- durum çubuğu ----------------
let st = {};
function buildStatus() {
  const s = $('#statusbar');
  s.innerHTML = '';
  st.info = h('span', { class: 'grow' });
  st.size = h('span');
  st.fit = btn('maximize', 'Sayfaya sığdır', () => app.view && app.view.setScale('page-fit'));
  st.fitw = btn('split2', 'Genişliğe sığdır', () => app.view && app.view.setScale('page-width'));
  st.zr = h('input', { type: 'range', min: '10', max: '400', step: '5', title: 'Yakınlaştırma' });
  st.zr.oninput = () => app.view && app.view.setScale(+st.zr.value / 100);
  st.zl = h('span', { class: 'zl' });
  s.append(st.info, st.size, st.fit, st.fitw, st.zr, st.zl);
  updateStatus();
}
function updateStatus() {
  const d = app.doc, v = app.view;
  if (!d || !v || !v.viewer || !v.viewer.pdfDocument) { st.info.textContent = 'PDFView'; st.size.textContent = ''; st.zl.textContent = ''; st.zr.disabled = true; return; }
  st.zr.disabled = false;
  const pv = v.pageView(v.page - 1);
  if (pv && pv.pdfPage) {
    const [x0, y0, x1, y1] = pv.pdfPage.view;
    const w = (x1 - x0) / 72 * 25.4, hh = (y1 - y0) / 72 * 25.4;
    st.size.textContent = `${Math.round(w)} × ${Math.round(hh)} mm`;
  }
  const sel = d.selection.size ? ` · ${d.selection.size} nesne seçili` : '';
  st.info.textContent = `Sayfa ${v.page} / ${d.pageCount}${sel}${d.model.objs.length ? ` · ${d.model.objs.length} düzenlenebilir nesne` : ''}`;
  st.zr.value = Math.round(v.scale * 100);
  st.zl.textContent = Math.round(v.scale * 100) + '%';
}

// ---------------- giriş ekranı ----------------
function buildHome() {
  const el = $('#home');
  el.innerHTML = '';
  el.append(h('h1', {}, 'PDFView'), h('div', { class: 'sub' }, 'PDF görüntüleme, düzenleme, yorumlama, imzalama ve dönüştürme — kurulumsuz, internetsiz.'));
  const tools = h('div', { class: 'home-tools' });
  const T = (icon, color, title, sub, fn) => { const b = h('button', { class: 'home-tool', type: 'button' }); b.innerHTML = `<span class="ico" style="background:${color}">${ic(icon, 20)}</span><span><b>${esc(title)}</b><small>${esc(sub)}</small></span>`; b.onclick = fn; tools.append(b); };
  T('open', '#1473e6', 'Dosya aç', 'PDF, görsel, metin, Office', () => app.openDialog());
  T('filePlus', '#2d9d78', 'PDF oluştur', 'Boş sayfa ya da görsellerden', () => dropdown([{ label: 'Boş PDF', action: () => app.newBlank() }, { label: 'Görsellerden…', action: () => convert.imagesToPdfDialog(app) }, { label: 'Office belgesinden…', action: () => convert.officeToPdf(app) }, { label: 'Metin dosyasından…', action: () => convert.textToPdfDialog(app) }], innerWidth / 2 - 100, 200));
  T('combine', '#7c4dff', 'Dosyaları birleştir', 'Birden çok dosyayı tek PDF yap', () => pages.mergeDialog(app));
  T('pages', '#e68619', 'Sayfaları düzenle', 'Sırala, döndür, sil, ekle', async () => { await app.openDialog(); if (app.doc) setMode('organize'); });
  T('fill', '#c8102e', 'Doldur ve imzala', 'Form doldur, imza ekle', async () => { await app.openDialog(); if (app.doc) setMode('fill'); });
  T('export', '#0d66d0', 'PDF\'i dönüştür', 'Word, Excel, PowerPoint, görsel', async () => { await app.openDialog(); if (app.doc) convert.exportDialog(app); });
  T('compress', '#5c6bc0', 'Sıkıştır', 'Dosya boyutunu küçült', async () => { await app.openDialog(); if (app.doc) compress.dialog(app); });
  T('lock', '#455a64', 'Koru', 'Parola, izinler, karartma', async () => { await app.openDialog(); if (app.doc) setMode('protect'); });
  el.append(tools);
  el.append(h('h2', {}, 'Son açılan dosyalar'));
  if (app.recent.length) {
    const box = h('div', { class: 'recent' });
    for (const r of app.recent) {
      const it = h('div', { class: 'list-item', title: r.path });
      it.innerHTML = ic('file', 18) + `<div class="grow"><div>${esc(r.name)}</div><div class="path">${esc(r.path)}</div></div><span class="path">${new Date(r.t).toLocaleDateString('tr-TR')}</span>`;
      it.onclick = () => app.openPath(r.path);
      it.oncontextmenu = (e) => contextMenu(e, [{ label: 'Aç', action: () => app.openPath(r.path) }, { label: 'Klasörde göster', disabled: !host.native, action: () => host.showInFolder(r.path) }, { label: 'Listeden kaldır', action: () => { app.recent = app.recent.filter((x) => x !== r); store.set('recent', app.recent); buildHome(); } }]);
      box.append(it);
    }
    el.append(box);
  } else el.append(h('div', { class: 'empty', style: { textAlign: 'left', padding: '4px 0' } }, host.native ? 'Henüz dosya açılmadı.' : 'Tarayıcıda son açılanlar listesi tutulmaz; PDFView.exe kullanın.'));
  el.append(h('div', { class: 'drop-big' }, 'PDF\'leri (ya da görselleri) buraya sürükleyip bırakın'));
}

// ---------------- bul ----------------
let fb = {};
function buildFind() {
  const bar = $('#findbar');
  fb.q = h('input', { type: 'text', placeholder: 'Belgede bul' });
  fb.cs = h('input', { type: 'checkbox' }); fb.ww = h('input', { type: 'checkbox' });
  fb.count = h('span', { class: 'count' });
  const go = (back) => { if (app.view) app.view.find(fb.q.value, { caseSensitive: fb.cs.checked, entireWord: fb.ww.checked, again: true, back }); };
  fb.q.oninput = () => app.view && app.view.find(fb.q.value, { caseSensitive: fb.cs.checked, entireWord: fb.ww.checked });
  fb.cs.onchange = fb.ww.onchange = fb.q.oninput;
  fb.q.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') go(e.shiftKey); if (e.key === 'Escape') closeFind(); };
  bar.append(ic('search', 16), fb.q, btn('up', 'Önceki (Shift+Enter)', () => go(true)), btn('down', 'Sonraki (Enter)', () => go(false)), fb.count,
    h('label', {}, fb.cs, 'Büyük/küçük harf'), h('label', {}, fb.ww, 'Tam kelime'), btn('findFile', 'Tüm sonuçları listele', () => { panels.showLeft('search', fb.q.value); }), btn('x', 'Kapat (Esc)', () => closeFind()));
  bar.querySelectorAll('svg.ic').forEach((s, i) => { if (i === 0) s.style.margin = '0 2px'; });
  app.on('page', (what, v, x) => {
    if (what === 'find') fb.count.textContent = x && x.total ? `${x.current} / ${x.total}` : (fb.q.value ? 'Bulunamadı' : '');
    if (what === 'findstate' && x && x.matchesCount) fb.count.textContent = x.matchesCount.total ? `${x.matchesCount.current} / ${x.matchesCount.total}` : (fb.q.value ? 'Bulunamadı' : '');
  });
}
export function openFind(q) {
  const bar = $('#findbar'); bar.hidden = false;
  const s = q ?? (window.getSelection() + '').trim();
  if (s && s.length < 100) fb.q.value = s;
  fb.q.focus(); fb.q.select();
  if (fb.q.value) fb.q.oninput();
}
function closeFind() { $('#findbar').hidden = true; app.view && app.view.clearFind(); app.view && app.view.scroller.focus(); }

// ---------------- bağlam menüleri ----------------
function objContextMenu(e, o) {
  const T = TYPES[o.type];
  const items = [];
  if (['freetext', 'text', 'textedit'].includes(o.type)) items.push({ label: 'Metni düzenle', icon: 'edit', action: () => app.ix.editText(app.view, o) });
  if (T.kind === 'annot') items.push({ label: o.contents ? 'Yorumu düzenle' : 'Yorum ekle', icon: 'comment', action: () => app.openNote(app.view, o) });
  if (o.type === 'link') items.push({ label: 'Bağlantıyı düzenle…', icon: 'link', action: () => app.editLink(o) });
  if (o.type === 'field') items.push({ label: 'Alan özellikleri…', icon: 'field', action: () => app.editField(o) });
  if (MARKUP.has(o.type)) items.push({ label: 'Türü değiştir', sub: ['highlight', 'underline', 'strike', 'squiggly'].filter((t) => t !== o.type).map((t) => ({ label: TYPES[t].label, action: () => app.updateObj(o.id, { type: t, color: app.toolOpts(t).color, opacity: app.toolOpts(t).opacity }, 'Tür değiştir') })) });
  if (o.text && MARKUP.has(o.type)) items.push({ label: 'İşaretli metni kopyala', icon: 'copy', action: () => navigator.clipboard.writeText(o.text) });
  items.push('-',
    { label: 'Kes', kb: 'Ctrl+X', action: () => app.copySelected(true) },
    { label: 'Kopyala', kb: 'Ctrl+C', action: () => app.copySelected(false) },
    { label: 'Çoğalt', kb: 'Ctrl+D', action: () => { app.copySelected(false); app.paste(); } },
    { label: 'Sil', icon: 'trash', kb: 'Del', action: () => app.deleteSelected() },
    '-',
    { label: 'Öne getir', action: () => zorder(o, 1) }, { label: 'Arkaya gönder', action: () => zorder(o, -1) },
    { label: o.locked ? 'Kilidi aç' : 'Kilitle', icon: o.locked ? 'unlock' : 'lock', action: () => app.updateObj(o.id, { locked: !o.locked }) },
    { label: 'Özellikler…', icon: 'settings', action: () => panels.showRight('props') });
  if (o.type === 'signature' || o.type === 'image') items.splice(items.length - 1, 0, { label: 'Görseli değiştir…', icon: 'replace', action: () => insert.replaceImage(app, o) });
  contextMenu(e, items);
}
function zorder(o, dir) {
  app.doc.change(dir > 0 ? 'Öne getir' : 'Arkaya gönder', (m) => { const i = m.objs.findIndex((x) => x.id === o.id); const [x] = m.objs.splice(i, 1); if (dir > 0) m.objs.push(x); else m.objs.unshift(x); });
}
function textContextMenu(e, v) {
  const s = (window.getSelection() + '');
  contextMenu(e, [
    { label: 'Kopyala', icon: 'copy', kb: 'Ctrl+C', action: () => navigator.clipboard.writeText(s) },
    '-',
    ...['highlight', 'underline', 'strike', 'squiggly'].map((t) => ({ label: TYPES[t].label, icon: TOOL_DEF[t].icon, action: () => app.ix.markupFromSelection(v, t) })),
    { label: 'Karartma için işaretle', icon: 'redact', action: () => redact.markSelection(app, v) },
    { label: 'Bağlantı oluştur…', icon: 'link', action: () => insert.linkFromSelection(app, v) },
    '-',
    { label: `“${s.slice(0, 24)}${s.length > 24 ? '…' : ''}” ara`, icon: 'search', action: () => openFind(s) },
  ]);
}
function pageContextMenu(e, v, p) {
  const n = p.index;
  contextMenu(e, [
    { label: 'Buraya not ekle', icon: 'note', action: () => app.ix.createNote(v, p) },
    { label: 'Buraya metin ekle', icon: 'text', action: () => { const o = app.toolOpts('text'); const obj = { id: Math.random().toString(36).slice(2), type: 'text', page: n, rect: [p.x, p.y - 20, p.x + 200, p.y], text: '', font: o.font, fontSize: o.fontSize, color: o.color, opacity: 1, autoSize: true, rot: v.pageView(n).viewport.rotation, author: app.author, date: new Date().toISOString() }; app.doc.change('Metin ekle', (m) => m.objs.push(obj)); app.ix.editText(v, obj, true); } },
    { label: 'Yapıştır', icon: 'paste', disabled: !app.clipboard, action: () => app.paste() },
    '-',
    { label: 'Sayfayı sağa döndür', icon: 'rotateCw', action: () => pages.rotatePages(app, [n], 90) },
    { label: 'Sayfayı sola döndür', icon: 'rotateCcw', action: () => pages.rotatePages(app, [n], -90) },
    { label: 'Sonrasına boş sayfa ekle', icon: 'filePlus', action: () => pages.insertBlank(app, n + 1) },
    { label: 'Sayfayı sil', icon: 'trash', action: () => pages.deletePages(app, [n]) },
    { label: 'Sayfayı ayıkla…', icon: 'fileOutput', action: () => pages.extractPages(app, [n]) },
    '-',
    { label: 'Yer imi ekle (bu sayfa)', icon: 'bookmark', action: () => panels.addBookmark(app, n) },
    { label: 'Sayfayı görsel olarak kaydet…', icon: 'fileImage', action: () => convert.exportPagesImage(app, [n]) },
    { label: 'Yazdır…', icon: 'print', action: () => printer.printDialog(app) },
  ]);
}

function copyAny() {
  if (app.doc && app.doc.selection.size) { app.copySelected(false); return; }
  const s = window.getSelection() + '';
  if (s) navigator.clipboard.writeText(s).catch(() => document.execCommand('copy'));
}
function selectAll() {
  const d = app.doc; if (!d) return;
  if (app.tool === 'select' && d.model.objs.length) { const p = app.view.page - 1; d.selection = new Set(d.objsOn(p).map((o) => o.id)); app.selectionChanged(); return; }
  const tl = app.view.pageDiv(app.view.page - 1)?.querySelector('.textLayer');
  if (tl) { const r = document.createRange(); r.selectNodeContents(tl); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
}

async function goToPage() {
  const n = await prompt('Sayfaya git', `Sayfa (1–${app.doc.pageCount})`, app.view.page);
  if (n) app.view.page = parseInt(n);
}

function cycleTab(dir) {
  if (!app.docs.length) return;
  const i = app.docs.indexOf(app.doc);
  app.activate(app.docs[(i + dir + app.docs.length) % app.docs.length]);
}

async function textDialog(o) {
  const ta = h('textarea', { style: { width: '100%', height: '120px' } }); ta.value = o.text || '';
  const r = await dialog({ title: 'Metni düzenle', body: ta, buttons: [{ label: 'Vazgeç', value: null }, { label: 'Tamam', primary: true, action: () => ta.value }] });
  if (r != null) app.updateObj(o.id, { text: r }, 'Metni düzenle');
}

// ---------------- tercihler, yardım ----------------
async function prefsDialog() {
  const author = h('input', { type: 'text', value: app.author });
  const theme = h('select', {}, h('option', { value: 'light' }, 'Aydınlık'), h('option', { value: 'dark' }, 'Karanlık'));
  theme.value = document.documentElement.dataset.theme;
  const zoom = h('select', {}, ...[['auto', 'Otomatik'], ['page-width', 'Genişliğe sığdır'], ['page-fit', 'Sayfaya sığdır'], ['1', '%100']].map(([v, l]) => h('option', { value: v }, l)));
  zoom.value = store.get('defaultZoom', 'auto');
  const body = h('div', {},
    h('div', { class: 'row' }, h('label', {}, 'Yazar adı'), author),
    h('div', { class: 'hint' }, 'Yorumlarda, notlarda ve damgalarda görünen ad.'),
    h('div', { class: 'row' }, h('label', {}, 'Tema'), theme),
    h('div', { class: 'row' }, h('label', {}, 'Açılış yakınlaştırması'), zoom));
  const ok = await dialog({ title: 'Tercihler', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Kaydet', primary: true, value: true }] });
  if (!ok) return;
  app.setAuthor(author.value.trim());
  setTheme(theme.value);
  store.set('defaultZoom', zoom.value);
}

function shortcutsDialog() {
  const rows = [
    ['Ctrl+O', 'Aç'], ['Ctrl+S / Ctrl+Shift+S', 'Kaydet / Farklı kaydet'], ['Ctrl+P', 'Yazdır'], ['Ctrl+W', 'Sekmeyi kapat'], ['Ctrl+Tab', 'Sonraki sekme'],
    ['Ctrl+Z / Ctrl+Y', 'Geri al / Yinele'], ['Ctrl+F', 'Bul'], ['Ctrl+G', 'Sayfaya git'], ['Ctrl + / Ctrl -', 'Yakınlaştır / Uzaklaştır'], ['Ctrl+tekerlek', 'İmlecin olduğu yere yakınlaştır'],
    ['Ctrl+0 / Ctrl+1 / Ctrl+2', 'Sayfaya sığdır / %100 / Genişliğe sığdır'], ['Ctrl+Shift++ / -', 'Görünümü döndür'], ['Boşluk (basılı)', 'Geçici el aracı'],
    ['Boşluk / Shift+Boşluk', 'Ekran ekran ileri / geri'], ['Sol / Sağ ok, PgUp / PgDn', 'Önceki / sonraki sayfa'], ['Home / End', 'İlk / son sayfa'],
    ['V / H', 'Seçim / el aracı'], ['U', 'Vurgula'], ['S', 'Yapışkan not'], ['P', 'Kalem'], ['T', 'Metin ekle'], ['Esc', 'Seçim aracına dön'],
    ['Del', 'Seçili nesneyi sil'], ['Ok tuşları (seçiliyken)', 'Nesneyi kaydır (Shift: 10 pt)'], ['Ctrl+C / X / V / D', 'Kopyala / Kes / Yapıştır / Çoğalt'],
    ['F4', 'Sol panel'], ['F11', 'Tam ekran'], ['Ctrl+H', 'Okuma modu'], ['Ctrl+D', 'Belge özellikleri'], ['Ctrl+B', 'Yer imi ekle'],
  ];
  const t = h('table', { style: { borderCollapse: 'collapse', width: '100%' } });
  for (const [k, l] of rows) t.append(h('tr', {}, h('td', { style: { padding: '3px 12px 3px 0', whiteSpace: 'nowrap', fontFamily: 'monospace' } }, k), h('td', { style: { padding: '3px 0' } }, l)));
  dialog({ title: 'Klavye kısayolları', body: t, width: 560 });
}

function aboutDialog() {
  const body = h('div', { style: { lineHeight: 1.6 } });
  body.innerHTML = `<b>PDFView</b> ${esc(typeof __PV_VERSION__ !== 'undefined' ? __PV_VERSION__ : '')}<br>Kurulumsuz, internetsiz PDF görüntüleyici ve düzenleyici.<br><br>
  <b>Kullanılan açık kaynak bileşenler</b><br>
  pdf.js (Apache-2.0) · pdf-lib / @cantoo/pdf-lib (MIT) · @cantoo/fontkit (MIT) · fflate (MIT) · lucide simgeleri (ISC) · Tesseract.js (Apache-2.0) · node-forge (BSD-3 / GPL-2 çift lisans; BSD seçildi) ·
  Liberation yazı tipleri (SIL OFL 1.1) · Dancing Script, Great Vibes (SIL OFL 1.1)`;
  dialog({ title: 'Hakkında', body, width: 520 });
}

// ---------------- tema, tam ekran ----------------
function initTheme() {
  setTheme(store.get('theme', matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  $('#btnTheme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  store.set('theme', t);
  $('#btnTheme').innerHTML = ic(t === 'dark' ? 'sun' : 'moon', 18);
  $('#btnTheme').title = t === 'dark' ? 'Aydınlık tema' : 'Karanlık tema';
}
let full = false;
async function toggleFull() { full = await host.fullscreen(!full); }
let reading = null;
function readingMode() {
  const ids = ['#menubar', '#tabbar', '#toolbar', '#subbar', '#leftrail', '#rightrail', '#leftpanel', '#rightpanel', '#statusbar', '#lpSplit', '#rpSplit'];
  if (reading) { for (const [id, hid] of reading) $(id).hidden = hid; reading = null; }
  else { reading = ids.map((id) => [id, $(id).hidden]); for (const id of ids) $(id).hidden = true; toast('Okuma modu — çıkmak için Ctrl+H ya da Esc'); }
  window.dispatchEvent(new Event('resize'));
}

// ---------------- klavye ----------------
function initKeys() {
  document.addEventListener('keydown', (e) => {
    const tg = e.target;
    const typing = tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable);
    if (document.querySelector('#overlay .dialog')) return;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    const v = app.view, d = app.doc;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (ctrl) {
      if (k === 'o') { stop(); app.openDialog(); return; }
      if (k === 'n') { stop(); app.newBlank(); return; }
      if (k === 'tab') { stop(); cycleTab(e.shiftKey ? -1 : 1); return; }
      if (k === 'k') { stop(); prefsDialog(); return; }
      if (!d) return;
      if (k === 's') { stop(); app.save(d, { as: e.shiftKey }); return; }
      if (k === 'p') { stop(); printer.printDialog(app); return; }
      if (k === 'w') { stop(); app.closeDoc(d); return; }
      if (k === 'f') { stop(); if (e.shiftKey) panels.showLeft('search'); else openFind(); return; }
      if (k === 'g') { stop(); goToPage(); return; }
      if (k === 'd') { stop(); if (d.selection.size) { app.copySelected(false); app.paste(); } else info.propertiesDialog(app); return; }
      if (k === 'b') { stop(); panels.addBookmark(app); return; }
      if (k === 'h') { stop(); readingMode(); return; }
      if (typing) return;
      if (k === 'z' && !e.shiftKey) { stop(); app.undo(); return; }
      if (k === 'y' || (k === 'z' && e.shiftKey)) { stop(); app.redo(); return; }
      if (k === 'c' && d.selection.size) { stop(); app.copySelected(false); return; }
      if (k === 'x' && d.selection.size) { stop(); app.copySelected(true); return; }
      if (k === 'v' && app.clipboard) { stop(); app.paste(); return; }
      if (k === 'a') { stop(); selectAll(); return; }
      if (e.shiftKey && (k === '+' || k === '=' || e.code === 'Equal' || e.code === 'NumpadAdd')) { stop(); v.rotate(90); return; }
      if (e.shiftKey && (k === '-' || k === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract')) { stop(); v.rotate(-90); return; }
      if (k === '+' || k === '=' || e.code === 'NumpadAdd') { stop(); v.zoomBy(1.2); return; }
      if (k === '-' || e.code === 'NumpadSubtract') { stop(); v.zoomBy(1 / 1.2); return; }
      if (k === '0') { stop(); v.setScale('page-fit'); return; }
      if (k === '1') { stop(); v.setScale(1); return; }
      if (k === '2') { stop(); v.setScale('page-width'); return; }
      return;
    }
    if (e.key === 'F1') { stop(); shortcutsDialog(); return; }
    if (e.key === 'F11') { stop(); toggleFull(); return; }
    if (e.key === 'F4') { stop(); panels.toggleLeft(); return; }
    if (typing || !d) return;
    if (e.key === 'Escape') {
      if (reading) { readingMode(); return; }
      if (app.ix.placing) { app.ix.cancelPlacing(); return; }
      if (app.ix.poly) { app.ix.finishPolygon(v, false); return; }
      if (!$('#findbar').hidden) { closeFind(); return; }
      if (d.selection.size) { d.selection.clear(); app.selectionChanged(); return; }
      if (app.tool !== 'select') { app.setTool('select'); if (app.mode === 'edit') edittext.stop(app); return; }
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && d.selection.size) { stop(); app.deleteSelected(); return; }
    if (d.selection.size && e.key.startsWith('Arrow')) {
      stop(); const s = e.shiftKey ? 10 : 1;
      const rot = v.viewer.pagesRotation;
      let dx = e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0, dy = e.key === 'ArrowUp' ? s : e.key === 'ArrowDown' ? -s : 0;
      for (let r = 0; r < rot; r += 90) [dx, dy] = [-dy, dx];
      app.nudge(dx, dy); return;
    }
    if (e.key === ' ' && !e.repeat && !app.spaceHand) {
      app.spaceHand = true; v.spaceDown = true; v.scroller.classList.add('hand');
      const up = (ev) => { if (ev.key === ' ') { app.spaceHand = false; v.spaceDown = false; v.setHand(app.tool === 'hand'); removeEventListener('keyup', up); if (!app.spaceMoved) { v.scroller.scrollBy(0, (e.shiftKey ? -1 : 1) * v.scroller.clientHeight * 0.9); } app.spaceMoved = false; } };
      app.spaceMoved = false;
      const mv = () => { app.spaceMoved = true; };
      v.scroller.addEventListener('pointerdown', mv, { once: true });
      addEventListener('keyup', up); stop(); return;
    }
    if (e.key === ' ') { stop(); return; }
    const scrollBased = v.viewer && (v.viewer.scrollMode === ScrollMode.PAGE);
    if (e.key === 'ArrowRight' && (scrollBased || v.scroller.scrollWidth <= v.scroller.clientWidth + 2)) { stop(); v.page = v.page + 1; return; }
    if (e.key === 'ArrowLeft' && (scrollBased || v.scroller.scrollWidth <= v.scroller.clientWidth + 2)) { stop(); v.page = v.page - 1; return; }
    if (e.key === 'PageDown' && scrollBased) { stop(); v.page = v.page + 1; return; }
    if (e.key === 'PageUp' && scrollBased) { stop(); v.page = v.page - 1; return; }
    if (e.key === 'Home') { stop(); v.page = 1; return; }
    if (e.key === 'End') { stop(); v.page = d.pageCount; return; }
    const map = { v: 'select', h: 'hand', u: 'highlight', s: 'note', p: 'ink', t: 'text' };
    if (!e.altKey && map[k]) {
      stop();
      const t = map[k];
      if (t === 'select' || t === 'hand') app.setTool(t); else quickTool(t);
    }
  }, true);
  window.addEventListener('beforeunload', (e) => { if (app.docs.some((d) => d.dirty)) { e.preventDefault(); e.returnValue = ''; } });
}

export { renderSubbar, updateToolbar };
