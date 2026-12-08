// Form hazırlama: metin alanı, onay kutusu, seçenek düğmesi, açılır liste, liste kutusu, tarih, imza alanı, düğme.
// Alanlar düzenlenirken modelde durur; kaydederken gerçek AcroForm alanlarına dönüştürülür (pdf-lib).
// Varolan formlar pdf.js form katmanıyla doldurulur; girilen değerler kaydedilir.
import { PDFName, PDFString, PDFHexString, PDFNumber, PDFDict, PDFArray, PDFBool, TextAlignment, rgb as pdfRgb } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { h, dialog, toast, busy, alertBox } from '../ui/dom.js';
import { fontBytes } from '../core/pdfjs.js';
import { uid } from '../core/doc.js';
import { normRect, nowIso, hexToRgb } from '../annot/util.js';
import { pageItems } from './text.js';

const LABEL = { text: 'Metin alanı', checkbox: 'Onay kutusu', radio: 'Seçenek düğmesi', combo: 'Açılır liste', list: 'Liste kutusu', date: 'Tarih alanı', signature: 'İmza alanı', button: 'Düğme' };

function uniqueName(app, base) {
  const names = new Set(app.doc.model.objs.filter((o) => o.type === 'field').map((o) => o.name));
  let i = 1; while (names.has(base + i)) i++;
  return base + i;
}

export async function editField(app, o) {
  if (!o.name) o.name = uniqueName(app, { text: 'Metin', checkbox: 'Onay', radio: 'Seçenek', combo: 'Liste', list: 'Liste', date: 'Tarih', signature: 'İmza', button: 'Düğme' }[o.ftype] || 'Alan');
  const name = h('input', { type: 'text', value: o.name });
  const tip = h('input', { type: 'text', value: o.tooltip || '' });
  const req = h('input', { type: 'checkbox', checked: !!o.required });
  const ro = h('input', { type: 'checkbox', checked: !!o.readOnly });
  const multi = h('input', { type: 'checkbox', checked: !!o.multiline });
  const maxLen = h('input', { type: 'number', min: '0', value: o.maxLen || '' });
  const def = h('input', { type: 'text', value: o.value || '' });
  const fs = h('input', { type: 'number', min: '0', max: '72', value: o.fontSize ?? 0, title: '0 = otomatik' });
  const opts = h('textarea', { style: { height: '90px' } }); opts.value = (o.options || ['Seçenek 1', 'Seçenek 2']).join('\n');
  const group = h('input', { type: 'text', value: o.group || 'Grup1' });
  const exportV = h('input', { type: 'text', value: o.exportValue || 'Evet' });
  const align = h('select', {}, h('option', { value: '0' }, 'Sola'), h('option', { value: '1' }, 'Ortala'), h('option', { value: '2' }, 'Sağa'));
  align.value = String(o.q || 0);
  for (const e of [name, tip, maxLen, def, fs, opts, group, exportV]) e.onkeydown = (ev) => ev.stopPropagation();
  const row = (l, e) => h('div', { class: 'row' }, h('label', {}, l), e);
  const t = o.ftype;
  const body = h('div', {}, row('Tür', h('b', {}, LABEL[t])), row('Alan adı', name), row('İpucu', tip),
    t === 'radio' ? row('Grup adı', group) : null,
    (t === 'checkbox' || t === 'radio') ? row('Dışa aktarma değeri', exportV) : null,
    (t === 'combo' || t === 'list') ? row('Seçenekler (her satıra bir)', opts) : null,
    (t === 'text' || t === 'date' || t === 'combo') ? row('Varsayılan değer', def) : null,
    t === 'text' ? row('En fazla karakter', maxLen) : null,
    t === 'text' ? h('label', { class: 'chk' }, multi, 'Çok satırlı') : null,
    (t === 'text' || t === 'date' || t === 'combo' || t === 'list') ? row('Yazı boyutu', fs) : null,
    (t === 'text' || t === 'date') ? row('Hizalama', align) : null,
    h('label', { class: 'chk' }, req, 'Zorunlu'), h('label', { class: 'chk' }, ro, 'Salt okunur'),
    t === 'date' ? h('div', { class: 'hint' }, 'Tarih biçimi: GG.AA.YYYY') : null);
  const r = await dialog({ title: 'Alan özellikleri', body, buttons: [{ label: 'Alanı sil', value: 'del' }, { label: 'Vazgeç', value: null }, { label: 'Tamam', primary: true, value: 'ok' }] });
  if (r === 'del') { app.doc.change('Alanı sil', (m) => { m.objs = m.objs.filter((x) => x.id !== o.id); }); return; }
  if (r !== 'ok') { if (!app.doc.getObj(o.id).name) app.updateObj(o.id, { name: o.name }, 'Alan'); return; }
  const dup = app.doc.model.objs.find((x) => x.type === 'field' && x.id !== o.id && x.name === name.value.trim() && !(t === 'radio' && x.ftype === 'radio'));
  if (dup) { alertBox('Ad kullanılıyor', 'Bu alan adı başka bir alanda kullanılıyor.'); return; }
  app.updateObj(o.id, { name: name.value.trim() || o.name, tooltip: tip.value, required: req.checked, readOnly: ro.checked, multiline: multi.checked, maxLen: +maxLen.value || 0, value: def.value, fontSize: +fs.value || 0, options: opts.value.split('\n').map((x) => x.trim()).filter(Boolean), group: group.value.trim() || 'Grup1', exportValue: exportV.value.trim() || 'Evet', q: +align.value }, 'Alan özellikleri');
}

