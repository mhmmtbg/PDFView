// Ana makine köprüsü: PDFView.exe (WebView2) içinde Windows Aç / Farklı kaydet pencereleri ve yerel dosya köprüsü
// (127.0.0.1, anahtarlı) kullanılır; düz tarayıcıda File System Access API ya da indirme.
export const native = !!window.__PDFVIEW_NATIVE__;
let fs = null;
async function fsInfo() {
  if (!fs && native && window.pvFsInfo) fs = await window.pvFsInfo();
  return fs;
}
const url = (op, p, extra = '') => `http://127.0.0.1:${fs.port}/${op}?t=${fs.token}&p=${encodeURIComponent(p)}${extra}`;

export const baseName = (p) => String(p).split(/[\\/]/).pop();
export const dirName = (p) => { const s = String(p); const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/')); return i > 0 ? s.slice(0, i) : ''; };

export async function readPath(p) {
  await fsInfo();
  if (!fs) throw new Error('Yerel dosya erişimi yok');
  const r = await fetch(url('read', p));
  if (!r.ok) throw new Error(await r.text() || 'Dosya okunamadı');
  return new Uint8Array(await r.arrayBuffer());
}

export async function writePath(p, bytes) {
  await fsInfo();
  if (!fs) throw new Error('Yerel dosya erişimi yok');
  const CH = 32 << 20;
  if (bytes.length <= CH) {
    const r = await fetch(url('write', p), { method: 'PUT', body: bytes });
    if (!r.ok) throw new Error((await r.text()) || 'Yazılamadı');
    return;
  }
  // büyük dosya: geçici adla parça parça yaz, sonra tek parça olarak yerine koy
  const tmp = p + '.part';
  for (let o = 0; o < bytes.length; o += CH) {
    const r = await fetch(url('write', tmp, o ? '&a=1' : ''), { method: 'PUT', body: bytes.subarray(o, o + CH) });
    if (!r.ok) throw new Error((await r.text()) || 'Yazılamadı');
  }
  const whole = await readPath(tmp).catch(() => null);
  if (!whole || whole.length !== bytes.length) throw new Error('Yazma doğrulanamadı');
  const r = await fetch(url('write', p), { method: 'PUT', body: bytes });
  if (!r.ok) throw new Error((await r.text()) || 'Yazılamadı');
  await fetch(url('remove', tmp), { method: 'POST' });
}

export async function tmpDir() { await fsInfo(); return fs ? fs.tmp : null; }

// Dosya aç: [{name, path?, handle?, bytes}]
export async function openFiles({ title = 'Aç', accept = 'pdf', multi = true } = {}) {
  const filters = {
    pdf: ['PDF belgesi (*.pdf)|*.pdf', '.pdf', 'application/pdf'],
    image: ['Görseller|*.png;*.jpg;*.jpeg;*.gif;*.bmp;*.webp;*.tif;*.tiff', '.png,.jpg,.jpeg,.gif,.bmp,.webp,.tif,.tiff', 'image/*'],
    any: ['Desteklenen dosyalar|*.pdf;*.png;*.jpg;*.jpeg;*.gif;*.bmp;*.webp;*.tif;*.tiff;*.txt;*.html;*.htm;*.docx;*.doc;*.xlsx;*.xls;*.pptx;*.ppt;*.rtf', '.pdf,.png,.jpg,.jpeg,.gif,.bmp,.webp,.tif,.tiff,.txt,.html,.htm,.docx,.doc,.xlsx,.xls,.pptx,.ppt,.rtf', ''],
    office: ['Office belgeleri|*.docx;*.doc;*.rtf;*.xlsx;*.xls;*.pptx;*.ppt', '.docx,.doc,.rtf,.xlsx,.xls,.pptx,.ppt', ''],
    pem: ['Sertifika (*.p12, *.pfx)|*.p12;*.pfx', '.p12,.pfx', ''],
  }[accept] || ['Tüm dosyalar|*.*', '', ''];
  if (native && window.pvOpenDialog) {
    await fsInfo();
    const ps = await window.pvOpenDialog(title, filters[0], multi);
    const out = [];
    for (const p of ps || []) out.push({ name: baseName(p), path: p, bytes: await readPath(p) });
    return out;
  }
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.multiple = multi; inp.accept = filters[1];
    inp.onchange = async () => {
      const out = [];
      for (const f of inp.files) out.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      res(out);
    };
    inp.addEventListener('cancel', () => res([]));
    inp.click();
  });
}

