'use strict';
// The page as the Android app runs it: the www/ copy (with its own security policy), phone-sized,
// saving in the WebView, with a stand-in for Capacitor's LocalNotifications plugin that records
// what would be scheduled on the phone, and a stand-in for GitHub's releases API.
const { test, expect, chromium } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { buildWww } = require('../scripts/android-sync');

const WWW = buildWww();
const ORIGIN = 'https://app.test';
const VERSION = require('../package.json').version;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

function todayKey(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const proto = (id, name, extra = {}) => ({
  id, name, status: 'ACTIVE', working: 'Step one.', rules: '', trigger: '', doneWhen: '', notes: '',
  tags: [], remind: '23:59', created: new Date().toISOString(), reviewed: new Date().toISOString(), log: [], ...extra
});

// `release` is what GitHub's "latest release" answers, or a status number for an error.
// `freshInstall`: the one-time battery tip has not been shown yet. Off by default, because on a slow
// machine that tip can land after a test's own action and replace the message the test checks.
async function openPhone(book, permission = 'granted', release = 404, { freshInstall = false } = {}) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  await page.route(`${ORIGIN}/**`, route => {
    const file = path.join(WWW, new URL(route.request().url()).pathname.slice(1) || 'index.html');
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] });
  });
  page.githubCalls = 0;
  await page.route('https://api.github.com/**', route => {
    page.githubCalls++;
    if (typeof release === 'number') return route.fulfill({ status: release, body: '{}' });
    route.fulfill({ json: release, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  page.downloads = [];
  await page.route('https://github.com/**', route => { page.downloads.push(route.request().url()); route.fulfill({ body: 'apk' }); });
  await page.addInitScript(([seed, perm, fresh]) => {
    // Seed once per test: a reload must see what the app left, not a fresh seed.
    if (!sessionStorage.getItem('__seeded')) {
      sessionStorage.setItem('__seeded', '1');
      if (seed) localStorage.setItem('protocolBook.v1', JSON.stringify(seed));
      if (!fresh) localStorage.setItem('protocolBook.batteryTipShown', '1');
    }
    window.__pending = [];
    window.__calls = [];
    window.__perm = perm;
    // Android Preferences stand-in, kept apart from the page's own storage key.
    const Preferences = {
      get: async ({ key }) => ({ value: localStorage.getItem('__prefs.' + key) }),
      set: async ({ key, value }) => { localStorage.setItem('__prefs.' + key, value); },
      remove: async ({ key }) => { localStorage.removeItem('__prefs.' + key); }
    };
    // Filesystem stand-in: records files instead of writing them. Behaviour set per test
    // through sessionStorage: '__storage' (granted / denied) and '__writeFails'.
    window.__files = {};
    const Filesystem = {
      checkPermissions: async () => ({ publicStorage: sessionStorage.getItem('__storage') || 'granted' }),
      requestPermissions: async () => ({ publicStorage: sessionStorage.getItem('__storage') || 'granted' }),
      writeFile: async ({ path, data, directory, encoding, recursive }) => {
        if (sessionStorage.getItem('__writeFails')) throw new Error('No space left on device');
        window.__files[`${directory}/${path}`] = { data, encoding, recursive };
        return { uri: `file:///storage/emulated/0/Documents/${path}` };
      },
      readdir: async ({ path, directory }) => ({ files: Object.keys(window.__files)
        .filter(k => k.startsWith(`${directory}/${path}/`)).map(k => ({ name: k.split('/').pop() })) }),
      deleteFile: async ({ path, directory }) => { delete window.__files[`${directory}/${path}`]; },
      readFile: async ({ path, directory }) => {
        const f = window.__files[`${directory}/${path}`];
        if (!f) throw new Error('File does not exist');
        return { data: f.data };
      }
    };
    // App (the back button) and Haptics stand-ins: record what ARC asks of the phone.
    window.__buzz = [];
    window.__minimized = 0;
    const App = { addListener: (event, cb) => { if (event === 'backButton') window.__back = cb; }, minimizeApp: async () => { window.__minimized++; } };
    const Haptics = { impact: async ({ style }) => { window.__buzz.push(style); } };
    window.Capacitor = { Plugins: { Preferences, Filesystem, App, Haptics, LocalNotifications: {
      getPending: async () => ({ notifications: window.__pending.map(n => ({ id: n.id })) }),
      cancel: async ({ notifications }) => {
        const ids = new Set(notifications.map(n => n.id));
        window.__pending = window.__pending.filter(n => !ids.has(n.id));
      },
      checkPermissions: async () => ({ display: window.__perm }),
      requestPermissions: async () => ({ display: window.__perm }),
      schedule: async ({ notifications }) => {
        window.__calls.push('schedule');
        window.__pending.push(...notifications.map(n => ({
          id: n.id, title: n.title, at: n.schedule.at.toISOString(), extra: n.extra, actionTypeId: n.actionTypeId, channelId: n.channelId
        })));
      },
      createChannel: async channel => { window.__channels = [...(window.__channels || []), channel]; },
      checkExactNotificationSetting: async () => ({ exact_alarm: 'granted' }),
      // Slow on purpose: Android attaches buttons at schedule time, so this must finish first.
      registerActionTypes: ({ types }) => new Promise(r => setTimeout(() => {
        window.__calls.push('register'); window.__actionTypes = types; r();
      }, 300)),
      addListener: (event, cb) => { if (event === 'localNotificationActionPerformed') window.__onAction = cb; }
    } } };
  }, [book, permission, freshInstall]);
  await page.goto(`${ORIGIN}/index.html`);
  const pending = () => page.evaluate(() => window.__pending);
  // What Android does when the user taps a button on notification `id`.
  const tap = (actionId, id) => page.evaluate(([a, i]) =>
    window.__onAction({ actionId: a, notification: window.__pending.find(n => n.id === i) }), [actionId, id]);
  return { browser, page, pending, tap };
}

test('phone: the book saves on the phone and reminders are scheduled', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8')]);
  await expect(page.locator('#syncStatus')).toHaveText(/Saved on this phone/);
  await expect(page.locator('#phoneReminders')).toHaveText('Reminders: on');
  await expect.poll(async () => (await pending()).map(n => n.id)).toContain(27001);   // tomorrow
  expect((await pending())[0].title).toBe('270 SLEEP8');
  await browser.close();
});

test('phone: ticking today drops only today\'s alert, and it survives a restart', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8')]);
  await expect.poll(async () => (await pending()).length).toBeGreaterThan(0);
  await page.locator('.today-item[data-id="270"] input[type=checkbox]').check();
  await expect.poll(async () => (await pending()).map(n => n.id)).not.toContain(27000);
  expect((await pending()).map(n => n.id)).toContain(27001);

  await page.reload();
  await expect(page.locator('.today-item[data-id="270"] input[type=checkbox]')).toBeChecked();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1')));
  expect(saved[0].log).toContain(todayKey());
  await browser.close();
});

test('phone: turning reminders off cancels them all, on brings them back', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8'), proto(101, 'WALK', { remind: '' })]);
  await expect.poll(async () => (await pending()).length).toBeGreaterThanOrEqual(13);   // 14 days, 13 if run at 23:59
  await page.click('#phoneReminders');
  await expect(page.locator('#phoneReminders')).toHaveText('Reminders: off');
  await expect.poll(async () => (await pending()).length).toBe(0);
  await page.click('#phoneReminders');
  await expect(page.locator('#phoneReminders')).toHaveText('Reminders: on');
  await expect.poll(async () => (await pending()).length).toBeGreaterThan(0);
  await browser.close();
});

