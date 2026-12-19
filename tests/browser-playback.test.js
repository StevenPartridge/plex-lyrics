const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

test('a playback boundary follows the Plex output and releases only its own mutes', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await openHarness(browser);
  const states = await page.evaluate(async () => {
    const source = PlexLyricsPipPlexAdapter.create(window);
    const preview = document.createElement('audio');
    document.body.prepend(preview);
    const first = source.getPrimaryMediaElement();
    const mute = source.mutePlayerOutput(first);
    const next = document.createElement('audio');
    first.replaceWith(next);
    await Promise.resolve();
    const during = [first.muted, next.muted, preview.muted, source.getVolumeSnapshot().muted];
    const alreadyMuted = document.createElement('audio');
    alreadyMuted.muted = true;
    next.replaceWith(alreadyMuted);
    await Promise.resolve();
    mute.release();
    const after = document.createElement('audio');
    alreadyMuted.replaceWith(after);
    await Promise.resolve();
    return { during, released: [first.muted, next.muted, alreadyMuted.muted, after.muted] };
  });
  assert.deepEqual(states.during, [true, true, false, false]);
  assert.deepEqual(states.released, [false, false, true, false]);
});

test('localized controls can read a muted Plex output without guessing from another player', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page } = await openHarness(browser);
  const states = await page.evaluate(() => {
    const source = PlexLyricsPipPlexAdapter.create(window);
    document.querySelector('[data-testid="volumeButton"]').setAttribute('aria-label', 'Ton einschalten');
    const media = source.getPrimaryMediaElement();
    media.muted = true;
    const muted = source.getVolumeSnapshot();
    media.muted = false;
    const preview = document.createElement('audio');
    preview.muted = true;
    document.body.prepend(preview);
    return [muted, source.getVolumeSnapshot()];
  });
  assert.deepEqual(states, [
    { available: true, muted: true, value: 0 },
    { available: true, muted: false, value: 68 },
  ]);
});
