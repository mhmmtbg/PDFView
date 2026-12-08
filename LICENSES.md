# Üçüncü parti bileşenler

PDFView'in `dist/pdfview.html` ve `dist/PDFView.exe` dosyalarına gömülen bileşenler. Hepsi ticari kullanıma uygun açık kaynak lisanslıdır (GPL/AGPL bileşen yoktur).

| Bileşen | Kullanım | Lisans |
|---|---|---|
| [pdf.js / pdfjs-dist](https://github.com/mozilla/pdf.js) | PDF görüntüleme, metin ve form katmanı, arama | Apache-2.0 |
| pdf.js içindeki OpenJPEG, JBIG2, QCMS wasm modülleri | JPEG 2000 / JBIG2 görsel çözme, renk yönetimi | BSD-2-Clause, Apache-2.0, MIT (pdfjs-dist/wasm/LICENSE_*) |
| pdf.js CMap ve standart yazı tipleri (Foxit, Liberation) | CJK kodlama, gömülmemiş yazı tipleri | Adobe CMap lisansı (BSD-3), Apache-2.0, SIL OFL 1.1 |
| [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) | PDF yazma, şifreleme | MIT |
| [@cantoo/fontkit](https://github.com/cantoo-scribe/fontkit) | Yazı tipi alt kümesi gömme | MIT |
| [fflate](https://github.com/101arrowz/fflate) | ZIP / Deflate (docx, xlsx, pptx, TIFF) | MIT |
| [node-forge](https://github.com/digitalbazaar/forge) | PKCS#12 okuma, PKCS#7 imza ve doğrulama | BSD-3-Clause (GPL-2.0 ile çift lisans; BSD seçilmiştir) |
| [Tesseract.js](https://github.com/naptha/tesseract.js) ve tesseract.js-core | OCR motoru | Apache-2.0 |
| [tessdata (tur, eng; best_int)](https://github.com/tesseract-ocr/tessdata_best) | OCR dil verileri | Apache-2.0 |
| [lucide](https://lucide.dev) | Arayüz simgeleri | ISC |
| [Liberation Fonts](https://github.com/liberationfonts) (Sans, Serif, Mono) | Ekleme / düzenleme yazı tipleri (Türkçe karakterler) | SIL OFL 1.1 (src/assets/fonts/LICENSE_LIBERATION.txt) |
| [Dancing Script](https://github.com/googlefonts/DancingScript), [Great Vibes](https://github.com/googlefonts/great-vibes) (@fontsource) | Yazılı imza yazı tipleri | SIL OFL 1.1 |
| [go-webview2](https://github.com/jchv/go-webview2), [go-winloader](https://github.com/jchv/go-winloader) | Exe penceresi (WebView2) | MIT |
| golang.org/x/sys | Windows çağrıları | BSD-3-Clause |
| sRGB ICC profili (LittleCMS ile üretildi) | PDF/A çıktı amacı | Kamu malı |

Derleme araçları (pakete girmez): esbuild (MIT), Go (BSD-3), rsrc (MIT), Playwright, PyMuPDF, LibreOffice (yalnız testlerde).
