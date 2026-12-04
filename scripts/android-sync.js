'use strict';
// Copies the page into www/ for the Android app, then runs `cap sync android`.
// The phone copy may reach api.github.com (only when the user taps "Check for updates");
// the desktop and browser pages stay network-free.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WWW = path.join(ROOT, 'www');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function buildWww() {
  fs.rmSync(WWW, { recursive: true, force: true });
  fs.mkdirSync(WWW);
  for (const f of ['style.css', 'app.js', 'arc-reactor.svg']) fs.copyFileSync(path.join(ROOT, f), path.join(WWW, f));

  const CSP = "connect-src 'self'";
  const html = read('index.html');
  if (!html.includes(CSP)) throw new Error(`index.html no longer contains "${CSP}"; update scripts/android-sync.js`);
  fs.writeFileSync(path.join(WWW, 'index.html'), html.replace(CSP, `${CSP} https://api.github.com`));
  fs.writeFileSync(path.join(WWW, 'version.json'), JSON.stringify({ version: require('../package.json').version }));
  return WWW;
}

// OnePlus/Oppo stretch every exact alarm to a 1-hour window (seen in `dumpsys alarm`: window=+1h);
// alarm-clock alarms are the one kind they fire on the minute. So the plugin's exact
// reminder alarm becomes one. Re-applied on every sync because npm ci restores the original.
const ALARM_FILE = 'node_modules/@capacitor/local-notifications/android/src/main/kotlin/com/capacitorjs/plugins/localnotifications/LocalNotificationManager.kt';
const EXACT = 'alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pendingIntent)';
const CLOCK = 'alarmManager.setAlarmClock(AlarmManager.AlarmClockInfo(trigger, null), pendingIntent)';
function patchAlarms() {
  const src = read(ALARM_FILE);
  if (src.includes(CLOCK)) return;
  if (!src.includes(EXACT)) throw new Error(`${ALARM_FILE} changed; update patchAlarms in scripts/android-sync.js`);
  fs.writeFileSync(path.join(ROOT, ALARM_FILE), src.replace(EXACT, CLOCK));
}

module.exports = { buildWww, patchAlarms };
if (require.main === module) {
  buildWww();
  patchAlarms();
  execSync('npx cap sync android', { cwd: ROOT, stdio: 'inherit' });
}
