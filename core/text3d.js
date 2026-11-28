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

  // 3MF <mesh> for a { verts, tris } solid
  function meshXml(m) {
    const v = [], t = [];
    for (let i = 0; i < m.verts.length; i += 3) v.push(`     <vertex x="${+m.verts[i].toFixed(4)}" y="${+m.verts[i + 1].toFixed(4)}" z="${+m.verts[i + 2].toFixed(4)}"/>`);
    for (let i = 0; i < m.tris.length; i += 3) t.push(`     <triangle v1="${m.tris[i]}" v2="${m.tris[i + 1]}" v3="${m.tris[i + 2]}"/>`);
    return `<mesh>\n    <vertices>\n${v.join('\n')}\n    </vertices>\n    <triangles>\n${t.join('\n')}\n    </triangles>\n   </mesh>`;
  }

  return { outlines, shapes, extrude, replaceName, meshXml };
})();
if (typeof module !== 'undefined') module.exports = TEXT3D;
