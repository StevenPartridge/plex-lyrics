const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

test('stationary playback produces no DOM writes and advancing time leaves controls and lyrics alone', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { pip, page } = await openHarness(browser);
  await pip.locator('.plc-time-elapsed').getByText('1:16').waitFor();
  const changes = await page.evaluate(async () => {
    const doc = document.querySelector('#pip-frame').contentDocument;
    await new Promise(resolve => doc.defaultView.requestAnimationFrame(() => doc.defaultView.requestAnimationFrame(resolve)));
    const writes = new Set();
    const observer = new MutationObserver(records => {
      for (const { target } of records) writes.add(target.className || target.tagName);
    });
    observer.observe(doc.documentElement, { subtree: true, attributes: true, childList: true });
    await new Promise(resolve => setTimeout(resolve, 650));
    const idle = [...writes];
    writes.clear();
    document.querySelector('audio').currentTime = 78;
    await new Promise(resolve => setTimeout(resolve, 650));
    observer.disconnect();
    return { idle, ticking: [...writes], elapsed: doc.querySelector('.plc-time-elapsed').textContent };
  });
  assert.deepEqual(changes.idle, []);
  assert.equal(changes.elapsed, '1:18');
  assert.ok(changes.ticking.every(name => /^(plc-progress(-fill)?|plc-time plc-time-elapsed)$/.test(name)), changes.ticking.join(', '));
});
