// The extra options: name size/turn/move, second line, symbols, backing, styles, a colour per name, a list
// from a file, loops/holes/magnets/back text, and favourites.
// Usage: node tests/web/ui_options.js   (needs dist/web served on PORT, default 8765)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const FIX = path.join(__dirname, '..', 'fixtures');
const JSZip = require(process.env.JSZIP || 'jszip');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
  const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
  const pg = await ctx.newPage(); const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Tag with names' : undefined));
  await pg.goto('http://localhost:' + (process.env.PORT || 8765) + '/index.html');
  await pg.selectOption('#model', process.env.MODEL || 'Creator 5 Pro');
  await pg.setInputFiles('#pick', path.join(FIX, 'plain-tag.stl'));
  await pg.waitForSelector('[data-addname]');
  await pg.check('[data-addname]'); await pg.waitForSelector('[data-names]');
  // a list from a file
  const csv = path.join(os.tmpdir(), 'names.csv'); fs.writeFileSync(csv, 'Name,Line,Colour\nEmma,2026,pink\nJack,,blue\n"Nan, Grandad",Love you,gold\n');
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('[data-loadnames]')]); await fc.setFiles(csv);
  await pg.waitForTimeout(2500);
  const ta = await pg.inputValue('[data-names]'); console.log('  names:', JSON.stringify(ta));
  ok('List loaded from a file', ta.split('\n').length === 3 && /Emma \| 2026 \| pink/.test(ta));
  ok('Three copies', /3\b/.test(await pg.textContent('#files .ctl')));
  await pg.click('details.more[data-more] summary');
  const setRange = async (key, v) => { await pg.$eval(`[data-nopt="${key}"]`, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, v); };
  await setRange('size', 90); await setRange('turn', -5);
  await pg.fill('[data-nopt="line2"]', 'Merry Christmas'); await pg.press('[data-nopt="line2"]', 'Tab');
  await pg.selectOption('[data-nopt="symbol"]', 'heart'); await pg.waitForTimeout(800);
  await pg.check('[data-nopt="backing"]'); await pg.waitForTimeout(1500);
  const cols = await pg.$$eval('#slots input[type=color]', (a) => a.map((x) => x.value)); console.log('  colours:', cols.join(' '));
  ok('A colour for each listed name', cols.length >= 4);
  await pg.click('details[data-extras] summary');
  await pg.check('[data-extra="loop"]'); await pg.waitForTimeout(800);
  await pg.selectOption('[data-extra="magnet"]', '8x2'); await pg.waitForTimeout(800);
  await pg.fill('[data-extra="back"]', 'Love Nan x'); await pg.press('[data-extra="back"]', 'Tab'); await pg.waitForTimeout(1500);
  console.log('  status:', await pg.textContent('#status'));
  await pg.locator('#bed').screenshot({ path: path.join(os.tmpdir(), 'options_bed.png') });
  const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 120000 }), pg.click('#go')]);
  const out = path.join(os.tmpdir(), 'options.3mf'); await dl.saveAs(out);
  const z = await JSZip.loadAsync(fs.readFileSync(out)), ms = await z.file('Metadata/model_settings.config').async('string');
  const parts = [...ms.matchAll(/<part id="\d+" subtype="(\w+)">\s*<metadata key="name" value="([^"]*)"/g)].map((m) => m[2] + ':' + m[1]);
  console.log('  parts:', [...new Set(parts)].join(', '));
  ok('Loop, magnet and back text in the file', parts.some((p) => /Hanging loop:normal_part/.test(p)) && parts.some((p) => /Magnet hole:negative_part/.test(p)) && parts.some((p) => /Text on the back:negative_part/.test(p)));
  let painted = 0; for (const f of Object.keys(z.files).filter((n) => /3D\/Objects\/.+/.test(n) && !z.files[n].dir)) painted += ((await z.file(f).async('string')).match(/paint_color=/g) || []).length;
  ok('Letters painted on the backing', painted > 100);
  ok('Names kept as editable text', /text_info text="Emma"/.test(ms) && /text_info text="Nan, Grandad"/.test(ms));
  // favourites
  await pg.click('[data-fav]'); await pg.waitForTimeout(800);
  ok('Saved as a favourite', (await pg.locator('#favs [data-fuse]').count()) === 1);
  await pg.click('#favs [data-fuse]'); await pg.waitForTimeout(4000);
  ok('Favourite added with its settings', (await pg.locator('#files .file').count()) === 2 && (await pg.locator('[data-extra="loop"]').nth(1).isChecked()));
  console.log('  errors:', errs);
  await b.close();
})();
