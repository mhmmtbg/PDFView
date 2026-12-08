// Açıklama katmanı: her sayfanın üzerinde PDF koordinatlarında çizilen SVG (yakınlaştırmadan bağımsız).
// Kaydedilmemiş / düzenlenebilir nesneler burada görünür; kaydedilince aynı görünüm PDF'e yazılır.
import { bbox, cssFont, FONTS, wrapLines, normRect, frameOf } from './util.js';

const NS = 'http://www.w3.org/2000/svg';
const S = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); return e; };

export const STAMPS = [
  { label: 'ONAYLANDI', color: '#1e8e3e' }, { label: 'REDDEDİLDİ', color: '#d93025' }, { label: 'TASLAK', color: '#1a73e8' },
  { label: 'GİZLİ', color: '#d93025' }, { label: 'NİHAİ', color: '#1e8e3e' }, { label: 'İNCELENDİ', color: '#1a73e8' },
  { label: 'ACİL', color: '#d93025' }, { label: 'BİLGİ İÇİNDİR', color: '#5f6368' }, { label: 'KOPYA', color: '#5f6368' },
  { label: 'ASLI GİBİDİR', color: '#1a73e8' }, { label: 'İPTAL', color: '#d93025' }, { label: 'ÖDENDİ', color: '#1e8e3e' },
];

export const LINE_H = 1.18, ASC = 0.905, PAD = 3;

// metin kutusu satır yerleşimi (ekranda ve PDF'te aynı)
export function layoutText(o) {
  const r = normRect(o.rect), fs = o.fontSize || 12;
  const pad = o.type === 'freetext' ? PAD + (o.borderWidth || 0) : o.type === 'textedit' ? 0 : 1;
  const maxW = o.type === 'textedit' ? 0 : (r[2] - r[0]) - 2 * pad;
  const lines = wrapLines(o.text, o, maxW > 4 ? maxW : 0);
  const lh = fs * (o.lineHeight || LINE_H);
  const out = [];
  lines.forEach((t, i) => {
    let x = r[0] + pad, anchor = 'start';
    if (o.align === 'center') { x = (r[0] + r[2]) / 2; anchor = 'middle'; } else if (o.align === 'right') { x = r[2] - pad; anchor = 'end'; }
    const y = o.baseline && i === 0 && o.type === 'textedit' ? o.baseline[1] : r[3] - pad - fs * ASC - i * lh;
    if (o.baseline && o.type === 'textedit') x = o.baseline[0];
    out.push({ t, x, y: o.baseline && o.type === 'textedit' ? o.baseline[1] - i * lh : y, anchor });
  });
  return { lines: out, lh, pad };
}

function textNodes(g, o, fill) {
  const { lines } = layoutText(o);
  for (const L of lines) {
    const tg = S('g', { transform: `translate(${L.x} ${L.y}) scale(1 -1)` });
    const t = S('text', { x: 0, y: 0, 'text-anchor': L.anchor, fill, 'font-family': `"${(FONTS[o.font] || FONTS.sans).css}"`, 'font-size': o.fontSize || 12, 'font-weight': o.bold ? 700 : 400, 'font-style': o.italic ? 'italic' : 'normal', 'xml:space': 'preserve' });
    if (o.underline) t.setAttribute('text-decoration', 'underline');
    t.textContent = L.t;
    tg.append(t); g.append(tg);
  }
}

export function arrowHead(x1, y1, x2, y2, size) {
  const a = Math.atan2(y2 - y1, x2 - x1), s = size, sp = 0.45;
  return [x2 - s * Math.cos(a - sp), y2 - s * Math.sin(a - sp), x2, y2, x2 - s * Math.cos(a + sp), y2 - s * Math.sin(a + sp)];
}

export function markPath(shape, w, hh) {
  const p = Math.min(w, hh) * 0.15;
  if (shape === 'cross') return `M${p} ${p} L${w - p} ${hh - p} M${p} ${hh - p} L${w - p} ${p}`;
  if (shape === 'dot') { const r = Math.min(w, hh) * 0.3, cx = w / 2, cy = hh / 2, k = 0.5523 * r; return `M${cx + r} ${cy} C${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r} C${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy} C${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r} C${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy} Z`; }
  if (shape === 'line') return `M${p} ${hh / 2} L${w - p} ${hh / 2}`;
  return `M${p} ${hh * 0.52} L${w * 0.4} ${p * 1.2} L${w - p} ${hh - p}`;
}

export function squigglePath(r) {
  const [x0, y0, x1] = r; const h = Math.max(1, (r[3] - r[1]) * 0.08), step = h * 2;
  let d = `M${x0} ${y0 + h}`;
  for (let x = x0, k = 0; x < x1; x += step, k++) d += ` L${Math.min(x + step, x1)} ${y0 + (k % 2 ? h : 0)}`;
  return d;
}

