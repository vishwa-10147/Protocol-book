'use strict';

const {
  app, BrowserWindow, ipcMain, Menu, Tray, Notification, dialog, shell, session, nativeImage
} = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');
const store = require('./store');
const settingsStore = require('./settings');
const { createScheduler, dayKey } = require('./reminders');

app.setName('Protocol Book');   // keeps the data folder the same in dev and installed builds

// Tests only: run against a throwaway folder. Installed builds ignore this.
if (!app.isPackaged && process.env.PROTOCOL_BOOK_TEST_DIR) {
  app.setPath('userData', process.env.PROTOCOL_BOOK_TEST_DIR);
}

const RELEASES_URL = 'https://github.com/vishwa-10147/Protocol-book/releases';
const APP_DIR = __dirname;
const PAGE_PATH = path.join(APP_DIR, 'index.html');
const PAGE_URL = pathToFileURL(PAGE_PATH).href;

// File URLs are compared as paths: Chromium and Node may spell the same file differently
// (drive-letter case, escaping), and Windows paths are case-insensitive.
const samePathCase = p => (process.platform === 'win32' ? p.toLowerCase() : p);
function urlToPath(url) {
  try { return path.normalize(fileURLToPath(url)); } catch (err) { return null; }
}
function isOurPage(url) {
  const p = urlToPath(url);
  return !!p && samePathCase(p) === samePathCase(PAGE_PATH);
}
function insideApp(url) {
  const p = urlToPath(url);
  return !!p && samePathCase(p).startsWith(samePathCase(APP_DIR + path.sep));
}
const ICON = path.join(APP_DIR, 'build', 'icon.png');

// An AppImage cannot use Chromium's setuid sandbox helper, so Chromium needs unprivileged
// user namespaces. Some distributions (Ubuntu 24.04 and later) restrict those. Only then do we
// turn the sandbox off, and the page still has no Node access and cannot leave its own files.
function linuxSandboxUnavailable() {
  if (process.platform !== 'linux' || !process.env.APPIMAGE) return false;
  const read = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch (err) { return null; } };
  return read('/proc/sys/kernel/apparmor_restrict_unprivileged_userns') === '1' ||
         read('/proc/sys/kernel/unprivileged_userns_clone') === '0';
}
if (linuxSandboxUnavailable()) app.commandLine.appendSwitch('no-sandbox');

let win = null;
let tray = null;
let quitting = false;
let settings = settingsStore.DEFAULTS;
let latestBook = null;           // last book loaded or saved, for reminders and the tray
const reminderTick = createScheduler();

/* ---------- paths + settings ---------- */

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const dataDir = () => settings.dataDir || app.getPath('userData');
const dataFile = () => path.join(dataDir(), 'protocol-book.json');

function setSetting(key, value) {
  settings = settingsStore.save(settingsFile(), { ...settings, [key]: value });
  buildMenu();
}

/* ---------- the page can load and save the book, nothing else ---------- */

function fromOurPage(event) {
  try {
    return !!win && event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame &&
      isOurPage(event.senderFrame.url);
  } catch (err) {
    return false;
  }
}

function loadBook() {
  if (settings.dataDir && !fs.existsSync(settings.dataDir)) {
    throw new Error(`The book's folder is missing: ${settings.dataDir}. Reconnect the drive, or use File > Use the default folder.`);
  }
  const data = store.readBook(dataFile());
  latestBook = data;
  refreshTray();
  return data;
}