test('phone: denied notification permission is shown, not hidden', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8')], 'denied');
  await expect(page.locator('#phoneReminders')).toHaveText(/blocked in Android settings/);
  await expect(page.locator('#reminderWarn')).toBeVisible();
  await expect(page.locator('#reminderWarn')).toHaveText(/no reminder will arrive/);
  expect(await pending()).toEqual([]);
  // Allowed in Android settings, then back to ARC: the warning goes by itself.
  await page.evaluate(() => { window.__perm = 'granted'; document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.locator('#reminderWarn')).toBeHidden();
  await expect(page.locator('#phoneReminders')).toHaveText('Reminders: on');
  await browser.close();
});

test('phone: no reminder warning while notifications are allowed', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8')]);
  await expect.poll(async () => (await pending()).length).toBeGreaterThan(0);
  await expect(page.locator('#reminderWarn')).toBeHidden();
  await browser.close();
});

const apkRelease = tag => ({
  tag_name: tag,
  assets: [{ name: `Protocol-Book-${tag.slice(1)}.apk`, browser_download_url: `https://github.com/vishwa-10147/Protocol-book/releases/download/${tag}/Protocol-Book-${tag.slice(1)}.apk` }]
});

test('phone: shows its version and makes no network call until asked', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await expect(page.locator('#appVersion')).toHaveText(`ARC v${VERSION}`);
  await expect(page.locator('#checkUpdates')).toBeVisible();
  expect(page.githubCalls).toBe(0);
  await browser.close();
});

test('phone: a newer release offers its APK, and accepting downloads it', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')], 'granted', apkRelease('v99.0.0'));
  let message = '';
  page.on('dialog', d => { message = d.message(); d.accept(); });
  await page.click('#checkUpdates');
  await expect.poll(() => page.downloads).toEqual([apkRelease('v99.0.0').assets[0].browser_download_url]);
  expect(message).toContain('v99.0.0');
  expect(message).toContain(`v${VERSION}`);
  await browser.close();
});

test('phone: up to date, or GitHub unreachable, just says so', async () => {
  let { browser, page } = await openPhone([proto(270, 'SLEEP8')], 'granted', apkRelease(`v${VERSION}`));
  await page.click('#checkUpdates');
  await expect(page.locator('#toast')).toHaveText(/newest version/);
  expect(page.downloads).toEqual([]);
  await browser.close();

  ({ browser, page } = await openPhone([proto(270, 'SLEEP8')], 'granted', 503));
  await page.click('#checkUpdates');
  await expect(page.locator('#toast')).toHaveText(/Update check failed/);
  await expect(page.locator('#checkUpdates')).toHaveText('Check for updates');
  await expect(page.locator('#checkUpdates')).toBeEnabled();
  await browser.close();
});

