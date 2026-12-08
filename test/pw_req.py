from pw_util import *
async def t(p):
    b, pg, errs = await start(p)
    pg.on('requestfailed', lambda r: print('FAILED', r.url[:200]))
    await open_fixture(pg, 'ornek.pdf')
    await pg.wait_for_timeout(500)
    await b.close()
run(t)
