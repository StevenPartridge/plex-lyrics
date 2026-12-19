const test = require('node:test');
const assert = require('node:assert/strict');
const { create, conflictsWithRecording } = require('../video-catalog.js');

const entry = { artist: 'Paper & Pine', title: 'Déjà Vu', id: 'private occurrence' };
const id = 'qp40OQl9lXE';
const row = { strArtist: 'Paper and Pine', strTrack: 'Deja Vu', strMusicVid: 'https://youtu.be/' + id };
const signal = new AbortController().signal;

// Keep the primary search tests scoped to track requests. The separate
// artist lookup has no identity to offer in these fixtures.
function trackCatalog(host, onCheck) {
  return create({ fetch(url, options) {
    if (url.pathname === '/api/v1/json/123/search.php') {
      assert.equal(url.origin, 'https://www.theaudiodb.com');
      return { ok: true, json: async () => ({ artists: null }) };
    }
    assert.equal(url.pathname, '/api/v1/json/123/searchtrack.php');
    return host.fetch(url, options);
  } }, onCheck);
}

function catalog(track) {
  const calls = [];
  const find = trackCatalog({ async fetch(url, options) {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ track }) };
  } });
  return { find, calls };
}

test('uses the public track search, sends only artist and title, and caches the result within the session', async () => {
  const f = catalog([row]);
  const expected = { artist: entry.artist, title: entry.title, id };
  assert.deepEqual(await f.find(entry, signal), expected);
  assert.deepEqual(await f.find({ ...entry, id: 'another occurrence' }, signal), expected);
  assert.equal(f.calls.length, 1);
  const { url, options } = f.calls[0];
  assert.equal(url.origin + url.pathname, 'https://www.theaudiodb.com/api/v1/json/123/searchtrack.php');
  assert.deepEqual([...url.searchParams], [['s', entry.artist], ['t', entry.title]]);
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.redirect, 'error');
  assert.equal(options.cache, 'no-store');
});

test('ranks exact titles above remaster equivalents and preserves mix and performance qualifiers', async () => {
  const exact = { ...row, strTrack: 'Deja Vu (2011 Remaster)', strMusicVid: 'https://www.youtube.com/watch?v=NLsaJms6wBQ' };
  const f = catalog([{ ...row, strArtist: 'Somebody Else' }, { ...row, strTrack: 'Deja Vu (Live)' }, row, exact]);
  const remastered = { ...entry, title: 'Déjà Vu (2011 Remaster)' };
  assert.equal((await f.find(remastered, signal)).id, 'NLsaJms6wBQ');
  assert.equal(f.calls[0].url.searchParams.get('t'), entry.title);
  assert.equal((await catalog([row]).find(remastered, signal)).id, id);
  for (const suffix of [' (Live)', ' - Remix', ' (Acoustic)']) {
    assert.equal(await catalog([row]).find({ ...entry, title: entry.title + suffix }, signal), null);
  }
  assert.equal(await catalog([{ ...row, strArtist: 'Paper' }]).find(entry, signal), null);
});

test('a missing track, missing video or invalid URL leaves playback in Plex', async () => {
  for (const track of [null, [], [null], ...[
    null, 'bad url', 'https://youtube.com.example/watch?v=' + id,
    'https://youtube.com@fake.test/watch?v=' + id, 'https://vimeo.com/' + id,
    'https://youtube.com/watch?list=' + id, 'javascript:alert(1)', 'https://youtu.be/short',
  ].map(strMusicVid => [{ ...row, strMusicVid }])]) {
    const f = catalog(track);
    assert.equal(await f.find(entry, signal), null);
    assert.equal(await f.find(entry, signal), null);
    // A missing record can retry the artist's "&" spelling as "and".
    assert.equal(f.calls.length, track?.[0] ? 1 : 2);
  }
});

test('HTTP errors, malformed responses and rate limits are distinct from a catalog miss', async () => {
  let response = { ok: false, status: 500 };
  let calls = 0;
  const find = trackCatalog({ fetch: async () => { calls++; return response; } });
  await assert.rejects(find(entry, signal), /unavailable/);
  response = { ok: true, json: async () => ({ error: 'bad request' }) };
  await assert.rejects(find(entry, signal), /Invalid/);
  response = { ok: false, status: 429 };
  await assert.rejects(find(entry, signal), /unavailable/);
  await assert.rejects(find(entry, signal), /rate limit/);
  assert.equal(calls, 3);
});