test('phone: each notification has OK, Hold and Cancel buttons', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8')]);
  await expect.poll(async () => (await pending()).length).toBeGreaterThan(0);
  expect((await pending()).every(n => n.actionTypeId === 'PROTOCOL')).toBe(true);
  const types = await page.evaluate(() => window.__actionTypes);
  expect(types[0].actions.map(a => a.title)).toEqual(['OK', 'Hold 5 min', 'Cancel']);
  // A pop-up channel (importance 4), so reminders ring on time instead of landing silently in the shade.
  const channels = await page.evaluate(() => window.__channels);
  expect(channels).toEqual([expect.objectContaining({ id: 'reminders', importance: 4, vibration: true })]);
  expect((await pending()).every(n => n.channelId === 'reminders')).toBe(true);
  await browser.close();
});

test('phone: OK marks the protocol done for that day and stops its alert', async () => {
  const { browser, page, pending, tap } = await openPhone([proto(270, 'SLEEP8')]);
  await expect.poll(async () => (await pending()).map(n => n.id)).toContain(27001);
  await tap('ok', 27001);                                   // tomorrow's alert
  await expect.poll(async () => (await pending()).map(n => n.id)).not.toContain(27001);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1')));
  expect(saved[0].log).toContain(todayKey(new Date(Date.now() + 86400000)));
  await browser.close();
});

test('phone: Hold reminds again 5 minutes later, once; Cancel leaves it incomplete', async () => {
  const day = todayKey();
  const { browser, page, pending, tap } = await openPhone([proto(270, 'SLEEP8', { log: [] })]);
  await expect.poll(async () => (await pending()).length).toBeGreaterThan(0);
  const first = (await pending())[0].id;
  const before = Date.now();
  await tap('hold', first);
  await expect.poll(async () => (await pending()).filter(n => n.id === 27099).length).toBe(1);
  const snooze = (await pending()).find(n => n.id === 27099);
  const mins = (Date.parse(snooze.at) - before) / 60000;
  expect(mins).toBeGreaterThan(4.9);
  expect(mins).toBeLessThan(5.2);
  await expect(page.locator('#toast')).toHaveText(/reminding you again at/);

  await tap('hold', 27099);                                 // holding again replaces it, never stacks
  await expect.poll(async () => (await pending()).filter(n => n.id === 27099).length).toBe(1);

  // Cancel after it was ticked: back to not done for that day, and no alert left for it.
  const box = page.locator('.today-item[data-id="270"] input[type=checkbox]');
  if (snooze.extra.day === day) {                            // skip the tick if the hold crossed midnight
    await box.check();
    await expect.poll(async () => (await pending()).map(n => n.id)).not.toContain(27099);
  }
  await page.evaluate(n => window.__onAction({ actionId: 'cancel', notification: n }), snooze);
  await expect(page.locator('#toast')).toHaveText(/left incomplete/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1')));
  expect(saved[0].log).not.toContain(snooze.extra.day);
  if (snooze.extra.day === day) await expect(box).not.toBeChecked();
  expect((await pending()).map(n => n.id)).not.toContain(27099);
  await browser.close();
});

test('phone: the bell turns a single protocol notification off and on', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8'), proto(101, 'WALK', { remind: '23:58' })]);
  await expect.poll(async () => (await pending()).some(n => n.extra.pid === 101)).toBe(true);
  const bell = page.locator('.today-item[data-id="101"] button.bell');
  await expect(bell).toHaveAttribute('aria-pressed', 'true');
  await bell.click();
  await expect(bell).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await pending()).some(n => n.extra.pid === 101)).toBe(false);
  expect((await pending()).some(n => n.extra.pid === 270)).toBe(true);   // the other one is untouched

  await page.reload();                                       // the choice is kept on the phone
  await expect(page.locator('.today-item[data-id="101"] button.bell')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.today-item[data-id="101"] button.bell').click();
  await expect.poll(async () => (await pending()).some(n => n.extra.pid === 101)).toBe(true);
  await browser.close();
});

test('phone: buttons are registered before the first notification is scheduled', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8')]);
  await expect.poll(async () => (await pending()).length).toBeGreaterThan(0);
  const calls = await page.evaluate(() => window.__calls);
  expect(calls[0]).toBe('register');
  expect(calls).toContain('schedule');
  await browser.close();
});

test('phone: the battery tip shows once, when reminders first start', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8')], 'granted', 404, { freshInstall: true });
  await expect(page.locator('#toast')).toHaveText(/Unrestricted/);
  await page.reload();
  await expect.poll(async () => (await pending()).length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await expect(page.locator('#toast')).not.toHaveText(/Unrestricted/);
  await browser.close();
});

test('phone: no battery tip when notifications are not allowed', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')], 'denied', 404, { freshInstall: true });
  await expect(page.locator('#phoneReminders')).toHaveText(/blocked/);
  await expect(page.locator('#toast')).not.toHaveText(/Unrestricted/);
  await browser.close();
});

const mirror = page => page.evaluate(() => localStorage.getItem('__prefs.protocolBook.v1'));
const mainCopy = page => page.evaluate(() => localStorage.getItem('protocolBook.v1'));

