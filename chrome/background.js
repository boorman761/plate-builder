// Talks to the Plate Builder app on this PC (it listens on 127.0.0.1:47811), and downloads files for the
// content script when a site's file server won't let the page do it.
const APP = 'http://127.0.0.1:47811';
const toB64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    try {
      if (msg.type === 'ping') {
        const r = await fetch(APP + '/ping', { signal: AbortSignal.timeout(2500) });
        return reply({ ok: r.ok, ...(await r.json()) });
      }
      if (msg.type === 'send') {
        const r = await fetch(APP + '/add?name=' + encodeURIComponent(msg.name), { method: 'POST', body: fromB64(msg.b64) });
        const j = await r.json().catch(() => ({}));
        return reply({ ok: r.ok && j.ok, message: j.message || ('HTTP ' + r.status) });
      }
      if (msg.type === 'fetch') {
        if (!/^https:\/\//.test(msg.url)) return reply({ ok: false, message: 'only https downloads' });
        const r = await fetch(msg.url, { signal: AbortSignal.timeout(120000) });
        if (!r.ok) return reply({ ok: false, status: r.status, message: 'HTTP ' + r.status });
        return reply({ ok: true, status: r.status, b64: toB64(await r.arrayBuffer()) });
      }
      reply({ ok: false, message: 'unknown request' });
    } catch (e) {
      reply({ ok: false, message: String(e && e.message || e) });
    }
  })();
  return true; // answering later
});

// clicking the toolbar icon opens the Plate Builder app's web page if the app isn't running
chrome.action.onClicked.addListener(async () => {
  try { const r = await fetch(APP + '/ping', { signal: AbortSignal.timeout(2000) }); if (r.ok) { await fetch(APP + '/show', { method: 'POST' }); return; } } catch (e) {}
  chrome.tabs.create({ url: 'https://magnificent-salamander-d85b41.netlify.app/' });
});
