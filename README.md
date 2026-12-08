# PDFView

PDF belgelerini görüntüleyen, düzenleyen, yorumlayan, imzalayan ve dönüştüren, Acrobat benzeri arayüze sahip **kurulumsuz ve internetsiz** masaüstü uygulaması.

## Kullanım

- `dist/PDFView.exe` (Windows 10/11, **kurulum ve yönetici yetkisi gerektirmez**): çift tıklayın ya da PDF'leri exe'nin üzerine sürükleyin. Uygulama kendi penceresinde açılır (Windows ile gelen Microsoft Edge **WebView2**; sekme / adres çubuğu yoktur) ve ekranı kaplar. **F11** tam ekran. WebView2 bulunmazsa Edge / Chrome uygulama penceresi kullanılır; tarayıcı penceresini zorlamak için `PDFVIEW_BROWSER=1`.
- `dist/pdfview.html`: aynı arayüz, tek dosya; Chrome / Edge'de açılır (kaydetme indirme ya da "Farklı kaydet" penceresiyle olur; son açılanlar listesi ve Office dönüştürmesi yalnız exe'de).
- İnternet bağlantısı kullanılmaz: pdf.js, pdf-lib, yazı tipleri, OCR motoru ve Türkçe / İngilizce dil verileri dosyanın içindedir.

Exe'de **Kaydet (Ctrl+S)** açılan dosyanın üzerine yazar (önce geçici dosyaya yazılır, bitince yerine konur; yarıda kalan yazma özgün dosyayı bozmaz). **Farklı kaydet** Windows'un kendi penceresini açar.

## Arayüz

Acrobat düzeni korunmuştur; yeni bir şey öğrenmeden kullanılabilir.

- **Menü çubuğu**: Dosya, Düzenle, Görünüm, Araçlar, Pencere, Yardım.
- **Sekmeler**: birden çok PDF aynı anda açılır; sekmeler sürüklenerek sıralanır, orta tıkla kapanır. **Bölünmüş görünüm** (Pencere ▸ Bölünmüş görünüm) iki belgeyi ya da aynı belgenin iki yerini yan yana gösterir.
- **Hızlı erişim çubuğu**: Aç, Kaydet, Yazdır, Geri al / Yinele, Seçim, El aracı, yakınlaştırma, sayfa gezinme, görünümü döndürme, vurgu / not / kalem / metin, İmzala, Bul.
- **Sol panel** (daraltılabilir, genişliği sürüklenerek ayarlanır): sayfa küçük resimleri (sürükle-bırak ile sıralama, başka sekmeye / dosyadan sayfa bırakma, çoklu seçim ve sağ tık menüsü), yer imleri (ekle, yeniden adlandır, taşı, sil), ekler, katmanlar, arama sonuçları, dijital imzalar.
- **Sağ ray (Araçlar)**: Yorum, PDF düzenle, Sayfaları düzenle, Doldur ve imzala, Form hazırla, Koru, Karart, Dışa aktar, Birleştir, Sıkıştır, Metin tanıma, Diğer. Bir araç kümesi seçilince üstte o kümenin araç çubuğu, sağda bağlamsal panel (yorum listesi, özellikler, karartma listesi) açılır.
- **Durum çubuğu**: sayfa / toplam, seçim bilgisi, sayfa boyutu (mm), sayfaya / genişliğe sığdır, yakınlaştırma kaydırıcısı.
- **Aydınlık / karanlık tema**, okuma modu (Ctrl+H), tam ekran (F11). Görsel efekt (gölge, parlama, bulanıklık) kullanılmaz.

## Özellikler