test('phone data: every save is mirrored, and an existing book gets its mirror on first open', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await expect(page.locator('.today-item[data-id="270"]')).toBeVisible();
  await expect.poll(() => mirror(page)).toBe(await mainCopy(page));      // first open: mirror created
  await page.locator('.today-item[data-id="270"] input[type=checkbox]').check();
  await expect.poll(() => mirror(page)).toContain(todayKey());
  expect(await mirror(page)).toBe(await mainCopy(page));
  await browser.close();
});

test('phone data: if the main copy is wiped, the book comes back from the mirror', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8'), proto(101, 'WALK')]);
  await expect.poll(() => mirror(page)).not.toBeNull();
  await page.evaluate(() => localStorage.removeItem('protocolBook.v1'));  // what a WebView data reset does
  await page.reload();
  await expect(page.locator('.today-item')).toHaveCount(2);
  await expect(page.locator('#toast')).toHaveText(/restored from the backup copy/);
  expect(JSON.parse(await mainCopy(page)).map(p => p.id).sort()).toEqual([101, 270]);
  await browser.close();
});

test('phone data: deleting every protocol on purpose is not undone by the mirror', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await expect.poll(() => mirror(page)).not.toBeNull();
  await page.evaluate(() => localStorage.setItem('protocolBook.v1', '[]'));
  await page.reload();
  await expect(page.locator('.today-item')).toHaveCount(0);
  await expect.poll(() => mirror(page)).toBe('[]');
  await browser.close();
});

test('voice: the greeting types itself and reports today\'s progress', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8'), proto(101, 'WALK', { log: [todayKey()] })]);
  const g = page.locator('#greeting');
  await expect(g).toHaveText(/^(Working late|Good (morning|afternoon|evening))\. 1 of 2 protocols complete today\.$/);
  await expect(g).toHaveClass(/typed/);
  await page.locator('.today-item[data-id="270"] input[type=checkbox]').check();
  await expect(g).toHaveText(/All 2 protocols complete today\.$/);           // stays current
  await expect(g).not.toHaveClass(/typed/);                                  // without retyping
  await browser.close();
});

test('voice: messages type out but are complete for screen readers at once', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await page.locator('.today-item[data-id="270"] input[type=checkbox]').check();
  const msg = page.locator('#toast .typed');
  await expect(msg).toHaveText('Every active protocol is done today.');
  expect(await msg.locator('.ch').count()).toBe('Every active protocol is done today.'.length);
  await browser.close();
});

test('voice: with reduced motion, text appears without animation', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.route(`${ORIGIN}/**`, route => {
    const file = path.join(WWW, new URL(route.request().url()).pathname.slice(1) || 'index.html');
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] });
  });
  await page.goto(`${ORIGIN}/index.html`);
  const anim = await page.locator('#greeting .ch').first().evaluate(e => getComputedStyle(e).animationName);
  expect(anim).toBe('none');
  await browser.close();
});

test('phone: the animated reactor loads beside the title', async () => {
  const { browser, page } = await openPhone([]);
  const img = page.locator('h1 img.reactor');
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate(i => i.complete && i.naturalWidth > 0)).toBe(true);
  await browser.close();
});

const today8 = () => todayKey().replace(/-/g, '');

test('phone export: JSON goes to Documents/ARC as a complete, valid book', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8', { log: [todayKey()] }), proto(101, 'WALK')]);
  await page.click('#menuBtn');
  await page.click('#exportJson');
  await expect(page.locator('#toast')).toHaveText(`Exported to Documents/ARC/arc-${today8()}.json`);
  const files = await page.evaluate(() => window.__files);
  const f = files[`DOCUMENTS/ARC/arc-${today8()}.json`];
  expect(f.encoding).toBe('utf8');
  expect(f.recursive).toBe(true);                                         // creates the ARC folder
  const book = JSON.parse(f.data);
  expect(book.protocols.map(p => p.name).sort()).toEqual(['SLEEP8', 'WALK']);
  expect(book.protocols.find(p => p.id === 270).log).toContain(todayKey());
  expect(await page.evaluate(() => document.querySelectorAll('a[download]').length)).toBe(0);  // no dead link left
  await browser.close();
});

test('phone export: TXT is written too', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await page.click('#menuBtn');
  await page.click('#exportTxt');
  await expect(page.locator('#toast')).toHaveText(`Exported to Documents/ARC/arc-${today8()}.txt`);
  const files = await page.evaluate(() => window.__files);
  expect(files[`DOCUMENTS/ARC/arc-${today8()}.txt`].data).toContain('SLEEP8');
  await browser.close();
});

