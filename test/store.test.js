'use strict';
// Run with: npm test
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readBook, writeBook, validate } = require('../store');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-'));
const file = path.join(dir, 'nested', 'protocol-book.json');
const entry = (id, name, status = 'ACTIVE') => ({ id, name, working: 'w', rules: 'r', created: '2026-01-01T00:00:00Z', status });
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok  ' + name); };

test('first read creates the file (and its folder)', () => {
  const data = readBook(file);
  assert.deepStrictEqual(data.protocols, []);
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
    { protocols: 'x' },
    null
  ]) {
    assert.throws(() => writeBook(file, bad));
  }
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before);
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
  assert.strictEqual(validate({ protocols: [entry(555, 'OK')] }), null);
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${passed} tests passed`);
