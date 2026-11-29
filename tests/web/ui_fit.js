// A model too big for the bed is shrunk to fit, and a size picked by hand is left alone.
// Usage: node tests/web/ui_fit.js   (needs dist/web served on PORT, default 8765)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const pg = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
  await pg.goto('http://localhost:' + (process.env.PORT || 8765) + '/index.html');
  await pg.selectOption('#model', 'AD5X');
  await pg.setInputFiles('#pick', path.join(__dirname, '..', 'fixtures', 'too-big.stl'));
  await pg.waitForSelector('[data-scale]'); await pg.waitForTimeout(800);
  const v = +(await pg.inputValue('[data-scale]')); console.log('  size:', v, '|', await pg.textContent('#status'));
  ok('Shrunk to fit the bed', v < 75 && v > 60 && !/left out/.test(await pg.textContent('#layoutMsg')));
  await pg.selectOption('[data-scale]', '50'); await pg.waitForTimeout(400);
  ok('A size picked by hand stays', (await pg.inputValue('[data-scale]')) === '50');
  console.log('  errors:', errs); await b.close();
})();
