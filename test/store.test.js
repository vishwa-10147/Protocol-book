'use strict';
// Run with: npm test
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../store');
const { readBook, writeBook, validate, migrate, listSnapshots, pruneSnapshots, restoreSnapshot, snapshotDir, SCHEMA_VERSION } = store;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-'));
const file = path.join(dir, 'nested', 'protocol-book.json');
const entry = (id, name, status = 'ACTIVE', extra = {}) =>
  ({ id, name, working: 'w', rules: 'r', created: '2026-01-01T00:00:00Z', status, ...extra });
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok  ' + name); };
const fresh = sub => {
  const d = path.join(dir, sub);
  fs.mkdirSync(d, { recursive: true });
  return path.join(d, 'protocol-book.json');
};

test('first read creates the file (and its folder) at the current version', () => {
  const data = readBook(file);
  assert.deepStrictEqual(data.protocols, []);
  assert.strictEqual(data.version, SCHEMA_VERSION);
  assert.ok(fs.existsSync(file));
});

test('write then read round-trips and stamps "updated"', () => {
  const stamp = writeBook(file, { protocols: [entry(270, 'SLEEP8')] });
  const data = readBook(file);
  assert.strictEqual(data.protocols[0].name, 'SLEEP8');
  assert.strictEqual(data.updated, stamp);
});

test('second write keeps the previous version as .bak', () => {
  writeBook(file, { protocols: [entry(270, 'SLEEP8'), entry(936, 'DEEPWORK', 'IDLE')] });
  const bak = JSON.parse(fs.readFileSync(file + '.bak', 'utf8'));
  assert.strictEqual(bak.protocols.length, 1);
});

test('no temp files are left behind', () => {
  assert.deepStrictEqual(fs.readdirSync(path.dirname(file)).filter(f => f.endsWith('.tmp')), []);
});

test('invalid data is rejected and the file is untouched', () => {
  const before = fs.readFileSync(file, 'utf8');
  for (const bad of [
    { protocols: [entry(99, 'LOW')] },
    { protocols: [entry(1000, 'HIGH')] },
    { protocols: [entry(270, 'A1'), entry(270, 'B1')] },
    { protocols: [entry(270, 'DUP'), entry(271, 'DUP')] },
    { protocols: [entry(270, 'A1', 'NOPE')] },
    { protocols: [entry(270, '')] },
    { protocols: [entry(270, 'lower')] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { working: 5 })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { notes: 'x'.repeat(20001) })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { tags: ['Bad Tag'] })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { tags: 'x' })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { remind: '25:00' })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { log: ['yesterday'] })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { remind: '07:00 08:00 09:00 10:00' })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { remind: '07:00,21:00' })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { dayNotes: { yesterday: 'x' } })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { dayNotes: { '2026-11-29': 'x'.repeat(201) } })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { dayNotes: ['x'] })] },
    { protocols: [entry(270, 'A1', 'ACTIVE', { created: { evil: 1 } })] },
    { protocols: 'x' },
    null
  ]) {
    assert.throws(() => writeBook(file, bad), undefined, JSON.stringify(bad));
  }
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before);
});

test('unknown fields are not written to disk', () => {
  const f = fresh('strip');
  writeBook(f, { protocols: [entry(270, 'SLEEP8', 'ACTIVE', { __proto__x: 1, script: '<b>' })] });
  const p = JSON.parse(fs.readFileSync(f, 'utf8')).protocols[0];
  assert.strictEqual(p.script, undefined);
  assert.strictEqual(p.__proto__x, undefined);
  assert.deepStrictEqual(Object.keys(p).sort(),
    ['created', 'dayNotes', 'doneWhen', 'id', 'log', 'name', 'notes', 'remind', 'reviewed', 'rules', 'status', 'tags', 'trigger', 'working']);
});

