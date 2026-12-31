#!/usr/bin/env node
// Plate Builder for Claude: an MCP server (stdio, no dependencies) that lets Claude use the Plate Builder PC app.
// It talks to the app on this PC (127.0.0.1) with the key the app keeps in its settings folder (claude-link.json),
// and opens the app if it isn't running.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), { spawn } = require('child_process');
const VERSION = '1.1.0';

// ---------- the app ----------
function linkFile() {
  if (process.env.PB_LINK) return process.env.PB_LINK;
  const base = process.env.APPDATA || (process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support') : path.join(os.homedir(), '.config'));
  return path.join(base, 'Plate Builder', 'claude-link.json');
}
function readLink() { try { return JSON.parse(fs.readFileSync(linkFile(), 'utf8')); } catch (e) { return null; } }
function post(link, call, body, timeout = 180000) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body || {}));
    const req = http.request({ host: '127.0.0.1', port: link.port, path: '/api/' + call, method: 'POST', timeout,
      headers: { 'content-type': 'application/json', 'content-length': data.length, 'x-plate-builder-key': link.key } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(new Error('Plate Builder sent something unreadable')); } });
    });
    req.on('timeout', () => req.destroy(new Error('Plate Builder took too long to answer')));
    req.on('error', reject); req.end(data);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(name, args) {
  let link = readLink();
  if (!link) throw new Error('Plate Builder isn’t set up on this PC yet. Install the Plate Builder app and open it once.');
  try { return unwrap(await post(link, name, args)); } catch (e) {
    if (e.code !== 'ECONNREFUSED' && e.code !== 'ECONNRESET') throw e;
  }
  // not running: open it and try again
  if (link.exe && fs.existsSync(link.exe)) {
    spawn(link.exe, link.app ? [link.app] : [], { detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 40; i++) {
      await wait(1000); link = readLink() || link;
      try { return unwrap(await post(link, name, args)); } catch (e) { if (e.code !== 'ECONNREFUSED' && e.code !== 'ECONNRESET') throw e; }
    }
  }
  throw new Error('Plate Builder isn’t open. Open it on the PC and try again.');
}
function unwrap(r) { if (!r || !r.ok) throw new Error((r && r.error) || 'Plate Builder said no'); return r.result; }

// ---------- finding model files ----------
const MODEL = /\.(3mf|stl|obj|zip|scad)$/i;
function findFiles({ search = '', limit = 25 } = {}) {
  const dirs = [path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), 'Documents', 'Plate Builder'), path.join(os.homedir(), 'Desktop')];
  const words = String(search).toLowerCase().split(/\s+/).filter(Boolean), out = [];
  const walk = (dir, depth) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const d of list) {
      const f = path.join(dir, d.name);
      if (d.isDirectory() && depth < 2 && !d.name.startsWith('.')) walk(f, depth + 1);
      else if (d.isFile() && MODEL.test(d.name) && words.every((w) => d.name.toLowerCase().includes(w))) { try { const st = fs.statSync(f); out.push({ path: f, name: d.name, sizeKB: Math.round(st.size / 1024), modified: st.mtime.toISOString() }); } catch (e) {} }
    }
  };
  for (const d of dirs) walk(d, 0);
  return out.sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, Math.max(1, Math.min(200, limit)));
}

