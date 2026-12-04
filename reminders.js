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

// A protocol's reminder times: "07:00" or up to three, "07:00 21:00".
const timesOf = p => (typeof p.remind === 'string' && p.remind ? p.remind.split(' ') : []);

// Reminder times in (after, upTo] on `day`, for protocols that are ACTIVE and not yet done that day,
// as [protocol, time] pairs. `after` may be '' to mean "since midnight". Zero-padded HH:MM compares as text.
function dueTimes(protocols, day, after, upTo) {
  return (protocols || []).flatMap(p =>
    p && p.status === 'ACTIVE' && !(Array.isArray(p.log) && p.log.includes(day))
      ? timesOf(p).filter(t => t > after && t <= upTo).map(t => [p, t]) : []);
}

// The protocols with at least one reminder in the window.
function dueReminders(protocols, day, after, upTo) {
  return [...new Set(dueTimes(protocols, day, after, upTo).map(([p]) => p))];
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
    const fresh = dueTimes(protocols, day, lastTime, time).filter(([p, t]) => !fired.has(`${day}|${p.id}|${t}`));
    fresh.forEach(([p, t]) => fired.add(`${day}|${p.id}|${t}`));
    const due = [...new Set(fresh.map(([p]) => p))];      // one notice per protocol, even if two times were missed
    lastTime = time;
    return due.map(p => ({
      id: p.id,
      title: `${p.id} ${p.name}`,
      body: firstLine(p.trigger) || firstLine(p.working) || 'Time for this protocol.'
    }));
  };
}

module.exports = { dayKey, timeKey, dueReminders, createScheduler, firstLine };
