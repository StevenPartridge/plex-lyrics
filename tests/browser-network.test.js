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
const iframeApi = 'https://www.youtube.com/iframe_api';
const embed = 'https://www.youtube-nocookie.com/embed/' + videoId;

// Served only at the intercepted API URL. The extension still has to create
// the embed, load the script, handle its callbacks and read its moving clock.
function installPlayerApi() {
  class Player {
    constructor(frame, { events }) {
      if (!(frame instanceof HTMLIFrameElement)) throw Error('Expected the existing YouTube iframe');
      this.frame = frame;
      this.events = events;
      frame.addEventListener('fixture-end', () => this.changeState(0));
      this.videoId = new URL(frame.src).pathname.split('/').at(-1);
      this.state = 5;
      this.volume = 100;
      this.muted = false;
      this.position = 0;
      queueMicrotask(() => {
        events.onReady({ target: this });
        this.changeState(5);
      });
    }
    changeState(data) {
      this.state = data;
      this.events.onStateChange({ target: this, data });
    }
    cueVideoById({ videoId }) {
      // The previous ENDED can still be reported while the next cue loads.
      this.changeState(0);
      this.videoId = videoId;
      this.position = 0;
      this.changeState(5);
    }
    loadVideoById({ videoId, startSeconds }) {
      this.videoId = videoId;
      this.position = startSeconds;
      this.frame.dataset.startedAt = String(startSeconds);
      this.playVideo();
    }
    getIframe() { return this.frame; }
    getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.videoId; }
    getPlayerState() { return this.state; }
    getDuration() { return 180; }
    getCurrentTime() { return this.position + (this.state === 1 ? (performance.now() - this.start) / 1000 : 0); }
    getVolume() { return this.volume; }
    setVolume(level) { this.volume = level; }
    isMuted() { return this.muted; }
    mute() { this.muted = true; }
    unMute() { this.muted = false; }
    playVideo() { this.start = performance.now(); this.changeState(1); }
    pauseVideo() { this.position = this.getCurrentTime(); this.changeState(2); }
    destroy() { this.frame.remove(); }
  }
  window.YT = { Player, PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } };
  window.onYouTubeIframeAPIReady();
}

function youtubeResponse(request) {
  if (request.url() === iframeApi) return { contentType: 'application/javascript', body: '(' + installPlayerApi + ')()' };
  if (request.url().startsWith(embed + '?')) return { contentType: 'text/html', body: '<title>Fake player</title>' };
  return null;
}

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
    const audio = document.querySelector('audio');
    if (!Object.hasOwn(audio, 'currentSrc')) Object.defineProperties(audio, {
      currentSrc: { get: () => 'blob:fixture-' + navigator.mediaSession.metadata.title },
      readyState: { value: 4 },
    });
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
  await pip.locator('[data-action="' + action + '"]').setChecked(enabled);
}

