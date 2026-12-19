// Your own slicer settings: a settings file from the PC app adds "(yours)" print and filament settings next to the
// Flashforge ones they're based on, they're picked automatically, and the built 3MF names them and lists what changed.
// Usage: node tests/web/ui_mine.js   (needs dist/web served on PORT, default 8765)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const JSZip = require(process.env.JSZIP || 'jszip');
const FIX = path.join(__dirname, '..', 'fixtures');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const pg = await ctx.newPage(); const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
  await pg.goto('http://localhost:' + (process.env.PORT || 8765) + '/index.html');
  await pg.selectOption('#model', 'Creator 5 Pro');
  await pg.setInputFiles('#pick', path.join(FIX, 'my-settings.pbsettings.json'));
  await pg.waitForTimeout(800);
  console.log('  ', await pg.textContent('#status'), '|', await pg.textContent('#mineNote'));
  const opts = await pg.$$eval('#process option', (a) => a.map((o) => o.textContent));
  ok('Your print settings are listed', opts.includes('Phil strong 0.2 (yours)') && opts.includes('Phil strong ornaments (yours)') && opts.includes('0.20mm Standard @FF C5 - Copy (yours)'));
  await pg.setInputFiles('#pick', path.join(FIX, 'plain-tag.stl'));
  await pg.waitForSelector('[data-addname]'); await pg.waitForTimeout(800);
  const proc = await pg.$eval('#process', (s) => s.options[s.selectedIndex].textContent);
  const fil = await pg.$$eval('#slots select[data-preset]', (a) => a.map((s) => s.options[s.selectedIndex].textContent));
  console.log('   picked:', proc, '|', fil.join(', '));
  ok('Yours picked automatically', /\(yours\)/.test(proc) && fil.some((f) => f === 'Phil PLA (yours)'));
  await pg.selectOption('#process', { label: 'Phil strong 0.2 (yours)' }); await pg.waitForTimeout(300);
  const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 60000 }), pg.click('#go')]);
  const out = path.join(os.tmpdir(), 'mine.3mf'); await dl.saveAs(out);
  const z = await JSZip.loadAsync(fs.readFileSync(out)), ps = JSON.parse(await z.file('Metadata/project_settings.config').async('string'));
  console.log('   ', ps.print_settings_id, ps.filament_settings_id, ps.inherits_group, ps.different_settings_to_system, ps.sparse_infill_density, ps.wall_loops, ps.nozzle_temperature);
  ok('The 3MF uses and names your settings', /^Phil strong/.test(ps.print_settings_id) && ps.filament_settings_id[0] === 'Phil PLA' && ps.inherits_group[0] === '0.20mm Standard @FF C5' && ps.wall_loops === '4' && ps.nozzle_temperature[0] === '215' && /wall_loops/.test(ps.different_settings_to_system[0]));
  await pg.uncheck('#useMine'); await pg.waitForTimeout(500);
  ok('Untick goes back to the Flashforge settings', !/\(yours\)/.test(await pg.$eval('#process', (s) => s.options[s.selectedIndex].textContent)));
  console.log('  errors:', errs); await b.close();
})();
