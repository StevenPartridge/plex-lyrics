const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => browser?.close());

const artwork = 'https://app.plex.tv/local-artwork.svg';
const videoId = 'MockUpload1';
const embed = 'https://www.youtube-nocookie.com/embed/' + videoId;
const player = { contentType: 'text/html', body: '<title>Fake player</title>' };

async function fixture(t, options) {
  const harness = await openHarness(browser, options);
  t.after(async () => {
    await harness.context.close();
    assert.deepEqual(harness.errors, []);
  });
  return harness;
}

// Supply the already-loaded queue as a Plex host would. Stable item IDs let
// the controller distinguish a reorder from a new occurrence of the song.
async function setQueue(page, upcoming) {
  await page.evaluate(titles => {
    const { title, artist } = navigator.mediaSession.metadata;
    const songs = [title, ...titles];
    const ids = songs.map(name => 'private-id-' + name);
    const entities = { playQueueItems: {}, metadataItems: {} };
    songs.forEach((name, i) => {
      const id = ids[i];
      entities.playQueueItems[id] = { playQueueItemID: id, metadataItem: id };
      entities.metadataItems[id] = { type: 'track', title: name, grandparentTitle: artist };
    });
    const playQueue = {
      playQueueID: 'private-queue', playQueueItems: ids, playQueueSelectedItemID: ids[0],
      currentIndex: 0, length: ids.length, repeat: false,
    };
    const state = { entities, ui: { audioVideoPlayer: { isOpen: true, playQueue } } };
    document.querySelector('[data-testid="playerControlsContainer"]').__reactFiber$fixture = {
      memoizedProps: { store: { getState: () => state } },
    };
  }, upcoming);
}

test('ordinary playback and Up next load only the artwork already supplied by Plex', async t => {
  const { page, pip, requests } = await fixture(t, {
    artwork,
    onRequest: request => request.url() === artwork
      ? { contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' } : null,
  });
  await setQueue(page, ['Second', 'Third']);
  await pip.getByText('Second', { exact: true }).waitFor();
  await pip.getByRole('button', { name: 'Pause' }).click();
  await pip.getByRole('button', { name: 'Play', exact: true }).click();
  await setQueue(page, ['Third', 'Second']);
  await pip.getByText('Third', { exact: true }).waitFor();
  assert.deepEqual(requests.map(r => [r.resourceType(), r.url()]), [['image', artwork]]);
});

async function enable(pip, action, enabled = true) {
  const menu = pip.getByRole('button', { name: 'Display settings' });
  if (await menu.getAttribute('aria-expanded') === 'false') await menu.click();
  if (!await pip.locator('[data-action="queuedVideos"]').isVisible()) {
    await pip.getByText('Music videos', { exact: true }).click();
  }
  await pip.locator('[data-action="' + action + '"]').setChecked(enabled);
}

async function setupLibrary(page, saved = null) {
  await page.evaluate(initial => {
    let row = initial;
    window.actions = [];
    window.addEventListener('plex-lyrics-library-request', event => {
      const { id, action, track, youtubeId } = JSON.parse(event.detail);
      window.actions.push({ action, track, youtubeId });
      let result = true;
      if (action === 'lookup') result = row && row.title === track.title ? row : null;
      if (action === 'save') row = { ...track, youtubeId };
      if (action === 'remove') row = null;
      window.dispatchEvent(new CustomEvent('plex-lyrics-library-response', {
        detail: JSON.stringify({ id, ok: true, result }),
      }));
    });
  }, saved);
}

async function toggle(pip, enabled = true) {
  await enable(pip, 'queuedVideos', enabled);
  await pip.getByRole('button', { name: 'Display settings' }).click();
}

test('a template contains only the current and three loaded songs, even with videos off', async t => {
  const { page, pip, requests } = await fixture(t);
  await setQueue(page, ['Second', 'Third', 'Fourth', 'Fifth']);
  await setupLibrary(page);
  await pip.getByRole('button', { name: 'Display settings' }).click();
  await pip.getByText('Music videos', { exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    pip.getByText('Export loaded tracks', { exact: true }).click(),
  ]);
  const json = await fs.readFile(await download.path(), 'utf8');
  const data = JSON.parse(json);
  assert.equal(data.version, 1);
  assert.equal(data.format, 'plex-lyrics-video-library');
  assert.deepEqual(data.tracks.map(row => row.title), ['First', 'Second', 'Third', 'Fourth']);
  assert.ok(data.tracks.every(row => row.youtubeId === null && row.artist === 'Fixture'));
  assert.doesNotMatch(json, /private-id|private-queue|https:|artwork/);
  assert.deepEqual(await page.evaluate(() => window.actions), []);
  assert.deepEqual(requests, []);
});

test('saving a link never fetches metadata or interrupts Plex, including after a seek and re-enable', async t => {
  const { page, pip, requests } = await fixture(t, { onRequest: () => player });
  await setQueue(page, ['Second', 'Third']);
  await setupLibrary(page);
  const add = pip.getByText('Add music video', { exact: true });
  assert.equal(await add.isVisible(), false);
  await toggle(pip);
  await add.click();
  const input = pip.getByLabel('YouTube link or video ID');
  await input.fill('https://youtube.com.evil.test/watch?v=' + videoId);
  await pip.getByText('Save for later').click();
  await pip.getByText(/11-character ID/).waitFor();
  await input.fill('https://youtu.be/' + videoId + '?si=private-tracker&t=15');
  await pip.getByText('Save for later').click();
  await pip.getByText('Saved for next play').waitFor();
  await page.locator('audio').evaluate(audio => {
    audio.currentTime = 100;
    audio.dispatchEvent(new Event('seeked'));
  });
  await toggle(pip, false);
  await toggle(pip);
  await pip.getByText('Change video', { exact: true }).waitFor();
  const actions = await page.evaluate(() => window.actions);
  assert.deepEqual(actions.filter(item => item.action === 'save'), [
    { action: 'save', track: { artist: 'Fixture', title: 'First' }, youtubeId: videoId },
  ]);
  assert.doesNotMatch(JSON.stringify(actions), /private-id|private-queue|private-tracker|Third/);
  assert.deepEqual(requests, []);
  assert.equal(await page.locator('audio').evaluate(audio => audio.paused), false);

  // A new queue occurrence of the very same song should play its saved video.
  const response = page.waitForResponse(embed + '?*');
  await page.evaluate(() => {
    const controls = document.querySelector('[data-testid="playerControlsContainer"]');
    const state = controls.__reactFiber$fixture.memoizedProps.store.getState();
    state.ui.audioVideoPlayer.playQueue.playQueueID = 'another-queue';
  });
  await response;
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.method(), 'GET');
  assert.equal(request.resourceType(), 'document');
  assert.equal((await request.allHeaders()).referer, 'https://app.plex.tv/');
  assert.deepEqual([...new URL(request.url()).searchParams.entries()].sort(), [
    ['autoplay', '0'], ['controls', '1'], ['enablejsapi', '1'], ['origin', 'https://app.plex.tv'], ['playsinline', '1'],
  ]);
  await toggle(pip, false);
  assert.equal(await pip.locator('.plc-video-stage iframe').count(), 0);
});

