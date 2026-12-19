// One object on a plate sits in the middle, even with a purge tower; a big one stays clear of the tower.
// Usage: node tests/layout_centre.js
const path = require('path');
global.JSZip = require(path.join(__dirname, '..', 'web', 'vendor', 'jszip', 'jszip.min.js'));
const FF = require('../core/core.js');
const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) process.exitCode = 1; };
// layout only looks at the corners, so a four-cornered solid stands in for a box
const box = (w, h) => ({ name: 'box', ext: 1, verts: [0, 0, 0, w, 0, 0, w, h, 0, 0, h, 5], tris: [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3] });
(async () => {
  const bed = { x0: 0, y0: 0, x1: 256, y1: 256, tower: { w: 41, h: 58 } };
  const run = async (w, h) => {
    const src = await FF.readSource(await FF.projectFromMeshes({ title: 't', filaments: ['#FFFFFF'], parts: [box(w, h)] }), 't.3mf');
    return FF.layout([{ id: 1, src, plate: 'all', copies: 1, scale: 100 }], bed, { spacing: 5, margin: 5, rotate: false });
  };
  const small = (await run(100, 90)).placements[0].rect;
  ok('One object goes in the middle', Math.abs(small.x + small.w / 2 - 128) < 0.1 && Math.abs(small.y + small.h / 2 - 128) < 0.1);
  const big = await run(190, 190); const r = big.placements[0].rect, t = big.tower;
  ok('A big one stays clear of the purge tower', r.x + r.w <= t.x - 4.9 || r.y + r.h <= t.y - 4.9);
  ok('and stays on the bed', r.x >= 4.9 && r.y >= 4.9 && r.x + r.w <= 251.1 && r.y + r.h <= 251.1);
})();