test('phone export: a refused permission or a failed write says so, never a silent no-op', async () => {
  let { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await page.evaluate(() => sessionStorage.setItem('__storage', 'denied'));
  await page.click('#menuBtn');
  await page.click('#exportJson');
  await expect(page.locator('#toast')).toHaveText(/Not exported: allow storage access/);
  expect(await page.evaluate(() => Object.keys(window.__files).filter(k => /ARC\/arc-\d{8}\./.test(k)))).toEqual([]);
  await browser.close();

  ({ browser, page } = await openPhone([proto(270, 'SLEEP8')]));
  await page.evaluate(() => sessionStorage.setItem('__writeFails', '1'));
  await page.click('#menuBtn');
  await page.click('#exportJson');
  await expect(page.locator('#toast')).toHaveText('Not exported: No space left on device');
  await browser.close();
});

const backupKey = () => `DOCUMENTS/ARC/arc-backup-${today8()}.json`;

test('phone backup: opening ARC and every change write today’s backup to Documents/ARC', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await expect.poll(() => page.evaluate(k => !!window.__files[k], backupKey())).toBe(true);
  await page.locator('.today-item[data-id="270"] input[type=checkbox]').check();
  await expect.poll(async () => JSON.parse((await page.evaluate(k => window.__files[k], backupKey())).data)
    .protocols[0].log).toContain(todayKey());
  await browser.close();
});

test('phone backup: keeps the newest 7 days, leaves exports alone, never saves an empty book', async () => {
  let { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await page.evaluate(() => {
    for (let d = 1; d <= 9; d++) window.__files[`DOCUMENTS/ARC/arc-backup-202601${String(d).padStart(2, '0')}.json`] = { data: '{}' };
    window.__files['DOCUMENTS/ARC/protocol-book-20260101.json'] = { data: '{}' };
  });
  await page.locator('.today-item[data-id="270"] input[type=checkbox]').check();
  await expect.poll(() => page.evaluate(() => Object.keys(window.__files).filter(k => k.includes('arc-backup-')).length)).toBe(7);
  const names = await page.evaluate(() => Object.keys(window.__files));
  expect(names).toContain(backupKey());
  expect(names).toContain('DOCUMENTS/ARC/protocol-book-20260101.json');
  expect(names).not.toContain('DOCUMENTS/ARC/arc-backup-20260103.json');
  await browser.close();

  ({ browser, page } = await openPhone([]));
  await expect(page.locator('#syncStatus')).toHaveText(/Saved on this phone/);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => Object.keys(window.__files))).toEqual([]);
  await browser.close();
});

test('phone backup: a failed backup says so once, not on every save', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8'), proto(101, 'WALK')]);
  await page.evaluate(() => sessionStorage.setItem('__writeFails', '1'));
  await page.locator('.today-item[data-id="270"] input[type=checkbox]').check();
  await expect(page.locator('#toast')).toHaveText(/Daily backup not saved: No space left on device/);
  await page.locator('#toast').evaluate(t => t.classList.remove('show'));
  await page.locator('.today-item[data-id="101"] input[type=checkbox]').check();
  await page.waitForTimeout(500);
  await expect(page.locator('#toast')).not.toHaveText(/Daily backup/);
  await browser.close();
});

// A finger drag across Today row `id`: `dx` pixels sideways, then lift. Android also sends a
// click on lift; it is sent here too, to prove it does not flip the box back.
const swipe = (page, id, dx) => page.locator(`.today-item[data-id="${id}"]`).evaluate((li, dx) => {
  const r = li.getBoundingClientRect();
  const at = (type, x) => li.dispatchEvent(new PointerEvent(type, {
    bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: r.top + r.height / 2
  }));
  const x0 = r.left + r.width / 2;
  at('pointerdown', x0);
  for (let i = 1; i <= 10; i++) at('pointermove', x0 + (dx * i) / 10);
  at('pointerup', x0 + dx);
  li.querySelector('.today-main').click();
}, dx);

test('swipe: right marks done, right again undoes, and the lift does not flip it back', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  const box = page.locator('.today-item[data-id="270"] input[type=checkbox]');
  await swipe(page, 270, 160);
  await expect(box).toBeChecked();
  await expect(page.locator('.today-item[data-id="270"]')).toHaveClass(/just-done/);
  await page.waitForTimeout(450);                                          // past the lift-click guard
  await swipe(page, 270, 160);
  await expect(box).not.toBeChecked();
  await browser.close();
});

test('swipe: left holds the reminder 5 minutes; a short or pointless swipe does nothing', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8'), proto(101, 'WALK', { remind: '' })]);
  await expect.poll(async () => (await pending()).length).toBeGreaterThan(0);
  await swipe(page, 270, -160);
  await expect(page.locator('#toast')).toHaveText(/SLEEP8: reminding you again at/);
  await expect.poll(async () => (await pending()).map(n => n.id)).toContain(27099);
  await page.waitForTimeout(450);

  await swipe(page, 270, 40);                                               // too short: nothing happens
  await expect(page.locator('.today-item[data-id="270"] input[type=checkbox]')).not.toBeChecked();
  await expect(page.locator('.today-item[data-id="270"]')).not.toHaveAttribute('style', /translateX/);   // snapped back
  await page.waitForTimeout(450);
  await swipe(page, 101, -400);                                             // no reminder time: nothing to hold
  expect((await pending()).map(n => n.id)).not.toContain(10199);
  await browser.close();
});

test('motion: switching tabs slides the view in from its side', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await page.click('#tabBook');
  await expect(page.locator('#bookView')).toHaveClass(/enter-from-right/);
  await page.click('#tabToday');
  await expect(page.locator('#todayView')).toHaveClass(/enter-from-left/);
  await browser.close();
});

