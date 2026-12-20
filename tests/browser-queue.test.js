const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

test('the offline queue plays saved links, leaves gaps in Plex and waits for a manual Next', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page, pip, requests, errors } = await openHarness(browser, {
    origin: 'http://127.0.0.1:4173', params: { queue: '', nextTitle: 'Second' },
  });
  await pip.getByText('Second', { exact: true }).waitFor();
  const paused = () => page.locator('audio').evaluate(audio => audio.paused);
  assert.equal(await paused(), false);
  const menu = pip.getByRole('button', { name: 'Display settings' });
  await menu.click();
  const videos = pip.locator('[data-action="queuedVideos"]');
  await pip.getByText('Music videos', { exact: true }).click();
  await videos.check();
  assert.equal(await pip.locator('[data-action="videosOnly"]').count(), 0);
  await menu.click();
  const panel = pip.getByRole('region', { name: 'Offline video' });
  await panel.getByText('First', { exact: true }).waitFor();
  assert.equal(await paused(), true);
  await panel.getByRole('button', { name: 'Finish video' }).click();
  await panel.getByText('Second', { exact: true }).waitFor();
  assert.equal(await paused(), true);
  await pip.getByText('Interlude', { exact: true }).waitFor();
  await panel.getByRole('button', { name: 'Finish video' }).click();
  await panel.waitFor({ state: 'hidden' });
  await pip.getByText('Sunrise', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.mediaSession.metadata.title), 'Interlude');
  assert.equal(await paused(), false);
  await pip.getByRole('button', { name: 'Next track' }).click();
  await panel.getByText('Sunrise', { exact: true }).waitFor();
  await panel.getByRole('button', { name: 'Return to Plex' }).click();
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await paused(), false);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.map(request => request.url()), []);
});
