// The add-on follows Plate Builder to whichever address you last opened it at (GitHub Pages or the old Netlify site):
// after a visit to the GitHub Pages copy, Send to Plate Builder on MakerWorld opens that one.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const path = require('path'), fs = require('fs');
const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const ADDON = fs.readFileSync(path.join(__dirname, '../../dist/addon/Send to Plate Builder.user.js'), 'utf8');
  await ctx.route('**/*', async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.endsWith('jszip.min.js')) return r.fulfill({ body: fs.readFileSync(path.join(__dirname, '../../web/vendor/jszip/jszip.min.js')), contentType: 'text/javascript' });
    if (u.host === 'boorman761.github.io' && u.pathname.startsWith('/plate-builder/')) return r.fulfill({ body: fs.readFileSync(path.join(__dirname, '../../dist/web/index.html')), contentType: 'text/html' });
    if (u.host === 'makerworld.com' && u.pathname.startsWith('/en/models/')) return r.fulfill({ contentType: 'text/html', body: `<html><body><h1>Model</h1><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { design: { id: 1, title: 'Shapes test', instances: [{ id: 12, title: 'PLA', machineName: 'P1S' }] } } } })}</script></body></html>` });
    if (u.host === 'makerworld.com' && /instance\/12\/f3mf/.test(u.pathname)) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ name: 'Shapes test.3mf', url: 'https://cdn.example.com/f/x.3mf' }) });
    if (u.host === 'cdn.example.com') return r.fulfill({ body: fs.readFileSync(path.join(__dirname, '../fixtures/bambu_real.3mf')), contentType: 'application/octet-stream' });
    return r.fulfill({ status: 404, body: '' });
  });
  // one shared GM store, as the Userscripts app keeps for the add-on across sites
  const store = {};
  await ctx.exposeFunction('__gmSet', (k, v) => { store[k] = v; });
  await ctx.exposeFunction('__gmGet', (k) => store[k]);
  await ctx.addInitScript(() => { window.GM = { xmlHttpRequest: async (o) => { const r = await fetch(o.url); return { status: r.status, response: await r.arrayBuffer() }; },
    setValue: (k, v) => window.__gmSet(k, v), getValue: async (k, d) => { const v = await window.__gmGet(k); return v === undefined ? d : v; } }; });
  const home = await ctx.newPage(); await home.goto('https://boorman761.github.io/plate-builder/'); await home.addScriptTag({ content: ADDON }); await home.waitForTimeout(500);
  ok('Plate Builder on GitHub Pages remembered', store.pbHome === 'https://boorman761.github.io/plate-builder/');
  ok('Printer link runs there', await home.evaluate(() => !!document.documentElement.dataset.pbBridge));
  await home.close();
  const pg = await ctx.newPage(); await pg.goto('https://makerworld.com/en/models/1-shapes#profileId-12'); await pg.addScriptTag({ content: ADDON });
  await pg.waitForSelector('#pb-send'); await pg.waitForTimeout(300); await pg.click('#pb-send'); await pg.waitForTimeout(3000);
  const [tab] = await Promise.all([ctx.waitForEvent('page'), pg.click('.pb-sheet .go')]); await tab.waitForTimeout(3500);
  console.log('   ', tab.url(), '|', await tab.locator('#status').textContent());
  ok('Send to Plate Builder opens the GitHub Pages copy with the model', tab.url().startsWith('https://boorman761.github.io/plate-builder/') && /Added Shapes test/.test(await tab.locator('#status').textContent()));
  await b.close();
})();
