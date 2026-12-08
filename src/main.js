// PDFView giriş noktası
import { App } from './app.js';
import * as shell from './ui/shell.js';
import { loadScreenFonts } from './annot/util.js';
import { initPdfjs } from './core/pdfjs.js';
import * as host from './core/host.js';
import { toast, alertBox } from './ui/dom.js';

async function main() {
  initPdfjs();
  const app = new App();
  window.pvApp = app; // test ve hata ayıklama için
  shell.init(app);
  loadScreenFonts();
  // exe'ye bırakılan dosyalar: #open=yol1\nyol2
  const hash = new URLSearchParams(location.hash.slice(1));
  const open = hash.get('open');
  if (open) {
    history.replaceState(null, '', location.pathname);
    for (const p of open.split('\n').filter(Boolean)) await app.openPath(p);
  }
  window.addEventListener('error', (e) => { console.error(e.error || e.message); });
  window.addEventListener('unhandledrejection', (e) => { const m = String(e.reason && e.reason.message || e.reason); if (!/İptal edildi|AbortError|Rendering cancelled/.test(m)) { console.error(e.reason); toast('Hata: ' + m, 'err', 5000); } });
  void host; void alertBox;
}
main();
