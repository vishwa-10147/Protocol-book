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
    tags: ['ok'], remind: '', created: '2026-01-01T00:00:00Z', reviewed: '2026-01-01T00:00:00Z', log: ['2026-11-29'], dayNotes: {}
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

test('phone reminders: only active, timed, not done, and still ahead', () => {
  const now = new Date(2026, 10, 29, 8, 0);
  const p = (id, remind, extra = {}) => ({ id, name: 'P' + id, status: 'ACTIVE', remind, log: [], working: 'Do it', ...extra });
  const plan = L.phoneReminders([
    p(101, '09:00'),
    p(102, '07:00'),                                   // already passed today
    p(103, '09:00', { status: 'IDLE' }),
    p(104, '09:00', { log: ['2026-11-29'] }),          // done today
    p(105, '')
  ], now, 2);
  assert.deepStrictEqual(plan.map(n => n.id), [10100, 10101, 10201, 10401]);
  assert.strictEqual(plan[0].schedule.at.getTime(), new Date(2026, 10, 29, 9, 0).getTime());
  assert.strictEqual(plan[1].schedule.at.getTime(), new Date(2026, 10, 30, 9, 0).getTime());
  assert.strictEqual(plan[0].title, '101 P101');
  assert.strictEqual(plan[0].body, 'Do it');
  assert.strictEqual(plan[0].schedule.allowWhileIdle, true);
});

test('phone reminders cross month ends and stay under the Android alarm limit', () => {
  const plan = L.phoneReminders([{ id: 200, name: 'X', status: 'ACTIVE', remind: '00:30', log: [], trigger: '\nWake up' }],
    new Date(2026, 11, 31, 12, 0), 2);
  assert.strictEqual(plan.length, 1);
  assert.strictEqual(plan[0].schedule.at.getTime(), new Date(2027, 0, 1, 0, 30).getTime());
  assert.strictEqual(plan[0].body, 'Wake up');
  const many = Array.from({ length: 60 }, (_, i) => ({ id: 100 + i, name: 'N' + i, status: 'ACTIVE', remind: '23:00', log: [] }));
  assert.strictEqual(L.phoneReminders(many, new Date(2026, 0, 1, 0, 0), 14).length, 400);
});

test('phone reminders skip muted protocols and carry the OK/Hold/Cancel buttons', () => {
  const now = new Date(2026, 10, 29, 8, 0);
  const p = (id, remind) => ({ id, name: 'P' + id, status: 'ACTIVE', remind, log: [], working: 'Do it' });
  const plan = L.phoneReminders([p(101, '09:00'), p(102, '09:00')], now, 1, { muted: [102] });
  assert.deepStrictEqual(plan.map(n => n.id), [10100]);
  assert.strictEqual(plan[0].actionTypeId, 'PROTOCOL');
  assert.strictEqual(plan[0].channelId, 'reminders');   // the pop-up channel, not Android's silent default
  assert.deepStrictEqual(plan[0].extra, { pid: 101, day: '2026-11-29' });
});

test('Hold adds one snoozed alert, only while it is ahead and the day is not done', () => {
  const now = new Date(2026, 10, 29, 9, 2);
  const p = { id: 101, name: 'P101', status: 'ACTIVE', remind: '09:00', log: [] };
  const later = { at: new Date(2026, 10, 29, 9, 5).toISOString(), day: '2026-11-29' };
  const plan = L.phoneReminders([p], now, 1, { snoozed: { 101: later } });
  assert.deepStrictEqual(plan.map(n => n.id), [10199], "today's 09:00 has passed; only the snooze is left");
  assert.strictEqual(plan[0].schedule.at.toISOString(), later.at);
  const past = { at: new Date(2026, 10, 29, 9, 0).toISOString(), day: '2026-11-29' };
  assert.deepStrictEqual(L.phoneReminders([p], now, 1, { snoozed: { 101: past } }), [], 'past snooze');
  assert.deepStrictEqual(L.phoneReminders([{ ...p, log: ['2026-11-29'] }], now, 1, { snoozed: { 101: later } }), [], 'done today');
  assert.deepStrictEqual(L.phoneReminders([p], now, 1, { snoozed: { 101: later }, muted: [101] }), [], 'muted');
  assert.deepStrictEqual(L.phoneReminders([p], now, 1, { snoozed: { 101: 'garbage' } }), [], 'bad snooze value');
  assert.deepStrictEqual(L.phoneReminders([p], now, 1, { snoozed: { 101: { at: later.at } } }), [], 'snooze without a day');
});

