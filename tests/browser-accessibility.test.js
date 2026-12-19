const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => browser?.close());

test('one Tab stop per timed song and open picker, with arrow navigation and direct settings access', async t => {
  const { page, pip, context } = await openHarness(browser);
  t.after(() => context.close());
  const focus = locator => locator.evaluate(node => node === document.activeElement);
  const rating = pip.getByRole('button', { name: /^Rate this track/ });
  await rating.press('Enter');
  const hit = pip.locator('.plc-rating-hit[tabindex="0"]');
  assert.equal(await hit.count(), 1);
  await page.keyboard.press('ArrowRight');
  assert.equal(await hit.getAttribute('data-rating'), '3.5');
  assert.equal(await focus(hit), true);
  assert.notEqual(await hit.evaluate(node => getComputedStyle(node).outlineStyle), 'none');
  await page.keyboard.press('Enter');
  await pip.getByRole('button', { name: /currently 3.5 of 5 stars/ }).waitFor();
  const line = pip.locator('.plc-line[tabindex="0"]');
  assert.equal(await line.count(), 1);
  assert.equal(await line.getAttribute('aria-current'), 'true');
  await line.press('Home');
  assert.equal(await line.getAttribute('data-index'), '0');
  await page.keyboard.press('ArrowDown');
  assert.equal(await line.getAttribute('data-index'), '1');
  assert.equal(await page.locator('audio').evaluate(audio => audio.currentTime), 76);
  await page.keyboard.press('Space');
  assert.equal(await page.locator('audio').evaluate(audio => audio.currentTime), 33.5);
  await page.keyboard.press('Tab');
  const menu = pip.getByRole('button', { name: 'Display settings' });
  assert.equal(await focus(menu), true);
  await rating.press('Alt+Comma');
  assert.equal(await menu.getAttribute('aria-expanded'), 'true');
  assert.equal(await focus(menu), true);
  await page.keyboard.press('Escape');
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
});

test('touch rating uses ten adjacent targets at least 24 pixels wide in expanded and compact windows', async t => {
  const { page, pip, context } = await openHarness(browser, { hasTouch: true, reducedMotion: 'reduce' });
  t.after(() => context.close());
  for (const width of [320, 240]) {
    if (width === 240) {
      await pip.locator('.plc-lyrics-toggle').tap();
      await page.locator('#pip-frame').evaluate(frame => {
        frame.style.width = '240px';
        frame.style.height = '220px';
      });
    }
    await pip.locator('.plc-rating-trigger').tap();
    const hits = pip.locator('.plc-rating-hit');
    const usable = await hits.evaluateAll(items => items.map(item => {
      const rect = item.getBoundingClientRect();
      return rect.width >= 24 && rect.height >= 24 && rect.left >= 0 && rect.right <= innerWidth &&
        document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === item;
    }));
    assert.deepEqual(usable, Array(10).fill(true), 'touch at width ' + width);
    await hits.nth(6).tap();
    const raw = width === 320 ? '7' : '0';
    await page.locator('[role="slider"][aria-valuenow="' + raw + '"]').waitFor({ state: 'attached' });
    await pip.locator('.plc-rating-trigger[aria-expanded="false"]').waitFor();
  }
});

test('tiny windows wrap long lyrics and reveal the beginning of the active line', async t => {
  const { pip, context } = await openHarness(browser, {
    params: { width: 96, height: 96, line2: 'A very long line of music '.repeat(5) }, reducedMotion: 'reduce',
  });
  t.after(() => context.close());
  const active = pip.locator('.plc-line.is-active');
  const { font, top, viewport, overflow } = await active.evaluate(async line => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const lyrics = line.closest('.plc-lyrics-viewport');
    return {
      font: parseFloat(getComputedStyle(line).fontSize),
      top: line.getBoundingClientRect().top,
      viewport: lyrics.getBoundingClientRect().top,
      overflow: lyrics.scrollWidth - lyrics.clientWidth,
    };
  });
  assert.ok(font >= 12);
  assert.ok(top >= viewport - 1 && top <= viewport + 8, 'show the first words instead of the middle of a long line');
  assert.equal(overflow, 0);
});
