const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');

const screenshots = ['01-lyrics.png', '02-compact.png', '03-timed.png', '04-rating.png', '05-videos.png'];
const tiles = { 'promo-440x280.png': [440, 280], 'promo-1400x560.png': [1400, 560] };

// CI only installs the Chromium shell. Exercise both compositions here and
// run the Firefox generator in its own engine when preparing the AMO listing.
for (const store of ['firefox', 'chrome']) {
  test(store + ' gallery shows the current controller without fixture controls or private data', async t => {
    const { renderGallery } = await import('../tools/marketplace-assets.mjs');
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const files = [];
    for await (const { file, png, text } of renderGallery(browser, store)) {
      const size = [png.readUInt32BE(16), png.readUInt32BE(20)];
      assert.deepEqual(size, tiles[file] || [1280, 800]);
      if (store === 'firefox') assert.doesNotMatch(text, /Plex Lyrics PiP/);
      else assert.match(text, /Plex Lyrics\s+PiP/);
      if (file === '01-lyrics.png' || file === '02-compact.png') {
        assert.match(text, /Second Sun/);
        assert.match(text, /North Pier/);
      }
      if (file === '02-compact.png') assert.match(text, /Show Lyrics/);
      if (file === '05-videos.png') {
        for (const label of ['Add music video', 'Only this album', 'Save for later', 'Play now']) {
          assert.ok(text.includes(label), label);
        }
      }
      assert.doesNotMatch(text, /\/Users\/|127\.0\.0\.1|plex\.tv|server|Fixture|Primal Scream|Burning Wheel|Offline demo|Finish video|MockUpload/i);
      files.push(file);
    }
    assert.deepEqual(files, store === 'chrome' ? [...screenshots, ...Object.keys(tiles)] : screenshots);
  });
}
