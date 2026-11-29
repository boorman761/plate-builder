// The Chrome extension sends a model from a site to the running desktop app.
// Usage (Linux, needs xvfb and Chrome): xvfb-run -a node tests/desktop/chrome_ext.js
const { _electron, chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.join(__dirname, '..', '..'), FIX = path.join(ROOT, 'tests', 'fixtures');
(async () => {
  const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pbhome-'));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON || require('electron'), args: [path.join(ROOT, 'desktop'), '--no-sandbox'], env: { ...process.env, HOME: home, PB_TEST: '1' } });
  const win = await app.firstWindow(); await win.waitForLoadState('domcontentloaded'); await win.waitForTimeout(1500);
  const ext = path.join(ROOT, 'dist', 'chrome');
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'chr-')), {
    headless: false, executablePath: process.env.CHROME || undefined,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox'],
  });
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.host === 'www.creativefabrica.com') return r.fulfill({ contentType: 'text/html', body: '<html><body><p>Product</p><a id="dl" href="https://cdn.creativefabrica.com/files/pyr.obj?sig=1">Download pyr.obj</a></body></html>' });
    if (u.host === 'cdn.creativefabrica.com') return r.fulfill({ body: fs.readFileSync(path.join(FIX, 'pyr.obj')), headers: { 'access-control-allow-origin': '*' } });
    if (u.host === 'www.thingiverse.com' && u.pathname.endsWith('/zip')) return r.fulfill({ body: fs.readFileSync(path.join(FIX, 'things.zip')) });
    if (u.host === 'www.thingiverse.com') return r.fulfill({ contentType: 'text/html', body: '<html><body><h1>Thing</h1></body></html>' });
    return r.continue();
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  if (process.env.DEBUG) console.log('  extension ping:', await sw.evaluate(async () => { try { const r = await fetch('http://127.0.0.1:47811/ping'); return r.status + ' ' + await r.text(); } catch (e) { return 'ERR ' + e.message; } }));
  const pg = await ctx.newPage();
  await pg.goto('https://www.creativefabrica.com/product/x');
  await pg.waitForSelector('#pb-send', { timeout: 15000 });
  ok('Button shows on the site', true);
  await pg.click('#dl'); await pg.waitForSelector('.pb-sheet .go'); await pg.click('.pb-sheet .go');
  await pg.waitForTimeout(3000);
  console.log('  site says:', await pg.textContent('#pb-toast').catch(() => '(gone)'));
  ok('Model arrived in the app', /1 part/.test(await win.textContent('#layoutMsg').catch(() => '')));
  // a zip from Thingiverse (downloaded by the page), unpacked into the app
  await pg.goto('https://www.thingiverse.com/thing:555'); await pg.waitForSelector('#pb-send'); await pg.click('#pb-send');
  await pg.waitForSelector('.pb-sheet label.f'); await pg.check('.pb-sheet label.f:nth-of-type(1) input'); await pg.check('.pb-sheet label.f:nth-of-type(2) input'); await pg.click('.pb-sheet .go');
  await pg.waitForTimeout(3000);
  console.log('  app says:', await win.textContent('#layoutMsg').catch(() => ''));
  ok('Zip files arrived in the app', /3 parts/.test(await win.textContent('#layoutMsg').catch(() => '')));
  await ctx.close(); await app.close();
})().catch((e) => { console.error(e); process.exit(1); });
