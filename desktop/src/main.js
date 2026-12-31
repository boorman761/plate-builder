// Plate Builder for Windows: the same app as the phone version, plus what a computer can do.
//  - Watches your Downloads folder and puts new 3MF, STL, OBJ and zip files on the plate.
//  - A built-in browser for the model sites: downloads from it go straight onto the plate.
//  - Built plates are saved to Documents\Plate Builder and opened in Flash Studio (or Bambu Studio for Bambu plates).
const { app, BrowserWindow, protocol, ipcMain, session, shell, Menu, dialog } = require('electron');
const { spawn, execFile } = require('child_process');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const crypto = require('crypto');

const DEV = !app.isPackaged;
const WEB = DEV ? path.join(__dirname, '..', '..', 'dist', 'web') : path.join(process.resourcesPath, 'web');
const BRIDGE = DEV ? path.join(__dirname, '..', '..', 'addon', 'src', 'bridge.js') : path.join(process.resourcesPath, 'bridge.js');
const MODEL = /\.(3mf|stl|obj|scad|zip)$/i;
const SITES = [
  ['MakerWorld', 'https://makerworld.com/'],
  ['Printables', 'https://www.printables.com/'],
  ['Thingiverse', 'https://www.thingiverse.com/'],
  ['Creality Cloud', 'https://www.crealitycloud.com/'],
  ['makeronline', 'https://www.makeronline.com/'],
  ['Snapmaker Space', 'https://space.snapmaker.com/'],
  ['MyMiniFactory', 'https://www.myminifactory.com/'],
  ['Thangs', 'https://thangs.com/'],
  ['Creative Fabrica', 'https://www.creativefabrica.com/3d-models/'],
  ['VoxelShare (Flashforge)', 'https://www.voxelshare.com/en/home'],
  ['yeggi (search every site)', 'https://m.yeggi.com/'],
  ['PrintPal (AI from a photo)', 'https://printpal.io/3dgenerator'],
];

// ---------- settings ----------
const SETTINGS = path.join(app.getPath('userData'), 'settings.json');
let settings = { watchDownloads: true, sitesInBrowser: true, openInFlashStudio: true, flashStudio: '', bambuStudio: '' };
try { settings = Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS, 'utf8'))); } catch (e) { /* first run */ }
const saveSettings = () => { try { fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, 2)); } catch (e) {} };
const OUT_DIR = path.join(app.getPath('documents'), 'Plate Builder');

// ---------- serving the app ----------
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.txt': 'text/plain' };
function serveApp() {
  protocol.handle('app', (req) => {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (!p || p === '/') p = '/index.html';
    const file = path.join(WEB, path.normalize(p));
    if (!file.startsWith(WEB) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
    return new Response(fs.readFileSync(file), { headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' } });
  });
}

// ---------- windows ----------
let main = null, browse = null, quitting = false;
app.on('before-quit', () => { quitting = true; });
function createMain() {
  main = new BrowserWindow({
    width: 1280, height: 900, minWidth: 420, title: 'Plate Builder', backgroundColor: '#E9EBEE',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, nodeIntegration: false },
  });
  main.loadURL('app://plate-builder/index.html');
  // links in the app open in your normal browser (Chrome, with the Send to Plate Builder button);
  // with "Open model sites in your browser" off, model sites open in the built-in Find models window instead
  main.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) (!settings.sitesInBrowser && SITES.some(([, s]) => new URL(s).hostname.replace(/^www\./, '') === new URL(url).hostname.replace(/^www\./, '')) ? openBrowse(url) : shell.openExternal(url));
    return { action: 'deny' };
  });
  // the page keeps the plate for next time: let it finish before the window goes (2 seconds at most)
  let saved = false;
  main.on('close', (e) => {
    if (saved) return;
    e.preventDefault();
    const win = main, wasQuitting = quitting;
    Promise.race([
      win.webContents.executeJavaScript('window.pbSavePlate && window.pbSavePlate().then(() => true)').catch(() => {}),
      new Promise((r) => setTimeout(r, 2000)),
    ]).then(() => { saved = true; if (wasQuitting) app.quit(); else if (!win.isDestroyed()) win.close(); });
  });
  main.on('closed', () => { main = null; });
}

