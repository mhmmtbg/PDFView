// PDFView derlemesi: src/ → dist/pdfview.html (tek dosya; pdf.js, pdf-lib, yazı tipleri ve tüm kaynaklar gömülü,
// ağ gerekmez) ve launcher/pdfview.html (exe'ye gömülen kopya). Kullanım: node build.mjs [--watch]
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const D = path.dirname(new URL(import.meta.url).pathname);
const nm = (p) => path.join(D, 'node_modules', p);
const b64 = (p) => fs.readFileSync(p).toString('base64');

function assets() {
  const a = { cmap: {}, std: {}, wasm: {}, fonts: {} };
  for (const f of fs.readdirSync(nm('pdfjs-dist/cmaps'))) if (f.endsWith('.bcmap')) a.cmap[f] = b64(nm('pdfjs-dist/cmaps/' + f));
  for (const f of fs.readdirSync(nm('pdfjs-dist/standard_fonts'))) if (/\.(pfb|ttf)$/.test(f)) a.std[f] = b64(nm('pdfjs-dist/standard_fonts/' + f));
  for (const f of fs.readdirSync(nm('pdfjs-dist/wasm'))) if (/\.(wasm|js)$/.test(f)) a.wasm[f] = b64(nm('pdfjs-dist/wasm/' + f));
  for (const f of fs.readdirSync(path.join(D, 'src/assets/fonts'))) if (f.endsWith('.ttf')) a.fonts[f.replace('.ttf', '')] = b64(path.join(D, 'src/assets/fonts', f));
  a.icc = b64(path.join(D, 'src/assets/srgb.icc'));
  a.worker = fs.readFileSync(nm('pdfjs-dist/build/pdf.worker.min.mjs'), 'utf8');
  return a;
}

function ocrAssets() {
  return {
    worker: fs.readFileSync(nm('tesseract.js/dist/worker.min.js'), 'utf8'),
    core: fs.readFileSync(nm('tesseract.js-core/tesseract-core-simd-lstm.wasm.js'), 'utf8'),
    tur: b64(nm('@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz')),
    eng: b64(nm('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')),
  };
}

function scriptFonts() {
  // imza için el yazısı yazı tipleri (yalnız ekranda; PDF'e görüntü olarak girer)
  let css = '';
  for (const [fam, pkg, w] of [['Dancing Script', 'dancing-script', 400], ['Great Vibes', 'great-vibes', 400]]) {
    for (const [sub, range] of [['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
      ['latin-ext', 'U+0100-02AF,U+0304,U+0308,U+0329,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF']]) {
      const f = nm(`@fontsource/${pkg}/files/${pkg}-${sub}-${w}-normal.woff2`);
      css += `@font-face{font-family:'${fam}';font-style:normal;font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${b64(f)}) format('woff2');unicode-range:${range}}\n`;
    }
  }
  return css;
}

const jsonSafe = (o) => JSON.stringify(o).replace(/<\//g, '<\\/').replace(/<!--/g, '<\\u0021--');

async function build() {
  const t0 = Date.now();
  const r = await esbuild.build({
    entryPoints: [path.join(D, 'src/main.js')], bundle: true, format: 'iife', write: false, minify: true, target: 'chrome110',
    legalComments: 'none', charset: 'utf8', logLevel: 'warning',
    define: { __PV_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync(path.join(D, 'package.json'))).version) },
  });
  const js = r.outputFiles[0].text;
  const css = fs.readFileSync(nm('pdfjs-dist/web/pdf_viewer.css'), 'utf8').replace(/url\((["']?)images\/[^)]*\)/g, 'none')
    + '\n' + scriptFonts() + '\n' + fs.readFileSync(path.join(D, 'src/style.css'), 'utf8');
  const safe = (s) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  let html = fs.readFileSync(path.join(D, 'src/index.html'), 'utf8');
  html = html.replace('/*CSS*/', () => css)
    .replace('<!--ASSETS-->', () => '<script type="application/json" id="pv-assets">' + jsonSafe(assets()) + '</script>\n<script type="application/json" id="pv-ocr">' + jsonSafe(ocrAssets()) + '</script>')
    .replace('/*JS*/', () => safe(js));
  fs.writeFileSync(path.join(D, 'dist/pdfview.html'), html);
  fs.writeFileSync(path.join(D, 'launcher/pdfview.html.gz'), zlib.gzipSync(html, { level: 9 }));
  console.log('dist/pdfview.html', (html.length / 1048576).toFixed(1), 'MB', Date.now() - t0, 'ms');
}
await build();
