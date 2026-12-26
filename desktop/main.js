// History Time Machine for the desktop. One window, one local page, no network.
const { app, BrowserWindow, Menu, protocol, session, shell, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const HOME = 'htm://game/';
const SITE = 'https://history-timemachine.com/';
const CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src data: blob:; worker-src blob:; base-uri 'none'; form-action 'none'";

protocol.registerSchemesAsPrivileged([{ scheme: 'htm', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
// Laptops with two graphics chips use the fast one; computers with none still draw the globe, slowly.
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

let win = null;
const stateFile = () => path.join(app.getPath('userData'), 'window.json');

function readState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    const seen = s.bounds && screen.getAllDisplays().some(d => s.bounds.x < d.workArea.x + d.workArea.width - 80 && s.bounds.x + s.bounds.width > d.workArea.x + 80 && s.bounds.y >= d.workArea.y - 10 && s.bounds.y < d.workArea.y + d.workArea.height - 80);
    return seen ? s : { max: true };
  } catch { return { max: true }; }
}

function saveState() {
  if (!win) return;
  try { fs.writeFileSync(stateFile(), JSON.stringify({ bounds: win.getNormalBounds(), max: win.isMaximized(), full: win.isFullScreen() })); } catch { /* the window simply opens at its usual size next time */ }
}

const web = url => { try { return new URL(url).protocol === 'https:'; } catch { return false; } };

function open() {
  const s = readState();
  win = new BrowserWindow({
    width: 1440, height: 900, ...(s.bounds || {}), minWidth: 720, minHeight: 520,
    show: false, title: 'History Time Machine', backgroundColor: '#0d1c42',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: true },
  });
  if (s.max) win.maximize();
  if (s.full) win.setFullScreen(true);
  win.once('ready-to-show', () => win.show());
  win.on('close', saveState);
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => { if (web(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(HOME)) { e.preventDefault(); if (web(url)) shell.openExternal(url); } });
  win.webContents.on('render-process-gone', (e, d) => { if (d.reason !== 'clean-exit' && win) win.loadURL(HOME); });
  win.webContents.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown' || k.isAutoRepeat) return;
    if (k.key === 'F11' || (k.alt && k.key === 'Enter')) { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
  });
  win.loadURL(HOME);
}

// The game says "saved to your downloads", so a saved file goes there without another question.
function freePath(name) {
  const dir = app.getPath('downloads'), ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, base + ext);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

function menu() {
  if (process.platform !== 'darwin') return Menu.setApplicationMenu(null);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [{ label: 'Website', click: () => shell.openExternal(SITE) }] },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    const page = fs.readFileSync(path.join(__dirname, 'game', 'index.html'));
    protocol.handle('htm', req => {
      const u = new URL(req.url);
      if (u.host !== 'game' || (u.pathname !== '/' && u.pathname !== '/index.html')) return new Response('', { status: 404 });
      return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP } });
    });
    session.defaultSession.webRequest.onBeforeRequest((d, done) => done({ cancel: !/^(htm|blob|data|devtools):/.test(d.url) }));
    session.defaultSession.setPermissionRequestHandler((wc, what, done) => done(what === 'fullscreen' || what === 'pointerLock'));
    session.defaultSession.on('will-download', (e, item) => item.setSavePath(freePath(item.getFilename())));
    app.setAboutPanelOptions({ applicationName: 'History Time Machine', applicationVersion: app.getVersion(), website: SITE });
    menu();
    open();
    app.on('activate', () => { if (!win) open(); });
  });
  app.on('window-all-closed', () => app.quit());
}