// The model sites, in their own window with its own saved logins. Model downloads go to the plate.
function openBrowse(url) {
  if (browse && !browse.isDestroyed()) { browse.loadURL(url); browse.show(); browse.focus(); return; }
  browse = new BrowserWindow({ width: 1200, height: 900, title: 'Find models', webPreferences: { partition: 'persist:sites', contextIsolation: true, sandbox: true } });
  browse.loadURL(url);
  browse.on('page-title-updated', (e, t) => { e.preventDefault(); browse.setTitle('Find models – ' + t); });
  browse.on('closed', () => { browse = null; });
}
function setUpSitesSession() {
  const ses = session.fromPartition('persist:sites');
  // look like normal Chrome, so sites (and Cloudflare) treat it like a browser
  ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|plate-builder-desktop|Plate Builder)\/\S+/gi, ''));
  ses.on('will-download', (event, item) => {
    const name = item.getFilename();
    if (!MODEL.test(name)) return; // anything else: the normal save dialog
    const dir = path.join(os.tmpdir(), 'plate-builder'); fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, Date.now() + '-' + name);
    item.setSavePath(tmp);
    item.once('done', (e, state) => {
      if (state !== 'completed') return;
      sendFiles([{ name, data: fs.readFileSync(tmp) }], 'from ' + (browse ? new URL(browse.webContents.getURL()).hostname.replace(/^www\./, '') : 'the web'));
      fs.unlink(tmp, () => {});
    });
  });
}
function sendFiles(files, from) {
  if (!main) createMain();
  const go = () => { main.webContents.send('pb-incoming', files, from); if (main.isMinimized()) main.restore(); main.show(); main.focus(); };
  if (main.webContents.isLoading()) main.webContents.once('did-finish-load', () => setTimeout(go, 500)); else go();
}

// Built files go to Documents\Plate Builder; a built plate (.3mf) opens in Flash Studio.
function setUpAppSession() {
  session.defaultSession.on('will-download', (event, item) => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const base = item.getFilename();
    let file = path.join(OUT_DIR, base), n = 1;
    while (fs.existsSync(file)) file = path.join(OUT_DIR, base.replace(/(\.[^.]+(\.txt|\.zip)?)$/, ` (${n++})$1`));
    item.setSavePath(file);
    item.once('done', (e, state) => {
      if (state !== 'completed' || !main) return;
      if (/\.3mf$/i.test(file) && settings.openInFlashStudio) return openInSlicer(file, target);
      status(`Saved ${path.basename(file)} in Documents\\Plate Builder.`, 'ok');
      shell.showItemInFolder(file);
    });
  });
}
const status = (text, kind) => main && main.webContents.send('pb-status', text, kind);

