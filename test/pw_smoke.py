from pw_util import *
async def t(p):
    b, pg, errs = await start(p)
    await pg.screenshot(path=OUT + '/01_home.png')
    await open_fixture(pg, 'ornek.pdf')
    await pg.screenshot(path=OUT + '/02_doc.png')
    print('pages', await pg.evaluate('pvApp.doc.pageCount'))
    print('errors', errs[:10])
    await b.close()
run(t)