test('phone layout: tabs sit at the bottom, export and import wait behind the menu', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  const tabs = await page.locator('.tabs').boundingBox();
  expect(tabs.y + tabs.height).toBeGreaterThan(915 - 2);                    // on the bottom edge
  await expect(page.locator('#exportJson')).toBeHidden();
  await page.click('#menuBtn');
  await expect(page.locator('#menuBtn')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#exportJson')).toBeVisible();
  await page.click('#exportJson');
  await expect(page.locator('#exportJson')).toBeHidden();                   // the menu closes after its job
  await page.click('#menuBtn');
  await page.click('#sheetBackdrop', { position: { x: 20, y: 100 } });      // a tap outside closes it too
  await expect(page.locator('#exportJson')).toBeHidden();
  await browser.close();
});

test('phone layout: + opens New protocol as a sheet; saving closes it and lists the protocol', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await page.click('#tabBook');
  await expect(page.locator('#protocolForm')).toBeHidden();                 // only the list on a phone
  await page.click('#tabToday');
  await page.click('#addFab');
  await expect(page.locator('#bookView')).toBeVisible();
  await expect(page.locator('#protocolForm')).toBeVisible();
  await expect(page.locator('#name')).toBeFocused();
  await page.fill('#name', 'walk30');
  await page.click('#protocolForm button[type=submit]');
  await expect(page.locator('#protocolForm')).toBeHidden();
  await expect(page.locator('#toast')).toHaveText(/Saved WALK30/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1')));
  expect(saved.map(p => p.name)).toContain('WALK30');
  await page.click('#addFab');
  await page.click('#closeSheet');
  await expect(page.locator('#protocolForm')).toBeHidden();
  await browser.close();
});

test('phone back button: closes the sheet, then goes to Today, then leaves ARC', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  const back = () => page.evaluate(() => window.__back());
  await page.click('#addFab');
  await back();
  await expect(page.locator('#protocolForm')).toBeHidden();
  await expect(page.locator('#bookView')).toBeVisible();
  await back();
  await expect(page.locator('#todayView')).toBeVisible();
  expect(await page.evaluate(() => window.__minimized)).toBe(0);
  await back();
  expect(await page.evaluate(() => window.__minimized)).toBe(1);

  await page.click('#tabBook');
  await page.locator('.entry button', { hasText: 'Delete' }).first().click();
  await expect(page.locator('#deleteDialog')).toBeVisible();
  await back();                                                             // a dialog closes first, nothing deleted
  await expect(page.locator('#deleteDialog')).toBeHidden();
  await expect(page.locator('#bookView')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1')).length)).toBe(1);
  await browser.close();
});

test('phone haptics: a tick and a tab switch each vibrate', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await page.locator('.today-item[data-id="270"] input[type=checkbox]').check();
  await expect.poll(() => page.evaluate(() => window.__buzz)).toEqual(['MEDIUM']);
  await page.click('#tabBook');
  await expect.poll(() => page.evaluate(() => window.__buzz.length)).toBe(2);
  await browser.close();
});

test('phone restore: the newest daily backup comes back in one tap, adding only what is missing', async () => {
  const { browser, page } = await openPhone([proto(101, 'WALK')]);
  const backup = (protocols) => JSON.stringify({ book: 'Protocol Book', version: 2, protocols });
  await page.evaluate(([older, newer]) => {
    window.__files['DOCUMENTS/ARC/arc-backup-20200101.json'] = { data: older };
    window.__files['DOCUMENTS/ARC/arc-backup-20991231.json'] = { data: newer };     // newest by date
  }, [backup([proto(500, 'OLD')]), backup([proto(270, 'SLEEP8'), proto(101, 'WALK', { working: 'changed' })])]);
  await page.click('#menuBtn');
  await page.click('#restoreBackup');
  await expect(page.locator('#toast')).toHaveText('Restored 1 from arc-backup-20991231.json. 1 already here.');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1')));
  expect(saved.map(p => p.name).sort()).toEqual(['SLEEP8', 'WALK']);
  expect(saved.find(p => p.name === 'WALK').working).toBe('Step one.');               // never overwritten
  await browser.close();
});

test('phone restore: with no backup it points to Import JSON, and changes nothing', async () => {
  const { browser, page } = await openPhone([]);
  await page.click('#menuBtn');
  await page.click('#restoreBackup');
  await expect(page.locator('#toast')).toHaveText(/No backup found\. Use Import JSON/);
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('protocolBook.v1')) || '[]')).toEqual([]);
  await browser.close();
});

test('week strip: seven squares on each Today row, today last, filled for done days', async () => {
  const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return todayKey(d); })();
  const { browser, page } = await openPhone([proto(270, 'SLEEP8', { log: [yesterday] })]);
  const week = page.locator('.today-item[data-id="270"] .week');
  await expect(week.locator('.week-day')).toHaveCount(7);
  await expect(week).toHaveAttribute('aria-label', 'Done 1 of the last 7 days');
  await expect(week.locator('.week-day').nth(5)).toHaveClass(/on/);
  await page.locator('.today-item[data-id="270"] input[type=checkbox]').check();
  await expect(page.locator('.today-item[data-id="270"] .week')).toHaveAttribute('aria-label', 'Done 2 of the last 7 days');
  await expect(page.locator('.today-item[data-id="270"] .week-day').nth(6)).toHaveClass(/on is-today/);
  await browser.close();
});

