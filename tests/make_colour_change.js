// Writes tests/fixtures/colour-change.3mf: two small blocks, each half white and half black, so the toolheads swap on
// every layer with a gap to string across. Print it to check colour changes. Usage: node tests/make_colour_change.js
const path = require('path'), fs = require('fs');
global.JSZip = require(path.join(__dirname, '..', 'web', 'vendor', 'jszip', 'jszip.min.js'));
const FF = require('../core/core.js');
const W = 16, H = 5; // mm
const box = (x, y, w, d) => {
  const verts = []; for (const z of [0, H]) verts.push(x, y, z, x + w, y, z, x + w, y + d, z, x, y + d, z);
  return { verts, tris: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7] };
};
const parts = [];
for (const x of [0, 40]) parts.push({ name: 'White half', ext: 1, ...box(x, 0, W / 2, W) }, { name: 'Black half', ext: 2, ...box(x + W / 2, 0, W / 2, W) });
FF.projectFromMeshes({ title: 'Colour change test', filaments: ['#FFFFFF', '#000000'], parts })
  .then(async (out) => {
    const buf = out.arrayBuffer ? Buffer.from(await out.arrayBuffer()) : Buffer.from(out);
    fs.writeFileSync(path.join(__dirname, 'fixtures', 'colour-change.3mf'), buf); console.log(buf.length, 'bytes');
  });
