const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');
/* global setActiveLyricIndex */

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => browser?.close());

async function fixture(t, params = {}, reducedMotion) {
  const harness = await openHarness(browser, { params, reducedMotion });
  t.after(async () => {
    await harness.context.close();
    assert.deepEqual(harness.errors, []);
    assert.deepEqual(harness.requests.map(request => request.url()), []);
  });
  return harness;
}

const sizes = [
  [320, 600], [320, 560], [320, 320], [320, 240], [320, 212], [320, 180],
  [320, 160], [320, 96], [480, 160], [240, 320], [240, 212], [240, 160], [160, 160], [96, 96],
];

async function resize(page, size) {
  const actual = await page.locator('#pip-frame').evaluate(async (frame, [width, height]) => {
    frame.style.width = width + 'px';
    frame.style.height = height + 'px';
    // The native resize event queues layout, then active-line positioning.
    const paint = () => new Promise(resolve => frame.contentWindow.requestAnimationFrame(resolve));
    await paint();
    await paint();
    await paint();
    return [frame.contentWindow.innerWidth, frame.contentWindow.innerHeight];
  }, size);
  assert.deepEqual(actual, size);
}

async function checkControls(pip, label, full) {
  const { blocked, buttons } = await pip.locator('button:visible').evaluateAll(controls => {
    const blocked = [];
    const buttons = [];
    for (const button of controls) {
      if (button.closest('[aria-hidden="true"]')) continue;
      const name = button.getAttribute('aria-label');
      const rect = button.getBoundingClientRect();
      const target = button.ownerDocument.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (!button.contains(target)) blocked.push([name, target?.className]);
      buttons.push(name);
    }
    return { blocked, buttons };
  });
  assert.deepEqual(blocked, [], label);
  for (const name of ['Pause', 'Next track', 'Display settings']) {
    assert.ok(buttons.includes(name), label + ' must include ' + name);
  }
  assert.equal(buttons.some(name => /^Rate this track/.test(name)), full, label + ' rating');
  for (const name of ['Mute', 'Seek track', 'Close Lyrics PiP']) {
    assert.equal(buttons.includes(name), full, label + ' ' + name);
  }
}

test('transport and settings receive pointer hits at supported sizes with and without lyrics', async t => {
  const title = 'ночная музыка · رحلة في ضوء القمر · 東京の夜 · ' + 'Déjà vu '.repeat(10);
  const { page, pip } = await fixture(t, { title, artist: 'زهرة · 旅人', line2: '星が輝く 夜の海' }, 'reduce');
  await pip.getByText(title.trim(), { exact: true }).waitFor();
  for (const hidden of [false, true]) {
    await resize(page, [320, 600]);
    if (hidden) await pip.getByRole('button', { name: /^Hide lyrics and/ }).click();
    for (const size of sizes) {
      await resize(page, size);
      const label = size.join('×') + (hidden ? ' controller only' : ' expanded');
      const viewport = pip.locator('.plc-lyrics-viewport');
      assert.equal(await viewport.isVisible(), !hidden, label);
      const [width, height] = size;
      const full = hidden ? width >= 240 && height >= 212 : width >= 320 && height >= 560;
      await checkControls(pip, label, full);
      if (!hidden) {
        const active = pip.getByText('星が輝く 夜の海', { exact: true });
        const line = await active.boundingBox();
        const view = await viewport.boundingBox();
        assert.ok(line.y < view.y + view.height && line.y + line.height > view.y, label + ' active line');
      }
    }
  }
  // A tiny controller must retain a path back to the saved lyric-visible size.
  await pip.getByRole('button', { name: 'Display settings' }).click();
  await pip.getByRole('button', { name: 'Show lyrics', exact: true }).click();
  assert.deepEqual(await pip.locator('body').evaluate(() => [innerWidth, innerHeight]), [320, 600]);
});

test('the harness measures the frame at PiP open even if its size changed since page load', async t => {
  const { page, pip } = await fixture(t, { width: 1280, height: 720 }, 'reduce');
  await page.locator('#pip-frame').evaluate(frame => {
    frame.contentWindow.dispatchEvent(new Event('pagehide'));
  });
  await resize(page, [320, 600]);
  await page.locator('#plex-lyrics-pip-button').click();
  await pip.getByRole('button', { name: /^Hide lyrics and/ }).click();
  const dimensions = () => pip.locator('body').evaluate(() => [innerWidth, innerHeight]);
  assert.equal((await dimensions())[0], 320, 'compact mode keeps the frame width');
  await pip.getByRole('button', { name: 'Show lyrics in PiP' }).click();
  assert.deepEqual(await dimensions(), [320, 600]);
});

