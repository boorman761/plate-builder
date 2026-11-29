// Runs before the shared add-on code (plate-builder.user.js) on model sites, in Chrome or Edge.
// It gives that code a downloader that isn't blocked by other sites (through background.js), and sends
// finished files to the Plate Builder app on this PC instead of to the web app.
(() => {
  const toB64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
  const ask = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(r || { ok: false, message: chrome.runtime.lastError ? chrome.runtime.lastError.message : 'no answer' })));

  // the add-on's "second way" of downloading: done by the extension, which other sites don't block
  self.GM = {
    xmlHttpRequest(o) {
      ask({ type: 'fetch', url: o.url }).then((r) => {
        if (!r.ok) return o.onerror && o.onerror(r);
        o.onload({ status: r.status, response: fromB64(r.b64) });
      });
    },
  };

  self.pbSendToApp = async (files, ui) => {
    ui.toast('Sending to Plate Builder…');
    const ping = await ask({ type: 'ping' });
    if (!ping.ok) {
      const s = ui.sheet('Plate Builder isn’t open', 'Open the Plate Builder app on this PC, then tap Send to Plate Builder again.');
      if (files.length === 1) s.add('Save the file instead', 'go', () => ui.saveInstead(files[0]));
      s.add('Close', 'cancel', () => {});
      return;
    }
    for (const f of files) {
      const r = await ask({ type: 'send', name: f.name, b64: toB64(f.data) });
      if (!r.ok) return ui.toast('Couldn’t send ' + f.name + ': ' + (r.message || 'unknown error'), 'err');
    }
    ui.toast(files.length > 1 ? `Added ${files.length} files to Plate Builder ✓` : 'Added to Plate Builder ✓', 'ok');
  };
})();
