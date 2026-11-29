// Turns a line of text into a solid 3D mesh, to replace the name on personalised models.
// Needs opentype.js (fonts), ClipperLib (joining overlapping letter outlines) and earcut (filling them).
const TEXT3D = (() => {
  const SCALE = 1000; // Clipper works in whole numbers: 1/1000 mm

  // Letter outlines as closed polygons, y up, in font-size units (mm).
  function outlines(font, text, size) {
    const cmds = font.getPath(text, 0, 0, size, { kerning: true }).commands;
    const polys = []; let cur = []; let px = 0, py = 0;
    const steps = 8;
    const add = (x, y) => { cur.push([x, -y]); px = x; py = y; };
    for (const c of cmds) {
      if (c.type === 'M') { if (cur.length > 2) polys.push(cur); cur = []; add(c.x, c.y); }
      else if (c.type === 'L') add(c.x, c.y);
      else if (c.type === 'Q') {
        const x0 = px, y0 = py;
        for (let i = 1; i <= steps; i++) { const t = i / steps, u = 1 - t; add(u * u * x0 + 2 * u * t * c.x1 + t * t * c.x, u * u * y0 + 2 * u * t * c.y1 + t * t * c.y); }
      } else if (c.type === 'C') {
        const x0 = px, y0 = py;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, u = 1 - t;
          add(u * u * u * x0 + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x, u * u * u * y0 + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y);
        }
      } else if (c.type === 'Z') { if (cur.length > 2) polys.push(cur); cur = []; }
    }
    if (cur.length > 2) polys.push(cur);
    return polys;
  }

  // Joined-up shapes: [{ outer: [[x,y]...], holes: [[[x,y]...]] }], with optional thickening (bold).
  function shapes(polys, grow) {
    const C = ClipperLib;
    const paths = polys.map((p) => p.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) })));
    let solid = new C.Paths();
    const cl = new C.Clipper();
    cl.AddPaths(paths, C.PolyType.ptSubject, true);
    cl.Execute(C.ClipType.ctUnion, solid, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
    if (grow) {
      const off = new C.ClipperOffset(2, 0.25 * SCALE / 10);
      off.AddPaths(solid, C.JoinType.jtRound, C.EndType.etClosedPolygon);
      const grown = new C.Paths(); off.Execute(grown, grow * SCALE); solid = grown;
    }
    const tree = new C.PolyTree();
    const cl2 = new C.Clipper();
    cl2.AddPaths(solid, C.PolyType.ptSubject, true);
    cl2.Execute(C.ClipType.ctUnion, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
    const out = [];
    const toPts = (p) => p.map((q) => [q.X / SCALE, q.Y / SCALE]);
    const visit = (n) => { // n is an outline; its children are holes, whose children are islands inside them
      let outer = n.Contour(); if (!C.Clipper.Orientation(outer)) outer = outer.slice().reverse();
      const holes = n.Childs().map((h) => { let c = h.Contour(); if (C.Clipper.Orientation(c)) c = c.slice().reverse(); return toPts(c); });
      out.push({ outer: toPts(outer), holes });
      for (const h of n.Childs()) for (const m of h.Childs()) visit(m);
    };
    for (const n of tree.Childs()) visit(n);
    return out;
  }

  // Solid from shapes: flat top at z1, flat bottom at z0, walls all round. Returns { verts, tris }.
  function extrude(shs, z0, z1) {
    const verts = [], tris = [];
    const area2 = (a, b, c) => (verts[b * 3] - verts[a * 3]) * (verts[c * 3 + 1] - verts[a * 3 + 1]) - (verts[c * 3] - verts[a * 3]) * (verts[b * 3 + 1] - verts[a * 3 + 1]);
    for (const s of shs) {
      const rings = [s.outer, ...s.holes].filter((r) => r.length >= 3);
      if (!rings.length) continue;
      const flat = [], holeIdx = [];
      rings.forEach((r, i) => { if (i) holeIdx.push(flat.length / 2); r.forEach(([x, y]) => flat.push(x, y)); });
      const n = flat.length / 2, b = verts.length / 3;
      for (let i = 0; i < n; i++) verts.push(flat[i * 2], flat[i * 2 + 1], z0);
      for (let i = 0; i < n; i++) verts.push(flat[i * 2], flat[i * 2 + 1], z1);
      const EC = typeof earcut === "function" ? earcut : earcut.default;
      const t = EC(flat, holeIdx.length ? holeIdx : null, 2);
      for (let i = 0; i < t.length; i += 3) {
        let a = b + t[i], c = b + t[i + 1], d = b + t[i + 2];
        if (area2(a, c, d) < 0) [c, d] = [d, c]; // counter-clockwise from above
        tris.push(a + n, c + n, d + n); // top faces up
        tris.push(a, d, c);             // bottom faces down
      }
      let start = 0;
      for (const r of rings) {
        const m = r.length;
        for (let i = 0; i < m; i++) {
          const a = b + start + i, c = b + start + (i + 1) % m;
          tris.push(a, c, c + n, a, c + n, a + n);
        }
        start += m;
      }
    }
    return { verts, tris };
  }

  const bbox2 = (shs) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of shs) for (const [x, y] of s.outer) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return { x0, y0, x1, y1 };
  };

  /**
   * A new name, sized and placed like the one it replaces.
   *  font      opentype.js Font
   *  text      the new name
   *  orig      { text, box: {x0,x1,y0,y1,z0,z1} } the old name and its mesh's extent (in the part's own coordinates)
   *  opts      { maxWidth, bold }
   * Letters come out the same height as the old name's (judged by setting the old name in the same font),
   * centred where the old name was, and squeezed down evenly if the new name is wider than maxWidth.
   */
  function replaceName(font, text, orig, opts = {}) {
    const size = 100; // work large, then scale
    const ref = shapes(outlines(font, orig.text || text, size), 0);
    const rb = bbox2(ref), ob = orig.box;
    const s = (ob.y1 - ob.y0) / Math.max(1e-6, rb.y1 - rb.y0);
    const grow = opts.bold ? (rb.y1 - rb.y0) * 0.025 : 0;
    let shs = shapes(outlines(font, text, size), grow);
    if (!shs.length) return null;
    const nb = bbox2(shs);
    // same baseline and letter size as the old name, centred on it across
    const cx = (ob.x0 + ob.x1) / 2, ncx = (nb.x0 + nb.x1) / 2;
    let k = 1;
    const w = (nb.x1 - nb.x0) * s;
    if (opts.maxWidth && w > opts.maxWidth) k = opts.maxWidth / w;
    const cy = (ob.y0 + ob.y1) / 2;
    const map = ([x, y]) => {
      const X = cx + (x - ncx) * s * k;
      const Y0 = ob.y0 + (y - rb.y0) * s;      // baseline-matched
      const Y = cy + (Y0 - cy) * k;            // squeezed about the middle
      return [X, Y];
    };
    shs = shs.map((sh) => ({ outer: sh.outer.map(map), holes: sh.holes.map((h) => h.map(map)) }));
    const z0 = ob.z0, z1 = ob.z1;
    return extrude(shs, z0, z1);
  }

  // ---------- symbols ----------
  // Simple shapes to go with a name, as polygons in a 1 x 1 box (y up), all counter-clockwise.
  const ccw = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]; a += x0 * y1 - x1 * y0; } return a < 0 ? p.slice().reverse() : p; };
  const ellipse = (cx, cy, rx, ry, rot = 0, n = 28) => Array.from({ length: n }, (_, i) => { const t = i / n * 2 * Math.PI, x = rx * Math.cos(t), y = ry * Math.sin(t); return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]; });
  const rect = (cx, cy, w, h, rot = 0) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
  function symbol(kind) {
    let polys = [];
    if (kind === 'heart') polys = [Array.from({ length: 64 }, (_, i) => { const t = i / 64 * 2 * Math.PI; return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]; })];
    else if (kind === 'star') polys = [Array.from({ length: 10 }, (_, i) => { const t = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.42 : 1; return [r * Math.cos(t), r * Math.sin(t)]; })];
    else if (kind === 'snowflake') for (let a = 0; a < 3; a++) { const r = a * Math.PI / 3; polys.push(rect(0, 0, 0.16, 2, r)); for (const d of [-0.55, 0.55]) for (const s of [-1, 1]) { const bx = -Math.sin(r) * d, by = Math.cos(r) * d; polys.push(rect(bx - Math.sin(r + s * 0.7) * 0.16, by + Math.cos(r + s * 0.7) * 0.16, 0.12, 0.45, r + s * 0.7)); } }
    else if (kind === 'paw') polys = [ellipse(0, -0.25, 0.42, 0.34), ellipse(-0.52, 0.2, 0.15, 0.2, 0.35), ellipse(-0.2, 0.48, 0.15, 0.21, 0.1), ellipse(0.2, 0.48, 0.15, 0.21, -0.1), ellipse(0.52, 0.2, 0.15, 0.2, -0.35)];
    else if (kind === 'tree') polys = [[[-0.55, -0.1], [0.55, -0.1], [0, 0.45]], [[-0.45, 0.2], [0.45, 0.2], [0, 0.7]], [[-0.32, 0.47], [0.32, 0.47], [0, 1]], rect(0, -0.28, 0.2, 0.4)];
    else return [];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const k = 1 / Math.max(x1 - x0, y1 - y0);
    return polys.map((p) => ccw(p.map(([x, y]) => [(x - x0) * k, (y - y0) * k])));
  }
  const mapShapes = (shs, f) => shs.map((sh) => ({ outer: sh.outer.map(f), holes: sh.holes.map((h) => h.map(f)) }));
  const toPolys = (shs) => shs.flatMap((sh) => [sh.outer, ...sh.holes]);

  /**
   * A name with all the extras, in the name's own coordinates (x across, y up, z depth).
   *  orig  { text, box } as for replaceName: letter height comes from setting orig.text in this font into box
   *  opts  { maxWidth, bold,
   *          line2: text under the name, line2Size: % of the name's letter height,
   *          symbol: 'heart' | 'star' | 'snowflake' | 'paw' | 'tree', symbolWhere: 'after' | 'before' | 'both',
   *          lift: true to raise everything so the lowest line stands where the name's baseline was (frames),
   *          adj: { size (%), dx, dy (mm), turn (degrees) },
   *          backing: border width in mm (0 = none), raise: how far letters stand above a backing (mm),
   *          mirror: true for text read from the back }
   * Returns { verts, tris, letters } where letters[t] = 1 for letter triangles (0 = backing).
   */
  function nameMesh(font, text, orig, opts = {}) {
    const size = 100;
    const ref = shapes(outlines(font, orig.text || text || 'Hd', size), 0);
    const rb = bbox2(ref), ob = orig.box, refH = rb.y1 - rb.y0;
    const s = (ob.y1 - ob.y0) / Math.max(1e-6, refH);
    const grow = opts.bold ? refH * 0.025 : 0;
    let polys = text ? toPolys(shapes(outlines(font, text, size), grow)) : [];
    let nb = polys.length ? bbox2(polys.map((p) => ({ outer: p }))) : { x0: 0, x1: 0, y0: 0, y1: rb.y1 };
    // symbols at letter height, before and/or after
    if (opts.symbol && opts.symbol !== 'none') {
      const h = Math.max(1, rb.y1 - Math.max(0, rb.y0)) * 0.85, gap = h * 0.22, sym = symbol(opts.symbol);
      const put = (x) => sym.map((p) => p.map(([u, v]) => [x + u * h, v * h]));
      const where = opts.symbolWhere || 'after';
      if (where !== 'before') polys = polys.concat(put((text ? nb.x1 : 0) + (text ? gap : 0)));
      if (where !== 'after') polys = polys.concat(put((text ? nb.x0 : 0) - gap - h));
    }
    let block = shapes(polys, 0);
    if (!block.length) return null;
    nb = bbox2(block);
    const base0 = 0; // baseline of the name in font units
    let lowest = Math.min(base0, nb.y0);
    if (opts.line2) {
      const l2 = shapes(outlines(font, opts.line2, size * (opts.line2Size || 50) / 100), 0);
      if (l2.length) {
        const b2 = bbox2(l2), gap = refH * 0.18;
        const dx = (nb.x0 + nb.x1) / 2 - (b2.x0 + b2.x1) / 2, dy = Math.min(nb.y0, base0) - gap - b2.y1;
        block = block.concat(mapShapes(l2, ([x, y]) => [x + dx, y + dy]));
        lowest = Math.min(...block.map((sh) => Math.min(...sh.outer.map((q) => q[1]))));
      }
    }
    const bb = bbox2(block);
    // fit: letter size from the old name, centred across where it was, squeezed if too wide
    const cx = (ob.x0 + ob.x1) / 2, ncx = (bb.x0 + bb.x1) / 2;
    let k = 1; const w = (bb.x1 - bb.x0) * s;
    if (opts.maxWidth && w > opts.maxWidth) k = opts.maxWidth / w;
    const h = (bb.y1 - bb.y0) * s * k;
    if (opts.maxHeight && h > opts.maxHeight) k *= opts.maxHeight / h;
    const cy = (ob.y0 + ob.y1) / 2;
    const lift = opts.lift && opts.line2 ? (base0 - lowest) * s * k : 0;
    let map = ([x, y]) => { const Y0 = ob.y0 + (y - rb.y0) * s; return [cx + (x - ncx) * s * k, cy + (Y0 - cy) * k + lift]; };
    let mm = mapShapes(block, map);
    if (opts.centreY != null) { const m = bbox2(mm), d = opts.centreY - (m.y0 + m.y1) / 2; mm = mapShapes(mm, ([x, y]) => [x, y + d]); }
    // the person's own adjustments: size, turn, move
    const a = opts.adj || {};
    if (a.size && a.size !== 100 || a.turn || a.dx || a.dy || opts.mirror) {
      const m = bbox2(mm), mx = (m.x0 + m.x1) / 2, my = (m.y0 + m.y1) / 2, f = (a.size || 100) / 100, r = (a.turn || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
      mm = mapShapes(mm, ([x, y]) => { let u = (x - mx) * f, v = (y - my) * f; if (opts.mirror) u = -u; return [mx + u * c - v * sn + (a.dx || 0), my + u * sn + v * c + (a.dy || 0)]; });
      if (opts.mirror) mm = mm.map((sh) => ({ outer: sh.outer.slice().reverse(), holes: sh.holes.map((h) => h.slice().reverse()) }));
    }
    const z0 = ob.z0, z1 = ob.z1;
    if (!opts.backing) { const m = extrude(mm, z0, z1); m.letters = new Uint8Array(m.tris.length / 3).fill(1); return m; }
    // a solid backing round the letters (holes filled), letters standing a little above it
    // grown out and back in again, so the gaps between letters and lines fill in and it's one piece
    const back = shapes(toPolys(shapes(mm.map((sh) => sh.outer), opts.backing + 2).map((sh) => ({ outer: sh.outer, holes: [] }))), -2).map((sh) => ({ outer: sh.outer, holes: [] }));
    const bm = extrude(back, z0, z1), lm = extrude(mm, z1 - 0.2, z1 + (opts.raise ?? 0.8));
    const nv = bm.verts.length / 3;
    const out = { verts: bm.verts.concat(lm.verts), tris: bm.tris.concat(lm.tris.map((i) => i + nv)) };
    out.letters = new Uint8Array(out.tris.length / 3); out.letters.fill(1, bm.tris.length / 3);
    return out;
  }

  // 3MF <mesh> for a { verts, tris } solid; paintHex(t) gives a triangle's paint_color, if any
  function meshXml(m, paintHex) {
    const v = [], t = [];
    for (let i = 0; i < m.verts.length; i += 3) v.push(`     <vertex x="${+m.verts[i].toFixed(4)}" y="${+m.verts[i + 1].toFixed(4)}" z="${+m.verts[i + 2].toFixed(4)}"/>`);
    for (let i = 0; i < m.tris.length; i += 3) { const h = paintHex && paintHex(i / 3); t.push(`     <triangle v1="${m.tris[i]}" v2="${m.tris[i + 1]}" v3="${m.tris[i + 2]}"${h ? ` paint_color="${h}"` : ''}/>`); }
    return `<mesh>\n    <vertices>\n${v.join('\n')}\n    </vertices>\n    <triangles>\n${t.join('\n')}\n    </triangles>\n   </mesh>`;
  }

  return { outlines, shapes, extrude, replaceName, nameMesh, symbol, meshXml };
})();
if (typeof module !== 'undefined') module.exports = TEXT3D;
