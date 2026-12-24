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

test('Chrome remembers playback across restarts and refreshes native PiP when the manager changes', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plex-lyrics-extension-'));
  let context;
  t.after(async () => {
    try { await context?.close(); }
    finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  const extension = path.join(dir, 'extension');
  fs.mkdirSync(extension);
  execFileSync(process.execPath, [require.resolve('../scripts/stage-runtime.mjs'), 'chrome', extension]);
  fs.cpSync(path.join(__dirname, '..', 'icons'), path.join(extension, 'icons'), { recursive: true });
  const unexpected = [];
  const url = 'https://app.plex.tv/';
  async function launch() {
    await context?.close();
    context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
      channel: 'chromium', headless: true, offline: true,
      args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
    });
    context.setDefaultTimeout(10000);
    context.on('weberror', error => unexpected.push(error.error()));
    await context.routeWebSocket('**/*', socket => { unexpected.push(socket.url()); return socket.close(); });
    await context.route(/^https?:/, route => {
      if (route.request().isNavigationRequest() && route.request().url() === url) {
        return route.fulfill({ contentType: 'text/html', body: fixture });
      }
      unexpected.push(route.request().url());
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(url);
    return page;
  }

  async function openPip(page, expected) {
    // Wait for an actual preference response before asserting the unchecked
    // state. A checkbox is always unchecked until restoration finishes.
    await page.evaluate(() => {
      let id;
      globalThis.addEventListener('plex-lyrics-library-request', event => {
        const request = JSON.parse(event.detail);
        if (request.action === 'videosEnabled') id = request.id;
      });
      globalThis.addEventListener('plex-lyrics-library-response', event => {
        const response = JSON.parse(event.detail);
        if (id && response.id === id) globalThis.setting = response;
      });
    });
    const [view] = await Promise.all([
      context.waitForEvent('page'), page.locator('#plex-lyrics-pip-button').click(),
    ]);
    await page.waitForFunction(() => globalThis.setting?.ok);
    assert.equal(await page.evaluate(() => globalThis.setting.result), expected);
    return view;
  }
  const page = await launch();
  const pip = await openPip(page, false);
  const menu = pip.getByRole('button', { name: 'Display settings' });
  const choice = view => view.getByRole('checkbox', { name: 'Play saved videos' });
  await menu.click();
  assert.equal(await choice(pip).isChecked(), false);
  await pip.locator('label').filter({ has: choice(pip) }).click();
  assert.equal(await choice(pip).isChecked(), true);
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
  const [manager] = await Promise.all([context.waitForEvent('page'), open.click()]);
  await manager.getByText('MockUpload1').waitFor();
  assert.match(manager.url(), /^chrome-extension:\/\/[a-z]+\/library\.html$/);
  await manager.evaluate(() => { globalThis.location.hash = 'import'; });
  await manager.getByRole('button', { name: 'Edit First by Fixture' }).click();
  await manager.locator('#remove').click();
  await manager.locator('#remove').click();
  await menu.click();
  await pip.getByText('Add music video').waitFor();

  // A fresh host page must restore access across both extension worlds.
  // An editor appearing proves a real lookup succeeded after restoration.
  await pip.close();
  await page.reload();
  const restored = await openPip(page, true);
  await restored.getByText('Add music video', { exact: true }).waitFor();
  await restored.getByRole('button', { name: 'Display settings' }).click();
  assert.equal(await choice(restored).isChecked(), true);
  const restarted = await openPip(await launch(), true);
  await restarted.getByText('Add music video', { exact: true }).waitFor();
  await restarted.getByRole('button', { name: 'Display settings' }).click();
  assert.equal(await choice(restarted).isChecked(), true);
  await choice(restarted).uncheck();
  const disabled = await openPip(await launch(), false);
  await disabled.getByRole('button', { name: 'Display settings' }).click();
  assert.equal(await choice(disabled).isChecked(), false);
  assert.deepEqual(unexpected, []);
});