test('a damaged file is reported and never overwritten by a read', () => {
  fs.writeFileSync(file, '{ not json');
  assert.throws(() => readBook(file), /could not be read/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ not json');
});

test('wrong-shaped JSON is reported', () => {
  fs.writeFileSync(file, '{"hello": 1}');
  assert.throws(() => readBook(file), /does not look like/);
});

test('validate() accepts a good book', () => {
  assert.strictEqual(validate({ protocols: [entry(555, 'OK', 'ACTIVE', { tags: ['health'], remind: '07:30', log: ['2026-11-29'] })] }), null);
  assert.strictEqual(validate({ protocols: [entry(555, 'OK', 'ACTIVE', { remind: '07:00 13:00 21:00', dayNotes: { '2026-11-29': 'slept late' } })] }), null);
});

/* ---------- migration ---------- */

test('a version 1 book is upgraded with defaults and snapshotted first', () => {
  const f = fresh('v1');
  const v1 = { book: 'Protocol Book', version: 1, updated: null, protocols: [entry(270, 'SLEEP8')] };
  fs.writeFileSync(f, JSON.stringify(v1));
  const data = readBook(f);
  const p = data.protocols[0];
  assert.strictEqual(data.version, 2);
  assert.strictEqual(p.trigger, '');
  assert.deepStrictEqual(p.tags, []);
  assert.deepStrictEqual(p.log, []);
  assert.strictEqual(p.reviewed, p.created);
  const snaps = listSnapshots(f);
  assert.strictEqual(snaps.length, 1);
  assert.match(snaps[0].name, /before-v2/);
  assert.strictEqual(JSON.parse(fs.readFileSync(snaps[0].path, 'utf8')).version, 1);
  // a second read does not snapshot again
  readBook(f);
  assert.strictEqual(listSnapshots(f).length, 1);
});

test('a book without a version is treated as version 1', () => {
  assert.strictEqual(migrate({ protocols: [entry(270, 'A1')] }).protocols[0].trigger, '');
});

test('a book from a newer app version is refused and left alone', () => {
  const f = fresh('newer');
  const text = JSON.stringify({ version: 99, protocols: [] });
  fs.writeFileSync(f, text);
  assert.throws(() => readBook(f), /newer version/);
  assert.strictEqual(fs.readFileSync(f, 'utf8'), text);
});

test('migrate() does not change its input', () => {
  const input = { version: 1, protocols: [entry(270, 'A1')] };
  const copy = JSON.stringify(input);
  migrate(input);
  assert.strictEqual(JSON.stringify(input), copy);
});

/* ---------- snapshots ---------- */

test('writes make dated snapshots, at most one per 10 minutes', () => {
  const f = fresh('snaps');
  writeBook(f, { protocols: [entry(270, 'A1')] });        // creates the file, nothing to snapshot
  assert.strictEqual(listSnapshots(f).length, 0);
  writeBook(f, { protocols: [entry(271, 'A2')] });        // first snapshot
  writeBook(f, { protocols: [entry(272, 'A3')] });        // too soon, no new snapshot
  const snaps = listSnapshots(f);
  assert.strictEqual(snaps.length, 1);
  assert.strictEqual(JSON.parse(fs.readFileSync(snaps[0].path, 'utf8')).protocols[0].name, 'A1');
});

test('pruning keeps the newest 30 and one per day for 90 days', () => {
  const f = fresh('prune');
  fs.writeFileSync(f, '{}');
  const sd = snapshotDir(f);
  fs.mkdirSync(sd, { recursive: true });
  const now = Date.parse('2026-11-29T12:00:00Z');
  const name = t => `protocol-book-${new Date(t).toISOString().replace(/\.\d+Z$/, 'Z').replace(/:/g, '-')}.json`;
  // 40 snapshots today (an hour apart going back), and 3 a day for 120 earlier days
  for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(sd, name(now - i * 60000)), '{}');
  for (let d = 1; d <= 120; d++) {
    for (let h = 0; h < 3; h++) fs.writeFileSync(path.join(sd, name(now - d * 86400000 - h * 3600000)), '{}');
  }
  fs.writeFileSync(path.join(sd, 'notes.txt'), 'not a snapshot');
  pruneSnapshots(f, now);
  const left = listSnapshots(f);
  // 30 recent + one for each of days 1..90 (today is already covered by the recent ones)
  assert.strictEqual(left.length, 30 + 90);
  assert.ok(fs.existsSync(path.join(sd, 'notes.txt')), 'other files are never touched');
});

test('restore replaces the book and snapshots the current one first', () => {
  const f = fresh('restore');
  writeBook(f, { protocols: [entry(270, 'OLD')] });
  const old = path.join(dir, 'old-copy.json');
  fs.copyFileSync(f, old);
  writeBook(f, { protocols: [entry(271, 'NEW')] });
  restoreSnapshot(f, old);
  assert.strictEqual(readBook(f).protocols[0].name, 'OLD');
  const before = listSnapshots(f).find(s => s.name.includes('before-restore'));
  assert.ok(before, 'a before-restore snapshot exists');
  assert.strictEqual(JSON.parse(fs.readFileSync(before.path, 'utf8')).protocols[0].name, 'NEW');
});

test('restore refuses an invalid snapshot', () => {
  const f = fresh('restore-bad');
  writeBook(f, { protocols: [entry(270, 'KEEP')] });
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, JSON.stringify({ protocols: [entry(5, 'X')] }));
  assert.throws(() => restoreSnapshot(f, bad));
  assert.strictEqual(readBook(f).protocols[0].name, 'KEEP');
});

test('an oversized file is refused', () => {
  const f = fresh('big');
  fs.writeFileSync(f, ' '.repeat(store.MAX_FILE_BYTES + 1));
  assert.throws(() => readBook(f), /larger than 5 MB/);
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${passed} tests passed`);
