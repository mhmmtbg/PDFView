import fitz, base64, os
from pw_util import *
from pw_more import grab_download, save_hook
async def t(p):
    b, pg, errs = await start(p)
    await save_hook(pg)
    await open_fixture(pg, 'form.pdf')
    p12 = base64.b64encode(open(FX + '/test_imza.p12', 'rb').read()).decode()
    await pg.evaluate("""(b)=>{ const s=atob(b); const u=new Uint8Array(s.length); for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i); window.__p12=u; }""", p12)
    await pg.evaluate("""(()=>{ const inp=HTMLInputElement.prototype.click; HTMLInputElement.prototype.click=function(){ if(this.type==='file'){ const f=new File([window.__p12],'test_imza.p12'); const dt=new DataTransfer(); dt.items.add(f); Object.defineProperty(this,'files',{value:dt.files}); this.dispatchEvent(new Event('change')); return;} return inp.call(this); }; })()""")
    await pg.evaluate("document.querySelector('#rightrail .tb[data-mode=protect]').click()")
    await pg.click('#subbar .tb:has-text("Sertifikayla imzala")')
    await pg.wait_for_selector('#overlay .dialog')
    await pg.click('#overlay .dialog .db button'); await pg.wait_for_timeout(500)
    print('btn', await pg.evaluate("document.querySelector('#overlay .dialog .db button').textContent"))
    await pg.fill('#overlay .dialog input[type=password]', '1234')
    async with pg.expect_download(timeout=60000) as dl:
        await pg.click('#overlay .dialog .df .tb.primary')
        await pg.wait_for_timeout(3000)
        print('dialog text', (await pg.evaluate("document.querySelector('#overlay')?.innerText||''"))[:300])
    d = await dl.value; path = OUT + '/signed.pdf'; await d.save_as(path)
    await pg.wait_for_timeout(1500)
    print('sig panel:', (await pg.evaluate("document.querySelector('#lpBody').innerText"))[:300].replace('\n', ' | '))
    print('errors', errs[:5])
    await b.close()
run(t)