// ---------- the slicer apps ----------
// A plate is opened in Flash Studio, or in Bambu Studio when the printer is "Bambu (keep original settings)".
const SLICERS = {
  flash: { name: 'Flash Studio', key: 'flashStudio', env: 'PB_FLASH_STUDIO', exe: /^(flash[ _-]?studio|orca[ _-]?flashforge)[^\\/]*\.exe$/i, dir: /flash|orca/i },
  bambu: { name: 'Bambu Studio', key: 'bambuStudio', env: 'PB_BAMBU_STUDIO', exe: /^bambu[ _-]?studio[^\\/]*\.exe$/i, dir: /bambu/i },
  orca: { name: 'OrcaSlicer', key: 'orcaSlicer', env: 'PB_ORCA_SLICER', exe: /^orca[ _-]?slicer\.exe$/i, dir: /orca/i },
};
let target = 'flash'; // which one the page last asked for
ipcMain.on('pb-target', (e, t) => { if (SLICERS[t]) target = t; });
// Looks in the usual install folders.
function findSlicer(id) {
  const S = SLICERS[id];
  if (process.env.PB_TEST && process.env[S.env]) return process.env[S.env];
  if (settings[S.key] && fs.existsSync(settings[S.key])) return settings[S.key];
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean);
  const walk = (dir, depth) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
    for (const d of list) if (d.isFile() && S.exe.test(d.name) && !/unins/i.test(d.name)) return path.join(dir, d.name);
    if (depth >= 3) return null;
    for (const d of list) if (d.isDirectory() && (depth > 0 || S.dir.test(d.name))) { const f = walk(path.join(dir, d.name), depth + 1); if (f) return f; }
    return null;
  };
  for (const r of roots) { const f = walk(r, 0); if (f) { settings[S.key] = f; saveSettings(); return f; } }
  return null;
}
async function chooseSlicer(id) {
  const S = SLICERS[id];
  const r = await dialog.showOpenDialog(main, { title: 'Where is ' + S.name + '?', properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }], defaultPath: process.env.ProgramFiles });
  if (r.canceled || !r.filePaths[0]) return null;
  settings[S.key] = r.filePaths[0]; saveSettings(); return settings[S.key];
}
// Microsoft Store copies live in the locked C:\Program Files\WindowsApps folder, which can't be browsed or picked.
// Windows lists them with Get-AppxPackage; the app's own folder (InstallLocation) and its AppxManifest.xml can be read.
function storeApps() {
  if (process.env.PB_TEST && process.env.PB_STORE_APPS) { try { const j = JSON.parse(fs.readFileSync(process.env.PB_STORE_APPS, 'utf8')); return Promise.resolve(Array.isArray(j) ? j : [j]); } catch (e) { return Promise.resolve([]); } }
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((res) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "Get-AppxPackage | Where-Object { $_.Name -match 'orca|bambu|flash' } | Select-Object Name,InstallLocation,PackageFamilyName | ConvertTo-Json -Compress"],
    { windowsHide: true, timeout: 15000 }, (err, out) => {
      if (err || !String(out).trim()) return res([]);
      try { const j = JSON.parse(out); res(Array.isArray(j) ? j : [j]); } catch (e) { res([]); }
    });
  });
}
async function findStoreSlicer(id) {
  const S = SLICERS[id];
  // 1. an "app execution alias" (LocalAppData\Microsoft\WindowsApps\orca-slicer.exe) starts a Store app like a normal program
  const alias = process.env.PB_TEST ? process.env.PB_WINALIAS : process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps');
  if (alias) { try { const n = fs.readdirSync(alias).find((f) => S.exe.test(f)); if (n) return { exe: path.join(alias, n) }; } catch (e) { /* none */ } }
  // 2. the package itself
  for (const p of await storeApps()) {
    if (!p || !p.InstallLocation || !S.dir.test(p.Name || '')) continue;
    if ((id === 'flash') !== /flash/i.test(p.Name)) continue; // plain OrcaSlicer isn't Flash Studio, and the other way round
    let appId = null, exe = null;
    try {
      const m = fs.readFileSync(path.join(p.InstallLocation, 'AppxManifest.xml'), 'utf8');
      const a = [...m.matchAll(/<Application\b[^>]*>/g)].map((t) => t[0]).find((t) => /Executable="[^"]+"/.test(t));
      if (a) { appId = (a.match(/Id="([^"]+)"/) || [])[1]; exe = path.join(p.InstallLocation, a.match(/Executable="([^"]+)"/)[1]); }
    } catch (e) { /* no manifest: look for the program */ }
    if (!exe || !fs.existsSync(exe)) {
      const walk = (dir, depth) => { let l; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
        for (const d of l) if (d.isFile() && S.exe.test(d.name)) return path.join(dir, d.name);
        if (depth < 2) for (const d of l) if (d.isDirectory()) { const f = walk(path.join(dir, d.name), depth + 1); if (f) return f; }
        return null; };
      exe = walk(p.InstallLocation, 0);
    }
    return { exe, aumid: p.PackageFamilyName && appId ? p.PackageFamilyName + '!' + appId : null };
  }
  return null;
}
// Starts a program with the file; resolves false if Windows refuses to start it.
function launch(exe, args) {
  return new Promise((res) => {
    try {
      const c = spawn(exe, args, { detached: true, stdio: 'ignore' });
      c.once('error', () => res(false)); c.once('spawn', () => { c.unref(); res(true); });
    } catch (e) { res(false); }
  });
}
async function openInSlicer(file, id) {
  const S = SLICERS[id], exe = findSlicer(id);
  const opened = () => status(`Opened ${path.basename(file)} in ${S.name}. It's also saved in Documents\\Plate Builder.`, 'ok');
  if (exe && await launch(exe, [file])) return opened();
  let store = null; try { store = await findStoreSlicer(id); } catch (e) { console.error('Store app lookup failed', e); }
  if (store && store.exe && await launch(store.exe, [file])) return opened();
  if (store && store.aumid) {
    // last resort for a Store copy: start the app, show the file to drag in
    spawn('explorer.exe', ['shell:AppsFolder\\' + store.aumid], { detached: true, stdio: 'ignore' }).unref();
    shell.showItemInFolder(file);
    return status(`Started ${S.name}. Drag ${path.basename(file)} from the folder that just opened into it.`, 'ok');
  }
  const r = await dialog.showMessageBox(main, {
    type: 'question', title: S.name + ' not found', message: 'Saved ' + path.basename(file) + ', but I couldn’t find ' + S.name + '.',
    detail: 'Show me where it is once and I’ll remember. Or open the file with whatever Windows uses for 3MF files.',
    buttons: ['Choose ' + S.name + '…', 'Open with Windows', 'Show in folder'], defaultId: 0, cancelId: 2,
  });
  if (r.response === 0) { if (await chooseSlicer(id)) return openInSlicer(file, id); }
  else if (r.response === 1) shell.openPath(file);
  else shell.showItemInFolder(file);
}

