# Playwright yardımcıları: dist/pdfview.html'i açar, test dosyalarını yükler, konsol hatalarını toplar
import asyncio, base64, os, sys
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FX = os.path.join(ROOT, 'test', 'fixtures')
OUT = os.path.join(ROOT, 'test', 'out')
os.makedirs(OUT, exist_ok=True)

async def start(p, w=1500, h=920, theme='light'):
    b = await p.chromium.launch(args=['--allow-file-access-from-files'])
    ctx = await b.new_context(viewport={'width': w, 'height': h}, accept_downloads=True)
    await ctx.add_init_script(f"try{{localStorage.setItem('pv.theme', JSON.stringify('{theme}'))}}catch(e){{}}")
    pg = await ctx.new_page()
    errs = []
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
    await pg.goto('file://' + os.path.join(ROOT, 'dist', 'pdfview.html'))
    await pg.wait_for_function('window.pvApp')
    return b, pg, errs

async def open_fixture(pg, name):
    data = base64.b64encode(open(os.path.join(FX, name), 'rb').read()).decode()
    await pg.evaluate("""async ([n, b]) => { const s = atob(b); const u = new Uint8Array(s.length); for (let i=0;i<s.length;i++) u[i]=s.charCodeAt(i); await window.pvApp.openBytes({name:n, bytes:u}); }""", [name, data])
    await pg.wait_for_timeout(900)

async def bytes_of_doc(pg, flatten=False):
    b64 = await pg.evaluate("""async (fl) => { const o = await window.pvApp.doc.buildOutput({flatten: fl}); let s=''; for (let i=0;i<o.length;i+=32768) s+=String.fromCharCode.apply(null,o.subarray(i,i+32768)); return btoa(s); }""", flatten)
    return base64.b64decode(b64)

def run(coro):
    async def main():
        async with async_playwright() as p:
            await coro(p)
    asyncio.run(main())
