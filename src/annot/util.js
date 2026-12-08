// Ortak yardımcılar: renk, dikdörtgen, nesne türü bilgileri, yazı tipleri
import { fontBytes } from '../core/pdfjs.js';

export const TYPES = {
  highlight: { label: 'Vurgu', kind: 'annot', icon: 'highlight' },
  underline: { label: 'Altı çizili', kind: 'annot', icon: 'underline' },
  strike: { label: 'Üstü çizili', kind: 'annot', icon: 'strike' },
  squiggly: { label: 'Dalgalı çizgi', kind: 'annot', icon: 'squiggly' },
  note: { label: 'Yapışkan not', kind: 'annot', icon: 'note' },
  ink: { label: 'Kalem', kind: 'annot', icon: 'pen' },
  line: { label: 'Çizgi', kind: 'annot', icon: 'line' },
  arrow: { label: 'Ok', kind: 'annot', icon: 'arrow' },
  rect: { label: 'Dikdörtgen', kind: 'annot', icon: 'rect' },
  ellipse: { label: 'Elips', kind: 'annot', icon: 'ellipse' },
  polygon: { label: 'Çokgen', kind: 'annot', icon: 'polygon' },
  freetext: { label: 'Metin yorumu', kind: 'annot', icon: 'text' },
  stamp: { label: 'Damga', kind: 'annot', icon: 'stamp' },
  text: { label: 'Metin', kind: 'content', icon: 'text' },
  image: { label: 'Görsel', kind: 'content', icon: 'image' },
  signature: { label: 'İmza', kind: 'content', icon: 'sign' },
  textedit: { label: 'Düzenlenen metin', kind: 'content', icon: 'edit' },
  whiteout: { label: 'Beyaz örtü', kind: 'content', icon: 'whiteout' },
  mark: { label: 'İşaret', kind: 'content', icon: 'check' },
  link: { label: 'Bağlantı', kind: 'annot', icon: 'link' },
  redact: { label: 'Karartma işareti', kind: 'redact', icon: 'redact' },
  field: { label: 'Form alanı', kind: 'field', icon: 'field' },
};

export const PALETTE = ['#ffeb3b', '#ffc107', '#ff9800', '#f44336', '#e91e63', '#9c27b0', '#3f51b5', '#2196f3', '#00bcd4', '#4caf50', '#8bc34a', '#000000', '#5f6368', '#ffffff'];

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '#000000');
  return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] : [0, 0, 0];
}
export function rgbToHex(r, g, b) { return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join(''); }