// ---------- tools ----------
const num = { type: 'integer', minimum: 1, description: 'Model number on the plate, as listed by plate_status (1 = first).' };
const TOOLS = [
  { name: 'plate_status', description: 'What is in Plate Builder now: printer, nozzle, bed size, print profile, the models on the plate (copies, size, names, loops/holes), colour slots, how many plates, and the last message shown.', inputSchema: { type: 'object', properties: {} }, run: () => call('status') },
  { name: 'show_plate', description: 'A picture of the build plate as Plate Builder shows it.', inputSchema: { type: 'object', properties: {} }, image: true, run: () => call('preview') },
  { name: 'list_options', description: 'The printers, nozzles, print profiles, filaments, fonts, and print and filament settings Plate Builder can use right now. Settings saved in OrcaSlicer or Flash Studio show as "(yours)".', inputSchema: { type: 'object', properties: {} }, run: async () => Object.assign(await call('printers'), await call('fonts')) },
  { name: 'find_model_files', description: 'Lists 3D model files (3MF, STL, OBJ, zip, OpenSCAD) in Downloads, Documents\\Plate Builder and the Desktop, newest first. Use before add_model when the person refers to a file they downloaded.', inputSchema: { type: 'object', properties: { search: { type: 'string', description: 'Words that must be in the file name, e.g. "bauble".' }, limit: { type: 'integer', minimum: 1, maximum: 200 } } }, run: (a) => findFiles(a) },
  { name: 'add_model', description: 'Puts a model file from this PC on the plate (3MF, STL, OBJ, a zip of them, or an OpenSCAD .scad).', inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Full path of the file on this PC.' } }, required: ['path'] },
    run: async ({ path: p }) => { if (!MODEL.test(p)) throw new Error('only 3MF, STL, OBJ, zip and .scad files'); const data = fs.readFileSync(p); return call('addFile', { name: path.basename(p), base64: data.toString('base64') }); } },
  { name: 'remove_model', description: 'Takes a model off the plate.', inputSchema: { type: 'object', properties: { number: num }, required: ['number'] }, run: (a) => call('removeModel', a) },
  { name: 'clear_plate', description: 'Takes every model off the plate.', inputSchema: { type: 'object', properties: {} }, run: () => call('clearPlate') },
  { name: 'set_printer', description: 'Chooses the printer (e.g. "Creator 5 Pro", "AD5X", "Adventurer 5M", or "Bambu" to keep a MakerWorld file\'s own settings) and optionally the nozzle size in mm.', inputSchema: { type: 'object', properties: { printer: { type: 'string' }, nozzle: { type: 'number' } }, required: ['printer'] }, run: (a) => call('setPrinter', a) },
  { name: 'set_print_profile', description: 'Chooses the print profile by name, e.g. "0.20mm Standard" or one of the person\'s own "(yours)" settings.', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }, run: (a) => call('setPrintProfile', a) },
  { name: 'set_print_settings', description: 'Sets the slicer\'s print settings for this plate, on top of the print profile: they are already filled in when it opens in Flash Studio. Uses the slicer\'s own names, e.g. {"wall_loops": 3, "sparse_infill_density": "10%", "sparse_infill_pattern": "gyroid", "brim_type": "outer_only", "brim_width": 5, "enable_support": false, "exclude_object": true}. list_options has every name and what it can be. Adds to what is already set; null puts one back to the profile\'s, and clear starts from nothing. Use set_colour for the filament.',
    inputSchema: { type: 'object', properties: { settings: { type: 'object', description: 'Setting names and values.', additionalProperties: { type: ['string', 'number', 'boolean', 'null'] } }, clear: { type: 'boolean', description: 'Forget the print settings chosen before.' } } }, run: (a) => call('setPrintSettings', a) },
  { name: 'set_filament_settings', description: 'Changes one colour slot\'s filament settings for this plate, on top of its filament preset. The presets are usually right: only use this when there is a reason to. Any of: nozzle and bed (°C, the first layer too unless nozzle_first_layer or bed_first_layer is given), fan_min and fan_max (%), flow_ratio, max_volumetric_speed (mm³/s), pressure_advance. null puts one back; clear forgets them all. Choosing another filament for the slot also drops them.',
    inputSchema: { type: 'object', properties: { slot: { type: 'integer', minimum: 1 }, settings: { type: 'object', additionalProperties: { type: ['string', 'number', 'null'] } }, clear: { type: 'boolean' } }, required: ['slot'] }, run: (a) => call('setFilamentSettings', a) },
  { name: 'use_my_settings', description: 'Turns on or off using the print and filament settings the person saved in OrcaSlicer or Flash Studio.', inputSchema: { type: 'object', properties: { on: { type: 'boolean' } }, required: ['on'] }, run: (a) => call('setUseMySettings', a) },
  { name: 'set_copies', description: 'How many copies of a model to print (not for named models: each name makes one copy).', inputSchema: { type: 'object', properties: { number: num, copies: { type: 'integer', minimum: 1, maximum: 200 } }, required: ['number', 'copies'] }, run: (a) => call('setCopies', a) },
  { name: 'fill_plate', description: 'As many copies of a model as fit on one plate with everything else.', inputSchema: { type: 'object', properties: { number: num }, required: ['number'] }, run: (a) => call('fillPlate', a) },
  { name: 'set_size', description: 'Scales a model, in percent of its original size.', inputSchema: { type: 'object', properties: { number: num, percent: { type: 'number', minimum: 5, maximum: 400 } }, required: ['number', 'percent'] }, run: (a) => call('setSize', a) },
  { name: 'set_names', description: 'Personalises a model with names: one copy per name. Replaces the model\'s own name if it has one, otherwise adds a name (in the opening of a frame like a bauble, or raised on top). A name can carry its own second line and colour as "Emma | 2026 | pink".',
    inputSchema: { type: 'object', properties: { number: num, names: { type: 'array', items: { type: 'string' } }, font: { type: 'string', description: 'Font name, e.g. Pacifico, Lilita One, or any font on this PC.' },
      options: { type: 'object', description: 'Any of: size (%, 50-150), dx and dy (mm), turn (degrees), line2 (text under every name), line2Size (35/50/70), symbol (none, heart, star, snowflake, tree, paw), symbolWhere (after, before, both), backing (true/false: a solid shape behind the letters), style (raised, flush, cut: for names added on top), colourMode (as-is, one, each), oneColour (#hex).' } }, required: ['number'] },
    run: (a) => call('setNames', a) },
  { name: 'remove_name', description: 'Removes a name that Plate Builder added to a model.', inputSchema: { type: 'object', properties: { number: num }, required: ['number'] }, run: (a) => call('removeName', a) },
  { name: 'set_extras', description: 'Adds or removes a hanging loop, a hole near the top (3, 4 or 5 mm; 0 = none), a magnet pocket underneath ("6x2", "8x2", "8x3", "10x3", "12x3"; "" = none) or text cut into the back ("" = none).',
    inputSchema: { type: 'object', properties: { number: num, loop: { type: 'boolean' }, hole: { type: 'number' }, magnet: { type: 'string' }, back: { type: 'string' } }, required: ['number'] }, run: (a) => call('setExtras', a) },
  { name: 'set_colour', description: 'Changes a colour slot (as listed by plate_status): its colour (#hex) and/or its filament (e.g. "Flashforge PLA Matte").', inputSchema: { type: 'object', properties: { slot: { type: 'integer', minimum: 1 }, colour: { type: 'string' }, filament: { type: 'string' } }, required: ['slot'] }, run: (a) => call('setColour', a) },
  { name: 'open_plate', description: 'Builds the plate and opens it in a slicer on this PC: "flash_studio" (the usual), "orcaslicer", or "bambu_studio" (needs the Bambu printer setting). It is also saved in Documents\\Plate Builder.',
    inputSchema: { type: 'object', properties: { slicer: { type: 'string', enum: ['flash_studio', 'orcaslicer', 'bambu_studio'] } }, required: ['slicer'] },
    run: async ({ slicer }) => { if (slicer === 'bambu_studio') await call('setPrinter', { printer: 'bambu' }); return call('open', { slicer: slicer === 'orcaslicer' ? 'orca' : 'flash' }); } },
];