test('TheAudioDB allows 30 track and artist requests per rolling minute across video sessions', async t => {
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const calls = [], checks = [];
  const host = { fetch(url) {
    calls.push(url.pathname);
    if (url.pathname.endsWith('/search.php')) return json({ artists: null });
    const title = url.searchParams.get('t');
    return json({ track: title === 'Missing' ? null : [{ ...row, strTrack: title }] });
  } };
  const find = create(host, song => checks.push(song.title));
  await find(entry, signal);
  now = 59_999;
  for (let i = 0; i < 28; i++) await find({ ...entry, title: 'Song ' + i }, signal);
  // The 30th request finds no track. Its artist fallback must wait.
  const missing = { artist: 'Band', title: 'Missing' };
  await assert.rejects(find(missing, signal), /rate limit/);
  assert.equal(checks.length, 29);
  assert.equal((await find(entry, signal)).id, id, 'cached results need no request');
  const nextSession = create(host);
  await assert.rejects(nextSession(entry, signal), /rate limit/);
  assert.equal(calls.length, 30);

  // Only the first request has expired. Concurrent lookups share this one slot.
  now = 60_000;
  const first = nextSession(entry, signal);
  await assert.rejects(find(missing, signal), /rate limit/);
  assert.equal((await first).id, id);
  assert.equal(calls.length, 31);
  now = 119_999;
  assert.equal(await find(missing, signal), null);
  assert.equal(checks.length, 30, 'only a completed lookup records the miss');
  assert.equal(calls.at(-1), '/api/v1/json/123/search.php');
});

test('a 429 pauses the provider for at least a minute and honors Retry-After across video toggles', async t => {
  const start = Date.UTC(2026, 0, 1);
  let now;
  t.mock.method(Date, 'now', () => now);
  for (const [header, delay] of [[null, 60], ['2', 60], ['90', 90], [new Date(start + 120_000).toUTCString(), 120]]) {
    now = start;
    let calls = 0;
    const host = { fetch() {
      if (++calls === 1) return { ok: false, status: 429, headers: new Headers(header ? { 'Retry-After': header } : {}) };
      return json({ track: [row] });
    } };
    await assert.rejects(create(host)(entry, signal), /unavailable/);
    const find = create(host);
    now += delay * 1000 - 1;
    await assert.rejects(find(entry, signal), /rate limit/);
    assert.equal(calls, 1);
    now++;
    assert.equal((await find(entry, signal)).id, id);
  }
});

test('a late rate limit cannot shorten a longer provider cooldown', async t => {
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const responses = ['120', '60'];
  const find = create({ fetch() {
    if (!responses.length) return json({ track: [row] });
    return { ok: false, status: 429, headers: new Headers({ 'Retry-After': responses.shift() }) };
  } });
  await Promise.all([assert.rejects(find(entry, signal)), assert.rejects(find(entry, signal))]);
  now = 60_000;
  await assert.rejects(find(entry, signal), /rate limit/);
  now = 120_000;
  assert.equal((await find(entry, signal)).id, id);
});

test('a cancelled lookup still respects a 429 already received from the provider', async () => {
  const session = new AbortController();
  const host = { fetch() {
    session.abort();
    return { ok: false, status: 429 };
  } };
  await assert.rejects(create(host)(entry, session.signal), { name: 'AbortError' });
  await assert.rejects(create(host)(entry, signal), /rate limit/);
});

test('unsearchable track metadata remains unresolved without any requests or history', async () => {
  const f = secondary();
  for (const song of [
    { ...entry, title: '...' }, { ...entry, artist: '🎶' }, { ...entry, title: '... (2011 Remaster)' },
    { ...entry, artist: '🎶 feat. Guest' }, { ...entry, title: '... (ft. Guest)' },
  ]) {
    await assert.rejects(f.find(song, signal), /unsearchable/i);
    await assert.rejects(f.find(song, signal), /unsearchable/i);
  }
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.checks, []);
});

