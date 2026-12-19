const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

test('the video privacy notice and policy links work with matching off and load nothing remotely', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { pip, requests } = await openHarness(browser);
  await pip.getByRole('button', { name: 'Display settings' }).click();
  const privacy = pip.getByText('Video privacy policy', { exact: true });
  assert.equal(await pip.getByText('Display', { exact: true }).isVisible(), true);
  assert.equal(await pip.getByText('History and troubleshooting').isVisible(), true);
  assert.equal(await privacy.isVisible(), false);
  const videos = pip.getByText('Music videos', { exact: true });
  await videos.click();
  assert.equal(await privacy.isVisible(), true);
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

test('dismissing the menu cancels deletion and reopens history with fresh local data', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page, pip, requests } = await openHarness(browser);
  await page.evaluate(() => PlexLyricsPipVideoHistory.create(window).record({ artist: 'A', title: 'First' }, null));
  const menu = pip.getByRole('button', { name: 'Display settings' });
  await menu.click();
  await pip.getByText('Video matches', { exact: true }).click();
  await pip.getByText('0 found · 1 missing', { exact: true }).waitFor();
  const clear = pip.getByRole('button', { name: 'Clear local video match history' });
  await clear.click();
  const cancel = pip.getByRole('button', { name: 'Cancel clearing history' });
  assert.equal(await cancel.evaluate(node => node === node.ownerDocument.activeElement), true);
  await cancel.press('Escape');
  await menu.click();
  assert.equal(await pip.getByRole('button', { name: 'Delete all local checks' }).isVisible(), false);
  await pip.getByText(/^Video matches/).click();
  await clear.click();
  await pip.getByRole('button', { name: 'Delete all local checks' }).click();
  await pip.getByText('No catalog checks yet.', { exact: true }).waitFor();
  assert.equal(await clear.isDisabled(), true);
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

test('history exports remain accessible while advanced curation starts collapsed and resets on close', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { pip, requests } = await openHarness(browser);
  const menu = pip.getByRole('button', { name: 'Display settings' });
  await menu.click();
  const history = pip.getByText('Video matches', { exact: true });
  await history.click();
  const prompt = pip.locator('[data-action="copyCurationPrompt"]');
  assert.equal(await pip.locator('[data-action="exportChecks"]').isVisible(), true);
  assert.equal(await prompt.isVisible(), false);
  await pip.getByText('Advanced curation', { exact: true }).click();
  assert.equal(await prompt.isVisible(), true);
  await menu.click();
  await menu.click();
  await history.click();
  assert.equal(await prompt.isVisible(), false);
  assert.deepEqual(requests, []);
});
