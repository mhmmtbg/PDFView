// Güvenlik: parolayla şifreleme (AES-256 / AES-128), izin kısıtlamaları, güvenliği kaldırma, gizli bilgi temizliği
import { PDFName, PDFDict, PDFArray, PDFRef } from '@cantoo/pdf-lib';
import { h, dialog, toast, alertBox, busy } from '../ui/dom.js';

export async function encryptDialog(app, { restrictOnly = false } = {}) {
  const d = app.doc;
  const S = d.security || {};
  const P = S.permissions || {};
  const openPw = h('input', { type: 'checkbox', checked: restrictOnly ? false : !!S.userPassword || !d.security });
  const pw1 = h('input', { type: 'password', autocomplete: 'new-password', value: S.userPassword || '' });
  const pw2 = h('input', { type: 'password', autocomplete: 'new-password', value: S.userPassword || '' });
  const restrict = h('input', { type: 'checkbox', checked: restrictOnly || !!S.permissions });
  const op1 = h('input', { type: 'password', autocomplete: 'new-password', value: S.ownerPassword && S.ownerPassword !== S.userPassword ? S.ownerPassword : '' });
  const op2 = h('input', { type: 'password', autocomplete: 'new-password', value: op1.value });
  const print = h('select', {}, h('option', { value: 'highResolution' }, 'Yüksek çözünürlük'), h('option', { value: 'lowResolution' }, 'Düşük çözünürlük (150 dpi)'), h('option', { value: 'none' }, 'İzin verilmez'));
  print.value = P.printing === false ? 'none' : P.printing || 'highResolution';
  const changes = h('select', {}, h('option', { value: 'none' }, 'İzin verilmez'), h('option', { value: 'assembly' }, 'Sayfa ekleme, silme, döndürme'), h('option', { value: 'forms' }, 'Form doldurma ve imzalama'), h('option', { value: 'comments' }, 'Yorum, form doldurma ve imzalama'), h('option', { value: 'all' }, 'Sayfa ayıklama dışında her şey'));
  changes.value = P.modifying ? 'all' : P.annotating ? 'comments' : P.fillingForms ? 'forms' : P.documentAssembly ? 'assembly' : 'none';
  const copy = h('input', { type: 'checkbox', checked: P.copying ?? false });
  const access = h('input', { type: 'checkbox', checked: P.contentAccessibility ?? true });
  const algo = h('select', {}, h('option', { value: 'AES-256' }, 'AES 256 bit (Acrobat X ve sonrası)'), h('option', { value: 'AES-128' }, 'AES 128 bit (Acrobat 7 ve sonrası)'));
  algo.value = S.algorithm || 'AES-256';
  for (const e of [pw1, pw2, op1, op2]) e.onkeydown = (ev) => ev.stopPropagation();
  const row = (l, e) => h('div', { class: 'row' }, h('label', {}, l), e);
  const openBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, row('Parola', pw1), row('Parola (tekrar)', pw2));
  const permBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, row('İzin parolası', op1), row('İzin parolası (tekrar)', op2), row('Yazdırma', print), row('Değişiklik', changes), h('label', { class: 'chk' }, copy, 'Metin, görsel ve diğer içeriğin kopyalanmasına izin ver'), h('label', { class: 'chk' }, access, 'Ekran okuyucular için metin erişimine izin ver'));
  const sync = () => { openBox.hidden = !openPw.checked; permBox.hidden = !restrict.checked; };
  openPw.onchange = restrict.onchange = sync; sync();
  const body = h('div', {},
    h('fieldset', {}, h('legend', {}, h('label', { class: 'chk' }, openPw, 'Belgeyi açmak için parola iste')), openBox),
    h('fieldset', {}, h('legend', {}, h('label', { class: 'chk' }, restrict, 'Düzenleme ve yazdırmayı kısıtla')), permBox),
    row('Şifreleme', algo),
    h('div', { class: 'hint' }, 'Güvenlik ayarları belge kaydedildiğinde uygulanır. Parolayı unutursanız belge açılamaz.'));
  if (!(await dialog({ title: restrictOnly ? 'Düzenlemeyi kısıtla' : 'Parola ile koru', body, width: 560, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Uygula', primary: true, action: () => {
    if (openPw.checked && !pw1.value) { alertBox('Parola gerekli', 'Açma parolası boş olamaz.'); return false; }
    if (openPw.checked && pw1.value !== pw2.value) { alertBox('Parolalar eşleşmiyor', 'Açma parolası ve tekrarı aynı olmalı.'); return false; }
    if (restrict.checked && !op1.value) { alertBox('Parola gerekli', 'İzin parolası boş olamaz.'); return false; }
    if (restrict.checked && op1.value !== op2.value) { alertBox('Parolalar eşleşmiyor', 'İzin parolası ve tekrarı aynı olmalı.'); return false; }
    if (openPw.checked && restrict.checked && op1.value === pw1.value) { alertBox('Parolalar aynı', 'Açma parolası ile izin parolası farklı olmalı.'); return false; }
    if (!openPw.checked && !restrict.checked) { alertBox('Seçim yok', 'En az bir koruma seçin.'); return false; }
    return true;
  } }] }))) return;
  const c = changes.value;
  const perms = restrict.checked ? {
    printing: print.value === 'none' ? false : print.value,
    modifying: c === 'all', annotating: c === 'comments' || c === 'all', fillingForms: c !== 'none' && c !== 'assembly', documentAssembly: c === 'assembly' || c === 'all',
    copying: copy.checked, contentAccessibility: access.checked,
  } : null;
  const own = restrict.checked ? op1.value : (pw1.value + '\u0001' + Math.random().toString(36).slice(2));
  d.security = { userPassword: openPw.checked ? pw1.value : '', ownerPassword: own, permissions: perms || { printing: 'highResolution', modifying: true, copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: true }, algorithm: algo.value };
  d.setDirty(true);
  toast('Güvenlik kaydederken uygulanacak. Şimdi kaydetmek için Ctrl+S.', 'ok', 5000);
}

