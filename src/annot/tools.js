// Araç etkileşimi: seçme / taşıma / boyutlandırma, çizim araçları, metin işaretleme (seçili metinden), not,
// metin kutusu, damga, görsel ve imza yerleştirme, beyaz örtü, karartma işareti, bağlantı.
import { uid } from '../core/doc.js';
import { bbox, moved, resized, normRect, nowIso, measure, TYPES, guessFont } from './util.js';
import { renderObj, svgEl, layoutText } from './layer.js';
import { h, toast } from '../ui/dom.js';

const DRAG_TOOLS = new Set(['rect', 'ellipse', 'line', 'arrow', 'ink', 'whiteout', 'redact', 'link', 'freetext', 'text', 'polygon', 'field', 'cropbox']);
export const MARKUP = new Set(['highlight', 'underline', 'strike', 'squiggly']);

export class Interaction {
  constructor(app) {
    this.app = app;
    this.drag = null;
    this.clip = null;
    this.placing = null; // {type, src, w, h, label, sub, color}
    this.poly = null;
  }

  get doc() { return this.app.doc; }
  get view() { return this.app.view; }
  opts(tool) { return this.app.toolOpts(tool); }

  attach(view) {
    const sc = view.scroller;
    sc.addEventListener('pointerdown', (e) => this.down(e, view), true);
    sc.addEventListener('pointermove', (e) => this.move(e, view));
    sc.addEventListener('pointerup', (e) => this.up(e, view), true);
    sc.addEventListener('dblclick', (e) => this.dbl(e, view), true);
    sc.addEventListener('mouseup', (e) => this.textSelectionDone(e, view));
    sc.addEventListener('contextmenu', (e) => this.context(e, view));
  }

  // araç değişince sayfa katmanlarının olay yakalama durumu
  updateCapture(view) {
    if (!view) return;
    const t = this.app.tool;
    const cap = DRAG_TOOLS.has(t) || t === 'note' || t === 'stamp' || this.placing;
    view.scroller.querySelectorAll('.pv-layer').forEach((l) => { l.classList.toggle('capture', !!cap); });
  }

  objAt(e) {
    const g = e.target.closest && e.target.closest('.pv-layer .obj, .pv-layer .sel');
    if (!g) return null;
    return this.doc.getObj(g.dataset.id);
  }

  down(e, view) {
    if (e.button !== 0 || view.hand || view.spaceDown) return;
    const app = this.app;
    if (app.view !== view) app.focusView(view);
    const doc = view.doc, tool = app.tool;
    if (e.target.closest('.note-pop, .textedit-box, .edit-hl')) return;
    // düzenleme sürerken sayfaya tıklamak yalnız düzenlemeyi bitirir
    if (this.editing) { e.preventDefault(); e.stopPropagation(); this.editing.commit(); return; }
    // tutamaç: seçili nesneyi boyutla
    const hd = e.target.closest && e.target.closest('.pv-layer .handle');
    if (hd && (tool === 'select' || doc.selection.size)) {
      const o = doc.getObj(hd.closest('.sel').dataset.id);
      if (o) { this.startDrag(e, view, { mode: 'resize', h: hd.dataset.h, o, b0: bbox(o) }); return; }
    }
    if (this.placing) { this.place(e, view); return; }
    if (tool === 'select' || MARKUP.has(tool) || tool === 'edittext') {
      const o = this.objAt(e);
      if (o) {
        if (e.shiftKey || e.ctrlKey) { doc.selection.has(o.id) ? doc.selection.delete(o.id) : doc.selection.add(o.id); }
        else if (!doc.selection.has(o.id)) { doc.selection.clear(); doc.selection.add(o.id); }
        app.selectionChanged();
        if (o.locked) { e.preventDefault(); return; }
        this.startDrag(e, view, { mode: 'move', o, objs: [...doc.selection].map((id) => doc.getObj(id)).filter(Boolean) });
        return;
      }
      if (doc.selection.size && !e.shiftKey) { doc.selection.clear(); app.selectionChanged(); }
      if (MARKUP.has(tool) && !e.target.closest('.textLayer span, .textLayer br')) {
        const p = view.hitPage(e.clientX, e.clientY);
        if (p) this.startDrag(e, view, { mode: 'create', tool, page: p.index, p0: p, p1: p });
      }
      return;
    }
    const p = view.hitPage(e.clientX, e.clientY);
    if (!p) return;
    if (tool === 'note') { e.preventDefault(); e.stopPropagation(); this.createNote(view, p); return; }
    if (tool === 'stamp') { e.preventDefault(); e.stopPropagation(); this.placeStamp(view, p); return; }
    if (tool === 'polygon') {
      e.preventDefault(); e.stopPropagation();
      if (!this.poly || this.poly.page !== p.index) this.poly = { page: p.index, pts: [p.x, p.y] };
      else {
        const [x0, y0] = this.poly.pts; const s = view.pageView(p.index).viewport.scale;
        if (this.poly.pts.length >= 6 && Math.hypot(p.x - x0, p.y - y0) * s < 8) { this.finishPolygon(view, true); return; }
        this.poly.pts.push(p.x, p.y);
      }
      this.preview(view, this.poly.page, this.polyObj());
      return;
    }
    if (DRAG_TOOLS.has(tool)) this.startDrag(e, view, { mode: 'create', tool, page: p.index, p0: p, p1: p, path: tool === 'ink' ? [p.x, p.y] : null });
  }

