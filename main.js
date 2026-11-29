'use strict';

const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path = require('path');
const store = require('./store');

app.setName('Protocol Book');   // keeps the data folder the same in dev and installed builds

// AppImage on newer Ubuntu cannot start Chromium's sandbox helper. This app only ever loads
// its own local files and blocks all navigation, so running without it is a small trade.
if (process.platform === 'linux' && process.env.APPIMAGE) {
  app.commandLine.appendSwitch('no-sandbox');
}

let win = null;

function dataFile() {
  return path.join(app.getPath('userData'), 'protocol-book.json');
}

/* ---------- the page can load and save the book, nothing else ---------- */

function fromOurPage(event) {
  try {
    const url = event.senderFrame && event.senderFrame.url;
    return typeof url === 'string' && url.startsWith('file://');
  } catch (err) {
    return false;
  }
}

ipcMain.handle('book:load', event => {
  if (!fromOurPage(event)) return { ok: false, error: 'Request blocked.' };
  try {
    return { ok: true, data: store.readBook(dataFile()), file: dataFile() };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('book:save', (event, payload) => {
  if (!fromOurPage(event)) return { ok: false, error: 'Request blocked.' };
  try {
    return { ok: true, updated: store.writeBook(dataFile(), payload) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/* ---------- window + menu ---------- */

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 380,
    minHeight: 520,
    show: false,
    title: 'Protocol Book',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });

  // Only our own page may load. No pop-ups, no navigating away.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault();
  });

  win.loadFile(path.join(__dirname, 'index.html'));
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Show data file in folder', click: () => shell.showItemInFolder(dataFile()) },
        { label: 'Open data folder', click: () => shell.openPath(app.getPath('userData')) },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- lifecycle ---------- */

if (!app.requestSingleInstanceLock()) {
  app.quit();                         // a second copy would fight over the same file
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    buildMenu();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