| Modül | İçerik |
|---|---|
| Görüntüleme ve gezinme | Sanallaştırılmış sayfa yükleme (yalnız görünen sayfalar çizilir), tek sayfa / sürekli / iki sayfa / kitap görünümü, yatay ve sarmal kaydırma, görünümü döndürme, Ctrl+tekerlek ile imlecin olduğu yere yakınlaştırma, el aracı (ve basılı Boşluk ile geçici el aracı), bul (büyük/küçük harf, tam kelime), tüm sonuçları listeleyen gelişmiş arama, bağlantılar, katmanlar, ekler |
| Yorum | Vurgu, altı çizili, üstü çizili, dalgalı çizgi (metin seçerek ya da alan çizerek), yapışkan not, metin yorumu (kutu), kalem, çizgi, ok, dikdörtgen, elips, çokgen, hazır ve özel damgalar (ONAYLANDI, TASLAK, GİZLİ …; adlı / tarihli; görselden damga). Renk, saydamlık, kalınlık, dolgu, kesikli çizgi. Yorum paneli: listeleme, arama, tür / yazar süzgeci, yanıtlama, düzenleme, silme, yorum özeti (HTML), XFDF dışa aktarma. Başka programlarla eklenmiş yorumlar da listelenir ve silinebilir |
| PDF düzenleme | **Metni düzenle**: sayfadaki metne tıklayıp yerinde düzenleme (yazı tipi ailesi, boyut, kalınlık, renk ve arka plan rengi özgün metinden alınır); metin ekleme (yazı tipi, boyut, renk, kalın / italik / altı çizili, hizalama, satır aralığı); görsel ekleme, taşıma, boyutlandırma, değiştirme; bağlantı (web adresi ya da sayfa); beyaz örtü |
| Sayfa yönetimi | Ekleme (boş, dosyadan, panodan), silme, kalıcı döndürme, sürükle-bırak ile sıralama, çoğaltma, başka dosyadan sayfa değiştirme, ayıklama (tek dosya ya da sayfa başına dosya, isteğe bağlı silme), bölme (her N sayfa, aralıklar, en büyük dosya boyutu, yer imleri), birleştirme (dosya başına yer imi, sayfa aralığı seçimi), kırpma (kenar boşlukları, sayfada çizerek, beyaz kenarları otomatik bulma), sayfa boyutu değiştirme / ölçekleme. Silinen sayfalara giden yer imi ve bağlantılar komşu sayfaya yönlendirilir; silinen sayfaların içeriği dosyadan atılır |
| Tasarım öğeleri | Metin / görsel filigran (açı, saydamlık, konum, döşeme, önde / arkada, canlı önizleme), üstbilgi ve altbilgi (6 konum; sayfa no, toplam, tarih, saat, dosya adı, yazar), sayfa numarası, Bates numaralandırma, arka plan (renk / görsel). Hepsi işaretli eklenir, "Tasarım öğelerini kaldır" ile geri alınabilir |
| Formlar ve imza | Varolan formları doldurma (değerler kaydedilir); metin alanı, onay kutusu, seçenek düğmesi, açılır liste, liste kutusu, tarih, imza alanı, düğme oluşturma; metindeki `____` ve `[ ]` kalıplarından otomatik alan bulma. **E-imza**: yazarak (el yazısı yazı tipleri), fareyle / dokunmatik ekranla çizerek ya da görselden (beyaz arka plan saydam yapılır); kayıtlı imzalar ve baş harfler; ✓ ✗ ● işaretleri ve tarih. **Dijital imza**: .p12 / .pfx sertifikasıyla PKCS#7 (adbe.pkcs7.detached, SHA-256) imza, görünür imza kutusu; **imza doğrulama** (belge imzadan sonra değişti mi, imzalayan, zaman) |
| OCR | Tesseract (gömülü) ile Türkçe + İngilizce metin tanıma; taranmış sayfalara görünmez metin katmanı eklenir — sayfa aranabilir, seçilebilir, kopyalanabilir, dışa aktarılabilir olur; görünüm değişmez |
| Güvenlik | Açma parolası, izin parolası ve kısıtlamaları (yazdırma, değişiklik, kopyalama, yorum, form doldurma, sayfa düzenleme), AES-256 / AES-128 şifreleme, güvenliği kaldırma, şifreli belgeleri açma. **Karartma**: alan çizerek, seçili metinden, sözcük / liste / düzenli ifade / hazır kalıplarla (T.C. kimlik no, e-posta, telefon, IBAN, tarih, kart no) arayarak ya da sayfanın tamamı; uygulayınca işaretli bölgedeki metin, görsel ve çizimler dosyadan **gerçekten silinir** (yalnız üstü boyanmaz), isteğe bağlı OCR ile sayfa yeniden aranabilir yapılır. Gizli bilgi temizliği (meta veri, betikler, ekler, yorumlar, form alanları, bağlantılar, yer imleri) |
| Sıkıştırma ve standartlar | Düşük (kayıpsız yapı temizliği) / orta (150 dpi) / yüksek (96 dpi) / özel: görseller hedef çözünürlüğe indirilip yeniden sıkıştırılır (yalnız küçülüyorsa), gri tonlama, meta veri temizliği, kullanılmayan nesnelerin atılması. **PDF/A-2b** dışa aktarma (XMP, sRGB çıktı amacı; gömülü olmayan yazı tipi uyarısı) |
| Dönüştürme | PDF'ten: **Word (.docx)** (başlıklar, paragraflar, kalın/italik, sekmeler, görseller), **Excel (.xlsx)** (sütunları algılanan tablolar; Türkçe sayı biçimi sayıya çevrilir), **PowerPoint (.pptx)** (her sayfa bir slayt), PNG / JPEG / çok sayfalı TIFF (72–600 dpi), düz metin, HTML, PDF/A. PDF'e: görseller (PNG, JPEG, GIF, BMP, WebP, TIFF), metin, HTML, boş sayfa, panodaki görsel. **Office kurulu bilgisayarda** (exe): Word / Excel / PowerPoint → PDF ve PDF → Word dönüştürmesi Office'in kendisiyle yapılır (en yüksek düzen doğruluğu) |
| Diğer | Belge özellikleri (başlık, yazar, konu, anahtar sözcükler düzenlenebilir; yazı tipleri, sürüm, güvenlik), iki belgeyi metin olarak karşılaştırma ve yan yana gösterme, mesafe ölçümü, ek dosya ekleme / kaydetme, yazdırma (sayfa aralığı, tek/çift, ters sıra, yorumlarla ya da yorumsuz, 150–300 dpi, kâğıda sığdır / gerçek boyut) |

