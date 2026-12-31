// The plate comes back after a reload on the phone, with its copies, names and printer.
// Usage: node tests/web/ui_remember.js   (needs dist/web served on PORT, default 8765)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const pg = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) process.exitCode = 1; };
  await pg.goto('http://localhost:' + (process.env.PORT || 8765) + '/index.html');
  await pg.selectOption('#model', 'Creator 5 Pro');
  await pg.setInputFiles('#pick', [path.join(__dirname, '..', 'fixtures', 'shapes.3mf'), path.join(__dirname, '..', 'fixtures', 'plain-tag.stl')]);
  await pg.waitForFunction(() => document.querySelectorAll('#files .file').length === 2);
  await pg.click('[data-inc="0"]');
  await pg.check('[data-addname="1"]'); await pg.waitForSelector('[data-names]');
  await pg.fill('[data-names]', 'Emma\nJack'); await pg.waitForTimeout(1500);
  await pg.evaluate(() => window.pbApi.setPrintSettings({ settings: { wall_loops: 3 } }));
  await pg.evaluate(() => window.pbApi.setFilamentSettings({ slot: 1, settings: { bed: 60 } }));
  const look = () => pg.evaluate(async () => { const s = await window.pbApi.status(); delete s.lastMessage; return JSON.stringify(s); });
  const before = await look(); await pg.waitForTimeout(600); // saved 0.3 s after a change
  await pg.reload(); const after = await look();
  if (after !== before) console.log(before + '\n' + after);
  ok('Plate back after a reload', after === before && JSON.parse(after).models.length === 2 && JSON.parse(after).models[1].copies === 2);
  ok('with its print settings', JSON.parse(after).printSettings.wall_loops === '3' && JSON.parse(after).colours[0].settings.bed === '60');
  ok('Names box isn’t jumped to', await pg.evaluate(() => document.activeElement === document.body));
  ok('No page errors', !errs.length); if (errs.length) console.log(errs);
  await b.close();
})();
