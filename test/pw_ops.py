# Sayfa işlemleri, tasarım, güvenlik, karartma, sıkıştırma, dışa aktarma, yeniden açma
import fitz, json, sys
from pw_util import *

async def dlg(pg, js='', click='primary'):
    await pg.wait_for_selector('#overlay .dialog', timeout=10000)
    if js: await pg.evaluate("(d)=>{" + js + "}", None) if False else await pg.evaluate("() => { const d = document.querySelector('#overlay .dialog'); " + js + " }")
    if click == 'primary': await pg.click('#overlay .dialog .df .tb.primary')
    await pg.wait_for_timeout(300)

async def waitidle(pg, ms=600):
    await pg.wait_for_timeout(ms)
    await pg.wait_for_function("!document.querySelector('.busy')", timeout=120000)
    await pg.wait_for_timeout(200)

async def t(p):
    b, pg, errs = await start(p)
    # 1) yeniden açma: PV nesneleri düzenlenebilir mi
    await open_fixture(pg, '../out/annot.pdf') if False else None
    data = open(OUT + '/annot.pdf', 'rb').read()
    import base64
    await pg.evaluate("""async (b) => { const s = atob(b); const u = new Uint8Array(s.length); for (let i=0;i<s.length;i++) u[i]=s.charCodeAt(i); await window.pvApp.openBytes({name:'annot.pdf', bytes:u}); }""", base64.b64encode(data).decode())
    await pg.wait_for_timeout(800)
    n = await pg.evaluate("pvApp.doc.model.objs.length")
    pdfAnn = await pg.evaluate("(async()=>{const p=await pvApp.doc.pdf.getPage(1); return (await p.getAnnotations()).length})()")
    print('reopen: model objs', n, '| pdf.js annots left', pdfAnn)
    await pg.screenshot(path=OUT + '/04_reopen.png')
    await pg.evaluate("pvApp.closeDoc(pvApp.doc, true)")

    await open_fixture(pg, 'ornek.pdf')
    # 2) sayfa döndür / sil / taşı / boş ekle / çoğalt
    await pg.evaluate("(async()=>{const P=await import('./x').catch(()=>null)})()")
    ops = await pg.evaluate("""(async()=>{
      const app = pvApp, d = app.doc;
      const pages = window.__pv_pages;
      return d.pageCount;
    })()""")
    print('pagecount', ops)
    await pg.evaluate("pvApp.doc.mutate('rot', (lib)=>{ const p=lib.getPages()[1]; p.setRotation({type:'degrees', angle:90}); })")
    await waitidle(pg)
    await pg.screenshot(path=OUT + '/05_rot.png')
    # undo
    await pg.evaluate("pvApp.undo()"); await waitidle(pg)
    rot = await pg.evaluate("(async()=>(await pvApp.doc.pdf.getPage(2)).rotate)()")
    print('rotation after undo', rot)
    # thumbs panel context: delete page 3 via app ops (pages module is bundled; use menu)
    await pg.evaluate("document.querySelectorAll('#lpBody .thumb')[2].dispatchEvent(new MouseEvent('click',{bubbles:true}))")
    await pg.click('#lpActions .tb[title^=\"Seçili sayfaları sil\"]')
    await waitidle(pg)
    print('after delete', await pg.evaluate("pvApp.doc.pageCount"))
    # 3) filigran
    await pg.click('#menus .menu-btn:nth-child(4)')
    await pg.click('.dropdown .mi:has-text("Filigran")')
    await dlg(pg)
    await waitidle(pg, 1000)
    # 4) üstbilgi/altbilgi sayfa no
    await pg.click('#menus .menu-btn:nth-child(4)')
    await pg.click('.dropdown .mi:has-text("Sayfa numarası ekle")')
    await dlg(pg)
    await waitidle(pg, 1000)
    await pg.screenshot(path=OUT + '/06_design.png')
    out = await bytes_of_doc(pg)
    open(OUT + '/design.pdf', 'wb').write(out)
    d = fitz.open(stream=out, filetype='pdf')
    print('design: pages', d.page_count, '| p1 text has GİZLİ:', 'GİZLİ' in d[0].get_text(), '| has "1"', d[0].get_text().strip().split('\n')[-3:])
    # 5) karartma: e-posta kalıbı ara ve uygula (OCR kapalı)
    await pg.evaluate("pvApp.setMode('redact')")
    await pg.click('#subbar .tb:has-text("Ara ve işaretle")')
    await dlg(pg, "const s=d.querySelector('select'); s.value='p:email'; s.dispatchEvent(new Event('change'));")
    await waitidle(pg)
    marks = await pg.evaluate("pvApp.doc.model.objs.filter(o=>o.type==='redact').length")
    print('redact marks', marks)
    await pg.click('#subbar .tb:has-text("Karartmayı uygula")')
    await dlg(pg, "d.querySelector('input[type=checkbox]').checked=false;")
    await waitidle(pg, 2000)
    out = await bytes_of_doc(pg)
    d = fitz.open(stream=out, filetype='pdf')
    print('after redact: email in text?', any('deneme@ornek' in pg_.get_text() for pg_ in d), '| file MB', round(len(out)/1e6, 2))
    await pg.screenshot(path=OUT + '/07_redact.png')
    # 6) sıkıştır
    await pg.evaluate("document.querySelector('#rightrail .tb[data-mode=compress]').click()")
    await dlg(pg)
    await waitidle(pg, 2000)
    out2 = await bytes_of_doc(pg)
    print('compress', len(out), '->', len(out2))
    # 7) şifreleme
    await pg.evaluate("document.querySelector('#rightrail .tb[data-mode=protect]').click()")
    await pg.click('#subbar .tb:has-text("Şifrele")')
    await dlg(pg, "const ps=d.querySelectorAll('input[type=password]'); ps[0].value='abc123'; ps[1].value='abc123';")
    out3 = await bytes_of_doc(pg)
    d = fitz.open(stream=out3, filetype='pdf')
    print('encrypted needs pass', d.needs_pass, '| auth', d.authenticate('abc123'), '| pages', d.page_count)
    print('errors', errs[:10])
    await b.close()
if __name__ == "__main__": run(t)
