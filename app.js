/* ARC (Automated Routine Commander)
   id = SHA-256(NAME) mod 900 + 100  ->  always a 3-digit number (100-999)

   Part 1: pure logic (hashing, validation, suggestions)
   Part 2: the page (storage, rendering, dialogs, export/import) */

/* ================= Part 1: pure logic ================= */

const ID_MIN = 100;
const ID_SPAN = 900;                 // 100..999
const NAME_RE = /^[A-Z0-9]{2,16}$/;
const STATUSES = ['ACTIVE', 'IDLE', 'DEACTIVATED'];

const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

// Pure-JS SHA-256 so the page works when opened straight from a folder.
function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const len = data.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(data);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((len * 8) / 0x100000000));
  view.setUint32(padded.length - 4, (len * 8) >>> 0);

  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Uint32Array(64);

  for (let off = 0; off < padded.length; off += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(off + t * 4);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA_K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return h.map(x => x.toString(16).padStart(8, '0')).join('');
}

function normalizeName(raw) { return String(raw || '').trim().toUpperCase(); }

function hashId(name) {
  const n = BigInt('0x' + sha256Hex(normalizeName(name)));
  return Number(n % BigInt(ID_SPAN)) + ID_MIN;
}

function nameProblem(name) {
  if (!name) return 'Enter a protocol name.';
  if (/\s/.test(name)) return 'Use one word, or an abbreviation such as SLEEP8.';
  if (!NAME_RE.test(name)) return 'Use 2 to 16 letters or numbers, with no symbols.';
  return '';
}

// Returns the existing protocol that blocks this name, or null.
function findClash(name, book) {
  const id = hashId(name);
  return book.find(p => p.id === id || p.name === name) || null;
}

// Three alternative single-word names whose ids are free.
function suggestNames(name, book, count = 3) {
  const usedIds = new Set(book.map(p => p.id));
  const usedNames = new Set(book.map(p => p.name));

  const base = normalizeName(name).replace(/[^A-Z0-9]/g, '');
  const letters = base.replace(/[0-9]/g, '');
  const consonants = letters.replace(/[AEIOU]/g, '');
  const stems = [...new Set([base, letters, consonants, base.slice(0, 4)])].filter(s => s.length >= 2);

  const candidates = [];
  stems.forEach(s => candidates.push(s));
  ['X', '2', 'Z', '1', '7', 'PRO', 'V2', 'A', 'B'].forEach(suf => stems.forEach(s => candidates.push(s + suf)));
  ['MY', 'X', 'Z'].forEach(pre => stems.forEach(s => candidates.push(pre + s)));
  for (let i = 3; i < 60; i++) candidates.push(base + i);

  const out = [];
  const seen = new Set();
  for (const c of candidates) {
    if (seen.has(c)) continue;
    seen.add(c);
    if (!NAME_RE.test(c) || usedNames.has(c) || usedIds.has(hashId(c))) continue;
    out.push({ name: c, id: hashId(c) });
    if (out.length === count) break;
  }
  return out;
}

/* ---------- days, streaks, reviews, tags ---------- */

const SCHEMA_VERSION = 2;
const REVIEW_DAYS = 30;
const TAG_RE = /^[a-z0-9-]{1,24}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
// A protocol's reminders: up to 3 times a day, space-separated, e.g. "07:00 21:00".
const REMIND_RE = /^([01]\d|2[0-3]):[0-5]\d( ([01]\d|2[0-3]):[0-5]\d){0,2}$/;
const MAX_TIMES = 3;
const remindTimes = r => (typeof r === 'string' && REMIND_RE.test(r) ? [...new Set(r.split(' '))].sort() : []);
const NOTE_MAX = 200;           // characters in one day's note
const MAX_TEXT = 20000;
const MAX_TAGS = 20;
const MAX_LOG = 1100;
const DAY_MS = 86400000;

function pad(n) { return String(n).padStart(2, '0'); }

// Local calendar day, e.g. 2026-11-29.
function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Phone app: one automatic backup file per day in Documents/ARC, the newest `keep` kept.
const BACKUP_RE = /^arc-backup-\d{8}\.json$/;
const backupName = (d = new Date()) => `arc-backup-${dayKey(d).replace(/-/g, '')}.json`;
const oldBackups = (names, keep) => names.filter(n => BACKUP_RE.test(n)).sort().reverse().slice(keep);

function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}

// Longest run of consecutive done days ever, and how many of the 30 days ending `today` were done.
function protocolStats(log, today) {
  const days = [...new Set(log || [])].filter(d => DAY_RE.test(d) && d <= today).sort();
  let best = 0, run = 0, prev = null;
  for (const d of days) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  const from = addDays(today, -29);
  return { best, last30: days.filter(d => d >= from).length };
}

// The history map: every day of the last `weeks` weeks (Monday first, ending today) with the
// names of the protocols done on it.
function historyDays(protocols, today, weeks = 53) {
  const byDay = {};
  for (const p of protocols || []) {
    for (const d of new Set(p.log || [])) if (DAY_RE.test(d) && d <= today) (byDay[d] = byDay[d] || []).push(p.name);
  }
  const [y, m, d] = today.split('-').map(Number);
  const monday = (new Date(y, m - 1, d).getDay() + 6) % 7;
  const start = addDays(today, -(monday + (weeks - 1) * 7));
  const days = [];
  for (let i = 0, day = start; day <= today; i++, day = addDays(start, i)) days.push({ day, names: byDay[day] || [] });
  return days;
}

// One day of history: what was done, and which ACTIVE protocols that existed then were not, with notes.
// shortcut: uses today's status, since the book keeps no status history; a protocol paused later counts as done-or-missed by today's state.
function dayDetail(protocols, day) {
  const done = [], missed = [];
  for (const p of protocols || []) {
    const note = (p.dayNotes || {})[day] || '';
    if ((p.log || []).includes(day)) done.push({ name: p.name, note });
    else if (p.status === 'ACTIVE' && dayKey(new Date(p.created)) <= day) missed.push({ name: p.name, note });
  }
  return { done, missed, total: done.length + missed.length };
}

// The weekly report: this week (Monday to today) beside the whole of last week, for each ACTIVE
// protocol. A day is due once the protocol exists; `pct` is null when nothing was due.
function weekReport(protocols, today) {
  const [y, m, d] = today.split('-').map(Number);
  const thisStart = addDays(today, -((new Date(y, m - 1, d).getDay() + 6) % 7));
  const lastStart = addDays(thisStart, -7), lastEnd = addDays(thisStart, -1);
  const pct = (done, due) => due ? Math.round((done / due) * 100) : null;
  const tally = (p, from, to) => {
    const made = dayKey(new Date(p.created)), log = new Set(p.log || []);
    let due = 0, done = 0;
    for (let day = from; day <= to && day <= today; day = addDays(day, 1)) {
      if (day < made) continue;
      due++;
      if (log.has(day)) done++;
    }
    return { done, due, pct: pct(done, due) };
  };
  const rows = (protocols || []).filter(p => p.status === 'ACTIVE')
    .map(p => ({ name: p.name, now: tally(p, thisStart, today), prev: tally(p, lastStart, lastEnd) }))
    .filter(r => r.now.due || r.prev.due)
    .sort((a, b) => (b.now.pct ?? -1) - (a.now.pct ?? -1) || a.name.localeCompare(b.name));
  const sum = key => {
    const done = rows.reduce((n, r) => n + r[key].done, 0), due = rows.reduce((n, r) => n + r[key].due, 0);
    return { done, due, pct: pct(done, due) };
  };
  const ranked = rows.filter(r => r.now.due), best = ranked[0] || null, low = ranked[ranked.length - 1];
  return {
    thisStart, lastStart, lastEnd, rows, now: sum('now'), prev: sum('prev'),
    best, worst: best && low.now.pct < best.now.pct ? low : null      // no "needs work" when all are level
  };
}

// The last 7 days, oldest first, ending `today`: which were done. For the week strip on Today.
function lastWeek(log, today) {
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i - 6);
    return { day, done: (log || []).includes(day) };
  });
}

// Consecutive done days ending today, or ending yesterday if today is not ticked yet.
function streak(log, today = dayKey()) {
  const done = new Set(log || []);
  let day = done.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (done.has(day)) { n++; day = addDays(day, -1); }
  return n;
}

// Phone notifications for the next `days` days: ACTIVE protocols with a reminder time, not muted,
// not done that day, still ahead of `now`. One alert per reminder time per day, plus one
// "Hold" alert when the user snoozed it. Ids: protocol id * 100 + time slot * 14 + day offset
// (so the first time keeps its old ids); 99 is the snooze.
// A snooze is { at, day }: it keeps its alert's day, so a Hold past midnight still counts for that day.
// shortcut: alerts stop after `days` days if the app is never opened; a native daily job would fix that.
const SNOOZE_SLOT = 99;
// Android fixes a channel's importance when it is first made, so a pop-up channel needs its own new id.
const REMIND_CHANNEL = 'reminders';
function phoneReminders(protocols, now = new Date(), days = 14, { muted = [], snoozed = {} } = {}) {
  const out = [];
  const off = new Set(muted);
  const live = (protocols || []).filter(p => p && p.status === 'ACTIVE' && remindTimes(p.remind).length && !off.has(p.id));
  const bodyOf = p => [p.trigger, p.working].map(s => String(s || '').split('\n').map(x => x.trim()).find(Boolean)).find(Boolean) || 'Time for this protocol.';
  const alert = (p, id, at, day) => ({
    id, title: `${p.id} ${p.name}`, body: bodyOf(p), actionTypeId: 'PROTOCOL', channelId: REMIND_CHANNEL,
    extra: { pid: p.id, day }, schedule: { at, allowWhileIdle: true }
  });
  for (const p of live) {
    const { at: when, day } = snoozed[p.id] || {};
    const at = new Date(when);
    if (at > now && DAY_RE.test(day || '') && !(p.log || []).includes(day)) out.push(alert(p, p.id * 100 + SNOOZE_SLOT, at, day));
  }
  for (let d = 0; d < days; d++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    const day = dayKey(date);
    for (const p of live) {
      if ((p.log || []).includes(day)) continue;
      remindTimes(p.remind).forEach((t, slot) => {
        const [h, m] = t.split(':').map(Number);
        const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m);
        if (at > now) out.push(alert(p, p.id * 100 + slot * 14 + d, at, day));
      });
    }
  }
  return out.slice(0, 400);   // Android allows an app 500 pending alarms; soonest days first
}