test('outstanding catalog requests observe session cancellation', async () => {
  const controller = new AbortController();
  const find = trackCatalog({ fetch: (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(options.signal.reason));
  }) });
  const result = find(entry, controller.signal);
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
});

test('only completed uncached catalog outcomes count toward history', async () => {
  const results = [];
  let track = [row];
  const find = trackCatalog({ fetch: async () => ({ ok: true, json: async () => ({ track }) }) },
    (entry, match) => results.push([entry.title, match?.id || null]));
  await find(entry, signal); await find(entry, signal);
  track = null;
  await find({ ...entry, title: 'No video' }, signal);
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(find({ ...entry, title: 'Cancelled' }, cancelled.signal));
  assert.deepEqual(results, [[entry.title, id], ['No video', null]]);
});

test('recognizes scheme-less YouTube links while keeping the hostname and ID checks', async () => {
  for (const link of ['www.youtube.com/watch?v=', '//youtu.be/', 'music.youtube.com/watch?v=', 'youtube.com/embed/']) {
    assert.equal((await catalog([{ ...row, strMusicVid: link + id }]).find(entry, signal)).id, id);
  }
  for (const link of ['www.youtube.com.bad.example/watch?v=', '//youtube.com@bad.example/watch?v=', 'youtu.be:8080/']) {
    assert.equal(await catalog([{ ...row, strMusicVid: link + id }]).find(entry, signal), null);
  }
});

test('reports the best matching catalog row and separates each kind of miss', async () => {
  const track = { ...row, idTrack: '123456' };
  for (const [rows, reason] of [
    [null, 'track_missing'],
    [[{ ...track, strTrack: 'Deja Vu (Live)' }], 'match_rejected'],
    [[{ ...track, strArtist: 'Unrelated' }, { ...track, strMusicVid: null }], 'video_missing'],
    [[{ ...track, strMusicVid: 'https://example.org/not-youtube' }], 'invalid_video_url'],
    [[track], 'matched'],
  ]) {
    const events = [];
    const find = trackCatalog({ fetch: async () => ({ ok: true, json: async () => ({ track: rows }) }) },
      (_entry, _match, diagnostic) => events.push(diagnostic));
    await find(entry, signal);
    await find(entry, signal);
    assert.equal(events.length, 1);
    assert.equal(events[0].reason, reason);
    assert.equal(events[0].trackId, rows ? track.idTrack : null);
    assert.equal(events[0].catalogArtist, rows ? row.strArtist : null);
    assert.equal(events[0].catalogTitle, rows ? rows.at(-1).strTrack : null);
  }
});

test('falls back to straight punctuation and primary credits, retaining one observation and the original identity', async () => {
  const original = { artist: 'Paper‐Pine feat. Guest', title: 'Where’s Home' };
  const calls = [];
  const observations = [];
  const find = trackCatalog({ async fetch(url) {
    const artist = url.searchParams.get('s');
    const title = url.searchParams.get('t');
    calls.push([artist, title]);
    const track = artist === 'Paper-Pine' && title === "Where's Home"
      ? [{ ...row, strArtist: artist, strTrack: title + ' (feat. Guest)' }] : null;
    return { ok: true, json: async () => ({ track }) };
  } }, (...args) => observations.push(args));
  assert.deepEqual(await find(original, signal), { ...original, id });
  assert.deepEqual(calls[0], [original.artist, original.title]);
  assert.ok(calls.length <= 3);
  assert.equal(observations.length, 1);
  assert.equal(observations[0][2].strategy, 'primary_artist');
  assert.equal(observations[0][2].attempts.length, calls.length);
  assert.equal(observations[0][2].catalogArtist, 'Paper-Pine');
});

test('a featured credit can move to the title but a different guest, performance or mix cannot substitute', async () => {
  const original = { ...entry, artist: entry.artist + ' featuring Guest' };
  const moved = { ...row, strTrack: row.strTrack + ' (feat. Guest)' };
  assert.equal((await catalog([moved]).find(original, signal)).id, id);
  for (const strTrack of ['Deja Vu (feat. Someone Else)', 'Deja Vu (Remix)', 'Deja Vu (Live)', 'Deja Vu (Acoustic)']) {
    assert.equal(await catalog([{ ...row, strTrack }]).find(original, signal), null);
  }
  const full = { ...row, strArtist: original.artist, strMusicVid: 'https://youtu.be/NLsaJms6wBQ' };
  assert.equal((await catalog([row, full]).find(original, signal)).id, 'NLsaJms6wBQ');
});

