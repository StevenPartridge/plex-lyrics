const assert = require('node:assert/strict');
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

test('a missing-only history export excludes found videos even after a playback failure', async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const history = PlexLyricsPipVideoHistory.create(window);
    const match = { id: 'MockUpload1' };
    await history.record({ artist: 'Band', title: 'Found', id: 'private-id' }, match, { source: 'Wikidata' });
    await history.recordPlayback(match, 'failed', 'startup_timeout');
    await history.record({ artist: 'Band', title: 'Missing' }, null, { reason: 'track_missing' });
    const saved = PlexLyricsPipVideoHistory.create(window);
    return { all: await saved.all(), missing: await saved.all(true), summary: await saved.summary() };
  });
  const [found, missing] = result.all;
  assert.equal(found.id, undefined);
  assert.equal(found.source, 'Wikidata');
  assert.equal(found.playback.reason, 'startup_timeout');
  assert.equal(missing.reason, 'track_missing');
  assert.deepEqual(result.missing, [missing]);
  assert.deepEqual(result.summary, { total: 2, found: 1, recent: [missing, found] });
});

async function anotherTab(first) {
  const second = await first.context().newPage();
  const url = 'https://app.plex.tv/history-fixture';
  await second.route(url, route => route.fulfill({ contentType: 'text/html', body: '<title>Second tab</title>' }));
  await second.goto(url);
  await second.addScriptTag({ path: require.resolve('../video-history.js') });
  return second;
}

test('clearing history in another Plex tab prevents stale playback updates or resurrection', async t => {
  const first = await fixture(t);
  const second = await anotherTab(first);
  const original = await first.evaluateHandle(async () => {
    const history = PlexLyricsPipVideoHistory.create(window);
    const match = { id: 'MockUpload1' };
    await history.record({ artist: 'Band', title: 'First' }, match);
    return { history, match };
  });
  await second.evaluate(() => PlexLyricsPipVideoHistory.create(window).clear());
  assert.deepEqual(await original.evaluate(({ history }) => history.summary()), { total: 0, found: 0, recent: [] });
  await second.evaluate(() => PlexLyricsPipVideoHistory.create(window)
    .record({ artist: 'Band', title: 'Second' }, { id: 'MockUpload1' }));
  const remaining = await original.evaluate(async ({ history, match }) => {
    await history.recordPlayback(match, 'completed');
    return history.all();
  });
  assert.deepEqual(remaining.map(check => check.title), ['Second']);
  assert.equal(remaining[0].playback, undefined);
});

test('maintenance leaves a fresh profile untouched and removes expired history from the original database', async t => {
  const page = await fixture(t);
  await page.clock.setFixedTime(new Date('2026-02-01T00:00:00Z'));
  const names = await page.evaluate(async () => {
    await PlexLyricsPipVideoHistory.create(window).prune();
    return (await indexedDB.databases()).map(db => db.name);
  });
  assert.deepEqual(names, []);

  // Existing installations have version 1 with a result index only.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('plexLyricsPipVideoHistory', 1);
    request.onupgradeneeded = () => {
      const checks = request.result.createObjectStore('checks', { autoIncrement: true });
      checks.createIndex('result', 'result');
      for (const [title, checkedAt] of [
        ['Expired', '2026-01-02T00:00:00.000Z'],
        ['Current', '2026-01-02T00:00:00.001Z'],
      ]) checks.add({ artist: 'Band', title, checkedAt, result: 'missing' });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { request.result.close(); resolve(); };
  }));
  await page.evaluate(() => PlexLyricsPipVideoHistory.create(window).prune());
  // Moving the clock back proves expiry deleted the old data instead of hiding it.
  await page.clock.setFixedTime(new Date('2026-01-20T00:00:00Z'));
  const rows = await page.evaluate(() => PlexLyricsPipVideoHistory.create(window).all(true));
  assert.deepEqual(rows.map(check => check.title), ['Current']);
});

test('two tabs retain the latest 500 checks together, including simultaneous observations', async t => {
  const first = await fixture(t);
  const second = await anotherTab(first);
  await first.evaluate(() => PlexLyricsPipVideoHistory.create(window)
    .record({ artist: 'Band', title: 'Oldest' }, null));
  const batch = async artist => {
    const history = PlexLyricsPipVideoHistory.create(window);
    await Promise.all(Array.from({ length: 250 }, (_, index) => history.record(
      { artist, title: 'Track ' + index }, artist === 'A' ? { id: 'MockUpload1' } : null,
    )));
  };
  await Promise.all([first.evaluate(batch, 'A'), second.evaluate(batch, 'B')]);
  const summary = await second.evaluate(() => PlexLyricsPipVideoHistory.create(window).summary());
  assert.equal(summary.total, 500);
  assert.equal(summary.found, 250);
  assert.equal(summary.recent.length, 12);
  const titles = await first.evaluate(async () => (await PlexLyricsPipVideoHistory.create(window).all())
    .map(check => check.title));
  assert.equal(titles.length, 500);
  assert.ok(!titles.includes('Oldest'));
});