// ---------- the Downloads folder ----------
let watcher = null;
const seen = new Map();
const startedAt = Date.now();
// A file saved in Downloads can also be added by Claude's connector. Both ways are remembered by content,
// so whichever comes second doesn't put the same model on the plate again.
const contentId = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const addedByClaude = new Map(); // content → when
const addedFromDownloads = new Set();
function watchDownloads(on) {
  if (watcher) { watcher.close(); watcher = null; }
  if (!on) return;
  const dir = app.getPath('downloads');
  try {
    watcher = fs.watch(dir, (evt, name) => {
      if (!name || !MODEL.test(name)) return;
      const file = path.join(dir, name);
      clearTimeout(seen.get(file + ':t'));
      seen.set(file + ':t', setTimeout(() => pickUp(file), 1500));
    });
  } catch (e) { console.error('Downloads watch failed', e); }
}
function pickUp(file) {
  let st; try { st = fs.statSync(file); } catch (e) { return; }
  if (!st.isFile() || st.mtimeMs < startedAt || !st.size) return;
  const key = file + '|' + st.size + '|' + st.mtimeMs;
  if (seen.get(file) === key) return;
  // wait until the browser has finished writing it
  setTimeout(() => {
    let st2; try { st2 = fs.statSync(file); } catch (e) { return; }
    if (st2.size !== st.size) return pickUp(file);
    if (seen.get(file) === key) return;
    seen.set(file, key);
    const data = fs.readFileSync(file), id = contentId(data);
    if (addedByClaude.get(id) >= st.mtimeMs) return; // added by Claude since it was saved; a later download still counts
    addedFromDownloads.add(id);
    sendFiles([{ name: path.basename(file), data }], 'from your Downloads folder');
  }, 800);
}

// ---------- talking to printers (for the add-on code running in the app) ----------
// Only Flashforge's network API on your own network: private addresses, port 8898.
function allowed(url) {
  try {
    const u = new URL(url);
    const local = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(u.hostname) || (process.env.PB_TEST && u.hostname === '127.0.0.1');
    return u.protocol === 'http:' && u.port === '8898' && local;
  } catch (e) { return false; }
}
ipcMain.handle('pb-http', async (e, o) => {
  if (!allowed(o.url)) return { error: 'not a printer address on your network' };
  try {
    const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers || {}, body: o.data, signal: AbortSignal.timeout(o.timeout || 15000) });
    return { status: r.status, responseText: await r.text() };
  } catch (err) {
    return { error: String(err && err.message || err), timeout: err && err.name === 'TimeoutError' };
  }
});
ipcMain.on('pb-bridge-path', (e) => { e.returnValue = BRIDGE; });


// ---------- updates ----------
// New versions are published as GitHub releases (see .github/workflows/desktop.yml). The app checks at
// start-up and every few hours, downloads in the background, and offers to restart when it's ready.
let updateChecking = false, manualCheck = false, downloaded = null;
// installs quietly (no installer windows) and opens Plate Builder again afterwards
function installNow() { status('Installing the update… Plate Builder will reopen in a moment.'); setTimeout(() => autoUpdater.quitAndInstall(true, true), 800); }
function setUpUpdates() {
  if (DEV) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (info) => status(`Downloading Plate Builder ${info.version}…`));
  autoUpdater.on('update-not-available', () => { if (manualCheck) dialog.showMessageBox(main, { type: 'info', title: 'Up to date', message: `You have the latest version (${app.getVersion()}).` }); manualCheck = false; });
  autoUpdater.on('error', (err) => { if (manualCheck) dialog.showMessageBox(main, { type: 'warning', title: 'Couldn’t check for updates', message: 'Couldn’t check for updates.', detail: String(err && err.message || err).slice(0, 300) }); manualCheck = false; });
  autoUpdater.on('update-downloaded', async (info) => {
    downloaded = info.version;
    // Help → Check for updates: install straight away, no questions
    if (manualCheck) { manualCheck = false; return installNow(); }
    const r = await dialog.showMessageBox(main, {
      type: 'info', title: 'Update ready', message: `Plate Builder ${info.version} is ready.`,
      detail: 'Restart now to use it, or it will be installed next time you close Plate Builder.',
      buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1,
    });
    if (r.response === 0) installNow();
  });
  const check = () => { autoUpdater.checkForUpdates().catch(() => {}); };
  setTimeout(check, 5000);
  setInterval(check, 4 * 60 * 60 * 1000);
}
function checkForUpdatesNow() {
  if (DEV) return dialog.showMessageBox(main, { type: 'info', message: 'Updates only work in the installed app.' });
  if (downloaded) return installNow(); // already downloaded in the background
  manualCheck = true; status('Checking for updates…'); autoUpdater.checkForUpdates().catch(() => {});
}


