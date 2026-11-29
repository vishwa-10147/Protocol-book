'use strict';
const assert = require('assert');
const L = require('../app.js');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok  ' + name); };

test('ids are stable and in range', () => {
  assert.strictEqual(L.hashId('SLEEP8'), 270);
  assert.strictEqual(L.hashId('sleep8'), 270);
  assert.strictEqual(L.hashId('DEEPWORK'), 936);
});

test('streak counts back from today, or from yesterday when today is open', () => {
  assert.strictEqual(L.streak([], '2026-11-29'), 0);
  assert.strictEqual(L.streak(['2026-11-29'], '2026-11-29'), 1);
  assert.strictEqual(L.streak(['2026-11-27', '2026-11-28'], '2026-11-29'), 2);
  assert.strictEqual(L.streak(['2026-11-26', '2026-11-28', '2026-11-29'], '2026-11-29'), 2);
  assert.strictEqual(L.streak(['2026-11-27'], '2026-11-29'), 0);
  assert.strictEqual(L.streak(['2026-02-28', '2026-03-01'], '2026-03-01'), 2, 'across a month end');
});

test('review is due after 30 days, never for deactivated', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  const ago = d => new Date(now - d * 86400000).toISOString();
  assert.strictEqual(L.reviewDue({ status: 'ACTIVE', reviewed: ago(29) }, now), false);
  assert.strictEqual(L.reviewDue({ status: 'ACTIVE', reviewed: ago(30) }, now), true);
  assert.strictEqual(L.reviewDue({ status: 'IDLE', created: ago(40) }, now), true);
  assert.strictEqual(L.reviewDue({ status: 'DEACTIVATED', reviewed: ago(400) }, now), false);
});

test('tags are parsed and checked', () => {
  assert.deepStrictEqual(L.parseTags(' Health, #morning  deep-work health'), ['health', 'morning', 'deep-work']);
  assert.strictEqual(L.tagsProblem(['ok', 'also-ok']), '');
  assert.match(L.tagsProblem(['bad_tag']), /bad_tag/);
});

test('cleanEntry fills v2 defaults and drops bad values', () => {
  const e = L.cleanEntry({ id: 270, name: 'sleep8', status: 'ACTIVE', created: '2026-01-01T00:00:00Z',
    tags: ['ok', 'Not OK', 5], log: ['2026-11-29', 'nope', '2026-11-29'], remind: '25:00', working: 7, extra: 'x' });
  assert.deepStrictEqual(e, {
    id: 270, name: 'SLEEP8', status: 'ACTIVE', working: '', rules: '', trigger: '', doneWhen: '', notes: '',
    tags: ['ok'], remind: '', created: '2026-01-01T00:00:00Z', reviewed: '2026-01-01T00:00:00Z', log: ['2026-11-29']
  });
  assert.strictEqual(L.cleanEntry({ id: 5, name: 'A1', status: 'ACTIVE' }), null);
  assert.strictEqual(L.cleanEntry({ id: 270, name: 'A B', status: 'ACTIVE' }), null);
});

test('cleanList drops duplicates by id and by name', () => {
  const { list, dropped } = L.cleanList([
    { id: 270, name: 'SLEEP8', status: 'ACTIVE' },
    { id: 270, name: 'OTHER', status: 'ACTIVE' },
    { id: 271, name: 'sleep8', status: 'ACTIVE' }
  ]);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(dropped, 2);
});

console.log(`\n${passed} tests passed`);