test('a solo catalog link cannot resolve a guest recording or authorize a skip', async () => {
  for (const song of [
    { ...entry, artist: entry.artist + ' feat. Guest' },
    { ...entry, artist: entry.artist + ' with Guest' },
    { ...entry, title: entry.title + ' (ft. Guest)' },
  ]) {
    const f = secondary({ track: [{ ...row, strMusicBrainzArtistID: mbid }] });
    await assert.rejects(f.find(song, signal), /recording/i);
    assert.deepEqual(f.checks, []);
    assert.ok(f.calls.every(({ url }) => url.hostname === 'www.theaudiodb.com'));
  }
});

test('declines a direct bare featured-artist hit without sending it to another service', async () => {
  const song = { ...entry, artist: entry.artist + ' feat. Guest' };
  const f = secondary({ track: [{ ...row, strMusicBrainzArtistID: mbid }] });
  await assert.rejects(f.find(song, signal), /recording/i);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.checks, []);
});

test('equally ranked links for different recordings stay unresolved regardless of catalog order', async () => {
  const first = { ...row, strMusicBrainzID: '3028090e-cc36-4786-92bb-b3a940db4f7e' };
  const other = { ...row, strMusicVid: 'https://youtu.be/NLsaJms6wBQ',
    strMusicBrainzID: '1028090e-cc36-4786-92bb-b3a940db4f7e' };
  for (const track of [[first, other], [other, first], [row, other]]) {
    const f = secondary({ track });
    await assert.rejects(f.find(entry, signal), /recording/i);
    assert.equal(f.calls.length, 1);
    assert.deepEqual(f.checks, []);
  }
  const same = { ...other, strMusicBrainzID: first.strMusicBrainzID };
  assert.equal((await catalog([first, same]).find(entry, signal)).id, id);
  assert.equal((await catalog([row, row]).find(entry, signal)).id, id);
});

test('a failed or cancelled fallback never records a false miss', async () => {
  for (const mode of ['offline', 'cancelled']) {
    const controller = new AbortController();
    let attempts = 0;
    let recorded = false;
    const find = trackCatalog({ async fetch() {
      if (++attempts === 2) {
        if (mode === 'offline') return { ok: false, status: 503 };
        controller.abort();
      }
      return { ok: true, json: async () => ({ track: null }) };
    } }, () => { recorded = true; });
    await assert.rejects(find({ ...entry, title: 'Why’s That' }, controller.signal));
    assert.equal(attempts, 2);
    assert.equal(recorded, false);
  }
});

test('a numeric artist spelling needs an independently confirmed catalog alias', async () => {
  const original = { artist: 'Thirty Seconds to Mars', title: 'Attack' };
  for (const alias of ['Thirty Seconds To Mars', null, 'Other']) {
    const attempts = [];
    const find = trackCatalog({ async fetch(url) {
      const artist = url.searchParams.get('s');
      attempts.push(artist);
      return { ok: true, json: async () => ({ track: artist === original.artist ? null :
        [{ ...row, strArtist: artist, strArtistAlternate: alias, strTrack: original.title }] }) };
    } });
    assert.equal((await find(original, signal))?.id, alias === 'Thirty Seconds To Mars' ? id : undefined);
    assert.deepEqual(attempts, ['Thirty Seconds to Mars', '30 Seconds to Mars']);
  }
});

