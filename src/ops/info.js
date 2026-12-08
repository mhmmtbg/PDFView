// Belge özellikleri, belge karşılaştırma, ölçüm
import { PDFName, PDFDict } from '@cantoo/pdf-lib';
import { h, dialog, toast, busy, alertBox, esc } from '../ui/dom.js';
import { pageText } from './text.js';

const fmt = (b) => b > 1048576 ? (b / 1048576).toFixed(2) + ' MB' : (b / 1024).toFixed(1) + ' KB';

export async function propertiesDialog(app) {
  const d = app.doc;
  const meta = await d.pdf.getMetadata().catch(() => ({ info: {} }));
  const I = meta.info || {};
  const inp = (v) => { const e = h('input', { type: 'text', value: v || '' }); e.onkeydown = (ev) => ev.stopPropagation(); return e; };
  const title = inp(I.Title), author = inp(I.Author), subject = inp(I.Subject), keywords = inp(I.Keywords);
  const p1 = await d.pdf.getPage(1); const [x0, y0, x1, y1] = p1.view;
  const mm = (v) => (v / 72 * 25.4).toFixed(0);
  const fonts = new Set();
  try {
    for (let i = 0; i < Math.min(d.pageCount, 30); i++) {
      const pg = await d.pdf.getPage(i + 1); await pg.getOperatorList();
      for (const it of (await pg.getTextContent()).items) { try { const f = pg.commonObjs.get(it.fontName); if (f && f.name) fonts.add(f.name.replace(/^[A-Z]{6}\+/, '') + (f.isType3Font ? ' (Type3)' : '') + (f.missingFile ? ' — gömülü değil' : '')); } catch {} }
    }
  } catch {}
  const pdfDate = (s) => { if (!s) return '-'; const m = /D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(s); return m ? `${m[3] || '01'}.${m[2] || '01'}.${m[1]} ${m[4] || '00'}:${m[5] || '00'}` : s; };
  const row = (l, e) => h('div', { class: 'row' }, h('label', {}, l), typeof e === 'string' ? h('span', { style: { userSelect: 'text' } }, e) : e);
  const body = h('div', {},
    h('fieldset', {}, h('legend', {}, 'Açıklama'), row('Başlık', title), row('Yazar', author), row('Konu', subject), row('Anahtar sözcükler', keywords)),
    h('fieldset', {}, h('legend', {}, 'Dosya'),
      row('Dosya', d.path || d.name), row('Boyut', fmt(d.bytes.length)), row('Sayfa sayısı', String(d.pageCount)), row('Sayfa boyutu', `${mm(x1 - x0)} × ${mm(y1 - y0)} mm (${((x1 - x0) / 72).toFixed(2)} × ${((y1 - y0) / 72).toFixed(2)} in)`),
      row('PDF sürümü', I.PDFFormatVersion || '-'), row('Oluşturan', I.Creator || '-'), row('Üreten', I.Producer || '-'),
      row('Oluşturulma', pdfDate(I.CreationDate)), row('Değiştirilme', pdfDate(I.ModDate)),
      row('Hızlı web görünümü', I.IsLinearized ? 'Evet' : 'Hayır'), row('Etiketli PDF', (await d.pdf.getMarkInfo().catch(() => null))?.Marked ? 'Evet' : 'Hayır'),
      row('Güvenlik', d.security ? 'Parola korumalı (kaydederken uygulanır)' : I.EncryptFilterName ? 'Şifreli' : 'Yok'),
      row('Form', I.IsAcroFormPresent ? 'Var' : 'Yok')),
    h('fieldset', {}, h('legend', {}, `Yazı tipleri (ilk 30 sayfa, ${fonts.size})`), h('div', { style: { maxHeight: '120px', overflow: 'auto', fontSize: '12px', userSelect: 'text' } }, ...[...fonts].sort().map((f) => h('div', {}, f)))));
  const ok = await dialog({ title: 'Belge özellikleri', body, width: 620, buttons: [{ label: 'Kapat', value: false }, { label: 'Kaydet', primary: true, value: true }] });
  if (!ok) return;
  if (title.value === (I.Title || '') && author.value === (I.Author || '') && subject.value === (I.Subject || '') && keywords.value === (I.Keywords || '')) return;
  await d.mutate('Belge özellikleri', (lib) => {
    lib.setTitle(title.value, { showInWindowTitleBar: !!title.value }); lib.setAuthor(author.value); lib.setSubject(subject.value);
    lib.setKeywords(keywords.value ? keywords.value.split(/[,;]\s*/) : []);
  });
  toast('Özellikler güncellendi');
}

