/* Flashforge Plate Builder — zip writer for finished plates (no DOM). Needs pako (deflate).
   Every copy of a model carries its own mesh, and a detailed mesh is tens of MB of text. So files are written in
   pieces: a piece is compressed once, on its own, and its compressed bytes are used again wherever it repeats. */
const ZIPOUT = (() => {
  const deflater = () => (typeof pako !== 'undefined' ? pako : require('../web/vendor/pako/pako_deflate.min.js'));
  const TABLE = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  function crc32(crc, u8) { crc = ~crc; for (let i = 0; i < u8.length; i++) crc = TABLE[(crc ^ u8[i]) & 255] ^ (crc >>> 8); return ~crc >>> 0; }
  // The checksum of two joined pieces from the checksum of each (zlib's crc32_combine).
  const times = (m, v) => { let s = 0; for (let i = 0; v; v >>>= 1, i++) if (v & 1) s ^= m[i]; return s >>> 0; };
  const square = (m) => m.map((v) => times(m, v));
  function joinCrc(a, b, lenB) {
    let m = [0xedb88320]; for (let i = 0; i < 31; i++) m.push((1 << i) >>> 0); // one zero bit
    m = square(square(square(m))); // one zero byte
    for (let n = lenB; n > 0; n = Math.floor(n / 2)) { if (n % 2) a = times(m, a); m = square(m); }
    return (a ^ b) >>> 0;
  }
  // lets the page draw and answer in between (a timer would crawl while the window is minimised)
  const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

  // Compresses a text so its bytes can sit anywhere in a deflate stream: it ends on a whole byte and isn't the end.
  async function piece(text) {
    const { Deflate } = deflater(), d = new Deflate({ raw: true, level: 6 }), enc = new TextEncoder(), data = [], STEP = 1 << 20;
    let size = 0, packed = 0, crc = 0, last = Date.now();
    d.onData = (c) => { data.push(c); packed += c.length; };
    for (let i = 0; i < text.length || !i;) {
      let end = Math.min(text.length, i + STEP);
      if (end < text.length && (text.charCodeAt(end - 1) & 0xfc00) === 0xd800) end--; // don't cut an emoji in half
      const u8 = enc.encode(text.slice(i, end)); size += u8.length; crc = crc32(crc, u8);
      d.push(u8, end >= text.length ? 2 : 0); // 2: sync flush
      if (d.err) throw new Error('couldn’t compress the plate');
      if (end >= text.length) break;
      i = end;
      if (Date.now() - last > 40) { await breathe(); last = Date.now(); }
    }
    return { data, size, packed, crc };
  }

  // files: [{ name, pieces: [text or finished piece] }] → the zip as a list of byte arrays
  const LIMIT = 0xfffffffe;
  async function write(files) {
    const out = [], dir = [], enc = new TextEncoder(), now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = (Math.max(0, now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    let at = 0; const put = (u8) => { out.push(u8); at += u8.length; };
    for (const f of files) {
      const name = enc.encode(f.name), data = []; let crc = 0, size = 0, packed = 2;
      for (const x of f.pieces) {
        const p = typeof x === 'string' ? await piece(x) : x;
        crc = joinCrc(crc, p.crc, p.size); size += p.size; packed += p.packed; for (const c of p.data) data.push(c);
      }
      if (size > LIMIT || at + packed > LIMIT) throw new Error('this plate is too big for one file. Use fewer copies, or split it into two plates');
      const head = (sig, extra) => { // the fields the two kinds of header share
        const h = new DataView(new ArrayBuffer(extra)), o = extra === 46 ? 6 : 4; h.setUint32(0, sig, true); if (extra === 46) h.setUint16(4, 20, true);
        h.setUint16(o, 20, true); h.setUint16(o + 2, 0x800, true); h.setUint16(o + 4, 8, true); h.setUint16(o + 6, time, true); h.setUint16(o + 8, date, true);
        h.setUint32(o + 10, crc, true); h.setUint32(o + 14, packed, true); h.setUint32(o + 18, size, true); h.setUint16(o + 22, name.length, true); return h;
      };
      const c = head(0x02014b50, 46); c.setUint32(42, at, true); dir.push(new Uint8Array(c.buffer), name);
      put(new Uint8Array(head(0x04034b50, 30).buffer)); put(name); for (const d of data) put(d); put(new Uint8Array([3, 0])); // 3, 0: an empty last block
    }
    const start = at; for (const d of dir) put(d);
    const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, at - start, true); e.setUint32(16, start, true);
    put(new Uint8Array(e.buffer)); return out;
  }
  return { piece, write, crc32, joinCrc };
})();
if (typeof module !== 'undefined') module.exports = ZIPOUT;
