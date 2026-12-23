// Ten copies of a very detailed model (1 million triangles) build into a sound 3MF, with the mesh compressed only once.
// Usage: JSZIP=desktop/node_modules/jszip node tests/big_plate.js [model.3mf copies]
const path = require('path'), fs = require('fs'), zlib = require('zlib');
global.JSZip = require(process.env.JSZIP || 'jszip');
const FF = require('../core/core.js'), ZIPOUT = require('../core/zip.js');
const PROFILES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'core', 'profiles.json'), 'utf8'));
const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) process.exitCode = 1; };
// a wavy sheet, n x n squares
async function detailed(n) {
  const v = [], t = [], w = n + 1;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v.push(`<vertex x="${(i * 20 / n).toFixed(5)}" y="${(j * 20 / n).toFixed(5)}" z="${(5 + Math.sin(i / 9) * Math.cos(j / 7)).toFixed(5)}"/>`);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * w + i; t.push(`<triangle v1="${a}" v2="${a + 1}" v3="${a + w + 1}"/>`, `<triangle v1="${a}" v2="${a + w + 1}" v3="${a + w}"/>`); }
  const z = new JSZip();
  z.file('3D/3dmodel.model', `<?xml version="1.0"?><model unit="millimeter"><resources><object id="1" type="model"><mesh><vertices>\n${v.join('\n')}\n</vertices><triangles>\n${t.join('\n')}\n</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`);
  z.file('_rels/.rels', '<Relationships><Relationship Type="http://x/3dmodel" Target="/3D/3dmodel.model"/></Relationships>');
  return z.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE', compressionOptions: { level: 1 } });
}
// every file in the zip, unpacked with node's own zlib a bit at a time and checked against its recorded size and checksum
async function check(buf, each) {
  const end = buf.length - 22, n = buf.readUInt16LE(end + 10); let at = buf.readUInt32LE(end + 16), good = buf.readUInt32LE(end) === 0x06054b50;
  for (let k = 0; k < n; k++) {
    const crc = buf.readUInt32LE(at + 16), packed = buf.readUInt32LE(at + 20), size = buf.readUInt32LE(at + 24), len = buf.readUInt16LE(at + 28), off = buf.readUInt32LE(at + 42), name = buf.toString('utf8', at + 46, at + 46 + len);
    good = good && buf.readUInt32LE(off) === 0x04034b50 && buf.compare(buf, at + 16, at + 28, off + 14, off + 26) === 0 && buf.toString('utf8', off + 30, off + 30 + len) === name;
    let c = 0, total = 0; const inf = zlib.createInflateRaw(); inf.end(buf.subarray(off + 30 + len, off + 30 + len + packed));
    for await (const d of inf) { c = zlib.crc32(d, c); total += d.length; each(name, d); }
    good = good && c === crc && total === size && inf.bytesWritten === packed;
    at += 46 + len;
  }
  return good;
}
(async () => {
  // checksums of joined pieces, and text that isn't plain English
  const a = Buffer.from('Emma ❤️ '), b = Buffer.from('Zoë'.repeat(999));
  ok('Joined checksums', ZIPOUT.joinCrc(zlib.crc32(a), zlib.crc32(b), b.length) === zlib.crc32(Buffer.concat([a, b])));
  const text = 'é' + '😀'.repeat(600000), z = await JSZip.loadAsync(Buffer.concat(await ZIPOUT.write([{ name: 'a/ü.txt', pieces: ['x', text, '', 'y'] }, { name: 'empty', pieces: [''] }])), { checkCRC32: true });
  ok('Any text survives', (await z.file('a/ü.txt').async('string')) === 'x' + text + 'y' && (await z.file('empty').async('string')) === '');

  const file = process.argv[2], copies = +process.argv[3] || 10;
  const src = await FF.readAny(file ? fs.readFileSync(file) : await detailed(707), 'detailed.3mf');
  const printer = PROFILES.printers.find((p) => p.model === 'Creator 5 Pro' && p.nozzle === '0.4');
  const entries = [{ id: 1, src, plate: 'all', copies, scale: 100 }];
  const layoutRes = FF.layout(entries, { x0: 0, y0: 0, x1: 256, y1: 256 }, { spacing: 5, margin: 5, rotate: true, overrides: {} });
  const n = src.filaments.length, slots = Array.from({ length: Math.min(4, n) }, (_, i) => ({ colour: src.filaments[i].colour, preset: printer.filaments[0] }));
  let t = Date.now();
  const { blob } = await FF.build({ entries, profiles: PROFILES, printer, processName: printer.processes[0], slots, slotOf: (ei, f) => Math.min(f, slots.length), layoutRes, keepTemps: true, usedCount: slots.length });
  console.log(`  ${layoutRes.placements.length} parts, ${Math.round(blob.size / 1048576)} MB, built in ${((Date.now() - t) / 1000).toFixed(1)} s, ${Math.round(process.memoryUsage().rss / 1048576)} MB of memory`);
  let objects = 0, tris = 0, tail = '';
  const good = await check(Buffer.from(await blob.arrayBuffer()), (name, d) => { if (!/3D\/Objects\//.test(name)) return; const s = tail + d.toString('latin1'); objects += s.split('</object>').length - 1; tris += s.split('<triangle ').length - 1; tail = s.slice(-9).replace(/.*(<\/object>|<triangle )/, ''); });
  console.log('  objects', objects, 'triangles', tris);
  ok('Every file in the 3MF is sound', good);
  if (!file) ok('Every copy has its whole mesh', objects === copies && tris === copies * 707 * 707 * 2);
})();
