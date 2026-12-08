// TIFF: çok sayfalı yazma (RGB, Deflate) ve okuma (8 bit; sıkıştırmasız / LZW / PackBits / Deflate; RGB, gri, palet, 1 bit)
import { zlibSync, unzlibSync } from 'fflate';

export function encodeTiff(pages) {
  const parts = [];
  let off = 8;
  const ifds = [];
  for (const p of pages) {
    const rgb = new Uint8Array(p.w * p.h * 3);
    for (let i = 0, j = 0; i < p.w * p.h; i++, j += 3) { rgb[j] = p.data[i * 4]; rgb[j + 1] = p.data[i * 4 + 1]; rgb[j + 2] = p.data[i * 4 + 2]; }
    // yatay fark öngörüsü (Predictor 2) sıkıştırmayı iyileştirir
    for (let y = 0; y < p.h; y++) for (let x = p.w - 1; x > 0; x--) for (let c = 0; c < 3; c++) { const k = (y * p.w + x) * 3 + c; rgb[k] = (rgb[k] - rgb[k - 3]) & 255; }
    const comp = zlibSync(rgb, { level: 6 });
    ifds.push({ p, comp });
  }
  // yerleşim: başlık | her sayfa için [veri][bps(6)][xres(8)][yres(8)][IFD]
  const N = 13;
  const chunks = [];
  let pos = 8;
  const meta = [];
  for (const it of ifds) {
    const dataOff = pos; pos += it.comp.length; if (pos & 1) pos++;
    const bpsOff = pos; pos += 6;
    const xresOff = pos; pos += 8; const yresOff = pos; pos += 8;
    const ifdOff = pos; pos += 2 + N * 12 + 4;
    meta.push({ dataOff, bpsOff, xresOff, yresOff, ifdOff });
  }
  const buf = new Uint8Array(pos);
  const dv = new DataView(buf.buffer);
  buf.set([0x49, 0x49, 42, 0]); dv.setUint32(4, meta[0].ifdOff, true);
  ifds.forEach((it, k) => {
    const m = meta[k], p = it.p;
    buf.set(it.comp, m.dataOff);
    dv.setUint16(m.bpsOff, 8, true); dv.setUint16(m.bpsOff + 2, 8, true); dv.setUint16(m.bpsOff + 4, 8, true);
    const dpi = p.dpi || 150;
    dv.setUint32(m.xresOff, dpi, true); dv.setUint32(m.xresOff + 4, 1, true); dv.setUint32(m.yresOff, dpi, true); dv.setUint32(m.yresOff + 4, 1, true);
    let o = m.ifdOff; dv.setUint16(o, N, true); o += 2;
    const ent = (tag, type, count, val) => { dv.setUint16(o, tag, true); dv.setUint16(o + 2, type, true); dv.setUint32(o + 4, count, true); if (type === 3 && count === 1) dv.setUint16(o + 8, val, true); else dv.setUint32(o + 8, val, true); o += 12; };
    ent(254, 4, 1, k ? 2 : 0); ent(256, 4, 1, p.w); ent(257, 4, 1, p.h); ent(258, 3, 3, m.bpsOff); ent(259, 3, 1, 8); ent(262, 3, 1, 2);
    ent(273, 4, 1, m.dataOff); ent(277, 3, 1, 3); ent(278, 4, 1, p.h); ent(279, 4, 1, it.comp.length);
    ent(282, 5, 1, m.xresOff); ent(283, 5, 1, m.yresOff); ent(317, 3, 1, 2);
    dv.setUint32(o, k + 1 < ifds.length ? meta[k + 1].ifdOff : 0, true);
  });
  void parts; void off; void chunks;
  return buf;
}