// The optional morning summary: one alert a day at `at` ("07:00") listing the active protocols
// not done that day. Ids 1 to 14 (day offset + 1), below every protocol's ids.
function summaryReminders(protocols, now = new Date(), days = 14, at = '') {
  if (!TIME_RE.test(at || '')) return [];
  const [h, m] = at.split(':').map(Number);
  const out = [];
  for (let d = 0; d < Math.min(days, 14); d++) {
    const when = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, h, m);
    const day = dayKey(when);
    const open = (protocols || []).filter(p => p && p.status === 'ACTIVE' && !(p.log || []).includes(day));
    if (when <= now || !open.length) continue;
    out.push({
      id: d + 1, title: `Today: ${open.length} protocol${open.length === 1 ? '' : 's'}`, channelId: REMIND_CHANNEL,
      body: open.map(p => p.name).join(', '), schedule: { at: when, allowWhileIdle: true }
    });
  }
  return out;
}

// Ticks made on the home-screen widget, { "2026-12-04": { "270": true } }, applied to the book's
// logs (true = done that day, false = undone). Returns how many protocols changed.
function applyWidgetTicks(book, ticks) {
  if (!ticks || typeof ticks !== 'object') return 0;
  let changed = 0;
  for (const [day, set] of Object.entries(ticks)) {
    if (!DAY_RE.test(day) || !set || typeof set !== 'object') continue;
    for (const [id, on] of Object.entries(set)) {
      const p = (book || []).find(x => x.id === Number(id));
      if (!p || typeof on !== 'boolean' || p.log.includes(day) === on) continue;
      p.log = on ? [...p.log, day].sort().slice(-MAX_LOG) : p.log.filter(d => d !== day);
      changed++;
    }
  }
  return changed;
}

// Day notes: { "2026-12-04": "slept late" }. Keeps real days and short text; the newest MAX_LOG.
function cleanNotes(n) {
  if (!n || typeof n !== 'object' || Array.isArray(n)) return {};
  const days = Object.keys(n).filter(d => DAY_RE.test(d) && typeof n[d] === 'string' && n[d].trim()).sort().slice(-MAX_LOG);
  return Object.fromEntries(days.map(d => [d, n[d].trim().slice(0, NOTE_MAX)]));
}

