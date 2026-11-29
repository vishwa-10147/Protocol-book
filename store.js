'use strict';
// Reads and writes protocol-book.json. Used by the desktop app (main.js).
// Same rules as server.py: validated input, atomic writes, one backup.

const fs = require('fs');
const path = require('path');

const STATUSES = new Set(['ACTIVE', 'IDLE', 'DEACTIVATED']);

function emptyBook() {
  return { book: 'Protocol Book', version: 1, updated: null, protocols: [] };
}

function nowIso() {
  return new Date().toISOString();
}

// Returns an error message, or null when the data is acceptable.
function validate(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.protocols)) {
    return "Data must be an object with a 'protocols' list.";
  }
  const ids = new Set();
  const names = new Set();
  for (const p of data.protocols) {
    if (!p || typeof p !== 'object') return 'Each protocol must be an object.';
    if (!Number.isInteger(p.id) || p.id < 100 || p.id > 999) return 'Each id must be a 3-digit integer.';
    if (typeof p.name !== 'string' || !p.name) return 'Each protocol needs a name.';
    if (!STATUSES.has(p.status)) return 'Status must be ACTIVE, IDLE or DEACTIVATED.';
    if (ids.has(p.id) || names.has(p.name)) return 'Ids and names must be unique.';
    ids.add(p.id);
    names.add(p.name);
  }
  return null;
}

function writeBook(file, data) {
  const problem = validate(data);
  if (problem) throw new Error(problem);

  const doc = {
    book: 'Protocol Book',
    version: 1,
    updated: nowIso(),
    protocols: data.protocols
  };
  const text = JSON.stringify(doc, null, 2) + '\n';

  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');

  const tmp = path.join(path.dirname(file), `.pb-${process.pid}-${Date.now()}.tmp`);
  try {
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);          // atomic: the file is never half-written
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
  return doc.updated;
}

// Creates the file on first run. Throws if an existing file is damaged (and never overwrites it).
function readBook(file) {
  if (!fs.existsSync(file)) writeBook(file, emptyBook());
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`protocol-book.json could not be read: ${err.message}`);
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.protocols)) {
    throw new Error('protocol-book.json does not look like a Protocol Book file.');
  }
  return data;
}

module.exports = { readBook, writeBook, validate, emptyBook };
