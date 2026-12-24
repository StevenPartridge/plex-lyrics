const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');

test('the marketplace gallery renders six current controller views offline with no private data', async t => {
  const { renderGallery } = await import('../tools/marketplace-assets.mjs');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const files = [];
  for await (const { file, png, text } of renderGallery(browser)) {
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1280, 800]);
    assert.match(text, /Plex Lyrics PiP/);
    if (file === '06-videos.png') {
      assert.match(text, /remember.*choice/i);
      assert.doesNotMatch(text, /for this session/i);
    }
    assert.doesNotMatch(text, /\/Users\/|127\.0\.0\.1|plex\.tv|server|Fixture|Primal Scream|Burning Wheel/i);
    files.push(file);
  }
  assert.deepEqual(files, [
    '01-lyrics.png', '02-compact.png', '03-timed.png', '04-rating.png', '05-layout.png', '06-videos.png',
  ]);
});
