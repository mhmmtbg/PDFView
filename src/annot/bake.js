// Model nesnelerini PDF'e yazma (pdf-lib) ve PDFView'in yazdığı nesneleri dosyadan geri okuma.
// Açıklamalar gerçek PDF açıklaması (görünüm akışıyla, her görüntüleyicide aynı görünür); metin / görsel / imza /
// beyaz örtü sayfa içeriğine ayrı bir içerik akışı olarak eklenir. Her ikisi de /PVData ile işaretlenir.
import { PDFName, PDFString, PDFHexString, PDFNumber, PDFArray, PDFDict, PDFRef, PDFRawStream, PDFStream, decodePDFRawStream } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { fontBytes } from '../core/pdfjs.js';
import { hexToRgb, normRect, bbox, fontFile, frameOf, TYPES } from './util.js';
import { layoutText, arrowHead, squigglePath, notePath, stampLayout, markPath } from './layer.js';

const n = (v) => (Math.round(v * 1000) / 1000).toString();
const rgb = (hex) => hexToRgb(hex).map(n).join(' ');
const pdfDate = (iso) => { try { return PDFString.fromDate(new Date(iso)); } catch { return PDFString.fromDate(new Date()); } };

class Ctx {
  constructor(lib) {
    this.lib = lib; this.ctx = lib.context;
    this.fonts = new Map(); this.images = new Map();
    lib.registerFontkit(fontkit);
  }
  async font(o) {
    const f = fontFile(o.font, o.bold, o.italic);
    if (!this.fonts.has(f)) this.fonts.set(f, await this.lib.embedFont(fontBytes(f), { subset: true }));
    return this.fonts.get(f);
  }
  async image(src) {
    if (!this.images.has(src)) {
      const m = /^data:([^;]+);base64,(.*)$/.exec(src || '');
      if (!m) throw new Error('Geçersiz görsel');
      const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
      const img = /jpe?g/.test(m[1]) ? await this.lib.embedJpg(bytes) : await this.lib.embedPng(bytes);
      this.images.set(src, img);
    }
    return this.images.get(src);
  }
  gs(opacity, blend) {
    const d = { Type: 'ExtGState', CA: opacity, ca: opacity };
    if (blend) d.BM = blend;
    return this.ctx.obj(d);
  }
  // görünüm akışı (Form XObject)
  form(content, bbox, res = {}, matrix) {
    const d = { Type: 'XObject', Subtype: 'Form', BBox: bbox.map(Number), Resources: this.ctx.obj(res) };
    if (matrix) d.Matrix = matrix;
    return this.ctx.register(this.ctx.flateStream(content, d));
  }
  str(s) { return PDFHexString.fromText(String(s ?? '')); }
}

// metin satırlarını içerik operatörlerine çevir (yerel çerçevede)
async function textOps(C, o, L, fontName, font) {
  const { lines } = layoutText(L);
  const fs = L.fontSize || 12;
  let s = `BT /${fontName} ${n(fs)} Tf ${rgb(o.color || '#000000')} rg\n`;
  const under = [];
  for (const ln of lines) {
    if (!ln.t) continue;
    const w = font.widthOfTextAtSize(ln.t, fs);
    const x = ln.anchor === 'middle' ? ln.x - w / 2 : ln.anchor === 'end' ? ln.x - w : ln.x;
    s += `1 0 0 1 ${n(x)} ${n(ln.y)} Tm ${font.encodeText(ln.t).toString()} Tj\n`;
    if (o.underline) under.push([x, ln.y - fs * 0.12, w]);
  }
  s += 'ET\n';
  for (const [x, y, w] of under) s += `${rgb(o.color || '#000000')} RG ${n(Math.max(0.5, fs * 0.06))} w ${n(x)} ${n(y)} m ${n(x + w)} ${n(y)} l S\n`;
  return s;
}

