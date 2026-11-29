'use strict';
// App settings, kept in settings.json next to Electron's own data (never in the book file).
// Every value is type-checked on load, so a hand-edited or damaged file falls back to defaults.

const fs = require('fs');
const path = require('path');

const DEFAULTS = Object.freeze({
  dataDir: null,          // folder holding protocol-book.json; null = the app's data folder
  // Closing the window keeps the app (and reminders) running. Off on Linux, where many desktops
  // hide tray icons and the app would seem to vanish.
  closeToTray: process.platform !== 'linux',
  reminders: true,        // native notifications at each protocol's reminder time
  autoUpdate: false       // opt-in: check GitHub Releases at launch
});

function load(file) {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) { /* defaults */ }
  const out = { ...DEFAULTS };
  if (raw && typeof raw === 'object') {
    if (typeof raw.dataDir === 'string' && path.isAbsolute(raw.dataDir)) out.dataDir = raw.dataDir;
    for (const k of ['closeToTray', 'reminders', 'autoUpdate']) {
      if (typeof raw[k] === 'boolean') out[k] = raw[k];
    }
  }
  return out;
}

function save(file, settings) {
  const clean = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (k in settings) clean[k] = settings[k];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return clean;
}

module.exports = { load, save, DEFAULTS };