// ---------- fonts on this computer ----------
// Personalised names can use the font the designer used (Bambu Studio records its name), if it's installed here.
let fontIndex = null;
const fontFamilies = new Set();
const fontFaces = new Map(); // family → its regular, bold, italic and bold italic files
function systemFonts() {
  if (fontIndex) return fontIndex;
  fontIndex = new Map();
  const opentype = require('opentype.js');
  const dirs = process.platform === 'win32'
    ? [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')]
    : ['/usr/share/fonts', '/usr/local/share/fonts', path.join(os.homedir(), '.fonts'), '/Library/Fonts', path.join(os.homedir(), 'Library', 'Fonts')];
  const walk = (dir, depth) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const d of list) {
      const f = path.join(dir, d.name);
      if (d.isDirectory() && depth < 3) { walk(f, depth + 1); continue; }
      if (!/\.(ttf|otf)$/i.test(d.name)) continue;
      try {
        const buf = fs.readFileSync(f), font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { lowMemory: true });
        const names = ['fontFamily', 'preferredFamily', 'fullName'].map((k) => { try { return font.getEnglishName(k); } catch (e) { return ''; } }).filter(Boolean);
        const sub = (() => { try { return (font.getEnglishName('fontSubfamily') || '').toLowerCase(); } catch (e) { return ''; } })();
        const fam = names[1] || names[0]; if (fam && !/^(\.|@)/.test(fam)) fontFamilies.add(fam);
        const own = (names[0] || '').toLowerCase(), face = /^(regular|book|normal|roman)?$/.test(sub) ? 'regular' : sub.replace('oblique', 'italic');
        if (own && /^(regular|bold|italic|bold italic)$/.test(face)) { if (!fontFaces.has(own)) fontFaces.set(own, new Map()); if (!fontFaces.get(own).has(face)) fontFaces.get(own).set(face, f); }
        for (const n of names) { const k = n.toLowerCase(); const cur = fontIndex.get(k); const plain = (x) => /^(regular|book|normal|roman)$/.test(x); if (!cur || (plain(sub) && !plain(cur.sub))) fontIndex.set(k, { file: f, sub }); }
      } catch (e) { /* not a font we can read */ }
    }
  };
  dirs.filter(Boolean).forEach((d) => walk(d, 0));
  return fontIndex;
}
// ---------- your own slicer settings ----------
// Print and filament settings you've saved in OrcaSlicer or Flash Studio (AppData\Roaming\<app>\user\<id>\process|filament\*.json),
// so Plate Builder can build plates with them.
function readUserPresets() {
  const root = process.env.PB_TEST && process.env.PB_APPDATA || process.env.APPDATA || app.getPath('appData');
  const out = { sources: [] };
  let apps = []; try { apps = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && /orca|flash/i.test(d.name)).map((d) => d.name); } catch (e) { return out; }
  for (const name of apps) {
    const src = { app: /flash/i.test(name) ? 'Flash Studio' : 'OrcaSlicer', folder: name, process: [], filament: [] };
    let users = []; try { users = fs.readdirSync(path.join(root, name, 'user'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (e) { continue; }
    for (const u of users) for (const kind of ['process', 'filament']) {
      const dir = path.join(root, name, 'user', u, kind);
      let files = []; try { files = fs.readdirSync(dir).filter((f) => /\.json$/i.test(f)); } catch (e) { continue; }
      for (const f of files) {
        try { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (j && typeof j === 'object' && (j.name || f)) src[kind].push(Object.assign({ name: f.replace(/\.json$/i, '') }, j)); } catch (e) { /* not a preset */ }
      }
    }
    if (src.process.length || src.filament.length) out.sources.push(src);
  }
  return out;
}
ipcMain.handle('pb-user-presets', () => readUserPresets());
async function exportUserPresets() {
  const data = readUserPresets();
  const n = data.sources.reduce((a, s) => a + s.process.length + s.filament.length, 0);
  if (!n) return dialog.showMessageBox(main, { type: 'info', title: 'No saved settings', message: 'I couldn’t find any print or filament settings you’ve saved in OrcaSlicer or Flash Studio.', detail: 'Save a setting in OrcaSlicer (the save icon next to the print or filament settings), then try again.' });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, 'My slicer settings.pbsettings.json');
  fs.writeFileSync(file, JSON.stringify(Object.assign({ plateBuilderSettings: 1, saved: new Date().toISOString() }, data)));
  const r = await dialog.showMessageBox(main, { type: 'info', title: 'Saved for the phone', message: `Saved ${n} setting${n === 1 ? '' : 's'} in “My slicer settings.pbsettings.json”.`,
    detail: 'Get the file onto your iPhone (OneDrive, iCloud, email or AirDrop), then in Plate Builder on the phone tap Add files and pick it. The phone keeps the settings until you load new ones.', buttons: ['Show the file', 'Close'], defaultId: 0, cancelId: 1 });
  if (r.response === 0) shell.showItemInFolder(file);
}

// every font family on this PC, for the font lists in the app
ipcMain.handle('pb-font-list', () => { systemFonts(); return [...fontFamilies].sort((a, b) => a.localeCompare(b)); });
ipcMain.handle('pb-font', (e, family) => {
  const hit = systemFonts().get(String(family).toLowerCase());
  return hit ? fs.readFileSync(hit.file) : null;
});
// OpenSCAD models pick a style themselves ("Segoe Script:style=Bold"), so they get every face of the family
ipcMain.handle('pb-font-faces', (e, family) => {
  const k = String(family).toLowerCase(), hit = systemFonts().get(k), faces = fontFaces.get(k);
  const files = faces ? [...faces.values()] : hit ? [hit.file] : [];
  return files.map((f) => fs.readFileSync(f));
});


// ---------- the Chrome button ----------
// The "Send to Plate Builder" extension in Chrome or Edge posts model files here. Only this PC can reach it,
// and only browser extensions are let in (web pages can't post to it).
const INBOX_PORT = 47811;
const EXT = DEV ? path.join(__dirname, '..', '..', 'dist', 'chrome') : path.join(process.resourcesPath, 'chrome-extension');
function startInbox() {
  const srv = http.createServer((req, res) => {
    const origin = req.headers.origin || '';
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': origin || '*' }); res.end(JSON.stringify(obj)); };
    const u = new URL(req.url, 'http://127.0.0.1');
    const fromExtension = /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
    // Claude's Plate Builder connector: no browser (no Origin header) and the key from claude-link.json
    if (u.pathname.startsWith('/api/')) return claudeApi(req, res, u, origin);
    // anyone on this PC may ask whether the app is running; only an extension may send it files
    if (!(fromExtension || (req.method === 'GET' && !origin && u.pathname === '/ping'))) return send(403, { ok: false, message: 'not allowed' });
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type' }); return res.end(); }
    if (u.pathname === '/ping') return send(200, { ok: true, app: 'Plate Builder', version: app.getVersion() });
    if (u.pathname === '/show' && req.method === 'POST') { if (!main) createMain(); else { if (main.isMinimized()) main.restore(); main.show(); main.focus(); } return send(200, { ok: true }); }
    if (u.pathname === '/add' && req.method === 'POST') {
      const name = path.basename(u.searchParams.get('name') || '');
      if (!MODEL.test(name)) return send(400, { ok: false, message: 'only 3MF, STL, OBJ and zip files' });
      const chunks = []; let size = 0;
      req.on('data', (c) => { size += c.length; if (size > 500 * 1048576) { req.destroy(); return; } chunks.push(c); });
      req.on('end', () => { sendFiles([{ name, data: Buffer.concat(chunks) }], 'from Chrome'); send(200, { ok: true }); });
      return;
    }
    send(404, { ok: false, message: 'not found' });
  });
  srv.on('error', (e) => console.error('Chrome button inbox:', e.message));
  srv.listen(INBOX_PORT, '127.0.0.1');
  writeClaudeLink();
}
// ---------- Claude's Plate Builder connector ----------
// The connector (claude/server/index.js, installed in the Claude app) asks for the same things a person does
// on the page: what's on the plate, add a file, set names, open in a slicer. It finds the app and its key in
// claude-link.json in the app's settings folder; only programs on this PC that can read that file get in.
const LINK_FILE = () => path.join(app.getPath('userData'), 'claude-link.json');
let linkKey = null;
function writeClaudeLink() {
  try {
    const old = JSON.parse(fs.readFileSync(LINK_FILE(), 'utf8')); if (old && old.key) linkKey = old.key;
  } catch (e) { /* first time */ }
  if (!linkKey) linkKey = crypto.randomBytes(24).toString('hex');
  try { fs.writeFileSync(LINK_FILE(), JSON.stringify({ port: INBOX_PORT, key: linkKey, exe: process.execPath, app: process.argv.slice(1).find((a) => !a.startsWith('-')) || '' }), { mode: 0o600 }); } catch (e) { console.error('claude-link', e.message); }
}
const API_CALLS = new Set(['status', 'printers', 'setPrinter', 'setPrintProfile', 'setPrintSettings', 'setFilamentSettings', 'setUseMySettings', 'addFile', 'removeModel', 'clearPlate', 'setCopies', 'setSize', 'fillPlate', 'fonts', 'setNames', 'removeName', 'setExtras', 'setColour', 'preview', 'open']);
function claudeApi(req, res, u, origin) {
  const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (origin || req.method !== 'POST' || !linkKey || req.headers['x-plate-builder-key'] !== linkKey) return send(403, { ok: false, error: 'not allowed' });
  const fn = u.pathname.slice(5);
  if (!API_CALLS.has(fn)) return send(404, { ok: false, error: 'unknown call ' + fn });
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 300 * 1048576) req.destroy(); else chunks.push(c); });
  req.on('end', async () => {
    let args = {}; try { args = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch (e) { return send(400, { ok: false, error: 'bad JSON' }); }
    if (fn === 'addFile') {
      const id = contentId(Buffer.from(String(args.base64 || ''), 'base64'));
      addedByClaude.set(id, Date.now());
      args.fromDownloads = addedFromDownloads.delete(id); // only once: asking again adds another
    }
    if (!main) createMain();
    if (main.webContents.isLoading()) await new Promise((r) => main.webContents.once('did-finish-load', () => setTimeout(r, 800)));
    if (fn === 'open' || fn === 'addFile') { if (main.isMinimized()) main.restore(); main.show(); }
    try {
      const result = await main.webContents.executeJavaScript(`(async () => { try { return { ok: true, result: await window.pbApi[${JSON.stringify(fn)}](${JSON.stringify(args)}) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } })()`, true);
      send(200, result);
    } catch (e) { send(500, { ok: false, error: e.message }); }
  });
}
const MCPB = () => (DEV ? path.join(__dirname, '..', '..', 'dist', 'claude', 'plate-builder.mcpb') : path.join(process.resourcesPath, 'claude', 'plate-builder.mcpb'));
async function claudeHelp() {
  const r = await dialog.showMessageBox(main, {
    type: 'info', title: 'Add Plate Builder to Claude',
    message: 'Let Claude use Plate Builder: put models on the plate, add names, loops and holes, pick printers and settings, and open the plate in Flash Studio or OrcaSlicer.',
    detail: '1. Click Add to Claude below. The Claude app opens and offers to install the Plate Builder connector: click Install.\n2. Keep Plate Builder open (Claude can also open it).\n3. In a Claude chat on this PC, ask for example: "Put the bauble from my Downloads on the Creator 5 Pro plate with names Emma and Jack, add a loop, and open it in OrcaSlicer."',
    buttons: ['Add to Claude', 'Show the file', 'Close'], defaultId: 0, cancelId: 2,
  });
  const src = MCPB(); if (!fs.existsSync(src)) return dialog.showErrorBox('Not found', 'The connector file is missing from this copy of Plate Builder.');
  fs.mkdirSync(OUT_DIR, { recursive: true }); const copy = path.join(OUT_DIR, 'Plate Builder for Claude.mcpb'); fs.copyFileSync(src, copy);
  if (r.response === 0) { const err = await shell.openPath(copy); if (err) shell.showItemInFolder(copy); }
  else if (r.response === 1) shell.showItemInFolder(copy);
}
async function chromeButtonHelp() {
  const r = await dialog.showMessageBox(main, {
    type: 'info', title: 'Add the Chrome button',
    message: 'Add a "Send to Plate Builder" button to MakerWorld and the other model sites in Chrome (or Edge).',
    detail: '1. In Chrome, go to chrome://extensions (Edge: edge://extensions).\n2. Turn on Developer mode (top right).\n3. Click "Load unpacked" and choose the folder that opens when you click Show the folder below. Its location is copied, so you can paste it into the folder box.\n\nKeep Plate Builder open while you browse: models you send appear on the plate straight away.',
    buttons: ['Show the folder', 'Close'], defaultId: 0, cancelId: 1,
  });
  if (r.response === 0) { require('electron').clipboard.writeText(EXT); shell.openPath(EXT); }
}

