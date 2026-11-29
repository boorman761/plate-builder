// Runs OpenSCAD (WebAssembly, from openscad-playground, GPL-2.0-or-later) off the main thread.
// Each request gets a fresh OpenSCAD with its own files: { files: [{ path, data }], args, outputs }.
import OpenSCAD from './openscad/openscad.js';

let wasm = null;
async function getWasm() {
  if (wasm) return wasm;
  const url = new URL('./openscad/openscad.wasm', import.meta.url);
  try { wasm = await WebAssembly.compileStreaming(fetch(url)); }
  catch (e) { wasm = await WebAssembly.compile(await (await fetch(url)).arrayBuffer()); }
  return wasm;
}

self.onmessage = async (ev) => {
  const { id, files, args, outputs } = ev.data;
  const log = [];
  try {
    const mod = await getWasm();
    const inst = await OpenSCAD({
      noInitialRun: true,
      print: (t) => log.push(t), printErr: (t) => log.push(t),
      instantiateWasm: (imports, done) => { WebAssembly.instantiate(mod, imports).then((i) => done(i)); return {}; },
      preRun: [(m) => { m.ENV.OPENSCADPATH = '/libraries'; }],
    });
    for (const f of files) {
      const dir = f.path.split('/').slice(0, -1).join('/');
      if (dir) inst.FS.mkdirTree(dir);
      inst.FS.writeFile(f.path, f.data);
    }
    let code = 0;
    try { code = inst.callMain(args); } catch (e) { code = typeof e.status === 'number' ? e.status : -1; if (typeof e.status !== 'number') log.push(String(e && e.message || e)); }
    const res = {}, transfer = [];
    for (const o of outputs || []) { try { const b = inst.FS.readFile(o); res[o] = b; transfer.push(b.buffer); } catch (e) { /* not made */ } }
    self.postMessage({ id, ok: true, code, log, res }, transfer);
  } catch (e) {
    self.postMessage({ id, ok: false, message: String(e && e.message || e), log });
  }
};