test('steps: Working lines become a checklist; the last tick marks the protocol done', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8', { working: 'Phone away\nLights off\nRead 10 pages' })]);
  const row = page.locator('.today-item[data-id="270"]');
  await expect(row.locator('.steps-toggle')).toHaveText('Steps 0/3');
  await row.locator('.steps-toggle').click();
  await expect(row.locator('.today-steps li')).toHaveText(['Phone away', 'Lights off', 'Read 10 pages']);
  await row.locator('#step-270-0').check();
  await row.locator('#step-270-1').check();
  await expect(row.locator('.steps-toggle')).toHaveText('Steps 2/3');
  await expect(row.locator('.done-box').first()).not.toBeChecked();

  await page.reload();                                                    // ticks last the day, steps start closed
  await expect(page.locator('.today-item[data-id="270"] .steps-toggle')).toHaveText('Steps 2/3');
  await page.locator('.today-item[data-id="270"] .steps-toggle').click();
  await page.locator('#step-270-2').check();
  await expect(page.locator('#done-270')).toBeChecked();
  await expect(page.locator('.today-item[data-id="270"] .steps-toggle')).toHaveText('Steps 3/3');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1')));
  expect(saved[0].log).toContain(todayKey());
  expect(saved[0].steps).toBeUndefined();                                 // ticks are not written into the book
  await browser.close();
});

test('steps: one-line Working shows no checklist; yesterday’s ticks do not carry over', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8', { working: 'Phone away\nLights off' }), proto(101, 'WALK')]);
  await page.evaluate(() => localStorage.setItem('protocolBook.steps', JSON.stringify({ 270: { day: '2000-01-01', done: ['Phone away'] } })));
  await page.reload();
  await expect(page.locator('.today-item[data-id="270"] .steps-toggle')).toHaveText('Steps 0/2');
  await expect(page.locator('.today-item[data-id="101"] .steps-toggle')).toHaveCount(0);
  await browser.close();
});

test('stats: each protocol in The book shows its best streak and the last 30 days', async () => {
  const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return todayKey(d); };
  const { browser, page } = await openPhone([proto(270, 'SLEEP8', { log: [day(1), day(2), day(3), day(10), day(40)] }), proto(101, 'WALK')]);
  await page.click('#tabBook');
  await expect(page.locator('.entry[data-id="270"] .entry-facts')).toContainText('Best streak 3 · 4 of the last 30 days');
  await expect(page.locator('.entry[data-id="101"] .entry-facts')).not.toContainText('Best streak');
  await browser.close();
});

test('history map: a square per day for the past year; tapping one lists what was done and missed', async () => {
  const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return todayKey(d); };
  const created = new Date(Date.now() - 30 * 86400000).toISOString();                         // both existed on those days
  const { browser, page } = await openPhone([proto(270, 'SLEEP8', { created, log: [day(1), day(2)] }), proto(101, 'WALK', { created, log: [day(1)] })]);
  const grid = page.locator('#historyGrid');
  await expect(page.locator('#historySection')).toBeVisible();
  expect(await grid.locator('.h-day').count()).toBeGreaterThanOrEqual(365);
  await expect(grid.locator('.h-day').last()).toHaveClass(/is-today/);
  await expect(grid.locator(`[data-day="${day(1)}"]`)).toHaveAttribute('data-level', '4');   // both done: the busiest day
  await expect(grid.locator(`[data-day="${day(2)}"]`)).toHaveAttribute('data-level', '2');
  await expect(page.locator('#historySummary')).toHaveText('3 done on 2 days in the past year');
  await grid.locator(`[data-day="${day(1)}"]`).click();
  const panel = page.locator('#historyDay');
  await expect(panel.locator('.hd-count')).toHaveText('2 of 2 done');
  await expect(panel.locator('.hd-done .hd-name')).toHaveText(['SLEEP8', 'WALK']);
  await grid.locator(`[data-day="${day(2)}"]`).click();                                       // another day replaces it
  await expect(panel.locator('.hd-count')).toHaveText('1 of 2 done');
  await expect(panel.locator('.hd-missed .hd-name')).toHaveText(['WALK']);
  await grid.locator(`[data-day="${day(2)}"]`).click();                                       // tapping it again closes it
  await expect(panel).toBeHidden();
  await page.locator('.today-item[data-id="101"] input[type=checkbox]').check();             // a tick shows up at once
  await expect(grid.locator('.h-day').last()).not.toHaveAttribute('data-level', '0');
  await browser.close();
});

