// Yazdırma: sayfalar seçilen çözünürlükte görüntüye çizilir ve sistemin yazdırma penceresi açılır
import { h, dialog, busy, alertBox, $, store } from '../ui/dom.js';
import { openPdf } from '../core/pdfjs.js';
import { parseRange } from './pages.js';
import { renderPageCanvas } from './convert.js';

export async function printDialog(app) {
  const d = app.doc; if (!d) return;
  const S = store.get('print', { dpi: 200, ann: true, fit: 'fit' });
  const which = h('select', {}, h('option', { value: 'all' }, 'Tümü'), h('option', { value: 'cur' }, 'Geçerli sayfa'), h('option', { value: 'range' }, 'Sayfalar:'));
  const rng = h('input', { type: 'text', value: '1-' + d.pageCount });
  rng.onkeydown = (e) => e.stopPropagation();
  const subset = h('select', {}, h('option', { value: 'all' }, 'Tüm sayfalar'), h('option', { value: 'odd' }, 'Yalnız tek'), h('option', { value: 'even' }, 'Yalnız çift'));
  const rev = h('input', { type: 'checkbox' });
  const ann = h('select', {}, h('option', { value: '1' }, 'Belge ve işaretlemeler'), h('option', { value: '0' }, 'Yalnız belge'));
  ann.value = S.ann ? '1' : '0';
  const dpi = h('select', {}, ...[150, 200, 300].map((v) => h('option', { value: v, selected: S.dpi === v }, v + ' dpi')));
  const fit = h('select', {}, h('option', { value: 'fit' }, 'Kâğıda sığdır'), h('option', { value: 'actual' }, 'Gerçek boyut'));
  fit.value = S.fit;
  const row = (l, e) => h('div', { class: 'row' }, h('label', {}, l), e);
  const body = h('div', {}, row('Yazdırılacak', h('div', { style: { display: 'flex', gap: '6px', flex: 1 } }, which, rng)), row('Alt küme', subset), h('label', { class: 'chk' }, rev, 'Ters sırada'), row('Yorumlar', ann), row('Ölçek', fit), row('Kalite', dpi),
    h('div', { class: 'hint' }, 'Yazıcı, kâğıt boyutu, kopya sayısı ve çift taraflı baskı bir sonraki pencerede seçilir.'));
  if (!(await dialog({ title: 'Yazdır', body, buttons: [{ label: 'Vazgeç', value: false }, { label: 'Yazdır…', primary: true, value: true }] }))) return;
  store.set('print', { dpi: +dpi.value, ann: ann.value === '1', fit: fit.value });
  let idx;
  try { idx = which.value === 'all' ? [...Array(d.pageCount).keys()] : which.value === 'cur' ? [app.view.page - 1] : parseRange(rng.value, d.pageCount); }
  catch (e) { alertBox('Hata', e.message); return; }
  if (subset.value === 'odd') idx = idx.filter((i) => i % 2 === 0); else if (subset.value === 'even') idx = idx.filter((i) => i % 2 === 1);
  if (rev.checked) idx.reverse();
  if (!idx.length) return;
  const area = $('#printArea');
  area.innerHTML = '';
  const urls = [];
  try {
    await busy('Yazdırmaya hazırlanıyor…', async (prog) => {
      const withAnn = ann.value === '1';
      const pdf = withAnn && d.model.objs.length ? await openPdf((await d.buildOutput({ flatten: true })).slice()).promise : d.pdf;
      if (withAnn && d.formsDirty) await d.flushForms();
      const sizes = [];
      for (const [k, i] of idx.entries()) {
        const c = await renderPageCanvas(pdf, i, +dpi.value / 72, { annotations: withAnn });
        const b = await new Promise((r) => c.toBlob(r, 'image/png'));
        const u = URL.createObjectURL(b); urls.push(u);
        const pg = await pdf.getPage(i + 1); const vp = pg.getViewport({ scale: 1 });
        sizes.push([vp.width, vp.height]);
        const img = h('img', { src: u });
        if (fit.value === 'actual') { img.style.width = (vp.width / 72) + 'in'; img.style.height = (vp.height / 72) + 'in'; img.style.maxWidth = 'none'; img.style.maxHeight = 'none'; }
        area.append(h('div', { class: 'pp' }, img));
        prog((k + 1) / idx.length);
      }
      // ilk sayfanın yönüne göre kâğıt yönü
      const land = sizes[0][0] > sizes[0][1];
      let st = document.getElementById('pv-print-style');
      if (!st) { st = document.createElement('style'); st.id = 'pv-print-style'; document.head.append(st); }
      st.textContent = `@page { size: ${land ? 'landscape' : 'portrait'}; margin: 0; }`;
      await Promise.all([...area.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
      if (pdf !== d.pdf) pdf.loadingTask.destroy();
    });
    window.print();
  } catch (e) { alertBox('Yazdırılamadı', e.message); }
  finally {
    setTimeout(() => { area.innerHTML = ''; urls.forEach((u) => URL.revokeObjectURL(u)); }, 1500);
  }
}