test('the smallest window keeps display settings reachable in Minimal and Hide controls', async t => {
  const { page, pip } = await fixture(t, { width: 96, height: 96 });
  const menu = pip.getByRole('button', { name: 'Display settings' });
  async function select(mode) {
    await menu.click();
    await pip.getByRole('button', { name: mode, exact: true }).click();
    assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  }
  await select('Minimal');
  await checkControls(pip, 'Minimal', false);
  await select('Hide controls');
  assert.equal(await pip.getByRole('button', { name: 'Pause' }).isVisible(), false);
  assert.ok(await pip.locator('.plc-lyrics-viewport').isVisible());
  await menu.click();
  for (const name of ['Increase lyric text size', 'Decrease lyric text size']) {
    await pip.getByRole('button', { name }).click();
  }
  await page.keyboard.press('Escape');
  await select('Auto controls');
  await checkControls(pip, 'Auto', false);
  assert.deepEqual(await pip.locator('body').evaluate(() => [innerWidth, innerHeight]), [96, 96]);
});

test('the pointer picker commits exact half stars and selecting the same value clears the rating', async t => {
  const { page, pip } = await fixture(t);
  const rating = pip.getByRole('button', { name: /^Rate this track/ });
  const host = page.getByRole('slider', { name: 'Rate' });
  for (const [target, raw, label] of [
    ['Rate 0.5 stars', '1', '0.5 of 5 stars'],
    ['Rate 2.5 stars', '5', '2.5 of 5 stars'],
    ['Rate 4.5 stars', '9', '4.5 of 5 stars'],
    ['Clear 4.5-star rating', '0', 'unrated'],
    ['Rate 5 stars', '10', '5 of 5 stars'],
  ]) {
    await rating.click();
    await pip.getByRole('button', { name: target, exact: true }).click();
    await pip.getByRole('button', { name: 'Rate this track, currently ' + label }).waitFor();
    assert.equal(await host.getAttribute('aria-valuenow'), raw);
    assert.equal(await rating.getAttribute('aria-expanded'), 'false');
    assert.equal(await rating.evaluate(button => button === document.activeElement), true);
  }
});

test('keyboard focus follows transport, rating dismissal, lyric seeking and settings', async t => {
  const { page, pip } = await fixture(t);
  const focused = locator => locator.evaluate(button => button === document.activeElement);
  await pip.getByRole('button', { name: 'Pause' }).press('Tab');
  assert.ok(await focused(pip.getByRole('button', { name: 'Next track' })));
  const rating = pip.getByRole('button', { name: /^Rate this track/ });
  await rating.press('Enter');
  assert.ok(await focused(pip.getByRole('button', { name: 'Clear 3-star rating' })));
  await page.keyboard.press('Escape');
  assert.ok(await focused(rating));
  const playback = () => page.locator('audio').evaluate(audio => audio.currentTime);
  await pip.getByRole('slider', { name: 'Seek track' }).press('ArrowRight');
  assert.equal(await playback(), 81);
  await pip.getByRole('button', { name: 'Jump to: Then the whole room came alive' }).press('Enter');
  assert.equal(await playback(), 33.5);
  const settings = pip.getByRole('button', { name: 'Display settings' });
  await settings.press('Enter');
  await pip.getByRole('button', { name: 'Minimal' }).press('Escape');
  assert.equal(await settings.getAttribute('aria-expanded'), 'false');
  assert.ok(await focused(settings));
});

