// "Metni düzenle": sayfadaki metin parçaları çerçevelenir; tıklanan parça yerinde düzenlenir. Özgün metin, arka plan
// rengiyle örtülüp aynı yazı tipi ailesi, boyut ve renkte yeni metin yazılır (kaydedince sayfa içeriğine işlenir;
// PDFView ile yeniden açılınca yine düzenlenebilir). Yazı tipi gömülü özgün yazı tipi değil, en yakın aile kullanılır.
import { uid } from '../core/doc.js';
import { nowIso, rgbToHex } from '../annot/util.js';
import { pageItems } from './text.js';
import { toast } from '../ui/dom.js';

let active = null;

export function start(app) {
  stop(app);
  active = { app, off: null, cache: new Map() };
  const onPage = (what, view, i) => { if (what === 'textlayer' && view === app.view) decorate(app, view, i); if (what === 'drawn' && view === app.view) decorate(app, view, i); };
  app.on('page', onPage);
  active.onPage = onPage;
  const v = app.view;
  for (let i = 0; i < app.doc.pageCount; i++) { const pv = v.pageView(i); if (pv && pv.textLayer && pv.div.querySelector('.textLayer')) decorate(app, v, i); }
  toast('Düzenlemek istediğiniz metne tıklayın');
}

export function stop(app) {
  if (!active) return;
  const hooks = app.hooks.page; const k = hooks.indexOf(active.onPage); if (k >= 0) hooks.splice(k, 1);
  document.querySelectorAll('.edit-hl').forEach((e) => e.remove());
  active = null;
}

async function decorate(app, view, i) {
  if (!active || app.tool !== 'edittext') return;
  const pv = view.pageView(i); if (!pv || !pv.div || !pv.pdfPage) return;
  pv.div.querySelectorAll('.edit-hl').forEach((e) => e.remove());
  const key = view.doc.pdf;
  if (!active.cache.has(key)) active.cache.set(key, new Map());
  const c = active.cache.get(key);
  if (!c.has(i)) c.set(i, segments(await pageItems(pv.pdfPage)));
  const segs = c.get(i);
  const edited = new Set(view.doc.model.objs.filter((o) => o.type === 'textedit' && o.page === i).map((o) => o.src));
  for (const sg of segs) {
    if (edited.has(sg.key)) continue;
    const [ax, ay] = pv.viewport.convertToViewportPoint(sg.x0, sg.y1), [bx, by] = pv.viewport.convertToViewportPoint(sg.x1, sg.y0);
    const el = document.createElement('div');
    el.className = 'edit-hl';
    Object.assign(el.style, { left: Math.min(ax, bx) + 'px', top: Math.min(ay, by) + 'px', width: Math.abs(bx - ax) + 'px', height: Math.abs(by - ay) + 'px' });
    el.title = 'Düzenlemek için tıklayın';
    el.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); begin(app, view, i, sg); };
    pv.div.append(el);
  }
}

// aynı satırda bitişik, aynı biçimdeki öğeleri tek düzenlenebilir parçada birleştir
function segments(items) {
  const hz = items.filter((it) => it.str && it.str.trim() && it.angle === 0);
  hz.sort((a, b) => (b.y - a.y) || (a.x - b.x));
  const out = [];
  for (const it of hz) {
    const L = out[out.length - 1];
    if (L && Math.abs(L.y - it.y) < it.size * 0.3 && Math.abs(L.size - it.size) < 0.6 && L.font === it.font && L.bold === it.bold && L.italic === it.italic && it.x - L.x1 < it.size * 1.2 && it.x - L.x1 > -it.size * 0.5) {
      const gap = it.x - L.x1;
      L.text += (gap > it.size * 0.15 && !/\s$/.test(L.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
      L.x1 = Math.max(L.x1, it.x + it.w);
      L.y0 = Math.min(L.y0, it.y - it.size * 0.25); L.y1 = Math.max(L.y1, it.y + it.size * 0.95);
    } else {
      out.push({ text: it.str, x0: it.x, x1: it.x + it.w, y: it.y, y0: it.y - it.size * 0.25, y1: it.y + it.size * 0.95, size: it.size, font: it.font, bold: it.bold, italic: it.italic, key: `${it.x.toFixed(1)},${it.y.toFixed(1)}` });
    }
  }
  return out;
}

function sampleColors(pv, sg) {
  // yazı rengi: kutudaki en koyu piksel; arka plan: kutunun kenar pikselleri
  try {
    const cv = pv.div.querySelector('canvas'); if (!cv) return {};
    const k = cv.width / pv.viewport.width;
    const [ax, ay] = pv.viewport.convertToViewportPoint(sg.x0, sg.y1), [bx, by] = pv.viewport.convertToViewportPoint(sg.x1, sg.y0);
    const x = Math.max(0, Math.floor(Math.min(ax, bx) * k)), y = Math.max(0, Math.floor(Math.min(ay, by) * k));
    const w = Math.max(1, Math.min(cv.width - x, Math.ceil(Math.abs(bx - ax) * k))), hh = Math.max(1, Math.min(cv.height - y, Math.ceil(Math.abs(by - ay) * k)));
    const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, hh).data;
    let best = 999, fg = [0, 0, 0];
    const hist = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      if (l < best) { best = l; fg = [d[i], d[i + 1], d[i + 2]]; }
      const key = (d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | (d[i + 2] >> 3);
      hist.set(key, (hist.get(key) || 0) + 1);
    }
    let bgKey = 0, bgN = -1; for (const [kk, n] of hist) if (n > bgN) { bgN = n; bgKey = kk; }
    const bg = [((bgKey >> 10) & 31) << 3 | 4, ((bgKey >> 5) & 31) << 3 | 4, (bgKey & 31) << 3 | 4];
    return { color: rgbToHex(fg[0] / 255, fg[1] / 255, fg[2] / 255), bg: bg.every((v) => v > 236) ? '#ffffff' : rgbToHex(bg[0] / 255, bg[1] / 255, bg[2] / 255) };
  } catch { return {}; }
}

function begin(app, view, i, sg) {
  const pv = view.pageView(i);
  const col = sampleColors(pv, sg);
  const pad = sg.size * 0.08;
  const rect = [sg.x0 - pad, sg.y0, sg.x1 + pad, sg.y1];
  const o = { id: uid(), type: 'textedit', page: i, rect, src: sg.key, text: sg.text, original: sg.text, font: sg.font, bold: sg.bold, italic: sg.italic, fontSize: Math.round(sg.size * 10) / 10, color: col.color || '#000000', bg: col.bg || '#ffffff', baseline: [pad, sg.y - sg.y0], opacity: 1, author: app.author, date: nowIso() };
  view.doc.change('Metni düzenle', (m) => m.objs.push(o));
  view.doc.selection = new Set([o.id]); app.selectionChanged();
  setTimeout(() => app.ix.editText(view, view.doc.getObj(o.id) || o, true), 0);
}