test('a with credit can move to the title and borrow a video only from the same recording', async () => {
  const song = { artist: 'Paper & Pine with Guest', title: 'Home' };
  const recording = '3028090e-cc36-4786-92bb-b3a940db4f7e';
  const credited = { strArtist: 'Paper & Pine', strTrack: 'Home (feat. Guest)', idTrack: '1',
    strMusicBrainzID: recording, strMusicVid: null };
  const simple = { ...credited, strTrack: 'Home', idTrack: '2', strMusicVid: row.strMusicVid };
  for (const [first, other, expected, count] of [
    [credited, simple, id, 3],
    [{ ...credited, strMusicVid: row.strMusicVid }, null, id, 2],
    [{ ...credited, strTrack: 'Home (feat. Someone Else)' }, null, null, 3],
    [{ ...credited, strMusicBrainzID: null }, simple, null, 2],
    [null, null, null, 3],
    [credited, { ...simple, strMusicBrainzID: '1028090e-cc36-4786-92bb-b3a940db4f7e' }, null, 3],
    [credited, { ...simple, strTrack: 'Home (Live)' }, null, 3],
    [credited, { ...simple, strArtist: 'Another Band' }, null, 3],
  ]) {
    const calls = [], records = [];
    const find = trackCatalog({ async fetch(url) {
      calls.push([...url.searchParams.values()]);
      const track = [null, first, other][calls.length - 1];
      return { ok: true, json: async () => ({ track: track ? [track] : null }) };
    } }, (...args) => records.push(args));
    const match = await find(song, signal);
    assert.deepEqual(match, expected ? { ...song, id: expected } : null);
    assert.deepEqual(calls, [[song.artist, song.title], ['Paper & Pine', 'Home (feat. Guest)'],
      [other ? 'Paper & Pine' : 'Paper and Pine with Guest', 'Home']].slice(0, count));
    assert.equal(records.length, 1);
    const info = records[0][2];
    assert.equal(info.attempts.length, count);
    if (expected && count === 3) {
      assert.equal(info.strategy, 'same_recording');
      assert.equal(info.trackId, '2');
    }
    if (!expected && other) {
      assert.equal(info.reason, 'video_missing');
      assert.equal(info.trackId, '1');
    }
  }
});

test('a band name containing With and a successful original credit keep their full identity', async () => {
  const f = catalog(null);
  await f.find({ artist: 'Sleeping With Sirens', title: 'Home' }, signal);
  assert.equal(f.calls.length, 1);
  const song = { artist: 'Artist with Guest', title: 'Home' };
  const exact = catalog([{ ...row, strArtist: song.artist, strTrack: song.title }]);
  assert.deepEqual(await exact.find(song, signal), { ...song, id });
  assert.equal(exact.calls.length, 1);
});

test('a with credit keeps the original alias fallback and shares a three-request budget with punctuation', async () => {
  const song = { artist: 'Paper & Pine with Guest', title: 'Home' };
  const calls = [];
  const find = trackCatalog({ async fetch(url) {
    const artist = url.searchParams.get('s');
    calls.push(artist);
    const track = artist === 'Paper and Pine with Guest' ? [{ ...row, strArtist: artist, strTrack: 'Home' }] : null;
    return { ok: true, json: async () => ({ track }) };
  } });
  assert.deepEqual(await find(song, signal), { ...song, id });
  assert.equal(calls.length, 3);
  calls.length = 0;
  assert.equal(await find({ ...song, title: 'Where’s Home' }, signal), null);
  assert.equal(calls.length, 3);
});

const mbid = 'ac85611d-1a3f-4a74-9419-f51ef447e97b';
const trackOnly = { ...row, strMusicVid: null, strMusicBrainzArtistID: mbid, idTrack: '123' };
const metadata = { title: 'Paper & Pine - Deja Vu (Official Video)', author_name: 'PaperAndPineVEVO' };
const binding = (title = entry.title, video = id) => ({
  song: { value: 'http://www.wikidata.org/entity/Q42' }, label: { value: title }, video: { value: video },
});
const json = value => ({ ok: true, json: async () => value });

function secondary({ track = [trackOnly], artists = null, rows = [binding()], upload = metadata, intercept } = {}) {
  const calls = [], checks = [];
  const find = create({ async fetch(url, options) {
    calls.push({ url, options });
    const response = intercept?.(url, options);
    if (response) return response;
    switch (url.pathname) {
      case '/api/v1/json/123/searchtrack.php': return json({ track });
      case '/api/v1/json/123/search.php': return json({ artists });
      case '/sparql': return json({ results: { bindings: rows } });
      case '/oembed': return json(upload);
      default: assert.fail('Unexpected lookup ' + url);
    }
  } }, (entry, match, info) => checks.push({ entry, match, info }));
  return { find, calls, checks };
}

