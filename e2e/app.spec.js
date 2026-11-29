'use strict';
// Drives the real Electron app against a throwaway data folder.
const { test, expect, _electron: electron } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function todayKey(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const proto = (id, name, extra = {}) => ({
  id, name, status: 'ACTIVE', working: 'Step one.', rules: '', trigger: '', doneWhen: '', notes: '',
  tags: [], remind: '', created: new Date().toISOString(), reviewed: new Date().toISOString(), log: [], ...extra
});

async function launch(seed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-e2e-'));
  if (seed) fs.writeFileSync(path.join(dir, 'protocol-book.json'), JSON.stringify(seed, null, 2));
  const args = [ROOT];
  // Root (a container) cannot use Chromium's sandbox. Real users and CI runners are not root.
  if (process.platform === 'linux' && process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  const app = await electron.launch({ args, env: { ...process.env, PROTOCOL_BOOK_TEST_DIR: dir } });
  const page = await app.firstWindow();
  await expect(page.locator('#syncStatus')).toHaveAttribute('data-state', 'saved');
  const file = path.join(dir, 'protocol-book.json');
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  return { app, page, dir, file, read };
}

async function waitSaved(page) {
  await expect(page.locator('#syncStatus')).toHaveAttribute('data-state', 'saved');
  await expect(page.locator('#syncStatus')).not.toHaveText(/Saving/);
}

test('a new book opens on The book, and a protocol with every field is saved to disk', async () => {
  const { app, page, read } = await launch();
  await expect(page.locator('#bookView')).toBeVisible();
  await expect(page.locator('#empty')).toHaveText(/The book is empty/);

  await page.fill('#name', 'walk30');
  await expect(page.locator('#idPreview')).toHaveText(/Id \d{3} is free/);
  await page.fill('#newTrigger', 'After lunch');
  await page.fill('#newWorking', 'Walk outside.\nNo phone.');
  await page.fill('#newDoneWhen', '30 minutes walked');
  await page.fill('#newRules', 'Rain is not an excuse.');
  await page.click('summary');
  await page.fill('#newRemind', '13:30');
  await page.fill('#newTags', 'Health #outdoors');
  await page.fill('#newNotes', 'Started after the doctor visit.');
  await page.click('#protocolForm button[type=submit]');
  await waitSaved(page);

  const entry = page.locator('.entry', { hasText: 'WALK30' });
  await expect(entry).toBeVisible();
  await expect(entry.locator('.tags')).toHaveText('#health#outdoors');
  await expect(entry).toContainText('Reminder 13:30');

  const book = read();
  expect(book.version).toBe(2);
  expect(book.protocols).toHaveLength(1);
  expect(book.protocols[0]).toMatchObject({
    name: 'WALK30', trigger: 'After lunch', doneWhen: '30 minutes walked', remind: '13:30',
    tags: ['health', 'outdoors'], notes: 'Started after the doctor visit.', log: [], status: 'ACTIVE'
  });
  await app.close();
});

test('Today: ticking a protocol records today, keeps a streak, and survives a restart', async () => {
  const yesterday = todayKey(new Date(Date.now() - 86400000));
  const twoAgo = todayKey(new Date(Date.now() - 2 * 86400000));
  const seed = { version: 2, protocols: [
    proto(270, 'SLEEP8', { log: [twoAgo, yesterday], trigger: 'At 10:30 PM' }),
    proto(936, 'DEEPWORK'),
    proto(594, 'SHUTDOWN', { status: 'IDLE' })
  ] };
  let { app, page, read, dir } = await launch(seed);

  await expect(page.locator('#todayView')).toBeVisible();
  await expect(page.locator('.today-item')).toHaveCount(2);           // idle ones are not on Today
  await expect(page.locator('#todayProgress')).toHaveText('0 of 2 done');
  const sleep = page.locator('.today-item[data-id="270"]');
  await expect(sleep).toContainText('2-day streak');
  await expect(sleep).toContainText('At 10:30 PM');

  await sleep.locator('input[type=checkbox]').check();
  await waitSaved(page);
  await expect(page.locator('#todayProgress')).toHaveText('1 of 2 done');
  await expect(sleep).toContainText('3-day streak');
  expect(read().protocols.find(p => p.id === 270).log).toContain(todayKey());

  await sleep.locator('input[type=checkbox]').uncheck();
  await waitSaved(page);
  expect(read().protocols.find(p => p.id === 270).log).not.toContain(todayKey());
  await sleep.locator('input[type=checkbox]').check();
  await waitSaved(page);
  await app.close();

  // restart on the same folder
  const args = [ROOT];
  if (process.platform === 'linux' && process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  app = await electron.launch({ args, env: { ...process.env, PROTOCOL_BOOK_TEST_DIR: dir } });
  page = await app.firstWindow();
  await expect(page.locator('.today-item[data-id="270"] input[type=checkbox]')).toBeChecked();
  await expect(page.locator('#todayBadge')).toHaveText('1/2');
  await app.close();
});

test('delete can be undone, and the file follows', async () => {
  const { app, page, read } = await launch({ version: 2, protocols: [proto(270, 'SLEEP8'), proto(936, 'DEEPWORK')] });
  await page.click('#tabBook');
  await page.locator('.entry', { hasText: 'SLEEP8' }).getByRole('button', { name: 'Delete' }).click();
  await page.click('#confirmDelete');
  await waitSaved(page);
  expect(read().protocols.map(p => p.name)).toEqual(['DEEPWORK']);

  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await waitSaved(page);
  await expect(page.locator('.entry', { hasText: 'SLEEP8' })).toBeVisible();
  expect(read().protocols.map(p => p.name).sort()).toEqual(['DEEPWORK', 'SLEEP8']);
  await app.close();
});

test('protocols not reviewed for 30 days are flagged until marked reviewed', async () => {
  const old = new Date(Date.now() - 40 * 86400000).toISOString();
  const { app, page, read } = await launch({ version: 2, protocols: [
    proto(270, 'SLEEP8', { reviewed: old, created: old }),
    proto(936, 'DEEPWORK'),
    proto(594, 'SHUTDOWN', { status: 'DEACTIVATED', reviewed: old })
  ] });
  await expect(page.locator('#reviewBadge')).toHaveText('1');
  await expect(page.locator('#reviewList li')).toHaveCount(1);
  await expect(page.locator('#reviewList')).toContainText('SLEEP8');

  await page.click('#tabBook');
  await page.check('input[name=filter][value=REVIEW]', { force: true });
  await expect(page.locator('.entry')).toHaveCount(1);
  await page.locator('.entry', { hasText: 'SLEEP8' }).getByRole('button', { name: 'Mark reviewed' }).click();
  await waitSaved(page);
  await expect(page.locator('#reviewBadge')).toBeHidden();
  expect(Date.now() - Date.parse(read().protocols.find(p => p.id === 270).reviewed)).toBeLessThan(60000);
  await app.close();
});

test('a version 1 book is upgraded, with a snapshot of the original kept', async () => {
  const v1 = { book: 'Protocol Book', version: 1, updated: null, protocols: [
    { id: 270, name: 'SLEEP8', working: 'w', rules: 'r', created: '2026-11-22T07:30:00.000Z', status: 'ACTIVE' }
  ] };
  const { app, page, dir, read } = await launch(v1);
  await expect(page.locator('.today-item[data-id="270"]')).toBeVisible();
  const snaps = fs.readdirSync(path.join(dir, 'backups'));
  expect(snaps.some(n => n.includes('before-v2'))).toBe(true);

  await page.locator('.today-item[data-id="270"] input[type=checkbox]').check();
  await waitSaved(page);
  const book = read();
  expect(book.version).toBe(2);
  expect(book.protocols[0]).toMatchObject({ name: 'SLEEP8', trigger: '', tags: [], created: '2026-11-22T07:30:00.000Z' });
  await app.close();
});

test('renaming changes the id but keeps tags and streak', async () => {
  const { app, page, read } = await launch({ version: 2, protocols: [proto(270, 'SLEEP8', { tags: ['night'], log: [todayKey()] })] });
  await page.click('#tabBook');
  await page.locator('.entry').getByRole('button', { name: 'Edit' }).click();
  await page.fill('#editName', 'SLEEP9');
  await page.fill('#editDoneWhen', 'Eight hours logged');
  await page.click('#editForm button[type=submit]');
  await waitSaved(page);
  const p = read().protocols[0];
  expect(p.name).toBe('SLEEP9');
  expect(p.id).not.toBe(270);
  expect(p.tags).toEqual(['night']);
  expect(p.log).toEqual([todayKey()]);
  expect(p.doneWhen).toBe('Eight hours logged');
  await app.close();
});

test('a hand edit of the file is picked up when the window regains focus', async () => {
  const { app, page, file, read } = await launch({ version: 2, protocols: [proto(270, 'SLEEP8')] });
  const book = read();
  book.protocols.push(proto(936, 'DEEPWORK'));
  fs.writeFileSync(file, JSON.stringify(book));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.today-item')).toHaveCount(2);
  await app.close();
});

test('security: the page has no Node, no network, and only the two-function bridge', async () => {
  const { app, page, file } = await launch();
  const probe = await page.evaluate(async () => {
    const out = {
      require: typeof window.require,
      process: typeof window.process,
      bridge: Object.keys(window.bookStore || {}).sort()
    };
    try { await fetch('https://example.com/'); out.fetch = 'allowed'; } catch (err) { out.fetch = 'blocked'; }
    return out;
  });
  expect(probe).toEqual({ require: 'undefined', process: 'undefined', bridge: ['checkForUpdates', 'load', 'onChanged', 'onShow', 'save', 'version'], fetch: 'blocked' });

  // Navigation away is refused, and no new window can open.
  const before = page.url();
  await page.evaluate(() => { location.href = 'https://example.com/'; });
  await page.waitForTimeout(500);
  expect(page.url()).toBe(before);
  await page.evaluate(() => window.open('https://example.com/'));
  await page.waitForTimeout(300);
  expect(app.windows()).toHaveLength(1);

  // A bad payload is refused by the main process, and the file stays valid.
  const err = await page.evaluate(() => window.bookStore.save({ protocols: [{ id: 5, name: 'X', status: 'ACTIVE' }] }).then(() => 'saved', e => e.message));
  expect(err).toMatch(/3-digit/);

  // The renderer cannot read files outside the app, even through file:// URLs: not even the book itself.
  const fileFetch = await page.evaluate(async url => {
    try { await fetch(url); return 'allowed'; } catch (e) { return 'blocked'; }
  }, require('url').pathToFileURL(file).href);
  expect(fileFetch).toBe('blocked');
  await app.close();
});

test('the collision dialog offers free names', async () => {
  // DEEPWORK hashes to 936; seed a different name on 936 to force a clash.
  const { app, page } = await launch({ version: 2, protocols: [proto(936, 'OTHER')] });
  await page.click('#tabBook');
  await page.fill('#name', 'DEEPWORK');
  await expect(page.locator('#idPreview')).toHaveText('Id 936 is taken by OTHER.');
  await page.click('#protocolForm button[type=submit]');
  await expect(page.locator('#collisionDialog')).toBeVisible();
  await expect(page.locator('.suggestion')).toHaveCount(3);
  await page.locator('.suggestion').first().click();
  await waitSaved(page);
  await expect(page.locator('.entry')).toHaveCount(2);
  await app.close();
});

test('the footer shows the app version from package.json', async () => {
  const { app, page } = await launch();
  const version = require('../package.json').version;
  await expect(page.locator('#appVersion')).toHaveText(`Protocol Book v${version}`);
  await expect(page.locator('#checkUpdates')).toBeVisible();
  await app.close();
});

test('a damaged book is never overwritten: the app goes read-only and recovers when it is fixed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-e2e-'));
  const file = path.join(dir, 'protocol-book.json');
  fs.writeFileSync(file, '{ damaged');
  const args = [ROOT];
  if (process.platform === 'linux' && process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  const app = await electron.launch({ args, env: { ...process.env, PROTOCOL_BOOK_TEST_DIR: dir } });
  const page = await app.firstWindow();

  await expect(page.locator('#blockedMsg')).toBeVisible();
  await expect(page.locator('#syncStatus')).toHaveAttribute('data-state', 'error');
  expect(fs.readFileSync(file, 'utf8')).toBe('{ damaged');

  // fix the file, come back to the window
  fs.writeFileSync(file, JSON.stringify({ version: 2, protocols: [proto(270, 'SLEEP8')] }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#blockedMsg')).toBeHidden();
  await expect(page.locator('.today-item[data-id="270"]')).toBeVisible();
  await app.close();
});