### Düzenlenebilirlik

Eklenen yorumlar, metinler, görseller, imzalar ve işaretler kaydedilene kadar taşınabilir, boyutlanabilir, silinebilir; **Geri al / Yinele** (Ctrl+Z / Ctrl+Y) her işlemi kapsar (sayfa işlemleri dahil). Kaydedilince yorumlar gerçek PDF açıklaması (Acrobat ve diğer görüntüleyicilerde aynı görünür), metin / görsel / imza sayfa içeriği olarak yazılır. PDFView ile yeniden açılan dosyada bu nesneler **yine düzenlenebilir**. "Düzleştirerek kaydet" yorumları sayfaya işler.

## Klavye kısayolları

| Kısayol | İşlev |
|---|---|
| Ctrl+O / Ctrl+N | Aç / Boş PDF |
| Ctrl+S / Ctrl+Shift+S | Kaydet / Farklı kaydet |
| Ctrl+P | Yazdır |
| Ctrl+W, Ctrl+Tab | Sekmeyi kapat, sonraki sekme |
| Ctrl+Z / Ctrl+Y | Geri al / Yinele |
| Ctrl+F / Ctrl+Shift+F | Bul / tüm sonuçları listele |
| Ctrl+G | Sayfaya git |
| Ctrl + / Ctrl − / Ctrl+tekerlek | Yakınlaştır / uzaklaştır |
| Ctrl+0 / Ctrl+1 / Ctrl+2 | Sayfaya sığdır / %100 / genişliğe sığdır |
| Ctrl+Shift+ + / − | Görünümü döndür |
| Boşluk (basılı) | Geçici el aracı |
| Sol / Sağ ok, Home / End | Önceki / sonraki, ilk / son sayfa |
| V, H, U, S, P, T | Seçim, el, vurgu, not, kalem, metin |
| Del, ok tuşları | Seçili nesneyi sil, kaydır (Shift: 10 pt) |
| Ctrl+C / X / V / D | Nesneyi kopyala / kes / yapıştır / çoğalt |
| Ctrl+B | Yer imi ekle |
| Ctrl+D | Belge özellikleri |
| F4, F11, Ctrl+H, F1 | Sol panel, tam ekran, okuma modu, kısayollar |

