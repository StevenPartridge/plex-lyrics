const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright-core');

// Native Document PiP, extension worlds, service worker and manager. This
// optional check requires full Playwright Chromium, beyond CI's headless shell.
const fixture = `<!doctype html><title>Player</title>
  <div data-testid="playerControlsContainer">
    <div data-testid="playerControls">
      <button data-testid="pauseButton">Pause</button>
      <button data-testid="lyricsButton" aria-pressed="true">Lyrics</button>
    </div>
  </div>
  <script>
    navigator.mediaSession.metadata = new MediaMetadata({ artist: 'Fixture', title: 'First', album: 'Record' });
  </script>`;

test('Chrome extension saves links across worlds and refreshes native PiP when the manager changes', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plex-lyrics-extension-'));
  let context;
  t.after(async () => {
    try { await context?.close(); }
    finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  execFileSync(process.execPath, [require.resolve('../scripts/stage-runtime.mjs'), 'chrome', dir]);
  fs.cpSync(path.join(__dirname, '..', 'icons'), path.join(dir, 'icons'), { recursive: true });
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, offline: true,
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
  });
  context.setDefaultTimeout(10000);
  const unexpected = [];
  context.on('weberror', error => unexpected.push(error.error()));
  await context.routeWebSocket('**/*', socket => { unexpected.push(socket.url()); return socket.close(); });
  const url = 'https://app.plex.tv/';
  await context.route(/^https?:/, route => {
    if (route.request().isNavigationRequest() && route.request().url() === url) {
      return route.fulfill({ contentType: 'text/html', body: fixture });
    }
    unexpected.push(route.request().url());
    return route.abort();
  });

  const page = await context.newPage();
  await page.goto(url);
  const [pip] = await Promise.all([
    context.waitForEvent('page'), page.locator('#plex-lyrics-pip-button').click(),
  ]);
  const menu = pip.getByRole('button', { name: 'Display settings' });
  const music = pip.getByText('Music videos', { exact: true });
  await menu.click();
  await music.click();
  await pip.locator('[data-action=queuedVideos]').check();
  await menu.click();
  const input = pip.locator('[data-action=videoLink]');
  const save = pip.locator('[data-action=saveVideo]');
  await pip.getByText('Add music video').click();
  await input.fill('https://youtu.be/MockUpload1');
  await save.click();
  await pip.getByText('Saved for next play').waitFor();

  await pip.getByText('Change video').click();
  await pip.locator('[data-action=albumOnly]').check();
  await input.fill('MockUpload2');
  await save.click();
  await pip.locator('.plc-link-editor:not([open])').waitFor();
  await pip.getByText('Change video').click();
  assert.equal(await input.inputValue(), 'MockUpload2');
  await pip.locator('[data-action=askRemoveVideo]').click();
  await pip.locator('[data-action=removeVideo]').click();
  await pip.getByText('Removed', { exact: true }).waitFor();
  await pip.getByText('Change video').click();
  assert.equal(await input.inputValue(), 'MockUpload1');
  assert.deepEqual(await page.evaluate(() => globalThis.indexedDB.databases()), []);

  await menu.click();
  const open = pip.locator('[data-action=openLibrary]');
  if (!await open.isVisible()) await music.click();
  const [manager] = await Promise.all([context.waitForEvent('page'), open.click()]);
  await manager.getByText('MockUpload1').waitFor();
  assert.match(manager.url(), /^chrome-extension:\/\/[a-z]+\/library\.html$/);
  await manager.evaluate(() => { globalThis.location.hash = 'import'; });
  await manager.getByRole('button', { name: 'Edit First by Fixture' }).click();
  await manager.locator('#remove').click();
  await manager.locator('#remove').click();
  await menu.click();
  await pip.getByText('Add music video').waitFor();
  assert.deepEqual(unexpected, []);
});