// True when release `tag` (e.g. "v1.3.0") is a higher x.y.z than `current` ("1.2.1").
function isNewer(tag, current) {
  const parts = v => String(v || '').replace(/^v/, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const a = parts(tag), b = parts(current);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return false;
}

function daysSince(iso, now = Date.now()) {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Infinity : Math.floor((now - t) / DAY_MS);
}

// A protocol is due for review when it has not been reviewed for 30 days. Deactivated ones never are.
function reviewDue(p, now = Date.now()) {
  if (p.status === 'DEACTIVATED') return false;
  return daysSince(p.reviewed || p.created, now) >= REVIEW_DAYS;
}

// "Health, #morning  deep-work" -> ['health', 'morning', 'deep-work']
function parseTags(text) {
  return [...new Set(String(text || '').toLowerCase()
    .split(/[\s,]+/).map(t => t.replace(/^#+/, '')).filter(Boolean))];
}

function tagsProblem(tags) {
  if (tags.length > MAX_TAGS) return `Use at most ${MAX_TAGS} tags.`;
  const bad = tags.find(t => !TAG_RE.test(t));
  return bad ? `Tag "${bad}" can only use letters, numbers and dashes (up to 24).` : '';
}

function isDate(s) { return typeof s === 'string' && s.length <= 40 && !Number.isNaN(Date.parse(s)); }
function text(s) { return typeof s === 'string' ? s.slice(0, MAX_TEXT) : ''; }

// One protocol from a file or an import, with every field checked. Returns null if it cannot be used.
function cleanEntry(p, now = new Date().toISOString()) {
  if (!p || typeof p !== 'object') return null;
  if (!Number.isInteger(p.id) || p.id < ID_MIN || p.id > 999) return null;
  if (typeof p.name !== 'string') return null;
  const name = normalizeName(p.name);
  if (nameProblem(name) || !STATUSES.includes(p.status)) return null;
  const created = isDate(p.created) ? p.created : now;
  const tags = Array.isArray(p.tags) ? [...new Set(p.tags.filter(t => typeof t === 'string' && TAG_RE.test(t)))].slice(0, MAX_TAGS) : [];
  const log = Array.isArray(p.log) ? [...new Set(p.log.filter(d => typeof d === 'string' && DAY_RE.test(d)))].sort().slice(-MAX_LOG) : [];
  return {
    id: p.id,
    name,
    status: p.status,
    working: text(p.working),
    rules: text(p.rules),
    trigger: text(p.trigger),
    doneWhen: text(p.doneWhen),
    notes: text(p.notes),
    tags,
    remind: remindTimes(p.remind).join(' '),
    created,
    reviewed: isDate(p.reviewed) ? p.reviewed : created,
    log,
    dayNotes: cleanNotes(p.dayNotes)
  };
}

// Keeps valid, unique entries and reports how many were dropped.
function cleanList(raw) {
  const seenIds = new Set(), seenNames = new Set(), list = [];
  const input = Array.isArray(raw) ? raw : [];
  input.forEach(p => {
    const e = cleanEntry(p);
    if (!e || seenIds.has(e.id) || seenNames.has(e.name)) return;
    seenIds.add(e.id);
    seenNames.add(e.name);
    list.push(e);
  });
  return { list, dropped: input.length - list.length };
}

/* ================= Part 2: the page ================= */

function startApp() {
  const LS_KEY = 'protocolBook.v1';     // fallback only, used when no server is running
  const API = '/api/book';
  const FILE_NAME = 'protocol-book.json';
  const $ = id => document.getElementById(id);
  const bridge = window.bookStore || null;   // present only inside the desktop app
  // Android app only: a second copy of the book in the app's Preferences (see restoreFromMirror).
  const prefs = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Preferences;
  // Android app only: a short vibration that answers a tap. Never blocks or fails anything.
  const haptics = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics;
  function buzz(style = 'LIGHT') { if (haptics) haptics.impact({ style }).catch(() => {}); }
  let dataPath = '';                         // full path of the data file, when known

  let book = [];
  let mode = 'browser';                 // 'file' (server or desktop) or 'browser' (fallback)
  let view = 'today';
  let justDone = null;     // the protocol just ticked, so its row glows once
  let lastDone = null;     // done count at the last Today render, so the count pulses when it rises
  let saveChain = Promise.resolve();    // writes happen one after another, in order
  let pending = null;                   // add/edit waiting on a collision choice
  let deleteTarget = null;
  let editTarget = null;
  let undo = null;                      // { entry, timer } for the last delete
  let today = dayKey();

  /* ---------- helpers ---------- */

  function el(tag, props = {}, ...kids) {
    const node = document.createElement(tag);
    Object.entries(props).forEach(([k, v]) => {
      if (v === undefined || v === null || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    kids.forEach(k => { if (k !== null && k !== undefined && k !== false) node.append(k); });
    return node;
  }

  function stamp(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return 'unknown';
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function clock() {
    const d = new Date();
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  function ago(iso) {
    const n = daysSince(iso);
    if (n === Infinity) return 'never';
    if (n <= 0) return 'today';
    if (n === 1) return 'yesterday';
    return `${n} days ago`;
  }
  function label(status) { return status.charAt(0) + status.slice(1).toLowerCase(); }
  function lines(s) { return String(s || '').split('\n').map(x => x.trim()).filter(Boolean); }
  function bookWithout(id) { return book.filter(p => p.id !== id); }
  function keyOf(list) { return JSON.stringify([...list].sort((a, b) => a.id - b.id)); }
  function isDone(p) { return p.log.includes(today); }

  // Types `text` into `node` letter by letter (the animation is in style.css, .typed .ch).
  // The full text is in the DOM at once, so screen readers and tests read it whole.
  const TYPE_MS = 22;
  function typeIn(node, text) {
    node.classList.add('typed');
    node.replaceChildren(...[...text].map((c, i) => {
      const ch = el('span', { class: 'ch', text: c });
      ch.style.setProperty('--i', i);          // CSSOM, allowed by the page's style-src policy
      return ch;
    }));
    return node;
  }

  let greeted = false;
  // The line under the title: types itself on open, then stays current without retyping.
  function greet() {
    const h = new Date().getHours();
    const hello = h < 5 ? 'Working late.' : h < 12 ? 'Good morning.' : h < 17 ? 'Good afternoon.' : 'Good evening.';
    const active = book.filter(p => p.status === 'ACTIVE');
    const done = active.filter(isDone).length;
    const line = !active.length ? `${hello} No protocols online yet. Add your first one below.`
      : done === active.length ? `${hello} All ${active.length} protocols complete today.`
      : `${hello} ${done} of ${active.length} protocols complete today.`;
    const node = $('greeting');
    if (node.textContent === line) return;
    if (greeted) { node.classList.remove('typed'); node.textContent = line; } else typeIn(node, line);
    greeted = true;
  }

  let toastTimer;
  function toast(msg, action) {
    const t = $('toast');
    t.replaceChildren(typeIn(el('span'), msg));
    if (action) {
      t.append(el('button', { type: 'button', class: 'toast-action', text: action.label, onclick: () => { hideToast(); action.run(); } }));
    }
    t.classList.toggle('has-action', !!action);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, (action ? 8000 : 3200) + msg.length * TYPE_MS);   // time to read after typing
  }
  function hideToast() { $('toast').classList.remove('show', 'has-action'); }

  /* ---------- saving ---------- */

  function setSync(state, detail) {
    const node = $('syncStatus');
    node.dataset.state = state;
    node.title = dataPath;
    node.textContent = {
      loading: 'Connecting to the file…',
      saving: `Saving to ${FILE_NAME}…`,
      saved: `Saved to ${FILE_NAME}${detail ? ' · ' + detail : ''}`,
      error: `Could not write ${FILE_NAME}.${bridge ? '' : ' Is the server still running?'}`,
      browser: detail || 'Saving in this browser only. Start the server to save to a file.'
    }[state];
  }

  function payload() {
    return { book: 'Protocol Book', version: SCHEMA_VERSION, protocols: [...book].sort((a, b) => a.id - b.id) };
  }

  // Called after every action. In file mode this rewrites protocol-book.json.
  function saveBook() {
    if (mode === 'blocked') {
      toast('Not saved: the book file cannot be opened right now. Fix it, then switch back to this window.');
      return;
    }
    syncPhoneReminders();
    if (mode === 'browser') {
      const json = JSON.stringify(book);
      try { localStorage.setItem(LS_KEY, json); }
      catch (err) { toast('Could not save in this browser. Use Export JSON to keep your book.'); }
      if (prefs) prefs.set({ key: LS_KEY, value: json }).catch(err => toast(`Backup copy not saved: ${err.message}`));
      autoBackup();
      return;
    }
    const data = payload();
    setSync('saving');
    saveChain = saveChain
      .then(() => writeStore(data))
      .then(() => setSync('saved', clock()))
      .catch(err => {
        setSync('error');
        toast(`Not saved: ${err.message}`);
      });
  }

  // Two ways to reach the file: the desktop bridge, or the local server (server.py).
  async function readStore() {
    if (bridge) {
      const r = await bridge.load();
      if (r.file) dataPath = r.file;
      if (!r.data || !Array.isArray(r.data.protocols)) throw new Error('unexpected file shape');
      return r.data.protocols;
    }
    const r = await fetch(API, { cache: 'no-store' });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'read failed');
    if (!Array.isArray(data.protocols)) throw new Error('unexpected file shape');
    return data.protocols;
  }

  async function writeStore(data) {
    if (bridge) return bridge.save(data);
    const r = await fetch(API, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'write failed');
    return j;
  }

  // The page's storage is the main copy; Preferences holds a mirror. If the main copy comes back
  // missing (a WebView data reset) the book is restored from the mirror, never the other way round.
  async function restoreFromMirror() {
    try {
      const local = localStorage.getItem(LS_KEY);
      const { value } = await prefs.get({ key: LS_KEY });
      if (local === null && value) {
        localStorage.setItem(LS_KEY, value);
        toast('Book restored from the backup copy on this phone.');
      } else if (local !== null && local !== value) {
        await prefs.set({ key: LS_KEY, value: local });       // first run with the mirror, or it fell behind
      }
    } catch (err) {
      toast(`Backup copy not checked: ${err.message}`);
    }
  }

  // The home-screen widget never writes the book: it leaves its ticks under WIDGET_KEY, and they
  // join the book here, when ARC opens or comes back to the front.
  // shortcut: a widget tap in the instant between get and remove is lost; widen to a merge if it is ever seen.
  const WIDGET_KEY = 'protocolBook.widgetTicks';
  async function takeWidgetTicks() {
    if (!prefs || mode !== 'browser') return;
    try {
      const { value } = await prefs.get({ key: WIDGET_KEY });
      if (!value) return;
      await prefs.remove({ key: WIDGET_KEY });
      if (applyWidgetTicks(book, JSON.parse(value))) { saveBook(); render(); }
    } catch (err) {
      toast(`Ticks from the widget not read: ${err.message}`);
    }
  }

  function loadBrowser() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (err) {
      return [];
    }
  }

  // If the file changes outside the page (hand edit, restore, new folder), pick it up.
  async function resync(force = false) {
    if (mode === 'blocked') { await init(); return; }      // try the file again
    if (mode !== 'file') return;
    await saveChain;
    if (!force && $('syncStatus').dataset.state === 'error') { saveBook(); return; }   // retry the failed write
    try {
      const { list } = cleanList(await readStore());
      if (keyOf(list) !== keyOf(book)) {
        book = list;
        render();
        toast('Book reloaded from the file.');
      }
      setSync('saved', 'loaded');
    } catch (err) {
      setSync('error');
      toast(err.message);
    }
  }
  window.addEventListener('focus', () => resync());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { resync(); takeWidgetTicks().then(syncPhoneReminders); } });
  if (bridge && bridge.onChanged) bridge.onChanged(() => resync(true));
  if (bridge && bridge.onShow) bridge.onShow(v => showView(v));

  // A new day unticks everything, even if the window stays open overnight.
  setInterval(() => {
    if (dayKey() !== today) { today = dayKey(); render(); }
  }, 30 * 1000);

  /* ---------- views ---------- */

  function showView(v) {
    const from = view;
    view = v;
    document.querySelectorAll('[data-view-tab]').forEach(tab => {
      const on = tab.dataset.viewTab === v;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    $('todayView').hidden = v !== 'today';
    $('bookView').hidden = v !== 'book';
    if (from !== v) {
      buzz();
      // The book sits right of Today, so it slides in from the right, Today from the left.
      replay($(v === 'today' ? 'todayView' : 'bookView'), v === 'book' ? 'enter-from-right' : 'enter-from-left');
    }
    render();
  }

  // Restarts a one-off CSS animation on `node` (style.css says what each class does).
  function replay(node, cls) {
    node.classList.remove(cls);
    void node.offsetWidth;                       // forget the last run, so it plays again
    node.classList.add(cls);
    node.addEventListener('animationend', () => node.classList.remove(cls), { once: true });
  }
  document.querySelectorAll('[data-view-tab]').forEach(tab => {
    tab.addEventListener('click', () => showView(tab.dataset.viewTab));
    tab.addEventListener('keydown', ev => {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
      const next = tab.dataset.viewTab === 'today' ? 'book' : 'today';
      showView(next);
      document.querySelector(`[data-view-tab="${next}"]`).focus();
    });
  });

  function render() {
    const due = book.filter(p => reviewDue(p)).length;
    $('reviewBadge').textContent = due ? String(due) : '';
    $('reviewBadge').hidden = !due;
    const active = book.filter(p => p.status === 'ACTIVE');
    const done = active.filter(isDone).length;
    $('todayBadge').textContent = active.length ? `${done}/${active.length}` : '';
    greet();
    if (view === 'today') renderToday(); else renderBook();
    justDone = null;
  }

  /* ---------- Today ---------- */

  function renderToday() {
    const d = new Date();
    $('todayDate').textContent = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

    const active = book.filter(p => p.status === 'ACTIVE')
      .sort((a, b) => (a.remind || '99') < (b.remind || '99') ? -1 : (a.remind || '99') > (b.remind || '99') ? 1 : a.id - b.id);
    const done = active.filter(isDone).length;

    if (lastDone !== null && done > lastDone) replay($('todayProgress'), 'bump');
    lastDone = done;
    $('todayProgress').textContent = active.length
      ? (done === active.length ? `All ${active.length} done. Well kept.` : `${done} of ${active.length} done`)
      : '';
    const bar = $('todayBar');
    bar.max = Math.max(active.length, 1);
    bar.value = done;
    bar.hidden = !active.length;

    $('todayList').replaceChildren(...active.map(todayNode));
    $('todayEmpty').hidden = active.length > 0;
    renderHistory();
    renderWeek();

    const due = book.filter(p => reviewDue(p)).sort((a, b) => a.id - b.id);
    $('reviewSection').hidden = due.length === 0;
    $('reviewList').replaceChildren(...due.map(p =>
      el('li', { class: 'review-row' },
        el('span', { class: 'review-id', text: String(p.id) }),
        el('span', { class: 'review-name', text: p.name }),
        el('span', { class: 'review-when', text: `reviewed ${ago(p.reviewed || p.created)}` }),
        el('button', { type: 'button', class: 'link-action', text: 'Open', onclick: () => openInBook(p) }),
        el('button', { type: 'button', class: 'btn small', text: 'Mark reviewed', onclick: () => markReviewed(p.id) })
      )
    ));
  }

  function todayNode(p) {
    const done = isDone(p);
    const s = streak(p.log, today);
    const box = el('input', { type: 'checkbox', id: `done-${p.id}`, class: 'done-box' });
    box.checked = done;
    box.addEventListener('change', () => toggleDone(p.id, box.checked));

    const meta = [];
    if (p.remind && notify) {
      const on = !mutedIds().includes(p.id);
      meta.push(el('button', {
        type: 'button', class: 'chip bell' + (on ? '' : ' off'), 'aria-pressed': String(on),
        'aria-label': `Notification for ${p.name} at ${remindTimes(p.remind).join(', ')}: ${on ? 'on' : 'off'}`,
        text: `${on ? '🔔' : '🔕'} ${remindTimes(p.remind).join(' · ')}`, onclick: () => toggleMute(p.id)
      }));
    } else if (p.remind) meta.push(el('span', { class: 'chip', text: remindTimes(p.remind).join(' · ') }));
    if (s > 0) meta.push(el('span', { class: 'chip streak', text: `${s}-day streak` }));
    meta.push(el('button', {
      type: 'button', class: 'chip note-btn' + (p.dayNotes[today] ? ' has-note' : ''),
      'aria-label': `${p.dayNotes[today] ? 'Edit' : 'Add'} today's note for ${p.name}`,
      text: p.dayNotes[today] ? '✎ Note' : '✎ Add note', onclick: () => askNote(p)
    }));
    const steps = lines(p.working);
    if (steps.length > 1) {
      const ticked = stepsTicked(p).filter(t => steps.includes(t)).length;
      const open = openSteps.has(p.id);
      meta.push(el('button', {
        type: 'button', class: 'chip steps-toggle', 'aria-expanded': String(open), 'aria-controls': `steps-${p.id}`,
        text: `Steps ${done ? steps.length : ticked}/${steps.length}`,
        onclick: () => { if (open) openSteps.delete(p.id); else openSteps.add(p.id); render(); }
      }));
    }

    const li = el('li', { class: 'today-item' + (done ? ' done' : '') + (p.id === justDone ? ' just-done' : ''), 'data-id': String(p.id) },
      box,
      el('label', { for: `done-${p.id}`, class: 'today-main' },
        el('span', { class: 'today-title' },
          el('span', { class: 'today-id', text: String(p.id) }),
          el('span', { class: 'today-name', text: p.name })
        ),
        p.trigger ? el('span', { class: 'today-line' }, el('b', { text: 'When ' }), lines(p.trigger).join(' · ')) : null,
        p.doneWhen ? el('span', { class: 'today-line' }, el('b', { text: 'Done when ' }), lines(p.doneWhen).join(' · ')) : null,
        !p.trigger && !p.doneWhen && lines(p.working)[0] ? el('span', { class: 'today-line', text: lines(p.working)[0] }) : null,
        weekStrip(p)
      ),
      el('span', { class: 'today-meta' }, ...meta),
      stepList(p),
      p.dayNotes[today] ? el('p', { class: 'today-note', text: p.dayNotes[today] }) : null
    );
    addSwipe(li, p);
    return li;
  }

  // A square per day for the past year, brighter the more protocols were done; tap one to see them.
  function renderHistory() {
    const days = historyDays(book, today);
    const most = Math.max(1, ...days.map(d => d.names.length));
    const doneDays = days.filter(d => d.names.length).length;
    const ticks = days.reduce((n, d) => n + d.names.length, 0);
    $('historySection').hidden = !book.length;
    $('historySummary').textContent = `${ticks} done on ${doneDays} days in the past year`;
    const grid = $('historyGrid');
    grid.setAttribute('aria-label', `History: ${ticks} protocols done on ${doneDays} days in the past year`);
    grid.replaceChildren(...days.map(({ day, names }) => el('span', {
      class: 'h-day' + (day === today ? ' is-today' : ''),
      'data-day': day,
      'data-level': String(names.length ? Math.ceil((names.length / most) * 4) : 0),
      title: `${day}: ${names.length} done`
    })));
    grid.scrollLeft = grid.scrollWidth;          // newest weeks in view, older ones a swipe away
    showHistoryDay(historyPick);
  }
  // This week against last week: the overall rate, the best and weakest protocol, and a bar for each.
  function renderWeek() {
    const r = weekReport(book, today);
    $('weekSection').hidden = !r.rows.length;
    if (!r.rows.length) return;
    const short = day => new Date(day + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    const change = (now, prev) => now === null || prev === null ? '' : now > prev ? `▲ ${now - prev}` : now < prev ? `▼ ${prev - now}` : '=';
    const vs = change(r.now.pct, r.prev.pct);
    $('weekSummary').textContent = `${short(r.thisStart)} – ${short(today)}: ${r.now.pct ?? 0}% done` +
      (r.prev.pct === null ? '' : ` · ${vs} vs last week (${r.prev.pct}%)`);
    $('weekPicks').replaceChildren(
      r.best ? el('span', { class: 'wk-best', text: `Best: ${r.best.name} ${r.best.now.pct}%` }) : '',
      r.worst ? el('span', { class: 'wk-worst', text: `Needs work: ${r.worst.name} ${r.worst.now.pct}%` }) : '');
    $('weekList').replaceChildren(...r.rows.map(({ name, now, prev }) => {
      const d = change(now.pct, prev.pct);
      return el('li', { class: 'wk-row', 'data-name': name },
        el('span', { class: 'wk-name', text: name }),
        el('progress', { class: 'wk-bar', max: String(Math.max(now.due, 1)), value: String(now.done), 'aria-label': `${name}: ${now.done} of ${now.due} days this week` }),
        el('span', { class: 'wk-count', text: `${now.done}/${now.due}` }),
        el('span', { class: 'wk-change' + (d.startsWith('▲') ? ' up' : d.startsWith('▼') ? ' down' : ''),
          title: prev.pct === null ? 'Nothing due last week' : `Last week ${prev.done}/${prev.due} (${prev.pct}%)`, text: d || 'new' }));
    }));
  }

  // The tapped day stays open below the map (and follows ticks) until it is tapped again.
  let historyPick = '';
  function showHistoryDay(day) {
    historyPick = day;
    const box = $('historyDay');
    $('historyGrid').querySelectorAll('.h-day').forEach(c => c.classList.toggle('is-picked', c.dataset.day === day));
    box.hidden = !day;
    if (!day) return box.replaceChildren();
    const { done, missed, total } = dayDetail(book, day);
    const when = new Date(day + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const row = (ok, { name, note }) => el('li', { class: ok ? 'hd-done' : 'hd-missed' },
      el('span', { class: 'hd-mark', 'aria-label': ok ? 'done' : 'not done', text: ok ? '✓' : '✗' }),
      el('span', { class: 'hd-name', text: name }),
      note ? el('span', { class: 'hd-note', text: note }) : '');
    box.replaceChildren(
      el('h3', { class: 'hd-title' }, el('span', { text: when }), el('span', { class: 'hd-count', text: `${done.length} of ${total} done` })),
      total ? el('ul', { class: 'hd-list' }, ...done.map(x => row(true, x)), ...missed.map(x => row(false, x)))
        : el('p', { class: 'hd-empty', text: 'No active protocols yet on this day.' }));
  }
  $('historyGrid').addEventListener('click', ev => {
    const cell = ev.target.closest('.h-day');
    if (cell) showHistoryDay(cell.dataset.day === historyPick ? '' : cell.dataset.day);
  });

  // A short note on how today went, kept per protocol per day in the book (so exports carry it).
  let noteTarget = null;
  function askNote(p) {
    noteTarget = p.id;
    $('noteTitle').textContent = `Note for ${p.name}, today`;
    $('noteText').value = p.dayNotes[today] || '';
    $('noteDialog').showModal();
    $('noteText').focus();
  }
  $('cancelNote').addEventListener('click', () => $('noteDialog').close());
  $('noteForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const p = book.find(x => x.id === noteTarget);
    $('noteDialog').close();
    if (!p) return;
    const note = $('noteText').value.trim().slice(0, NOTE_MAX);
    const notes = { ...p.dayNotes };
    if (note) notes[today] = note; else delete notes[today];
    p.dayNotes = cleanNotes(notes);
    saveBook();
    render();
    toast(note ? `Note saved for ${p.name}.` : `Note removed from ${p.name}.`);
  });

  // Steps: each line of Working is a step to tick today; the last one marks the protocol done.
  // Ticks are kept for today only, on this device, beside the book (not in it).
  const STEPS_KEY = 'protocolBook.steps';       // { id: { day, done: [step text] } }
  const openSteps = new Set();                   // rows whose checklist is open
  function stepsTicked(p) {
    const s = stored(STEPS_KEY, {})[p.id];
    return s && s.day === today && Array.isArray(s.done) ? s.done : [];
  }
  function tickStep(p, step, on) {
    const all = stored(STEPS_KEY, {});
    for (const id of Object.keys(all)) if (!all[id] || all[id].day !== today) delete all[id];   // yesterday's ticks go
    const done = new Set(stepsTicked(p));
    if (on) done.add(step); else done.delete(step);
    all[p.id] = { day: today, done: [...done] };
    localStorage.setItem(STEPS_KEY, JSON.stringify(all));
    if (on && lines(p.working).every(x => done.has(x)) && !isDone(p)) toggleDone(p.id, true);
    else { if (on) buzz(); render(); }
  }
  function stepList(p) {
    const steps = lines(p.working);
    if (steps.length < 2 || !openSteps.has(p.id)) return null;
    const ticked = new Set(isDone(p) ? steps : stepsTicked(p));
    return el('ol', { class: 'today-steps', id: `steps-${p.id}` }, ...steps.map((step, i) => {
      const box = el('input', { type: 'checkbox', id: `step-${p.id}-${i}`, class: 'done-box step-box' });
      box.checked = ticked.has(step);
      box.disabled = isDone(p);                 // done is done; untick the protocol to redo steps
      box.addEventListener('change', () => tickStep(p, step, box.checked));
      return el('li', {}, box, el('label', { for: box.id, text: step }));
    }));
  }

  // Seven squares, oldest on the left, today on the right; filled for the days it was done.
  function weekStrip(p) {
    const week = lastWeek(p.log, today);
    const n = week.filter(d => d.done).length;
    return el('span', { class: 'week', role: 'img', 'aria-label': `Done ${n} of the last 7 days` },
      ...week.map(d => el('span', { class: 'week-day' + (d.done ? ' on' : '') + (d.day === today ? ' is-today' : ''), title: d.day })));
  }

  // Swipe on a Today row: right marks it done (or undoes it), left holds its reminder
  // 5 minutes, like the notification buttons. Touch only; the tick box still does it all.
  const SWIPE_PX = 90;
  let swipeEnded = 0;
  function addSwipe(li, p) {
    const canHold = () => !!(notify && p.remind && !isDone(p));
    let start = null;
    li.addEventListener('pointerdown', ev => {
      if (ev.pointerType === 'mouse' || ev.target.closest('button, .today-steps, .today-note')) return;
      start = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
    });
    li.addEventListener('pointermove', ev => {
      if (!start || ev.pointerId !== start.id) return;
      const x = ev.clientX - start.x, y = ev.clientY - start.y;
      if (!li.classList.contains('swiping')) {
        if (Math.abs(y) > 10 && Math.abs(y) > Math.abs(x)) { start = null; return; }   // a scroll, not a swipe
        if (Math.abs(x) < 10) return;
        li.classList.add('swiping');
        if (li.setPointerCapture) li.setPointerCapture(ev.pointerId);
      }
      const dx = x < 0 && !canHold() ? x / 4 : x;   // drags stiffly where there is nothing to do
      li.style.transform = `translateX(${dx}px)`;
      const next = dx > SWIPE_PX ? (isDone(p) ? 'undo' : 'done') : dx < -SWIPE_PX ? 'hold' : '';
      if (next && next !== li.dataset.swipe) buzz();       // the moment letting go would act
      li.dataset.swipe = next;
    });
    const end = () => {
      if (!start) return;
      start = null;
      if (!li.classList.contains('swiping')) return;
      const act = li.dataset.swipe;
      li.classList.remove('swiping');
      li.style.transform = '';
      delete li.dataset.swipe;
      swipeEnded = Date.now();
      if (act === 'done' || act === 'undo') toggleDone(p.id, act === 'done');
      else if (act === 'hold') holdProtocol(p, today);
    };
    li.addEventListener('pointerup', end);
    li.addEventListener('pointercancel', end);
  }
  // Lifting the finger after a swipe would also click the row and flip the box back.
  $('todayList').addEventListener('click', ev => {
    if (Date.now() - swipeEnded < 400) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);

  function toggleDone(id, on, day = today) {
    const p = book.find(x => x.id === id);
    if (!p) return;
    const has = p.log.includes(day);
    if (on && !has) { p.log = [...p.log, day].sort().slice(-MAX_LOG); justDone = id; buzz('MEDIUM'); }
    if (!on && has) p.log = p.log.filter(d => d !== day);
    saveBook();
    render();
    if (on) {
      const active = book.filter(x => x.status === 'ACTIVE');
      if (active.every(isDone)) toast('Every active protocol is done today.');
    }
  }

  function markReviewed(id) {
    const p = book.find(x => x.id === id);
    if (!p) return;
    p.reviewed = new Date().toISOString();
    saveBook();
    render();
    toast(`${p.name} marked as reviewed.`);
  }

  function openInBook(p) {
    $('search').value = p.name;
    document.querySelector('input[name="filter"][value="ALL"]').checked = true;
    showView('book');
  }

  /* ---------- Book ---------- */

  function renderBook() {
    const filter = document.querySelector('input[name="filter"]:checked').value;
    const q = $('search').value.trim().toLowerCase().replace(/^#/, '');

    const shown = book
      .filter(p => filter === 'ALL' || (filter === 'REVIEW' ? reviewDue(p) : p.status === filter))
      .filter(p => !q || String(p.id).includes(q) || p.name.toLowerCase().includes(q) || p.tags.some(t => t.includes(q)))
      .sort((a, b) => a.id - b.id);

    const count = s => book.filter(p => p.status === s).length;
    $('counts').textContent =
      `${book.length} total · ${count('ACTIVE')} active · ${count('IDLE')} idle · ${count('DEACTIVATED')} deactivated`;

    $('list').replaceChildren(...shown.map(entryNode));

    const empty = $('empty');
    if (shown.length === 0) {
      empty.hidden = false;
      empty.textContent = book.length === 0
        ? 'The book is empty. Add your first protocol with the New protocol form.'
        : filter === 'REVIEW' && !q ? 'Nothing is due for review.' : 'No protocols match this filter.';
    } else {
      empty.hidden = true;
    }
  }

  function textBlock(title, value, cls) {
    if (!value) return null;
    return [el('p', { class: 'entry-label', text: title }), el('p', { class: cls || 'entry-working', text: value })];
  }

  function entryNode(p) {
    const rules = lines(p.rules);
    const due = reviewDue(p);
    const s = streak(p.log, today);

    const statusPicker = el('div', { class: 'segmented small', role: 'radiogroup', 'aria-label': `Status of ${p.name}` },
      ...STATUSES.map(st => {
        const input = el('input', { type: 'radio', name: `status-${p.id}`, value: st });
        input.checked = p.status === st;
        input.addEventListener('change', () => setStatus(p.id, st));
        return el('label', {}, input, el('span', { text: label(st) }));
      })
    );

    const facts = [];
    if (p.remind) facts.push(`Reminder ${remindTimes(p.remind).join(', ')}`);
    if (s > 0) facts.push(`${s}-day streak`);
    const st = protocolStats(p.log, today);
    if (st.best > 0) facts.push(`Best streak ${st.best}`, `${st.last30} of the last 30 days`);
    facts.push(`Reviewed ${ago(p.reviewed || p.created)}`);

    return el('article', { class: 'entry', 'data-status': p.status, 'data-id': String(p.id) },
      el('div', { class: 'spine' },
        el('span', { class: 'entry-id', text: String(p.id) }),
        el('span', { class: 'spine-status', text: label(p.status) })
      ),
      el('div', { class: 'entry-body' },
        el('div', { class: 'entry-head' },
          el('h3', { class: 'entry-name', text: p.name }),
          due ? el('span', { class: 'badge-review', text: 'Review due' }) : null,
          el('span', { class: 'entry-created', text: `Created ${stamp(p.created)}` })
        ),
        p.tags.length ? el('p', { class: 'tags' }, ...p.tags.map(t => el('span', { class: 'tag', text: '#' + t }))) : null,
        ...(textBlock('When', p.trigger) || []),
        el('p', { class: 'entry-label', text: 'Working' }),
        p.working
          ? el('p', { class: 'entry-working', text: p.working })
          : el('p', { class: 'none', text: 'No working written.' }),
        ...(textBlock('Done when', p.doneWhen) || []),
        el('p', { class: 'entry-label', text: 'Rules' }),
        rules.length
          ? el('ul', { class: 'entry-rules' }, ...rules.map(r => el('li', { text: r })))
          : el('p', { class: 'none', text: 'No rules written.' }),
        ...(textBlock('Notes', p.notes, 'entry-working entry-notes') || []),
        el('p', { class: 'entry-facts', text: facts.join(' · ') }),
        el('div', { class: 'entry-foot' },
          statusPicker,
          el('div', { class: 'entry-actions' },
            due ? el('button', { type: 'button', class: 'link-action', text: 'Mark reviewed', onclick: () => markReviewed(p.id) }) : null,
            el('button', { type: 'button', class: 'link-action', text: 'Edit', onclick: () => askEdit(p) }),
            el('button', { type: 'button', class: 'link-danger', text: 'Delete', onclick: () => askDelete(p) })
          )
        )
      )
    );
  }

  /* ---------- status + delete (with undo) ---------- */

  function setStatus(id, status) {
    const p = book.find(x => x.id === id);
    if (!p) return;
    p.status = status;
    saveBook();
    render();
    toast(`${p.name} is now ${label(status).toLowerCase()}.`);
  }

  function askDelete(p) {
    deleteTarget = p;
    $('deleteMsg').replaceChildren(
      'This removes ', el('strong', { text: `${p.id} ${p.name}` }), ' from the book. You can undo it for a few seconds, and dated backups keep older copies.'
    );
    $('deleteDialog').showModal();
  }

  $('cancelDelete').addEventListener('click', () => $('deleteDialog').close());
  $('confirmDelete').addEventListener('click', () => {
    const target = deleteTarget;
    deleteTarget = null;
    $('deleteDialog').close();
    if (!target) return;
    book = book.filter(p => p.id !== target.id);
    saveBook();
    render();
    undo = { entry: target };
    toast(`${target.name} deleted.`, { label: 'Undo', run: undoDelete });
  });

  function undoDelete() {
    if (!undo) return;
    const e = undo.entry;
    undo = null;
    if (findClash(e.name, book)) { toast(`Cannot undo: ${e.name} or id ${e.id} is in use again.`); return; }
    book.push(e);
    saveBook();
    render();
    toast(`${e.name} is back.`);
  }

  document.addEventListener('keydown', ev => {
    const mod = ev.ctrlKey || ev.metaKey;
    if (!mod || ev.key.toLowerCase() !== 'z' || ev.shiftKey) return;
    const t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;   // keep normal text undo
    if (undo && $('toast').classList.contains('has-action')) { ev.preventDefault(); hideToast(); undoDelete(); }
  });

  /* ---------- live id preview ---------- */

  function previewInto(node, raw, scope = book) {
    const name = normalizeName(raw);
    node.className = 'id-preview';
    if (!name) { node.textContent = ''; return; }
    const problem = nameProblem(name);
    if (problem) { node.textContent = problem; node.classList.add('taken'); return; }
    const id = hashId(name);
    const clash = findClash(name, scope);
    if (clash) {
      node.textContent = clash.name === name
        ? `${name} already exists as id ${clash.id}.`
        : `Id ${id} is taken by ${clash.name}.`;
      node.classList.add('taken');
    } else {
      node.textContent = `Id ${id} is free.`;
      node.classList.add('free');
    }
  }

  $('name').addEventListener('input', () => {
    previewInto($('idPreview'), $('name').value);
    $('formError').textContent = '';
  });
  $('customName').addEventListener('input', () => previewInto($('customPreview'), $('customName').value, scopeBook()));

  // The book that a pending add/edit must not collide with.
  function scopeBook() {
    return pending && pending.mode === 'edit' ? bookWithout(pending.targetId) : book;
  }

  /* ---------- reading the shared fields from a form ---------- */

  function readFields(prefix) {
    const v = id => $(prefix + id).value;
    const tags = parseTags(v('Tags'));
    const typed = [v('Remind'), v('Remind2'), v('Remind3')].filter(Boolean);
    const times = [...new Set(typed)].sort();
    const fields = {
      trigger: v('Trigger').trim(),
      working: v('Working').trim(),
      doneWhen: v('DoneWhen').trim(),
      rules: v('Rules').trim(),
      notes: v('Notes').trim(),
      tags,
      remind: times.every(t => TIME_RE.test(t)) ? times.join(' ') : ''
    };
    const tooLong = Object.entries(fields).find(([, val]) => typeof val === 'string' && val.length > MAX_TEXT);
    const problem = tagsProblem(tags) ||
      (times.some(t => !TIME_RE.test(t)) ? 'Each reminder must be a time like 07:30.' : '') ||
      (tooLong ? `${tooLong[0]} is too long (max ${MAX_TEXT} characters).` : '');
    return { fields, problem };
  }

  function fillFields(prefix, p) {
    $(prefix + 'Trigger').value = p.trigger;
    $(prefix + 'Working').value = p.working;
    $(prefix + 'DoneWhen').value = p.doneWhen;
    $(prefix + 'Rules').value = p.rules;
    $(prefix + 'Notes').value = p.notes;
    $(prefix + 'Tags').value = p.tags.join(' ');
    const times = remindTimes(p.remind);
    ['Remind', 'Remind2', 'Remind3'].forEach((id, i) => { $(prefix + id).value = times[i] || ''; });
  }

  /* ---------- add a protocol ---------- */

  $('protocolForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const name = normalizeName($('name').value);
    const problem = nameProblem(name);
    if (problem) { $('formError').textContent = problem; $('name').focus(); return; }
    const { fields, problem: fieldProblem } = readFields('new');
    if (fieldProblem) { $('formError').textContent = fieldProblem; return; }

    pending = { mode: 'add', fields, status: document.querySelector('input[name="status"]:checked').value };

    const clash = findClash(name, book);
    if (clash) { openCollision(name, clash); return; }
    applyPending(name);
  });

  // Finishes an add or an edit once the final name is settled.
  function applyPending(name) {
    if (!pending) return;
    const now = new Date().toISOString();
    if (pending.mode === 'add') {
      book.push({
        id: hashId(name),
        name,
        status: pending.status,
        ...pending.fields,
        created: now,
        reviewed: now,
        log: [],
        dayNotes: {}
      });
      saveBook();
      render();
      $('protocolForm').reset();
      $('idPreview').textContent = 'Id appears here as you type.';
      $('idPreview').className = 'id-preview';
      toast(`Saved ${name} as id ${hashId(name)}.`);
      if (document.body.classList.contains('sheet-open')) setLayer(null); else $('name').focus();
    } else {
      const p = book.find(x => x.id === pending.targetId);
      if (p) {
        const renamed = p.name !== name;
        Object.assign(p, pending.fields, { name, id: hashId(name), reviewed: now });   // saving an edit counts as a review
        saveBook();
        render();
        toast(renamed ? `Renamed to ${name}. New id ${p.id}.` : `${name} updated.`);
      }
    }
    pending = null;
  }

  /* ---------- edit a protocol ---------- */

  function askEdit(p) {
    editTarget = p;
    $('editName').value = p.name;
    fillFields('edit', p);
    $('editError').textContent = '';
    updateEditPreview();
    $('editDialog').showModal();
  }

  function updateEditPreview() {
    const name = normalizeName($('editName').value);
    if (editTarget && name === editTarget.name) {
      $('editPreview').className = 'id-preview';
      $('editPreview').textContent = `Id stays ${editTarget.id}.`;
    } else {
      previewInto($('editPreview'), name, editTarget ? bookWithout(editTarget.id) : book);
    }
  }
  $('editName').addEventListener('input', () => { updateEditPreview(); $('editError').textContent = ''; });

  $('cancelEdit').addEventListener('click', () => { $('editDialog').close(); editTarget = null; });

  $('editForm').addEventListener('submit', ev => {
    ev.preventDefault();
    if (!editTarget) return;
    const name = normalizeName($('editName').value);
    const problem = nameProblem(name);
    if (problem) { $('editError').textContent = problem; $('editName').focus(); return; }
    const { fields, problem: fieldProblem } = readFields('edit');
    if (fieldProblem) { $('editError').textContent = fieldProblem; return; }

    pending = { mode: 'edit', targetId: editTarget.id, fields };
    $('editDialog').close();
    editTarget = null;

    const clash = findClash(name, bookWithout(pending.targetId));
    if (clash) { openCollision(name, clash); return; }
    applyPending(name);
  });

  /* ---------- collision dialog ---------- */

  function openCollision(name, clash) {
    $('collisionMsg').replaceChildren(
      clash.name === name
        ? el('span', {}, 'A protocol named ', el('strong', { text: name }), ` already exists (id ${clash.id}).`)
        : el('span', {}, el('strong', { text: name }), ` hashes to ${hashId(name)}, which `, el('strong', { text: clash.name }), ' already uses.')
    );

    const box = $('suggestions');
    const options = suggestNames(name, scopeBook(), 3);
    box.replaceChildren(...options.map(o =>
      el('button', { type: 'button', class: 'suggestion', onclick: () => chooseName(o.name) },
        el('span', { class: 's-name', text: o.name }),
        el('span', { class: 's-id', text: `id ${o.id}` })
      )
    ));
    if (options.length === 0) box.append(el('p', { text: 'No automatic suggestions fit. Type your own name below.' }));

    $('customName').value = '';
    $('customPreview').textContent = '';
    $('customPreview').className = 'id-preview';
    $('collisionDialog').showModal();
  }

  function chooseName(name) {
    $('collisionDialog').close();
    if (pending && pending.mode === 'add') $('name').value = name;
    applyPending(name);
  }

  $('useCustom').addEventListener('click', () => {
    const name = normalizeName($('customName').value);
    const problem = nameProblem(name);
    if (problem || findClash(name, scopeBook())) {
      previewInto($('customPreview'), name, scopeBook());
      $('customName').focus();
      return;
    }
    chooseName(name);
  });

  $('customName').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); $('useCustom').click(); }
  });

  $('cancelCollision').addEventListener('click', () => {
    $('collisionDialog').close();
    pending = null;
  });
  $('collisionDialog').addEventListener('cancel', () => { pending = null; });

  /* ---------- filter + search ---------- */

  document.querySelectorAll('input[name="filter"]').forEach(r => r.addEventListener('change', render));
  $('search').addEventListener('input', render);

  /* ---------- export + import ---------- */

  // Android's web view ignores download links, so the phone app writes the file itself
  // into the shared Documents/ARC folder, where Files, Drive or a USB cable can reach it.
  const phoneFiles = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
  async function savePhoneFile(filename, body) {
    try {
      if ((await phoneFiles.checkPermissions()).publicStorage !== 'granted' &&
          (await phoneFiles.requestPermissions()).publicStorage !== 'granted') {
        toast('Not exported: allow storage access for ARC in Android settings.');
        return;
      }
      await phoneFiles.writeFile({ path: `ARC/${filename}`, data: body, directory: 'DOCUMENTS', encoding: 'utf8', recursive: true });
      toast(`Exported to Documents/ARC/${filename}`);
    } catch (err) {
      toast(`Not exported: ${err.message}`);
    }
  }

  // Every save on the phone also writes today's backup file, outside the app, so a reinstall
  // or a wiped phone loses at most a day. Silent when it works; says so once when it cannot.
  const BACKUP_KEEP = 7;
  let backupChain = Promise.resolve();
  let backupWarned = false;
  function autoBackup() {
    if (!phoneFiles || !book.length) return;      // never let an empty book replace a good copy
    const body = JSON.stringify(Object.assign({ exported: new Date().toISOString() }, payload()), null, 2);
    backupChain = backupChain.then(async () => {
      await phoneFiles.writeFile({ path: `ARC/${backupName()}`, data: body, directory: 'DOCUMENTS', encoding: 'utf8', recursive: true });
      const { files } = await phoneFiles.readdir({ path: 'ARC', directory: 'DOCUMENTS' });
      for (const name of oldBackups(files.map(f => f.name), BACKUP_KEEP)) {
        await phoneFiles.deleteFile({ path: `ARC/${name}`, directory: 'DOCUMENTS' }).catch(() => {});   // a file from an old install may not be ours to delete
      }
    }).catch(err => {
      if (backupWarned) return;
      backupWarned = true;
      toast(`Daily backup not saved: ${err.message}. Use Export JSON to keep a copy.`);
    });
  }

  function download(filename, body, type) {
    if (phoneFiles) return savePhoneFile(filename, body);
    const url = URL.createObjectURL(new Blob([body], { type }));
    const a = el('a', { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function fileDate() {
    const d = new Date();
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  }

  $('exportJson').addEventListener('click', () => {
    const data = Object.assign({ exported: new Date().toISOString() }, payload());
    download(`arc-${fileDate()}.json`, JSON.stringify(data, null, 2), 'application/json');
    toast('Exported a copy as JSON.');
  });

  $('exportTxt').addEventListener('click', () => {
    const bar = '='.repeat(56);
    const thin = '-'.repeat(56);
    const out = ['ARC', `Exported ${stamp(new Date().toISOString())}`, `${book.length} protocols`, bar, ''];
    const block = (title, value, bullet = '') => {
      const l = lines(value);
      out.push(`${title}:`);
      (l.length ? l : ['(none)']).forEach(x => out.push(`  ${bullet}${x}`));
    };
    [...book].sort((a, b) => a.id - b.id).forEach(p => {
      out.push(`[${p.id}] ${p.name}`);
      out.push(`Status:   ${p.status}`);
      out.push(`Created:  ${stamp(p.created)}`);
      out.push(`Reviewed: ${stamp(p.reviewed)}`);
      if (p.remind) out.push(`Reminder: ${remindTimes(p.remind).join(', ')}`);
      if (p.tags.length) out.push(`Tags:     ${p.tags.map(t => '#' + t).join(' ')}`);
      out.push(`Streak:   ${streak(p.log, today)} days`);
      block('When', p.trigger);
      block('Working', p.working);
      block('Done when', p.doneWhen);
      block('Rules', p.rules, '- ');
      if (p.notes) block('Notes', p.notes);
      out.push(thin, '');
    });
    download(`arc-${fileDate()}.txt`, out.join('\n'), 'text/plain');
    toast('Exported a copy as TXT.');
  });

  $('importFile').addEventListener('change', async ev => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('too big');
      const r = mergeBackup(JSON.parse(await file.text()));
      if (r) toast(`Imported ${r.added}, skipped ${r.skipped}.`);
    } catch (err) {
      toast('That file is not a valid ARC backup (JSON).');
    }
  });

  // Adds the backup's protocols that are not in the book yet; never replaces or deletes one.
  // Returns the counts, or null when the file is from a newer ARC. Throws on a file that is not a book.
  function mergeBackup(data) {
    const incoming = Array.isArray(data) ? data : data && data.protocols;
    if (!Array.isArray(incoming)) throw new Error('shape');
    if (data && Number.isInteger(data.version) && data.version > SCHEMA_VERSION) {
      toast('That file was made by a newer version of ARC. Update the app first.');
      return null;
    }
    const { list } = cleanList(incoming);
    let added = 0;
    list.forEach(entry => {
      if (book.some(p => p.id === entry.id || p.name === entry.name)) return;
      book.push(entry);
      added++;
    });
    saveBook();
    render();
    return { added, skipped: incoming.length - added };
  }

  // Phone: bring back the newest daily backup without hunting for it in the file picker.
  if (phoneFiles) {
    $('restoreBackup').hidden = false;
    $('restoreBackup').addEventListener('click', async () => {
      let name;
      try {
        const { files } = await phoneFiles.readdir({ path: 'ARC', directory: 'DOCUMENTS' });
        name = files.map(f => f.name).filter(n => BACKUP_RE.test(n)).sort().pop();
        if (!name) throw new Error('none');
        const { data } = await phoneFiles.readFile({ path: `ARC/${name}`, directory: 'DOCUMENTS', encoding: 'utf8' });
        const r = mergeBackup(JSON.parse(data));
        if (r) toast(r.added ? `Restored ${r.added} from ${name}. ${r.skipped} already here.` : `Nothing to restore: everything in ${name} is already here.`);
      } catch (err) {
        // After a reinstall Android may hide the old app's files; the file picker can still reach them.
        toast(`${name ? `Could not open ${name}` : 'No backup found'}. Use Import JSON and pick arc-backup-….json in Documents/ARC.`);
      }
    });
  }

  /* ---------- version + updates (footer) ---------- */

  const RELEASES_API = 'https://api.github.com/repos/vishwa-10147/Protocol-book/releases/latest';
  let phoneVersion = '';       // set inside the Android app, from www/version.json

  async function showVersion() {
    if (window.Capacitor) {
      try {
        phoneVersion = (await (await fetch('version.json', { cache: 'no-store' })).json()).version;
        $('appVersion').textContent = `ARC v${phoneVersion}`;
        $('checkUpdates').hidden = false;
      } catch (err) { $('appVersion').textContent = 'ARC'; }
      return;
    }
    if (!bridge || !bridge.version) {
      $('appVersion').textContent = 'ARC · browser version';
      return;
    }
    try {
      $('appVersion').textContent = `ARC v${await bridge.version()}`;
      $('checkUpdates').hidden = false;
    } catch (err) { /* keep the plain name */ }
  }

  // Android can't replace itself silently: find the newest release's APK and hand it to the
  // phone's browser, which downloads it; Android then asks the user to install the update.
  async function checkPhoneUpdate() {
    const btn = $('checkUpdates');
    btn.disabled = true;
    btn.textContent = 'Checking…';
    try {
      const r = await fetch(RELEASES_API, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
      const rel = await r.json();
      const apk = (rel.assets || []).find(a => /\.apk$/i.test(a.name));
      if (!isNewer(rel.tag_name, phoneVersion)) { toast(`You have the newest version (v${phoneVersion}).`); return; }
      if (!apk || !/^https:\/\/github\.com\//.test(apk.browser_download_url)) {
        toast(`Version ${rel.tag_name} is out, but it has no Android file yet. Try again later.`);
        return;
      }
      if (confirm(`Version ${rel.tag_name} is available (you have v${phoneVersion}).\n\nDownload it now? Then open the file and tap Install. Your book is kept.`)) {
        location.href = apk.browser_download_url;   // Capacitor opens outside links in the phone's browser
      }
    } catch (err) {
      toast(`Update check failed: ${err.message}. Are you online?`);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Check for updates';
    }
  }

  $('checkUpdates').addEventListener('click', () => {
    if (window.Capacitor) { checkPhoneUpdate(); return; }
    bridge.checkForUpdates().catch(err => toast(`Update check failed: ${err.message}`));
  });
  showVersion();

  /* ---------- phone reminders (Android app only) ---------- */

  const notify = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
  const NOTIFY_KEY = 'protocolBook.phoneReminders';      // 'off' when the user turned them off
  const notifyOn = () => localStorage.getItem(NOTIFY_KEY) !== 'off';
  const TIP_KEY = 'protocolBook.batteryTipShown';
  const HOLD_MINUTES = 5;
  // Android attaches a notification's buttons when it is scheduled, so register them first.
  // The default channel only drops a silent line in the shade; reminders must pop up, ring and vibrate.
  let notifyChain = !notify ? Promise.resolve() : Promise.all([
    notify.createChannel({ id: REMIND_CHANNEL, name: 'Reminders', description: 'Protocol reminders at their set times',
      importance: 4, visibility: 1, vibration: true })
      .catch(err => toast(`Reminder channel not set: ${err.message}`)),
    notify.registerActionTypes({ types: [{ id: 'PROTOCOL', actions: [
      { id: 'ok', title: 'OK' }, { id: 'hold', title: `Hold ${HOLD_MINUTES} min` }, { id: 'cancel', title: 'Cancel' }
    ] }] }).catch(err => toast(`Notification buttons not set: ${err.message}`))
  ]);

  // Replaces every pending alert with a fresh plan, so ticks, edits and deletes take effect at once.
  function syncPhoneReminders() {
    if (!notify) return notifyChain;
    notifyChain = notifyChain.then(async () => {
      const { notifications } = await notify.getPending();
      if (notifications.length) await notify.cancel({ notifications: notifications.map(n => ({ id: n.id })) });
      const plan = notifyOn() ? [
        ...phoneReminders(book, new Date(), 14, { muted: mutedIds(), snoozed: snoozes() }),
        ...summaryReminders(book, new Date(), 14, localStorage.getItem(SUMMARY_KEY) || '')
      ] : [];
      if (!plan.length) { showReminderWarn(false); return; }
      let perm = (await notify.checkPermissions()).display;
      if (perm.startsWith('prompt')) perm = (await notify.requestPermissions()).display;
      if (perm !== 'granted') { showNotifyState('blocked'); showReminderWarn(true); return; }
      showNotifyState();
      showReminderWarn(false);
      await notify.schedule({ notifications: plan });
      // Alert ids count days from today; the widget needs that day to cancel the right ones.
      if (prefs) await prefs.set({ key: 'protocolBook.planDay', value: dayKey() });
      if (!localStorage.getItem(TIP_KEY)) {
        localStorage.setItem(TIP_KEY, '1');
        toast('Reminders on. On OnePlus and other phones with battery saving, set Battery to "Unrestricted" for ARC so they arrive on time.');
      }
    }).catch(err => toast(`Reminders not set: ${err.message}`));
    return notifyChain;
  }

  // Shown on every screen while reminders are due but Android will not let them through;
  // it goes away by itself once notifications are allowed and the user comes back to ARC.
  function showReminderWarn(on) {
    const w = $('reminderWarn');
    w.hidden = !on;
    w.textContent = on ? 'Notifications are off for ARC, so no reminder will arrive. Turn them on in Android Settings > Apps > ARC > Notifications.' : '';
  }

  function showNotifyState(state = notifyOn() ? 'on' : 'off') {
    $('phoneReminders').textContent = {
      on: 'Reminders: on', off: 'Reminders: off', blocked: 'Reminders: blocked in Android settings'
    }[state];
  }

  // Phone-only settings, kept beside the book in the app's own storage on this phone.
  const MUTED_KEY = 'protocolBook.muted';       // protocol ids whose notification is off
  const SNOOZE_KEY = 'protocolBook.snoozed';    // { id: { at: ISO time, day } } from the Hold button
  // shortcut: keyed by id, and a rename changes the id, so a renamed protocol's bell turns back on.
  function stored(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (err) { return fallback; }
  }
  const mutedIds = () => stored(MUTED_KEY, []);
  const snoozes = () => stored(SNOOZE_KEY, {});
  function setSnooze(id, snooze) {
    const all = snoozes();
    if (snooze) all[id] = snooze; else delete all[id];
    localStorage.setItem(SNOOZE_KEY, JSON.stringify(all));
  }

  function toggleMute(id) {
    const ids = mutedIds();
    const on = ids.includes(id);
    localStorage.setItem(MUTED_KEY, JSON.stringify(on ? ids.filter(x => x !== id) : [...ids, id]));
    render();
    syncPhoneReminders();
    toast(on ? 'Notification on for this protocol.' : 'Notification off for this protocol.');
  }

  // Remind again in 5 minutes, once. `day` is the alert's day, even when the hold runs past midnight.
  async function holdProtocol(p, day) {
    const at = new Date(Date.now() + HOLD_MINUTES * 60000);
    setSnooze(p.id, { at: at.toISOString(), day });
    await syncPhoneReminders();
    toast(`${p.name}: reminding you again at ${pad(at.getHours())}:${pad(at.getMinutes())}.`);
  }

  // The buttons on each notification. OK = done, Hold = again in 5 minutes, Cancel = not done today.
  async function onNotificationAction({ actionId, notification }) {
    const { pid, day } = (notification && notification.extra) || {};
    const p = book.find(x => x.id === pid);
    if (!p || !DAY_RE.test(day || '')) return;
    if (actionId === 'ok') {
      setSnooze(pid, null);
      toggleDone(pid, true, day);
      toast(`${p.name} marked done.`);
    } else if (actionId === 'hold') {
      await holdProtocol(p, day);
    } else if (actionId === 'cancel') {
      setSnooze(pid, null);
      toggleDone(pid, false, day);
      toast(`${p.name} left incomplete for ${day === today ? 'today' : day}.`);
    }
  }

  // Morning summary: a phone-only setting beside the book, '' when off.
  const SUMMARY_KEY = 'protocolBook.summaryAt';
  function showSummaryState() {
    const at = localStorage.getItem(SUMMARY_KEY) || '';
    $('summaryBtn').textContent = at ? `Morning summary: ${at}` : 'Morning summary: off';
  }
  async function setSummary(at) {
    if (at) localStorage.setItem(SUMMARY_KEY, at); else localStorage.removeItem(SUMMARY_KEY);
    $('summaryDialog').close();
    showSummaryState();
    await syncPhoneReminders();
    toast(at ? `Morning summary every day at ${at}.` : 'Morning summary off.');
  }

  if (notify) {
    $('summaryBtn').hidden = false;
    showSummaryState();
    $('summaryBtn').addEventListener('click', () => {
      $('summaryAt').value = localStorage.getItem(SUMMARY_KEY) || '07:00';
      $('summaryDialog').showModal();
    });
    $('summaryForm').addEventListener('submit', ev => {
      ev.preventDefault();
      if (TIME_RE.test($('summaryAt').value)) setSummary($('summaryAt').value);
    });
    $('summaryOff').addEventListener('click', () => setSummary(''));
    $('phoneReminders').hidden = false;
    showNotifyState();
    $('phoneReminders').addEventListener('click', async () => {
      localStorage.setItem(NOTIFY_KEY, notifyOn() ? 'off' : 'on');
      showNotifyState();
      await syncPhoneReminders();
    });
  }

  /* ---------- phone layout: + sheet, ⋮ menu, Android back button ---------- */

  // At most one sheet is open: 'sheet-open' (new protocol), 'menu-open' (export and import), or none.
  function setLayer(cls) {
    document.body.classList.remove('sheet-open', 'menu-open');
    if (cls) document.body.classList.add(cls);
    $('menuBtn').setAttribute('aria-expanded', String(cls === 'menu-open'));
    $('sheetBackdrop').hidden = !cls;
  }
  const layer = () => ['sheet-open', 'menu-open'].find(c => document.body.classList.contains(c)) || null;

  $('addFab').addEventListener('click', () => {
    if (view !== 'book') showView('book');
    setLayer('sheet-open');
    $('name').focus();
  });
  $('closeSheet').addEventListener('click', () => setLayer(null));
  $('sheetBackdrop').addEventListener('click', () => setLayer(null));
  $('menuBtn').addEventListener('click', () => setLayer(layer() === 'menu-open' ? null : 'menu-open'));
  // An export or import closes the menu, after the tap has done its job (the file picker included).
  $('topActions').addEventListener('click', () => { if (layer() === 'menu-open') setTimeout(() => setLayer(null)); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && layer()) setLayer(null); });

  // Back closes what is open, then goes from The book to Today, then leaves ARC where it is.
  const appPlugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (appPlugin) {
    appPlugin.addListener('backButton', () => {
      const open = document.querySelector('dialog[open]');
      if (open) open.close();
      else if (layer()) setLayer(null);
      else if (view === 'book') showView('today');
      else appPlugin.minimizeApp();
    });
  }

  /* ---------- start ---------- */

  async function init() {
    setSync('loading');
    let raw = null;
    let reason = '';

    if (bridge) {
      // The desktop app never keeps a second copy elsewhere: if the file cannot be read,
      // the book is read-only until it can, so nothing written meanwhile is lost later.
      try {
        raw = await readStore();
        mode = 'file';
      } catch (err) {
        mode = 'blocked';
        book = [];
        document.body.classList.add('blocked');
        setSync('error');
        $('syncStatus').textContent = `Cannot open the book: ${err.message}`;
        $('blockedMsg').textContent = `${err.message} Nothing can be saved until this is fixed. Your file was not changed. ` +
          'Use File > Show data file in folder, or File > Restore from backup. The app tries again whenever you come back to this window.';
        showView('book');
        return;
      }
    } else if (window.Capacitor) {
      reason = 'Saved on this phone. Use Export JSON to keep a copy elsewhere.';
      if (prefs) await restoreFromMirror();
    } else if (location.protocol === 'file:') {
      reason = 'Opened as a plain file, so saving in this browser only. Run start.bat or start.sh to save to protocol-book.json.';
    } else {
      try {
        raw = await readStore();
        mode = 'file';
      } catch (err) {
        reason = `Server problem: ${err.message}. Saving in this browser only until it is fixed.`;
      }
    }

    document.body.classList.remove('blocked');
    if (mode === 'file') {
      const result = cleanList(raw);
      book = result.list;
      setSync('saved', 'loaded');
      if (result.dropped > 0) toast(`${result.dropped} invalid or duplicate entries in the file were ignored.`);
    } else {
      book = cleanList(loadBrowser()).list;
      setSync('browser', reason);
    }
    showView(book.some(p => p.status === 'ACTIVE') ? 'today' : 'book');
    await takeWidgetTicks();
    syncPhoneReminders();
    autoBackup();
  }

  const ready = init();
  if (notify) {
    // A button tapped while the app was closed opens it; act once the book is loaded.
    notify.addListener('localNotificationActionPerformed', e => ready.then(() => onNotificationAction(e)));
  }
}

if (typeof document !== 'undefined') startApp();
if (typeof module !== 'undefined') {
  module.exports = {
    sha256Hex, hashId, suggestNames, nameProblem, findClash, normalizeName,
    dayKey, addDays, streak, lastWeek, protocolStats, historyDays, dayDetail, weekReport, summaryReminders, cleanNotes, remindTimes, applyWidgetTicks, backupName, oldBackups, reviewDue, phoneReminders, isNewer, parseTags, tagsProblem, cleanEntry, cleanList, REVIEW_DAYS
  };
}
