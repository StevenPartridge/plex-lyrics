const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => browser?.close());

const generic = { artist: 'Fixture', title: 'First', youtubeId: 'MockUpload1' };
const album = { ...generic, album: 'Record', duration: 30, youtubeId: null };

async function fixture(t) {
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  context.setDefaultTimeout(5000);
  const errors = [];
  context.on('weberror', error => errors.push(error.error()));
  await context.route('**/*', route => {
    if (route.request().isNavigationRequest()) {
      return route.fulfill({ contentType: 'text/html', body: '<title>Storage</title>' });
    }
    errors.push(route.request().url());
    return route.abort();
  });
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  return async (origin = 'https://extension.test') => {
    const page = await context.newPage();
    await page.goto(origin + '/library.html');
    await page.addScriptTag({ path: require.resolve('../video-library.js') });
    await page.addScriptTag({ path: require.resolve('../library-store.js') });
    return page;
  };
}

const apply = (page, changes) => page.evaluate(batch => window.PlexLyricsPipLibraryStore.apply(batch), changes);
const list = page => page.evaluate(() => window.PlexLyricsPipLibraryStore.list());
const lookup = (page, track) => page.evaluate(row => window.PlexLyricsPipLibraryStore.lookup(row), track);

test('a reopened library reads only canonical rows, preferring an explicit unlinked album to a generic ID', async t => {
  const open = await fixture(t);
  const first = await open();
  await apply(first, [
    { before: null, after: { ...generic, artist: ' Fixture ', id: 'private', url: 'never stored' } },
    { before: null, after: album },
  ]);
  await first.close();
  const second = await open();
  assert.deepEqual(await list(second), [generic, album]);
  assert.deepEqual(await lookup(second, { ...album, title: 'FIRST' }), album);
  assert.deepEqual(await lookup(second, { ...album, album: 'Elsewhere' }), generic);
  assert.equal(await lookup(second, { ...album, artist: 'Other' }), null);
  await apply(second, [{ before: album, after: null }]);
  assert.deepEqual(await lookup(second, album), generic);
});

test('transactions reject invalid or stale changes without partly importing or undoing another edit', async t => {
  const open = await fixture(t);
  const page = await open();
  await apply(page, [{ before: null, after: album }]);
  for (const change of [
    { before: null, after: { ...album, title: 'New', youtubeId: 'invalid' } },
    { before: null, after: generic },
    { before: album, after: { ...album, artist: 'Wrong key' } },
    { before: { ...album, duration: 31 }, after: null },
    { before: null, after: album },
  ]) {
    await assert.rejects(apply(page, [{ before: null, after: generic }, change]));
    assert.deepEqual(await list(page), [album]);
  }
});

test('simultaneous editors cannot clobber one another and a subscribed manager learns of commits', async t => {
  const open = await fixture(t);
  const first = await open();
  const second = await open();
  const observer = await open();
  await observer.evaluate(() => {
    window.notices = 0;
    window.unsubscribe = window.PlexLyricsPipLibraryStore.subscribe(() => window.notices++);
  });
  const overwrite = page => page.evaluate(async row => {
    try {
      await window.PlexLyricsPipLibraryStore.apply([{ before: null, after: row }]);
      return 'saved';
    } catch (error) {
      return error.name;
    }
  }, page === first ? generic : { ...generic, youtubeId: 'MockUpload2' });
  const outcomes = await Promise.all([overwrite(first), overwrite(second)]);
  assert.deepEqual(outcomes.sort(), ['ConflictError', 'saved']);
  await observer.waitForFunction(() => window.notices === 1);
  await observer.evaluate(() => window.unsubscribe());
  assert.equal((await list(observer)).length, 1);
});