// ---------- MCP over stdio ----------
const out = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
async function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notifications
  try {
    if (method === 'initialize') return out({ jsonrpc: '2.0', id, result: { protocolVersion: (params && params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'plate-builder', version: VERSION },
      instructions: 'Plate Builder combines 3D models onto one build plate for Flashforge printers (Creator 5 Pro, AD5X, Adventurer 5M), personalises them with names, and opens the plate in Flash Studio or OrcaSlicer. Start with plate_status. Choose the filament (set_colour) and print settings (set_print_settings) that suit the model before open_plate, so nothing has to be typed into the slicer, and tell the person what you set. The person checks the plate and presses Slice and Print themselves. Models are numbered from 1.' } });
    if (method === 'ping') return out({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') return out({ jsonrpc: '2.0', id, result: { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
    if (method === 'tools/call') {
      const t = TOOLS.find((x) => x.name === (params && params.name));
      if (!t) return out({ jsonrpc: '2.0', id, error: { code: -32602, message: 'unknown tool' } });
      try {
        const r = await t.run((params && params.arguments) || {});
        const content = t.image && r && r.png ? [{ type: 'image', data: r.png, mimeType: 'image/png' }] : [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r, null, 1) }];
        return out({ jsonrpc: '2.0', id, result: { content } });
      } catch (e) { return out({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(e.message || e) }], isError: true } }); }
    }
    out({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } });
  } catch (e) { out({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e.message || e) } }); }
}
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue; let m; try { m = JSON.parse(line); } catch (e) { continue; } handle(m); } });
process.stdin.on('end', () => process.exit(0));
