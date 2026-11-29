'use strict';
// Regenerates the README screenshots from the real app. Run with: npm run screenshots
const { _electron: electron } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const p2 = n => String(n).padStart(2, '0');
const day = back => { const d = new Date(Date.now() - back * 86400000); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const days = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => day(from + i));
const iso = back => new Date(Date.now() - back * 86400000).toISOString();

const book = {
  version: 2,
  protocols: [
    { id: 270, name: 'SLEEP8', status: 'ACTIVE', trigger: 'At 10:30 PM', working: 'Lights out by 11 PM.\nPhone charges outside reach.', doneWhen: 'In bed with the lights off by 11', rules: 'No screens for the last 30 minutes.\nSame wake time on weekends.', notes: '', tags: ['health', 'night'], remind: '22:30', created: iso(20), reviewed: iso(3), log: days(1, 12) },
    { id: 936, name: 'DEEPWORK', status: 'ACTIVE', trigger: 'First thing at the desk', working: '90 minute focused block on one task.\n10 minute break.', doneWhen: 'One task passes its done check', rules: 'Phone on silent.\nOne task per block.', notes: '', tags: ['work'], remind: '09:00', created: iso(20), reviewed: iso(5), log: [day(0), ...days(1, 6)] },
    { id: 255, name: 'HYDRATE', status: 'ACTIVE', trigger: 'Every break', working: 'A glass of water at each break.\nRefill the bottle at lunch.', doneWhen: 'Bottle refilled twice', rules: 'Water before coffee.', notes: '', tags: ['health'], remind: '', created: iso(19), reviewed: iso(2), log: [day(0), ...days(1, 3)] },
    { id: 715, name: 'WALK30', status: 'ACTIVE', trigger: 'After lunch', working: 'Walk outside, any route.', doneWhen: '30 minutes walked', rules: 'Rain is not an excuse.', notes: '', tags: ['health', 'outdoors'], remind: '13:30', created: iso(45), reviewed: iso(41), log: days(2, 5) },
    { id: 726, name: 'WEEKLYREVIEW', status: 'ACTIVE', trigger: 'Sunday evening', working: '20 minutes.\nList what got done.\nTweak one protocol.', doneWhen: 'One protocol changed or confirmed', rules: 'Change at most one protocol per week.', notes: '', tags: ['planning'], remind: '19:00', created: iso(18), reviewed: iso(1), log: [] },
    { id: 594, name: 'SHUTDOWN', status: 'IDLE', trigger: 'End of the workday', working: 'List tomorrow\'s top three tasks.\nClear the desk.', doneWhen: 'Desk clear, list written', rules: '', notes: '', tags: ['work'], remind: '', created: iso(15), reviewed: iso(15), log: [] },
    { id: 799, name: 'PARKINGLOT', status: 'IDLE', trigger: 'A new idea shows up', working: 'Write it in the notes file.\nWait 24 hours.\nDecide: build, keep, or drop.', doneWhen: 'Idea is filed', rules: 'No building on the same day an idea shows up.', notes: '', tags: ['ideas'], remind: '', created: iso(14), reviewed: iso(14), log: [] }
  ]
};

async function shoot(scheme, shots) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-shots-'));
  fs.writeFileSync(path.join(dir, 'protocol-book.json'), JSON.stringify(book));
  const args = [ROOT];
  if (process.platform === 'linux' && process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
  const app = await electron.launch({ args, env: { ...process.env, PROTOCOL_BOOK_TEST_DIR: dir } });
  const page = await app.firstWindow();
  await page.emulateMedia({ colorScheme: scheme });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1180, 900));
  await page.waitForSelector('#syncStatus[data-state="saved"]');
  for (const [name, fn] of shots) {
    await fn(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(DOCS, name) });
    console.log('wrote docs/' + name);
  }
  await app.close();
}

(async () => {
  await shoot('light', [
    ['today.png', async page => { await page.click('#tabToday'); }],
    ['screenshot.png', async page => { await page.click('#tabBook'); }]
  ]);
  await shoot('dark', [
    ['screenshot-dark.png', async page => { await page.click('#tabBook'); }],
    ['today-dark.png', async page => { await page.click('#tabToday'); }]
  ]);
})().catch(err => { console.error(err); process.exit(1); });