// The CI browser has no extension loader. Exercise the actual request handlers
// with a local runtime transport, browser-generated clicks and a separate PiP DOM.
async function bridge(t) {
  const open = await fixture(t);
  const page = await open('https://app.plex.tv');
  await page.evaluate(({ generic, album }) => {
    const sender = { id: 'fixture', frameId: 0, tab: { id: 12 }, url: location.href };
    const listener = () => ({ addListener(callback) { this.callback = callback; } });
    const runtime = {
      id: sender.id,
      getURL: path => 'chrome-extension://fixture/' + path,
      onConnect: listener(),
      onMessage: listener(),
      async openOptionsPage() { window.opened++; },
      sendMessage: (message, from = sender) => new Promise(resolve => {
        window.messages.push(message);
        if (!runtime.onMessage.callback(message, from, resolve)) resolve();
      }),
      connect({ name }) {
        const port = {
          name, sender,
          onDisconnect: listener(), onMessage: listener(),
          postMessage(message) { port.onMessage.callback(message); },
          disconnect() {},
        };
        runtime.onConnect.callback(port);
        return port;
      },
    };
    window.browser = { runtime };
    window.opened = window.changes = 0;
    window.messages = [];
    window.replies = [];
    const frame = document.body.appendChild(document.createElement('iframe'));
    frame.contentDocument.body.innerHTML = `
      <input type="checkbox" data-action="queuedVideos">
      <form data-artist="Fixture" data-title="First" data-album="Record">
        <input data-action="videoLink" value="https://youtu.be/MockUpload1">
        <input type="checkbox" data-action="albumOnly">
        <button type="button" data-action="saveVideo">Save</button>
        <button type="button" data-action="playVideoNow">Play</button>
        <button type="button" data-action="removeVideo">Remove</button>
      </form>
      <button data-action="openLibrary">Library</button>`;
    const pip = new EventTarget();
    Object.defineProperty(window, 'documentPictureInPicture', { value: pip });
    pip.window = frame.contentWindow;
    window.pending = { action: 'save', track: generic, youtubeId: generic.youtubeId, beforeExists: false, beforeYoutubeId: null };
    window.album = album;
    window.request = (data = window.pending) => {
      const detail = JSON.stringify({ id: 'request', ...data });
      window.dispatchEvent(new CustomEvent('plex-lyrics-library-request', { detail }));
    };
    frame.contentDocument.addEventListener('click', event => {
      if (event.target.closest('button')) window.request();
    });
    window.addEventListener('plex-lyrics-library-response', event => window.replies.push(JSON.parse(event.detail)));
    window.addEventListener('plex-lyrics-library-changed', () => window.changes++);
  }, { generic, album });
  await page.addScriptTag({ path: require.resolve('../library-background.js') });
  await page.addScriptTag({ path: require.resolve('../library-bridge.js') });
  await page.evaluate(() => documentPictureInPicture.dispatchEvent(new Event('enter')));
  await page.frameLocator('iframe').locator('[data-action=queuedVideos]').check();
  return page;
}

async function request(page, data, click) {
  await page.evaluate(({ data, click }) => {
    window.replies = [];
    window.pending = data;
    if (!click) window.request();
  }, { data, click });
  if (click) await page.frameLocator('iframe').getByRole('button', { name: click }).click();
  await page.waitForFunction(() => window.replies.length > 0);
  return page.evaluate(() => window.replies[0]);
}

test('the bridge only accepts scoped lookups and trusted PiP writes, including album overrides and removal', async t => {
  const page = await bridge(t);
  const save = { action: 'save', track: generic, youtubeId: generic.youtubeId, beforeExists: false, beforeYoutubeId: null };
  assert.equal((await request(page, save, 'Save')).ok, true);
  const read = { action: 'lookup', track: album };
  assert.deepEqual((await request(page, read)).result, generic);
  const pip = page.frameLocator('iframe');
  await pip.locator('[data-action=albumOnly]').check();
  await pip.locator('[data-action=videoLink]').fill('MockUpload2');
  const custom = { ...save, track: album, youtubeId: 'MockUpload2' };
  assert.equal((await request(page, custom, 'Play')).ok, true);
  assert.deepEqual((await request(page, read)).result, { ...album, youtubeId: custom.youtubeId });
  const remove = { action: 'remove', track: album, beforeExists: true, beforeYoutubeId: generic.youtubeId };
  assert.equal((await request(page, remove, 'Remove')).ok, false);
  assert.equal((await request(page, { ...remove, beforeYoutubeId: custom.youtubeId }, 'Remove')).ok, true);
  assert.deepEqual(await list(page), [generic]);
  assert.equal((await request(page, { action: 'open' }, 'Library')).ok, true);
  assert.deepEqual(await page.evaluate(() => [window.opened, window.changes]), [1, 0]);
  await page.evaluate(() => window.browser.runtime.sendMessage('library-changed', {
    id: 'fixture', url: window.browser.runtime.getURL('library.html') + '#import',
  }));
  assert.equal(await page.evaluate(() => window.changes), 1);
});