export async function removeSecurity(app) {
  const d = app.doc;
  if (!d.security) { toast('Bu belgede kaldırılacak güvenlik yok'); return; }
  d.security = null; d.setDirty(true);
  toast('Güvenlik kaydederken kaldırılacak');
}

export async function sanitizeDialog(app) {
  const d = app.doc;
  const cb = (t, on = true) => { const i = h('input', { type: 'checkbox', checked: on }); return [i, h('label', { class: 'chk' }, i, t)]; };
  const [meta, l1] = cb('Belge bilgileri ve XMP meta verisi (yazar, başlık, yazılım…)');
  const [js, l2] = cb('JavaScript ve açılış eylemleri');
  const [att, l3] = cb('Gömülü dosyalar (ekler)');
  const [com, l4] = cb('Yorumlar ve işaretlemeler', false);
  const [frm, l5] = cb('Form alanları (değerleri sayfaya düzleştirmeden siler)', false);
  const [lnk, l6] = cb('Bağlantılar', false);
  const [bm, l7] = cb('Yer imleri', false);
  const [hid, l8] = cb('Gizli katmanlar (görünmeyen isteğe bağlı içerik)', false);
  const [thumb, l9] = cb('Gömülü küçük resimler ve uygulama verileri');
  const body = h('div', {}, h('div', { class: 'hint' }, 'Seçilen öğeler belgeden kalıcı olarak kaldırılır (geri al ile geri getirilebilir, kaydedince değil).'), l1, l2, l3, l4, l5, l6, l7, l8, l9);
  if (!(await dialog({ title: 'Gizli bilgileri temizle', body, width: 520, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Temizle', primary: true, value: true }] }))) return;
  await busy('Temizleniyor…', () => d.mutate('Gizli bilgileri temizle', (lib) => {
    const ctx = lib.context;
    if (meta.checked) {
      lib.catalog.delete(PDFName.of('Metadata'));
      const info = lib.getInfoDict();
      for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate']) info.delete(PDFName.of(k));
      for (const k of [...info.keys()]) info.delete(k);
      for (const p of lib.getPages()) p.node.delete(PDFName.of('Metadata'));
    }
    const names = lib.catalog.lookup(PDFName.of('Names'));
    if (js.checked) {
      lib.catalog.delete(PDFName.of('OpenAction')); lib.catalog.delete(PDFName.of('AA'));
      if (names instanceof PDFDict) names.delete(PDFName.of('JavaScript'));
      for (const p of lib.getPages()) p.node.delete(PDFName.of('AA'));
    }
    if (att.checked && names instanceof PDFDict) names.delete(PDFName.of('EmbeddedFiles'));
    if (bm.checked) lib.catalog.delete(PDFName.of('Outlines'));
    if (thumb.checked) { lib.catalog.delete(PDFName.of('PieceInfo')); for (const p of lib.getPages()) { p.node.delete(PDFName.of('Thumb')); p.node.delete(PDFName.of('PieceInfo')); } }
    if (frm.checked) lib.catalog.delete(PDFName.of('AcroForm'));
    for (const p of lib.getPages()) {
      const an = p.node.Annots(); if (!an) continue;
      const keep = [];
      for (let i = 0; i < an.size(); i++) {
        const ref = an.get(i); const a = ref instanceof PDFRef ? ctx.lookup(ref) : ref;
        if (!(a instanceof PDFDict)) continue;
        const st = a.get(PDFName.of('Subtype')); const s = st ? st.asString() : '';
        if (com.checked && !['/Link', '/Widget', '/Popup'].includes(s)) continue;
        if (com.checked && s === '/Popup') continue;
        if (frm.checked && s === '/Widget') continue;
        if (lnk.checked && s === '/Link') continue;
        if (att.checked && s === '/FileAttachment') continue;
        if (js.checked) { a.delete(PDFName.of('AA')); const A = a.lookup(PDFName.of('A')); if (A instanceof PDFDict && A.get(PDFName.of('S')) && A.get(PDFName.of('S')).asString() === '/JavaScript') a.delete(PDFName.of('A')); }
        keep.push(ref);
      }
      if (keep.length !== an.size()) p.node.set(PDFName.of('Annots'), ctx.obj(keep));
    }
    if (hid.checked) {
      const oc = lib.catalog.lookup(PDFName.of('OCProperties'));
      if (oc instanceof PDFDict) toast('Gizli katmanların içeriği sayfa içeriğinde kalır; katman bilgisi kaldırıldı', '', 5000), lib.catalog.delete(PDFName.of('OCProperties'));
    }
  }));
  if (com.checked) d.change('Yorumları temizle', (m) => { m.objs = m.objs.filter((o) => !['highlight', 'underline', 'strike', 'squiggly', 'note', 'ink', 'line', 'arrow', 'rect', 'ellipse', 'polygon', 'freetext', 'stamp'].includes(o.type)); });
  toast('Temizlendi. Kaydetmeyi unutmayın.', 'ok');
}
void PDFArray;