test('a direct link wins without any fallback requests, even with a known artist ID', async () => {
  const f = secondary({ track: [{ ...trackOnly, strMusicVid: row.strMusicVid }] });
  assert.equal((await f.find(entry, signal)).id, id);
  assert.equal(f.calls.length, 1);
  assert.equal(f.checks[0].info.source, 'TheAudioDB');
  assert.equal(f.checks[0].info.wikidata, undefined);
});

test('checks the actual upload title for contradictions without another request for a direct link', async () => {
  const f = secondary({ track: [row] });
  const match = await f.find(entry, signal);
  for (const upload of [
    'Déjà Vu (Live at the Forum)', 'Paper & Pine - Déjà Vu [Unplugged]',
    'Paper & Pine - Déjà Vu (Night Mix)', 'Paper & Pine - Deja Vu (Official Audio)',
    'Paper & Pine - Deja Vu (Acoustic Session)', 'Paper & Pine - Deja Vu ft. Guest',
    'Paper & Pine - Another Song', 'Another Band - Deja Vu (Official Video)',
  ]) assert.equal(conflictsWithRecording(match, upload), true, upload);
  for (const upload of [metadata.title, 'Déjà Vu (Official Lyric Video)', 'Deja Vu', '', undefined]) {
    assert.equal(conflictsWithRecording(match, upload), false, upload);
  }
  assert.equal(f.calls.length, 1);
  const live = { artist: 'Live', title: 'Live Forever (Live at the Forum)' };
  assert.equal(conflictsWithRecording(live, 'Live - Live Forever (Live at the Forum) [HD]'), false);
  assert.equal(conflictsWithRecording(live, 'Live - Live Forever (Live at Leeds)'), true);
  assert.equal(conflictsWithRecording(live, 'Live - Live Forever (Official Video)'), true);
  const duet = { ...entry, artist: entry.artist + ' feat. Rose' };
  assert.equal(conflictsWithRecording(duet, 'Rose - Déjà Vu ft. Paper & Pine'), false);
  assert.equal(conflictsWithRecording(duet, 'Paper & Pine ft. Rose - Déjà Vu'), false);
  assert.equal(conflictsWithRecording(duet, 'Paper & Pine - Déjà Vu ft. Someone Else'), true);
});

test('a solo edit, another guest or a named version cannot stand in for the requested duet', () => {
  const duet = { ...entry, artist: entry.artist + ' feat. Rose' };
  for (const title of ['Deja Vu (Solo)', 'Deja Vu with Iris', "Deja Vu (Rose’s Version)", 'Deja Vu (Recorded at Leeds)']) {
    assert.equal(conflictsWithRecording(duet, 'Paper & Pine - ' + title), true, title);
  }
  for (const title of ['YouTube video player', 'Deja Vu with Rose (Official Video)',
    'Deja Vu feat. Rose (Official Lyric Video / Visualizer)']) {
    assert.equal(conflictsWithRecording(duet, title), false, title);
  }
});

test('Wikidata uses only an artist UUID, matches the song locally and checks one fixed YouTube metadata URL', async () => {
  const f = secondary({ rows: [binding('Another Song'), binding('DEJA VU'), binding()] });
  const result = await f.find(entry, signal);
  assert.deepEqual(result, { artist: entry.artist, title: entry.title, id });
  assert.equal(await f.find({ ...entry, id: 'other' }, signal), result);
  assert.equal(f.calls.length, 3);
  const [first, query, check] = f.calls;
  assert.equal(query.url.origin + query.url.pathname, 'https://query.wikidata.org/sparql');
  assert.deepEqual([...query.url.searchParams.keys()], ['format', 'query']);
  assert.equal(query.url.searchParams.get('format'), 'json');
  const sparql = query.url.searchParams.get('query');
  assert.ok(sparql.includes('wdt:P434 "' + mbid + '"'));
  assert.match(sparql, /wdt:P175 \?artist/);
  assert.match(sparql, /wdt:P1651 \?video/);
  assert.match(query.options.headers['Api-User-Agent'], /PlexLyricsPiP/);
  assert.equal(check.url.origin + check.url.pathname, 'https://www.youtube.com/oembed');
  assert.equal(check.url.searchParams.get('url'), 'https://www.youtube.com/watch?v=' + id);
  assert.equal(check.url.searchParams.get('format'), 'json');
  for (const { url, options } of [query, check]) {
    assert.doesNotMatch(decodeURIComponent(url.href), /Paper|Pine|Déjà|private occurrence/i);
    assert.equal(options.signal, first.options.signal);
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
  }
  assert.equal(f.checks.length, 1);
  const { info, match } = f.checks[0];
  assert.equal(result, match);
  assert.equal(info.source, 'Wikidata');
  assert.equal(info.strategy, 'wikidata');
  assert.equal(info.reason, 'matched');
  assert.equal(info.trackId, '123');
  assert.equal(info.attempts[0].reason, 'video_missing');
  assert.equal(info.repairedVideoUrl, false);
  assert.deepEqual(info.wikidata, { item: 'Q42', artistId: mbid, id, reason: 'matched' });
});