test('weekly report: this week against last week, best first, and it follows a tick at once', async () => {
  const back = n => { const d = new Date(); d.setDate(d.getDate() - n); return todayKey(d); };
  const monday = (new Date().getDay() + 6) % 7;                    // days since this Monday
  const lastWeek = [7, 8, 9, 10, 11, 12, 13].map(n => back(monday + n - 6));
  const created = new Date(Date.now() - 30 * 86400000).toISOString();
  const { browser, page } = await openPhone([
    proto(270, 'SLEEP8', { created, log: lastWeek }),                // every day last week, nothing yet this week
    proto(101, 'WALK', { created, log: lastWeek.slice(0, 2) })
  ]);
  await expect(page.locator('#weekSection')).toBeVisible();
  await expect(page.locator('#weekSummary')).toContainText('0% done');
  await expect(page.locator('#weekSummary')).toContainText('vs last week (64%)');           // 9 of 14
  await expect(page.locator('.wk-row')).toHaveCount(2);
  await expect(page.locator('.wk-row[data-name="SLEEP8"] .wk-change')).toHaveClass(/down/);
  await page.locator('.today-item[data-id="101"] input[type=checkbox]').check();
  await expect(page.locator('.wk-row').first()).toHaveAttribute('data-name', 'WALK');      // best this week moves up
  await expect(page.locator('.wk-row[data-name="WALK"] .wk-count')).toHaveText(`1/${monday + 1}`);
  await expect(page.locator('.wk-best')).toHaveText(/^Best: WALK/);
  await browser.close();
});

test('day notes: a note on a Today row is saved in the book and shown on the history map', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8')]);
  await page.locator('.today-item[data-id="270"] .note-btn').click();
  await page.fill('#noteText', 'Slept late');
  await page.click('#noteForm button[type=submit]');
  await expect(page.locator('.today-item[data-id="270"] .today-note')).toHaveText('Slept late');
  await expect(page.locator('.today-item[data-id="270"] .note-btn')).toHaveText('✎ Note');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1')));
  expect(saved[0].dayNotes).toEqual({ [todayKey()]: 'Slept late' });
  await page.locator('#historyGrid .h-day').last().click();
  await expect(page.locator('#historyDay .hd-missed')).toContainText('SLEEP8');
  await expect(page.locator('#historyDay .hd-missed .hd-note')).toHaveText('Slept late');
  await page.locator('.today-item[data-id="270"] .note-btn').click();     // emptying it removes it
  await page.fill('#noteText', '');
  await page.click('#noteForm button[type=submit]');
  await expect(page.locator('.today-item[data-id="270"] .today-note')).toHaveCount(0);
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1'))))[0].dayNotes).toEqual({});
  await browser.close();
});

test('morning summary: set a time, one alert a day lists what is still to do; turning it off removes them', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8'), proto(101, 'WALK', { remind: '' })]);
  await expect(page.locator('#summaryBtn')).toHaveText('Morning summary: off');
  await page.click('#summaryBtn');
  await page.fill('#summaryAt', '06:15');
  await page.click('#summaryForm button[type=submit]');
  await expect(page.locator('#summaryBtn')).toHaveText('Morning summary: 06:15');
  await expect.poll(async () => (await pending()).filter(n => n.id <= 14).length).toBeGreaterThanOrEqual(13);
  const first = (await pending()).find(n => n.id === 2);
  expect(first.title).toBe('Today: 2 protocols');
  await page.click('#summaryBtn');
  await page.click('#summaryOff');
  await expect(page.locator('#summaryBtn')).toHaveText('Morning summary: off');
  await expect.poll(async () => (await pending()).filter(n => n.id <= 14).length).toBe(0);
  await browser.close();
});

test('several reminder times: up to three from the form, each one scheduled', async () => {
  const { browser, page, pending } = await openPhone([proto(270, 'SLEEP8', { remind: '' })]);
  await page.click('#tabBook');
  await page.locator('.entry[data-id="270"] button', { hasText: 'Edit' }).click();
  await page.fill('#editRemind', '21:00');
  await page.fill('#editRemind2', '07:00');
  await page.click('#editForm button[type=submit]');
  await expect(page.locator('.entry[data-id="270"] .entry-facts')).toContainText('Reminder 07:00, 21:00');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1')));
  expect(saved[0].remind).toBe('07:00 21:00');
  await expect.poll(async () => (await pending()).filter(n => Math.floor(n.id / 100) === 270).map(n => n.at.slice(11, 16)).length).toBeGreaterThanOrEqual(26);
  await page.click('#tabToday');
  await expect(page.locator('.today-item[data-id="270"] .bell')).toHaveText('🔔 07:00 · 21:00');
  await browser.close();
});

test('widget: ticks made on the home screen join the book when ARC opens, then are cleared', async () => {
  const { browser, page } = await openPhone([proto(270, 'SLEEP8'), proto(101, 'WALK', { log: [todayKey()] })]);
  await expect(page.locator('#done-101')).toBeChecked();
  await page.evaluate(day => localStorage.setItem('__prefs.protocolBook.widgetTicks',
    JSON.stringify({ [day]: { 270: true, 101: false } })), todayKey());
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));   // back to the front
  await expect(page.locator('#done-270')).toBeChecked();
  await expect(page.locator('#done-101')).not.toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('__prefs.protocolBook.widgetTicks'))).toBeNull();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('protocolBook.v1')));
  expect(saved.find(p => p.id === 270).log).toContain(todayKey());
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('__prefs.protocolBook.v1')).find(p => p.id === 270).log)).toContain(todayKey());
  await expect.poll(() => page.evaluate(() => localStorage.getItem('__prefs.protocolBook.planDay'))).toBe(todayKey());
  await browser.close();
});
