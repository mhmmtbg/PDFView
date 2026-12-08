# Açıklama araçları: fareyle çizim, metin seçiminden vurgu, not, metin kutusu, damga; kaydet → PyMuPDF ile doğrula
import fitz
from pw_util import *

async def drag(pg, x0, y0, x1, y1, steps=8):
    await pg.mouse.move(x0, y0); await pg.mouse.down()
    for i in range(1, steps + 1): await pg.mouse.move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps)
    await pg.mouse.up(); await pg.wait_for_timeout(150)

async def t(p):
    b, pg, errs = await start(p)
    await open_fixture(pg, 'ornek.pdf')
    await pg.evaluate("pvApp.view.setScale(1)")
    await pg.wait_for_timeout(500)
    box = await pg.evaluate("(()=>{const r=pvApp.view.pageDiv(0).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]})()")
    L, T = box[0], box[1]
    # Yorum modu
    await pg.click('#rightrail .tb[data-mode=comment]')
    # metin seçimi + vurgu: textLayer'da ilk satırı seç
    await pg.click('#subbar .tb[data-tool=highlight]')
    await drag(pg, L + 75, T + 133, L + 300, T + 133, 12)
    # kalem
    await pg.click('#subbar .tb[data-tool=ink]')
    await drag(pg, L + 100, T + 400, L + 300, T + 450)
    # dikdörtgen
    await pg.click('#subbar .tb[data-tool=rect]')
    await drag(pg, L + 100, T + 500, L + 250, T + 600)
    # ok
    await pg.click('#subbar .tb[data-tool=arrow]')
    await drag(pg, L + 300, T + 500, L + 450, T + 560)
    # not
    await pg.click('#subbar .tb[data-tool=note]')
    await pg.mouse.click(L + 500, T + 300)
    await pg.wait_for_timeout(200)
    await pg.keyboard.type('Bu bir not: ğüşiöç')
    await pg.keyboard.press('Escape')
    # metin yorumu
    await pg.click('#subbar .tb[data-tool=freetext]')
    await pg.mouse.click(L + 100, T + 650)
    await pg.wait_for_timeout(200)
    await pg.keyboard.type('Metin kutusu İĞÜŞ')
    await pg.mouse.click(L + 520, T + 700)  # dışarı tıkla: bitir (ve yeni kutu oluşturmasın diye önce araç değiştir)
    await pg.wait_for_timeout(200)
    # damga
    await pg.evaluate("pvApp.setTool('stamp')")
    await pg.mouse.click(L + 400, T + 750)
    await pg.wait_for_timeout(300)
    await pg.evaluate("pvApp.setTool('select')")
    await pg.screenshot(path=OUT + '/03_annots.png')
    objs = await pg.evaluate("pvApp.doc.model.objs.map(o=>o.type+':'+(o.text||o.contents||o.label||''))")
    print('model', objs)
    # dolgu kipi: metin ekle + imza (yazarak)
    out = await bytes_of_doc(pg)
    open(OUT + '/annot.pdf', 'wb').write(out)
    d = fitz.open(stream=out, filetype='pdf')
    print('annots p1', [(a.type[1], a.info.get('content', '')[:30]) for a in d[0].annots()])
    print('errors', errs[:10])
    await b.close()
if __name__ == "__main__": run(t)
