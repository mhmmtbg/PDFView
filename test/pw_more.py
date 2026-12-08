import fitz, base64, zipfile, io, subprocess, os
from pw_util import *
from pw_ops import dlg, waitidle

async def save_hook(pg):
    # host.saveAs → tarayıcı indirmesi yerine yakala
    await pg.evaluate("""window.__saved=[]; window.showSaveFilePicker=undefined; window.showDirectoryPicker=undefined;
      const oc = URL.createObjectURL; """)

async def grab_download(pg, action):
    async with pg.expect_download(timeout=180000) as dl:
        await action()
    d = await dl.value
    path = OUT + '/' + d.suggested_filename
    await d.save_as(path)
    return path

async def t(p):
    b, pg, errs = await start(p)
    pg.on('requestfailed', lambda r: print('FAILED', r.url[:120]))
    await save_hook(pg)
    await open_fixture(pg, 'ornek.pdf')
    # ---- dışa aktarma
    for kind, sel in [('docx', None), ('xlsx', None), ('pptx', None), ('txt', None), ('html', None), ('pdfa', None)]:
        async def act():
            await pg.evaluate(f"document.querySelector('#rightrail .tb[data-mode=export]').click()")
            await pg.wait_for_selector('#overlay .tool-card')
            names = {'docx': 'Word', 'xlsx': 'Excel', 'pptx': 'PowerPoint', 'txt': 'Düz metin', 'html': 'HTML', 'pdfa': 'PDF/A'}
            await pg.click(f'#overlay .tool-card:has-text("{names[kind]}")')
            await dlg(pg, "const i=d.querySelector('input[type=text]'); i.value='1-3';")
        path = await grab_download(pg, act)
        print(kind, os.path.basename(path), os.path.getsize(path))
    # LibreOffice ile doğrula
    for f in ['ornek.docx', 'ornek.xlsx', 'ornek.pptx']:
        r = subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', OUT + '/lo', OUT + '/' + f], capture_output=True, text=True, timeout=180)
        pdf = OUT + '/lo/' + f.rsplit('.', 1)[0] + '.pdf'
        ok = os.path.exists(pdf)
        txt = fitz.open(pdf)[0].get_text()[:80].replace('\n', ' ') if ok else r.stderr[-200:]
        print('LO', f, ok, '|', txt)
        os.rename(pdf, pdf.replace('.pdf', '_' + f.split('.')[1] + '.pdf')) if ok else None
    print('txt sample:', open(OUT + '/ornek.txt', encoding='utf-8-sig').read()[:120].replace('\r\n', ' | '))
    # ---- görsel dışa aktar (tek sayfa PNG)
    async def act_img():
        await pg.evaluate("document.querySelector('#menus .menu-btn').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))")
        await pg.click('.dropdown .mi:has-text("Dışa aktar")')
        await pg.click('.dropdown .mi:has-text("Görsel (PNG")')
        await dlg(pg, "const i=d.querySelector('input[type=text]'); i.value='2';")
    path = await grab_download(pg, act_img)
    print('image', os.path.basename(path), os.path.getsize(path))
    print('errors', errs[:8])
    await b.close()
if __name__ == "__main__": run(t)
