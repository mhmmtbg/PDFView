// Sayfa metnini satır / paragraf yapısına çıkarma (dönüştürme, arama-karartma, metin düzenleme, OCR için ortak)
import { guessFont } from '../annot/util.js';

// pdf.js metin öğeleri → [{str, x, y, w, h, size, font, bold, italic, angle, item}] (PDF kullanıcı birimi, y = taban çizgisi)
export async function pageItems(page, { fonts = true } = {}) {
  const tc = await page.getTextContent({ includeMarkedContent: false, disableNormalization: false });
  if (fonts) { try { await page.getOperatorList(); } catch {} }
  const out = [];
  for (const it of tc.items) {
    if (!it.str && !it.hasEOL) continue;
    const [a, b, c, d, e, f] = it.transform;
    const size = Math.hypot(c, d) || Math.hypot(a, b) || 1;
    const st = tc.styles[it.fontName] || {};
    let name = '';
    if (fonts) { try { const fo = page.commonObjs.has(it.fontName) ? page.commonObjs.get(it.fontName) : null; name = (fo && fo.name) || ''; } catch {} }
    const g = guessFont(name, st.fontFamily || '');
    out.push({ str: it.str, x: e, y: f, w: it.width, h: it.height || size, size, angle: Math.round(Math.atan2(b, a) * 180 / Math.PI), fontName: name, family: st.fontFamily, ascent: st.ascent, descent: st.descent, ...g, eol: it.hasEOL, item: it });
  }
  return out;
}

// öğeleri satırlara grupla (yatay metin); her satır: {y, x0, x1, size, items, text}
export function toLines(items) {
  const hz = items.filter((i) => i.str && i.str.trim() && Math.abs(i.angle) < 3);
  hz.sort((p, q) => (q.y - p.y) || (p.x - q.x));
  const lines = [];
  for (const it of hz) {
    let L = null;
    for (let k = lines.length - 1; k >= Math.max(0, lines.length - 4); k--) {
      const l = lines[k];
      if (Math.abs(l.y - it.y) < Math.max(l.size, it.size) * 0.45) { L = l; break; }
    }
    if (!L) { L = { y: it.y, size: it.size, items: [] }; lines.push(L); }
    L.items.push(it);
    L.size = Math.max(L.size, it.size);
  }
  for (const L of lines) {
    L.items.sort((p, q) => p.x - q.x);
    L.x0 = L.items[0].x; L.x1 = Math.max(...L.items.map((i) => i.x + i.w));
    let t = '', prev = null;
    L.chunks = [];
    for (const i of L.items) {
      if (prev) {
        const gap = i.x - (prev.x + prev.w);
        if (gap > L.size * 2.5) { L.chunks.push({ gap: true }); t += '\t'; }
        else if (gap > L.size * 0.18 && !/\s$/.test(t) && !/^\s/.test(i.str)) t += ' ';
      }
      t += i.str; L.chunks.push(i); prev = i;
    }
    L.text = t;
    L.bold = L.items.filter((i) => i.str.trim()).every((i) => i.bold);
    L.italic = L.items.filter((i) => i.str.trim()).every((i) => i.italic);
  }
  return lines;
}

// satırlardan paragraflar
export function toParagraphs(lines) {
  const paras = [];
  let P = null;
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i], prev = lines[i - 1];
    const gap = prev ? prev.y - L.y : 0;
    const newPara = !P || gap > Math.max(L.size, prev.size) * 1.75 || Math.abs(L.size - prev.size) > 1.2 || (L.bold !== prev.bold && (L.bold || prev.bold)) || /\t/.test(L.text) || /\t/.test(prev.text) || (prev.x1 < P.maxX - L.size * 6 && gap > 0) || /^[•▪◦●\-–]\s|^\d+[.)]\s/.test(L.text);
    if (newPara) { P = { lines: [L], size: L.size, bold: L.bold, italic: L.italic, x0: L.x0, maxX: L.x1, top: L.y + L.size }; paras.push(P); }
    else { P.lines.push(L); P.maxX = Math.max(P.maxX, L.x1); P.x0 = Math.min(P.x0, L.x0); }
  }
  for (const p of paras) {
    let t = '';
    p.lines.forEach((l, k) => {
      if (k) { if (/\p{L}-$/u.test(t) && /^\p{Ll}/u.test(l.text)) t = t.slice(0, -1); else if (!/\s$/.test(t)) t += ' '; }
      t += l.text;
    });
    p.text = t;
    p.bottom = p.lines[p.lines.length - 1].y;
  }
  return paras;
}

export async function pageText(page) {
  const lines = toLines(await pageItems(page, { fonts: false }));
  return lines.map((l) => l.text).join('\n');
}

// sayfadaki görselleri konumlarıyla bul (operatör listesi üzerinden dönüşüm matrisini izleyerek)
export async function pageImages(page, OPS) {
  const ol = await page.getOperatorList();
  const out = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], args = ol.argsArray[i];
    if (fn === OPS.save) stack.push(ctm.slice());
    else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mul(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm.slice()); if (args[0]) ctm = mul(ctm, args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() || ctm;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => [ctm[0] * u + ctm[2] * v + ctm[4], ctm[1] * u + ctm[3] * v + ctm[5]]);
      const r = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
      const id = fn === OPS.paintInlineImageXObject ? null : args[0];
      out.push({ id, inline: fn === OPS.paintInlineImageXObject ? args[0] : null, rect: r, mask: fn === OPS.paintImageMaskXObject });
    }
  }
  return out;
}

// görsel nesnesini PNG/JPEG baytına çevir
export async function imageBytes(page, im, type = 'image/png', quality = 0.9) {
  let obj = im.inline;
  if (!obj && im.id) {
    obj = await new Promise((res) => {
      const store = im.id.startsWith('g_') ? page.commonObjs : page.objs;
      try { store.get(im.id, res); } catch { res(null); }
      setTimeout(() => res(null), 4000);
    });
  }
  if (!obj) return null;
  const w = obj.width, h = obj.height;
  if (!w || !h) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (obj.bitmap) ctx.drawImage(obj.bitmap, 0, 0);
  else if (obj.data) {
    const id = ctx.createImageData(w, h);
    const src = obj.data, n = w * h;
    if (src.length === n * 4) id.data.set(src);
    else if (src.length === n * 3) for (let i = 0, j = 0; i < n; i++, j += 3) { id.data[i * 4] = src[j]; id.data[i * 4 + 1] = src[j + 1]; id.data[i * 4 + 2] = src[j + 2]; id.data[i * 4 + 3] = 255; }
    else if (src.length === n) for (let i = 0; i < n; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = src[i]; id.data[i * 4 + 3] = 255; }
    else return null;
    ctx.putImageData(id, 0, 0);
  } else return null;
  const blob = await new Promise((r) => c.toBlob(r, type, quality));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w, h };
}
