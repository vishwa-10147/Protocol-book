/* Protocol Book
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
const MAX_TEXT = 20000;
const MAX_TAGS = 20;
const MAX_LOG = 1100;
const DAY_MS = 86400000;

function pad(n) { return String(n).padStart(2, '0'); }

// Local calendar day, e.g. 2026-11-29.
function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}

// Consecutive done days ending today, or ending yesterday if today is not ticked yet.
function streak(log, today = dayKey()) {
  const done = new Set(log || []);
  let day = done.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (done.has(day)) { n++; day = addDays(day, -1); }
  return n;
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
    remind: typeof p.remind === 'string' && TIME_RE.test(p.remind) ? p.remind : '',
    created,
    reviewed: isDate(p.reviewed) ? p.reviewed : created,
    log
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
  let dataPath = '';                         // full path of the data file, when known

  let book = [];
  let mode = 'browser';                 // 'file' (server or desktop) or 'browser' (fallback)
  let view = 'today';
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

  let toastTimer;
  function toast(msg, action) {
    const t = $('toast');
    t.replaceChildren(el('span', { text: msg }));
    if (action) {
      t.append(el('button', { type: 'button', class: 'toast-action', text: action.label, onclick: () => { hideToast(); action.run(); } }));
    }
    t.classList.toggle('has-action', !!action);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, action ? 8000 : 3200);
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
    if (mode === 'browser') {
      try { localStorage.setItem(LS_KEY, JSON.stringify(book)); }
      catch (err) { toast('Could not save in this browser. Use Export JSON to keep your book.'); }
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
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resync(); });
  if (bridge && bridge.onChanged) bridge.onChanged(() => resync(true));
  if (bridge && bridge.onShow) bridge.onShow(v => showView(v));

  // A new day unticks everything, even if the window stays open overnight.
  setInterval(() => {
    if (dayKey() !== today) { today = dayKey(); render(); }
  }, 30 * 1000);

  /* ---------- views ---------- */

  function showView(v) {
    view = v;
    document.querySelectorAll('[data-view-tab]').forEach(tab => {
      const on = tab.dataset.viewTab === v;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    $('todayView').hidden = v !== 'today';
    $('bookView').hidden = v !== 'book';
    render();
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
    if (view === 'today') renderToday(); else renderBook();
  }

  /* ---------- Today ---------- */

  function renderToday() {
    const d = new Date();
    $('todayDate').textContent = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

    const active = book.filter(p => p.status === 'ACTIVE')
      .sort((a, b) => (a.remind || '99') < (b.remind || '99') ? -1 : (a.remind || '99') > (b.remind || '99') ? 1 : a.id - b.id);
    const done = active.filter(isDone).length;

    $('todayProgress').textContent = active.length
      ? (done === active.length ? `All ${active.length} done. Well kept.` : `${done} of ${active.length} done`)
      : '';
    const bar = $('todayBar');
    bar.max = Math.max(active.length, 1);
    bar.value = done;
    bar.hidden = !active.length;

    $('todayList').replaceChildren(...active.map(todayNode));
    $('todayEmpty').hidden = active.length > 0;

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
    if (p.remind) meta.push(el('span', { class: 'chip', text: p.remind }));
    if (s > 0) meta.push(el('span', { class: 'chip streak', text: `${s}-day streak` }));

    return el('li', { class: 'today-item' + (done ? ' done' : ''), 'data-id': String(p.id) },
      box,
      el('label', { for: `done-${p.id}`, class: 'today-main' },
        el('span', { class: 'today-title' },
          el('span', { class: 'today-id', text: String(p.id) }),
          el('span', { class: 'today-name', text: p.name })
        ),
        p.trigger ? el('span', { class: 'today-line' }, el('b', { text: 'When ' }), lines(p.trigger).join(' · ')) : null,
        p.doneWhen ? el('span', { class: 'today-line' }, el('b', { text: 'Done when ' }), lines(p.doneWhen).join(' · ')) : null,
        !p.trigger && !p.doneWhen && lines(p.working)[0] ? el('span', { class: 'today-line', text: lines(p.working)[0] }) : null
      ),
      el('span', { class: 'today-meta' }, ...meta)
    );
  }

  function toggleDone(id, on) {
    const p = book.find(x => x.id === id);
    if (!p) return;
    const has = p.log.includes(today);
    if (on && !has) p.log = [...p.log, today].sort().slice(-MAX_LOG);
    if (!on && has) p.log = p.log.filter(d => d !== today);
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
        ? 'The book is empty. Add your first protocol on the left.'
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
    if (p.remind) facts.push(`Reminder ${p.remind}`);
    if (s > 0) facts.push(`${s}-day streak`);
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
    const remind = v('Remind');
    const fields = {
      trigger: v('Trigger').trim(),
      working: v('Working').trim(),
      doneWhen: v('DoneWhen').trim(),
      rules: v('Rules').trim(),
      notes: v('Notes').trim(),
      tags,
      remind: TIME_RE.test(remind) ? remind : ''
    };
    const tooLong = Object.entries(fields).find(([, val]) => typeof val === 'string' && val.length > MAX_TEXT);
    const problem = tagsProblem(tags) ||
      (remind && !TIME_RE.test(remind) ? 'Reminder must be a time like 07:30.' : '') ||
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
    $(prefix + 'Remind').value = p.remind;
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
        log: []
      });
      saveBook();
      render();
      $('protocolForm').reset();
      $('idPreview').textContent = 'Id appears here as you type.';
      $('idPreview').className = 'id-preview';
      toast(`Saved ${name} as id ${hashId(name)}.`);
      $('name').focus();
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

  function download(filename, body, type) {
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
    download(`protocol-book-${fileDate()}.json`, JSON.stringify(data, null, 2), 'application/json');
    toast('Exported a copy as JSON.');
  });

  $('exportTxt').addEventListener('click', () => {
    const bar = '='.repeat(56);
    const thin = '-'.repeat(56);
    const out = ['PROTOCOL BOOK', `Exported ${stamp(new Date().toISOString())}`, `${book.length} protocols`, bar, ''];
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
      if (p.remind) out.push(`Reminder: ${p.remind}`);
      if (p.tags.length) out.push(`Tags:     ${p.tags.map(t => '#' + t).join(' ')}`);
      out.push(`Streak:   ${streak(p.log, today)} days`);
      block('When', p.trigger);
      block('Working', p.working);
      block('Done when', p.doneWhen);
      block('Rules', p.rules, '- ');
      if (p.notes) block('Notes', p.notes);
      out.push(thin, '');
    });
    download(`protocol-book-${fileDate()}.txt`, out.join('\n'), 'text/plain');
    toast('Exported a copy as TXT.');
  });

  $('importFile').addEventListener('change', async ev => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('too big');
      const data = JSON.parse(await file.text());
      const incoming = Array.isArray(data) ? data : data && data.protocols;
      if (!Array.isArray(incoming)) throw new Error('shape');
      if (data && Number.isInteger(data.version) && data.version > SCHEMA_VERSION) {
        toast('That file was made by a newer version of Protocol Book. Update the app first.');
        return;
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
      toast(`Imported ${added}, skipped ${incoming.length - added}.`);
    } catch (err) {
      toast('That file is not a valid Protocol Book JSON.');
    }
  });

  /* ---------- version + updates (footer) ---------- */

  async function showVersion() {
    if (!bridge || !bridge.version) {
      $('appVersion').textContent = 'Protocol Book · browser version';
      return;
    }
    try {
      $('appVersion').textContent = `Protocol Book v${await bridge.version()}`;
      $('checkUpdates').hidden = false;
    } catch (err) { /* keep the plain name */ }
  }
  $('checkUpdates').addEventListener('click', () => {
    bridge.checkForUpdates().catch(err => toast(`Update check failed: ${err.message}`));
  });
  showVersion();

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
  }

  init();
}

if (typeof document !== 'undefined') startApp();
if (typeof module !== 'undefined') {
  module.exports = {
    sha256Hex, hashId, suggestNames, nameProblem, findClash, normalizeName,
    dayKey, addDays, streak, reviewDue, parseTags, tagsProblem, cleanEntry, cleanList, REVIEW_DAYS
  };
}
