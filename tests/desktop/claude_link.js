// Claude's Plate Builder connector: the MCP server (claude/server/index.js) drives the desktop app through its
// local link: status, add a model, printer, names, a loop, a picture of the plate, open in OrcaSlicer. Also checks
// that the link refuses calls without the key, or from a web page.
// Usage: ELECTRON=<electron binary> node tests/desktop/claude_link.js   (under xvfb-run on Linux)
const { _electron } = require(process.env.PLAYWRIGHT || 'playwright');
const path = require('path'), fs = require('fs'), os = require('os'), http = require('http'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..', '..'), FIX = path.join(ROOT, 'tests', 'fixtures');
const ok = (n, c) => console.log((c ? 'PASS ' : 'FAIL ') + n);
(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pbclaude-'));
  // OrcaSlicer from the Microsoft Store: not in Program Files, only listed by Get-AppxPackage (faked with PB_STORE_APPS)
  const pkg = path.join(home, 'WindowsApps', 'OrcaSlicer.OrcaSlicer_2.5.4.0_x64__3qd7h69xpne0g'), opened = path.join(home, 'opened.txt');
  fs.mkdirSync(path.join(pkg, 'app'), { recursive: true });
  fs.writeFileSync(path.join(pkg, 'AppxManifest.xml'), '<Package><Applications><Application Id="OrcaSlicer" Executable="app\\orca-slicer.exe" EntryPoint="Windows.FullTrustApplication"></Application></Applications></Package>'.replace(/\\/g, path.sep));
  const fakeOS = path.join(pkg, 'app', 'orca-slicer.exe');
  fs.writeFileSync(fakeOS, '#!/bin/sh\necho "$1" > ' + JSON.stringify(opened) + '\n'); fs.chmodSync(fakeOS, 0o755);
  const store = path.join(home, 'store.json');
  fs.writeFileSync(store, JSON.stringify({ Name: 'OrcaSlicer.OrcaSlicer', InstallLocation: pkg, PackageFamilyName: 'OrcaSlicer.OrcaSlicer_3qd7h69xpne0g' }));
  const app = await _electron.launch({ executablePath: process.env.ELECTRON || require('electron'), args: [path.join(ROOT, 'desktop'), '--no-sandbox'],
    env: { ...process.env, HOME: home, PB_TEST: '1', PB_STORE_APPS: store, PB_APPDATA: path.join(home, 'AppData'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads') } });
  const win = await app.firstWindow(); await win.waitForLoadState(); await win.waitForTimeout(2500);
  const link = path.join(await app.evaluate(({ app }) => app.getPath('userData')), 'claude-link.json');
  const L = JSON.parse(fs.readFileSync(link, 'utf8'));
  ok('Link file written', L.port && L.key && L.key.length >= 32);
  const raw = (headers) => new Promise((res) => { const r = http.request({ host: '127.0.0.1', port: L.port, path: '/api/status', method: 'POST', headers }, (x) => res(x.statusCode)); r.on('error', () => res(0)); r.end('{}'); });
  ok('No key: refused', (await raw({})) === 403);
  ok('From a web page: refused', (await raw({ 'x-plate-builder-key': L.key, origin: 'https://example.com' })) === 403);
  // the MCP server, as the Claude app runs it
  const srv = spawn(process.execPath, [path.join(ROOT, 'claude', 'server', 'index.js')], { env: { ...process.env, PB_LINK: link, HOME: home }, stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = ''; const waiting = new Map(); let id = 0;
  srv.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } } });
  const rpc = (method, params) => new Promise((res) => { const n = ++id; waiting.set(n, res); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  const tool = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }); const c = r.result.content[0]; if (r.result.isError) console.log('   ', name, 'error:', c.text); return c.type === 'text' ? (() => { try { return JSON.parse(c.text); } catch (e) { return c.text; } })() : c; };
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  ok('MCP: initialize', init.result.serverInfo.name === 'plate-builder');
  const list = await rpc('tools/list', {});
  ok('MCP: tools listed', list.result.tools.length >= 15);
  const fx = path.join(home, 'Downloads', 'bauble frame.stl'); fs.mkdirSync(path.dirname(fx), { recursive: true }); fs.copyFileSync(path.join(FIX, 'frame.stl'), fx);
  const found = await tool('find_model_files', { search: 'bauble' });
  ok('Finds the downloaded model', Array.isArray(found) && found[0] && found[0].path === fx);
  const added = await tool('add_model', { path: fx });
  ok('Model added', added.added === 1 && added.models.length === 1);
  const pr = await tool('set_printer', { printer: 'Creator 5 Pro' });
  ok('Printer set', pr.printer === 'Creator 5 Pro');
  const fil = await tool('set_colour', { slot: 1, filament: 'Generic PETG' });
  ok('Generic PETG can be chosen', fil.colours[0].filament === 'Generic PETG');
  const set = await tool('set_print_settings', { settings: { wall_loops: 3, sparse_infill_density: '10%', sparse_infill_pattern: 'gyroid', exclude_object: true } });
  ok('Print settings set', set.printSettings.wall_loops === '3' && set.printSettings.sparse_infill_density === '10%' && set.printSettings.exclude_object === '1');
  ok('and shown on the page', /Walls: 3, Infill: 10%, Infill pattern: gyroid, Exclude objects: on/.test(await win.locator('#chosen').innerText()));
  const fs1 = await tool('set_filament_settings', { slot: 1, settings: { nozzle: 245 } });
  ok('Filament temperature set', fs1.colours[0].settings.nozzle === '245');
  const no1 = await rpc('tools/call', { name: 'set_print_settings', arguments: { settings: { sparse_infill_pattern: 'spaghetti' } } });
  ok('A made-up choice is refused, with the real ones', no1.result.isError && /gyroid/.test(no1.result.content[0].text));
  const no2 = await rpc('tools/call', { name: 'set_filament_settings', arguments: { slot: 1, settings: { nozzle: 400 } } });
  ok('A nozzle temperature the filament can’t take is refused', no2.result.isError && /220 to 260/.test(no2.result.content[0].text));
  const nm = await tool('set_names', { number: 1, names: ['Emma', 'Jack | 2026'], font: 'Pacifico', options: { symbol: 'heart' } });
  console.log('   ', nm.message);
  ok('Names added', nm.model && nm.model.copies === 2 && nm.model.name.names.length === 2);
  const ex = await tool('set_extras', { number: 1, loop: true });
  ok('Loop added', ex.model && ex.model.extras.loop === true);
  const st = await tool('plate_status');
  ok('Status shows it all', st.models[0].copies === 2 && st.partsPlaced >= 2);
  const pic = await tool('show_plate');
  ok('Picture of the plate', pic.type === 'image' && pic.data.length > 1000);
  const op = await tool('open_plate', { slicer: 'orcaslicer' });
  console.log('   ', op.message); await new Promise((r) => setTimeout(r, 2500));
  ok('Opened in OrcaSlicer from the Microsoft Store', fs.existsSync(opened) && /\.3mf/.test(fs.readFileSync(opened, 'utf8')));
  if (fs.existsSync(opened)) {
    const JSZip = require(path.join(ROOT, 'web', 'vendor', 'jszip', 'jszip.min.js'));
    const cfg = JSON.parse(await (await JSZip.loadAsync(fs.readFileSync(fs.readFileSync(opened, 'utf8').trim()))).file('Metadata/project_settings.config').async('string'));
    ok('The opened file carries the settings', cfg.wall_loops === '3' && cfg.exclude_object === '1' && cfg.filament_settings_id[0] === 'Generic PETG @FF C5P' && cfg.nozzle_temperature[0] === '245'
      && ['wall_loops', 'sparse_infill_density', 'sparse_infill_pattern', 'exclude_object'].every((k) => cfg.different_settings_to_system[0].split(';').includes(k)) && /nozzle_temperature/.test(cfg.different_settings_to_system[1]));
  }
  const back = await tool('set_colour', { slot: 1, filament: 'Flashforge PLA Basic' });
  ok('Another filament drops the old one’s temperature', !back.colours[0].settings);
  const bad = await rpc('tools/call', { name: 'remove_model', arguments: { number: 5 } });
  ok('Clear error for a wrong number', bad.result.isError && /no model 5/.test(bad.result.content[0].text));

  // the same file, seen by the Downloads watcher and added by Claude: once on the plate, whichever comes first
  const dl = await app.evaluate(({ app }) => app.getPath('downloads')); fs.mkdirSync(dl, { recursive: true });
  const count = async () => (await tool('plate_status')).models.length, settle = () => new Promise((r) => setTimeout(r, 4500));
  await settle(); await tool('clear_plate');
  const one = path.join(dl, 'one.stl'); fs.copyFileSync(path.join(FIX, 'star.stl'), one);
  await tool('add_model', { path: one }); await settle();
  ok('Claude first, then the watcher: added once', (await count()) === 1);
  fs.writeFileSync(path.join(dl, 'one again.stl'), fs.readFileSync(one)); await settle();
  ok('Downloaded again later: added again', (await count()) === 2);
  await tool('clear_plate');
  const two = path.join(dl, 'things.zip'); fs.copyFileSync(path.join(FIX, 'things.zip'), two); await settle();
  const n2 = await count(), again = await tool('add_model', { path: two });
  ok('Watcher first, then Claude: added once', n2 > 0 && again.added === 0 && again.alreadyThere === true && (await count()) === n2);
  await tool('add_model', { path: two });
  ok('Asked for a second time: added again', (await count()) === n2 * 2);
  await tool('clear_plate');
  const three = path.join(dl, 'pyr.obj'); fs.copyFileSync(path.join(FIX, 'pyr.obj'), three); await settle(); await tool('clear_plate');
  ok('Taken off the plate since: Claude can add it', (await tool('add_model', { path: three })).added === 1);
  await tool('clear_plate');
  // OpenSCAD: a font only this PC has, in the style the model asks for
  const family = process.env.TEST_FONT || 'DejaVu Sans';
  const scad = (font) => fs.readFileSync(path.join(FIX, 'name-keyring.scad'), 'utf8').replace('Liberation Sans:style=Bold', font);
  const kr = path.join(dl, 'keyring.scad'); fs.writeFileSync(kr, scad(family + ':style=Bold'));
  const made = await tool('add_model', { path: kr }); await settle();
  ok('OpenSCAD: Claude and the watcher add it once', made.added === 1 && (await count()) === 1 && (await win.locator('.scad').count()) === 1);
  ok('OpenSCAD: no font warning', !made.notes);
  const sizes = await win.evaluate(async ({ family, src }) => {
    const pr = await SCAD.open('t.scad', new TextEncoder().encode(src).buffer), out = [];
    const width = async (font) => { const r = await SCAD.build(pr, Object.assign({}, pr.values, { font }), 't'); const s = await FF.readAny(r.data, 't.3mf'), b = FF.bboxOf(s, s.items[0].oid, s.items[0].T); return +(b.x1 - b.x0).toFixed(2); };
    for (const f of [family + ':style=Bold', family, 'Liberation Mono:style=Bold']) out.push(await width(f));
    return out;
  }, { family, src: scad(family) });
  console.log('    widths: bold', sizes[0], 'regular', sizes[1], 'old stand-in (Liberation Mono)', sizes[2]);
  ok('OpenSCAD: the PC font is used, bold and regular', new Set(sizes).size === 3);
  const ns = path.join(dl, 'nofont.scad'); fs.writeFileSync(ns, scad('No Such Font:style=Bold'));
  const nf = await tool('add_model', { path: ns });
  ok('OpenSCAD: says when a font is missing', nf.added === 1 && (nf.notes || []).some((t) => /No Such Font/.test(t)));
  srv.kill(); await app.close();
})().catch((e) => { console.error(e); process.exit(1); });