export function decodeTiff(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const le = bytes[0] === 0x49;
  const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le);
  let ifd = u32(4);
  const out = [];
  while (ifd && out.length < 500) {
    const n = u16(ifd); const tags = {};
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12, tag = u16(e), type = u16(e + 2), cnt = u32(e + 4);
      const sz = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 }[type] || 1;
      const vo = cnt * sz > 4 ? u32(e + 8) : e + 8;
      const vals = [];
      for (let k = 0; k < Math.min(cnt, 4096); k++) vals.push(type === 3 ? u16(vo + k * 2) : type === 4 ? u32(vo + k * 4) : type === 1 ? bytes[vo + k] : u32(vo + k * 4));
      tags[tag] = vals;
    }
    const W = tags[256][0], H = tags[257][0];
    const bps = (tags[258] || [1])[0], spp = (tags[277] || [1])[0], comp = (tags[259] || [1])[0], photo = (tags[262] || [2])[0], pred = (tags[317] || [1])[0];
    const offs = tags[273] || [], cnts = tags[279] || [], rps = (tags[278] || [H])[0];
    if (comp === 7 || comp === 6) throw new Error('JPEG sıkıştırmalı TIFF desteklenmiyor');
    const rowBytes = Math.ceil(W * bps * spp / 8);
    const raw = new Uint8Array(rowBytes * H);
    let pos = 0;
    offs.forEach((o, si) => {
      const src = bytes.subarray(o, o + cnts[si]);
      let dec;
      if (comp === 1) dec = src;
      else if (comp === 8 || comp === 32946) dec = unzlibSync(src);
      else if (comp === 32773) dec = packbits(src, rowBytes * Math.min(rps, H - si * rps));
      else if (comp === 5) dec = lzw(src, rowBytes * Math.min(rps, H - si * rps));
      else throw new Error('Desteklenmeyen TIFF sıkıştırması: ' + comp);
      raw.set(dec.subarray(0, Math.min(dec.length, raw.length - pos)), pos); pos += dec.length;
    });
    if (pred === 2 && bps === 8) for (let y = 0; y < H; y++) for (let x = spp; x < rowBytes; x++) raw[y * rowBytes + x] = (raw[y * rowBytes + x] + raw[y * rowBytes + x - spp]) & 255;
    const rgba = new Uint8ClampedArray(W * H * 4);
    const pal = tags[320];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = (y * W + x) * 4; let r, g, b, a = 255;
      if (bps === 1) { const bit = (raw[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1; const v = photo === 0 ? (bit ? 0 : 255) : (bit ? 255 : 0); r = g = b = v; }
      else if (photo === 3 && pal) { const i = raw[y * rowBytes + x]; const L = pal.length / 3; r = pal[i] >> 8; g = pal[L + i] >> 8; b = pal[2 * L + i] >> 8; }
      else if (spp >= 3) { const o = y * rowBytes + x * spp; r = raw[o]; g = raw[o + 1]; b = raw[o + 2]; if (spp === 4) a = raw[o + 3]; }
      else { let v = raw[y * rowBytes + x * spp]; if (photo === 0) v = 255 - v; r = g = b = v; if (spp === 2) a = raw[y * rowBytes + x * 2 + 1]; }
      rgba[k] = r; rgba[k + 1] = g; rgba[k + 2] = b; rgba[k + 3] = a;
    }
    out.push({ w: W, h: H, rgba });
    ifd = u32(ifd + 2 + n * 12);
  }
  return Promise.all(out.map(async (p) => {
    const c = document.createElement('canvas'); c.width = p.w; c.height = p.h;
    c.getContext('2d').putImageData(new ImageData(p.rgba, p.w, p.h), 0, 0);
    const b = await new Promise((r) => c.toBlob(r, 'image/png'));
    return { w: p.w, h: p.h, png: new Uint8Array(await b.arrayBuffer()) };
  }));
}
function packbits(src, n) {
  const out = new Uint8Array(n); let i = 0, o = 0;
  while (i < src.length && o < n) { const c = (src[i++] << 24) >> 24; if (c >= 0) { for (let k = 0; k <= c; k++) out[o++] = src[i++]; } else if (c !== -128) { const v = src[i++]; for (let k = 0; k < 1 - c; k++) out[o++] = v; } }
  return out;
}
function lzw(src, n) {
  const out = new Uint8Array(n); let o = 0, bitPos = 0, width = 9;
  let dict = []; const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict[i] = [i]; dict[256] = null; dict[257] = null; width = 9; };
  const read = () => { let v = 0; for (let k = 0; k < width; k++) { const byte = src[(bitPos >> 3)]; v = (v << 1) | ((byte >> (7 - (bitPos & 7))) & 1); bitPos++; } return v; };
  reset(); let prev = null;
  while ((bitPos >> 3) < src.length && o < n) {
    const code = read();
    if (code === 257) break;
    if (code === 256) { reset(); prev = null; continue; }
    let entry = dict[code];
    if (!entry && prev) entry = prev.concat(prev[0]);
    if (!entry) break;
    for (const b of entry) { if (o < n) out[o++] = b; }
    if (prev) dict.push(prev.concat(entry[0]));
    prev = entry;
    if (dict.length + 1 >= (1 << width) && width < 12) width++;
  }
  return out;
}