  startDrag(e, view, d) {
    e.preventDefault(); e.stopPropagation();
    window.getSelection().removeAllRanges();
    d.x0 = e.clientX; d.y0 = e.clientY; d.view = view; d.moved = false;
    d.page = d.page ?? d.o.page;
    this.drag = d;
    try { view.scroller.setPointerCapture(e.pointerId); } catch {}
  }

  move(e, view) {
    if (this.poly && this.app.tool === 'polygon') {
      const p = view.hitPage(e.clientX, e.clientY);
      if (p && p.index === this.poly.page) this.preview(view, this.poly.page, this.polyObj([p.x, p.y]));
      return;
    }
    if (this.placing) { this.ghost(e, view); return; }
    const d = this.drag; if (!d || d.view !== view) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 3) return;
    d.moved = true;
    const p = view.toPdf(d.page, e.clientX, e.clientY);
    const p0 = view.toPdf(d.page, d.x0, d.y0);
    if (d.mode === 'move') {
      const dx = p.x - p0.x, dy = p.y - p0.y;
      d.temp = d.objs.map((o) => moved(o, dx, dy));
      this.app.redrawPage(view, d.page, d.temp);
    } else if (d.mode === 'resize') {
      d.temp = [this.resizeObj(d, p, p0, e.shiftKey)];
      this.app.redrawPage(view, d.page, d.temp);
    } else if (d.mode === 'create') {
      d.p1 = p;
      if (d.path) { const s = view.pageView(d.page).viewport.scale; const L = d.path.length; if (Math.hypot(p.x - d.path[L - 2], p.y - d.path[L - 1]) * s > 1.5) d.path.push(p.x, p.y); }
      this.preview(view, d.page, this.newObj(d, e.shiftKey));
    }
  }

  resizeObj(d, p, p0, keepRatio) {
    const o = d.o;
    if (d.h === 'p1' || d.h === 'p2') { const c = JSON.parse(JSON.stringify(o)); c[d.h === 'p1' ? 'x1' : 'x2'] = p.x; c[d.h === 'p1' ? 'y1' : 'y2'] = p.y; return c; }
    const b = d.b0.slice(); const dx = p.x - p0.x, dy = p.y - p0.y;
    if (d.h.includes('w')) b[0] += dx; if (d.h.includes('e')) b[2] += dx;
    if (d.h.includes('s')) b[1] += dy; if (d.h.includes('n')) b[3] += dy;
    let nb = normRect(b);
    if ((keepRatio || o.type === 'image' || o.type === 'signature') && d.h.length === 2) {
      const r0 = (d.b0[2] - d.b0[0]) / Math.max(1e-6, d.b0[3] - d.b0[1]);
      const w = nb[2] - nb[0], hh = nb[3] - nb[1];
      if (w / hh > r0) { const nw = hh * r0; if (d.h.includes('w')) nb[0] = nb[2] - nw; else nb[2] = nb[0] + nw; }
      else { const nh = w / r0; if (d.h.includes('s')) nb[1] = nb[3] - nh; else nb[3] = nb[1] + nh; }
    }
    if (nb[2] - nb[0] < 2) nb[2] = nb[0] + 2; if (nb[3] - nb[1] < 2) nb[3] = nb[1] + 2;
    return resized(o, d.b0, nb);
  }

  newObj(d, shift) {
    const t = d.tool, o = this.opts(t), a = d.p0, b = d.p1;
    const base = { id: d.id || (d.id = uid()), type: t, page: d.page, color: o.color, opacity: o.opacity, author: this.app.author, date: nowIso() };
    const rot = this.view.pageView(d.page).viewport.rotation;
    let r = normRect([a.x, a.y, b.x, b.y]);
    if (shift && (t === 'rect' || t === 'ellipse')) { const s = Math.max(r[2] - r[0], r[3] - r[1]); r = [a.x < b.x ? a.x : a.x - s, a.y < b.y ? a.y : a.y - s, 0, 0]; r[2] = r[0] + s; r[3] = r[1] + s; }
    switch (t) {
      case 'ink': return { ...base, paths: [d.path.slice()], width: o.width };
      case 'line': case 'arrow': {
        let x2 = b.x, y2 = b.y;
        if (shift) { const ang = Math.round(Math.atan2(y2 - a.y, x2 - a.x) / (Math.PI / 4)) * Math.PI / 4, L = Math.hypot(x2 - a.x, y2 - a.y); x2 = a.x + L * Math.cos(ang); y2 = a.y + L * Math.sin(ang); }
        return { ...base, x1: a.x, y1: a.y, x2, y2, width: o.width, dash: o.dash };
      }
      case 'rect': case 'ellipse': return { ...base, rect: r, width: o.width, fill: o.fill || null, dash: o.dash };
      case 'whiteout': return { ...base, rect: r, fill: o.fill || '#ffffff', color: undefined };
      case 'redact': return { ...base, rect: r, color: '#000000' };
      case 'link': return { ...base, rect: r, url: '', dest: null };
      case 'field': return { ...base, rect: r, ftype: o.ftype || 'text', name: '' };
      case 'cropbox': return { ...base, rect: r };
      case 'highlight': case 'underline': case 'strike': case 'squiggly': return { ...base, rects: [r], text: '' };
      case 'freetext': case 'text': return { ...base, rect: r, rot, text: '', font: o.font, fontSize: o.fontSize, bold: o.bold, italic: o.italic, underline: o.underline, align: o.align, fill: o.fill || null, borderWidth: t === 'freetext' ? o.borderWidth : 0, borderColor: o.borderColor };
    }
    return base;
  }

  preview(view, page, obj) {
    const g = svgEl('g', { opacity: obj && obj.type === 'cropbox' ? 1 : 0.85 });
    if (obj) {
      if (obj.type === 'cropbox' || ((obj.type === 'freetext' || obj.type === 'text') && !obj.text)) {
        const r = normRect(obj.rect || [0, 0, 0, 0]);
        g.append(svgEl('rect', { x: r[0], y: r[1], width: r[2] - r[0], height: r[3] - r[1], class: 'selbox' }));
      } else g.append(renderObj(obj, { scale: view.pageView(page).viewport.scale }));
    }
    this.app.redrawPage(view, page, null, g);
  }

  async up(e, view) {
    const d = this.drag; if (!d || d.view !== view) return;
    this.drag = null;
    try { view.scroller.releasePointerCapture(e.pointerId); } catch {}
    const doc = view.doc, app = this.app;
    if (d.mode === 'move' || d.mode === 'resize') {
      if (d.moved && d.temp) {
        doc.change(d.mode === 'move' ? 'Taşı' : 'Boyutlandır', (m) => {
          for (const t of d.temp) { const i = m.objs.findIndex((x) => x.id === t.id); if (i >= 0) m.objs[i] = { ...t, modified: nowIso() }; }
        });
      } else app.redrawPage(view, d.page);
      return;
    }
    if (d.mode === 'create') {
      const t = d.tool;
      let o = this.newObj(d, e.shiftKey);
      const s = view.pageView(d.page).viewport.scale;
      const dragW = Math.abs(d.p1.x - d.p0.x) * s, dragH = Math.abs(d.p1.y - d.p0.y) * s;
      const tiny = dragW < 4 && dragH < 4;
      if (t === 'cropbox') { app.redrawPage(view, d.page); if (!tiny) app.onCropDrawn(d.page, o.rect); return; }
      if (tiny && (t === 'freetext' || t === 'text')) {
        // tıklama: varsayılan boyutlu kutu
        const fs = o.fontSize || 12, w = 200, hh = fs * 1.6 + 6;
        const rot = o.rot || 0;
        const ww = rot % 180 ? hh : w, hhh = rot % 180 ? w : hh;
        o.rect = rot === 90 ? [d.p0.x - ww, d.p0.y, d.p0.x, d.p0.y + hhh] : rot === 180 ? [d.p0.x - ww, d.p0.y, d.p0.x, d.p0.y + hhh] : rot === 270 ? [d.p0.x, d.p0.y - hhh, d.p0.x + ww, d.p0.y] : [d.p0.x, d.p0.y - hh, d.p0.x + w, d.p0.y];
        o.autoSize = true;
      } else if (tiny && t !== 'ink') { app.redrawPage(view, d.page); return; }
      if (t === 'ink' && d.path.length < 4) o.paths = [[d.path[0], d.path[1]]];
      if (MARKUP.has(t)) o.text = '';
      doc.change(TYPES[t].label + ' ekle', (m) => m.objs.push(o));
      if (t === 'freetext' || t === 'text') { doc.selection.clear(); doc.selection.add(o.id); app.selectionChanged(); this.editText(view, o, true); }
      else if (t === 'link') { doc.selection.clear(); doc.selection.add(o.id); app.selectionChanged(); app.editLink(o); }
      else if (t === 'field') { doc.selection.clear(); doc.selection.add(o.id); app.selectionChanged(); app.editField(o); }
      else if (t === 'redact') app.redactCountChanged && app.redactCountChanged();
    }
  }

  dbl(e, view) {
    const o = this.objAt(e);
    if (o) {
      e.preventDefault(); e.stopPropagation();
      if (o.type === 'freetext' || o.type === 'text' || o.type === 'textedit') this.editText(view, o);
      else if (o.type === 'note' || TYPES[o.type].kind === 'annot') this.app.openNote(view, o);
      else if (o.type === 'link') this.app.editLink(o);
      else if (o.type === 'field') this.app.editField(o);
      return;
    }
    if (this.poly && this.app.tool === 'polygon') { e.preventDefault(); this.finishPolygon(view, false); }
  }

  polyObj(extra) {
    const o = this.opts('polygon');
    return { id: 'poly-prev', type: 'polygon', page: this.poly.page, points: extra ? this.poly.pts.concat(extra) : this.poly.pts.slice(), closed: false, color: o.color, opacity: o.opacity, width: o.width, fill: null };
  }
  finishPolygon(view, closed) {
    if (!this.poly) return;
    const p = this.poly; this.poly = null;
    if (p.pts.length < 6) { this.app.redrawPage(view, p.page); return; }
    const o = this.opts('polygon');
    const obj = { id: uid(), type: 'polygon', page: p.page, points: p.pts, closed, color: o.color, opacity: o.opacity, width: o.width, fill: o.fill || null, author: this.app.author, date: nowIso() };
    view.doc.change('Çokgen ekle', (m) => m.objs.push(obj));
  }

  // seçili metinden vurgu / altı çizili / üstü çizili
  textSelectionDone(e, view) {
    const tool = this.app.tool;
    if (!MARKUP.has(tool) && !this.app.quickMarkup) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    if (!MARKUP.has(tool)) return;
    this.markupFromSelection(view, tool);
  }

  markupFromSelection(view, tool, opts) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const range = sel.getRangeAt(0);
    const byPage = new Map();
    for (const cr of range.getClientRects()) {
      if (cr.width < 1 || cr.height < 1) continue;
      const p = view.hitPage(cr.left + cr.width / 2, cr.top + cr.height / 2);
      if (!p) continue;
      const a = view.toPdf(p.index, cr.left, cr.top), b = view.toPdf(p.index, cr.right, cr.bottom);
      const r = normRect([a.x, a.y, b.x, b.y]);
      if (!byPage.has(p.index)) byPage.set(p.index, []);
      byPage.get(p.index).push(r);
    }
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    sel.removeAllRanges();
    if (!byPage.size) return false;
    const o = opts || this.opts(tool);
    const objs = [];
    for (const [page, rects] of byPage) {
      objs.push({ id: uid(), type: tool, page, rects: mergeRects(rects), text, color: o.color, opacity: o.opacity, author: this.app.author, date: nowIso() });
    }
    view.doc.change(TYPES[tool].label + ' ekle', (m) => m.objs.push(...objs));
    return objs;
  }

  createNote(view, p) {
    const o = this.opts('note');
    const obj = { id: uid(), type: 'note', page: p.index, x: p.x, y: p.y, color: o.color, opacity: 1, contents: '', author: this.app.author, date: nowIso() };
    view.doc.change('Not ekle', (m) => m.objs.push(obj));
    view.doc.selection.clear(); view.doc.selection.add(obj.id); this.app.selectionChanged();
    this.app.openNote(view, obj, true);
  }

  placeStamp(view, p) {
    const st = this.app.currentStamp();
    if (!st) return;
    if (st.src) { this.placing = { type: 'image', src: st.src, w: st.w, h: st.h }; this.place({ clientX: 0, clientY: 0, _p: p }, view); return; }
    const rot = view.pageView(p.index).viewport.rotation;
    const hh = 40 * (st.scale || 1), w = Math.max(120, st.label.length * hh * 0.42 + 24) * (st.sub ? 1.05 : 1);
    const ww = rot % 180 ? hh : w, hv = rot % 180 ? w : hh;
    const obj = { id: uid(), type: 'stamp', page: p.index, rect: [p.x - ww / 2, p.y - hv / 2, p.x + ww / 2, p.y + hv / 2], rot, label: st.label, sub: st.sub || '', color: st.color, opacity: 1, author: this.app.author, date: nowIso() };
    view.doc.change('Damga ekle', (m) => m.objs.push(obj));
    view.doc.selection.clear(); view.doc.selection.add(obj.id); this.app.selectionChanged();
    if (!this.app.stickyTool) this.app.setTool('select');
  }

  // görsel / imza yerleştirme
  startPlacing(p) { this.placing = p; this.app.view && this.updateCapture(this.app.view); toast('Yerleştirmek için sayfaya tıklayın (Esc: vazgeç)'); }
  cancelPlacing() { if (this.placing) { this.placing = null; if (this.ghostPage != null && this.app.view) this.app.redrawPage(this.app.view, this.ghostPage); this.ghostPage = null; this.updateCapture(this.app.view); } }
  ghostObj(view, p) {
    const pl = this.placing, rot = view.pageView(p.index).viewport.rotation;
    const w = rot % 180 ? pl.h : pl.w, hh = rot % 180 ? pl.w : pl.h;
    return { ...(pl.tpl || { type: pl.type, src: pl.src }), id: 'ghost', page: p.index, rect: [p.x - w / 2, p.y - hh / 2, p.x + w / 2, p.y + hh / 2], rot, opacity: 0.7 };
  }
  ghost(e, view) {
    const p = view.hitPage(e.clientX, e.clientY);
    if (this.ghostPage != null && (!p || p.index !== this.ghostPage)) { this.app.redrawPage(view, this.ghostPage); this.ghostPage = null; }
    if (!p) return;
    this.ghostPage = p.index;
    this.preview(view, p.index, this.ghostObj(view, p));
  }
  place(e, view) {
    const p = e._p || view.hitPage(e.clientX, e.clientY);
    if (!p) return;
    e.preventDefault && e.preventDefault(); e.stopPropagation && e.stopPropagation();
    const o = { ...this.ghostObj(view, p), id: uid(), opacity: 1, author: this.app.author, date: nowIso() };
    const label = { signature: 'İmza ekle', image: 'Görsel ekle', mark: 'İşaret ekle', text: 'Metin ekle' }[o.type] || 'Ekle';
    view.doc.change(label, (m) => m.objs.push(o));
    const keep = this.placing.repeat || this.app.stickyTool;
    if (!keep) { this.placing = null; }
    this.ghostPage = null;
    view.doc.selection.clear(); view.doc.selection.add(o.id); this.app.selectionChanged();
    this.updateCapture(view);
  }

  // satır içi metin düzenleyici
  editText(view, o, isNew) {
    if (this.editing) this.editing.commit();
    const pv = view.pageView(o.page);
    if (!pv || !pv.div) return;
    const rot = pv.viewport.rotation, orot = o.rot || 0;
    if (((rot - orot) % 360 + 360) % 360 !== 0) {
      // döndürülmüş görünümde basit düzenleyici
      this.app.textDialog(o);
      return;
    }
    const s = pv.viewport.scale;
    const b = normRect(o.rect);
    const r = pv.div.getBoundingClientRect();
    const tl = view.toClient(o.page, rot === 0 ? b[0] : rot === 90 ? b[2] : rot === 180 ? b[2] : b[0], rot === 0 ? b[3] : rot === 90 ? b[3] : rot === 180 ? b[1] : b[1]);
    const ta = h('textarea', { class: 'textedit-box', spellcheck: 'false' });
    const lt = layoutText(o);
    const pad = lt.pad;
    const w = (rot % 180 ? b[3] - b[1] : b[2] - b[0]), hh = (rot % 180 ? b[2] - b[0] : b[3] - b[1]);
    Object.assign(ta.style, {
      left: (tl.x - r.left - pv.div.clientLeft) + 'px', top: (tl.y - r.top - pv.div.clientTop) + 'px',
      width: w * s + 'px', height: hh * s + 'px', font: `${o.italic ? 'italic ' : ''}${o.bold ? 700 : 400} ${(o.fontSize || 12) * s}px "${({ sans: 'PV Sans', serif: 'PV Serif', mono: 'PV Mono' })[o.font] || 'PV Sans'}"`,
      color: o.color || '#000', background: o.type === 'textedit' ? (o.bg || '#fff') : (o.fill || 'rgba(255,255,255,.92)'), padding: (pad * s) + 'px', textAlign: o.align || 'left',
      lineHeight: (o.lineHeight || 1.18), whiteSpace: o.type === 'textedit' ? 'pre' : 'pre-wrap', overflow: 'hidden', resize: 'none',
    });
    ta.value = o.text || '';
    pv.div.append(ta);
    const hideId = o.id;
    this.app.hiddenObj = hideId; this.app.redrawPage(view, o.page);
    const autosize = () => {
      if (o.type === 'textedit' || o.autoSize) {
        ta.style.height = 'auto';
        ta.style.height = Math.max(ta.scrollHeight, (o.fontSize || 12) * 1.3 * s) + 'px';
        if (o.type === 'textedit' || o.autoSize) {
          const lines = ta.value.split('\n');
          const mw = Math.max(...lines.map((l) => measure(l, o))) + 2 * pad + 4;
          if (o.type === 'textedit' || mw > w) ta.style.width = Math.max(w, mw) * s + 'px';
        }
      }
    };
    ta.addEventListener('input', autosize); autosize();
    let done = false;
    const commit = (cancel) => {
      if (done) return; done = true;
      this.editing = null;
      const text = ta.value;
      const newW = parseFloat(ta.style.width) / s, newH = parseFloat(ta.style.height) / s;
      ta.remove();
      this.app.hiddenObj = null;
      if (o.type === 'textedit' && text === (o.original ?? o.text) && isNew) { view.doc.history.pop(); view.doc.model.objs = view.doc.model.objs.filter((x) => x.id !== o.id); view.doc.selection.clear(); view.doc.emit('model'); return; }
      if (cancel || (text === (o.text || '') && !isNew)) { this.app.redrawPage(view, o.page); if (isNew && !text) view.doc.change('Kaldır', (m) => { m.objs = m.objs.filter((x) => x.id !== o.id); }); return; }
      if (!text.trim() && o.type !== 'textedit') { view.doc.change('Metni sil', (m) => { m.objs = m.objs.filter((x) => x.id !== o.id); }); return; }
      view.doc.change('Metni düzenle', (m) => {
        const x = m.objs.find((q) => q.id === o.id); if (!x) return;
        x.text = text; x.modified = nowIso();
        if (x.autoSize || x.type === 'textedit') {
          const r0 = normRect(x.rect);
          if (rot === 0) { x.rect = [r0[0], r0[3] - newH, r0[0] + Math.max(newW, r0[2] - r0[0]), r0[3]]; }
          if (x.type === 'textedit') x.rect = [r0[0], r0[1], Math.max(r0[2], r0[0] + newW), r0[3]];
        }
      });
    };
    ta.addEventListener('blur', () => commit(false));
    ta.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { commit(isNew && !ta.value); ta.blur(); }
      else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) ta.blur();
    });
    ta.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    this.editing = { commit: () => commit(false) };
    setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 0);
  }

  context(e, view) {
    const o = this.objAt(e);
    if (o) {
      const doc = view.doc;
      if (!doc.selection.has(o.id)) { doc.selection.clear(); doc.selection.add(o.id); this.app.selectionChanged(); }
      this.app.objContextMenu(e, o);
      return;
    }
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && view.scroller.contains(sel.anchorNode)) { this.app.textContextMenu(e, view); return; }
    const p = view.hitPage(e.clientX, e.clientY);
    if (p) this.app.pageContextMenu(e, view, p);
  }
}

// aynı satırdaki bitişik dikdörtgenleri birleştir
function mergeRects(rects) {
  rects.sort((a, b) => b[3] - a[3] || a[0] - b[0]);
  const out = [];
  for (const r of rects) {
    const L = out[out.length - 1];
    if (L && Math.abs(L[1] - r[1]) < (r[3] - r[1]) * 0.4 && Math.abs(L[3] - r[3]) < (r[3] - r[1]) * 0.4 && r[0] <= L[2] + (r[3] - r[1]) * 0.6) {
      L[0] = Math.min(L[0], r[0]); L[2] = Math.max(L[2], r[2]); L[1] = Math.min(L[1], r[1]); L[3] = Math.max(L[3], r[3]);
    } else out.push(r.slice());
  }
  return out;
}

export { guessFont };
