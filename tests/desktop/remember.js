// The plate is still there after Plate Builder is closed and opened again: models, copies, sizes, names, extras, moved parts,
// print settings and OpenSCAD options. Also after a page reload (F5), and "Clear the plate" stays cleared.
// Usage: ELECTRON=<electron binary> node tests/desktop/remember.js   (under xvfb-run on Linux)
const { _electron } = require(process.env.PLAYWRIGHT || 'playwright');
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.join(__dirname, '..', '..'), FIX = path.join(ROOT, 'tests', 'fixtures');
const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pbkeep-')); fs.mkdirSync(path.join(home, 'Downloads'));
  const errs = [];
  const open = async () => {
    const app = await _electron.launch({ executablePath: process.env.ELECTRON || require('electron'), args: [path.join(ROOT, 'desktop'), '--no-sandbox'],
      env: { ...process.env, HOME: home, PB_TEST: '1', PB_APPDATA: path.join(home, 'AppData'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads') } });
    const win = await app.firstWindow(); win.on('pageerror', (e) => errs.push(e.message)); win.on('dialog', (d) => d.accept());
    await win.waitForLoadState(); await win.evaluate(() => window.pbApi.status());
    return { app, win };
  };
  // close the window as a person does, and wait for the app to go
  const close = async ({ app, win }) => { const gone = app.waitForEvent('close'); await app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0].close(), 50); }); await gone; };
  const picture = (win) => win.evaluate(async () => { await document.fonts.ready; return (await window.pbApi.preview()).png; });
  const state = (win) => win.evaluate(async () => { const s = await window.pbApi.status(); delete s.lastMessage; return JSON.stringify(s); });

  let a = await open(); const { win } = a;
  ok('First start: an empty plate', JSON.parse(await state(win)).models.length === 0 && !(await win.isVisible('#clearPlate')));
  await win.evaluate(() => window.pbApi.setPrinter({ printer: 'Creator 5 Pro' }));
  await win.setInputFiles('#pick', [path.join(FIX, 'shapes.3mf'), path.join(FIX, 'plain-tag.stl'), path.join(FIX, 'name-tag.3mf')]);
  await win.waitForFunction(() => document.querySelectorAll('#files .file').length === 3);
  await win.evaluate(async () => {
    const A = window.pbApi;
    await A.setCopies({ number: 1, copies: 2 }); await A.setSize({ number: 1, percent: 50 });
    await A.setExtras({ number: 2, loop: true, magnet: '6x2' });
    await A.setNames({ number: 2, names: ['Emma', 'Jack | 2026 | pink'], font: 'Chewy', options: { symbol: 'heart', size: 90 } });
    await A.setExtras({ number: 2, back: 'Love Nan' });
    await A.setNames({ number: 3, names: ['Tracy', 'Ben'] });
    await A.setColour({ slot: 1, colour: '#123456' });
  });
  const other = await win.$eval('#process', (s) => [...s.options].map((o) => o.value).find((v) => v !== s.value));
  await win.selectOption('#process', other); await win.fill('#spacing', '7'); await win.press('#spacing', 'Tab');
  // take one part off by hand
  const bed = await win.$eval('#bed', (c) => [c.clientWidth, c.clientHeight]);
  for (let i = 1; i < 100 && !(await win.isVisible('#sheet')); i++) await win.click('#bed', { position: { x: bed[0] * (0.05 + 0.1 * (i % 10)), y: bed[1] * (0.05 + 0.1 * Math.floor(i / 10)) } });
  await win.click('#sheet [data-act="remove"]');
  await win.waitForTimeout(500);
  ok('A part removed by hand', /1 part removed/.test(await win.textContent('#layoutMsg')));
  await win.locator('[data-names]').last().fill('Tracy\nBen\nRhys'); await win.waitForTimeout(1500);
  const before = await state(win), pic = await picture(win);
  await win.fill('#fname', 'Family tags'); // typed, then closed straight away
  await close(a);

  a = await open(); let w = a.win;
  const after = await state(w);
  ok('Closed and reopened: the same models, names, extras, colours and settings', after === before);
  if (after !== before) console.log('   before', before, '\n   after ', after);
  ok('The plate looks exactly the same', (await picture(w)) === pic);
  ok('File name typed just before closing kept', (await w.inputValue('#fname')) === 'Family tags');
  ok('Says so', /last plate is back: 3 models/.test(await w.textContent('#status')));
  // another model still goes on after the ones put back, and F5 keeps it all
  await w.setInputFiles('#pick', path.join(FIX, 'star.stl')); await w.waitForFunction(() => document.querySelectorAll('#files .file').length === 4);
  await w.waitForTimeout(600); const four = await state(w);
  await w.reload(); ok('Still there after a reload', (await state(w)) === four);
  // OpenSCAD
  await w.click('#clearPlate'); await w.waitForTimeout(600);
  ok('Clear the plate', JSON.parse(await state(w)).models.length === 0);
  await w.setInputFiles('#pick', path.join(FIX, 'name-keyring.scad'));
  await w.waitForFunction(() => /It’s on the plate|Couldn/.test(document.getElementById('status').textContent), null, { timeout: 90000 });
  const key = '[data-scad][type="text"]'; await w.locator(key).first().fill('Rhys');
  await close(a);
  a = await open(); w = a.win;
  await w.waitForSelector(key, { timeout: 60000 });
  ok('OpenSCAD: model and options back', (await w.locator('#files .file').count()) === 1 && (await w.locator(key).first().inputValue()) === 'Rhys');
  await w.click('[data-make]'); await w.waitForFunction(() => /It’s on the plate|Couldn/.test(document.getElementById('status').textContent), null, { timeout: 90000 });
  ok('OpenSCAD: updating replaces the old one', (await w.locator('#files .file').count()) === 1);
  // a plate that stopped the app last time isn't opened by itself, but can be asked for
  await w.waitForTimeout(600); await w.evaluate(() => localStorage.setItem('ff.restoring', '1')); await w.reload(); await w.evaluate(() => window.pbApi.status());
  ok('After a failed start: offered, not opened', (await w.isVisible('#bringBack')) && (await w.locator('#files .file').count()) === 0);
  await w.click('#bringBack'); await w.waitForSelector('#files .file');
  ok('Brought back when asked', !(await w.isVisible('#bringBack')));
  await w.waitForTimeout(500); await w.click('#clearPlate'); await close(a);
  a = await open();
  ok('A cleared plate stays cleared', JSON.parse(await state(a.win)).models.length === 0);
  await close(a);
  ok('No page errors', !errs.length); if (errs.length) console.log(errs);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