const K = 0.5523;
function ellipseOps(x0, y0, x1, y1) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
  return `${n(cx + rx)} ${n(cy)} m ${n(cx + rx)} ${n(cy + ry * K)} ${n(cx + rx * K)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)} c ` +
    `${n(cx - rx * K)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + ry * K)} ${n(cx - rx)} ${n(cy)} c ` +
    `${n(cx - rx)} ${n(cy - ry * K)} ${n(cx - rx * K)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)} c ` +
    `${n(cx + rx * K)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - ry * K)} ${n(cx + rx)} ${n(cy)} c h`;
}
function roundRectOps(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2); const k = r * (1 - K);
  return `${n(x + r)} ${n(y)} m ${n(x + w - r)} ${n(y)} l ${n(x + w - k)} ${n(y)} ${n(x + w)} ${n(y + k)} ${n(x + w)} ${n(y + r)} c ` +
    `${n(x + w)} ${n(y + h - r)} l ${n(x + w)} ${n(y + h - k)} ${n(x + w - k)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} c ` +
    `${n(x + r)} ${n(y + h)} l ${n(x + k)} ${n(y + h)} ${n(x)} ${n(y + h - k)} ${n(x)} ${n(y + h - r)} c ` +
    `${n(x)} ${n(y + r)} l ${n(x)} ${n(y + k)} ${n(x + k)} ${n(y)} ${n(x + r)} ${n(y)} c h`;
}
const pathOps = (p) => { let s = `${n(p[0])} ${n(p[1])} m`; for (let i = 2; i < p.length; i += 2) s += ` ${n(p[i])} ${n(p[i + 1])} l`; return s; };