async function setupLibrary(page, ...saved) {
  await page.evaluate(initial => {
    const rows = new Map(initial.map(row => [row.title, row]));
    window.actions = [];
    window.addEventListener('plex-lyrics-library-request', event => {
      const { id, action, track, youtubeId } = JSON.parse(event.detail);
      window.actions.push({ action, track, youtubeId });
      let result = action !== 'videosEnabled';
      if (action === 'lookup') result = rows.get(track.title) ?? null;
      if (action === 'save') rows.set(track.title, { ...track, youtubeId });
      if (action === 'remove') rows.delete(track.title);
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
  const { page, pip, requests } = await fixture(t, { onRequest: youtubeResponse });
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
  await Promise.all([
    page.waitForResponse(embed + '?*'),
    page.waitForResponse(iframeApi),
    page.evaluate(() => {
      const controls = document.querySelector('[data-testid="playerControlsContainer"]');
      const state = controls.__reactFiber$fixture.memoizedProps.store.getState();
      state.ui.audioVideoPlayer.playQueue.playQueueID = 'another-queue';
    }),
  ]);
  assert.deepEqual(requests.map(r => r.resourceType()).sort(), ['document', 'script']);
  const script = requests.find(r => r.resourceType() === 'script');
  assert.equal(script.url(), iframeApi);
  assert.equal(script.method(), 'GET');
  assert.match(script.frame().url(), /^data:text\/html/);
  const request = requests.find(r => r.resourceType() === 'document');
  assert.equal(request.method(), 'GET');
  assert.equal((await request.allHeaders()).referer, 'https://app.plex.tv/');
  assert.deepEqual([...new URL(request.url()).searchParams.entries()].sort(), [
    ['autoplay', '0'], ['controls', '1'], ['enablejsapi', '1'], ['origin', 'null'], ['playsinline', '1'],
    ['widget_referrer', 'https://app.plex.tv'],
  ]);
  await toggle(pip, false);
  assert.equal(await pip.locator('.plc-video-stage iframe').count(), 0);
});

test('a linked successor stays local until selected, then plays in an isolated frame controlled by PiP', async t => {
  const { page, pip, requests } = await fixture(t, { onRequest: youtubeResponse });
  await setQueue(page, ['Second', 'Third']);
  await setupLibrary(page,
    { artist: 'Fixture', title: 'Second', youtubeId: videoId },
    { artist: 'Fixture', title: 'Third', youtubeId: 'MockUpload2' });
  const paused = () => page.locator('audio').evaluate(audio => audio.paused);
  const linked = pip.locator('.plc-up-next[data-video=true]');
  await toggle(pip);
  await linked.getByText('Second', { exact: true }).waitFor();
  assert.equal(await paused(), false);
  assert.deepEqual(requests, []);

  await page.evaluate(() => {
    const controls = document.querySelector('[data-testid="playerControlsContainer"]');
    const { playQueue } = controls.__reactFiber$fixture.memoizedProps.store.getState().ui.audioVideoPlayer;
    playQueue.currentIndex = 1;
    playQueue.playQueueSelectedItemID = playQueue.playQueueItems[1];
    navigator.mediaSession.metadata.title = 'Second';
  });
  await linked.getByText('Third', { exact: true }).waitFor();
  await pip.getByText('Playing Second', { exact: true }).waitFor({ state: 'attached' });
  assert.equal(await paused(), true);
  const frame = pip.locator('.plc-video-stage iframe');
  assert.equal(await frame.count(), 1);
  const sandbox = await frame.getAttribute('sandbox');
  assert.match(sandbox, /\ballow-scripts\b/);
  assert.doesNotMatch(sandbox, /allow-top-navigation/);
  const child = frame.contentFrame().locator('iframe');
  // The data document is opaque, while the embed keeps its own YouTube origin.
  assert.deepEqual(await child.evaluate(() => {
    const blocked = [window.parent, window.top].every(win => {
      try { void win.document; return false; } catch (error) { return error.name === 'SecurityError'; }
    });
    return { origin: window.origin, blocked, api: typeof window.YT?.Player };
  }), { origin: 'null', blocked: true, api: 'function' });
  const bounds = await child.boundingBox();
  assert.ok(bounds.width >= 200 && bounds.height >= 200);
  assert.deepEqual(await child.contentFrame().locator('title').evaluate(() => ({
    origin: window.origin, autoplay: document.featurePolicy.allowsFeature('autoplay'),
    fullscreen: document.featurePolicy.allowsFeature('fullscreen'),
  })), { origin: new URL(embed).origin, autoplay: true, fullscreen: true });
  assert.equal(await page.evaluate(() => [window, document.querySelector('#pip-frame').contentWindow].some(win =>
    'YT' in win || 'onYouTubeIframeAPIReady' in win ||
    Array.from(win.document.scripts).some(script => script.src && new URL(script.src).origin !== location.origin))), false);
  await pip.getByRole('button', { name: 'Pause', exact: true }).click();
  await pip.getByRole('button', { name: 'Play', exact: true }).waitFor();
  assert.equal(await paused(), true);
  await pip.getByRole('button', { name: 'Return to Plex' }).click();
  await frame.waitFor({ state: 'detached' });
  assert.equal(await paused(), false);
  assert.deepEqual(requests.map(r => r.url().split('?')[0]).sort(), [embed, iframeApi].sort());
});

test('a linked song starts automatically when Plex publishes its title before starting its audio', async t => {
  const api = Promise.withResolvers();
  const { page, pip, requests } = await fixture(t, { async onRequest(request) {
    if (request.url() === iframeApi) await api.promise;
    return youtubeResponse(request);
  } });
  await setQueue(page, ['Second']);
  await setupLibrary(page, { artist: 'Fixture', title: 'Second', youtubeId: videoId });
  await toggle(pip);
  await pip.locator('.plc-up-next[data-video=true]').waitFor();
  try {
    const loading = page.waitForRequest(iframeApi);
    await page.evaluate(() => {
      const controls = document.querySelector('[data-testid="playerControlsContainer"]');
      const { playQueue } = controls.__reactFiber$fixture.memoizedProps.store.getState().ui.audioVideoPlayer;
      playQueue.currentIndex = 1;
      playQueue.playQueueSelectedItemID = playQueue.playQueueItems[1];
      navigator.mediaSession.metadata.title = 'Second';
      document.querySelector('audio').currentTime = 0.02;
    });
    await loading;
    await page.locator('audio').evaluate(audio => audio.play());
  } finally {
    api.resolve();
  }
  await pip.getByText('Playing Second', { exact: true }).waitFor({ state: 'attached' });
  assert.equal(await pip.locator('.plc-lyrics-viewport').isVisible(), false);
  assert.equal(await page.locator('audio').evaluate(audio => audio.paused && !audio.muted), true);
  assert.equal(requests.filter(r => r.url() === iframeApi).length, 1);
});

test('a late end from the previous upload does not stop clock sampling on a reused player', async t => {
  const { page, pip, requests } = await fixture(t, { onRequest: youtubeResponse });
  await setQueue(page, ['Second']);
  await setupLibrary(page,
    { artist: 'Fixture', title: 'First', youtubeId: videoId },
    { artist: 'Fixture', title: 'Second', youtubeId: 'MockUpload2' });
  await page.evaluate(() => {
    window.nextFixtureTrack = () => {
      const controls = document.querySelector('[data-testid="playerControlsContainer"]');
      const { playQueue } = controls.__reactFiber$fixture.memoizedProps.store.getState().ui.audioVideoPlayer;
      playQueue.currentIndex = 1;
      playQueue.playQueueSelectedItemID = playQueue.playQueueItems[1];
      return { title: 'Second', artist: 'Fixture', album: 'Private' };
    };
  });
  await toggle(pip);
  await pip.getByText('Playing First', { exact: true }).waitFor({ state: 'attached' });
  const child = pip.frameLocator('.plc-video-stage iframe').locator('iframe');
  await child.dispatchEvent('fixture-end');
  await pip.getByText('Playing Second', { exact: true }).waitFor({ state: 'attached' });
  assert.equal(await page.locator('audio').evaluate(audio => audio.paused), true);
  assert.deepEqual(requests.map(r => r.url().split('?')[0]).sort(), [embed, iframeApi].sort());
});

test('turning videos off during an API load removes the frame and gives the recording back to Plex', async t => {
  const pending = Promise.withResolvers();
  const { page, pip } = await fixture(t, {
    async onRequest(request) {
      if (request.url() === iframeApi) await pending.promise;
      return youtubeResponse(request);
    },
  });
  await setQueue(page, []);
  await setupLibrary(page, { artist: 'Fixture', title: 'First', youtubeId: videoId });
  const audio = page.locator('audio');
  const frame = pip.locator('.plc-video-stage iframe');
  try {
    await Promise.all([page.waitForRequest(iframeApi), toggle(pip)]);
    assert.equal(await frame.count(), 1);
    assert.equal(await audio.evaluate(node => node.paused), true);
    await toggle(pip, false);
    assert.equal(await frame.count(), 0);
  } finally {
    pending.resolve();
  }
  assert.deepEqual(await audio.evaluate(node => [node.paused, node.currentTime]), [false, 76]);
});

test('Play now starts at the same fraction of a different-length video and keeps the Plex position', async t => {
  const { page, pip } = await fixture(t, { onRequest: youtubeResponse, params: { duration: 304 } });
  await setQueue(page, []);
  await setupLibrary(page);
  await toggle(pip);
  await pip.getByText('Add music video', { exact: true }).click();
  await pip.getByLabel('YouTube link or video ID').fill(videoId);
  await pip.getByRole('button', { name: 'Play now' }).click();
  await pip.getByText('Playing First', { exact: true }).waitFor({ state: 'attached' });
  const iframe = pip.frameLocator('.plc-video-stage iframe').locator('iframe');
  assert.equal(await iframe.getAttribute('data-started-at'), '45');
  await pip.getByRole('button', { name: 'Return to Plex' }).click();
  assert.deepEqual(await page.locator('audio').evaluate(audio => [audio.currentTime, audio.paused]), [76, false]);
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
