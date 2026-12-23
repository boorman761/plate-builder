// Runs alongside Plate Builder in the desktop app. It uses the same code as the Safari add-on's
// Plate Builder part (addon/src/bridge.js), but reaches the printer through the app instead of the add-on.
const { ipcRenderer, webFrame, contextBridge } = require('electron');
// Windows' share panel isn't useful here: built files are saved to Documents\Plate Builder instead.
webFrame.executeJavaScript('try { delete Navigator.prototype.share; delete Navigator.prototype.canShare; } catch (e) {}');
const JSZip = require('jszip');
const printerBridge = require(ipcRenderer.sendSync('pb-bridge-path'));

// The add-on's request function, done by the desktop app.
const GM = {
  xmlHttpRequest(o) {
    ipcRenderer.invoke('pb-http', { method: o.method, url: o.url, headers: o.headers, data: o.data, timeout: o.timeout }).then((r) => {
      if (r.error) return r.timeout ? (o.ontimeout && o.ontimeout()) : (o.onerror && o.onerror(r));
      o.onload(r);
    });
  },
};
// fonts installed on this computer, for personalised names in the designer's original font
contextBridge.exposeInMainWorld('pbUserPresets', () => ipcRenderer.invoke('pb-user-presets'));
contextBridge.exposeInMainWorld('pbDesktopFontList', () => ipcRenderer.invoke('pb-font-list'));
contextBridge.exposeInMainWorld('pbDesktopFontFaces', (family) => ipcRenderer.invoke('pb-font-faces', String(family || '')));
contextBridge.exposeInMainWorld('pbDesktopFont', (family) => ipcRenderer.invoke('pb-font', String(family || '')));
const toArrayBuffer = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

ipcRenderer.on('pb-status', (e, text, kind) => {
  const el = document.getElementById('status'); if (el) { el.textContent = text; el.className = 'status' + (kind ? ' ' + kind : ''); }
});
window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.dataset.pbDesktop = '1';
  // on the computer, Build 3MF saves the file and opens it in Flash Studio, or Bambu Studio for a Bambu plate
  const go = document.getElementById('go'), model = document.getElementById('model');
  const target = () => (model && model.value === '__keep' ? 'bambu' : 'flash');
  const label = () => { if (go) go.textContent = target() === 'bambu' ? 'Open in Bambu Studio' : 'Open in Flash Studio'; ipcRenderer.send('pb-target', target()); };
  if (model) model.addEventListener('change', label);
  if (go) go.addEventListener('click', (ev) => { if (!ev.pbOrca) ipcRenderer.send('pb-target', target()); }, true);
  label();
  // a second button: the same plate, opened in OrcaSlicer
  if (go && !document.getElementById('goOrca')) {
    const orca = go.cloneNode(false); orca.id = 'goOrca'; orca.type = 'button'; orca.textContent = 'Open in OrcaSlicer'; orca.className = 'btn second';
    go.insertAdjacentElement('afterend', orca);
    orca.addEventListener('click', () => { ipcRenderer.send('pb-target', 'orca'); const ev = new MouseEvent('click', { bubbles: true, cancelable: true }); ev.pbOrca = true; go.dispatchEvent(ev); });
    new MutationObserver(() => { orca.disabled = go.disabled; }).observe(go, { attributes: true, attributeFilter: ['disabled'] });
    orca.disabled = go.disabled;
  }
  // no website hands files over by message here: they come from the app (Downloads folder, Find models window)
  const bridge = printerBridge(/^$/, GM, JSZip);
  ipcRenderer.on('pb-incoming', (e, files) => {
    bridge.injectFiles(files.map((f) => ({ name: f.name, data: toArrayBuffer(f.data) })));
  });
});