test('missing or rejected tracks require an independent, unambiguous TheAudioDB artist match', async () => {
  const known = { strArtist: 'Paper and Pine', strMusicBrainzID: mbid };
  for (const track of [null, [{ ...trackOnly, strArtist: 'Different' }]]) {
    const f = secondary({ track, artists: [known] });
    assert.equal((await f.find(entry, signal)).id, id);
    const artist = f.calls.find(r => r.url.pathname.endsWith('/search.php'));
    assert.equal(artist.url.origin, 'https://www.theaudiodb.com');
    assert.deepEqual([...artist.url.searchParams], [['s', entry.artist]]);
    assert.equal(f.checks.length, 1);
  }
  for (const artists of [null, [{ ...known, strArtist: 'Other' }], [known, { ...known, strMusicBrainzID: mbid.replace('a', 'b') }]]) {
    const f = secondary({ track: null, artists });
    assert.equal(await f.find(entry, signal), null);
    assert.ok(f.calls.every(r => r.url.hostname === 'www.theaudiodb.com'));
    assert.equal(f.checks[0].info.wikidata.reason, 'artist_missing');
  }
});

test('never lets catalog text construct a SPARQL expression, request destination or untrusted video URL', async () => {
  for (const value of [mbid + '" . ?s ?p ?o', [mbid], 'https://example.org/']) {
    const f = secondary({ track: [{ ...trackOnly, strMusicBrainzArtistID: value }] });
    assert.equal(await f.find(entry, signal), null);
    assert.equal(f.calls.length, 1);
  }
  const f = secondary({ rows: [binding('Deja Vu (Live)'), binding('Deja Vu (Remix)'),
    binding(entry.title, 'https://evil.test/'), binding(entry.title, id + '&x=1')] });
  assert.equal(await f.find(entry, signal), null);
  assert.equal(f.calls.length, 2);
  assert.equal(f.checks[0].info.reason, 'video_missing');
});

test('rejects the wrong uploader, audio, archive, live, remix and added guest despite a matching Wikidata label', async () => {
  for (const change of [
    { author_name: 'Fan videos' }, { author_name: 'Paper & Pine - Topic' },
    { title: 'Paper and Pine - Deja Vu (Official Audio)' }, { title: 'Paper and Pine - Deja Vu (Live)' },
    { title: 'Paper and Pine - Deja Vu (remix)' }, { title: 'Paper and Pine - Deja Vu ft. Someone Else' },
    { title: 'Deja Vu' }, { title: 'Paper and Pine - Deja Vu | Archive' }, { title: 'Other - Deja Vu' },
  ]) {
    const f = secondary({ upload: { ...metadata, ...change } });
    assert.equal(await f.find(entry, signal), null);
    assert.equal(f.checks[0].info.wikidata.reason, 'video_rejected');
  }
});

