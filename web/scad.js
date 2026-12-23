// OpenSCAD customiser: reads a .scad model's options, builds it with chosen values, and turns the result
// (with its colours) into a project Plate Builder can lay out. Uses scad-worker.js; needs JSZip and FF.
const SCAD = (() => {
  const BASE = 'openscad/';
  // libraries bundled with openscad-playground; a few are single files that live at the top of the library folder
  const LIBS = ['BOSL', 'BOSL2', 'FunctionalOpenSCAD', 'MCAD', 'NopSCADlib', 'OpenSCAD-Snippet', 'Stemfie_OpenSCAD', 'UB.scad', 'YAPP_Box', 'boltsparts', 'brailleSCAD', 'closepoints', 'funcutils', 'lasercut', 'openscad-tray', 'openscad_attachable_text3d', 'pathbuilder', 'plot-function', 'smooth-prim'];
  const ROOT_LIBS = { 'UB.scad': true };
  let worker = null, seq = 0;
  const pending = new Map();
  function call(msg) {
    if (!worker) {
      worker = new Worker('scad-worker.js', { type: 'module' });
      worker.onmessage = (ev) => { const p = pending.get(ev.data.id); if (p) { pending.delete(ev.data.id); p(ev.data); } };
      worker.onerror = (e) => { for (const p of pending.values()) p({ ok: false, message: e.message || 'OpenSCAD stopped' }); pending.clear(); worker = null; };
    }
    const id = ++seq;
    return new Promise((res) => { pending.set(id, res); worker.postMessage(Object.assign({ id }, msg)); });
  }

  // ---------- fonts and libraries, fetched the first time they're needed ----------
  const zips = new Map();
  async function unzipTo(url, prefix) {
    if (zips.has(url)) return zips.get(url);
    const p = (async () => {
      const r = await fetch(url); if (!r.ok) throw new Error('couldn’t load ' + url);
      const z = await JSZip.loadAsync(await r.arrayBuffer()); const out = [];
      for (const e of Object.values(z.files)) if (!e.dir) out.push({ path: prefix + e.name, data: await e.async('uint8array') });
      return out;
    })();
    zips.set(url, p); p.catch(() => zips.delete(url));
    return p;
  }
  const fonts = () => unzipTo(BASE + 'fonts.zip', '/fonts/');
  const lib = (name) => unzipTo(`${BASE}libraries/${name}.zip`, ROOT_LIBS[name] ? '/libraries/' : `/libraries/${name}/`);
  const extraFonts = []; // { path, data } — Plate Builder's own fonts and any the user adds
  async function ownFonts() {
    if (ownFonts.done) return; ownFonts.done = true;
    for (const f of ['LilitaOne-Regular.ttf', 'ArchivoBlack-Regular.ttf', 'TitanOne-Regular.ttf', 'Chewy-Regular.ttf', 'Pacifico-Regular.ttf', 'Lobster-Regular.ttf']) {
      try { extraFonts.push({ path: '/fonts/' + f, data: new Uint8Array(await (await fetch('fonts/' + f)).arrayBuffer()) }); } catch (e) {}
    }
  }
  // Which fonts a model asks for with these values. OpenSCAD says nothing when it doesn't have a font (it quietly
  // uses another one), so the names come from the model itself: [{ family, sure }]. sure = it's certainly meant as
  // a font; the rest are other texts in the model that could be one. Fonts already loaded are left out.
  const squash = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
  const GENERIC = new Set(['sans', 'sansserif', 'serif', 'mono', 'monospace']);
  async function wantedFonts(project, values) {
    if (!usesText(project.files)) return [];
    const have = new Set(extraFonts.map((f) => squash(f.family || '')));
    await ownFonts();
    for (const f of [...await fonts(), ...extraFonts]) { const base = f.path.split('/').pop().replace(/\.\w+$/, ''); have.add(squash(base)); have.add(squash(base.split('-')[0])); }
    const want = new Map(), params = new Map(project.params.map((p) => [p.name, p]));
    const note = (text, name) => {
      const family = String(text).split(/[:,]/)[0].trim(), key = squash(family);
      if (family.length > 60 || !/\p{L}/u.test(family) || GENERIC.has(key) || (key && have.has(key))) return;
      const sure = /:\s*style\s*=/i.test(text) || (/font/i.test(name) && !/style|weight|size|colou?r/i.test(name));
      const id = family.toLowerCase(), old = want.get(id);
      want.set(id, { family, sure: sure || !!(old && old.sure) });
    };
    for (const f of project.files) {
      if (!/\.scad$/i.test(f.path)) continue;
      const text = (typeof f.data === 'string' ? f.data : new TextDecoder().decode(f.data)).replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : ' '));
      for (const m of text.matchAll(/(?:([\w$]+)\s*=\s*)?"((?:[^"\\]|\\.)*)"/g)) {
        if (f.path === project.main && m[1] && params.has(m[1])) continue; // an option: its chosen value counts, below
        note(m[2], m[1] || '');
      }
    }
    for (const p of project.params) { const v = values[p.name]; if (typeof v === 'string') note(v, p.name); }
    return [...want.values()];
  }
  function addFont(name, data, family) { extraFonts.push({ path: '/fonts/user-' + extraFonts.length + '-' + name.replace(/[^\w.-]/g, '_'), data: new Uint8Array(data), family }); }

  // which libraries a model's files ask for
  function wantedLibs(files) {
    const want = new Set();
    for (const f of files) {
      if (!/\.scad$/i.test(f.path)) continue;
      const text = typeof f.data === 'string' ? f.data : new TextDecoder().decode(f.data);
      text.replace(/(?:include|use)\s*<([^>]+)>/g, (m, p) => {
        const first = p.split('/')[0];
        const hit = LIBS.find((l) => l.toLowerCase() === first.toLowerCase() || (ROOT_LIBS[l] && l.toLowerCase() === p.toLowerCase()));
        if (hit && !files.some((x) => x.path.toLowerCase().endsWith('/' + p.toLowerCase()))) want.add(hit);
        return m;
      });
    }
    return want;
  }
  const usesText = (files) => files.some((f) => /\.scad$/i.test(f.path) && /\btext\s*\(/.test(typeof f.data === 'string' ? f.data : new TextDecoder().decode(f.data)));

  // Run OpenSCAD with everything the model needs; if it asks for a library we didn't expect, add it and try again.
  async function run(project, args, outputs) {
    const libs = wantedLibs(project.files);
    let extra = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      extra = [];
      if (usesText(project.files) || libs.size) { extra.push(...await fonts()); await ownFonts(); extra.push(...extraFonts); }
      for (const l of libs) extra.push(...await lib(l));
      const r = await call({ files: [...extra, ...project.files], args, outputs });
      if (!r.ok) throw new Error(r.message);
      const missing = [];
      for (const line of r.log) {
        const m = /Can't open (?:include|library) file '([^']+)'|Can't open library '([^']+)'/.exec(line);
        if (m) { const p = (m[1] || m[2]).replace(/^\/?(libraries\/)?/, ''); const first = p.split('/')[0]; const hit = LIBS.find((l) => l.toLowerCase() === first.toLowerCase() || l.toLowerCase() === p.toLowerCase()); if (hit && !libs.has(hit)) missing.push(hit); }
      }
      if (!missing.length) return r;
      missing.forEach((m) => libs.add(m));
    }
    throw new Error('it needs a library Plate Builder doesn’t have');
  }

  // ---------- opening a model ----------
  // A .scad file, or a zip with one (plus anything it uses: other .scad files, images, STLs).
  async function open(name, data) {
    let files = [];
    const bytes = new Uint8Array(data);
    if (/\.zip$/i.test(name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      const z = await JSZip.loadAsync(data);
      for (const e of Object.values(z.files)) if (!e.dir && !/(^|\/)(__MACOSX|\.)/.test(e.name)) files.push({ path: '/work/' + e.name, data: await e.async('uint8array') });
    } else files.push({ path: '/work/' + name.replace(/[\\/]/g, '_'), data: bytes });
    const mains = files.filter((f) => /\.scad$/i.test(f.path)).sort((a, b) => a.path.split('/').length - b.path.split('/').length || b.data.length - a.data.length);
    if (!mains.length) throw new Error('no .scad file in it');
    // prefer the one with customiser options
    const withOptions = mains.find((f) => /\/\*\s*\[[^\]]+\]\s*\*\//.test(new TextDecoder().decode(f.data)));
    const project = { name: name.replace(/\.(scad|zip)$/i, ''), files, mains: mains.map((f) => f.path), main: (withOptions || mains[0]).path };
    await readOptions(project);
    return project;
  }
  async function readOptions(project) {
    const r = await run(project, [project.main, '-o', '/out.param'], ['/out.param']);
    const raw = r.res['/out.param'];
    let params = [];
    if (raw) { try { params = JSON.parse(new TextDecoder().decode(raw)).parameters || []; } catch (e) {} }
    project.params = params;
    project.values = Object.fromEntries(params.map((p) => [p.name, p.initial]));
    project.log = r.log;
    return project;
  }

  // OpenSCAD's -D name=value, from a value of the option's type
  function define(p, v) {
    if (Array.isArray(p.initial)) {
      const arr = Array.isArray(v) ? v : String(v).replace(/^\[|\]$/g, '').split(',').map((x) => +x.trim()).filter((x) => !isNaN(x));
      return `${p.name}=[${arr.join(',')}]`;
    }
    if (p.type === 'boolean') return `${p.name}=${v === true || v === 'true' ? 'true' : 'false'}`;
    if (p.type === 'number') return `${p.name}=${isFinite(+v) ? +v : +p.initial}`;
    return `${p.name}=${JSON.stringify(String(v))}`;
  }

  // ---------- building ----------
  // OFF output keeps OpenSCAD's colours on every face.
  function parseOff(buf) {
    const text = typeof buf === 'string' ? buf : new TextDecoder().decode(buf);
    const tok = text.split(/\s+/).filter((t) => t && !t.startsWith('#'));
    let i = 0; if (/^C?OFF$/.test(tok[0])) i++;
    const nv = +tok[i++], nf = +tok[i++]; i++;
    const verts = new Float64Array(nv * 3);
    for (let k = 0; k < nv * 3; k++) verts[k] = +tok[i++];
    const faces = [];
    // a face line is "n v1..vn [r g b [a]]": colours are only there if the line is longer
    const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    let li = 0; if (/^C?OFF\b/.test(lines[0])) { li = /^C?OFF\s+\d/.test(lines[0]) ? 1 : 2; } else li = 1;
    li += nv;
    for (let f = 0; f < nf; f++) {
      const parts = (lines[li + f] || '').split(/\s+/).map(Number);
      const n = parts[0], idx = parts.slice(1, 1 + n), c = parts.slice(1 + n);
      let col = null;
      if (c.length >= 3) { const sc = c.slice(0, 3).some((x) => x > 1) ? 1 : 255; col = '#' + c.slice(0, 3).map((x) => Math.round(x * sc).toString(16).padStart(2, '0')).join('').toUpperCase(); }
      faces.push({ idx, col });
    }
    return { verts, faces };
  }
  // Colours → parts (if each colour is a closed solid of its own) or one part with painted faces.
  function toParts(off, name) {
    const DEFAULT = '#F9D72C'; // OpenSCAD's own default colour
    const groups = new Map();
    for (const f of off.faces) { const c = f.col || DEFAULT; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(f); }
    const V = off.verts, area = (f) => { let a = 0; for (let k = 1; k + 1 < f.idx.length; k++) { const [i, j, l] = [f.idx[0] * 3, f.idx[k] * 3, f.idx[k + 1] * 3]; const ux = V[j] - V[i], uy = V[j + 1] - V[i + 1], uz = V[j + 2] - V[i + 2], vx = V[l] - V[i], vy = V[l + 1] - V[i + 1], vz = V[l + 2] - V[i + 2]; a += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2; } return a; };
    const areaOf = new Map([...groups].map(([c, fs]) => [c, fs.reduce((t, f) => t + area(f), 0)]));
    // the colour covering most of the surface comes first: it's the main filament
    const cols = [...groups.keys()].sort((a, b) => areaOf.get(b) - areaOf.get(a));
    const tri = (faces) => { const t = []; for (const f of faces) for (let k = 1; k + 1 < f.idx.length; k++) t.push(f.idx[0], f.idx[k], f.idx[k + 1]); return t; };
    const closed = (t) => { const e = new Map(); for (let i = 0; i < t.length; i += 3) for (let j = 0; j < 3; j++) { const a = t[i + j], b = t[i + (j + 1) % 3], k = a + ',' + b; e.set(k, (e.get(k) || 0) + 1); } for (const [k, c] of e) { const [a, b] = k.split(','); if (c !== 1 || e.get(b + ',' + a) !== 1) return false; } return true; };
    const compact = (t) => { const map = new Map(), v = [], out = []; for (const i of t) { if (!map.has(i)) { map.set(i, v.length / 3); v.push(off.verts[i * 3], off.verts[i * 3 + 1], off.verts[i * 3 + 2]); } out.push(map.get(i)); } return { verts: v, tris: out }; };
    if (cols.length > 1) {
      const meshes = cols.map((c) => tri(groups.get(c)));
      if (meshes.every(closed)) return { filaments: cols, parts: meshes.map((t, i) => Object.assign(compact(t), { name: `${name} (${cols[i]})`, ext: i + 1 })) };
    }
    // one solid, colours painted on
    const all = [], paint = [];
    cols.forEach((c, ci) => { for (const f of groups.get(c)) for (let k = 1; k + 1 < f.idx.length; k++) { all.push(f.idx[0], f.idx[k], f.idx[k + 1]); paint.push(ci === 0 ? 0 : ci + 1); } });
    const m = compact(all);
    return { filaments: cols, parts: [Object.assign(m, { name, ext: 1, paint: cols.length > 1 ? Uint8Array.from(paint) : null })] };
  }
  // Build with these values; returns { data: 3MF ArrayBuffer, log, warnings }
  async function build(project, values, title) {
    const defs = project.params.flatMap((p) => (values[p.name] === undefined ? [] : ['-D', define(p, values[p.name])]));
    const r = await run(project, [project.main, '--backend=manifold', '--enable=lazy-union', ...defs, '-o', '/out.off'], ['/out.off']);
    const warnings = r.log.filter((l) => /WARNING|ERROR/.test(l) && !/localization|Fontconfig/.test(l)).map((l) => l.replace(/ in file \/work\//, ' in ').replace(/^(WARNING|ERROR): /, ''));
    const raw = r.res['/out.off'];
    if (!raw || !raw.length) throw Object.assign(new Error(warnings.find((w) => /error/i.test(w)) || warnings[0] || 'OpenSCAD made nothing'), { log: r.log });
    const off = parseOff(raw);
    if (!off.faces.length) throw Object.assign(new Error('the model came out empty with these options'), { log: r.log });
    const { parts, filaments } = toParts(off, title);
    const data = await FF.projectFromMeshes({ title, filaments, parts });
    return { data, log: r.log, warnings };
  }

  return { open, readOptions, build, define, parseOff, toParts, addFont, wantedFonts, LIBS };
})();
if (typeof module !== 'undefined') module.exports = SCAD;
