const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => browser?.close());

async function fixture(t) {
  const { context, page, requests, errors } = await openHarness(browser);
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
    assert.deepEqual(requests.map(request => request.url()), []);
  });
  return page;
}

async function anotherTab(first) {
  const second = await first.context().newPage();
  const url = 'https://app.plex.tv/history-fixture';
  await second.route(url, route => route.fulfill({ contentType: 'text/html', body: '<title>Second tab</title>' }));
  await second.goto(url);
  await second.addScriptTag({ path: require.resolve('../video-history.js') });
  return second;
}

test('history rejects storage access when the browser denies IndexedDB', async t => {
  // An opaque origin exercises Chromium's real SecurityError on accessing IndexedDB.
  const context = await browser.newContext({ offline: true });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto('data:text/html,<title>Storage denied</title>');
  await page.addScriptTag({ path: require.resolve('../video-history.js') });
  const reason = await page.evaluate(() => PlexLyricsPipVideoHistory.create(window).count().catch(error => error.name));
  assert.equal(reason, 'SecurityError');
});

async function seedLegacyDatabase(page, options) {
  await page.evaluate(({ keepOpen, rows = [] }) => new Promise((resolve, reject) => {
    const request = indexedDB.open('plexLyricsPipVideoHistory', 1);
    request.onupgradeneeded = () => {
      const checks = request.result.createObjectStore('checks', { autoIncrement: true });
      checks.createIndex('result', 'result');
      for (const [title, checkedAt, videoUrl = null] of rows) {
        checks.add({ artist: 'Band', title, checkedAt, result: videoUrl ? 'found' : 'missing', videoUrl });
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      if (keepOpen) window.oldConnection = request.result;
      else request.result.close();
      resolve();
    };
  }), options);
}

test('a blocked upgrade reports unavailable storage and never writes after the old tab closes', async t => {
  const page = await fixture(t);
  const legacy = await anotherTab(page);
  await seedLegacyDatabase(legacy, { keepOpen: true });
  const history = await page.evaluateHandle(() => PlexLyricsPipVideoHistory.create(window));
  const blocked = await history.evaluate(async db => {
    const outcome = operation => Promise.race([
      operation.then(() => 'available', () => 'unavailable'),
      new Promise(resolve => setTimeout(() => resolve('pending'), 2000)),
    ]);
    return [await outcome(db.count()), await outcome(db.all())];
  });
  assert.deepEqual(blocked, ['unavailable', 'unavailable']);
  await legacy.close();
  // Opening this connection waits for Chromium to settle the outstanding upgrade.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('plexLyricsPipVideoHistory');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { request.result.close(); resolve(); };
  }));
  assert.deepEqual(await history.evaluate(db => db.all()), []);
});

test('maintenance leaves a fresh profile untouched and removes expired history from the original database', async t => {
  const page = await fixture(t);
  await page.clock.setFixedTime(new Date('2026-02-01T00:00:00Z'));
  const names = await page.evaluate(async () => {
    await PlexLyricsPipVideoHistory.create(window).count();
    return (await indexedDB.databases()).map(db => db.name);
  });
  assert.deepEqual(names, []);

  // Existing installations have version 1 with a result index only.
  await seedLegacyDatabase(page, { rows: [
    ['Expired', '2026-01-02T00:00:00.000Z'],
    ['Current', '2026-01-02T00:00:00.001Z'],
  ] });
  await page.evaluate(() => PlexLyricsPipVideoHistory.create(window).count());
  // Moving the clock back proves expiry deleted the old data instead of hiding it.
  await page.clock.setFixedTime(new Date('2026-01-20T00:00:00Z'));
  const rows = await page.evaluate(() => PlexLyricsPipVideoHistory.create(window).all());
  assert.deepEqual(rows.map(check => check.title), ['Current']);
});

test('old checks stay separate, export without enabling videos, and require confirmation to delete', async t => {
  const first = await fixture(t);
  const second = await anotherTab(first);
  const when = new Date().toISOString();
  const rows = Array.from({ length: 501 }, (_, i) => ['Track ' + i, when, i === 1 ? 'https://youtu.be/MockUpload1' : null]);
  await seedLegacyDatabase(second, { rows });
  await first.evaluate(() => {
    document.querySelector('#pip-frame').contentWindow.dispatchEvent(new Event('pagehide'));
    document.querySelector('#plex-lyrics-pip-button').click();
  });
  const pip = first.frameLocator('#pip-frame');
  const menu = pip.getByRole('button', { name: 'Display settings' });
  await menu.click();
  const previous = pip.getByText('Previous video checks', { exact: true });
  await previous.click();
  await pip.getByText(/500 stored/).waitFor();
  const [download] = await Promise.all([
    first.waitForEvent('download'),
    pip.locator('[data-action="exportChecks"]').click(),
  ]);
  const exported = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  assert.equal(exported.version, 1);
  assert.equal(exported.checks.length, 500);
  assert.equal(exported.checks[0].title, 'Track 1');
  assert.equal(exported.checks[0].videoUrl, rows[1][2]);
  assert.equal(exported.curationPrompt, undefined);
  assert.equal(await pip.locator('[data-action="queuedVideos"]').isChecked(), false);
  const clear = pip.getByText('Delete previous checks', { exact: true });
  await clear.click();
  const cancel = pip.getByRole('button', { name: 'Cancel' });
  assert.equal(await cancel.evaluate(node => node === node.ownerDocument.activeElement), true);
  await cancel.press('Escape');
  await menu.click();
  await previous.click();
  assert.equal(await pip.locator('[data-action="confirmClear"]').isVisible(), false);
  assert.equal(await second.evaluate(() => PlexLyricsPipVideoHistory.create(window).count()), 500);
  await clear.click();
  await pip.locator('[data-action="confirmClear"]').click();
  await previous.waitFor({ state: 'hidden' });
  assert.equal(await second.evaluate(() => PlexLyricsPipVideoHistory.create(window).count()), 0);
});
