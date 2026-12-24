const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

test('one settings click exposes the saved video choice, library, export and offline privacy notice', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { pip, requests } = await openHarness(browser);
  await pip.getByRole('button', { name: 'Display settings' }).click();
  const playback = pip.getByRole('checkbox', { name: 'Play saved videos' });
  assert.ok(await playback.isVisible(), 'No submenu is needed to reach playback');
  assert.equal(await playback.isChecked(), false);
  await playback.evaluate(input => input.click());
  assert.equal(await playback.isChecked(), false, 'scripted clicks cannot opt in');
  assert.ok(await pip.getByRole('heading', { name: 'Music videos' }).isVisible());
  assert.equal(await pip.getByText('Previous video checks').isVisible(), false);
  assert.ok(await pip.getByRole('button', { name: 'Open video library' }).isVisible());
  assert.ok(await pip.getByRole('button', { name: 'Export loaded tracks' }).isVisible());
  const privacy = pip.getByText('Privacy & terms', { exact: true });
  const policy = pip.getByRole('link', { name: 'Google Privacy Policy' });
  assert.equal(await policy.isVisible(), false);
  await privacy.click();
  assert.ok(await policy.isVisible());
  for (const [name, url] of [
    ['YouTube Terms of Service', 'https://www.youtube.com/t/terms'],
    ['Google Privacy Policy', 'https://policies.google.com/privacy'],
  ]) {
    const link = pip.getByRole('link', { name, exact: true });
    assert.equal(await link.getAttribute('href'), url);
    assert.match(await link.getAttribute('rel'), /noreferrer/);
  }
  assert.equal(await playback.isChecked(), false);
  await privacy.press('Escape');
  await pip.getByRole('button', { name: 'Display settings' }).click();
  assert.equal(await policy.isVisible(), false);
  assert.deepEqual(requests, []);
});

test('compact PiP shows the whole playback choice before scrolling', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { pip } = await openHarness(browser);
  await pip.getByRole('button', { name: /Hide lyrics and/ }).click();
  await pip.getByRole('button', { name: 'Show lyrics in PiP' }).waitFor();
  await pip.getByRole('button', { name: 'Display settings' }).click();
  const playback = pip.getByRole('checkbox', { name: 'Play saved videos' });
  const choice = await playback.evaluate(input => input.labels[0].getBoundingClientRect().bottom);
  const bottom = await pip.getByRole('region', { name: 'Display settings' })
    .evaluate(el => el.getBoundingClientRect().bottom);
  assert.ok(choice <= bottom, 'switch and its caption fit in compact settings');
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

test('display controls share one row and settings remain usable on compact touch screens', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page, pip, errors, requests } = await openHarness(browser, { hasTouch: true });
  const menu = pip.getByRole('region', { name: 'Display settings' });
  await pip.getByRole('button', { name: 'Display settings' }).tap();
  const modes = ['Auto controls', 'Minimal', 'Hide controls'].map(name =>
    menu.getByRole('button', { name, exact: true }));
  for (const [width, height] of [[320, 560], [240, 212], [160, 160], [96, 96]]) {
    await page.locator('#pip-frame').evaluate((frame, [w, h]) => {
      frame.style.width = w + 'px';
      frame.style.height = h + 'px';
    }, [width, height]);
    const label = width + ' × ' + height;
    const shape = await menu.evaluate(el => ({
      clipped: el.scrollWidth > el.clientWidth + 1, fits: el.scrollHeight <= el.clientHeight + 1,
      heights: Array.from(el.querySelectorAll('button, label, summary'))
        .map(node => node.getBoundingClientRect().height).filter(Boolean),
    }));
    assert.equal(shape.clipped, false, label);
    if (width === 320) assert.equal(shape.fits, true, 'main settings fit without scrolling');
    assert.ok(shape.heights.every(h => h >= 40), label + ' target heights ' + shape.heights.join(', '));
    if (width >= 240) {
      const rects = await Promise.all(modes.map(mode => mode.boundingBox()));
      assert.ok(rects.every(r => r.y === rects[0].y && r.width >= 44), label + ' control mode row');
    }
  }
  await modes[1].tap();
  assert.ok(await menu.isHidden());
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});
