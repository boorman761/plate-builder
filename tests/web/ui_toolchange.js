// Colour changes on a toolhead-per-colour printer happen the way Flash Studio makes them: retract 3 mm, lift, change,
// travel lifted to the tower, lower, and only then prime. Usage (dist/web on port 8765, see README):
//   node tests/web/ui_toolchange.js                 slice tests/fixtures/colour-change.3mf in the app and check it
//   node tests/web/ui_toolchange.js some.gcode      check a saved G-code file (e.g. one from Flash Studio)
const path = require('path'), fs = require('fs'), os = require('os');
let fails = 0;
const ok = (n, c, more) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (c || !more ? '' : ' | ' + more)); if (!c) { fails++; process.exitCode = 1; } };

// One entry per change: what the nozzle did between the old toolhead's last line and the new one's first.
function changes(g) {
  const res = []; let x = 0, y = 0, z = 0, tool = null, cur = null, since = { e: 0, z: 0 };
  const seen = new Set();
  for (const l of g.split('\n')) {
    const T = /^T(\d+)\b/.exec(l);
    if (T) {
      const next = +T[1];
      if (tool !== null && next !== tool) { cur = { from: tool, to: next, printZ: since.z, retract: -since.e, liftAtChange: z - since.z, minTravelLift: Infinity, travelled: 0, prime: 0, primeEarly: false, first: !seen.has(next), waitBefore: since.wait }; res.push(cur); }
      seen.add(next); tool = next; continue;
    }
    if (/^M109 /.test(l)) since.wait = true;
    if (!/^G[01] /.test(l)) continue;
    const w = {}; for (const m of l.split(';')[0].matchAll(/([XYZE])(-?[\d.]+)/g)) w[m[1]] = +m[2];
    const nx = w.X === undefined ? x : w.X, ny = w.Y === undefined ? y : w.Y, d = Math.hypot(nx - x, ny - y);
    if (w.Z !== undefined) z = w.Z;
    if (d > 0 && w.E > 0) { if (cur) { cur.towerZ = z; cur = null; } since = { e: 0, z, wait: false }; }
    else if (cur) {
      if (d > 0) { cur.travelled += d; if (d > 2) { cur.minTravelLift = Math.min(cur.minTravelLift, z - cur.printZ); if (cur.prime > 0) cur.primeEarly = true; } }
      if (w.E) cur.prime += w.E;
    } else if (w.E) since.e += w.E;
    x = nx; y = ny;
  }
  return res;
}
function check(g) {
  const cs = changes(g), near = (a, b) => Math.abs(a - b) < 0.02;
  const all = (n, f) => { const bad = cs.filter((c) => !f(c)); ok(`${n} (${cs.length - bad.length} of ${cs.length} changes)`, cs.length && !bad.length, JSON.stringify(bad[0])); };
  all('Retracts 3 mm before the change', (c) => near(c.retract, 3));
  all('Lifted off the print when the toolheads swap', (c) => c.liftAtChange > 0.35);
  all('Stays lifted on the way to the tower', (c) => c.minTravelLift > 0.35);
  all('Primes only once it is at the tower', (c) => !c.primeEarly);
  all('Primes 2.2 mm, or nothing the first time a toolhead is used', (c) => near(c.prime, c.first ? 0 : 2.2));
  all('Never waits for heat over the print before the swap', (c) => !c.waitBefore);
  return cs;
}

(async () => {
  const arg = process.argv[2];
  if (arg) { check(fs.readFileSync(arg, 'utf8')); return; }
  const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const pg = await (await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true })).newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.route('**/jszip.min.js', (r) => r.fulfill({ body: fs.readFileSync(path.join(__dirname, '../../web/vendor/jszip/jszip.min.js')), contentType: 'text/javascript' }));
  await pg.route('**/fonts.googleapis.com/**', (r) => r.abort());
  await pg.goto('http://localhost:' + (process.env.PORT || 8765) + '/index.html');
  await pg.selectOption('#model', 'Creator 5 Pro');
  await pg.setInputFiles('#pick', path.join(__dirname, '../fixtures/colour-change.3mf'));
  await pg.waitForTimeout(600);
  await pg.click('#slice');
  await pg.waitForFunction(() => !document.getElementById('sliced').hidden || /Could not/.test(document.getElementById('status').textContent), null, { timeout: 180000 });
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#saveGcode')]);
  const file = process.env.GCODE_OUT || path.join(os.tmpdir(), 'colour-change.gcode'); await dl.saveAs(file);
  const g = fs.readFileSync(file, 'utf8');
  ok('Swaps on every layer', check(g).length === 25);
  ok('No page errors', !errs.length, errs.join(' | '));
  await b.close();
  console.log(fails ? fails + ' FAILED' : 'All good');
})();