test('the isolated bridge blocks synthetic, replayed, mistargeted and oversized page requests', async t => {
  const page = await bridge(t);
  await page.evaluate(() => {
    window.request();
    window.request({ action: 'open' });
    window.request({ action: 'list' });
    window.request({ action: 'lookup', track: window.album, id: 'x'.repeat(65) });
    documentPictureInPicture.window.document.querySelector('[data-action=saveVideo]').click();
  });
  const save = { action: 'save', track: generic, youtubeId: generic.youtubeId, beforeExists: false, beforeYoutubeId: null };
  const saveButton = page.frameLocator('iframe').getByRole('button', { name: 'Save' });
  for (const tampered of [
    { ...save, track: album },
    { ...save, track: { ...generic, title: 'Other' } },
    { ...save, youtubeId: 'MockUpload2' },
    { action: 'open' },
  ]) {
    await page.evaluate(data => { window.pending = data; }, tampered);
    await saveButton.click();
    await page.evaluate(data => window.request(data), save);
  }
  await page.evaluate(() => {
    const pip = documentPictureInPicture;
    pip.window.document.querySelector('[data-action=queuedVideos]').checked = false;
    window.request({ action: 'lookup', track: window.album });
    pip.window = null;
    window.request({ action: 'lookup', track: window.album });
  });
  assert.deepEqual(await page.evaluate(() => window.messages), []);
  assert.deepEqual(await list(page), []);
});

test('changing the checkbox from a page script cannot opt back into library access', async t => {
  const page = await bridge(t);
  const input = page.frameLocator('iframe').locator('[data-action=queuedVideos]');
  await input.uncheck();
  await input.evaluate(box => {
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const read = { action: 'lookup', track: album };
  assert.equal((await request(page, read)).ok, false);
  await input.uncheck();
  await input.evaluate(box => box.click());
  assert.equal((await request(page, read)).ok, false);
  assert.deepEqual(await page.evaluate(() => window.messages), []);
  await input.uncheck();
  await input.check();
  assert.equal((await request(page, read)).ok, true);
});

test('an explicit blank album row cannot be silently replaced by a stale create', async t => {
  const page = await bridge(t);
  await apply(page, [{ before: null, after: album }]);
  await page.frameLocator('iframe').locator('[data-action=albumOnly]').check();
  const save = { action: 'save', track: album, youtubeId: generic.youtubeId, beforeExists: false, beforeYoutubeId: null };
  assert.equal((await request(page, save, 'Save')).ok, false);
  assert.deepEqual(await list(page), [album]);
  assert.equal((await request(page, { ...save, beforeExists: true }, 'Save')).ok, true);
  assert.deepEqual(await list(page), [{ ...album, youtubeId: generic.youtubeId }]);
});

test('the background rejects wrong senders and has no message for listing or bulk imports', async t => {
  const page = await bridge(t);
  const ignored = await page.evaluate(async () => {
    const { runtime } = window.browser;
    const sender = { id: 'fixture', frameId: 0, tab: { id: 12 }, url: location.href };
    const type = 'plex-lyrics-library';
    const open = { type, action: 'open' };
    for (const overrides of [
      { id: 'other' }, { frameId: 1 }, { tab: undefined }, { url: 'https://app.plex.tv.example.org/' },
    ]) {
      await runtime.sendMessage(open, { ...sender, ...overrides });
    }
    await runtime.sendMessage('library-changed', sender);
    const list = await runtime.sendMessage({ type, action: 'list', track: window.album }, sender);
    const apply = await runtime.sendMessage({ type, action: 'apply', track: window.album }, sender);
    return [window.opened, window.changes, list.ok, apply.ok];
  });
  assert.deepEqual(ignored, [0, 0, false, false]);
});
