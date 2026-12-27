// The plate from the top, front, back, left and right.
// Usage: node tests/web/ui_views.js   (needs dist/web served on PORT, default 8765; SHOTS=<folder> saves pictures)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'), os = require('os'), path = require('path');
// A 60 × 40 × 10 mm block with a 10 mm cube standing on its front left corner (small x, small y).
function lopsided() {
  const box = (x0, y0, z0, x1, y1, z1) => {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    return [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
      .map((t) => `facet normal 0 0 0\nouter loop\n${t.map((i) => 'vertex ' + v[i].join(' ')).join('\n')}\nendloop\nendfacet`).join('\n');
  };
  const f = path.join(os.tmpdir(), 'lopsided.stl'); fs.writeFileSync(f, `solid a\n${box(0, 0, 0, 60, 40, 10)}\n${box(0, 0, 10, 10, 10, 20)}\nendsolid a\n`); return f;
}
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const pg = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
  const shot = async (n) => { if (process.env.SHOTS) await pg.locator('.plate').screenshot({ path: path.join(process.env.SHOTS, n + '.png') }); };
  await pg.goto('http://localhost:' + (process.env.PORT || 8765) + '/index.html');
  await pg.selectOption('#model', 'Creator 5 Pro');
  ok('No view buttons on an empty plate', await pg.isHidden('#views'));
  await pg.uncheck('#rotate').catch(() => pg.$eval('#rotate', (el) => { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); }));
  await pg.setInputFiles('#pick', lopsided());
  await pg.waitForSelector('#views:not([hidden])'); await pg.waitForTimeout(500);
  await shot('top');
  const top = await pg.$eval('#bed', (c) => c.toDataURL());
  // which side the little cube is on, found where only it reaches (three quarters of the way up)
  const cubeSide = () => pg.$eval('#bed', (c) => {
    const dpr = Math.min(2, devicePixelRatio || 1), w = c.width, floor = c.height - 26 * dpr, x = c.getContext('2d');
    // the block's width sets the scale: find its run of pixels low down, then the cube's above it
    const run = (y) => { const d = x.getImageData(0, y, w, 1).data, bg = [d[0], d[1], d[2]]; let a = -1, z = -1; for (let i = 0; i < w; i++) if (Math.abs(d[i * 4] - bg[0]) + Math.abs(d[i * 4 + 1] - bg[1]) + Math.abs(d[i * 4 + 2] - bg[2]) > 24) { if (a < 0) a = i; z = i; } return [a, z]; };
    const low = run(floor - 6 * dpr); let hi = null;
    for (let y = floor - 10; y > 0; y--) { const r = run(y); if (r[0] >= 0 && r[1] - r[0] < (low[1] - low[0]) / 2) { hi = run(y - 6); break; } }
    if (!hi) return 'none';
    return (hi[0] + hi[1]) / 2 < (low[0] + low[1]) / 2 ? 'left' : 'right';
  });
  const want = { front: 'left', back: 'right', left: 'right', right: 'left' };
  for (const v of Object.keys(want)) {
    await pg.click(`[data-view="${v}"]`); await pg.waitForTimeout(150); await shot(v);
    const got = await cubeSide(); ok(`${v}: the cube is on the ${want[v]}` + (got === want[v] ? '' : ` (got ${got})`), got === want[v]);
  }
  ok('The button pressed is marked', await pg.$eval('[data-view="right"]', (el) => el.classList.contains('on') && el.getAttribute('aria-pressed') === 'true'));
  const bx = await pg.locator('#bed').boundingBox();
  await pg.mouse.click(bx.x + bx.width / 2, bx.y + bx.height - 36);
  ok('Tapping a part from the side opens its options', await pg.isVisible('#sheetBg'));
  await pg.click('#sheet [data-act="close"]');
  await pg.click('[data-view="top"]');
  ok('Back to the top view as it was', (await pg.$eval('#bed', (c) => c.toDataURL())) === top);
  // names, several copies and colours
  if (process.env.SHOTS) {
    for (const f of ['name-tag.3mf', 'shapes.3mf']) await pg.setInputFiles('#pick', path.join(__dirname, '..', 'fixtures', f));
    await pg.waitForTimeout(1500); await shot('many-top'); for (const v of Object.keys(want)) { await pg.click(`[data-view="${v}"]`); await pg.waitForTimeout(200); await shot('many-' + v); }
  }
  pg.on('dialog', (d) => d.accept()); await pg.click('[data-view="front"]'); await pg.click('#clearPlate'); await pg.waitForTimeout(400);
  ok('Clearing the plate hides the buttons', await pg.isHidden('#views'));
  ok('No page errors', !errs.length); console.log('  errors:', errs); await b.close();
})();
