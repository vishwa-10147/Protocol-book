'use strict';
// Reads and writes protocol-book.json. Used by the desktop app (main.js).
// Rules: validated input, atomic writes, schema migration, and dated snapshots.

const fs = require('fs');
const path = require('path');

const SCHEMA_VERSION = 2;
const STATUSES = new Set(['ACTIVE', 'IDLE', 'DEACTIVATED']);
const NAME_RE = /^[A-Z0-9]{2,16}$/;
const TAG_RE = /^[a-z0-9-]{1,24}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const REMIND_RE = /^([01]\d|2[0-3]):[0-5]\d( ([01]\d|2[0-3]):[0-5]\d){0,2}$/;   // up to 3 times, e.g. "07:00 21:00"
const NOTE_MAX = 200;

const MAX_TEXT = 20000;          // per text field
const MAX_PROTOCOLS = 900;       // there are only 900 ids
const MAX_TAGS = 20;
const MAX_LOG = 1100;            // about three years of daily ticks
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const SNAPSHOT_EVERY_MS = 10 * 60 * 1000;   // at most one snapshot per 10 minutes
const KEEP_RECENT = 30;                     // newest snapshots always kept
const KEEP_DAILY_DAYS = 90;                 // plus the newest snapshot of each of these days

const TEXT_FIELDS = ['working', 'rules', 'trigger', 'doneWhen', 'notes'];

function emptyBook() {
  return { book: 'Protocol Book', version: SCHEMA_VERSION, updated: null, protocols: [] };
}

function nowIso() {
  return new Date().toISOString();
}

function isIsoish(s) {
  return typeof s === 'string' && s.length <= 40 && !Number.isNaN(Date.parse(s));
}

/* ---------- migration ---------- */

// Brings any older book up to SCHEMA_VERSION. Never mutates the input.
// Throws for a book written by a newer version of the app, so it is never overwritten.
function migrate(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.protocols)) {
    throw new Error('protocol-book.json does not look like a Protocol Book file.');
  }
  const from = data.version === undefined ? 1 : data.version;
  if (!Number.isInteger(from) || from < 1) throw new Error('protocol-book.json has an unknown version.');
  if (from > SCHEMA_VERSION) {
    throw new Error(`protocol-book.json was saved by a newer version of Protocol Book (format ${from}). Update the app to open it.`);
  }

  let protocols = data.protocols.map(p => (p && typeof p === 'object' ? { ...p } : p));

  if (from < 2) {
    // v2 adds: trigger, doneWhen, notes, tags, remind, reviewed, log
    protocols = protocols.map(p => {
      if (!p || typeof p !== 'object') return p;
      return {
        ...p,
        trigger: p.trigger ?? '',
        doneWhen: p.doneWhen ?? '',
        notes: p.notes ?? '',
        tags: p.tags ?? [],
        remind: p.remind ?? '',
        reviewed: p.reviewed ?? p.created ?? null,
        log: p.log ?? []
      };
    });
  }

  return { ...data, version: SCHEMA_VERSION, protocols, migratedFrom: from < SCHEMA_VERSION ? from : undefined };
}

/* ---------- validation ---------- */