// iki belgeyi sayfa sayfa metin olarak karşılaştır; görsel farklar için yan yana görünüm
export async function compareDialog(app) {
  const docs = app.docs;
  if (docs.length < 2) { alertBox('Karşılaştırma', 'Karşılaştırmak için iki belge açın.'); return; }
  const a = h('select', {}, ...docs.map((d, i) => h('option', { value: i, selected: d === app.doc }, d.name)));
  const b = h('select', {}, ...docs.map((d, i) => h('option', { value: i, selected: d !== app.doc && i === docs.findIndex((x) => x !== app.doc) }, d.name)));
  const row = (l, e) => h('div', { class: 'row' }, h('label', {}, l), e);
  if (!(await dialog({ title: 'Belgeleri karşılaştır', body: h('div', {}, row('Eski', a), row('Yeni', b)), buttons: [{ label: 'Vazgeç', value: false }, { label: 'Karşılaştır', primary: true, value: true }] }))) return;
  const A = docs[+a.value], B = docs[+b.value];
  const out = h('div', { style: { maxHeight: '60vh', overflow: 'auto', fontSize: '13px', userSelect: 'text' } });
  let changes = 0;
  await busy('Karşılaştırılıyor…', async (prog) => {
    const n = Math.max(A.pageCount, B.pageCount);
    for (let i = 0; i < n; i++) {
      const ta = i < A.pageCount ? await pageText(await A.pdf.getPage(i + 1)) : '';
      const tb = i < B.pageCount ? await pageText(await B.pdf.getPage(i + 1)) : '';
      if (ta === tb) { prog((i + 1) / n); continue; }
      const diff = lineDiff(ta.split('\n'), tb.split('\n'));
      const box = h('div', { style: { borderBottom: '1px solid var(--line)', padding: '6px 0' } }, h('b', {}, `Sayfa ${i + 1}`));
      for (const [op, t] of diff) {
        if (op === '=') continue;
        changes++;
        box.append(h('div', { style: { background: op === '+' ? 'rgba(38,142,108,.15)' : 'rgba(215,55,63,.15)', padding: '1px 6px', whiteSpace: 'pre-wrap' } }, (op === '+' ? '+ ' : '− ') + t));
      }
      out.append(box);
      prog((i + 1) / n);
    }
  });
  if (!changes) out.append(h('div', { class: 'empty' }, 'Metin farkı bulunamadı.'));
  out.prepend(h('div', { class: 'hint' }, `${A.name} → ${B.name} · ${changes} değişen satır. Kırmızı: silinen, yeşil: eklenen.`));
  const r = await dialog({ title: 'Karşılaştırma sonucu', body: out, width: 760, buttons: [{ label: 'Yan yana göster', value: 'split' }, { label: 'Kapat', primary: true, value: null }] });
  if (r === 'split') { app.activate(A); if (app.split) app.closeSplit(); app.toggleSplit(B); }
}

function lineDiff(a, b) {
  const n = a.length, m = b.length;
  if (n * m > 4e6) return [...a.map((t) => ['-', t]), ...b.map((t) => ['+', t])];
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { out.push(['=', a[i]]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push(['-', a[i++]]); else out.push(['+', b[j++]]); }
  while (i < n) out.push(['-', a[i++]]); while (j < m) out.push(['+', b[j++]]);
  return out;
}

// ölçüm: çizgi aracıyla çizilen her çizgiye uzunluğu yorum olarak yazılır
export function measureTool(app) {
  app.measure = true;
  app.setMode('comment', true);
  app.setTool('line');
  toast('Ölçmek için sayfada sürükleyin. Uzunluk çizginin yorumuna yazılır (Esc: bitir).');
  const off = app.doc.on((what) => {
    if (what !== 'model' || !app.measure) return;
    const o = app.doc.model.objs[app.doc.model.objs.length - 1];
    if (o && o.type === 'line' && !o.contents) {
      const L = Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
      const txt = `${(L / 72 * 25.4).toFixed(1)} mm (${(L / 72).toFixed(2)} in)`;
      o.contents = 'Uzunluk: ' + txt;
      toast('Uzunluk: ' + txt, 'ok', 5000);
    }
  });
  const unsub = () => { app.measure = false; off(); };
  const t = setInterval(() => { if (app.tool !== 'line') { unsub(); clearInterval(t); } }, 500);
}
void PDFName; void PDFDict; void esc;