test('reduced motion brings the active line into view in one scroll and a new track starts at the top', async t => {
  const { page, pip } = await fixture(t, { simulateTrackLyrics: '', nextTitle: 'Second' }, 'reduce');
  const viewport = pip.locator('.plc-lyrics-viewport');
  const firstScroll = await page.evaluate(() => {
    const doc = document.querySelector('#pip-frame').contentDocument;
    const view = doc.querySelector('.plc-lyrics-viewport');
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), 3000);
      view.addEventListener('scroll', () => {
        const active = view.querySelector('[aria-current="true"]');
        const rect = active.getBoundingClientRect();
        const bounds = view.getBoundingClientRect();
        clearTimeout(timer);
        resolve({ text: active.textContent, visible: rect.top >= bounds.top && rect.bottom <= bounds.bottom });
      }, { once: true });
      setActiveLyricIndex(11);
    });
  });
  assert.deepEqual(firstScroll, { text: 'We already knew the tune', visible: true });
  assert.ok(await viewport.evaluate(element => element.scrollTop > 0));
  await pip.getByRole('button', { name: 'Next track' }).click();
  await pip.getByText('Second', { exact: true }).waitFor();
  await pip.getByText('New song lyric 1', { exact: true }).waitFor();
  assert.equal(await viewport.evaluate(element => element.scrollTop), 0);
  await page.evaluate(() => setActiveLyricIndex(4));
  await pip.locator('[aria-current="true"]').getByText('New song lyric 5', { exact: true }).waitFor();
});

test('browsing Plex keeps its panel closed through a playback refresh until PiP regains focus', async t => {
  const { page, pip } = await fixture(t);
  const hostLyrics = page.getByRole('button', { name: 'Lyrics', exact: true });
  await page.getByRole('button', { name: 'Browse Plex' }).click();
  const browsing = pip.getByText('Browsing Plex', { exact: true });
  await browsing.waitFor();
  await page.locator('audio').evaluate(audio => { audio.currentTime = 91; });
  await pip.getByText('1:31', { exact: true }).waitFor();
  assert.equal(await hostLyrics.getAttribute('aria-pressed'), 'false');
  assert.ok(await browsing.isVisible());
  await pip.getByRole('button', { name: 'Pause' }).click();
  await pip.getByText('Then the whole room came alive', { exact: true }).waitFor();
  assert.equal(await hostLyrics.getAttribute('aria-pressed'), 'true');
});

for (const [state, message] of [['noLyrics', 'No lyrics for this song'], ['loadError', 'Plex could not load lyrics']]) {
  test(state + ' leaves controls available and shows the matching Plex status', async t => {
    const { pip } = await fixture(t, { state });
    const lyrics = pip.locator('.plc-lyrics-viewport');
    await lyrics.getByText(message, { exact: true }).waitFor();
    assert.equal(await lyrics.getByRole('button').count(), 0);
    await pip.getByRole('button', { name: 'Pause' }).click();
    await pip.getByRole('button', { name: 'Play', exact: true }).waitFor();
    assert.ok(await lyrics.getByText(message, { exact: true }).isVisible());
  });
}

test('the video editor stays inside narrow windows without covering transport or displacing compact controls', async t => {
  const { context, page, pip, requests, errors } = await openHarness(browser, { origin: 'http://127.0.0.1:4173' });
  t.after(() => context.close());
  const menu = pip.getByRole('button', { name: 'Display settings' });
  await menu.click();
  await pip.getByRole('checkbox', { name: 'Play saved videos' }).check();
  await menu.click();
  const editor = pip.locator('.plc-link-editor');
  await pip.getByText('Add music video', { exact: true }).click();
  await pip.getByLabel('YouTube link or video ID').fill('https://youtu.be/MockUpload1?si=private');
  for (const size of [[320, 600], [240, 180], [96, 96]]) {
    await resize(page, size);
    const controls = await pip.locator('.plc-controller').boundingBox();
    const panel = await editor.boundingBox();
    assert.ok(controls.y + controls.height <= panel.y + 1);
    assert.ok(await editor.evaluate(node => node.scrollWidth <= node.clientWidth + 1), size.join(' × '));
    assert.equal(await pip.getByRole('button', { name: 'Next track' }).isVisible(), true);
  }
  await pip.getByRole('button', { name: 'Save for later' }).click();
  await pip.getByText('Saved for next play').waitFor();
  await resize(page, [320, 600]);
  await pip.getByRole('button', { name: /Hide lyrics and pin/ }).click();
  assert.equal(await editor.isVisible(), false);
  await pip.getByRole('button', { name: 'Show lyrics in PiP' }).click();
  await pip.getByText('Change video', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});