test('Play now holds Plex only after the save and Return to Plex permits changing or removing the link', async t => {
  const { page, pip, requests } = await fixture(t, { origin: 'http://127.0.0.1:4173' });
  await toggle(pip);
  await pip.getByText('Add music video', { exact: true }).click();
  const input = pip.getByLabel('YouTube link or video ID');
  await input.fill(videoId);
  await pip.getByText('Only this album').click();
  await pip.getByRole('button', { name: 'Play now' }).click();
  const back = pip.getByRole('button', { name: 'Return to Plex' });
  await back.waitFor();
  const paused = () => page.locator('audio').evaluate(audio => audio.paused);
  assert.equal(await paused(), true);
  await back.click();
  await pip.getByText('Change video', { exact: true }).click();
  assert.equal(await input.inputValue(), videoId);
  assert.equal(await pip.getByLabel('Only this album').isChecked(), true);
  await pip.getByText('Remove', { exact: true }).click();
  await pip.getByRole('button', { name: 'Cancel', exact: true }).click();
  await pip.getByText('Remove', { exact: true }).click();
  await pip.getByText('Remove video', { exact: true }).click();
  await pip.getByText('Add music video', { exact: true }).waitFor();
  assert.equal(await paused(), false);
  assert.deepEqual(requests, []);
});

test('when the queue is unavailable a link can still be saved without an embed', async t => {
  const { page, pip, requests } = await fixture(t);
  await setupLibrary(page);
  await toggle(pip);
  await pip.getByText('Add music video', { exact: true }).click();
  assert.equal(await pip.getByRole('button', { name: 'Play now' }).isDisabled(), true);
  await pip.getByLabel('YouTube link or video ID').fill(videoId);
  await pip.getByText('Save for later').click();
  await pip.getByText('Saved for next play').waitFor();
  await setQueue(page, ['Second']);
  await pip.getByText('Second', { exact: true }).waitFor();
  assert.deepEqual(requests, []);
});
