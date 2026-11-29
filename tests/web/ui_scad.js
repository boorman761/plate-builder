// OpenSCAD customiser: open a .scad, make one, then a batch of names, then build the plate.
// Usage: node tests/web/ui_scad.js [file.scad]   (needs dist/web served on PORT, default 8765)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const file = process.argv[2] || path.join(__dirname, '..', 'fixtures', 'name-keyring.scad');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
  const pg = await ctx.newPage(); const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message)); pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.route('**/fonts.googleapis.com/**', (r) => r.abort());
  await pg.goto('http://localhost:' + (process.env.PORT || 8765) + '/index.html');
  await pg.selectOption('#model', process.env.MODEL || 'Creator 5 Pro');
  const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
  let t0 = Date.now();
  await pg.setInputFiles('#pick', file);
  await pg.waitForFunction(() => /on the plate|Couldn/.test(document.getElementById('status').textContent), null, { timeout: 120000 });
  console.log('  first build', Date.now() - t0, 'ms:', await pg.textContent('#status'));
  ok('Options shown', (await pg.locator('.scad [data-param]').count()) >= 5);
  ok('Model on the plate', /1 part/.test(await pg.textContent('#layoutMsg')));
  console.log('  colours:', await pg.$$eval('#slots input[type=color]', (a) => a.map((x) => x.value).join(' ')));
  // change an option and make a batch
  await pg.selectOption('[data-param="shape"]', 'pill');
  await pg.selectOption('[data-batch]', 'name');
  await pg.fill('[data-blist]', 'Emma\nJack\nChristopher');
  t0 = Date.now(); await pg.click('[data-make]');
  await pg.waitForFunction(() => /Made \d|Couldn/.test(document.getElementById('status').textContent), null, { timeout: 180000 });
  console.log('  batch', Date.now() - t0, 'ms:', await pg.textContent('#status'));
  ok('Three on the plate', /3 parts/.test(await pg.textContent('#layoutMsg')));
  await pg.locator('#bed').screenshot({ path: path.join(os.tmpdir(), 'scad_bed.png') });
  await pg.locator('.scad').screenshot({ path: path.join(os.tmpdir(), 'scad_form.png') });
  const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 120000 }), pg.click('#go')]);
  const out = path.join(os.tmpdir(), 'scad_out.3mf'); await dl.saveAs(out);
  ok('Built a 3MF', fs.statSync(out).size > 1000);
  console.log('  warnings:', await pg.$$eval('.scad .warn li', (a) => a.map((x) => x.textContent)));
  console.log('errors:', errs);
  await b.close();
})();