ipcMain.handle('book:load', event => {
  if (!fromOurPage(event)) return { ok: false, error: 'Request blocked.' };
  try {
    return { ok: true, data: loadBook(), file: dataFile() };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('book:save', (event, payload) => {
  if (!fromOurPage(event)) return { ok: false, error: 'Request blocked.' };
  try {
    if (JSON.stringify(payload || null).length > store.MAX_FILE_BYTES) throw new Error('The book is too large to save.');
    const updated = store.writeBook(dataFile(), payload);
    latestBook = { protocols: payload.protocols.map(store.normalizeProtocol) };
    refreshTray();
    return { ok: true, updated };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// The version shown at the bottom of the page.
ipcMain.handle('app:info', event => {
  if (!fromOurPage(event)) return { ok: false, error: 'Request blocked.' };
  return { ok: true, version: app.getVersion() };
});

// The footer's "Check for updates" link. Same as Options > Check for updates now.
ipcMain.handle('app:check-updates', event => {
  if (!fromOurPage(event)) return { ok: false, error: 'Request blocked.' };
  checkForUpdates(true);
  return { ok: true };
});

// Tells the page that the book changed underneath it (restore, new folder), so it reloads.
function notifyBookChanged() {
  if (win) win.webContents.send('book:changed');
}

function showWindow(view) {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (view) win.webContents.send('app:show', view);
}

/* ---------- reminders ---------- */

function checkReminders() {
  if (!latestBook) return;
  const due = reminderTick(latestBook.protocols);   // always advance, so a switched-off period never replays
  if (!settings.reminders || !Notification.isSupported()) return;
  for (const r of due) {
    const n = new Notification({ title: r.title, body: r.body });
    n.on('click', () => showWindow('today'));
    n.show();
  }
}

/* ---------- tray ---------- */

function todaySummary() {
  if (!latestBook) return 'Today: not loaded';
  const day = dayKey();
  const active = latestBook.protocols.filter(p => p.status === 'ACTIVE');
  const done = active.filter(p => Array.isArray(p.log) && p.log.includes(day)).length;
  return `Today: ${done} of ${active.length} done`;
}

function refreshTray() {
  if (!tray) return;
  tray.setToolTip(`Protocol Book · ${todaySummary()}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Protocol Book', click: () => showWindow() },
    { label: todaySummary(), click: () => showWindow('today') },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } }
  ]));
}

function createTray() {
  try {
    const size = process.platform === 'darwin' ? 18 : 22;
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: size, height: size }));
    tray.on('click', () => showWindow());
    refreshTray();
  } catch (err) {
    tray = null;     // some Linux desktops have no tray; closing the window then quits as before
  }
}

/* ---------- launch at login ---------- */

const PORTABLE = process.env.PORTABLE_EXECUTABLE_FILE || '';
const linuxAutostart = () => path.join(os.homedir(), '.config', 'autostart', 'protocol-book.desktop');

function loginSupported() {
  if (!app.isPackaged) return false;
  if (process.platform === 'linux') return !!process.env.APPIMAGE;
  return true;
}

function loginOptions() {
  return process.platform === 'win32'
    ? { path: PORTABLE || process.execPath, args: ['--hidden'] }
    : { args: ['--hidden'] };
}

function getOpenAtLogin() {
  if (!loginSupported()) return false;
  if (process.platform === 'linux') return fs.existsSync(linuxAutostart());
  return app.getLoginItemSettings(loginOptions()).openAtLogin;
}

// Desktop Entry spec: quote the path and escape the characters that are special inside quotes.
function desktopExecQuote(p) {
  return '"' + p.replace(/[\\"`$]/g, c => '\\' + c) + '"';
}

function setOpenAtLogin(on) {
  if (process.platform === 'linux') {
    const file = linuxAutostart();
    if (on) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, [
        '[Desktop Entry]', 'Type=Application', 'Name=Protocol Book',
        `Exec=${desktopExecQuote(process.env.APPIMAGE)} --hidden`,
        'X-GNOME-Autostart-enabled=true', ''
      ].join('\n'));
    } else if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  } else {
    app.setLoginItemSettings({ ...loginOptions(), openAtLogin: on });
  }
  buildMenu();
}

function startedHidden() {
  if (process.argv.includes('--hidden')) return true;
  try { return process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAsHidden; } catch (err) { return false; }
}

/* ---------- updates (opt-in) ---------- */

// Unsigned macOS apps cannot replace themselves, and the portable .exe has nowhere to install to.
function updatesSupported() {
  if (!app.isPackaged) return false;
  if (process.platform === 'darwin') return false;
  if (process.platform === 'win32') return !PORTABLE;
  return !!process.env.APPIMAGE;
}

let updater = null;
let manualCheck = false;

function getUpdater() {
  if (updater) return updater;
  ({ autoUpdater: updater } = require('electron-updater'));
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = true;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;

  updater.on('update-available', async info => {
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Download', 'Not now'], defaultId: 0, cancelId: 1,
      message: `Protocol Book ${info.version} is available.`,
      detail: 'It downloads from the project\'s GitHub Releases. Your book is not touched.'
    });
    if (r.response === 0) updater.downloadUpdate().catch(err => updateError(err));
  });
  updater.on('update-not-available', () => {
    if (manualCheck) dialog.showMessageBox(win, { type: 'info', message: `You have the latest version (${app.getVersion()}).` });
  });
  updater.on('update-downloaded', async info => {
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Restart now', 'When I quit'], defaultId: 0, cancelId: 1,
      message: `Protocol Book ${info.version} is ready to install.`
    });
    if (r.response === 0) { quitting = true; updater.quitAndInstall(); }
  });
  updater.on('error', err => updateError(err));
  return updater;
}

