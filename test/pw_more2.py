import fitz, base64, os
from pw_util import *
from pw_ops import dlg, waitidle
from pw_more import grab_download, save_hook

async def drag(pg, x0, y0, x1, y1, steps=6):
    await pg.mouse.move(x0, y0); await pg.mouse.down()
    for i in range(1, steps + 1): await pg.mouse.move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps)
    await pg.mouse.up(); await pg.wait_for_timeout(150)

async def t(p):
    b, pg, errs = await start(p)
    await save_hook(pg)
    # ---- form doldurma
    await open_fixture(pg, 'form.pdf')
    await pg.evaluate("pvApp.view.setScale(1)"); await pg.wait_for_timeout(600)
    inp = pg.locator('.annotationLayer input[type=text]').first
    await inp.fill('Ayşe Yılmaz Çağrı')
    await pg.locator('.annotationLayer input[type=checkbox]').first.check()
    await pg.locator('.annotationLayer select').first.select_option('İzmir')
    await pg.wait_for_timeout(300)
    print('forms dirty', await pg.evaluate("pvApp.doc.formsDirty"), 'doc dirty', await pg.evaluate("pvApp.doc.dirty"))
    out = await bytes_of_doc(pg)
    d = fitz.open(stream=out, filetype='pdf')
    print('form values', {w.field_name: w.field_value for w in d[0].widgets()})
    # ---- form alanı oluşturma (otomatik algıla)
    await pg.evaluate("pvApp.setMode('forms')")
    await pg.click('#subbar .tb:has-text("Otomatik algıla")'); await waitidle(pg)
    print('auto fields', await pg.evaluate("pvApp.doc.model.objs.filter(o=>o.type==='field').map(o=>o.ftype+':'+o.name)"))
    out = await bytes_of_doc(pg)
    d = fitz.open(stream=out, filetype='pdf')
    print('fields after bake', [w.field_name for w in d[0].widgets()])
    # ---- e-imza: yazılı imza oluştur ve yerleştir
    await pg.evaluate("pvApp.setMode('fill')")
    await pg.click('#subbar .tb[data-tool=sign]')
    await pg.click('.dropdown .mi:has-text("İmza ekle")')
    await pg.wait_for_selector('#overlay .dialog .typed-sigs button')
    await pg.wait_for_timeout(400)
    await pg.click('#overlay .dialog .df .tb.primary'); await pg.wait_for_timeout(500)
    box = await pg.evaluate("(()=>{const r=pvApp.view.pageDiv(0).getBoundingClientRect(); return [r.left, r.top]})()")
    await pg.mouse.move(box[0] + 300, box[1] + 500); await pg.mouse.click(box[0] + 300, box[1] + 500)
    await pg.wait_for_timeout(300)
    # ✓ işareti ve tarih
    await pg.click('#subbar .tb[data-tool=check]'); await pg.mouse.click(box[0] + 166, box[1] + 643); await pg.keyboard.press('Escape')
    await pg.click('#subbar .tb[data-tool=date]'); await pg.mouse.click(box[0] + 420, box[1] + 120)
    # metin ekle (dolgu): tıklayıp yaz
    await pg.evaluate("pvApp.setTool('text')")
    await pg.mouse.click(box[0] + 160, box[1] + 280); await pg.wait_for_timeout(200)
    await pg.keyboard.type('Elle yazılan açıklama: ğüşıöç')
    await pg.evaluate("document.activeElement.blur()"); await pg.wait_for_timeout(200)
    await pg.evaluate("pvApp.setTool('select')")
    await pg.screenshot(path=OUT + '/08_fill.png')
    out = await bytes_of_doc(pg)
    open(OUT + '/filled.pdf', 'wb').write(out)
    d = fitz.open(stream=out, filetype='pdf')
    print('fill text', [l for l in d[0].get_text().split('\n') if 'Elle' in l or '2026' in l], '| images', len(d[0].get_images()))
    d[0].get_pixmap(dpi=70).save(OUT + '/filled_mupdf.png')
    # ---- dijital imza
    p12 = base64.b64encode(open(FX + '/test_imza.p12', 'rb').read()).decode()
    await pg.evaluate("""(b)=>{ const s=atob(b); const u=new Uint8Array(s.length); for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i); window.__p12=u; }""", p12)
    await pg.evaluate("""(()=>{ const inp=HTMLInputElement.prototype.click; HTMLInputElement.prototype.click=function(){ if(this.type==='file'){ const f=new File([window.__p12],'test_imza.p12'); const dt=new DataTransfer(); dt.items.add(f); this.files=dt.files; this.dispatchEvent(new Event('change')); return;} return inp.call(this); }; })()""")
    async def act():
        await pg.evaluate("document.querySelector('#rightrail .tb[data-mode=protect]').click()")
        await pg.click('#subbar .tb:has-text("Sertifikayla imzala")')
        await pg.wait_for_selector('#overlay .dialog')
        await pg.click('#overlay .dialog .db button'); await pg.wait_for_timeout(300)
        await pg.fill('#overlay .dialog input[type=password]', '1234')
        await pg.click('#overlay .dialog .df .tb.primary')
    path = await grab_download(pg, act)
    await pg.wait_for_timeout(1500)
    print('signed', os.path.basename(path), os.path.getsize(path))
    sigpanel = await pg.evaluate("document.querySelector('#lpBody').innerText")
    print('sig panel:', sigpanel[:200].replace('\n', ' | '))
    print('errors', errs[:8])
    await b.close()
run(t)