test('a Hold that runs past midnight still belongs to the day before', () => {
  const p = { id: 101, name: 'P101', status: 'ACTIVE', remind: '23:58', log: [] };
  const now = new Date(2026, 10, 29, 23, 59);
  const snooze = { at: new Date(2026, 10, 30, 0, 3).toISOString(), day: '2026-11-29' };
  const plan = L.phoneReminders([p], now, 2, { snoozed: { 101: snooze } });
  const held = plan.find(n => n.id === 10199);
  assert.strictEqual(held.extra.day, '2026-11-29', 'OK on it marks the 29th, not the 30th');
  assert.ok(plan.some(n => n.id === 10101 && n.extra.day === '2026-11-30'), "the 30th's own 23:58 alert stays");
  // Once the 29th is done, the held alert goes, and the 30th is untouched.
  const after = L.phoneReminders([{ ...p, log: ['2026-11-29'] }], now, 2, { snoozed: { 101: snooze } });
  assert.deepStrictEqual(after.map(n => n.id), [10101]);
});

test('isNewer compares release tags with the installed version', () => {
  assert.strictEqual(L.isNewer('v1.3.0', '1.2.1'), true);
  assert.strictEqual(L.isNewer('v1.10.0', '1.9.9'), true, 'numbers, not text');
  assert.strictEqual(L.isNewer('v1.2.1', '1.2.1'), false);
  assert.strictEqual(L.isNewer('v1.2.0', '1.2.1'), false);
  assert.strictEqual(L.isNewer('v2.0.0-beta', '1.9.0'), true);
  assert.strictEqual(L.isNewer('', '1.0.0'), false);
});

test('daily backups: one file per day, the newest kept, other files never touched', () => {
  assert.strictEqual(L.backupName(new Date(2026, 0, 5)), 'arc-backup-20260105.json');
  const names = ['arc-backup-20260103.json', 'protocol-book-20260101.json', 'arc-backup-20260105.json',
    'arc-backup-20260104.json', 'arc-backup-2026.json', 'notes.txt'];
  assert.deepStrictEqual(L.oldBackups(names, 2), ['arc-backup-20260103.json']);
  assert.deepStrictEqual(L.oldBackups(names, 7), []);
});

