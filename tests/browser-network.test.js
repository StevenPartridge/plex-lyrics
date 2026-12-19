const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright-core');
const { openHarness } = require('./helpers/browser-harness.js');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => browser?.close());

const artwork = 'https://app.plex.tv/local-artwork.svg';
const catalog = 'https://www.theaudiodb.com/api/v1/json/123/';
const artistSearch = catalog + 'search.php?s=Fixture';
const songSearch = title => catalog + 'searchtrack.php?s=Fixture&t=' + title;
const artistId = 'abcdefff-2345-4000-9000-111111111111';
const videoId = 'MockUpload1';
const wikidata = 'https://query.wikidata.org/sparql';
const metadata = 'https://www.youtube.com/oembed';
const embed = 'https://www.youtube-nocookie.com/embed/' + videoId;
const player = { contentType: 'text/html', body: '<title>Fake player</title>' };

function json(data) {
  return { json: data, headers: { 'access-control-allow-origin': '*' } };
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

test('session opt-in limits catalog and player requests to public matching data', async t => {
  const { context, page, pip, requests } = await fixture(t, {
    onRequest(request) {
      const url = new URL(request.url());
      const endpoint = url.origin + url.pathname;
      if (url.href === songSearch('First')) return json({ track: [{
        strArtist: 'Fixture', strTrack: 'First', strMusicBrainzArtistID: artistId,
      }] });
      if (endpoint === wikidata) return json({ results: { bindings: [{
        song: { value: 'https://www.wikidata.org/entity/Q1' },
        label: { value: 'First' }, video: { value: videoId },
      }] } });
      if (endpoint === metadata) return json({ title: 'Fixture - First (Official Video)', author_name: 'Fixture' });
      if (endpoint === embed) return player;
      if (url.href === songSearch('Second')) return json({ track: null });
      if (url.href === artistSearch) return json({ artists: null });
    },
  });
  await context.addCookies([catalog, wikidata, metadata].map(url => ({
    name: 'synthetic', value: 'private', url, sameSite: 'None', secure: true,
  })));
  await setQueue(page, ['Second', 'Third', 'Fourth']);
  await pip.getByText('Second', { exact: true }).waitFor();
  assert.deepEqual(requests.map(r => r.url()), []);
  await Promise.all([
    page.waitForResponse(embed + '?*'), page.waitForResponse(artistSearch), enable(pip, 'queuedVideos'),
  ]);
  const urls = requests.map(r => new URL(r.url()));
  assert.deepEqual(urls.map(url => url.href.startsWith(catalog) ? url.href : url.origin + url.pathname).sort(), [
    songSearch('First'), songSearch('Second'), artistSearch, wikidata, metadata, embed,
  ].sort());
  const params = endpoint => urls.find(u => u.origin + u.pathname === endpoint).searchParams;
  const query = params(wikidata);
  assert.deepEqual([...query.keys()].sort(), ['format', 'query']);
  assert.equal(query.get('format'), 'json');
  assert.ok(query.get('query').includes(artistId));
  assert.doesNotMatch(query.get('query'), /private|fixture|first|second/i);
  assert.deepEqual([...params(metadata).entries()].sort(), [
    ['format', 'json'], ['url', 'https://www.youtube.com/watch?v=' + videoId],
  ]);
  assert.deepEqual([...params(embed).entries()].sort(), [
    ['autoplay', '0'], ['controls', '1'], ['enablejsapi', '1'], ['origin', 'https://app.plex.tv'], ['playsinline', '1'],
  ]);
  for (const request of requests) {
    assert.equal(request.method(), 'GET');
    assert.equal(request.postData(), null);
    const headers = await request.allHeaders();
    if (request.url().startsWith(embed + '?')) {
      assert.equal(request.resourceType(), 'document');
      assert.equal(headers.referer, 'https://app.plex.tv/');
    } else {
      assert.equal(request.resourceType(), 'fetch');
      assert.equal(headers.cookie, undefined);
      assert.equal(headers.authorization, undefined);
      assert.equal(headers.referer, undefined);
    }
  }
});

// Stall a real fetch at the browser boundary. A late response would trigger
// Wikidata if the old lookup still had permission to proceed.
async function holdLookup(t, { skipping = false } = {}) {
  const pending = songSearch(skipping ? 'Fourth' : 'Second');
  const delayed = Promise.withResolvers();
  t.after(() => delayed.resolve());
  const { page, pip, requests } = await fixture(t, {
    async onRequest(request) {
      const url = new URL(request.url());
      const row = { strArtist: 'Fixture', strTrack: url.searchParams.get('t') };
      if (url.href === pending) {
        await delayed.promise;
        return json({ track: [{ ...row, strMusicBrainzArtistID: artistId }] });
      }
      if (url.href === songSearch('First') || url.href === songSearch('Replacement')) {
        return json({ track: [{ ...row, strMusicVid: 'https://youtu.be/' + videoId }] });
      }
      if (url.href === songSearch('Second') || url.href === songSearch('Third')) return json({ track: null });
      if (url.href === artistSearch) return json({ artists: null });
      if (url.origin + url.pathname === embed) return player;
    },
  });
  await setQueue(page, ['Second', 'Third', 'Fourth', 'Fifth']);
  await Promise.all([
    page.waitForResponse(embed + '?*'),
    skipping ? page.waitForResponse(artistSearch) : page.waitForRequest(pending),
    enable(pip, 'queuedVideos'),
  ]);
  const allowed = [songSearch('First'), songSearch('Second')];
  if (skipping) {
    allowed.push(artistSearch);
    assert.deepEqual(requests.filter(r => r.resourceType() === 'fetch').map(r => r.url()), allowed);
    await Promise.all([page.waitForRequest(pending), enable(pip, 'videosOnly')]);
    allowed.push(songSearch('Third'), songSearch('Fourth'));
  }
  async function checkCancellation(action, additional = []) {
    const [aborted] = await Promise.all([
      page.waitForEvent('requestfailed', r => r.url() === pending),
      action().then(delayed.resolve),
    ]);
    assert.match(aborted.failure().errorText, /ABORTED/);
    const observed = requests.map(r => r.url().startsWith(embed + '?') ? embed : r.url());
    assert.deepEqual(observed.sort(), [...allowed, embed, ...additional].sort());
  }
  return { page, pip, checkCancellation };
}

for (const close of [false, true]) {
  const action = close ? 'closing PiP' : 'disabling videos';
  test(action + ' cancels matching, removes the embed and leaves Up next local', async t => {
    const { page, pip, checkCancellation } = await holdLookup(t);
    await checkCancellation(async () => {
      if (close) await pip.getByRole('button', { name: 'Close Lyrics PiP' }).click();
      else await enable(pip, 'queuedVideos', false);
      assert.equal(await pip.locator('iframe').count(), 0);
      await setQueue(page, ['Unshared']);
      if (close) await page.getByRole('button', { name: 'Open lyrics Picture-in-Picture' }).press('Enter');
      await pip.getByText('Unshared', { exact: true }).waitFor();
      assert.equal(await pip.locator('[data-action="queuedVideos"]').isChecked(), false);
    });
  });
}

test('revoking skipping aborts the third successor lookup and restores the immediate one', async t => {
  const { pip, checkCancellation } = await holdLookup(t, { skipping: true });
  await checkCancellation(async () => {
    await enable(pip, 'videosOnly', false);
    await pip.getByText('Second', { exact: true }).waitFor();
  });
});

test('a new earlier match cancels a pending search even inside the allowed window', async t => {
  const { page, pip, checkCancellation } = await holdLookup(t, { skipping: true });
  await checkCancellation(async () => {
    await Promise.all([
      page.waitForResponse(songSearch('Replacement')),
      setQueue(page, ['Replacement', 'Second', 'Fourth', 'Third']),
    ]);
    await pip.getByText('Replacement', { exact: true }).waitFor();
  }, [songSearch('Replacement')]);
});