// ---- açıklama (annotation) yazımı ----
async function writeAnnot(C, page, pageRef, o) {
  const ctx = C.ctx;
  const b = bbox(o);
  const pad = 2;
  const R = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
  const col = hexToRgb(o.color || '#000000');
  const op = o.opacity ?? 1;
  const d = {
    Type: 'Annot', Rect: R, F: 4, C: col, CA: op, NM: C.str(o.id), T: C.str(o.author || ''),
    M: pdfDate(o.modified || o.date), CreationDate: pdfDate(o.date), P: pageRef,
  };
  if (o.contents) d.Contents = C.str(o.contents);
  let ap = null;
  const gsRef = ctx.register(C.gs(op, o.type === 'highlight' ? 'Multiply' : null));
  const res = { ExtGState: { G: gsRef } };
  const RB = R;
  switch (o.type) {
    case 'highlight': case 'underline': case 'strike': case 'squiggly': {
      d.Subtype = { highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut', squiggly: 'Squiggly' }[o.type];
      const q = [];
      let s = '/G gs ';
      for (const r0 of o.rects) {
        const r = normRect(r0);
        q.push(r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]);
        const hgt = r[3] - r[1];
        if (o.type === 'highlight') s += `${rgb(o.color)} rg ${n(r[0])} ${n(r[1])} ${n(r[2] - r[0])} ${n(hgt)} re f `;
        else if (o.type === 'squiggly') s += `${rgb(o.color)} RG ${n(Math.max(0.5, hgt * 0.06))} w ` + squigglePath(r).replace(/M/g, '').replace(/ L/g, ' l').replace(/^(\S+ \S+)/, '$1 m') + ' S ';
        else {
          const w = Math.max(0.5, hgt * 0.07), y = o.type === 'underline' ? r[1] + w * 0.8 : r[1] + hgt * 0.42;
          s += `${rgb(o.color)} RG ${n(w)} w ${n(r[0])} ${n(y)} m ${n(r[2])} ${n(y)} l S `;
        }
      }
      d.QuadPoints = q;
      ap = C.form(s, RB, res);
      break;
    }
    case 'note': {
      d.Subtype = 'Text'; d.Name = 'Comment'; d.Open = false;
      d.Rect = [o.x, o.y - 22, o.x + 22, o.y];
      const s = `/G gs ${rgb(o.color)} rg 0 0 0 RG 0.5 w ` + svgPathToOps(notePath(o.x, o.y)) + ' B 0 0 0 RG 1 w ' + `${n(o.x + 5)} ${n(o.y - 7)} m ${n(o.x + 17)} ${n(o.y - 7)} l ${n(o.x + 5)} ${n(o.y - 11)} m ${n(o.x + 14)} ${n(o.y - 11)} l S`;
      ap = C.form(s, d.Rect, res);
      break;
    }
    case 'ink': {
      d.Subtype = 'Ink';
      d.InkList = o.paths.map((p) => p.slice());
      d.BS = { W: o.width || 2, S: 'S' };
      let s = `/G gs ${rgb(o.color)} RG ${n(o.width || 2)} w 1 J 1 j `;
      for (const p of o.paths) s += (p.length < 4 ? pathOps([p[0], p[1], p[0] + 0.01, p[1]]) : pathOps(p)) + ' S ';
      ap = C.form(s, RB, res);
      break;
    }
    case 'polygon': {
      d.Subtype = o.closed === false ? 'PolyLine' : 'Polygon';
      d.Vertices = o.points.slice();
      d.BS = { W: o.width || 1.5 };
      if (o.fill) d.IC = hexToRgb(o.fill);
      const s = `/G gs ${rgb(o.color)} RG ${o.fill ? rgb(o.fill) + ' rg ' : ''}${n(o.width || 1.5)} w 1 j ` + pathOps(o.points) + (o.closed === false ? ' S' : o.fill ? ' h B' : ' h S');
      ap = C.form(s, RB, res);
      break;
    }
    case 'line': case 'arrow': {
      d.Subtype = 'Line';
      d.L = [o.x1, o.y1, o.x2, o.y2];
      d.LE = [PDFName.of('None'), PDFName.of(o.type === 'arrow' ? 'OpenArrow' : 'None')];
      const w = o.width || 1.5;
      d.BS = { W: w, S: o.dash ? 'D' : 'S', ...(o.dash ? { D: [w * 3, w * 2] } : {}) };
      let s = `/G gs ${rgb(o.color)} RG ${n(w)} w 1 J 1 j ${o.dash ? `[${n(w * 3)} ${n(w * 2)}] 0 d ` : ''}${n(o.x1)} ${n(o.y1)} m ${n(o.x2)} ${n(o.y2)} l S `;
      if (o.type === 'arrow') { const a = arrowHead(o.x1, o.y1, o.x2, o.y2, Math.max(8, w * 4)); s += `[] 0 d ${pathOps(a)} S`; }
      ap = C.form(s, RB, res);
      break;
    }
    case 'rect': case 'ellipse': {
      d.Subtype = o.type === 'rect' ? 'Square' : 'Circle';
      const r = normRect(o.rect), w = o.width ?? 1.5;
      d.Rect = r; d.BS = { W: w, S: o.dash ? 'D' : 'S', ...(o.dash ? { D: [w * 3, w * 2] } : {}) };
      if (o.fill) d.IC = hexToRgb(o.fill);
      const x0 = r[0] + w / 2, y0 = r[1] + w / 2, x1 = r[2] - w / 2, y1 = r[3] - w / 2;
      const shape = o.type === 'rect' ? `${n(x0)} ${n(y0)} ${n(x1 - x0)} ${n(y1 - y0)} re` : ellipseOps(x0, y0, x1, y1);
      const paint = o.fill && w ? 'B' : o.fill ? 'f' : w ? 'S' : 'n';
      const s = `/G gs ${w ? rgb(o.color) + ' RG ' : ''}${o.fill ? rgb(o.fill) + ' rg ' : ''}${n(w)} w ${o.dash ? `[${n(w * 3)} ${n(w * 2)}] 0 d ` : ''}${shape} ${paint}`;
      ap = C.form(s, r, res);
      break;
    }
    case 'freetext': {
      d.Subtype = 'FreeText';
      const r = normRect(o.rect); d.Rect = r;
      const F = frameOf(o);
      const font = await C.font(o);
      const fs = o.fontSize || 12;
      d.DA = PDFString.of(`/Helv ${n(fs)} Tf ${rgb(o.color || '#000000')} rg`);
      d.Q = o.align === 'center' ? 1 : o.align === 'right' ? 2 : 0;
      d.BS = { W: o.borderWidth || 0 };
      if (o.rot) d.Rotate = o.rot;
      const bw = o.borderWidth || 0;
      let s = '/G gs ';
      if (o.fill) s += `${rgb(o.fill)} rg 0 0 ${n(F.w)} ${n(F.h)} re f `;
      if (bw) s += `${rgb(o.borderColor || o.color)} RG ${n(bw)} w ${n(bw / 2)} ${n(bw / 2)} ${n(F.w - bw)} ${n(F.h - bw)} re S `;
      s += await textOps(C, o, { ...o, rect: [0, 0, F.w, F.h] }, 'F1', font);
      const m = F.m.slice(0, 4).concat([0, 0]);
      ap = C.form(s, [0, 0, F.w, F.h], { ...res, Font: { F1: font.ref } }, o.rot ? m : null);
      break;
    }
    case 'stamp': {
      d.Subtype = 'Stamp'; d.Name = PDFName.of('PVStamp');
      const r = normRect(o.rect); d.Rect = r;
      const F = frameOf(o);
      const fb = await C.font({ font: 'sans', bold: true }), fr = await C.font({ font: 'sans' });
      const bw = Math.max(1.5, F.h * 0.06);
      let s = `/G gs ${rgb(o.color)} RG ${n(bw)} w ` + roundRectOps(bw / 2, bw / 2, F.w - bw, F.h - bw, F.h * 0.14) + ' S ';
      for (const L of stampLayout(o, F.w, F.h)) {
        const f = L.bold ? fb : fr, nm = L.bold ? 'F1' : 'F2';
        const tw = f.widthOfTextAtSize(L.t, L.fs);
        s += `BT /${nm} ${n(L.fs)} Tf ${rgb(o.color)} rg 1 0 0 1 ${n(L.x - tw / 2)} ${n(L.y)} Tm ${f.encodeText(L.t).toString()} Tj ET `;
      }
      ap = C.form(s, [0, 0, F.w, F.h], { ...res, Font: { F1: fb.ref, F2: fr.ref } }, o.rot ? F.m.slice(0, 4).concat([0, 0]) : null);
      break;
    }
    case 'link': {
      d.Subtype = 'Link'; d.Rect = normRect(o.rect); d.Border = [0, 0, 0]; delete d.CA; delete d.C;
      if (o.url) d.A = { S: 'URI', URI: PDFString.of(o.url) };
      else if (o.dest != null) {
        const tp = C.lib.getPages()[Math.min(o.dest, C.lib.getPageCount() - 1)];
        d.Dest = [tp.ref, PDFName.of('Fit')];
      }
      break;
    }
    default: return null;
  }
  if (ap) d.AP = { N: ap };
  d.PVData = PDFHexString.fromText(JSON.stringify({ ...o, page: undefined }));
  const dict = ctx.obj(d);
  // sözlük içinde iç içe JS nesneleri (BS, A, AP) pdf-lib tarafından sözlüğe çevrilir; adlar
  for (const k of ['Subtype', 'Name', 'Type']) if (typeof d[k] === 'string') dict.set(PDFName.of(k), PDFName.of(d[k]));
  const ref = ctx.register(dict);
  page.node.addAnnot(ref);
  // yanıtlar: üst açıklamaya bağlı (IRT) Text açıklamaları
  for (const rp of o.replies || []) {
    const rd = ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: d.Rect, F: 2 | 4 | 32, IRT: ref, RT: 'R', T: C.str(rp.author || ''), Contents: C.str(rp.text || ''), M: pdfDate(rp.date), P: pageRef, PVReply: true });
    rd.set(PDFName.of('Subtype'), PDFName.of('Text'));
    page.node.addAnnot(ctx.register(rd));
  }
  return ref;
}

