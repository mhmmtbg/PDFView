// Küçük DOM yardımcıları: öğe oluşturma, açılır menü, iletişim penceresi, bildirim, meşgul göstergesi
import { ic } from './icons.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}

export function btn(icon, title, onclick, opts = {}) {
  const b = h('button', { class: 'tb' + (opts.cls ? ' ' + opts.cls : ''), title: title + (opts.kb ? ` (${opts.kb})` : ''), onclick, type: 'button' });
  b.innerHTML = (icon ? ic(icon, opts.size || 18) : '') + (opts.label ? `<span>${esc(opts.label)}</span>` : '');
  if (opts.id) b.id = opts.id;
  return b;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- açılır menü ----
let openMenu = null;
export function closeMenus() {
  while (openMenu) { const m = openMenu; openMenu = m._parentMenu || null; m.remove(); m._onclose && m._onclose(); }
  document.querySelectorAll('.menu-btn.open').forEach((b) => b.classList.remove('open'));
}
// items: [{label, icon, kb, action, disabled, checked, sub:[...]} | '-' | {head}]
export function dropdown(items, x, y, { parent = null, onclose = null, minWidth } = {}) {
  if (!parent) closeMenus();
  const m = h('div', { class: 'dropdown' });
  if (minWidth) m.style.minWidth = minWidth + 'px';
  m._parentMenu = parent; m._onclose = onclose;
  let subOpen = null;
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { m.append(h('div', { class: 'msep' })); continue; }
    if (it.head) { m.append(h('div', { class: 'mhead' }, it.head)); continue; }
    const dis = typeof it.disabled === 'function' ? it.disabled() : it.disabled;
    const chk = typeof it.checked === 'function' ? it.checked() : it.checked;
    const b = h('button', { class: 'mi', disabled: !!dis, type: 'button' });
    b.innerHTML = `<span class="ico">${chk ? ic('check', 15) : it.icon ? ic(it.icon, 15) : ''}</span><span class="lb">${esc(it.label)}</span>${it.kb ? `<span class="kb">${esc(it.kb)}</span>` : ''}${it.sub ? `<span class="sub-caret">${ic('right', 14)}</span>` : ''}`;
    if (it.sub) {
      const openSub = () => {
        if (subOpen) { subOpen.remove(); subOpen = null; }
        const r = b.getBoundingClientRect();
        subOpen = dropdown(typeof it.sub === 'function' ? it.sub() : it.sub, r.right - 2, r.top - 4, { parent: m });
        openMenu = subOpen;
      };
      b.addEventListener('mouseenter', openSub);
      b.addEventListener('click', openSub);
    } else {
      b.addEventListener('mouseenter', () => { if (subOpen) { subOpen.remove(); subOpen = null; openMenu = m; } });
      b.addEventListener('click', () => { closeMenus(); it.action && it.action(); });
    }
    m.append(b);
  }
  document.body.append(m);
  const r = m.getBoundingClientRect();
  if (x + r.width > innerWidth - 4) x = parent ? Math.max(4, x - r.width - (parent.getBoundingClientRect().width) + 4) : innerWidth - r.width - 4;
  if (y + r.height > innerHeight - 4) y = Math.max(4, innerHeight - r.height - 4);
  m.style.left = x + 'px'; m.style.top = y + 'px';
  openMenu = m;
  return m;
}
document.addEventListener('mousedown', (e) => { if (openMenu && !e.target.closest('.dropdown') && !e.target.closest('.menu-btn')) closeMenus(); }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openMenu) { closeMenus(); e.stopPropagation(); } }, true);
window.addEventListener('blur', () => closeMenus());

export function contextMenu(e, items) { e.preventDefault(); e.stopPropagation(); dropdown(items, e.clientX, e.clientY); }

