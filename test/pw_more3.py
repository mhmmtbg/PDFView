import fitz, os
from pw_util import *
from pw_ops import dlg, waitidle
async def t(p):
    b, pg, errs = await start(p)
    # OCR
    await open_fixture(pg, 'taranmis.pdf')
    await pg.evaluate("document.querySelector('#rightrail .tb[data-mode=ocr]').click()")
    await dlg(pg)
    await pg.wait_for_function("!document.querySelector('.busy')", timeout=300000)
    await pg.wait_for_timeout(1500)
    out = await bytes_of_doc(pg)
    print('OCR text:', fitz.open(stream=out, filetype='pdf')[0].get_text()[:200].replace('\n', ' | '))
    # arama OCR metninde
    await pg.keyboard.press('Control+f'); await pg.keyboard.type('başvuru'); await pg.wait_for_timeout(800)
    print('find count', await pg.evaluate("document.querySelector('#findbar .count').textContent"))
    await pg.screenshot(path=OUT + '/09_ocr.png')
    await pg.keyboard.press('Escape')
    # metin düzenleme
    await open_fixture(pg, 'ornek.pdf')
    await pg.evaluate("pvApp.view.setScale(1)"); await pg.wait_for_timeout(500)
    await pg.evaluate("pvApp.setMode('edit')")
    await pg.click('#subbar .tb[data-tool=edittext]'); await pg.wait_for_timeout(800)
    n = await pg.evaluate("document.querySelectorAll('.edit-hl').length")
    print('edit boxes', n)
    await pg.locator('.edit-hl').first.dispatch_event('pointerdown')
    await pg.wait_for_timeout(300)
    await pg.keyboard.press('Control+a'); await pg.keyboard.type('Bölüm 1: Düzenlenmiş Başlık')
    await pg.evaluate("document.activeElement.blur()"); await pg.wait_for_timeout(300)
    await pg.screenshot(path=OUT + '/10_edittext.png')
    out = await bytes_of_doc(pg)
    d = fitz.open(stream=out, filetype='pdf')
    print('edited title present', 'Düzenlenmiş Başlık' in d[0].get_text())
    d[0].get_pixmap(dpi=60, clip=fitz.Rect(0, 0, 595, 200)).save(OUT + '/edittext_mupdf.png')
    await pg.keyboard.press('Escape')
    # sayfaları düzenle görünümü
    await pg.evaluate("pvApp.setMode('organize')"); await pg.wait_for_timeout(1500)
    await pg.screenshot(path=OUT + '/11_organize.png')
    await pg.evaluate("pvApp.setMode(null)")
    # yer imi ekle
    await pg.evaluate("pvApp.view.page = 5"); await pg.wait_for_timeout(300)
    await pg.keyboard.press('Control+b'); await dlg(pg, "d.querySelector('input').value='Yeni yer imi';")
    await waitidle(pg)
    tree = await pg.evaluate("(async()=>(await pvApp.doc.pdf.getOutline()).map(o=>o.title))()")
    print('outline', tree[:6], len(tree))
    # karanlık tema + bölünmüş görünüm
    await pg.click('#btnTheme')
    await pg.evaluate("pvApp.toggleSplit()"); await pg.wait_for_timeout(1200)
    await pg.screenshot(path=OUT + '/12_dark_split.png')
    print('errors', errs[:6])
    await b.close()
run(t)