// "M x y L x y Q ..." biçimli SVG yolunu PDF işleçlerine (yalnız M/L/H/V/Q/Z)
function svgPathToOps(d) {
  const t = d.match(/[MLHVQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi);
  let s = '', i = 0, cx = 0, cy = 0, cmd = '';
  const num = () => +t[i++];
  while (i < t.length) {
    if (/[A-Z]/i.test(t[i])) cmd = t[i++];
    switch (cmd) {
      case 'M': cx = num(); cy = num(); s += `${n(cx)} ${n(cy)} m `; cmd = 'L'; break;
      case 'L': cx = num(); cy = num(); s += `${n(cx)} ${n(cy)} l `; break;
      case 'H': cx = num(); s += `${n(cx)} ${n(cy)} l `; break;
      case 'V': cy = num(); s += `${n(cx)} ${n(cy)} l `; break;
      case 'Q': { const qx = num(), qy = num(), x = num(), y = num(); s += `${n(cx + 2 / 3 * (qx - cx))} ${n(cy + 2 / 3 * (qy - cy))} ${n(x + 2 / 3 * (qx - x))} ${n(y + 2 / 3 * (qy - y))} ${n(x)} ${n(y)} c `; cx = x; cy = y; break; }
      case 'C': { const a = num(), b = num(), c2 = num(), d2 = num(), x = num(), y = num(); s += `${n(a)} ${n(b)} ${n(c2)} ${n(d2)} ${n(x)} ${n(y)} c `; cx = x; cy = y; break; }
      case 'Z': s += 'h '; cmd = ''; break;
      default: i++;
    }
  }
  return s;
}

// ---- sayfa içeriğine yazılan nesneler ----
async function contentOps(C, page, o) {
  let s = '';
  const F = frameOf(o);
  const op = o.opacity ?? 1;
  const gsName = op < 1 ? page.node.newExtGState('PVGs', C.ctx.register(C.gs(op))) : null;
  s += `q ${F.m.map(n).join(' ')} cm ${gsName ? '/' + gsName.asString().slice(1) + ' gs ' : ''}`;
  switch (o.type) {
    case 'whiteout':
      s += `${rgb(o.fill || '#ffffff')} rg 0 0 ${n(F.w)} ${n(F.h)} re f `;
      break;
    case 'mark': {
      const ops = svgPathToOps(markPath(o.shape, F.w, F.h));
      if (o.shape === 'dot') s += `${rgb(o.color || '#000000')} rg ${ops} f `;
      else s += `${rgb(o.color || '#000000')} RG ${n(Math.max(1, Math.min(F.w, F.h) * 0.12))} w 1 J 1 j ${ops} S `;
      break;
    }
    case 'text': case 'textedit': {
      if (o.type === 'textedit') s += `${rgb(o.bg || '#ffffff')} rg 0 0 ${n(F.w)} ${n(F.h)} re f `;
      else if (o.fill) s += `${rgb(o.fill)} rg 0 0 ${n(F.w)} ${n(F.h)} re f `;
      const font = await C.font(o);
      const fn = page.node.newFontDictionary('PVF', font.ref).asString().slice(1);
      s += await textOps(C, o, { ...o, rect: [0, 0, F.w, F.h] }, fn, font);
      break;
    }
    case 'image': case 'signature': {
      const img = await C.image(o.src);
      const xn = page.node.newXObject('PVImg', img.ref).asString().slice(1);
      s += `${n(F.w)} 0 0 ${n(F.h)} 0 0 cm /${xn} Do `;
      break;
    }
    default: return '';
  }
  return s + 'Q\n';
}

function contentsArray(page) {
  const ctx = page.doc.context;
  const c = page.node.get(PDFName.of('Contents'));
  if (!c) return [];
  const v = c instanceof PDFRef ? ctx.lookup(c) : c;
  if (v instanceof PDFArray) { const out = []; for (let i = 0; i < v.size(); i++) out.push(v.get(i)); return out; }
  return [c];
}

export async function bakeAll(lib, objs, { flatten = false } = {}) {
  const C = new Ctx(lib);
  const pages = lib.getPages();
  let count = 0;
  for (let pi = 0; pi < pages.length; pi++) {
    const page = pages[pi];
    const list = objs.filter((o) => o.page === pi);
    if (!list.length) continue;
    const content = list.filter((o) => (TYPES[o.type] || {}).kind === 'content' || (flatten && (TYPES[o.type] || {}).kind === 'annot'));
    const annots = list.filter((o) => (TYPES[o.type] || {}).kind === 'annot' && !flatten);
    for (const o of annots) { await writeAnnot(C, page, page.ref, o); count++; }
    if (content.length) {
      let ops = '';
      const srcRefs = [];
      const stored = [];
      for (const o of content) {
        if (TYPES[o.type].kind === 'annot') { ops += await flattenOps(C, page, o); continue; }
        ops += await contentOps(C, page, o);
        const keep = { ...o, page: undefined };
        if (o.src) { const r = C.ctx.register(C.ctx.flateStream(o.src)); srcRefs.push(r); keep.src = null; keep.srcRef = r.objectNumber; }
        stored.push(keep);
        count++;
      }
      const ctx = C.ctx;
      const qRef = ctx.register(ctx.flateStream('q\n'));
      const QRef = ctx.register(ctx.flateStream('Q\n'));
      const myRef = ctx.register(ctx.flateStream(ops));
      const arr = [qRef, ...contentsArray(page), QRef, myRef];
      page.node.set(PDFName.of('Contents'), ctx.obj(arr));
      if (!flatten || stored.length) {
        page.node.set(PDFName.of('PVContent'), ctx.obj([qRef, QRef, myRef]));
        page.node.set(PDFName.of('PVObjs'), PDFHexString.fromText(JSON.stringify(stored)));
        if (srcRefs.length) page.node.set(PDFName.of('PVSrc'), ctx.obj(srcRefs));
      }
    }
  }
  const { bakeFields } = await import('../ops/forms.js');
  await bakeFields(lib, objs);
  const info = lib.getInfoDict();
  if (count && !flatten) info.set(PDFName.of('PVObjs'), PDFNumber.of(count)); else info.delete(PDFName.of('PVObjs'));
  lib.setProducer('PDFView');
  lib.setModificationDate(new Date());
}

// düzleştirme: açıklamanın görünüm akışını sayfa içeriğine çiz
async function flattenOps(C, page, o) {
  const tmp = C.lib.getPages()[0];
  const before = new Set();
  const ref = await writeAnnot(C, page, page.ref, o);
  if (!ref) return '';
  const dict = C.ctx.lookup(ref);
  // açıklamayı sayfadan kaldır, görünümünü içerik olarak çiz
  const annots = page.node.Annots();
  if (annots) { const i = annots.indexOf(ref); if (i >= 0) annots.remove(i); }
  const apN = dict.get(PDFName.of('AP')) && C.ctx.lookup(dict.get(PDFName.of('AP'))).get(PDFName.of('N'));
  if (!apN) return '';
  const form = C.ctx.lookup(apN);
  const bb = form.dict.get(PDFName.of('BBox')).asArray().map((x) => x.asNumber());
  const R = dict.get(PDFName.of('Rect')).asArray().map((x) => x.asNumber());
  const mtx = form.dict.get(PDFName.of('Matrix'));
  let m = [1, 0, 0, 1, 0, 0];
  if (mtx) m = mtx.asArray().map((x) => x.asNumber());
  // dönüştürülmüş BBox'ı Rect'e eşle
  const pts = [[bb[0], bb[1]], [bb[2], bb[1]], [bb[0], bb[3]], [bb[2], bb[3]]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const tx0 = Math.min(...pts.map((p) => p[0])), ty0 = Math.min(...pts.map((p) => p[1])), tx1 = Math.max(...pts.map((p) => p[0])), ty1 = Math.max(...pts.map((p) => p[1]));
  const sx = (R[2] - R[0]) / Math.max(1e-6, tx1 - tx0), sy = (R[3] - R[1]) / Math.max(1e-6, ty1 - ty0);
  const A = [sx, 0, 0, sy, R[0] - tx0 * sx, R[1] - ty0 * sy];
  const M = [A[0] * m[0], A[3] * m[1], A[0] * m[2], A[3] * m[3], A[0] * m[4] + A[4], A[3] * m[5] + A[5]];
  form.dict.delete(PDFName.of('Matrix'));
  const xn = page.node.newXObject('PVFl', apN).asString().slice(1);
  void tmp; void before;
  return `q ${M.map(n).join(' ')} cm /${xn} Do Q\n`;
}

// ---- dosyadan geri okuma ----
export async function importPV(lib) {
  const ctx = lib.context;
  const out = [];
  const pages = lib.getPages();
  const textOf = (v) => (v instanceof PDFHexString || v instanceof PDFString ? v.decodeText() : null);
  for (let pi = 0; pi < pages.length; pi++) {
    const page = pages[pi];
    const annots = page.node.Annots();
    if (annots) {
      const keep = [];
      for (let i = 0; i < annots.size(); i++) {
        const ref = annots.get(i);
        const d = ref instanceof PDFRef ? ctx.lookup(ref) : ref;
        if (!(d instanceof PDFDict)) { keep.push(ref); continue; }
        if (d.get(PDFName.of('PVReply'))) continue;
        const pv = textOf(d.get(PDFName.of('PVData')));
        if (pv) {
          try { const o = JSON.parse(pv); o.page = pi; const c = textOf(d.get(PDFName.of('Contents'))); if (c != null) o.contents = c; out.push(o); continue; } catch {}
        }
        keep.push(ref);
      }
      if (keep.length !== annots.size()) page.node.set(PDFName.of('Annots'), ctx.obj(keep));
    }
    const pvc = page.node.get(PDFName.of('PVContent'));
    const pvo = textOf(page.node.get(PDFName.of('PVObjs')));
    if (pvc && pvo) {
      const rm = new Set(ctx.lookup(pvc).asArray().map((r) => r.tag));
      const arr = contentsArray(page).filter((r) => !(r instanceof PDFRef && rm.has(r.tag)));
      page.node.set(PDFName.of('Contents'), ctx.obj(arr));
      const srcMap = new Map();
      const ps = page.node.get(PDFName.of('PVSrc'));
      if (ps) for (const r of ctx.lookup(ps).asArray()) srcMap.set(r.objectNumber, r);
      for (const o of JSON.parse(pvo)) {
        o.page = pi;
        if (o.srcRef != null && srcMap.has(o.srcRef)) {
          const st = ctx.lookup(srcMap.get(o.srcRef));
          const bytes = st instanceof PDFRawStream ? decodePDFRawStream(st).decode() : st.getContents();
          o.src = new TextDecoder().decode(bytes);
          delete o.srcRef;
        }
        out.push(o);
      }
    }
    for (const k of ['PVContent', 'PVObjs', 'PVSrc']) page.node.delete(PDFName.of(k));
  }
  lib.getInfoDict().delete(PDFName.of('PVObjs'));
  return out;
}

export { contentsArray, Ctx, textOps, ellipseOps };