test('allows a reversed joint credit, band initials on VEVO and official lyric uploads', async () => {
  for (const [artist, author_name, title] of [
    ['Glass Band feat. Rose', 'RoseVEVO', 'Rose - Deja Vu ft. Glass Band'],
    ['The Glass Band', 'TGBVEVO', 'The Glass Band - Deja Vu [Official Video]'],
    ['Glass Band', 'Glass Band', 'Deja Vu (Official Lyric Video) - Glass Band'],
    ['Glass Band', 'Glass Band', 'Deja Vu (Official 4K Music Video) - Glass Band'],
  ]) {
    const f = secondary({ track: [{ ...trackOnly, strArtist: artist.split(' feat.')[0] }], upload: { author_name, title } });
    assert.equal((await f.find({ ...entry, artist }, signal))?.id, id, title);
  }
});

test('a Wikidata candidate must confirm the requested guest before it can replace Plex', async () => {
  const duet = { ...entry, artist: entry.artist + ' feat. Rose' };
  const track = [{ ...trackOnly, strArtist: duet.artist }];
  const solo = secondary({ track });
  await assert.rejects(solo.find(duet, signal), /recording/i);
  assert.deepEqual(solo.checks, []);
  const other = 'abcdefghijk';
  const both = secondary({
    track, rows: [binding(), binding(duet.title, other)],
    intercept(url) {
      if (url.pathname === '/oembed' && url.searchParams.get('url').endsWith(other)) {
        return json({ ...metadata, title: 'Paper and Pine - Déjà Vu (ft. Rose) [Official Video]' });
      }
    },
  });
  assert.equal((await both.find(duet, signal)).id, other);
  assert.equal(both.checks.length, 1);
});

test('uses session-local artist results and prefers music videos over lyrics without repeating duplicate IDs', async () => {
  const other = 'abcdefghijk';
  const f = secondary({
    rows: [binding(), binding(), binding(entry.title, other)],
    intercept(url) {
      if (url.pathname === '/oembed' && url.searchParams.get('url').endsWith(id)) {
        return json({ ...metadata, title: 'Paper and Pine - Deja Vu (Official Lyric Video)' });
      }
    },
  });
  assert.equal((await f.find(entry, signal)).id, other);
  await f.find({ ...entry, title: 'Déjà Vu (2017 Remaster)' }, signal);
  assert.equal(f.calls.filter(r => r.url.pathname === '/sparql').length, 1);
  assert.equal(f.calls.filter(r => r.url.pathname === '/oembed').length, 4);
  assert.equal(f.checks.length, 2);
});

test('a dead video is a miss, but an unavailable, malformed or cancelled fallback never becomes a cached miss', async () => {
  const dead = secondary({ intercept: u => u.pathname === '/oembed' && { ok: false, status: 404 } });
  assert.equal(await dead.find(entry, signal), null);
  assert.equal(dead.checks.length, 1);
  for (const [path, response] of [['/sparql', json({})], ['/sparql', json({ results: { bindings: [{}] } })],
    ['/oembed', json({})], ['/oembed', { ok: false, status: 503 }]]) {
    let fail = true;
    const f = secondary({ intercept: u => fail && u.pathname === path && response });
    await assert.rejects(f.find(entry, signal));
    assert.equal(f.checks.length, 0);
    fail = false;
    assert.equal((await f.find(entry, signal)).id, id);
    assert.equal(f.checks.length, 1);
  }
  for (const path of ['/sparql', '/oembed']) {
    const controller = new AbortController();
    const f = secondary({ intercept(u) { if (u.pathname === path) controller.abort(); } });
    await assert.rejects(f.find(entry, controller.signal), { name: 'AbortError' });
    assert.equal(f.checks.length, 0);
    assert.equal(f.calls.at(-1).url.pathname, path);
  }
});

test('a Wikidata rate limit backs off independently and still allows direct matches', async () => {
  const f = secondary({ intercept(url) {
    if (url.pathname === '/sparql') return { ok: false, status: 429 };
    if (url.searchParams.get('t') === 'Other') return json({ track: [{ ...row, strTrack: 'Other' }] });
  } });
  await assert.rejects(f.find(entry, signal), /unavailable/);
  await assert.rejects(f.find(entry, signal), /rate limit/);
  assert.equal(f.calls.filter(r => r.url.pathname === '/sparql').length, 1);
  assert.equal((await f.find({ ...entry, title: 'Other' }, signal)).id, id);
  assert.equal(f.checks.length, 1);
});