function protocolProblem(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'Each protocol must be an object.';
  if (!Number.isInteger(p.id) || p.id < 100 || p.id > 999) return 'Each id must be a 3-digit integer.';
  if (typeof p.name !== 'string' || !NAME_RE.test(p.name)) return 'Each name must be 2 to 16 capital letters or numbers.';
  if (!STATUSES.has(p.status)) return 'Status must be ACTIVE, IDLE or DEACTIVATED.';
  for (const f of TEXT_FIELDS) {
    if (p[f] !== undefined && (typeof p[f] !== 'string' || p[f].length > MAX_TEXT)) {
      return `"${f}" must be text of at most ${MAX_TEXT} characters.`;
    }
  }
  if (p.created !== undefined && p.created !== null && !isIsoish(p.created)) return 'Created must be a date.';
  if (p.reviewed !== undefined && p.reviewed !== null && !isIsoish(p.reviewed)) return 'Reviewed must be a date.';
  if (p.remind !== undefined && p.remind !== '' && !(typeof p.remind === 'string' && REMIND_RE.test(p.remind))) {
    return 'Reminders must be up to 3 times like 07:30.';
  }
  if (p.dayNotes !== undefined) {
    const n = p.dayNotes;
    if (!n || typeof n !== 'object' || Array.isArray(n) || Object.keys(n).length > MAX_LOG) return 'Day notes must be a list of days.';
    if (!Object.entries(n).every(([d, t]) => DAY_RE.test(d) && typeof t === 'string' && t.length <= NOTE_MAX)) {
      return `Day notes need days like 2026-11-29 and at most ${NOTE_MAX} characters.`;
    }
  }
  if (p.tags !== undefined) {
    if (!Array.isArray(p.tags) || p.tags.length > MAX_TAGS) return `Tags must be a list of at most ${MAX_TAGS}.`;
    if (!p.tags.every(t => typeof t === 'string' && TAG_RE.test(t))) return 'Tags use lowercase letters, numbers and dashes.';
  }
  if (p.log !== undefined) {
    if (!Array.isArray(p.log) || p.log.length > MAX_LOG) return 'The done-log must be a list of days.';
    if (!p.log.every(d => typeof d === 'string' && DAY_RE.test(d))) return 'The done-log must hold days like 2026-11-29.';
  }
  return null;
}

// Returns an error message, or null when the data is acceptable.
function validate(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.protocols)) {
    return "Data must be an object with a 'protocols' list.";
  }
  if (data.protocols.length > MAX_PROTOCOLS) return `A book holds at most ${MAX_PROTOCOLS} protocols.`;
  const ids = new Set();
  const names = new Set();
  for (const p of data.protocols) {
    const problem = protocolProblem(p);
    if (problem) return problem;
    if (ids.has(p.id) || names.has(p.name)) return 'Ids and names must be unique.';
    ids.add(p.id);
    names.add(p.name);
  }
  return null;
}

// Keeps known fields only, so nothing unexpected is written to disk.
function normalizeProtocol(p) {
  return {
    id: p.id,
    name: p.name,
    status: p.status,
    working: p.working || '',
    rules: p.rules || '',
    trigger: p.trigger || '',
    doneWhen: p.doneWhen || '',
    notes: p.notes || '',
    tags: [...new Set(p.tags || [])],
    remind: p.remind || '',
    created: p.created || null,
    reviewed: p.reviewed || p.created || null,
    log: [...new Set(p.log || [])].sort(),
    dayNotes: p.dayNotes || {}
  };
}

/* ---------- snapshots ---------- */

function snapshotDir(file) {
  return path.join(path.dirname(file), 'backups');
}

function snapshotName(date = new Date(), label = '') {
  const stamp = date.toISOString().replace(/\.\d+Z$/, 'Z').replace(/:/g, '-');
  return `protocol-book-${stamp}${label ? '-' + label : ''}.json`;
}

const SNAP_RE = /^protocol-book-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z)(-[a-z0-9-]+)?\.json$/;

