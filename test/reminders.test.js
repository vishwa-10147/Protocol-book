'use strict';
const assert = require('assert');
const { dueReminders, createScheduler, dayKey } = require('../reminders');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok  ' + name); };
const p = (id, remind, extra = {}) => ({ id, name: 'P' + id, status: 'ACTIVE', remind, log: [], working: 'Do it', ...extra });
const at = (h, m, day = 29) => new Date(2026, 10, day, h, m, 0);

test('due only within the window, for active and not-done protocols', () => {
  const list = [
    p(101, '07:30'),
    p(102, '07:31'),
    p(103, '07:30', { status: 'IDLE' }),
    p(104, '07:30', { log: ['2026-11-29'] }),
    p(105, ''),
    p(106, '07:29')
  ];
  assert.deepStrictEqual(dueReminders(list, '2026-11-29', '07:29', '07:30').map(x => x.id), [101]);
});

test('scheduler fires once per day, not for times before launch', () => {
  const tick = createScheduler(at(7, 0));
  const list = [p(101, '06:59'), p(102, '07:01')];
  assert.deepStrictEqual(tick(list, at(7, 0)), []);
  assert.deepStrictEqual(tick(list, at(7, 1)).map(x => x.id), [102]);
  assert.deepStrictEqual(tick(list, at(7, 1)), [], 'same minute again');
  assert.deepStrictEqual(tick(list, at(7, 2)), []);
});

test('reminders missed while asleep fire on wake, the same day', () => {
  const tick = createScheduler(at(7, 0));
  const list = [p(101, '08:00'), p(102, '09:15'), p(103, '11:00')];
  assert.deepStrictEqual(tick(list, at(10, 0)).map(x => x.id), [101, 102]);
});

test('a new day starts fresh', () => {
  const tick = createScheduler(at(23, 59));
  const list = [p(101, '00:00')];
  assert.deepStrictEqual(tick(list, at(0, 0, 30)).map(x => x.id), [101]);
});

test('the body prefers the trigger, then the first step', () => {
  const tick = createScheduler(at(7, 0));
  const [n] = tick([p(101, '07:01', { trigger: '\nAfter breakfast\nmore' })], at(7, 1));
  assert.strictEqual(n.body, 'After breakfast');
  assert.strictEqual(n.title, '101 P101');
});

test('dayKey uses the local calendar day', () => {
  assert.strictEqual(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('several times a day: each fires once, a missed pair gives one notice', () => {
  const tick = createScheduler(at(6, 0));
  const list = [p(101, '07:00 21:00')];
  assert.deepStrictEqual(tick(list, at(7, 0)).map(x => x.id), [101]);
  assert.deepStrictEqual(tick(list, at(20, 0)), []);
  assert.deepStrictEqual(tick(list, at(21, 0)).map(x => x.id), [101], 'the second time fires too');
  assert.deepStrictEqual(tick(list, at(21, 0)), []);
  const late = createScheduler(at(6, 0));
  assert.deepStrictEqual(late([p(102, '07:00 08:00')], at(9, 0)).map(x => x.id), [102], 'one notice after sleep, not two');
  assert.deepStrictEqual(dueReminders([p(103, '07:00 21:00', { log: ['2026-11-29'] })], '2026-11-29', '', '23:59'), [], 'done today');
});

console.log(`\n${passed} tests passed`);
