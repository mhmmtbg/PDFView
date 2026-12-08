// pdf.js kurulumu: işçi (worker) gömülü kaynaktan Blob URL ile, CMap / standart yazı tipi / wasm verileri gömülü
// varlıklardan okunur. Ağ ya da dosya erişimi gerekmez.
import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs';

let A0 = null;
export function assets() {
  if (!A0) {
    const el = document.getElementById('pv-assets');
    try { A0 = el ? JSON.parse(el.textContent) : null; } catch (e) { console.error(e); }
    A0 = A0 || { cmap: {}, std: {}, wasm: {}, fonts: {} };
    if (el) el.remove();
  }
  return A0;
}

export function b64ToBytes(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const cache = new Map();
function asset(group, name) {
  const k = group + '/' + name;
  if (!cache.has(k)) {
    const A = assets(); const s = A[group] && A[group][name];
    if (!s) return null;
    cache.set(k, b64ToBytes(s));
  }
  return cache.get(k);
}

export function fontBytes(name) { return asset('fonts', name); }

class EmbeddedDataFactory {
  constructor() { this.cMapUrl = 'pv:cmap/'; this.standardFontDataUrl = 'pv:std/'; this.wasmUrl = 'pv:wasm/'; }
  async fetch({ kind, filename }) {
    const g = kind === 'cMapUrl' ? 'cmap' : kind === 'standardFontDataUrl' ? 'std' : 'wasm';
    const b = asset(g, filename);
    if (!b) throw new Error('Gömülü veri yok: ' + filename);
    return b.slice();
  }
}

let workerUrl = null;
export function initPdfjs() {
  if (!workerUrl && assets().worker) {
    workerUrl = URL.createObjectURL(new Blob([assets().worker], { type: 'text/javascript' }));
    delete assets().worker;
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
  }
  return pdfjsLib;
}

export function openPdf(data, password) {
  initPdfjs();
  return pdfjsLib.getDocument({
    data,
    password,
    BinaryDataFactory: EmbeddedDataFactory,
    cMapUrl: 'pv:cmap/', cMapPacked: true, standardFontDataUrl: 'pv:std/', wasmUrl: 'pv:wasm/',
    useWorkerFetch: false,
    isEvalSupported: false,
    enableXfa: false,
    fontExtraProperties: true,
  });
}

export { pdfjsLib };