// kaydederken: model alanlarını AcroForm alanlarına çevir
export async function bakeFields(lib, objs) {
  const fields = objs.filter((o) => o.type === 'field');
  if (!fields.length) return;
  lib.registerFontkit(fontkit);
  const form = lib.getForm();
  const font = await lib.embedFont(fontBytes('LiberationSans-Regular'), { subset: false });
  const pages = lib.getPages();
  const radios = new Map();
  for (const o of fields) {
    const r = normRect(o.rect); const page = pages[o.page];
    const opt = { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], font, borderColor: pdfRgb(0.45, 0.55, 0.75), borderWidth: 1, backgroundColor: pdfRgb(1, 1, 1) };
    let f;
    try {
      switch (o.ftype) {
        case 'text': case 'date': {
          f = form.createTextField(o.name);
          if (o.multiline) f.enableMultiline();
          if (o.maxLen) f.setMaxLength(o.maxLen);
          if (o.value) f.setText(o.value);
          f.setAlignment(o.q === 1 ? TextAlignment.Center : o.q === 2 ? TextAlignment.Right : TextAlignment.Left);
          f.addToPage(page, opt);
          if (o.fontSize) f.setFontSize(o.fontSize);
          if (o.ftype === 'date') {
            const ctx = lib.context;
            const aa = ctx.obj({ F: ctx.obj({ S: 'JavaScript', JS: PDFString.of('AFDate_FormatEx("dd.mm.yyyy");') }), K: ctx.obj({ S: 'JavaScript', JS: PDFString.of('AFDate_KeystrokeEx("dd.mm.yyyy");') }) });
            f.acroField.dict.set(PDFName.of('AA'), aa);
          }
          break;
        }
        case 'checkbox': f = form.createCheckBox(o.name); f.addToPage(page, opt); break;
        case 'radio': {
          let g = radios.get(o.group);
          if (!g) { g = form.createRadioGroup(o.group || o.name); radios.set(o.group, g); }
          g.addOptionToPage(o.exportValue || o.name, page, opt);
          f = g;
          break;
        }
        case 'combo': { f = form.createDropdown(o.name); f.addOptions(o.options || []); if (o.value) { try { f.select(o.value); } catch {} } f.addToPage(page, opt); if (o.fontSize) f.setFontSize(o.fontSize); break; }
        case 'list': { f = form.createOptionList(o.name); f.addOptions(o.options || []); f.addToPage(page, opt); if (o.fontSize) f.setFontSize(o.fontSize); break; }
        case 'button': { f = form.createButton(o.name); f.addToPage(o.value || o.name, page, opt); break; }
        case 'signature': {
          const ctx = lib.context;
          const w = ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFHexString.fromText(o.name), Rect: [r[0], r[1], r[2], r[3]], F: 4, P: page.ref, MK: ctx.obj({ BC: [0.45, 0.55, 0.75] }) });
          const ref = ctx.register(w);
          page.node.addAnnot(ref);
          form.acroForm.addField(ref);
          continue;
        }
      }
    } catch (e) { console.warn('alan', o.name, e); continue; }
    if (f && f.acroField) {
      if (o.required) f.enableRequired && f.enableRequired();
      if (o.readOnly) f.enableReadOnly && f.enableReadOnly();
      if (o.tooltip) f.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(o.tooltip));
    }
  }
  try { form.updateFieldAppearances(font); } catch (e) { console.warn(e); }
}

// metindeki "_____" ve "[ ]" kalıplarından alan öner
export async function autoDetect(app) {
  const d = app.doc;
  const objs = [];
  await busy('Alanlar aranıyor…', async (prog) => {
    for (let i = 0; i < d.pageCount; i++) {
      const page = await d.pdf.getPage(i + 1);
      for (const it of await pageItems(page, { fonts: false })) {
        if (Math.abs(it.angle) > 2) continue;
        const re = /_{4,}|\.{8,}|…{3,}/g; let m;
        while ((m = re.exec(it.str))) {
          const n = Math.max(1, it.str.length), cw = it.w / n;
          const x0 = it.x + m.index * cw, x1 = it.x + (m.index + m[0].length) * cw;
          objs.push({ id: uid(), type: 'field', ftype: 'text', page: i, rect: [x0, it.y - it.size * 0.25, x1, it.y + it.size * 1.05], name: '', author: app.author, date: nowIso() });
        }
        const re2 = /[☐□❑]|\[\s?\]/g;
        while ((m = re2.exec(it.str))) {
          const n = Math.max(1, it.str.length), cw = it.w / n, x0 = it.x + m.index * cw;
          objs.push({ id: uid(), type: 'field', ftype: 'checkbox', page: i, rect: [x0, it.y - it.size * 0.15, x0 + it.size * 0.95, it.y + it.size * 0.8], name: '', author: app.author, date: nowIso() });
        }
      }
      prog((i + 1) / d.pageCount);
    }
  });
  if (!objs.length) { toast('Alan bulunamadı. Araç çubuğundaki alan araçlarıyla çizin.'); return; }
  let k = 0;
  for (const o of objs) o.name = (o.ftype === 'text' ? 'Metin' : 'Onay') + (++k);
  d.change(`${objs.length} form alanı`, (m) => m.objs.push(...objs));
  toast(`${objs.length} alan eklendi; çift tıklayarak özelliklerini düzenleyin`, 'ok');
}

export async function preview(app) {
  const d = app.doc;
  const out = await busy('Önizleme hazırlanıyor…', () => d.buildOutput());
  const nd = await app.openBytes({ name: d.name.replace(/\.pdf$/i, '') + ' (form önizleme).pdf', bytes: out });
  if (nd) toast('Form önizlemesi yeni sekmede açıldı; alanlar doldurulabilir');
}
void PDFNumber; void PDFDict; void PDFArray; void PDFBool; void hexToRgb;