// ---------- menu ----------
function buildMenu() {
  const t = [
    { label: 'File', submenu: [
      { label: 'Watch Downloads folder', type: 'checkbox', checked: settings.watchDownloads, click: (m) => { settings.watchDownloads = m.checked; saveSettings(); watchDownloads(m.checked); } },
      { label: 'Open built plates in Flash Studio or Bambu Studio', type: 'checkbox', checked: settings.openInFlashStudio, click: (m) => { settings.openInFlashStudio = m.checked; saveSettings(); } },
      { label: 'Choose Flash Studio…', click: () => chooseSlicer('flash') },
      { label: 'Choose Bambu Studio…', click: () => chooseSlicer('bambu') },
      { label: 'Choose OrcaSlicer…', click: () => chooseSlicer('orca') },
      { type: 'separator' },
      { label: 'Save my slicer settings for the phone…', click: () => exportUserPresets() },
      { type: 'separator' },
      { label: 'Open Downloads folder', click: () => shell.openPath(app.getPath('downloads')) },
      { label: 'Open saved files (Documents\\Plate Builder)', click: () => { fs.mkdirSync(OUT_DIR, { recursive: true }); shell.openPath(OUT_DIR); } },
      { type: 'separator' }, { role: 'quit' },
    ] },
    { label: 'Find models', submenu: [
      ...SITES.map(([label, url]) => ({ label, click: () => openBrowse(url) })),
      { type: 'separator' },
      { label: 'Open model sites from the main page in your browser', type: 'checkbox', checked: settings.sitesInBrowser, click: (m) => { settings.sitesInBrowser = m.checked; saveSettings(); } },
      { type: 'separator' },
      { label: 'Back', accelerator: 'Alt+Left', click: () => browse && browse.webContents.navigationHistory.canGoBack() && browse.webContents.navigationHistory.goBack() },
      { label: 'Forward', accelerator: 'Alt+Right', click: () => browse && browse.webContents.navigationHistory.canGoForward() && browse.webContents.navigationHistory.goForward() },
      { label: 'Reload page', accelerator: 'F5', click: () => { const w = BrowserWindow.getFocusedWindow(); if (w) w.webContents.reload(); } },
      { label: 'Open this page in your browser', click: () => browse && shell.openExternal(browse.webContents.getURL()) },
    ] },
    { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
    { role: 'windowMenu' },
    { label: 'Help', submenu: [
      { label: 'Add the Chrome button…', click: () => chromeButtonHelp() },
      { label: 'Add Plate Builder to Claude…', click: () => claudeHelp() },
      { label: 'Check for updates', click: () => checkForUpdatesNow() },
      { label: 'About Plate Builder', click: () => dialog.showMessageBox(main, { type: 'info', title: 'Plate Builder', message: 'Plate Builder ' + app.getVersion() }) },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

// one copy at a time, as two would fight over the remembered plate: opening it again brings up the first
const firstCopy = app.requestSingleInstanceLock();
if (!firstCopy) app.quit();
app.on('second-instance', () => { if (!main) return; if (main.isMinimized()) main.restore(); main.show(); main.focus(); });
app.whenReady().then(() => {
  if (!firstCopy) return;
  serveApp();
  setUpSitesSession();
  setUpAppSession();
  buildMenu();
  createMain();
  watchDownloads(settings.watchDownloads);
  setUpUpdates();
  startInbox();
  app.on('activate', () => { if (!main) createMain(); });
});
app.on('window-all-closed', () => app.quit());
if (process.env.PB_TEST) global.__pb = { openBrowse, sendFiles, findSlicer };
