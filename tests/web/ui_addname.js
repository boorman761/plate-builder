// Adding a name to a model that has none: an open frame (the name stands in the opening, joined to the frame)
// and a solid tag (the name goes on top in a second colour).
// Usage: node tests/web/ui_addname.js   (needs dist/web served on PORT, default 8765)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const FIX = path.join(__dirname, '..', 'fixtures');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const ctxOpts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true };
  const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
  for (const [file, want] of [[process.env.FRAME || path.join(FIX, 'frame.stl'), 'open space'], [path.join(FIX, 'plain-tag.stl'), 'on top']]) {
    const ctx = await b.newContext(ctxOpts), pg = await ctx.newPage(); const errs = []; // its own storage: a new page in the same one starts with the last plate
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto('http://localhost:' + (process.env.PORT || 8765) + '/index.html');
    await pg.selectOption('#model', process.env.MODEL || 'Creator 5 Pro');
    await pg.setInputFiles('#pick', file);
    await pg.waitForSelector('[data-addname]', { timeout: 60000 });
    await pg.check('[data-addname]');
    await pg.waitForSelector('[data-names]', { timeout: 60000 });
    const st = await pg.textContent('#status'); console.log('  ' + path.basename(file) + ':', st);
    ok(path.basename(file) + ': name added ' + want, st.includes(want));
    await pg.fill('[data-names]', 'Emma\nChristopher');
    await pg.waitForTimeout(3000);
    ok(path.basename(file) + ': two copies', /2\b/.test(await pg.textContent('#files .ctl')));
    const slots = await pg.$$eval('#slots input[type=color]', (a) => a.length);
    console.log('  colours:', slots);
    await pg.locator('#bed').screenshot({ path: path.join(os.tmpdir(), 'addname_' + path.basename(file) + '.png') });
    const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 120000 }), pg.click('#go')]);
    const out = path.join(os.tmpdir(), 'addname_' + path.basename(file) + '.3mf'); await dl.saveAs(out);
    ok(path.basename(file) + ': built a 3MF', fs.statSync(out).size > 1000);
    await pg.click('[data-unname]'); await pg.waitForTimeout(500);
    ok(path.basename(file) + ': name removed', (await pg.locator('[data-addname]').count()) === 1 && !/one per name/.test(await pg.textContent('#files')));
    console.log('  errors:', errs);
    await ctx.close();
  }
  await b.close();
})();