function snapshotTime(name) {
  const m = SNAP_RE.exec(name);
  if (!m) return null;
  const iso = m[1].replace(/T(\d{2})-(\d{2})-(\d{2})Z/, 'T$1:$2:$3Z');
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

// Newest first: [{ name, path, time }]
function listSnapshots(file) {
  const dir = snapshotDir(file);
  let names = [];
  try { names = fs.readdirSync(dir); } catch (err) { return []; }
  return names
    .map(name => ({ name, path: path.join(dir, name), time: snapshotTime(name) }))
    .filter(s => s.time !== null)
    .sort((a, b) => b.time - a.time || (a.name < b.name ? 1 : -1));
}

// Copies the current file into backups/. Returns the snapshot path, or null if nothing to copy.
function takeSnapshot(file, label = '') {
  if (!fs.existsSync(file)) return null;
  const dir = snapshotDir(file);
  fs.mkdirSync(dir, { recursive: true });
  let target = path.join(dir, snapshotName(new Date(), label));
  for (let i = 2; fs.existsSync(target); i++) {
    target = path.join(dir, snapshotName(new Date(), (label ? label + '-' : '') + i));
  }
  fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
  return target;
}

// Keeps the newest KEEP_RECENT, plus the newest snapshot of each day in the last KEEP_DAILY_DAYS.
function pruneSnapshots(file, now = Date.now()) {
  const snaps = listSnapshots(file);
  const keep = new Set(snaps.slice(0, KEEP_RECENT).map(s => s.name));
  const seenDays = new Set();
  for (const s of snaps) {
    const day = new Date(s.time).toISOString().slice(0, 10);
    if (now - s.time > KEEP_DAILY_DAYS * 86400000) continue;
    if (!seenDays.has(day)) { seenDays.add(day); keep.add(s.name); }
  }
  const removed = [];
  for (const s of snaps) {
    if (keep.has(s.name)) continue;
    try { fs.unlinkSync(s.path); removed.push(s.name); } catch (err) { /* leave it */ }
  }
  return removed;
}

function maybeSnapshot(file, { force = false, label = '' } = {}) {
  if (!fs.existsSync(file)) return null;
  const latest = listSnapshots(file)[0];
  if (!force && latest && Date.now() - latest.time < SNAPSHOT_EVERY_MS) return null;
  const made = takeSnapshot(file, label);
  pruneSnapshots(file);
  return made;
}

/* ---------- read + write ---------- */

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.pb-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`);
  try {
    const fd = fs.openSync(tmp, 'wx');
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
}

function writeBook(file, data, opts = {}) {
  const problem = validate(data);
  if (problem) throw new Error(problem);

  const doc = {
    book: 'Protocol Book',
    version: SCHEMA_VERSION,
    updated: nowIso(),
    protocols: data.protocols.map(normalizeProtocol)
  };
  const text = JSON.stringify(doc, null, 2) + '\n';
  if (Buffer.byteLength(text) > MAX_FILE_BYTES) throw new Error('The book is too large to save (over 5 MB).');

  if (fs.existsSync(file)) {
    maybeSnapshot(file, opts.snapshot || {});
    fs.copyFileSync(file, file + '.bak');   // always the version just before this save
  }
  writeAtomic(file, text);
  return doc.updated;
}

function parseFile(file) {
  const stat = fs.statSync(file);
  if (stat.size > MAX_FILE_BYTES) throw new Error('protocol-book.json is larger than 5 MB.');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`protocol-book.json could not be read: ${err.message}`);
  }
}

// Creates the file on first run. Throws if an existing file is damaged (and never overwrites it).
// An older-format file is snapshotted before its first upgrade, then returned migrated.
function readBook(file) {
  if (!fs.existsSync(file)) writeBook(file, emptyBook());
  const raw = parseFile(file);
  const data = migrate(raw);
  if (data.migratedFrom) {
    const already = listSnapshots(file).some(s => s.name.includes(`-before-v${SCHEMA_VERSION}`));
    if (!already) takeSnapshot(file, `before-v${SCHEMA_VERSION}`);
  }
  delete data.migratedFrom;
  return data;
}

// Reads a book from any file (a snapshot or an import), migrated and validated.
function readOtherBook(file) {
  const data = migrate(parseFile(file));
  delete data.migratedFrom;
  const problem = validate(data);
  if (problem) throw new Error(problem);
  return data;
}

// Replaces the book with a snapshot. The current book is snapshotted first, so a restore can be undone.
function restoreSnapshot(file, snapshotPath) {
  const data = readOtherBook(snapshotPath);
  return writeBook(file, data, { snapshot: { force: true, label: 'before-restore' } });
}

module.exports = {
  SCHEMA_VERSION,
  readBook, writeBook, readOtherBook, validate, migrate, emptyBook, normalizeProtocol,
  listSnapshots, takeSnapshot, pruneSnapshots, maybeSnapshot, restoreSnapshot, snapshotDir,
  MAX_FILE_BYTES
};