export function notePath(x, y) {
  // 22x22 konuşma balonu; (x, y) sol üst
  return `M${x + 3} ${y - 2} H${x + 19} Q${x + 21} ${y - 2} ${x + 21} ${y - 4} V${y - 14} Q${x + 21} ${y - 16} ${x + 19} ${y - 16} H${x + 9} L${x + 4} ${y - 21} V${y - 16} H${x + 3} Q${x + 1} ${y - 16} ${x + 1} ${y - 14} V${y - 4} Q${x + 1} ${y - 2} ${x + 3} ${y - 2} Z`;
}

// tek nesnenin SVG düğümü (PDF koordinatlarında)
export function renderObj(o, { scale = 1 } = {}) {
  const g = S('g', { class: 'obj', 'data-id': o.id });
  const col = o.color || '#000000', op = o.opacity ?? 1;
  switch (o.type) {
    case 'highlight':
      for (const r0 of o.rects) { const r = normRect(r0); g.append(S('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], fill: col, 'fill-opacity': op, style: 'mix-blend-mode:multiply' })); }
      break;
    case 'underline': case 'strike':
      for (const r0 of o.rects) {
        const r = normRect(r0), hgt = r[3] - r[1], w = Math.max(0.5, hgt * 0.07);
        const y = o.type === 'underline' ? r[1] + w * 0.8 : r[1] + hgt * 0.42;
        g.append(S('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: hgt, fill: 'transparent' }));
        g.append(S('line', { x1: r[0], y1: y, x2: r[2], y2: y, stroke: col, 'stroke-opacity': op, 'stroke-width': w }));
      }
      break;
    case 'squiggly':
      for (const r0 of o.rects) { const r = normRect(r0); g.append(S('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], fill: 'transparent' })); g.append(S('path', { d: squigglePath(r), fill: 'none', stroke: col, 'stroke-opacity': op, 'stroke-width': Math.max(0.5, (r[3] - r[1]) * 0.06) })); }
      break;
    case 'note':
      g.classList.add('note-icon');
      g.append(S('path', { d: notePath(o.x, o.y), fill: col, 'fill-opacity': op, stroke: '#00000066', 'stroke-width': 0.8 }));
      g.append(S('path', { d: `M${o.x + 5} ${o.y - 7} H${o.x + 17} M${o.x + 5} ${o.y - 11} H${o.x + 14}`, stroke: '#0000008a', 'stroke-width': 1.2 }));
      break;
    case 'ink':
      for (const p of o.paths) {
        if (p.length < 4) { g.append(S('circle', { cx: p[0], cy: p[1], r: (o.width || 2) / 2, fill: col, 'fill-opacity': op })); continue; }
        let d = `M${p[0]} ${p[1]}`; for (let i = 2; i < p.length; i += 2) d += ` L${p[i]} ${p[i + 1]}`;
        g.append(S('path', { d, fill: 'none', stroke: col, 'stroke-opacity': op, 'stroke-width': o.width || 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      }
      break;
    case 'polygon': {
      const p = o.points; let d = `M${p[0]} ${p[1]}`; for (let i = 2; i < p.length; i += 2) d += ` L${p[i]} ${p[i + 1]}`;
      g.append(S('path', { d: d + (o.closed !== false ? ' Z' : ''), fill: o.fill || 'none', 'fill-opacity': o.fill ? op : null, stroke: col, 'stroke-opacity': op, 'stroke-width': o.width || 1.5, 'stroke-linejoin': 'round' }));
      break;
    }
    case 'line': case 'arrow': {
      const w = o.width || 1.5;
      g.append(S('line', { x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2, stroke: 'transparent', 'stroke-width': Math.max(w, 8 / scale) }));
      g.append(S('line', { x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2, stroke: col, 'stroke-opacity': op, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-dasharray': o.dash ? `${w * 3} ${w * 2}` : null }));
      if (o.type === 'arrow') {
        const a = arrowHead(o.x1, o.y1, o.x2, o.y2, Math.max(8, w * 4));
        g.append(S('path', { d: `M${a[0]} ${a[1]} L${a[2]} ${a[3]} L${a[4]} ${a[5]}`, fill: 'none', stroke: col, 'stroke-opacity': op, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      }
      break;
    }
    case 'rect': case 'ellipse': {
      const r = normRect(o.rect), w = o.width ?? 1.5;
      const a = { fill: o.fill || 'transparent', 'fill-opacity': o.fill ? op : null, stroke: w ? col : 'none', 'stroke-opacity': op, 'stroke-width': w, 'stroke-dasharray': o.dash ? `${w * 3} ${w * 2}` : null };
      if (o.type === 'rect') g.append(S('rect', { x: r[0] + w / 2, y: r[1] + w / 2, width: Math.max(0, r[2] - r[0] - w), height: Math.max(0, r[3] - r[1] - w), ...a }));
      else g.append(S('ellipse', { cx: (r[0] + r[2]) / 2, cy: (r[1] + r[3]) / 2, rx: Math.max(0, (r[2] - r[0] - w) / 2), ry: Math.max(0, (r[3] - r[1] - w) / 2), ...a }));
      break;
    }
    case 'freetext': case 'text': case 'textedit': {
      const F = frameOf(o), L = { ...o, rect: [0, 0, F.w, F.h] };
      const lg = S('g', { transform: `matrix(${F.m.join(' ')})` });
      const bw = o.type === 'freetext' ? (o.borderWidth ?? 0) : 0;
      if (o.type === 'textedit') lg.append(S('rect', { x: 0, y: 0, width: F.w, height: F.h, fill: o.bg || '#ffffff' }));
      else lg.append(S('rect', { x: bw / 2, y: bw / 2, width: Math.max(0, F.w - bw), height: Math.max(0, F.h - bw), fill: o.fill || 'transparent', stroke: bw ? (o.borderColor || col) : 'none', 'stroke-width': bw || null, class: 'hit' }));
      const tg = S('g', { opacity: op });
      textNodes(tg, L, col);
      lg.append(tg); g.append(lg);
      break;
    }
    case 'mark': {
      const F = frameOf(o);
      const lg = S('g', { transform: `matrix(${F.m.join(' ')})` });
      lg.append(S('rect', { x: 0, y: 0, width: F.w, height: F.h, fill: 'transparent' }));
      lg.append(S('path', { d: markPath(o.shape, F.w, F.h), fill: o.shape === 'dot' ? (o.color || '#000') : 'none', stroke: o.shape === 'dot' ? 'none' : (o.color || '#000'), 'stroke-width': Math.max(1, Math.min(F.w, F.h) * 0.12), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: op }));
      g.append(lg);
      break;
    }
    case 'whiteout': {
      const r = normRect(o.rect);
      g.append(S('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], fill: o.fill || '#ffffff' }));
      break;
    }
    case 'redact': {
      const r = normRect(o.rect);
      g.append(S('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], class: 'redact-mark' }));
      break;
    }
    case 'link': {
      const r = normRect(o.rect);
      g.append(S('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], fill: 'rgba(20,115,230,.08)', stroke: '#1473e6', 'stroke-width': 1, 'stroke-dasharray': '3 2', 'vector-effect': 'non-scaling-stroke' }));
      break;
    }
    case 'field': {
      const r = normRect(o.rect);
      g.append(S('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], fill: 'rgba(204,221,255,.55)', stroke: '#6f8fd8', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' }));
      const fs = Math.min(10, (r[3] - r[1]) * 0.6);
      const tg = S('g', { transform: `translate(${r[0] + 2} ${(r[1] + r[3]) / 2 - fs * 0.35}) scale(1 -1)` });
      const lab = { text: 'Metin', checkbox: '☐', radio: '○', combo: 'Liste ▾', list: 'Liste', date: 'GG.AA.YYYY', signature: 'İmza', button: 'Düğme' }[o.ftype] || '';
      const t = S('text', { x: 0, y: 0, fill: '#3b5bab', 'font-size': fs, 'font-family': '"PV Sans"' }); t.textContent = o.name + (lab ? ' · ' + lab : '');
      tg.append(t); g.append(tg);
      break;
    }
    case 'stamp': {
      const F = frameOf(o), w = F.w, hh = F.h;
      const lg = S('g', { transform: `matrix(${F.m.join(' ')})` });
      const bw = Math.max(1.5, hh * 0.06);
      const sub = o.sub || '';
      lg.append(S('rect', { x: bw / 2, y: bw / 2, width: w - bw, height: hh - bw, rx: hh * 0.14, fill: '#ffffff', 'fill-opacity': 0.01, stroke: col, 'stroke-width': bw, 'stroke-opacity': op }));
      const st = stampLayout(o, w, hh);
      for (const L of st) {
        const tg = S('g', { transform: `translate(${L.x} ${L.y}) scale(1 -1)` });
        const t = S('text', { x: 0, y: 0, 'text-anchor': 'middle', fill: col, 'fill-opacity': op, 'font-family': '"PV Sans"', 'font-weight': L.bold ? 700 : 400, 'font-size': L.fs });
        t.textContent = L.t; tg.append(t); lg.append(tg);
      }
      g.append(lg);
      break;
    }
    case 'image': case 'signature': {
      const F = frameOf(o);
      const lg = S('g', { transform: `matrix(${F.m.join(' ')})` });
      lg.append(S('rect', { x: 0, y: 0, width: F.w, height: F.h, fill: 'transparent' }));
      lg.append(S('image', { x: 0, y: 0, width: F.w, height: F.h, href: o.src, preserveAspectRatio: 'none', opacity: op, transform: `translate(0 ${F.h}) scale(1 -1)` }));
      g.append(lg);
      break;
    }
  }
  return g;
}

// damga metin yerleşimi (yerel çerçevede, ekranda ve PDF'te aynı)
export function stampLayout(o, w, hh) {
  const sub = o.sub || '';
  const fs0 = sub ? hh * 0.42 : hh * 0.55;
  const fit = (t, fs, bold, maxW) => { const mw = measureText(t, fs, bold); return mw > maxW ? fs * maxW / mw : fs; };
  const out = [{ t: o.label, fs: fit(o.label, fs0, true, w * 0.86), bold: true, x: w / 2, y: sub ? hh * 0.48 : hh * 0.5 - fs0 * 0.35 }];
  if (sub) out.push({ t: sub, fs: fit(sub, hh * 0.17, false, w * 0.9), bold: false, x: w / 2, y: hh * 0.17 });
  return out;
}
const mctx = document.createElement('canvas').getContext('2d');
function measureText(t, fs, bold) { mctx.font = `${bold ? 700 : 400} ${fs}px "PV Sans"`; return mctx.measureText(t).width; }

export const RESIZABLE = new Set(['mark', 'rect', 'ellipse', 'freetext', 'text', 'image', 'signature', 'stamp', 'whiteout', 'redact', 'ink', 'polygon', 'link', 'field']);

// sayfanın SVG katmanını (yeniden) çiz
export function renderPage(pageView, objs, sel, extra) {
  const div = pageView.div;
  if (!div || !pageView.pdfPage) return null;
  let layer = div.querySelector(':scope > .pv-layer');
  if (!layer) {
    layer = document.createElement('div'); layer.className = 'pv-layer';
    div.append(layer);
  }
  const vp = pageView.pdfPage.getViewport({ scale: 1, rotation: pageView.viewport.rotation });
  const scale = pageView.viewport.scale;
  layer.innerHTML = '';
  const svg = S('svg', { viewBox: `0 0 ${vp.width} ${vp.height}`, preserveAspectRatio: 'none' });
  const g = S('g', { transform: `matrix(${vp.transform.join(' ')})` });
  svg.append(g);
  for (const o of objs) {
    if (o.hidden) continue;
    g.append(renderObj(o, { scale }));
  }
  if (extra) g.append(extra);
  for (const o of objs) if (sel.has(o.id)) g.append(selectionNodes(o, scale));
  layer.append(svg);
  layer._g = g; layer._scale = scale;
  return layer;
}

export function selectionNodes(o, scale) {
  const g = S('g', { class: 'sel', 'data-id': o.id });
  const hs = 4.5 / scale;
  if (o.type === 'line' || o.type === 'arrow') {
    g.append(S('line', { x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2, class: 'selbox' }));
    for (const [k, x, y] of [['p1', o.x1, o.y1], ['p2', o.x2, o.y2]]) g.append(S('rect', { x: x - hs, y: y - hs, width: 2 * hs, height: 2 * hs, class: 'handle', 'data-h': k, style: 'cursor:crosshair' }));
    return g;
  }
  const b = bbox(o), m = 2 / scale;
  g.append(S('rect', { x: b[0] - m, y: b[1] - m, width: b[2] - b[0] + 2 * m, height: b[3] - b[1] + 2 * m, class: 'selbox' }));
  if (RESIZABLE.has(o.type)) {
    const xs = [b[0] - m, (b[0] + b[2]) / 2, b[2] + m], ys = [b[1] - m, (b[1] + b[3]) / 2, b[3] + m];
    const names = [['sw', 's', 'se'], ['w', '', 'e'], ['nw', 'n', 'ne']];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const k = names[j][i]; if (!k) continue;
      const cur = { n: 'ns', s: 'ns', e: 'ew', w: 'ew', ne: 'nesw', sw: 'nesw', nw: 'nwse', se: 'nwse' }[k];
      g.append(S('rect', { x: xs[i] - hs, y: ys[j] - hs, width: 2 * hs, height: 2 * hs, class: 'handle', 'data-h': k, style: `cursor:${cur}-resize` }));
    }
  }
  return g;
}

export { S as svgEl };
