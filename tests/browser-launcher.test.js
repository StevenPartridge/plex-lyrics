const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

test('refreshing an unchanged launcher emits no mutations and still tracks support changes', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await openHarness(browser);
  const states = await page.evaluate(() => {
    const { ensureLauncher } = PlexLyricsPipPlexAdapter.create(window);
    const launcher = document.getElementById('plex-lyrics-pip-button');
    const observer = new MutationObserver(() => {});
    observer.observe(launcher, { attributes: true, childList: true, subtree: true });
    function refresh() {
      ensureLauncher();
      return [launcher.textContent, observer.takeRecords().length > 0];
    }
    const supported = refresh();
    const api = documentPictureInPicture.requestWindow;
    documentPictureInPicture.requestWindow = undefined;
    const unsupported = [refresh(), refresh()];
    documentPictureInPicture.requestWindow = api;
    const restored = refresh();
    observer.disconnect();
    return [supported, ...unsupported, restored];
  });
  assert.deepEqual(states, [
    ['Lyrics PiP', false],
    ['PiP unavailable', true],
    ['PiP unavailable', false],
    ['Lyrics PiP', true],
  ]);
});