export const normRect = (r) => [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
export const rectUnion = (a, b) => a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b.slice();

// nesnenin sınır kutusu (PDF birimi)
export function bbox(o) {
  switch (o.type) {
    case 'highlight': case 'underline': case 'strike': case 'squiggly':
      return o.rects.reduce((a, r) => rectUnion(a, normRect(r)), null) || [0, 0, 0, 0];
    case 'note': return [o.x, o.y - 22, o.x + 22, o.y];
    case 'ink': case 'polygon': {
      let r = null;
      for (const p of o.paths || [o.points]) for (let i = 0; i < p.length; i += 2) r = rectUnion(r, [p[i], p[i + 1], p[i], p[i + 1]]);
      const w = (o.width || 1) / 2;
      return r ? [r[0] - w, r[1] - w, r[2] + w, r[3] + w] : [0, 0, 0, 0];
    }
    case 'line': case 'arrow': { const w = Math.max(o.width || 1, 4); return [Math.min(o.x1, o.x2) - w, Math.min(o.y1, o.y2) - w, Math.max(o.x1, o.x2) + w, Math.max(o.y1, o.y2) + w]; }
    default: return normRect(o.rect);
  }
}

// nesneyi dx, dy kadar taşı (yeni nesne döner)
export function moved(o, dx, dy) {
  const c = JSON.parse(JSON.stringify(o));
  const mv = (a) => { for (let i = 0; i < a.length; i += 2) { a[i] += dx; a[i + 1] += dy; } };
  if (c.rects) c.rects.forEach(mv);
  if (c.rect) mv(c.rect);
  if (c.paths) c.paths.forEach(mv);
  if (c.points) mv(c.points);
  if (c.type === 'note') { c.x += dx; c.y += dy; }
  if (c.x1 != null) { c.x1 += dx; c.y1 += dy; c.x2 += dx; c.y2 += dy; }
  return c;
}

// kutuyu yeniden boyutla: eski kutu → yeni kutu (orantılı dönüşüm)
export function resized(o, from, to) {
  const c = JSON.parse(JSON.stringify(o));
  const sx = (to[2] - to[0]) / Math.max(1e-6, from[2] - from[0]), sy = (to[3] - to[1]) / Math.max(1e-6, from[3] - from[1]);
  const tx = (x) => to[0] + (x - from[0]) * sx, ty = (y) => to[1] + (y - from[1]) * sy;
  const tr = (a) => { for (let i = 0; i < a.length; i += 2) { a[i] = tx(a[i]); a[i + 1] = ty(a[i + 1]); } };
  if (c.rect) tr(c.rect);
  if (c.paths) c.paths.forEach(tr);
  if (c.points) tr(c.points);
  if (c.x1 != null) { c.x1 = tx(c.x1); c.y1 = ty(c.y1); c.x2 = tx(c.x2); c.y2 = ty(c.y2); }
  if (c.rects) c.rects.forEach(tr);
  if (c.type === 'ink' && c.width) c.width *= Math.sqrt(Math.abs(sx * sy)) > 0 ? 1 : 1;
  return c;
}

// yazı tipleri: ekranda (FontFace) ve PDF'te (pdf-lib gömme) aynı dosyalar
export const FONTS = {
  sans: { label: 'Sans (Arial uyumlu)', css: 'PV Sans', file: 'LiberationSans' },
  serif: { label: 'Serif (Times uyumlu)', css: 'PV Serif', file: 'LiberationSerif' },
  mono: { label: 'Mono (Courier uyumlu)', css: 'PV Mono', file: 'LiberationMono' },
};
export const fontFile = (font, bold, italic) => (FONTS[font] || FONTS.sans).file + '-' + (bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular');
let fontsLoaded = null;
export function loadScreenFonts() {
  if (fontsLoaded) return fontsLoaded;
  fontsLoaded = (async () => {
    for (const k of Object.keys(FONTS)) for (const [b, i] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const bytes = fontBytes(fontFile(k, b, i));
      if (!bytes) continue;
      const ff = new FontFace(FONTS[k].css, bytes, { weight: b ? '700' : '400', style: i ? 'italic' : 'normal' });
      try { await ff.load(); document.fonts.add(ff); } catch (e) { console.warn(e); }
    }
  })();
  return fontsLoaded;
}
export const cssFont = (o) => `${o.italic ? 'italic ' : ''}${o.bold ? '700 ' : '400 '}${o.fontSize || 12}px "${(FONTS[o.font] || FONTS.sans).css}"`;

// pdf.js yazı tipi adından en yakın aile
export function guessFont(name = '', family = '') {
  const s = (name + ' ' + family).toLowerCase();
  const bold = /bold|black|heavy|semibold|demi/.test(s), italic = /italic|oblique/.test(s);
  const font = /courier|mono|consol/.test(s) ? 'mono' : /times|serif|roman|georgia|garamond|cambria|book/.test(s) && !/sans/.test(s) ? 'serif' : 'sans';
  return { font, bold, italic };
}

export function nowIso() { return new Date().toISOString(); }
export function fmtDate(iso) {
  try { const d = new Date(iso); return d.toLocaleDateString('tr-TR') + ' ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

const measureCtx = document.createElement('canvas').getContext('2d');
export function measure(text, o) { measureCtx.font = cssFont(o); return measureCtx.measureText(text).width; }

// metni kutu genişliğine göre satırlara böl
export function wrapLines(text, o, maxW) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    if (!maxW || o.noWrap) { out.push(para); continue; }
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const t = line + w;
      if (line && measure(t.trimEnd(), o) > maxW) { out.push(line.trimEnd()); line = w.trimStart(); }
      else line = t;
    }
    out.push(line);
  }
  return out;
}

// Döndürülmüş sayfada yazı/görsel ekranda dik görünsün: nesnenin yerel çerçevesi (u, v) → PDF (x, y)
// o.rot: nesne oluşturulurken sayfanın görünüm döndürmesi (0/90/180/270, saat yönünde)
export function frameOf(o) {
  const [x0, y0, x1, y1] = normRect(o.rect);
  switch (((o.rot || 0) % 360 + 360) % 360) {
    case 90: return { w: y1 - y0, h: x1 - x0, m: [0, 1, -1, 0, x1, y0] };
    case 180: return { w: x1 - x0, h: y1 - y0, m: [-1, 0, 0, -1, x1, y1] };
    case 270: return { w: y1 - y0, h: x1 - x0, m: [0, -1, 1, 0, x0, y1] };
    default: return { w: x1 - x0, h: y1 - y0, m: [1, 0, 0, 1, x0, y0] };
  }
}
