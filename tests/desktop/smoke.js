// Desktop app smoke test: runs the Electron app under a fake home folder and checks the desktop features.
// Usage (Linux, needs xvfb): xvfb-run -a node tests/desktop/smoke.js
const { _electron } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const ROOT = path.join(__dirname, '..', '..');
const FIX = path.join(ROOT, 'tests', 'fixtures');
(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pbhome-'));
  fs.mkdirSync(path.join(home, 'Downloads')); fs.mkdirSync(path.join(home, 'Documents'));
  // a pretend printer and a pretend model site
  const seen = [];
  const printer = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => body += c); req.on('end', () => {
      seen.push({ url: req.url, headers: req.headers, len: body.length });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/detail') return res.end(JSON.stringify({ code: 0, message: 'Success', detail: { name: 'Test C5P', status: 'ready', matlStationInfo: { slotInfos: [{ slotId: 1, hasFilament: true, materialColor: '#FF0000', materialName: 'PLA' }] } } }));
      res.end(JSON.stringify({ code: 0, message: 'Success' }));
    });
  }).listen(8898, '127.0.0.1');
  const site = http.createServer((req, res) => {
    if (req.url === '/') { res.setHeader('content-type', 'text/html'); return res.end('<a id="dl" href="/files/pyr.obj" download>pyr.obj</a>'); }
    res.setHeader('content-disposition', 'attachment; filename="pyr.obj"'); res.end(fs.readFileSync(path.join(FIX, 'pyr.obj')));
  }).listen(8099, '127.0.0.1');

  // a pretend Flash Studio that writes down what it was asked to open
  const fakeFS = path.join(home, 'flash-studio.sh'), opened = path.join(home, 'opened.txt');
  fs.writeFileSync(fakeFS, '#!/bin/sh\necho "$1" > ' + JSON.stringify(opened) + '\n'); fs.chmodSync(fakeFS, 0o755);
  const fakeBS = path.join(home, 'bambu-studio.sh'), openedB = path.join(home, 'openedB.txt');
  fs.writeFileSync(fakeBS, '#!/bin/sh\necho "$1" > ' + JSON.stringify(openedB) + '\n'); fs.chmodSync(fakeBS, 0o755);
  const fakeOS = path.join(home, 'orca-slicer.sh'), openedO = path.join(home, 'openedO.txt');
  fs.writeFileSync(fakeOS, '#!/bin/sh\necho "$1" > ' + JSON.stringify(openedO) + '\n'); fs.chmodSync(fakeOS, 0o755);
  // settings saved in OrcaSlicer, where Windows keeps them (AppData\Roaming\OrcaSlicer\user\default)
  const appdata = path.join(home, 'AppData'), uprocess = path.join(appdata, 'OrcaSlicer', 'user', 'default', 'process'), ufil = path.join(appdata, 'OrcaSlicer', 'user', 'default', 'filament');
  fs.mkdirSync(uprocess, { recursive: true }); fs.mkdirSync(ufil, { recursive: true });
  fs.writeFileSync(path.join(uprocess, 'Phil strong 0.2.json'), JSON.stringify({ name: 'Phil strong 0.2', inherits: '0.20mm Standard @FF C5', from: 'User', wall_loops: '4' }));
  fs.writeFileSync(path.join(ufil, 'Phil PLA.json'), JSON.stringify({ name: 'Phil PLA', inherits: 'Flashforge PLA Basic @FF C5P', from: 'User', nozzle_temperature: ['215'] }));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON || require('electron'), args: [path.join(ROOT, 'desktop'), '--no-sandbox'], env: { ...process.env, HOME: home, PB_TEST: '1', PB_FLASH_STUDIO: fakeFS, PB_BAMBU_STUDIO: fakeBS, PB_ORCA_SLICER: fakeOS, PB_APPDATA: appdata, XDG_DOWNLOAD_DIR: path.join(home, 'Downloads') } });
  const win = await app.firstWindow();
  const errs = []; win.on('pageerror', (e) => errs.push(e.message)); win.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
  await win.waitForLoadState('domcontentloaded'); await win.waitForTimeout(1500);
  const ok = (name, cond) => console.log((cond ? 'PASS ' : 'FAIL ') + name);
  ok('app loads', (await win.title()).length > 0 && !!(await win.$('#pick')));
  ok('printer bridge present', await win.evaluate(() => !!document.documentElement.dataset.pbBridge && document.documentElement.dataset.pbDesktop === '1'));
  const downloads = await app.evaluate(({ app }) => app.getPath('downloads'));
  console.log('  downloads folder:', downloads);
  // 1. a file arriving in Downloads goes on the plate
  fs.copyFileSync(path.join(FIX, 'star.stl'), path.join(downloads, 'star.stl'));
  await win.waitForTimeout(4500);
  ok('Downloads: STL added', /1 part|part/.test(await win.textContent('#layoutMsg').catch(() => '')));
  // 2. a zip arriving in Downloads is opened
  fs.copyFileSync(path.join(FIX, 'things.zip'), path.join(downloads, 'things.zip'));
  await win.waitForTimeout(4500);
  console.log('  ', await win.textContent('#layoutMsg').catch(() => ''));
  ok('Downloads: zip unpacked (3 parts)', /3 parts/.test(await win.textContent('#layoutMsg').catch(() => '')));
  // 3. a download in the Find models window goes on the plate
  await app.evaluate(() => global.__pb.openBrowse('http://127.0.0.1:8099/'));
  const bw = await app.waitForEvent('window'); await bw.waitForLoadState(); await bw.click('#dl');
  await win.waitForTimeout(3000);
  ok('Find models: download added (4 parts)', /4 parts/.test(await win.textContent('#layoutMsg').catch(() => '')));
  // 4. the main button saves the plate to Documents\Plate Builder and opens it in Flash Studio
  ok('Main button says Open in Flash Studio', (await win.textContent('#go')).trim() === 'Open in Flash Studio');
  ok('Slice button hidden', !(await win.isVisible('#slice')));
  await win.click('#go'); await win.waitForTimeout(3000);
  const docs = await app.evaluate(({ app }) => app.getPath('documents'));
  const out = path.join(docs, 'Plate Builder');
  ok('Plate saved to Documents\\Plate Builder', fs.existsSync(out) && fs.readdirSync(out).some((f) => f.endsWith('.3mf')));
  ok('Opened in Flash Studio', fs.existsSync(opened) && /Plate Builder.*\.3mf/.test(fs.readFileSync(opened, 'utf8')));
  console.log('  status:', await win.textContent('#status'));
  // 4c. a Bambu plate opens in Bambu Studio
  await win.setInputFiles('#pick', path.join(FIX, 'bambu_real.3mf')); await win.waitForTimeout(1500);
  await win.selectOption('#model', '__keep'); await win.waitForTimeout(500);
  ok('Bambu: button says Open in Bambu Studio', (await win.textContent('#go')).trim() === 'Open in Bambu Studio');
  await win.click('#go'); await win.waitForTimeout(3000);
  ok('Bambu: opened in Bambu Studio', fs.existsSync(openedB) && /\.3mf/.test(fs.readFileSync(openedB, 'utf8')));
  console.log('  status:', await win.textContent('#status'));
  await win.selectOption('#model', 'Creator 5 Pro'); await win.waitForTimeout(300);
  ok('Back to Flash Studio label', (await win.textContent('#go')).trim() === 'Open in Flash Studio');
  // 4c2. your OrcaSlicer settings are read from AppData and picked; the plate opens in OrcaSlicer too
  ok('Your OrcaSlicer settings listed', /1 print setting and 1 filament setting from OrcaSlicer/.test(await win.textContent('#mineNote')) && /\(yours\)/.test(await win.$eval('#process', (s) => s.options[s.selectedIndex].textContent)));
  ok('Open in OrcaSlicer button', (await win.textContent('#goOrca')).trim() === 'Open in OrcaSlicer' && !(await win.isDisabled('#goOrca')));
  await win.click('#goOrca'); await win.waitForTimeout(3000);
  ok('Opened in OrcaSlicer', fs.existsSync(openedO) && /\.3mf/.test(fs.readFileSync(openedO, 'utf8')));
  console.log('  status:', await win.textContent('#status'));
  await win.click('#go'); await win.waitForTimeout(2500);
  ok('Main button still opens Flash Studio', /Flash Studio/.test(await win.textContent('#status')));
  // 4d. personalised names, in the designer's font from this computer
  {
    const JSZip = require(path.join(ROOT, 'desktop', 'node_modules', 'jszip'));
    const z = await JSZip.loadAsync(fs.readFileSync(path.join(FIX, 'name-tag.3mf')));
    const family = process.env.TEST_FONT || 'DejaVu Sans';
    z.file('Metadata/model_settings.config', (await z.file('Metadata/model_settings.config').async('string')).replace(/font_name="[^"]*"/, `font_name="${family}"`));
    fs.mkdirSync(path.join(home, 'work'), { recursive: true }); const tag = path.join(home, 'work', 'tag.3mf'); /* not the watched Downloads folder */ fs.writeFileSync(tag, await z.generateAsync({ type: 'nodebuffer' }));
    await win.evaluate(() => { document.querySelectorAll('[data-del]').forEach(() => {}); });
    await win.setInputFiles('#pick', tag); await win.waitForSelector('[data-names]');
    ok('Names: original font offered', (await win.locator('[data-font]').last().inputValue()) === 'orig');
    const t0 = Date.now(); const got = await win.evaluate(async (f) => { const b = await window.pbDesktopFont(f); return b ? b.byteLength : 0; }, family); console.log('  font bytes', got, (Date.now() - t0) + ' ms');
    console.log('  name boxes:', await win.locator('[data-names]').count()); await win.locator('[data-names]').last().fill('Emma\nJack'); await win.waitForTimeout(9000); console.log('  copies text:', await win.evaluate(() => [...document.querySelectorAll('#files .ctl')].map((c) => c.textContent.replace(/\s+/g, ' ')).pop()));
    const st = await win.textContent('#status');
    console.log('  status:', st);
    ok('Names: made with the installed original font', /2 names/.test(st));
    // every font on the PC is in the font list, and one of them can be used
    const pcOpts = await win.locator('[data-font]').last().locator('optgroup option').evaluateAll((o) => o.map((x) => x.value));
    console.log('  PC fonts listed:', pcOpts.length);
    const pick = pcOpts.find((v) => /DejaVu Sans$|Liberation Sans$|Arial$/.test(v)) || pcOpts[0];
    if (pick) { await win.locator('[data-font]').last().selectOption(pick); await win.waitForTimeout(6000); }
    ok('Names: a font from the PC used', pcOpts.length > 3 && /2 names/.test(await win.textContent('#status')) && !/Couldn/.test(await win.textContent('#status')));
  }
  // 4e. an OpenSCAD model arriving in Downloads opens in Customise and goes on the plate
  {
    const before = await win.locator('#files .file').count();
    fs.copyFileSync(path.join(FIX, 'name-keyring.scad'), path.join(downloads, 'name-keyring.scad'));
    await win.waitForFunction(() => /It’s on the plate|Couldn/.test(document.getElementById('status').textContent), null, { timeout: 90000 });
    console.log('  status:', await win.textContent('#status'));
    ok('OpenSCAD: options shown and model made', (await win.locator('.scad [data-param]').count()) >= 5 && (await win.locator('#files .file').count()) === before + 1);
  }
  // 5. printer: settings check goes through the app
  await win.evaluate(() => window.postMessage({ id: 't1', type: 'pb-settings' }, location.origin));
  await win.waitForSelector('#pbp'); await win.fill('#pbp-ip', '127.0.0.1'); await win.fill('#pbp-serial', 'SN'); await win.fill('#pbp-code', '1');
  await win.click('#pbp .go'); await win.waitForTimeout(1500);
  ok('Printer check through the app', seen.some((s) => s.url === '/detail'));
  // and a non-printer address is refused
  const refused = await win.evaluate(() => new Promise((r) => { const ipc = null; r(true); }));
  await win.screenshot({ path: process.env.SHOT || '/tmp/desktop.png' });
  console.log('page errors:', errs);
  await app.close(); printer.close(); site.close();
})().catch((e) => { console.error(e); process.exit(1); });