test('lastWeek: seven days ending today, across a month end, done days marked', () => {
  const w = L.lastWeek(['2026-02-27', '2026-03-02', '2026-03-09'], '2026-03-02');
  assert.deepStrictEqual(w.map(d => d.day), ['2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
  assert.deepStrictEqual(w.map(d => d.done), [false, false, false, true, false, false, true]);
  assert.strictEqual(L.lastWeek(undefined, '2026-03-02').filter(d => d.done).length, 0);
});

test('protocolStats: best run ever and done days in the last 30, ignoring bad and future days', () => {
  const log = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02',
    '2026-03-02', 'nope', '2026-03-05'];
  assert.deepStrictEqual(L.protocolStats(log, '2026-03-02'), { best: 4, last30: 4 });   // Feb 27 to Mar 2, across a month end
  assert.deepStrictEqual(L.protocolStats(['2026-01-31'], '2026-03-02'), { best: 1, last30: 0 });   // 30 days back is Feb 1
  assert.deepStrictEqual(L.protocolStats([], '2026-03-02'), { best: 0, last30: 0 });
});

test('historyDays: whole weeks from a Monday up to today, each day with what was done', () => {
  const ps = [{ name: 'A', log: ['2026-03-02', '2026-02-27', 'bad', '2026-03-09'] }, { name: 'B', log: ['2026-03-02'] }];
  const days = L.historyDays(ps, '2026-03-04', 2);                       // a Wednesday
  assert.strictEqual(days[0].day, '2026-02-23');                         // Monday, a week before this week's
  assert.strictEqual(days[days.length - 1].day, '2026-03-04');           // stops at today, no future days
  assert.strictEqual(days.length, 10);
  assert.deepStrictEqual(days.find(d => d.day === '2026-03-02').names, ['A', 'B']);
  assert.deepStrictEqual(days.find(d => d.day === '2026-02-27').names, ['A']);
  assert.strictEqual(L.historyDays([], '2026-03-08', 1).length, 7);     // a Sunday ends a full week
});

test('dayDetail: what was done that day, and which active protocols that existed then were missed', () => {
  const ps = [
    { name: 'GYM', status: 'ACTIVE', created: '2026-03-01T06:00:00.000Z', log: ['2026-03-02'], dayNotes: { '2026-03-02': 'Legs' } },
    { name: 'READ', status: 'ACTIVE', created: '2026-03-01T06:00:00.000Z', log: [], dayNotes: { '2026-03-02': 'Tired' } },
    { name: 'NEW', status: 'ACTIVE', created: '2026-03-05T06:00:00.000Z', log: [] },     // not made yet on the 2nd
    { name: 'OLD', status: 'IDLE', created: '2026-03-01T06:00:00.000Z', log: ['2026-03-02'] }  // paused now, still done then
  ];
  const d = L.dayDetail(ps, '2026-03-02');
  assert.deepStrictEqual(d.done, [{ name: 'GYM', note: 'Legs' }, { name: 'OLD', note: '' }]);
  assert.deepStrictEqual(d.missed, [{ name: 'READ', note: 'Tired' }]);
  assert.strictEqual(d.total, 3);
  assert.strictEqual(L.dayDetail([], '2026-03-02').total, 0);
});

test('weekReport: this week from Monday to today beside the whole of last week, per active protocol', () => {
  const made = '2026-02-01T06:00:00.000Z';
  const ps = [
    // Today is Wednesday 2026-03-04, so this week is Mon 2 to Wed 4 (3 days due) and last week is 23 Feb to 1 Mar.
    { name: 'GYM', status: 'ACTIVE', created: made, log: ['2026-03-02', '2026-03-03', '2026-03-04', '2026-02-23', '2026-02-24'] },
    { name: 'READ', status: 'ACTIVE', created: made, log: ['2026-03-02', '2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26'] },
    { name: 'NEW', status: 'ACTIVE', created: '2026-03-03T06:00:00.000Z', log: ['2026-03-03'] },   // due 2 days this week, none last
    { name: 'OFF', status: 'IDLE', created: made, log: ['2026-03-02'] }                            // paused: left out
  ];
  const r = L.weekReport(ps, '2026-03-04');
  assert.strictEqual(r.thisStart, '2026-03-02');
  assert.strictEqual(r.lastStart, '2026-02-23');
  assert.strictEqual(r.lastEnd, '2026-03-01');
  assert.deepStrictEqual(r.rows.map(x => x.name), ['GYM', 'NEW', 'READ']);   // best this week first
  assert.deepStrictEqual(r.rows[0].now, { done: 3, due: 3, pct: 100 });
  assert.deepStrictEqual(r.rows[0].prev, { done: 2, due: 7, pct: 29 });
  assert.deepStrictEqual(r.rows[1].now, { done: 1, due: 2, pct: 50 });
  assert.deepStrictEqual(r.rows[1].prev, { done: 0, due: 0, pct: null });
  assert.deepStrictEqual(r.now, { done: 5, due: 8, pct: 63 });
  assert.deepStrictEqual(r.prev, { done: 6, due: 14, pct: 43 });
  assert.strictEqual(r.best.name, 'GYM');
  assert.strictEqual(r.worst.name, 'READ');
  const level = L.weekReport([ps[0]], '2026-03-04');
  assert.strictEqual(level.worst, null);                                     // one protocol: nothing to compare
  assert.strictEqual(L.weekReport([], '2026-03-04').now.pct, null);
});

test('several reminder times: kept sorted, each scheduled, first time keeps its old ids', () => {
  assert.deepStrictEqual(L.remindTimes('21:00 07:00 07:00'), ['07:00', '21:00']);
  assert.deepStrictEqual(L.remindTimes('07:00 08:00 09:00 10:00'), [], 'at most 3');
  assert.strictEqual(L.cleanEntry({ id: 270, name: 'SLEEP8', status: 'ACTIVE', remind: '21:00 07:00' }).remind, '07:00 21:00');
  const now = new Date(2026, 10, 29, 8, 0);
  const plan = L.phoneReminders([{ id: 101, name: 'P', status: 'ACTIVE', remind: '07:00 12:00 21:00', log: [] }], now, 2);
  assert.deepStrictEqual(plan.map(n => n.id).sort((a, b) => a - b), [10100, 10101, 10114, 10115, 10128, 10129].filter(id => id !== 10100));
  assert.ok(plan.every(n => n.id % 100 < 99), 'never the snooze slot');
});

test('morning summary: one alert a day listing what is still to do, none when all is done', () => {
  const now = new Date(2026, 10, 29, 8, 0);
  const ps = [{ id: 101, name: 'WALK', status: 'ACTIVE', log: [] }, { id: 102, name: 'READ', status: 'ACTIVE', log: ['2026-11-30'] },
    { id: 103, name: 'OLD', status: 'IDLE', log: [] }];
  const plan = L.summaryReminders(ps, now, 3, '07:00');
  assert.deepStrictEqual(plan.map(n => n.id), [2, 3], "today's 07:00 has passed");
  assert.strictEqual(plan[0].body, 'WALK');
  assert.strictEqual(plan[0].title, 'Today: 1 protocol');
  assert.strictEqual(plan[1].body, 'WALK, READ');
  assert.deepStrictEqual(L.summaryReminders(ps, now, 3, ''), [], 'off');
  assert.deepStrictEqual(L.summaryReminders([], now, 3, '09:00'), [], 'nothing to list');
});

test('day notes: real days and short text only', () => {
  assert.deepStrictEqual(L.cleanNotes({ '2026-11-29': '  slept late ', bad: 'x', '2026-11-30': '', '2026-12-01': 5 }), { '2026-11-29': 'slept late' });
  assert.strictEqual(L.cleanNotes({ '2026-11-29': 'x'.repeat(300) })['2026-11-29'].length, 200);
  assert.deepStrictEqual(L.cleanNotes(['x']), {});
  assert.deepStrictEqual(L.cleanNotes(null), {});
});

test('widget ticks: done and undone join the log once; unknown ids and bad days are ignored', () => {
  const book = [{ id: 270, log: ['2026-12-03'] }, { id: 101, log: [] }];
  const n = L.applyWidgetTicks(book, { '2026-12-04': { 270: true, 101: true, 999: true }, '2026-12-03': { 270: false }, nope: { 101: true } });
  assert.strictEqual(n, 3);
  assert.deepStrictEqual(book[0].log, ['2026-12-04']);
  assert.deepStrictEqual(book[1].log, ['2026-12-04']);
  assert.strictEqual(L.applyWidgetTicks(book, { '2026-12-04': { 270: true } }), 0, 'already done: no change');
  assert.strictEqual(L.applyWidgetTicks(book, { '2026-12-04': { 270: 'yes' } }), 0, 'not a boolean');
  assert.strictEqual(L.applyWidgetTicks(book, null), 0);
});

console.log(`\n${passed} tests passed`);
