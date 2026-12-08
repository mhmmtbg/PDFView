# Sentetik test belgeleri (yalnız yapay içerik): Türkçe metin, başlıklar, tablo, görsel, form, yer imleri, taranmış sayfa
import os, io
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
from PIL import Image, ImageDraw, ImageFont
D = os.path.dirname(os.path.abspath(__file__)) + '/fixtures/'
F = os.path.dirname(os.path.abspath(__file__)) + '/../src/assets/fonts/'
pdfmetrics.registerFont(TTFont('Sans', F + 'LiberationSans-Regular.ttf'))
pdfmetrics.registerFont(TTFont('SansB', F + 'LiberationSans-Bold.ttf'))
pdfmetrics.registerFont(TTFont('Serif', F + 'LiberationSerif-Regular.ttf'))

def ornek():
    c = canvas.Canvas(D + 'ornek.pdf', pagesize=A4)
    c.setTitle('Örnek Belge'); c.setAuthor('Test')
    W, H = A4
    for p in range(1, 13):
        c.bookmarkPage('p%d' % p)
        c.addOutlineEntry('Bölüm %d — Çalışma ilkeleri' % p, 'p%d' % p, level=0)
        c.setFont('SansB', 20); c.drawString(60, H - 80, 'Bölüm %d: Şartname ve İş Listesi' % p)
        c.setFont('Sans', 11)
        y = H - 120
        txt = ('Bu sayfa sentetik bir test belgesidir. Türkçe karakterler: ç Ç ğ Ğ ı İ ö Ö ş Ş ü Ü. '
               'Uygulama arayüzü, kullanıcıların alışkın olduğu deneyimi sunmalıdır. Performans kriteri: '
               'yüksek çözünürlüklü belgelerde donma yaşanmamalıdır. ') * 3
        words = txt.split(' '); line = ''
        for w in words:
            if c.stringWidth(line + w + ' ', 'Sans', 11) > W - 120:
                c.drawString(60, y, line); y -= 15; line = ''
            line += w + ' '
        c.drawString(60, y, line); y -= 30
        if p == 2:
            c.setFont('SansB', 11)
            cols = ['Modül', 'Durum', 'Tutar']
            rows = [['Görüntüleme', 'Tamam', '1.250,50'], ['Dönüştürme', 'Sürüyor', '3.400,00'], ['OCR', 'Bekliyor', '980,75'], ['İmzalama', 'Tamam', '12.000,00']]
            x0 = [60, 220, 380]
            for i, t in enumerate(cols): c.drawString(x0[i], y, t)
            c.setFont('Sans', 11)
            for r in rows:
                y -= 18
                for i, t in enumerate(r): c.drawString(x0[i], y, t)
            y -= 30
        if p == 3:
            img = Image.new('RGB', (600, 300), '#2a6fdb'); d = ImageDraw.Draw(img)
            for k in range(0, 600, 40): d.line([(k, 0), (600 - k, 300)], fill='#ffd54f', width=6)
            b = io.BytesIO(); img.save(b, 'JPEG', quality=92); b.seek(0)
            from reportlab.lib.utils import ImageReader
            c.drawImage(ImageReader(b), 60, y - 200, width=400, height=200)
            y -= 230
        c.setFont('Serif', 9); c.setFillColor(HexColor('#555555'))
        c.drawString(60, 40, 'Sayfa %d — TC: 12345678901 — e-posta: deneme@ornek.com.tr' % p)
        c.setFillColor(HexColor('#000000'))
        c.showPage()
    c.save()

def form():
    c = canvas.Canvas(D + 'form.pdf', pagesize=A4)
    W, H = A4
    c.setFont('SansB', 16); c.drawString(60, H - 70, 'Başvuru Formu')
    c.setFont('Sans', 11)
    f = c.acroForm
    c.drawString(60, H - 120, 'Ad Soyad:'); f.textfield(name='adsoyad', x=160, y=H - 128, width=300, height=20, borderWidth=1)
    c.drawString(60, H - 160, 'Şehir:'); f.choice(name='sehir', options=['Ankara', 'İstanbul', 'İzmir'], value='Ankara', x=160, y=H - 168, width=200, height=20)
    c.drawString(60, H - 200, 'Onaylıyorum:'); f.checkbox(name='onay', x=160, y=H - 205, size=16)
    c.drawString(60, H - 260, 'Açıklama: ________________________________')
    c.drawString(60, H - 300, '[ ] Evet   [ ] Hayır')
    c.showPage(); c.save()

def taranmis():
    img = Image.new('L', (1240, 1754), 255); d = ImageDraw.Draw(img)
    fnt = ImageFont.truetype(F + 'LiberationSerif-Regular.ttf', 36)
    fb = ImageFont.truetype(F + 'LiberationSans-Bold.ttf', 48)
    d.text((120, 120), 'TARANMIŞ BELGE', font=fb, fill=0)
    lines = ['Bu sayfa bir tarayıcıdan gelmiş gibi', 'görüntü olarak üretilmiştir.', 'Şirket çalışanları için güvenlik', 'talimatı ve öğrenci başvuruları.', 'Görüşme tarihi: 08.12.2026']
    for i, l in enumerate(lines): d.text((120, 260 + i * 70), l, font=fnt, fill=0)
    img = img.rotate(0.4, fillcolor=255)
    b = io.BytesIO(); img.save(b, 'PNG'); b.seek(0)
    c = canvas.Canvas(D + 'taranmis.pdf', pagesize=A4)
    from reportlab.lib.utils import ImageReader
    c.drawImage(ImageReader(b), 0, 0, width=A4[0], height=A4[1]); c.showPage(); c.save()

ornek(); form(); taranmis()
img = Image.new('RGB', (320, 200), '#e53935'); ImageDraw.Draw(img).ellipse([60, 20, 260, 180], fill='#fff59d'); img.save(D + 'gorsel.png')
print('ok')