// ---- iletişim penceresi ----
// dialog({title, body: Node|string, buttons:[{label, primary, value, action}], width, onOpen}) → Promise(value)
export function dialog({ title, body, buttons = [{ label: 'Tamam', primary: true, value: true }], width, onOpen, left }) {
  return new Promise((resolve) => {
    const ov = document.getElementById('overlay');
    const d = h('div', { class: 'dialog', role: 'dialog' });
    if (width) d.style.width = width + 'px';
    const close = (v) => { d.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const head = h('div', { class: 'dh' }, h('span', {}, title));
    const x = btn('x', 'Kapat', () => close(null)); x.classList.add('sm');
    head.append(x);
    const b = h('div', { class: 'db' });
    if (typeof body === 'string') b.innerHTML = body; else if (body) b.append(body);
    const f = h('div', { class: 'df' });
    if (left) f.append(Object.assign(left, { className: (left.className || '') + ' left' }));
    for (const bt of buttons) {
      const e = h('button', { class: 'tb' + (bt.primary ? ' primary' : ''), type: 'button' }, bt.label);
      e.onclick = async () => {
        if (bt.action) { const r = await bt.action(d); if (r === false) return; close(r === undefined ? bt.value : r); }
        else close(bt.value);
      };
      if (bt.primary) d._primary = e;
      f.append(e);
    }
    d.append(head, b, f);
    ov.append(d);
    const onKey = (e) => {
      if (ov.lastElementChild !== d) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
      else if (e.key === 'Enter' && d._primary && !(e.target && e.target.tagName === 'TEXTAREA') && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); d._primary.click(); }
    };
    document.addEventListener('keydown', onKey, true);
    d._close = close;
    if (onOpen) onOpen(d, close);
    const first = d.querySelector('input:not([type=hidden]):not([disabled]), select, textarea');
    if (first) setTimeout(() => { first.focus(); first.select && first.select(); }, 0);
  });
}

export async function confirm(title, text, okLabel = 'Tamam', danger = false) {
  return !!(await dialog({ title, body: h('div', {}, text), buttons: [{ label: 'Vazgeç', value: false }, { label: okLabel, primary: true, value: true }] }));
}
export async function alertBox(title, text) { await dialog({ title, body: h('div', { style: { whiteSpace: 'pre-wrap' } }, text) }); }
export async function prompt(title, label, value = '', { type = 'text' } = {}) {
  const inp = h('input', { type, value });
  const body = h('div', { class: 'row' }, h('label', {}, label), inp);
  const r = await dialog({ title, body, buttons: [{ label: 'Vazgeç', value: null }, { label: 'Tamam', primary: true, action: () => inp.value }] });
  return r;
}

// ---- bildirim ----
export function toast(msg, kind = '', ms = 3200) {
  for (const o of document.querySelectorAll('#toasts .toast')) if (o.textContent === msg) o.remove();
  const t = h('div', { class: 'toast ' + kind }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), ms);
  return t;
}

// ---- meşgul göstergesi ----
export async function busy(label, fn) {
  const bar = h('div');
  const txt = h('div', {}, label);
  const box = h('div', { class: 'busy' }, h('div', { class: 'box' }, txt, h('div', { class: 'progress' }, bar)));
  let shown = false;
  const tm = setTimeout(() => { document.body.append(box); shown = true; }, 150);
  const prog = (f, t) => { bar.style.width = Math.round(Math.max(0, Math.min(1, f)) * 100) + '%'; if (t) txt.textContent = t; };
  try {
    return await fn(prog);
  } finally {
    clearTimeout(tm);
    if (shown) box.remove();
  }
}
export const tick = () => new Promise((r) => setTimeout(r, 0));

// sürüklenebilir ayırıcı
export function splitter(el, panel, side, key) {
  const saved = +localStorage.getItem('pv.w.' + key);
  if (saved) panel.style.width = saved + 'px';
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = panel.getBoundingClientRect().width;
    const mv = (ev) => { const dx = ev.clientX - x0; panel.style.width = Math.max(160, Math.min(innerWidth * 0.6, w0 + (side === 'left' ? dx : -dx))) + 'px'; };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); try { localStorage.setItem('pv.w.' + key, parseInt(panel.style.width)); } catch {} window.dispatchEvent(new Event('resize')); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
}

export const store = {
  get(k, d) { try { const v = localStorage.getItem('pv.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pv.' + k, JSON.stringify(v)); } catch {} },
};
