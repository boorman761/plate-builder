// Makes tests/fixtures/frame.stl (a ring with a bar across it, like an empty bauble) and plain-tag.stl (a solid tag).
const fs = require('fs'), path = require('path');
const tris = [];
const quad = (a, b, c, d) => tris.push([a, b, c], [a, c, d]);
const prism = (poly, z0, z1) => { // closed polygon (counter-clockwise) extruded
  const n = poly.length;
  for (let i = 1; i + 1 < n; i++) { tris.push([[...poly[0], z1], [...poly[i], z1], [...poly[i + 1], z1]]); tris.push([[...poly[0], z0], [...poly[i + 1], z0], [...poly[i], z0]]); }
  for (let i = 0; i < n; i++) { const p = poly[i], q = poly[(i + 1) % n]; quad([...p, z0], [...q, z0], [...q, z1], [...p, z1]); }
};
const write = (name) => { const buf = Buffer.alloc(84 + tris.length * 50); buf.writeUInt32LE(tris.length, 80); let o = 84;
  for (const t of tris) { o += 12; for (const v of t) for (const c of v) { buf.writeFloatLE(c, o); o += 4; } o += 2; }
  fs.writeFileSync(path.join(__dirname, 'fixtures', name), buf); tris.length = 0; };
// ring: 36 segments, each a small box between radius 46 and 50
for (let i = 0; i < 36; i++) { const a = i / 36 * 2 * Math.PI, b = (i + 1) / 36 * 2 * Math.PI, P = (r, t) => [r * Math.cos(t), r * Math.sin(t)];
  prism([P(46, a), P(50, a), P(50, b + 0.01), P(46, b + 0.01)], 0, 2); }
prism([[-47, -16], [47, -16], [47, -12], [-47, -12]], 0, 2); // the bar
prism([[-40, -46], [40, -46], [40, -17], [-40, -17]], 0, 2); // filled lower part
write('frame.stl');
prism([[-40, -15], [40, -15], [40, 15], [-40, 15]], 0, 3);
write('plain-tag.stl');
prism([[-150, -60], [150, -60], [150, 60], [-150, 60]], 0, 10); // 300 x 120 mm: too big for a 220 mm bed
write('too-big.stl');
