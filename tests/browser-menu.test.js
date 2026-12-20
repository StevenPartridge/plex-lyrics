const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

test('the video privacy notice and policy links work with playback off and load nothing remotely', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { pip, requests } = await openHarness(browser);
  await pip.getByRole('button', { name: 'Display settings' }).click();
  const privacy = pip.getByText('Video privacy policy', { exact: true });
  assert.equal(await pip.getByText('Display', { exact: true }).isVisible(), true);
  assert.equal(await pip.getByText('Previous video checks').isVisible(), false);
  assert.equal(await privacy.isVisible(), false);
  const videos = pip.getByText('Music videos', { exact: true });
  await videos.click();
  assert.equal(await privacy.isVisible(), true);
  assert.equal(await pip.getByRole('button', { name: 'Open video library' }).isVisible(), true);
  assert.equal(await pip.getByRole('button', { name: 'Export loaded tracks' }).isVisible(), true);
  await privacy.click();
  for (const [name, url] of [
    ['YouTube Terms of Service', 'https://www.youtube.com/t/terms'],
    ['Google Privacy Policy', 'https://policies.google.com/privacy'],
  ]) {
    const link = pip.getByRole('link', { name, exact: true });
    assert.equal(await link.getAttribute('href'), url);
    assert.match(await link.getAttribute('rel'), /noreferrer/);
  }
  assert.equal(await pip.locator('[data-action="queuedVideos"]').isChecked(), false);
  assert.deepEqual(requests, []);
});

test('the settings menu and its trigger leave the YouTube player unobstructed', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { pip, requests } = await openHarness(browser);
  // Use a local stand-in with the same grid cell, native player and footer.
  await pip.locator('main').evaluate(shell => {
    const panel = shell.ownerDocument.createElement('section');
    panel.className = 'plc-video-panel';
    panel.innerHTML = '<div class="plc-video-stage"><iframe></iframe></div>' +
      '<div class="plc-video-footer">YouTube<button>Return to Plex</button></div>';
    shell.appendChild(panel);
  });
  const menu = pip.getByRole('button', { name: 'Display settings' });
  for (const mode of ['Auto controls', 'Minimal', 'Hide controls']) {
    await menu.click();
    await pip.getByRole('button', { name: mode, exact: true }).click();
    await menu.click();
    const frame = await pip.locator('.plc-video-stage iframe').boundingBox();
    assert.ok(frame.width >= 200 && frame.height >= 200);
    for (const item of [menu, pip.locator('#plc-layout-menu')]) {
      const rect = await item.boundingBox();
      assert.ok(rect.height > 0 && (rect.y + rect.height <= frame.y || rect.y >= frame.y + frame.height), mode);
    }
    await menu.click();
  }
  assert.deepEqual(requests, []);
});