function updateError(err) {
  if (manualCheck) dialog.showErrorBox('Update check failed', String((err && err.message) || err));
}

async function checkForUpdates(manual) {
  manualCheck = manual;
  if (!updatesSupported()) {
    if (!manual) return;
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Open Releases page', 'Cancel'], defaultId: 0, cancelId: 1,
      message: 'This copy of Protocol Book cannot update itself.',
      detail: process.platform === 'darwin'
        ? 'macOS only lets signed apps replace themselves. Download the new version from the Releases page.'
        : 'Download the new version from the Releases page.'
    });
    if (r.response === 0) shell.openExternal(RELEASES_URL);
    return;
  }
  try { await getUpdater().checkForUpdates(); } catch (err) { updateError(err); }
}

/* ---------- moving the book, restoring backups ---------- */

async function moveBookTo(dir) {
  const fromFile = dataFile();
  const toFile = path.join(dir || app.getPath('userData'), 'protocol-book.json');
  if (path.resolve(fromFile) === path.resolve(toFile)) return;

  let use = 'copy';
  if (fs.existsSync(toFile)) {
    let other;
    try { other = store.readOtherBook(toFile); } catch (err) {
      dialog.showErrorBox('That folder has a book that cannot be opened', `${err.message}\n\nNothing was changed.`);
      return;
    }
    const r = await dialog.showMessageBox(win, {
      type: 'question', defaultId: 0, cancelId: 2,
      buttons: [`Use that book (${other.protocols.length} protocols)`, 'Replace it with my current book', 'Cancel'],
      message: 'That folder already has a protocol-book.json.',
      detail: 'Replacing keeps a dated copy of it in that folder\'s backups.'
    });
    if (r.response === 2) return;
    use = r.response === 0 ? 'existing' : 'copy';
  }

  try {
    if (use === 'copy') {
      const current = store.readBook(fromFile);
      store.writeBook(toFile, current, { snapshot: { force: true, label: 'before-replace' } });
    }
    setSetting('dataDir', dir || null);
    loadBook();
    notifyBookChanged();
    dialog.showMessageBox(win, {
      type: 'info', message: 'Your book now lives here:', detail: `${dataFile()}\n\nThe old file was left where it was, as a copy.`
    });
  } catch (err) {
    dialog.showErrorBox('Could not move the book', `${err.message}\n\nNothing was changed.`);
  }
}

async function chooseDataFolder() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose a folder for your book (for example a synced folder)',
    defaultPath: dataDir(),
    properties: ['openDirectory', 'createDirectory']
  });
  if (!r.canceled && r.filePaths[0]) await moveBookTo(r.filePaths[0]);
}

async function restoreFromBackup() {
  const dir = store.snapshotDir(dataFile());
  fs.mkdirSync(dir, { recursive: true });
  const r = await dialog.showOpenDialog(win, {
    title: 'Restore from a backup',
    defaultPath: dir,
    properties: ['openFile'],
    filters: [{ name: 'Protocol Book backups', extensions: ['json', 'bak'] }]
  });
  if (r.canceled || !r.filePaths[0]) return;
  const file = r.filePaths[0];
  let other;
  try { other = store.readOtherBook(file); } catch (err) {
    dialog.showErrorBox('That backup cannot be restored', err.message);
    return;
  }
  const c = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Restore', 'Cancel'], defaultId: 1, cancelId: 1,
    message: `Replace your book with this backup (${other.protocols.length} protocols)?`,
    detail: `${path.basename(file)}\n\nYour current book is saved as a backup first, so you can undo this the same way.`
  });
  if (c.response !== 0) return;
  try {
    store.restoreSnapshot(dataFile(), file);
    loadBook();
    notifyBookChanged();
  } catch (err) {
    dialog.showErrorBox('Restore failed', `${err.message}\n\nYour book was not changed.`);
  }
}

