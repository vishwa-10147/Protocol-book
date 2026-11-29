'use strict';
// Decides which reminders are due. Pure functions, so they can be tested without a clock.

function pad(n) { return String(n).padStart(2, '0'); }

// Local calendar day, e.g. 2026-11-29. Matches the day keys the page writes into each protocol's log.
function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function timeKey(d = new Date()) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function firstLine(text) {
  return String(text || '').split('\n').map(s => s.trim()).find(Boolean) || '';
}

// Protocols whose reminder time falls in (after, upTo] on `day`, that are ACTIVE and not yet done that day.
// `after` may be '' to mean "since midnight". Times compare as strings because they are zero-padded HH:MM.
function dueReminders(protocols, day, after, upTo) {
  return (protocols || []).filter(p =>
    p && p.status === 'ACTIVE' &&
    typeof p.remind === 'string' && p.remind &&
    p.remind > after && p.remind <= upTo &&
    !(Array.isArray(p.log) && p.log.includes(day))
  );
}

// Keeps the "last checked" position and returns what to notify on each tick.
// After sleep or a long gap, reminders missed earlier the same day still fire once.
function createScheduler(now = new Date()) {
  let lastDay = dayKey(now);
  let lastTime = timeKey(now);          // nothing before launch fires
  const fired = new Set();              // "day|id" pairs already shown

  return function tick(protocols, at = new Date()) {
    const day = dayKey(at);
    const time = timeKey(at);
    if (day !== lastDay) { lastDay = day; lastTime = ''; fired.clear(); }
    const due = dueReminders(protocols, day, lastTime, time).filter(p => !fired.has(`${day}|${p.id}`));
    due.forEach(p => fired.add(`${day}|${p.id}`));
    lastTime = time;
    return due.map(p => ({
      id: p.id,
      title: `${p.id} ${p.name}`,
      body: firstLine(p.trigger) || firstLine(p.working) || 'Time for this protocol.'
    }));
  };
}

module.exports = { dayKey, timeKey, dueReminders, createScheduler, firstLine };