## Derleme

Gerekenler: Node.js 18+, Go 1.24+ (exe için).

```sh
npm ci
node build.mjs          # dist/pdfview.html (tek dosya) + launcher/pdfview.html.gz
sh build_exe.sh         # ayrıca dist/PDFView.exe (Windows, amd64)
```

Simge değişirse: `python3 launcher/make_icon.py` (playwright, pillow ve [rsrc](https://github.com/akavel/rsrc) gerekir).

### Yapı

```
src/
  index.html, style.css, main.js, app.js   uygulama kabuğu ve denetleyici
  core/  pdfjs.js (gömülü pdf.js), doc.js (belge modeli, geri al, kaydetme), host.js (exe köprüsü / tarayıcı)
  ui/    shell.js (menüler, araç çubukları, kısayollar), panels.js (sol/sağ paneller), docview.js (pdf.js görüntüleyici), dom.js, icons.js
  annot/ util.js, layer.js (SVG açıklama katmanı), tools.js (fare etkileşimi), bake.js (PDF'e yazma / geri okuma)
  ops/   pages, design, security, redact, convert, tiff, insert, sign, forms, compress, ocr, edittext, print, info, text
launcher/  Go başlatıcı: WebView2 penceresi, Windows dosya pencereleri, yerel dosya köprüsü, Office dönüştürmesi
test/      Playwright uçtan uca testleri ve sentetik test belgeleri
```

- Görüntüleme: **pdf.js** (Mozilla) — sanallaştırma, metin katmanı, form katmanı, arama.
- Yazma: **@cantoo/pdf-lib** (pdf-lib'in şifreleme destekli bakımlı çatalı) ve **@cantoo/fontkit** (yazı tipi alt kümesi gömme; Türkçe karakterler için Liberation yazı tipleri).
- Exe'de dosyalar yalnız `127.0.0.1` üzerinde, rastgele anahtarla çalışan küçük bir köprüyle okunur / yazılır; köprü yalnız kullanıcının Windows pencerelerinde seçtiği ya da exe'ye bıraktığı dosyalara erişir.

### Testler

```sh
python3 test/make_fixtures.py     # sentetik test belgeleri
node build.mjs
cd test && python3 pw_annot.py && python3 pw_ops.py && python3 pw_more.py && python3 pw_more2.py && python3 pw_more3.py && python3 pw_sig.py
```

Testler Playwright (Chromium) ile arayüzü fareyle kullanır ve üretilen dosyaları PyMuPDF, LibreOffice ve OpenSSL ile bağımsız olarak doğrular (açıklamalar, form değerleri, karartma sonrası metnin silindiği, şifreleme, dijital imzanın `openssl cms -verify` ile geçerliliği, docx/xlsx/pptx'in açıldığı, OCR metni).

## Bilinen sınırlar

- "Metni düzenle", özgün metni arka plan rengiyle örtüp yerine en yakın yazı tipi ailesiyle (Arial / Times / Courier uyumlu) yeni metin yazar; özgün gömülü yazı tipi kullanılmaz ve paragraf akışı yeniden düzenlenmez.
- Karartma uygulanan sayfa görüntüye dönüşür (o sayfadaki metin ancak OCR ile geri gelir); diğer sayfalar etkilenmez.
- Yerleşik Word / Excel dönüştürücüsü metin, başlık, tablo sütunları ve görselleri aktarır; karmaşık sayfa düzenleri için exe'de Office ile dönüştürme seçeneği kullanılmalıdır.
- Dijital imza .p12 / .pfx dosyasıyla yapılır; akıllı kart / e-imza kartı (PKCS#11) ve zaman damgası (TSA) desteklenmez. Doğrulamada sertifika zinciri çevrimdışı olduğu için güven deposuna karşı denetlenmez.
- PDF/A çıktısı en iyi çaba ile üretilir; resmî uygunluk için veraPDF ile denetlenmesi önerilir.

## Lisanslar

Bkz. [LICENSES.md](LICENSES.md). Uygulamada kullanılan tüm üçüncü parti bileşenler ticari kullanıma uygun açık kaynak lisanslıdır.