/* ---------- window + menu ---------- */

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 860,
    minWidth: 380,
    minHeight: 520,
    show: false,
    title: 'Protocol Book',
    icon: ICON,
    webPreferences: {
      preload: path.join(APP_DIR, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      navigateOnDragDrop: false,
      // Windows and macOS spell-check with the system's own dictionaries. On Linux Chromium
      // would download dictionaries from Google, so it stays off there to keep the app offline.
      spellcheck: process.platform !== 'linux'
    }
  });

  const hidden = startedHidden() && tray;
  win.once('ready-to-show', () => { if (!hidden) win.show(); });
  win.on('close', event => {
    if (quitting) return;
    if (process.platform === 'darwin' || (settings.closeToTray && tray)) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => { win = null; });

  // Only our own page may load. No pop-ups, no navigating away, no redirects.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!isOurPage(url)) event.preventDefault();
  });
  win.webContents.on('will-redirect', event => event.preventDefault());

  win.loadURL(PAGE_URL);
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const usingDefault = !settings.dataDir;
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Show data file in folder', click: () => shell.showItemInFolder(dataFile()) },
        {
          label: 'Open backups folder',
          click: () => {
            const dir = store.snapshotDir(dataFile());
            fs.mkdirSync(dir, { recursive: true });
            shell.openPath(dir);
          }
        },
        { label: 'Restore from backup…', click: restoreFromBackup },
        { type: 'separator' },
        { label: 'Move book to another folder…', click: chooseDataFolder },
        { label: 'Use the default folder', enabled: !usingDefault, click: () => moveBookTo(null) },
        { type: 'separator' },
        isMac ? { role: 'close' } : { label: 'Quit', accelerator: 'Ctrl+Q', click: () => { quitting = true; app.quit(); } }
      ]
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    {
      label: 'Options',
      submenu: [
        {
          label: 'Reminders (system notifications)', type: 'checkbox', checked: settings.reminders,
          enabled: Notification.isSupported(),
          click: item => setSetting('reminders', item.checked)
        },
        {
          label: isMac ? 'Keep running in the menu bar' : 'Keep running in the tray when closed',
          type: 'checkbox', checked: settings.closeToTray, enabled: !!tray,
          click: item => setSetting('closeToTray', item.checked)
        },
        {
          label: 'Open at login', type: 'checkbox', checked: getOpenAtLogin(), enabled: loginSupported(),
          click: item => { try { setOpenAtLogin(item.checked); } catch (err) { dialog.showErrorBox('Could not change login setting', err.message); buildMenu(); } }
        },
        { type: 'separator' },
        {
          label: 'Check for updates automatically', type: 'checkbox', checked: settings.autoUpdate,
          enabled: updatesSupported(),
          click: item => { setSetting('autoUpdate', item.checked); if (item.checked) checkForUpdates(false); }
        },
        { label: 'Check for updates now…', click: () => checkForUpdates(true) }
      ]
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Releases page', click: () => shell.openExternal(RELEASES_URL) },
        {
          label: 'About Protocol Book',
          click: () => dialog.showMessageBox(win, {
            type: 'info', message: `Protocol Book ${app.getVersion()}`,
            detail: `Book: ${dataFile()}\nBackups: ${store.snapshotDir(dataFile())}`
          })
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- security for every web page the app could ever create ---------- */

// The only outside hosts the app may ever contact, and only after you ask for an update check.
function isUpdateHost(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' &&
      (u.hostname === 'github.com' || u.hostname.endsWith('.github.com') || u.hostname.endsWith('.githubusercontent.com'));
  } catch (err) {
    return false;
  }
}

function hardenSession() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  if (process.platform === 'linux') ses.setSpellCheckerDictionaryDownloadURL('https://localhost.invalid/');
  ses.webRequest.onBeforeRequest((details, callback) => {
    const url = details.url;
    if (details.webContentsId === undefined) {
      // Requests from the app itself, not the page: allowed only for an update check you started.
      return callback({ cancel: !(updater && isUpdateHost(url)) });
    }
    const ok = (url.startsWith('file:') && insideApp(url)) ||
      url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('devtools:');
    callback({ cancel: !ok });
  });
}

app.on('web-contents-created', (event, contents) => {
  contents.on('will-attach-webview', e => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

/* ---------- lifecycle ---------- */

if (!app.requestSingleInstanceLock()) {
  app.quit();                         // a second copy would fight over the same file
} else {
  app.on('second-instance', () => showWindow());
  app.on('before-quit', () => { quitting = true; });

  app.whenReady().then(() => {
    settings = settingsStore.load(settingsFile());
    // Installed builds: matches the Start-menu shortcut, which notifications and the taskbar icon need.
    // Not in development, where no such shortcut exists and Windows would show Electron's icon instead.
    if (process.platform === 'win32' && app.isPackaged) app.setAppUserModelId('com.protocolbook.app');
    hardenSession();
    createTray();
    buildMenu();
    createWindow();
    try { loadBook(); } catch (err) { /* the page reports it */ }
    setInterval(checkReminders, 20 * 1000);
    if (settings.autoUpdate) setTimeout(() => checkForUpdates(false), 8000);
    app.on('activate', () => showWindow());
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
