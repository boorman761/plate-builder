// Personalised names: swap the name on a Bambu Studio text part, one copy per name.
// Usage: node tests/web/ui_names.js path/to/model-with-text.3mf   (needs dist/web served on PORT, default 8765)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const file = process.argv[2] || path.join(__dirname, '..', 'fixtures', 'name-tag.3mf');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
  const pg = await ctx.newPage(); const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message)); pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await pg.route('**/fonts.googleapis.com/**', (r) => r.abort());
  await pg.goto('http://localhost:' + (process.env.PORT || 8765) + '/index.html');
  await pg.selectOption('#model', process.env.MODEL || 'Creator 5 Pro');
  await pg.setInputFiles('#pick', file);
  await pg.waitForSelector('[data-names]', { timeout: 60000 });
  const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
  if (process.env.NOTEXT) ok('Names box offered for a name part with no saved text', /old name/.test(await pg.textContent('.pers .note')));
  else ok('Names box shows the original name', (await pg.inputValue('[data-names]')).length > 0);
  await pg.fill('[data-names]', 'Emma\nJack\nChristopher\nNan & Grandad');
  await pg.waitForTimeout(4000);
  console.log('  status:', await pg.textContent('#status'));
  ok('Four copies', /4\b/.test(await pg.textContent('#files .ctl')));
  await pg.locator('#bed').screenshot({ path: path.join(os.tmpdir(), 'names_bed.png') });
  await pg.selectOption('[data-font]', 'pacifico'); await pg.waitForTimeout(3000);
  await pg.locator('#bed').screenshot({ path: path.join(os.tmpdir(), 'names_bed_pacifico.png') });
  const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 120000 }), pg.click('#go')]);
  const out = path.join(os.tmpdir(), 'names_out.3mf'); await dl.saveAs(out);
  ok('Built a 3MF', fs.statSync(out).size > 1000);
  console.log('  saved', out, (fs.statSync(out).size / 1048576).toFixed(1) + ' MB');
  console.log('errors:', errs);
  await b.close();
})();
