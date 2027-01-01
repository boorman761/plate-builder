// Print and filament settings chosen for a plate end up in the 3MF the way Flash Studio reads them: the value, plus
// its name in different_settings_to_system (anything not listed there goes back to Flash Studio's own default).
// Usage: node tests/print_settings.js
const path = require('path'), fs = require('fs'), ROOT = path.join(__dirname, '..');
global.JSZip = require(path.join(ROOT, 'web', 'vendor', 'jszip', 'jszip.min.js'));
const FF = require('../core/core.js'), profiles = JSON.parse(fs.readFileSync(path.join(ROOT, 'core', 'profiles.json')));
const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) process.exitCode = 1; };
const refused = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const box = (name, ext) => ({ name, ext, verts: [0, 0, 0, 20, 0, 0, 20, 20, 0, 0, 20, 5], tris: [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3] });
(async () => {
  const PETG = 'Generic PETG @FF C5P', PLA = 'Flashforge PLA Basic @FF C5P';
  for (const model of ['Creator 5 Pro', 'AD5X', 'Adventurer 5M']) {
    const printer = profiles.printers.find((p) => p.model === model && p.nozzle === '0.4'), M = FF.preset(profiles, 'machine', printer.machine);
    const two = model === 'Creator 5 Pro' ? [PLA, PETG] : [printer.filaments.find((f) => /PLA Basic|Generic PLA/.test(f)), printer.filaments.find((f) => /PETG/.test(f))];
    const settings = FF.checkSettings({ wall_loops: 3, sparse_infill_density: 10, sparse_infill_pattern: 'Gyroid', brim_type: 'outer only', brim_width: '5', enable_support: false, exclude_object: true, layer_height: 0.2 }, M);
    const src = await FF.readSource(await FF.projectFromMeshes({ title: 't', filaments: ['#FFFFFF', '#0000FF'], parts: [box('a', 1), box('b', 2)] }), 't.3mf');
    for (const [oid, x] of src.msObjects) src.msObjects.set(oid, x.replace(/(<object\s[^>]*>)/, '$1<metadata key="wall_loops" value="6"/><metadata key="top_shell_layers" value="7"/>'));
    const process = printer.processes.find((p) => p.startsWith('0.20mm'));
    const build = async (slots, chosen) => {
      const entries = [{ id: 1, src, plate: 'all', copies: 1, scale: 100 }], layoutRes = FF.layout(entries, { x0: 0, y0: 0, x1: 220, y1: 220 }, { spacing: 5, margin: 5, rotate: false });
      const { blob } = await FF.build({ entries, profiles, printer, processName: process, slots, slotOf: (ei, f) => Math.min(f || 1, slots.length), layoutRes, usedCount: slots.length, settings: chosen });
      const z = await JSZip.loadAsync(await blob.arrayBuffer());
      return { c: JSON.parse(await z.file('Metadata/project_settings.config').async('string')), ms: await z.file('Metadata/model_settings.config').async('string') };
    };
    const slots = two.map((preset, i) => ({ colour: i ? '#0000FF' : '#FFFFFF', preset, settings: i ? { nozzle: '245', bed: '80' } : null }));
    const { c, ms } = await build(slots, settings), d = c.different_settings_to_system, plain = (await build(slots.map((s) => ({ ...s, settings: null })))).c, smooth = (await build(slots, FF.checkSettings({ curr_bed_type: 'high temp plate' }))).c;
    ok(model + ': settings are in the file', c.wall_loops === '3' && c.sparse_infill_density === '10%' && c.sparse_infill_pattern === 'gyroid' && c.brim_type === 'outer_only' && c.exclude_object === '1' && c.enable_support === '0');
    ok(model + ': and listed, even ones that match the profile', Object.keys(settings).every((k) => d[0].split(';').includes(k)) && new Set(d[0].split(';')).size === d[0].split(';').length);
    ok(model + ': a list for the profile, each filament and the printer', d.length === 4 && c.inherits_group.length === 4 && d[1] === '' && d[3] === '');
    const per = c.nozzle_temperature.length / 2;
    ok(model + ': only the second filament’s temperature changes', c.nozzle_temperature.slice(per).every((v) => v === '245') && c.nozzle_temperature.slice(0, per).join() === plain.nozzle_temperature.slice(0, per).join()
      && c.nozzle_temperature_initial_layer[c.nozzle_temperature_initial_layer.length - 1] === '245' && c.textured_plate_temp[c.textured_plate_temp.length - 1] === '80' && /nozzle_temperature;/.test(d[2]) && /textured_plate_temp/.test(d[2]));
    ok(model + ': both filaments by name', c.filament_settings_id.join() === two.join() && c.filament_type.join() === 'PLA,PETG' && c.filament_colour.length === 2);
    ok(model + ': an object’s own walls give way, its other settings stay', !/key="wall_loops"/.test(ms) && /key="top_shell_layers" value="7"/.test(ms));
    ok(model + ': nothing chosen, nothing listed', !/wall_loops|exclude_object/.test(plain.different_settings_to_system.join()));
    ok(model + ': says which plate, and not as a profile change', plain.curr_bed_type === 'Textured PEI Plate' && smooth.curr_bed_type === 'High Temp Plate' && !/curr_bed_type/.test(smooth.different_settings_to_system.join()));
    ok(model + ': one filament', (await build(slots.slice(1), settings)).c.different_settings_to_system.length === 3);
  }
  ok('Unknown setting refused', refused(() => FF.checkSettings({ walls: 3 }), /no print setting called "walls"/) && refused(() => FF.checkSettings({ constructor: 1 }), /no print setting/));
  ok('Wrong values refused', refused(() => FF.checkSettings({ wall_loops: 2.5 }), /whole number/) && refused(() => FF.checkSettings({ sparse_infill_density: 140 }), /0 to 100/) && refused(() => FF.checkSettings({ enable_support: 'maybe' }), /on or off/));
  ok('Layer too thick for the nozzle refused', refused(() => FF.checkSettings({ layer_height: 0.5 }, FF.preset(profiles, 'machine', 'Flashforge Creator 5 Pro 0.4 nozzle')), /layer_height is a number/));
  const all = [...new Set(profiles.printers.flatMap((p) => p.processes))], known = new Set(all.flatMap((n) => Object.keys(FF.preset(profiles, 'process', n))));
  console.log('    settings not in any profile copy:', Object.keys(FF.SETTINGS).filter((k) => !known.has(k)).join(', ') || 'none');
})();