// Farklı kaydet. Döner: {path?|handle?, name} ya da null (iptal)
export async function saveAs(bytes, name, mime = 'application/pdf', startPath = '') {
  if (native && window.pvSaveDialog) {
    await fsInfo();
    const p = await window.pvSaveDialog(name, startPath ? dirName(startPath) : '');
    if (!p) return null;
    await writePath(p, bytes);
    return { path: p, name: baseName(p) };
  }
  if (window.showSaveFilePicker) {
    try {
      const ext = (name.match(/\.[^.]+$/) || ['.pdf'])[0];
      const h = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: ext.slice(1).toUpperCase(), accept: { [mime]: [ext] } }] });
      const w = await h.createWritable(); await w.write(bytes); await w.close();
      return { handle: h, name: h.name };
    } catch (e) {
      if (e && e.name === 'AbortError') return null;
    }
  }
  download(bytes, name, mime);
  return { name };
}

export async function saveTo(target, bytes) {
  if (target.path) return writePath(target.path, bytes);
  if (target.handle) { const w = await target.handle.createWritable(); await w.write(bytes); await w.close(); return; }
  throw new Error('Kaydedilecek yer yok');
}

export function download(bytes, name, mime = 'application/octet-stream') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: mime }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// Birden çok çıktı: exe'de klasör seçilir ve dosyalar oraya yazılır; tarayıcıda ZIP indirilir
export async function saveMany(files, zipName) {
  if (native && window.pvPickFolder) {
    await fsInfo();
    const d = await window.pvPickFolder('Çıktı klasörünü seçin');
    if (!d) return null;
    for (const f of files) await writePath(d + '\\' + f.name, f.bytes);
    return { dir: d, count: files.length };
  }
  if (window.showDirectoryPicker) {
    try {
      const dh = await window.showDirectoryPicker({ mode: 'readwrite' });
      for (const f of files) {
        const fh = await dh.getFileHandle(f.name, { create: true });
        const w = await fh.createWritable(); await w.write(f.bytes); await w.close();
      }
      return { dir: dh.name, count: files.length };
    } catch (e) { if (e && e.name === 'AbortError') return null; }
  }
  const { zipSync } = await import('fflate');
  const z = {};
  for (const f of files) z[f.name] = f.bytes;
  download(zipSync(z, { level: 0 }), zipName, 'application/zip');
  return { zip: zipName, count: files.length };
}

export function showInFolder(p) { if (native && window.pvShowInFolder && p) window.pvShowInFolder(p); }
export function setTitle(t) { document.title = t; if (native && window.pvSetTitle) window.pvSetTitle(t); }

// Microsoft Office ile dönüştürme (yalnız exe; Office kuruluysa)
let officeSeq = 0; const officeWait = new Map();
window.__pvOfficeDone = (id, res) => { const f = officeWait.get(id); if (f) { officeWait.delete(id); f(res); } };
export function office(op, inPath = '', outPath = '') {
  if (!native || !window.pvOffice) return Promise.resolve('HATA: yalnız PDFView.exe içinde');
  const id = 'o' + (++officeSeq);
  return new Promise(async (res) => {
    officeWait.set(id, res);
    const ok = await window.pvOffice(id, op, inPath, outPath);
    if (!ok) { officeWait.delete(id); res('HATA: izin verilmeyen yol'); }
  });
}
let officeApps = null;
export async function officeAvailable() {
  if (officeApps === null) {
    const r = native ? await office('check') : '';
    officeApps = r && !r.startsWith('HATA') ? r.split(',').filter(Boolean) : [];
  }
  return officeApps;
}

export async function fullscreen(on) {
  if (native && window.pvFullscreen) return window.pvFullscreen(on);
  if (on) await document.documentElement.requestFullscreen?.(); else if (document.fullscreenElement) await document.exitFullscreen();
  return on;
}
