const assert = require('node:assert/strict');
const test = require('node:test');
const contentModule = require('../pip-dj-content.js');
const djModule = require('../pip-dj.js');
const FakeClock = require('./helpers/fake-clock.js');

// Orchestration uses fixed examples so authoring the real catalogue cannot change these scenarios.
const fixtureEntries = [
  { id: 'incoming-01', category: 'incoming', text: 'Coming up: {title}, by {artist}.' },
  { id: 'incoming-02', category: 'incoming', text: 'Next up, {artist}. This is {title}.' },
  { id: 'back-01', category: 'back', text: 'That was {previousTitle}, by {previousArtist}. Stay with me.' },
  { id: 'link-01', category: 'link', text: '{previousTitle}, by {previousArtist}, into {title}, by {artist}.',
    sameArtistText: '{previousTitle} into {title}, by {artist}.' },
  { id: 'continuity-01', category: 'continuity', text: "I'll keep the music coming. You make yourself at home." },
];
const fixtureContent = { ...contentModule, createDeck: (random) => contentModule.createDeck(random, fixtureEntries) };

function harness(saved = [], voices = [{ name: 'Local', lang: 'en-US', localService: true }], voiceChoice = '', options = {}) {
  global.PlexLyricsPipDjContent = options.content || fixtureContent;
  const clock = new FakeClock();
  let wallStart = Number(options.now ?? new Date(2026, 10, 10, 14, 10));
  class HostDate extends Date {
    constructor(...args) { super(...(args.length ? args : [wallStart + clock.now])); }
    static now() { return wallStart + clock.now; }
  }
  const storage = options.storage || new Map([
    [djModule.STORAGE_KEY, JSON.stringify({ version: 1, entries: saved })],
    [djModule.VOICE_STORAGE_KEY, voiceChoice],
  ]);
  const listeners = new Map();
  const spoken = [];
  const mediaListeners = new Set();
  const mediaEvent = (type) => { for (const listener of [...mediaListeners]) listener(type); };
  let plays = 0;
  let pauses = 0;
  let cancels = 0;
  const song = { title: 'First', artist: 'Artist', currentTime: 100, duration: 180, mediaSource: 'first',
    paused: false, ended: false, seeking: false, muted: false, volume: 0.6, playbackRate: 1 };
  song.element = {
    pause() { pauses++; song.paused = true; mediaEvent('pause'); },
    play() { plays++; song.paused = false; mediaEvent('playing'); return Promise.resolve(); },
  };
  const synth = {
    speaking: false, pending: false, paused: false,
    getVoices: () => voices,
    speak(utterance) { spoken.push(utterance); this.pending = true; },
    cancel() { cancels++; this.pending = false; this.speaking = false; },
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
  };
  const pip = { closed: false, speechSynthesis: synth, SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } } };
  const host = {
    Math: { random: () => 0 }, Date: HostDate,
    performance: { now: () => clock.now }, navigator: { language: 'en-US' },
    setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock),
    addEventListener(type, fn) { listeners.set(type, fn); }, removeEventListener(type) { listeners.delete(type); },
    localStorage: { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
  };
  const source = {
    getDjPlaybackSnapshot: () => ({ ...song }), getNowPlayingSnapshot: () => ({ ...song }),
    getDjUpcomingSnapshot: () => options.upcoming?.() || null,
    observeDjPlayback(fn) { mediaListeners.add(fn); return () => mediaListeners.delete(fn); },
  };
  const previousSpeech = globalThis.PlexLyricsPipSpeech;
  if (options.speech) globalThis.PlexLyricsPipSpeech = { create: () => options.speech };
  let dj;
  try { dj = djModule.create(host, pip, source); }
  finally { globalThis.PlexLyricsPipSpeech = previousSpeech; }
  return {
    dj, clock, song, synth, pip, host, source, listeners, storage, spoken,
    setTime(date) { wallStart = Number(date) - clock.now; },
    get plays() { return plays; }, get pauses() { return pauses; }, get cancels() { return cancels; },
    get observing() { return mediaListeners.size > 0; },
    event: mediaEvent,
    next(title = 'Second', overrides = {}) {
      Object.assign(song, { title, mediaSource: title, currentTime: 0.05, paused: false, ...overrides });
      dj.update();
    },
    start() { synth.pending = false; synth.speaking = true; spoken.at(-1).onstart?.(); },
    end() { synth.speaking = false; synth.pending = false; spoken.at(-1).onend?.(); },
  };
}
const entry = (text = 'About to play Second.', kind = 'song') => ({ kind, title: 'Second', artist: 'Artist', text });

function builtInHarness(voiceChoice = '', saved = [], options = {}) {
  const requests = [];
  const preloads = [];
  const ready = new Map();
  const clips = [];
  let warms = 0;
  let stops = 0;
  let closes = 0;
  const speech = {
    voices: ['Heart', 'Puck', 'Bella'].map((name) => ({ name, lang: 'en-US', builtIn: true,
      localService: true, voiceURI: `kokoro:${name === 'Puck' ? 'am' : 'af'}_${name.toLowerCase()}` })),
    warm() { warms++; return Promise.resolve(); },
    status: () => 'ready',
    ready: (text, voice) => ready.get(JSON.stringify([voice, text])) || null,
    preload(texts, voice, signal) {
      return new Promise((resolve) => preloads.push({ texts, voice, signal, resolve }));
    },
    prepare(text, voice, signal) {
      return new Promise((resolve, reject) => requests.push({ text, voice, signal, resolve, reject }));
    },
    close() { closes++; },
  };
  const h = harness(saved, undefined, voiceChoice, { ...options, speech, content: options.content || contentModule });
  const makeClip = (canPlay = true, text = '', voice = '') => ({ canPlay: () => canPlay,
    play(callbacks) { clips.push({ ...callbacks, text, voice }); callbacks.onstart(); return () => { stops++; }; },
  });
  return { ...h, requests, preloads, clips, get warms() { return warms; }, get stops() { return stops; }, get closes() { return closes; },
    get pauses() { return h.pauses; }, get plays() { return h.plays; }, get cancels() { return h.cancels; },
    resolve(index = requests.length - 1, canPlay = true) {
      requests[index].resolve(makeClip(canPlay, requests[index].text, requests[index].voice));
    },
    cache(text, voice = 'kokoro:af_heart', canPlay = true) {
      const clip = makeClip(canPlay, text, voice);
      ready.set(JSON.stringify([voice, text]), clip);
      return clip;
    },
    completePreload(index = preloads.length - 1) {
      const job = preloads[index];
      if (!job.signal.aborted) for (const text of job.texts) ready.set(JSON.stringify([job.voice, text]), makeClip(true, text, job.voice));
      job.resolve();
    },
  };
}
const settleSpeech = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const assertStory = (actual, expected) => {
  assert.ok(actual.endsWith(expected), `Expected intact story ending: ${expected}`);
  assert.equal(actual.indexOf(expected), actual.lastIndexOf(expected), 'speak the saved/story text once');
};

const album = contentModule.songCatalogues.find((item) => item.id === 'pusa-1995');
const albumArtist = album.artists[0];
const bitsFor = (title) => album.songs.find((item) => item.title === title).texts;

const outgoingTexts = (song) => contentModule.preloadTexts(song)
  .filter((text) => !contentModule.preloadTexts(null).includes(text));

test('a prepared automatic link identifies the actual incoming song after the outgoing artist', async () => {
  const incoming = { title: 'Enter Sandman', artist: 'Metallica' };
  const h = builtInHarness('', [], { upcoming: () => incoming });
  Object.assign(h.song, { title: 'Float On', artist: 'Modest Mouse' });
  h.dj.setEnabled(true); await settleSpeech();
  assert.ok(h.preloads[0].texts.some((text) => text.includes('Metallica') && text.includes('Enter Sandman')),
    'prepare the incoming identification while the outgoing music plays');
  h.completePreload(); h.next(incoming.title, { artist: incoming.artist });
  assert.match(h.clips[0]?.text || '', /Modest Mouse.*Enter Sandman.*Metallica|Modest Mouse.*Metallica.*Enter Sandman/);
  assert.equal(h.requests.length, 0, 'the boundary must use only decoded ready speech');
  h.clips[0].onend(); h.dj.close();
});

test('queue reads stay opt-in and bounded to twice a second during preparation', async () => {
  let reads = 0;
  const h = builtInHarness('', [], { upcoming() { reads++; return { title: 'Second', artist: 'Artist' }; } });
  h.dj.update(); h.clock.tick(1000); h.dj.setVoice('kokoro:am_puck'); await settleSpeech();
  assert.equal(reads, 0, 'disabled DJ never inspects queue state');
  h.dj.setEnabled(true); await settleSpeech();
  assert.equal(reads, 1);
  for (let i = 0; i < 5; i++) h.dj.update();
  h.clock.tick(499); assert.equal(reads, 1);
  h.clock.tick(1); assert.equal(reads, 2);
  h.dj.setEnabled(false); h.clock.tick(2000); h.dj.update();
  assert.equal(reads, 2); h.dj.close();
  const system = harness([], undefined, '', { upcoming() { throw new Error('System voices need no queue prediction'); } });
  system.dj.setEnabled(true); system.next();
  assert.match(system.spoken[0].text, /First.*Second/); system.dj.close();
});

test('missing metadata prepares only truthful general speech and never reads a queue', async () => {
  const h = builtInHarness('', [], { now: new Date(2026, 10, 10, 16, 30),
    upcoming() { throw new Error('No queue read without current song metadata'); } });
  Object.assign(h.song, { title: '', artist: '' });
  h.dj.setEnabled(true); await settleSpeech();
  assert.equal(h.preloads[0].texts.length, 4);
  for (const text of h.preloads[0].texts) assert.doesNotMatch(text, /undefined|null|First|Artist|\{[^}]+\}/);
  h.completePreload(); h.dj.update(); assert.equal(h.pauses, 0); h.dj.close();
});

test('queue reorder cancels old preparation and warms the new successor without restarting stable work', async () => {
  let next = { title: 'Wrong next', artist: 'Old Artist' };
  const h = builtInHarness('', [], { upcoming: () => next });
  h.dj.setEnabled(true); await settleSpeech(); const old = h.preloads[0];
  next = { title: 'Actual next', artist: 'New Artist' };
  h.clock.tick(500); await settleSpeech();
  assert.equal(old.signal.aborted, true);
  const fresh = h.preloads.at(-1);
  assert.ok(fresh.texts[0].includes('Actual next'));
  h.clock.tick(1000); await settleSpeech();
  assert.equal(h.preloads.at(-1), fresh);
  h.completePreload(0); h.completePreload(); await settleSpeech();
  h.next(next.title, { artist: next.artist });
  assert.match(h.clips[0].text, /First.*Actual next.*New Artist/);
  assert.doesNotMatch(h.clips[0].text, /Wrong next|Old Artist/);
  h.clips[0].onend(); h.dj.close();
});

test('skips, shuffle and a changed outgoing song cannot use a stale prepared pair', async () => {
  for (const change of ['incoming', 'previous', 'missing', 'late']) {
    const next = { title: 'Predicted', artist: 'Next Artist' };
    const h = builtInHarness('', [], { upcoming: () => next });
    h.dj.setEnabled(true); await settleSpeech(); h.completePreload();
    if (change === 'previous') h.next('Different outgoing', { artist: 'Different Artist', currentTime: 30 });
    if (change === 'missing') h.next('', { artist: '' });
    h.next(change === 'incoming' ? 'Unexpected' : next.title,
      { artist: next.artist, currentTime: change === 'late' ? 0.2 : 0.05 });
    for (const clip of h.clips) {
      if (change === 'incoming') assert.doesNotMatch(clip.text, /Predicted/);
      if (change === 'previous') assert.doesNotMatch(clip.text, /First|by Artist\b/);
      clip.onend();
    }
    if (change === 'late') assert.equal(h.clips.length + h.pauses, 0);
    assert.equal(h.requests.length, 0); h.dj.close();
  }
});

test('queued saved scripts retain priority and compose one concise bridge with optional time', async () => {
  const next = { title: 'Enter Sandman', artist: 'Metallica' };
  const saved = [{ ...next, kind: 'song', text: 'Enter Sandman has a heavy riff.' },
    { kind: 'artist', artist: 'Metallica', text: 'Lower priority artist script.' }];
  const h = builtInHarness('', saved, { upcoming: () => next, now: new Date(2026, 10, 10, 16, 30) });
  Object.assign(h.song, { title: 'Float On', artist: 'Modest Mouse' });
  h.dj.setEnabled(true); await settleSpeech();
  const script = 'That was Modest Mouse. Next, Metallica. Enter Sandman has a heavy riff.';
  assert.equal(h.preloads[0].texts[0], script);
  assert.ok(h.preloads[0].texts.some((text) => text.startsWith("It's half past four.") && text.endsWith(script)));
  h.completePreload(); h.next(next.title, { artist: next.artist });
  const text = h.clips[0].text;
  assert.ok(text.endsWith(script));
  assert.equal(text.match(/Enter Sandman/g).length, 1);
  assert.equal(text.match(/Metallica/g).length, 1);
  assert.doesNotMatch(text, /Lower priority/);
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), true);
  h.clips[0].onend(); h.dj.close();
});

test('queued same-artist stories identify the artist once and preserve all listening modes', async () => {
  const next = { title: 'Float On', artist: 'Modest Mouse' };
  for (const frequency of ['every', 'few', 'authored']) {
    const h = builtInHarness('', [], { upcoming: () => next });
    Object.assign(h.song, { title: 'The World at Large', artist: next.artist });
    h.dj.setListeningPreferences({ djFrequency: frequency, djTimeChecks: false });
    h.dj.setEnabled(true); await settleSpeech(); h.completePreload(); h.next(next.title);
    const text = h.clips[0].text;
    assert.match(text, /^That was The World at Large\./);
    assert.equal(text.match(/Modest Mouse/g).length, 1);
    assert.equal(text.match(/Float On/g).length, 1);
    h.clips[0].onend(); h.dj.close();
  }
});

test('worst-case album buffering reserves queued override, four successors, clock and recent scripts within twelve clips', async () => {
  const next = { title: 'Uncatalogued next', artist: 'Another Artist' };
  for (const override of [false, true]) {
    const saved = [
      ...(override ? [{ ...next, kind: 'song', text: 'My queued override.' }] : []),
      ...['one', 'two'].map((id) => ({ kind: 'song', title: id, artist: 'Saved Artist', text: `Recent script ${id}.` })),
    ];
    const h = builtInHarness('', saved, { upcoming: () => next, now: new Date(2026, 10, 10, 16, 30) });
    Object.assign(h.song, { title: 'Kitty', artist: albumArtist });
    h.dj.setEnabled(true); await settleSpeech();
    const job = h.preloads[0];
    assert.ok(job.texts.length <= 12);
    assert.equal(new Set(job.texts).size, job.texts.length);
    for (const title of ['Feather Pluckn', 'Lump', 'Stranger', 'Boll Weevil']) assert.ok(job.texts.includes(bitsFor(title)[0]));
    for (const entry of saved.slice(-2)) assert.ok(job.texts.includes(entry.text));
    assert.equal(job.texts.filter((text) => contentModule.preloadTexts(null).includes(text)).length, 2);
    assert.ok(job.texts.some((text) => text.startsWith("It's half past four.") && text.includes(next.title)));
    assert.ok(job.texts[0].includes(override ? 'My queued override.' : next.title));
    assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
    h.completePreload(); h.next(next.title, { artist: next.artist });
    assert.ok(h.clips[0].text.includes(override ? 'My queued override.' : next.title));
    h.clips[0].onend(); h.dj.close();
  }
});

test('cold, failed and blocked queued speech never generates at the boundary or interrupts late', async () => {
  for (const failure of ['cold', 'failed', 'blocked']) {
    const next = { title: 'Second', artist: 'Artist' };
    const h = builtInHarness('kokoro:random', [], { upcoming: () => next });
    h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false });
    h.dj.setEnabled(true); await settleSpeech();
    const job = h.preloads[0];
    if (failure === 'failed') job.resolve();
    if (failure === 'blocked') for (const text of job.texts) h.cache(text, job.voice, false);
    h.next();
    assert.equal(h.clips.length + h.pauses + h.requests.length, 0);
    await settleSpeech();
    assert.equal(h.preloads.at(-1).voice, job.voice, 'a failed start keeps its random speaker');
    h.song.currentTime = 10; h.completePreload(0); await settleSpeech(); h.clock.tick(500);
    assert.equal(h.pauses, 0, 'late results cannot retry the same song');
    h.dj.close();
  }
});

test('buffered outgoing messages start preparing immediately while music keeps playing', async () => {
  const h = builtInHarness('kokoro:am_puck');
  h.dj.setEnabled(true); await settleSpeech();
  const expected = outgoingTexts(h.song).slice(0, 3);
  assert.deepEqual(h.preloads[0].texts.slice(0, 3), expected,
    'prepare useful outgoing messages before generic speech, more than 30 seconds ahead');
  assert.equal(h.pauses + h.plays, 0);
  h.completePreload(); h.next();
  assert.equal(h.clips[0].text, expected[0]);
  assert.equal(h.requests.length, 0);
  h.clips[0].onend(); h.dj.close();
});

test('buffered album lookahead readies four successors before a run of short tracks', async () => {
  const h = builtInHarness('kokoro:am_puck');
  Object.assign(h.song, { title: 'Kitty', artist: albumArtist });
  h.dj.setEnabled(true); await settleSpeech();
  const titles = ['Feather Pluckn', 'Lump', 'Stranger', 'Boll Weevil'];
  assert.deepEqual(h.preloads[0].texts.slice(0, 4), titles.map((title) => bitsFor(title)[0]));
  h.completePreload();
  for (const [index, title] of titles.entries()) {
    h.next(title, { duration: 9 });
    assert.equal(h.clips.length, index + 1, `${title} is already ready without completing a new preload`);
    assertStory(h.clips.at(-1).text, bitsFor(title)[0]);
    h.clips.at(-1).onend(); await settleSpeech();
  }
  assert.equal(h.requests.length, 0); h.dj.close();
});

test('the final-30-second refill does not cancel a slow buffer that is still preparing', async () => {
  const h = builtInHarness('kokoro:am_puck');
  h.dj.setEnabled(true); await settleSpeech();
  const job = h.preloads[0];
  h.song.currentTime = 150; h.dj.update(); await settleSpeech();
  assert.equal(job.signal.aborted, false);
  assert.equal(h.preloads.length, 1);
  h.completePreload(); await settleSpeech(); h.dj.update(); await settleSpeech();
  assert.equal(h.preloads.length, 2, 'refill after ongoing work finishes inside the end window');
  h.completePreload(); await settleSpeech(); h.dj.update(); await settleSpeech();
  assert.equal(h.preloads.length, 2, 'only one final refill per track');
  h.next();
  assert.equal(h.clips.length, 1); h.clips[0].onend(); h.dj.close();
});

test('Skip intro cancels pending system startup once and preserves opt-in and unconsumed frequency', () => {
  const h = harness([entry('Saved artist intro.', 'artist')]);
  h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false });
  h.dj.setEnabled(true); h.next();
  assert.equal(h.dj.status().introActive, true, 'available during the 250 ms system-start window');
  const stale = { start: h.spoken[0].onstart, end: h.spoken[0].onend, error: h.spoken[0].onerror };
  const saved = [...h.storage];
  const position = h.song.currentTime;
  h.dj.skipIntro(); h.dj.skipIntro();
  assert.equal(h.cancels, 1);
  assert.equal(h.plays, 1);
  assert.equal(h.song.currentTime, position);
  assert.equal(h.dj.status().introActive, false);
  assert.deepEqual([...h.storage], saved);
  h.next('Next eligible boundary');
  assert.equal(h.spoken.length, 2, 'an unstarted skip leaves the next song eligible and DJ enabled');
  for (const callback of Object.values(stale)) callback();
  assert.equal(h.dj.status().introActive, true);
  assert.equal(h.song.paused, true, 'stale callbacks cannot resume the replacement run');
  assert.equal(h.cancels, 1);
  h.start(); h.end();
  assert.equal(h.plays, 2);
  h.dj.close();
});

test('Skip of decoded automatic audio stops only its handle, resumes immediately, and retains heard spacing', () => {
  const text = 'A ready artist intro.';
  const h = builtInHarness('', [entry(text, 'artist')]);
  h.cache(text);
  h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false });
  h.dj.setEnabled(true); h.next();
  assert.equal(h.dj.status().introActive, true);
  const first = h.clips[0];
  assert.equal(h.requests.length, 0, 'automatic speech uses only decoded boundary audio');
  h.dj.skipIntro(); h.dj.skipIntro();
  assert.equal(h.stops, 1);
  assert.equal(h.plays, 1);
  assert.equal(h.dj.status().introActive, false);
  for (const title of ['Skipped one', 'Skipped two']) {
    h.next(title); assert.equal(h.clips.length, 1, 'a started skip retains two-song spacing');
  }
  h.next('Eligible three');
  assert.equal(h.clips.length, 2);
  first.onstart(); first.onend();
  assert.equal(h.dj.status().introActive, true);
  assert.equal(h.song.paused, true);
  assert.equal(h.stops, 1);
  h.clips[1].onend();
  assert.equal(h.plays, 2);
  h.dj.close();
});

test('Skip refuses to resume changed media, source, song, position, seeking, ended or playing snapshots', () => {
  for (const change of ['element', 'source', 'title', 'artist', 'position', 'seeking', 'ended', 'playing']) {
    const h = harness([entry()]);
    h.dj.setEnabled(true); h.next(); h.start();
    const oldEnd = h.spoken[0].onend;
    if (change === 'element') h.song.element = { play() { throw new Error('Must not play replacement'); } };
    if (change === 'source') h.song.mediaSource = 'other source';
    if (change === 'title') h.song.title = 'Other song';
    if (change === 'artist') h.song.artist = 'Other artist';
    if (change === 'position') h.song.currentTime += 0.1;
    if (change === 'seeking') h.song.seeking = true;
    if (change === 'ended') h.song.ended = true;
    if (change === 'playing') h.song.paused = false;
    h.dj.skipIntro(); oldEnd();
    assert.equal(h.plays, 0, change);
    assert.equal(h.cancels, 1, change);
    assert.equal(h.dj.status().introActive, false);
    h.dj.close();
  }
});

test('Skip after user transport, pause, or seek cannot reclaim the user action even at the original position', () => {
  for (const action of ['PiP transport', 'native transport/pause', 'native seek']) {
    const h = harness([entry()]);
    h.dj.setEnabled(true); h.next(); h.start();
    const callbacks = [h.spoken[0].onstart, h.spoken[0].onend, h.spoken[0].onerror];
    if (action === 'PiP transport') h.dj.interrupt();
    else h.event(action === 'native seek' ? 'seeking' : 'user');
    // The user can seek back or deliberately leave the exact already-paused position.
    h.song.paused = true; h.song.currentTime = 0.05;
    h.dj.skipIntro(); callbacks.forEach((callback) => callback()); h.clock.tick(1000);
    assert.equal(h.plays, 0, action);
    assert.equal(h.dj.status().introActive, false);
    h.dj.close();
  }
});

test('Skip and natural end/error/start deadline/disable/close races release the owned pause at most once', () => {
  for (const action of ['skip first', 'end first', 'error first', 'deadline first', 'disable first', 'close first']) {
    const h = harness([entry()]);
    h.dj.setEnabled(true); h.next();
    const lateStart = h.spoken[0].onstart;
    const lateEnd = h.spoken[0].onend;
    const lateError = h.spoken[0].onerror;
    if (action !== 'deadline first') h.start();
    if (action === 'end first') h.end();
    if (action === 'error first') lateError();
    if (action === 'deadline first') h.clock.tick(djModule.READY_MS);
    if (action === 'disable first') h.dj.setEnabled(false);
    if (action === 'close first') h.dj.close();
    h.dj.skipIntro(); h.dj.skipIntro(); lateStart(); lateEnd(); lateError();
    assert.equal(h.plays, 1, action);
    assert.equal(h.dj.status().introActive, false, action);
    h.dj.close();
    assert.equal(h.plays, 1, action);
    assert.equal(h.clock.timers.size, 0, action);
  }
});

test('Skip tolerates rejected resume and cannot leave work or block a later intro after playback errors', async () => {
  for (const failure of ['throw', 'reject', 'decoded play']) {
    const text = 'Ready intro.';
    const h = builtInHarness('', [entry(text, 'artist')]);
    const clip = h.cache(text);
    if (failure === 'decoded play') clip.play = () => { throw new Error('Audio device'); };
    h.dj.setEnabled(true); h.next();
    const play = h.song.element.play;
    h.song.element.play = () => {
      if (failure === 'throw') throw new Error('No play');
      return Promise.reject(new Error('No play'));
    };
    assert.doesNotThrow(() => h.dj.skipIntro());
    await settleSpeech();
    h.song.element.play = play;
    h.cache(text); h.next('Replacement');
    assert.equal(h.dj.status().introActive, true, failure);
    h.dj.skipIntro();
    assert.equal(h.song.paused, false, failure);
    h.dj.close();
  }
});

test('automatic Skip never cancels random Preview, Test voice or Hear draft, pending or playing', async () => {
  for (const action of ['preview', 'testVoice', 'previewDraft']) {
    const h = builtInHarness();
    h.dj[action]('Exact unsaved text.');
    assert.equal(h.dj.status().introActive, false);
    h.dj.skipIntro();
    assert.equal(h.requests[0].signal.aborted, false);
    assert.equal(h.dj.status().previewing, true);
    h.resolve(); await settleSpeech(); h.dj.skipIntro();
    assert.equal(h.stops, 0);
    assert.equal(h.dj.status().previewing, true);
    assert.equal(h.plays, 0);
    assert.equal(h.pauses, 0);
    h.dj[action]('Exact unsaved text.');
    assert.equal(h.stops, 1, 'only the matching preview Stop cancels it');
    h.dj.close();
  }
});

test('Hear draft auditions exact unsaved text in the selected system voice with DJ off, playing or paused', () => {
  const voices = ['First voice', 'Chosen voice'].map((name) => ({ name, voiceURI: name, lang: 'en-GB', localService: true }));
  for (const paused of [false, true]) {
    const h = harness([entry('Saved song'), entry('Saved artist', 'artist')], voices, 'Chosen voice',
      { now: new Date(2026, 10, 10, 14, 30) });
    h.song.paused = paused;
    const stored = [...h.storage];
    const draft = '  Unsaved draft.\nSay exactly this, {title}.  ';
    let draws = 0; h.host.Math.random = () => { draws++; return 0; };
    h.dj.previewDraft(draft);
    assert.equal(h.spoken[0].text, draft, 'no trimming, substitution, saved text, catalogue or clock prefix');
    assert.equal(h.spoken[0].voice, voices[1]);
    assert.equal(h.spoken[0].volume, 0.6);
    assert.equal(h.dj.status().hearingDraft, true);
    assert.equal(h.dj.status().testingVoice, false);
    h.next('Changed metadata', { paused });
    h.start(); h.end();
    assert.equal(draws, 0, 'fixed-voice draft never draws a script or clock decision');
    assert.equal(h.dj.status().hearingDraft, false);
    assert.deepEqual([...h.storage], stored);
    assert.equal(h.song.paused, paused);
    assert.equal(h.plays + h.pauses, 0);
    assert.equal(h.observing, false);
    h.dj.close();
  }
});

test('draft validation refuses empty, non-string and over-limit text without generation, storage or playback', () => {
  const h = builtInHarness();
  const stored = [...h.storage];
  for (const draft of ['', ' \n\t', null, undefined, 12, {}, 'a'.repeat(501)]) {
    h.dj.previewDraft(draft);
    assert.match(h.dj.status().speechNotice, /between 1 and 500/);
    assert.equal(h.dj.status().hearingDraft, false);
  }
  assert.equal(h.requests.length, 0);
  assert.deepEqual([...h.storage], stored);
  h.dj.previewDraft('a'.repeat(500));
  assert.equal(h.requests[0].text.length, 500, 'the limit itself is accepted');
  assert.equal(h.dj.status().speechNotice, '');
  h.dj.close();
});

test('drafts leave saved targets and authored rotations alone until an explicit captured-target Save', () => {
  const saved = [entry('Original song.'), entry('Original artist.', 'artist'),
    { kind: 'song', title: 'Other', artist: 'Someone else', text: 'Keep this entry.' }];
  const h = harness(saved);
  const target = { title: 'Second', artist: 'Artist' };
  assert.equal(h.dj.textFor('song', target), 'Original song.');
  assert.equal(h.dj.textFor('artist', target), 'Original artist.');
  const before = h.storage.get(djModule.STORAGE_KEY);
  h.dj.previewDraft('Draft replacing neither entry.'); h.start(); h.end();
  assert.equal(h.storage.get(djModule.STORAGE_KEY), before);
  h.next('Different now playing', { artist: 'Different artist' });
  h.dj.save('song', target, 'Saved only on request.');
  assert.equal(h.dj.textFor('song', target), 'Saved only on request.');
  assert.equal(h.dj.textFor('artist', target), 'Original artist.');
  assert.equal(h.dj.textFor('song', saved[2]), 'Keep this entry.');
  assert.equal(h.dj.textFor('song', h.song), '');
  h.dj.close();
  const audition = harness(); const untouched = harness();
  for (const run of [audition, untouched]) Object.assign(run.song, { title: 'Peaches', artist: albumArtist });
  audition.dj.previewDraft('This is not a bundled bit.'); audition.start(); audition.end();
  for (const run of [audition, untouched]) { run.dj.setEnabled(true); run.next('Lump'); run.start(); }
  assert.equal(audition.spoken.at(-1).text, untouched.spoken.at(-1).text, 'automatic authored rotation is unchanged');
  audition.end(); untouched.end();
  audition.dj.preview(); untouched.dj.preview();
  assert.equal(audition.spoken.at(-1).text, untouched.spoken.at(-1).text, 'independent authored preview rotation is unchanged');
  audition.dj.close(); untouched.dj.close();
});

test('built-in drafts use the chosen voice and the current Plex volume after async preparation', async () => {
  for (const choice of ['kokoro:af_heart', 'kokoro:am_puck', 'kokoro:af_bella']) {
    for (const paused of [false, true]) {
      const h = builtInHarness(choice, [entry('Saved intro')]);
      h.song.paused = paused; h.song.volume = 0.4;
      const stored = [...h.storage];
      h.dj.previewDraft('  A new unsaved draft.  ');
      assert.equal(h.requests[0].voice, choice);
      assert.equal(h.requests[0].text, '  A new unsaved draft.  ');
      assert.equal(h.dj.status().preparing, true);
      assert.equal(h.clips.length, 0);
      assert.equal(h.plays + h.pauses, 0, 'music continues throughout generation');
      h.song.volume = 0.18;
      h.resolve(); await settleSpeech();
      assert.equal(h.clips[0].volume, 0.18);
      assert.equal(h.dj.status().hearingDraft, true);
      h.clips[0].onend();
      assert.equal(h.dj.status().hearingDraft, false);
      assert.equal(h.song.paused, paused);
      assert.equal(h.plays + h.pauses, 0);
      assert.deepEqual([...h.storage], stored);
      h.dj.close();
    }
  }
});

test('every preview purpose clamps Plex volume, uses a 60% unavailable fallback, and refuses muted playback', async () => {
  const scenarios = [
    [{ volume: 0.27 }, 0.27], [{ volume: 4 }, 1], [{ volume: NaN }, 0.6],
    [{ volume: Infinity }, 0.6], [{ element: null, volume: 0.99, muted: true }, 0.6],
    [{ title: '', artist: '', paused: true, volume: 0.12 }, 0.12],
    [{ muted: true, volume: 0.8 }, 0], [{ muted: true, volume: NaN }, 0],
    [{ volume: 0 }, 0], [{ volume: -1 }, 0],
  ];
  for (const builtIn of [false, true]) for (const action of ['preview', 'testVoice', 'previewDraft']) {
    for (const [state, expected] of scenarios) {
      const h = builtIn ? builtInHarness() : harness();
      Object.assign(h.song, state);
      h.dj[action]('My draft.');
      if (expected === 0) {
        assert.match(h.dj.status().speechNotice, /muted or at zero volume/);
        assert.equal(h.dj.status().previewing, false);
        assert.equal(builtIn ? h.requests.length : h.spoken.length, 0);
      } else {
        if (builtIn) { h.resolve(); await settleSpeech(); }
        assert.equal((builtIn ? h.clips : h.spoken)[0].volume, expected, `${action}: ${JSON.stringify(state)}`);
      }
      assert.equal(h.plays + h.pauses, 0);
      h.dj.close();
    }
  }
  const h = builtInHarness();
  h.dj.previewDraft('Pending draft.');
  h.song.muted = true; // No event: the final sample still catches it.
  h.resolve(); await settleSpeech();
  assert.equal(h.clips.length, 0);
  assert.match(h.dj.status().speechNotice, /muted/);
  h.dj.close();
});

test('draft cancellation invalidates late generation and old callbacks across every lifecycle path', async () => {
  for (const stage of ['preparing', 'playing']) for (const action of [
    'stop', 'edit/close editor', 'save', 'remove', 'failed save', 'voice', 'voice storage',
    'disable', 'transport', 'native seek', 'native play', 'native pause', 'native user', 'mute', 'close',
  ]) {
    const h = builtInHarness();
    h.dj.previewDraft('Old draft.');
    if (stage === 'playing') { h.resolve(); await settleSpeech(); }
    const stale = h.clips[0];
    if (action === 'stop') h.dj.previewDraft('Old draft.');
    else if (action === 'edit/close editor') h.dj.stopDraftPreview();
    else if (action === 'save' || action === 'remove') h.dj.save('song', h.song, action === 'save' ? 'Saved.' : '');
    else if (action === 'failed save') assert.throws(() => h.dj.save('invalid', h.song, 'Invalid.'));
    else if (action === 'voice') h.dj.setVoice('kokoro:am_puck');
    else if (action === 'voice storage') h.listeners.get('storage')({ key: djModule.VOICE_STORAGE_KEY });
    else if (action === 'disable') h.dj.setEnabled(false);
    else if (action === 'transport') h.dj.interrupt();
    else if (action.startsWith('native ')) h.event(action.replace('native ', '').replace('seek', 'seeking'));
    else if (action === 'mute') { h.song.muted = true; h.event('volumechange'); h.song.muted = false; }
    else h.dj.close();
    assert.equal(h.dj.status().hearingDraft, false, `${stage}: ${action}`);
    assert.equal(h.requests[0].signal.aborted, true);
    if (stage === 'preparing') { h.resolve(0); await settleSpeech(); assert.equal(h.clips.length, 0); }
    if (action !== 'close') {
      h.dj.previewDraft('New draft.');
      stale?.onstart(); stale?.onend();
      assert.equal(h.dj.status().hearingDraft, true, 'stale callbacks cannot end a new draft');
      h.resolve(); await settleSpeech();
      assert.equal(h.clips.at(-1).text, 'New draft.');
    }
    assert.equal(h.plays + h.pauses, 0);
    h.dj.close();
    assert.equal(h.clock.timers.size, 0);
    assert.equal(h.observing, false);
  }
});

test('system draft Stop and stale callbacks cannot cancel another preview or automatic speech', () => {
  const h = harness();
  h.dj.previewDraft('First draft.');
  const stale = { ...h.spoken[0] };
  h.dj.stopDraftPreview();
  h.dj.preview();
  h.dj.stopDraftPreview(); h.dj.previewDraft('Cannot take over random preview.');
  stale.onstart(); stale.onend(); stale.onerror();
  assert.equal(h.dj.status().previewing, true);
  assert.equal(h.dj.status().hearingDraft, false);
  assert.equal(h.spoken.length, 2);
  h.start(); h.end();
  h.dj.testVoice(); h.dj.stopDraftPreview();
  assert.equal(h.dj.status().testingVoice, true);
  h.start(); h.end();
  h.dj.setEnabled(true); h.next();
  h.dj.previewDraft('Cannot take over automatic speech.'); h.dj.stopDraftPreview();
  assert.equal(h.spoken.length, 4);
  assert.equal(h.song.paused, true);
  h.start(); h.end();
  assert.equal(h.song.paused, false);
  h.dj.close();
});

test('DJ-off preview observation hands back cleanly when enabling DJ during a draft', () => {
  const h = harness();
  h.dj.previewDraft('Off by default.');
  assert.equal(h.observing, true, 'native cancellation works while DJ is off');
  h.dj.setEnabled(true);
  h.start(); h.end();
  assert.equal(h.observing, true, 'finishing a preview does not remove automatic playback observation');
  h.next(); h.start(); h.end();
  assert.equal(h.pauses, 1);
  assert.equal(h.plays, 1);
  h.dj.previewDraft('Enabled draft.'); h.event('seeking');
  assert.equal(h.dj.status().hearingDraft, false);
  h.dj.close();
  assert.equal(h.observing, false);
  assert.equal(h.clock.timers.size, 0);
});

test('draft auditions preserve automatic frequency, clock chance, text and random voice rotations', async () => {
  for (const voiceChoice of ['random', 'kokoro:random']) {
    const builtIn = voiceChoice.startsWith('kokoro');
    const voices = ['Alpha', 'Beta'].map((name) => ({ name, voiceURI: name, lang: 'en-US', localService: true }));
    const make = () => builtIn ? builtInHarness(voiceChoice) : harness([], voices, voiceChoice);
    const h = make(); const untouched = make();
    for (const run of [h, untouched]) {
      run.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false }); run.dj.setEnabled(true);
      if (builtIn) { await settleSpeech(); run.completePreload(); await settleSpeech(); }
      run.next(); if (builtIn) run.clips.at(-1).onend(); else { run.start(); run.end(); }
    }
    h.dj.previewDraft('No clock or rotation.');
    if (builtIn) { h.resolve(); await settleSpeech(); h.clips.at(-1).onend(); } else { h.start(); h.end(); }
    for (const run of [h, untouched]) {
      run.next('Third'); run.next('Fourth');
      if (builtIn) { await settleSpeech(); run.completePreload(); await settleSpeech(); }
      run.next('Fifth');
    }
    const actual = builtIn ? h.clips : h.spoken; const baseline = builtIn ? untouched.clips : untouched.spoken;
    assert.equal(actual.length, baseline.length + 1, 'draft does not restart frequency spacing');
    assert.equal(actual.at(-1).text, baseline.at(-1).text);
    assert.deepEqual(actual.at(-1).voice, baseline.at(-1).voice);
    assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
    h.dj.close(); untouched.dj.close();
  }
  const h = harness([], undefined, '', { now: new Date(2026, 10, 10, 14, 30) });
  h.dj.previewDraft('Verbatim, without a time check.'); h.start(); h.end();
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  h.dj.setEnabled(true); h.next();
  assert.match(h.spoken.at(-1).text, /half past two/);
  h.dj.close();
});

test('production outgoing preloads and ready selection cover all twelve templates before repeating', async () => {
  const h = builtInHarness();
  h.dj.setEnabled(true); await settleSpeech();
  const heard = new Set();
  let previous = -1;
  for (let index = 0; index < 24; index++) {
    const possible = outgoingTexts(h.song);
    h.song.currentTime = 155; h.dj.update(); await settleSpeech();
    const warmed = h.preloads.at(-1).texts.filter((text) => possible.includes(text));
    assert.equal(warmed.length, 3);
    assert.ok(h.preloads.at(-1).texts.length <= 5);
    for (const text of warmed) h.cache(text);
    const count = h.clips.length;
    h.next(`Shuffle ${index}`);
    assert.equal(h.clips.length, count + 1, 'play synchronously from the outgoing preload');
    const template = possible.indexOf(h.clips.at(-1).text);
    assert.ok(template >= 0, 'use the actual outgoing title and artist');
    assert.notEqual(template, previous, 'avoid immediate template repeats across songs and refills');
    if (index % 12 === 0) heard.clear();
    assert.equal(heard.has(template), false, `outgoing template ${template} repeated before the full cycle`);
    heard.add(template); previous = template;
    h.clips.at(-1).onend(); await settleSpeech();
  }
  assert.equal(heard.size, 12);
  assert.equal(h.requests.length, 0);
  h.dj.close();
});

test('cold, blocked, failed, canceled and late outgoing speech leaves its template unheard', async () => {
  for (const failure of ['cold', 'blocked', 'failed', 'canceled', 'late']) {
    const h = builtInHarness(); h.dj.setEnabled(true); await settleSpeech();
    h.song.currentTime = 155; h.dj.update(); await settleSpeech();
    const first = outgoingTexts(h.song)[0];
    let staleStart;
    if (failure !== 'cold') {
      const clip = h.cache(first, 'kokoro:af_heart', failure !== 'blocked');
      if (failure === 'failed') clip.play = () => { throw new Error('audio device failed'); };
      if (failure === 'canceled') clip.play = ({ onstart }) => { staleStart = onstart; return () => {}; };
    }
    h.next('Skipped', { currentTime: failure === 'late' ? 0.2 : 0.05 });
    h.dj.interrupt(); staleStart?.(); h.song.paused = false;
    h.song.currentTime = 155; h.dj.update(); await settleSpeech();
    const possible = outgoingTexts(h.song);
    assert.deepEqual(h.preloads.at(-1).texts.filter((text) => possible.includes(text)), possible.slice(0, 3), failure);
    h.cache(possible[0]); h.next('Retry');
    assert.equal(h.clips.at(-1).text, possible[0], failure);
    h.clips.at(-1).onend(); await settleSpeech();
    h.song.currentTime = 155; h.dj.update(); await settleSpeech();
    const afterStart = outgoingTexts(h.song);
    assert.deepEqual(h.preloads.at(-1).texts.filter((text) => afterStart.includes(text)), afterStart.slice(1, 4), failure);
    h.dj.close();
  }
});

test('outgoing warming and ready selection share heard history across metadata and voice changes', async () => {
  const h = builtInHarness(); h.dj.setEnabled(true); await settleSpeech();
  // Only one template is cached on two transitions. Other cold templates stay unheard.
  for (let index = 0; index < 2; index++) {
    const possible = outgoingTexts(h.song);
    h.cache(possible[0]); h.next(`Ready subset ${index}`);
    assert.equal(h.clips.at(-1).text, possible[0]); h.clips.at(-1).onend();
  }
  h.dj.setVoice('kokoro:am_puck');
  h.song.currentTime = 155; h.dj.update(); await settleSpeech();
  const possible = outgoingTexts(h.song);
  const job = h.preloads.at(-1);
  assert.equal(job.voice, 'kokoro:am_puck');
  assert.deepEqual(job.texts.filter((text) => possible.includes(text)), possible.slice(1, 4));
  h.cache(possible[0], job.voice); h.cache(possible[2], job.voice);
  h.next('A different artist', { artist: 'New Artist' });
  assert.equal(h.clips.at(-1).text, possible[2], 'choose unheard ready text over a heard ready template');
  h.clips.at(-1).onend(); await settleSpeech();
  h.song.currentTime = 155; h.dj.update(); await settleSpeech();
  const changed = outgoingTexts(h.song);
  assert.deepEqual(h.preloads.at(-1).texts.filter((text) => changed.includes(text)), [changed[1], changed[3], changed[4]]);
  h.dj.close();
});

test('saved and authored intros and preview do not consume the outgoing template rotation', async () => {
  for (const kind of ['song', 'artist', 'curated', 'preview']) {
    const h = builtInHarness(); h.dj.setEnabled(true); await settleSpeech();
    const possible = outgoingTexts(h.song);
    h.cache(possible[0]);
    if (kind === 'preview') {
      h.dj.preview(); h.resolve(); await settleSpeech(); h.clips.at(-1).onend();
    } else {
      const target = kind === 'curated' ? { title: 'Lump', artist: albumArtist } : { title: 'Override', artist: 'Other Artist' };
      const text = kind === 'curated' ? bitsFor('Lump')[0] : `Saved ${kind} intro.`;
      if (kind !== 'curated') h.dj.save(kind, target, text);
      h.cache(text); h.next(target.title, { artist: target.artist });
      assert.equal(h.clips.at(-1).text, text, kind);
      h.clips.at(-1).onend();
    }
    h.next('Ordinary', { artist: 'Uncatalogued Artist', currentTime: 100 });
    h.song.currentTime = 155; h.dj.update(); await settleSpeech();
    const ordinary = outgoingTexts(h.song);
    assert.deepEqual(h.preloads.at(-1).texts.filter((text) => ordinary.includes(text)), ordinary.slice(0, 3), kind);
    h.dj.close();
  }
});

test('every Good News song and variant prewarms and plays through production DJ selection in Heart and Puck', async () => {
  const mouse = contentModule.songCatalogues.find((item) => item.id === 'modest-mouse-good-news-2004');
  for (const voice of ['kokoro:af_heart', 'kokoro:am_puck']) {
    const h = builtInHarness(voice);
    Object.assign(h.song, { title: mouse.songs.at(-1).title, artist: 'Modest Mouse' });
    h.dj.setEnabled(true); await settleSpeech();
    const heard = new Set();
    for (let round = 0; round < 3; round++) {
      for (const entry of mouse.songs) {
        const expected = entry.texts[round % entry.texts.length];
        assert.ok(h.preloads.at(-1).texts.includes(expected), `${entry.title} is prepared before its boundary`);
        assert.ok(h.preloads.at(-1).texts.length <= 12);
        h.completePreload();
        const before = h.clips.length;
        h.next(entry.title);
        assert.equal(h.clips.length, before + 1, `${entry.title} starts synchronously`);
        assertStory(h.clips.at(-1).text, expected);
        assert.equal(h.clips.at(-1).voice, voice);
        assert.equal(h.requests.length, 0, 'automatic playback never requests foreground preparation');
        heard.add(expected);
        h.clips.at(-1).onend(); await settleSpeech();
      }
    }
    assert.equal(heard.size, 45);
    h.dj.close();
  }
});

test('Good News interludes retain ready successors, saved override priority and late-result skipping', async () => {
  const mouse = contentModule.songCatalogues.find((item) => item.id === 'modest-mouse-good-news-2004');
  const bits = (title) => mouse.songs.find((item) => item.title === title).texts;
  const h = builtInHarness('kokoro:am_puck');
  Object.assign(h.song, { title: 'Ocean Breathes Salty', artist: 'Modest Mouse' });
  h.dj.setEnabled(true); await settleSpeech();
  assert.deepEqual(h.preloads[0].texts.slice(0, 2), [bits('Dig Your Grave')[0], bits('Bury Me with It')[0]]);
  h.completePreload(); h.next('Dig Your Grave', { duration: 12 }); h.clips.at(-1).onend();
  h.next('Bury Me with It', { duration: 229 });
  assertStory(h.clips.at(-1).text, bits('Bury Me with It')[0]);
  h.clips.at(-1).onend(); h.dj.close();

  const saved = [{ kind: 'artist', artist: 'Modest Mouse', text: 'My saved artist intro.' },
    { kind: 'song', title: 'Float On', artist: 'Modest Mouse', text: 'My saved song intro.' }];
  const override = builtInHarness('kokoro:am_puck', saved);
  Object.assign(override.song, { title: 'The World at Large', artist: 'Modest Mouse' });
  override.dj.setEnabled(true); await settleSpeech();
  override.cache(bits('Float On')[0], 'kokoro:am_puck');
  override.next('Float On');
  assert.equal(override.pauses, 0, 'a cold custom override cannot fall through to a ready album bit');
  await settleSpeech(); override.song.currentTime = 5; override.completePreload(); await settleSpeech();
  assert.equal(override.pauses, 0, 'finishing preparation late leaves the song playing');
  override.next('Ocean Breathes Salty');
  assertStory(override.clips.at(-1).text, 'My saved artist intro.'); override.clips.at(-1).onend();
  override.next('Float On');
  assertStory(override.clips.at(-1).text, 'My saved song intro.'); override.clips.at(-1).onend();
  override.dj.close();
});

test('automatic song bits rotate per song while previews keep their own rotation and storage stays untouched', () => {
  const h = harness([], undefined, '', { content: contentModule });
  const saved = h.storage.get(djModule.STORAGE_KEY);
  Object.assign(h.song, { title: 'Peaches', artist: albumArtist });
  for (let i = 0; i < 2; i++) {
    h.dj.preview(); assert.equal(h.spoken.at(-1).text, bitsFor('Peaches')[i]); h.start(); h.end();
  }
  h.dj.setEnabled(true);
  for (let i = 0; i < 7; i++) {
    h.next('Lump'); h.start(); h.end();
    h.next('Peaches'); h.start(); h.end();
  }
  const actual = h.spoken.slice(2).filter((_, index) => index % 2 === 1).map((item) => item.text);
  assert.deepEqual(actual.slice(0, 3).map((text) => bitsFor('Peaches').find((bit) => text.endsWith(bit))), bitsFor('Peaches'));
  assert.equal(new Set(actual.slice(3, 6)).size, 3);
  for (let i = 1; i < actual.length; i++) assert.notEqual(actual[i], actual[i - 1]);
  assert.equal(h.storage.get(djModule.STORAGE_KEY), saved);
  assert.equal(h.dj.status().builtInCount, contentModule.entries.length
    + contentModule.songCatalogues.flatMap((item) => item.songs).reduce((total, item) => total + item.texts.length, 0));
  h.dj.close();
});

test('saved song and artist text override curated bits, and removing them restores the unconsumed rotation', () => {
  const customSong = { kind: 'song', title: 'Peaches', artist: albumArtist, text: 'My song intro.' };
  const customArtist = { kind: 'artist', title: '', artist: albumArtist, text: 'My artist intro.' };
  const h = harness([customSong, customArtist], undefined, '', { content: contentModule });
  h.dj.setEnabled(true); h.next('Peaches', { artist: albumArtist });
  assertStory(h.spoken.at(-1).text, customSong.text); h.start(); h.end();
  h.dj.save('song', h.song, '');
  h.next('Lump'); assertStory(h.spoken.at(-1).text, customArtist.text); h.start(); h.end();
  h.dj.save('artist', h.song, '');
  h.next('Peaches'); assertStory(h.spoken.at(-1).text, bitsFor('Peaches')[0]); h.start(); h.end();
  assert.equal(h.dj.status().count, 0);
  h.dj.close();
});

test('a system voice that never starts does not consume a curated bit', () => {
  const h = harness([], undefined, '', { content: contentModule });
  h.dj.setEnabled(true); h.next('Peaches', { artist: albumArtist });
  assertStory(h.spoken.at(-1).text, bitsFor('Peaches')[0]);
  h.clock.tick(djModule.READY_MS);
  h.next('Lump'); h.start(); h.end();
  h.next('Peaches'); assertStory(h.spoken.at(-1).text, bitsFor('Peaches')[0]); h.start(); h.end();
  h.dj.close();
});

test('bundled voices prepare a bounded album prediction and play the actual matched bit synchronously', async () => {
  const h = builtInHarness('kokoro:am_puck');
  Object.assign(h.song, { title: 'Kitty', artist: albumArtist });
  h.dj.setEnabled(true); await settleSpeech();
  const job = h.preloads[0];
  assert.deepEqual(job.texts.slice(0, 5), ['Feather Pluckn', 'Lump', 'Stranger', 'Boll Weevil', 'Kitty'].map((title) => bitsFor(title)[0]),
    'four authored successors and the current reservation warm before generic inference');
  assert.ok(job.texts.includes(bitsFor('Kitty')[0]));
  assert.ok(job.texts.includes(bitsFor('Feather Pluckn')[0]));
  assert.equal(job.texts.length, 11);
  h.completePreload();
  h.next('Feather Pluckin’');
  assert.equal(h.clips.length, 1);
  assertStory(h.clips[0].text, bitsFor('Feather Pluckn')[0]);
  assert.equal(h.clips[0].voice, 'kokoro:am_puck');
  assert.equal(h.requests.length, 0);
  h.clips[0].onend(); await settleSpeech();
  assert.ok(h.preloads.at(-1).texts.includes(bitsFor('Lump')[0]));
  assert.ok(h.preloads.at(-1).texts.includes(bitsFor('Feather Pluckn')[1]));
  h.song.currentTime = 150; h.dj.update(); await settleSpeech();
  assert.ok(h.preloads.at(-1).texts.length <= 12);
  h.dj.close();
});

test('authored lookahead prepares the track after an interlude before leaving its preceding song', async () => {
  const saved = ['Custom one.', 'Custom two.'].map((text, index) => ({ kind: 'song',
    title: `Other ${index}`, artist: 'Another Artist', text }));
  const h = builtInHarness('', saved, { now: new Date(2026, 10, 10, 14, 29) });
  Object.assign(h.song, { title: 'Kitty', artist: albumArtist });
  h.dj.setEnabled(true); await settleSpeech();
  assert.equal(h.preloads[0].texts.length, 12, 'bounded stories, bridges, generics, clock and saved scripts');
  assert.equal(h.preloads[0].texts[0], bitsFor('Feather Pluckn')[0]);
  assert.equal(h.preloads[0].texts[1], bitsFor('Lump')[0]);
  h.completePreload();
  // Use an ordinary transition time to exercise the exact unprefixed cached bits.
  h.setTime(new Date(2026, 10, 10, 14, 10));
  h.next('Feather Pluckn');
  assertStory(h.clips[0].text, bitsFor('Feather Pluckn')[0]); h.clips[0].onend();
  // No newly started preload has completed during this simulated nine-second interlude.
  h.song.duration = 9; h.song.currentTime = 8.9; h.dj.update();
  h.next('Lump', { duration: 180 });
  assertStory(h.clips[1].text, bitsFor('Lump')[0]);
  assert.equal(h.requests.length, 0);
  h.clips[1].onend(); h.dj.close();
});

test('cold or blocked curated audio skips without consuming the bit or substituting cached generic links', async () => {
  for (const failure of ['cold', 'blocked']) {
    const h = builtInHarness();
    Object.assign(h.song, { title: 'Kitty', artist: albumArtist });
    h.dj.setEnabled(true); await settleSpeech();
    for (const text of contentModule.preloadTexts(null)) h.cache(text);
    if (failure === 'blocked') h.cache(bitsFor('Feather Pluckn')[0], 'kokoro:af_heart', false);
    h.next('Feather Pluckn');
    assert.equal(h.pauses, 0);
    assert.equal(h.clips.length, 0);
    await settleSpeech();
    assert.ok(h.preloads.at(-1).texts.includes(bitsFor('Feather Pluckn')[0]));
    h.song.currentTime = 10;
    h.completePreload(); await settleSpeech(); h.clock.tick(1000);
    assert.equal(h.pauses, 0, 'late preparation never pauses music');
    h.next('Unknown');
    if (h.clips.length) h.clips.at(-1).onend();
    h.next('Feather Pluckn');
    assertStory(h.clips.at(-1).text, bitsFor('Feather Pluckn')[0]);
    h.clips.at(-1).onend(); h.dj.close();
  }
});

test('automatic curated speech chooses a ready unheard variant when the prewarmed reservation is cold', async () => {
  const h = builtInHarness();
  Object.assign(h.song, { title: 'Kitty', artist: albumArtist });
  h.dj.setEnabled(true); await settleSpeech();
  assert.ok(h.preloads[0].texts.includes(bitsFor('Feather Pluckn')[0]));
  h.cache(bitsFor('Feather Pluckn')[1]);
  h.next('Feather Pluckn');
  assert.equal(h.clips[0].text, bitsFor('Feather Pluckn')[1]);
  assert.equal(h.requests.length, 0);
  h.clips[0].onend(); await settleSpeech();
  assert.ok(h.preloads.at(-1).texts.includes(bitsFor('Feather Pluckn')[0]));
  h.next('Unknown');
  assert.equal(h.clips.length, 1);
  h.next('Feather Pluckn');
  assert.equal(h.clips.length, 1, 'only the heard bit is cached, so wait for an unheard variant');
  h.dj.close();
});

test('album clock warming prepares the exact next bit without claiming time or song rotation', async () => {
  const h = builtInHarness('', [], { now: new Date(2026, 10, 10, 14, 29) });
  Object.assign(h.song, { title: 'Kitty', artist: albumArtist });
  h.dj.setEnabled(true); await settleSpeech();
  const clock = contentModule.timeCheck(new Date(2026, 10, 10, 14, 29));
  const text = `${clock.lines[0]} ${contentModule.composeTransition({ previous: h.song, current: { title: 'Feather Pluckn', artist: albumArtist } }, bitsFor('Feather Pluckn')[0])}`;
  assert.ok(h.preloads[0].texts.includes(text));
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  h.completePreload(); h.next('Feather Pluckn');
  assert.equal(h.clips[0].text, text);
  assert.equal(h.storage.get(djModule.TIME_STORAGE_KEY), String(clock.boundary));
  h.clips[0].onend(); await settleSpeech();
  assert.ok(h.preloads.at(-1).texts.includes(bitsFor('Feather Pluckn')[1]));
  h.dj.close();
});

test('an intro that becomes ready after the song starts must never interrupt it', async () => {
  const h = builtInHarness('kokoro:am_puck');
  h.dj.setEnabled(true); h.next();
  h.song.currentTime = 2;
  h.clock.tick(2000);
  for (let i = 0; i < h.requests.length; i++) h.resolve(i);
  await settleSpeech();
  assert.equal(h.pauses, 0, 'a late Puck result must leave the song playing');
  assert.equal(h.clips.length, 0);
  h.dj.close();
});

test('ready built-in audio starts synchronously at the transition, even while preloads are busy', async () => {
  const h = builtInHarness();
  h.dj.setEnabled(true); await settleSpeech();
  assert.equal(h.pauses, 0);
  assert.equal(h.requests.length, 0);
  assert.equal(h.preloads[0].texts.length, 5, 'warm three outgoing links and two generics immediately');
  assert.deepEqual(h.preloads[0].texts.slice(0, 3), outgoingTexts(h.song).slice(0, 3));
  h.completePreload();
  h.song.volume = 0.3;
  h.next();
  assert.equal(h.clips.length, 1, 'no promise or worker roundtrip at the song boundary');
  assert.equal(h.pauses, 1);
  assert.equal(h.clips[0].volume, 0.3);
  assert.equal(h.dj.status().preparing, false);
  assert.equal(h.requests.length, 0);
  h.clips[0].onend();
  assert.equal(h.plays, 1);
  assert.equal(h.spoken.length, 0);
  h.dj.close();
});

test('cold, blocked, late and busy built-in transitions leave music uninterrupted', async () => {
  for (const failure of ['cold', 'blocked', 'late', 'busy']) {
    const h = builtInHarness(); h.dj.setEnabled(true); await settleSpeech();
    if (failure !== 'cold') h.completePreload();
    if (failure === 'blocked') {
      for (const text of h.preloads[0].texts) h.cache(text, 'kokoro:af_heart', false);
    }
    if (failure === 'busy') h.synth.speaking = true;
    h.next('Second', { currentTime: failure === 'late' ? 0.2 : 0.05 });
    h.song.currentTime = 8;
    h.completePreload(); await settleSpeech(); h.clock.tick(8000);
    assert.equal(h.pauses + h.plays + h.clips.length + h.requests.length + h.cancels, 0, failure);
    assert.equal(h.song.paused, false);
    h.dj.close();
  }
});

test('early contextual buffering gets one final-30-playback-second refill without inspecting a queue', async () => {
  for (const rate of [0.5, 1, 2]) {
    const h = builtInHarness('kokoro:am_puck'); h.song.playbackRate = rate;
    h.dj.setEnabled(true); await settleSpeech();
    assert.ok(h.preloads[0].texts.some((text) => text.includes('That was First, by Artist')));
    h.completePreload(); await settleSpeech();
    h.song.currentTime = 180 - 31 * rate; h.dj.update(); await settleSpeech();
    assert.equal(h.preloads.length, 1);
    h.song.currentTime = 180 - 30 * rate; h.dj.update(); await settleSpeech();
    assert.equal(h.preloads.length, 2);
    const job = h.preloads[1];
    assert.equal(job.voice, 'kokoro:am_puck');
    assert.ok(job.texts.some((text) => text.includes('That was First, by Artist')));
    assert.ok(job.texts.length <= 5);
    h.clock.tick(5000); h.dj.update(); await settleSpeech();
    assert.equal(h.preloads.length, 2, 'periodic checks must not restart inference');
    assert.equal(h.pauses + h.plays + h.clips.length, 0);
    h.completePreload(); h.next();
    assert.equal(h.clips.length, 1);
    h.clips[0].onend(); h.dj.close();
  }
});

test('canceling background preloads cannot play late audio or steal playback ownership', async () => {
  for (const action of ['transport', 'disable', 'close', 'voice', 'storage', 'seek', 'source']) {
    const h = builtInHarness('', [], { upcoming: () => ({ title: 'Second', artist: 'Artist' }) });
    h.dj.setEnabled(true); await settleSpeech();
    const job = h.preloads[0];
    if (action === 'transport') h.dj.interrupt();
    if (action === 'disable') h.dj.setEnabled(false);
    if (action === 'close') h.dj.close();
    if (action === 'voice') h.dj.setVoice('kokoro:am_puck');
    if (action === 'storage') {
      h.storage.set(djModule.VOICE_STORAGE_KEY, 'kokoro:am_puck');
      h.listeners.get('storage')({ key: djModule.VOICE_STORAGE_KEY });
    }
    if (action === 'seek') { h.song.currentTime = 30; h.song.seeking = true; h.event('seeking'); }
    if (action === 'source') { h.song.mediaSource = 'replacement'; h.dj.update(); }
    assert.equal(job.signal.aborted, true, action);
    h.completePreload(0); await settleSpeech();
    assert.equal(h.pauses + h.plays + h.clips.length, 0, action);
    h.dj.close();
  }
});

test('seeking cancels old preparation and starts a fresh early buffer', async () => {
  const h = builtInHarness(); h.dj.setEnabled(true); await settleSpeech();
  h.song.currentTime = 155; h.dj.update(); await settleSpeech();
  const old = h.preloads.at(-1);
  h.song.seeking = true; h.song.currentTime = 20; h.event('seeking');
  assert.equal(old.signal.aborted, true);
  h.song.seeking = false; h.event('seeked'); await settleSpeech();
  const fresh = h.preloads.at(-1);
  assert.notEqual(fresh, old);
  assert.ok(fresh.texts.some((text) => text.includes('That was First')));
  h.song.currentTime = 150; h.dj.update(); await settleSpeech();
  assert.equal(h.preloads.at(-1), fresh, 'the end window must not cancel the new in-flight buffer');
  assert.equal(fresh.signal.aborted, false);
  assert.equal(h.pauses, 0);
  h.dj.close();
});

test('end-of-song clock preloads forecast the transition time without claiming its chance', async () => {
  const h = builtInHarness('', [], { now: new Date(2026, 10, 10, 16, 29, 40) });
  h.dj.setEnabled(true); await settleSpeech(); h.completePreload(); await settleSpeech();
  h.song.currentTime = 150; h.dj.update(); await settleSpeech();
  assert.equal(h.preloads.length, 2);
  assert.ok(h.preloads.at(-1).texts.some((text) => text.startsWith("It's half past four.")));
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  h.completePreload();
  h.setTime(new Date(2026, 10, 10, 16, 30, 10)); h.next();
  assert.equal(h.clips.length, 1);
  assert.equal(h.storage.get(djModule.TIME_STORAGE_KEY), String(new Date(2026, 10, 10, 16, 30).getTime()));
  h.dj.close();
});

test('ready audio is canceled by transport and stale end callbacks cannot resume playback', async () => {
  const h = builtInHarness(); h.dj.setEnabled(true); await settleSpeech(); h.completePreload();
  h.next(); assert.equal(h.clips.length, 1);
  h.dj.interrupt(); assert.equal(h.stops, 1);
  h.clips[0].onend(); assert.equal(h.plays, 0);
  h.dj.close();
});

test('built-in voice comparison can prepare, stop and play with DJ off without touching music', async () => {
  for (const paused of [true, false]) {
    const h = builtInHarness(); h.song.paused = paused;
    h.dj.testVoice();
    assert.equal(h.dj.status().preparing, true);
    const text = h.requests[0].text;
    h.dj.testVoice();
    assert.equal(h.requests[0].signal.aborted, true);
    h.resolve(0); await settleSpeech();
    assert.equal(h.clips.length, 0);
    h.dj.setVoice('kokoro:am_puck'); h.dj.testVoice();
    assert.equal(h.requests[1].voice, 'kokoro:am_puck');
    assert.equal(h.requests[1].text, text);
    h.resolve(1); await settleSpeech();
    assert.equal(h.dj.status().testingVoice, true);
    h.clips[0].onend();
    assert.equal(h.dj.status().testingVoice, false);
    assert.equal(h.pauses + h.plays, 0);
    assert.equal(h.song.paused, paused);
    h.dj.close();
  }
});

test('random built-in voices are selected before warming and previews do not replace that plan', async () => {
  const h = builtInHarness('kokoro:random');
  h.dj.setEnabled(true); await settleSpeech();
  assert.equal(h.preloads[0].voice, 'kokoro:af_heart');
  h.completePreload(); h.next(); h.clips.at(-1).onend(); await settleSpeech();
  assert.equal(h.preloads.at(-1).voice, 'kokoro:am_puck');
  h.completePreload();
  h.dj.testVoice(); h.resolve(); await settleSpeech(); h.clips.at(-1).onend();
  h.next('Third');
  assert.equal(h.dj.status().speakingVoice, 'Puck');
  h.clips.at(-1).onend();
  h.dj.setVoice('system:auto'); h.dj.testVoice();
  assert.equal(h.spoken.length, 1);
  h.start(); h.end(); h.dj.close();
});

test('clock preloads do not claim a chance, and only a ready time link can claim it at the start', async () => {
  const h = builtInHarness('', [], { now: new Date(2026, 10, 10, 14, 29) });
  h.dj.setEnabled(true); await settleSpeech();
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  h.next(); assert.equal(h.pauses, 0, 'cold clock audio is skipped'); await settleSpeech();
  h.completePreload();
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  h.next('Third');
  assert.equal(h.clips.length, 1);
  assert.ok(Number(h.storage.get(djModule.TIME_STORAGE_KEY)) > 0);
  h.dj.close();
});

test('saved scripts must be cached exactly; an uncached override cannot cause a late pause', async () => {
  const h = builtInHarness('', [entry()]);
  h.dj.setEnabled(true); await settleSpeech();
  assert.ok(h.preloads[0].texts.includes('About to play Second.'));
  for (const text of contentModule.preloadTexts(null)) h.cache(text);
  h.next(); assert.equal(h.pauses, 0);
  h.cache('About to play Second.'); h.next('First');
  if (h.clips.length) h.clips.at(-1).onend();
  h.next(); assert.equal(h.pauses, 2);
  h.dj.close();
});

test('Auto avoids stock character voices when a narration voice is available', () => {
  const voices = [
    { name: 'Albert', voiceURI: 'com.apple.speech.synthesis.voice.Albert', lang: 'en-US', localService: true, default: true },
    { name: 'Samantha', voiceURI: 'com.apple.voice.compact.en-US.Samantha', lang: 'en-US', localService: true },
  ];
  const h = harness([], voices);
  h.dj.preview();
  assert.equal(h.spoken[0].voice, voices[1]);
});

test('Random avoids character voices and duplicate quality variants of one speaker', () => {
  const voices = [
    { name: 'Albert', voiceURI: 'com.apple.speech.synthesis.voice.Albert', lang: 'en-US', localService: true },
    { name: 'Samantha', voiceURI: 'com.apple.voice.compact.en-US.Samantha', lang: 'en-US', localService: true },
    { name: 'Samantha (Enhanced)', voiceURI: 'com.apple.voice.enhanced.en-US.Samantha', lang: 'en-US', localService: true },
    { name: 'Daniel', voiceURI: 'com.apple.voice.compact.en-GB.Daniel', lang: 'en-GB', localService: true },
  ];
  const h = harness([], voices, djModule.RANDOM_VOICE);
  h.dj.preview();
  assert.equal(h.spoken[0].voice, voices[2]);
  h.start(); h.end();
  h.dj.preview();
  assert.equal(h.spoken[1].voice, voices[3]);
});

test('Auto prefers labelled quality upgrades while manual choices retain every local variant', () => {
  const voices = [
    { name: 'Samantha', voiceURI: 'com.apple.voice.compact.en-US.Samantha', lang: 'en-US', localService: true, default: true },
    { name: 'Samantha (Enhanced)', voiceURI: 'com.apple.voice.enhanced.en-US.Samantha', lang: 'en-US', localService: true },
    { name: 'Samantha (Premium)', voiceURI: 'com.apple.voice.premium.en-US.Samantha', lang: 'en-US', localService: true },
    { name: 'Cloud (Premium)', voiceURI: 'cloud', lang: 'en-US', localService: false },
    { name: 'Bells', voiceURI: 'com.apple.speech.synthesis.voice.Bells', lang: 'en-US', localService: true },
  ];
  const h = harness([], voices);
  h.dj.testVoice();
  assert.equal(h.spoken[0].voice, voices[2]);
  h.start(); h.end();
  for (const item of voices.filter((voice) => voice.localService)) {
    h.dj.setVoice(item.voiceURI);
    h.dj.testVoice();
    assert.equal(h.spoken.at(-1).voice, item, `must request the exact selected voice: ${item.name}`);
    assert.equal(h.spoken.at(-1).text, h.spoken[0].text, 'comparison text stays identical');
    h.start(); h.end();
  }
  assert.equal(h.dj.status().voices.find((item) => item.id === voices[2].voiceURI).quality, 'Premium');
  assert.equal(h.dj.status().voices.find((item) => item.name === 'Bells').character, true);
  assert.equal(h.dj.status().voices.some((item) => item.id === 'cloud'), false);
  assert.equal(h.plays + h.pauses, 0);
});

test('voice comparison leaves the intro deck and automatic random voice sequence untouched', () => {
  const voices = [
    { name: 'Alpha', voiceURI: 'alpha', lang: 'en-US', localService: true },
    { name: 'Beta', voiceURI: 'beta', lang: 'en-US', localService: true },
  ];
  const h = harness([], voices, djModule.RANDOM_VOICE);
  const untouched = harness([], voices, djModule.RANDOM_VOICE);
  h.dj.testVoice();
  assert.equal(h.dj.status().testingVoice, true);
  assert.equal(h.dj.status().speakingVoice, 'Alpha');
  h.dj.testVoice(); // Stop the sample, including all pending callbacks.
  assert.equal(h.dj.status().testingVoice, false);
  assert.equal(h.clock.timers.size, 0);
  h.dj.preview(); untouched.dj.preview();
  assert.equal(h.spoken.at(-1).text, untouched.spoken[0].text);
  h.start(); h.end(); untouched.start(); untouched.end();
  h.dj.setEnabled(true); untouched.dj.setEnabled(true);
  h.next(); untouched.next();
  assert.equal(h.spoken.at(-1).voice, untouched.spoken.at(-1).voice);
  assert.equal(h.spoken.at(-1).text, untouched.spoken.at(-1).text);
});

test('speech failures report the requested voice without substituting or leaving music paused', () => {
  const voices = [
    { name: 'Alpha', voiceURI: 'alpha', lang: 'en-US', localService: true },
    { name: 'Beta', voiceURI: 'beta', lang: 'en-US', localService: true },
  ];
  const h = harness([], voices, 'beta');
  h.dj.testVoice();
  const staleError = h.spoken[0].onerror;
  staleError({ error: 'voice-unavailable' });
  assert.match(h.dj.status().speechNotice, /could not play this voice/);
  assert.equal(h.dj.status().voiceChoice, 'beta');
  assert.equal(h.spoken.length, 1);
  h.dj.testVoice();
  assert.equal(h.dj.status().speechNotice, '');
  staleError();
  assert.equal(h.dj.status().testingVoice, true);
  h.clock.tick(5000);
  assert.match(h.dj.status().speechNotice, /did not start/);
  h.dj.setEnabled(true); h.next();
  h.spoken.at(-1).onerror({ error: 'synthesis-failed' });
  assert.equal(h.song.paused, false);
  assert.equal(h.dj.status().voiceChoice, 'beta');
});

test('a voice list with only characters still permits speech and duplicate IDs are listed once', () => {
  const character = { name: 'Bells', voiceURI: 'bells', lang: 'en-US', localService: true };
  const h = harness([], [character, { ...character }], djModule.RANDOM_VOICE);
  assert.equal(h.dj.status().voices.length, 1);
  h.dj.testVoice();
  assert.equal(h.spoken[0].voice.voiceURI, 'bells');
});

test('disabled by default and enabling mid-song never interrupts playback', () => {
  const h = harness([entry('Artist intro', 'artist')]);
  h.next();
  assert.equal(h.spoken.length, 0);
  assert.equal(h.clock.timers.size, 0);
  h.dj.setEnabled(true);
  assert.equal(h.spoken.length, 0);
  assert.equal(h.observing, true);
  h.dj.setEnabled(false);
  assert.equal(h.clock.timers.size, 0);
  assert.equal(h.observing, false);
});

test('song text wins over artist fallback; end resumes exactly once', () => {
  const h = harness([entry(), entry('Artist intro', 'artist')]);
  h.dj.setEnabled(true);
  h.next();
  assertStory(h.spoken[0].text, 'About to play Second.');
  assert.equal(h.spoken[0].volume, 0.6);
  assert.equal(h.song.paused, true);
  h.clock.tick(25);
  h.start();
  h.clock.tick(1000);
  assert.equal(h.song.paused, true);
  h.end();
  assert.equal(h.plays, 1);
  h.dj.update();
  assert.equal(h.spoken.length, 1);
  h.next('Third');
  assertStory(h.spoken[1].text, 'Artist intro');
});

test('random intros cover unsaved songs and artists without changing the saved library', () => {
  const h = harness();
  const saved = h.storage.get(djModule.STORAGE_KEY);
  h.dj.setEnabled(true);
  assert.equal(h.spoken.length, 0, 'enabling still leaves the current song alone');
  h.next();
  assert.equal(h.spoken[0].text, 'First into Second, by Artist.');
  assert.equal(h.song.paused, true);
  h.start(); h.end();
  assert.equal(h.plays, 1);
  h.next('Third', { artist: 'Someone Else' });
  assert.equal(h.spoken[1].text, 'Second, by Artist, into Third, by Someone Else.');
  h.start(); h.end();
  assert.equal(h.plays, 2);
  assert.equal(h.storage.get(djModule.STORAGE_KEY), saved);
  assert.equal(h.dj.status().count, 0);
});

test('removing saved text restores random intros without recreating the entry', () => {
  const h = harness([entry()]);
  h.dj.save('song', entry(), '');
  h.dj.setEnabled(true); h.next();
  assert.equal(h.spoken[0].text, 'First into Second, by Artist.');
  assert.equal(h.dj.status().songText, '');
  assert.deepEqual(JSON.parse(h.storage.get(djModule.STORAGE_KEY)).entries, []);
});

test('remote-only voices, busy speech, paused and late tracks leave music alone with saved or random text', () => {
  for (const scenario of ['remote', 'busy', 'paused', 'late', 'muted']) {
    for (const saved of [[], [entry()]]) {
      const h = harness(saved, scenario === 'remote'
        ? [{ name: 'Remote', lang: 'en-US', localService: false }] : undefined);
      h.dj.setEnabled(true);
      if (scenario === 'busy') h.synth.speaking = true;
      h.next('Second', scenario === 'paused' ? { paused: true } : scenario === 'late'
        ? { currentTime: 3 } : scenario === 'muted' ? { muted: true } : {});
      assert.equal(h.pauses, 0, scenario);
      assert.equal(h.spoken.length, 0, scenario);
      assert.equal(h.cancels, 0, scenario);
    }
  }
});

test('cold or failing speech is canceled within 250 ms and stale callbacks cannot restart it', () => {
  const h = harness([entry()]);
  h.dj.setEnabled(true);
  h.next();
  const staleStart = h.spoken[0].onstart;
  h.clock.tick(249);
  assert.equal(h.song.paused, true);
  h.clock.tick(1);
  assert.equal(h.song.paused, false);
  assert.equal(h.cancels, 1);
  staleStart();
  assert.equal(h.plays, 1);
  h.next('First');
  h.next();
  h.spoken.at(-1).onerror();
  assert.equal(h.plays, 2);
});

test('manual transport, seek, media replacement, and new tracks relinquish pause ownership', () => {
  for (const action of ['user', 'seeking', 'replacement', 'track']) {
    const h = harness([entry()]);
    h.dj.setEnabled(true); h.next(); h.start();
    if (action === 'replacement') { h.song.element = {}; h.dj.update(); }
    else if (action === 'track') h.next('Third', { currentTime: 3 });
    else h.event(action);
    h.clock.tick(1000);
    h.dj.close();
    assert.equal(h.cancels, 1, action);
    assert.equal(h.plays, 0, action);
  }
});

test('a new song gets its own random intro without inheriting the previous pause', () => {
  const h = harness([entry()]);
  h.dj.setEnabled(true); h.next(); h.start();
  const staleEnd = h.spoken[0].onend;
  h.next('Third');
  assert.equal(h.cancels, 1);
  assert.equal(h.plays, 0, 'canceling the old intro cannot resume the new song');
  assert.equal(h.song.paused, true, 'the new intro owns its own pause');
  assert.equal(h.spoken[1].text, 'Second into Third, by Artist.');
  staleEnd();
  assert.equal(h.plays, 0);
  assert.equal(h.song.paused, true);
  h.start(); h.end();
  assert.equal(h.plays, 1);
});

test('close and disable stop narration, release owned pause and remove all work', () => {
  for (const action of ['close', 'disable']) {
    const h = harness([entry()]);
    h.dj.setEnabled(true); h.next(); h.start();
    if (action === 'close') h.dj.close(); else h.dj.setEnabled(false);
    assert.equal(h.song.paused, false);
    assert.equal(h.observing, false);
    assert.equal(h.clock.timers.size, 0);
    h.dj.close();
    assert.equal(h.listeners.size, 0);
    assert.equal(h.plays, 1);
  }
});

test('polling accelerates near the predicted end; media events bypass the 500 ms wait', () => {
  const h = harness([entry()]);
  h.dj.setEnabled(true);
  assert.equal([...h.clock.timers.values()][0].due, 500);
  h.song.currentTime = 178.6;
  h.dj.update();
  assert.equal([...h.clock.timers.values()][0].due, 50);
  Object.assign(h.song, { title: 'Second', mediaSource: 'second', currentTime: 0.01 });
  h.event('playing');
  assert.equal(h.spoken.length, 1);
});

test('early metadata waits for the media reset; enabling never replays a saved intro', () => {
  const h = harness([entry()]);
  h.dj.setEnabled(true);
  h.next('Second', { currentTime: 179.8 });
  assert.equal(h.spoken.length, 0);
  h.song.currentTime = 0.1;
  h.clock.tick(50);
  assert.equal(h.spoken.length, 1);
  h.dj.setEnabled(false); h.dj.setEnabled(true);
  assert.equal(h.spoken.length, 1);
});

test('normalizes keys, saves only text, preserves other-tab changes and refuses corrupt data', () => {
  const h = harness();
  assert.equal(djModule.keyFor('song', { title: ' SECOND ', artist: 'Artist' }), djModule.keyFor('song', entry()));
  h.dj.save('song', entry(), 'Hello');
  const other = entry('Different artist', 'artist'); other.artist = 'Other';
  h.storage.set(djModule.STORAGE_KEY, JSON.stringify({ version: 1, entries: [entry('Hello'), other] }));
  h.dj.save('song', entry(), 'Edited');
  assert.equal(JSON.parse(h.storage.get(djModule.STORAGE_KEY)).entries.length, 2);
  h.dj.save('song', entry(), '');
  assert.equal(JSON.parse(h.storage.get(djModule.STORAGE_KEY)).entries.length, 1);
  h.storage.set(djModule.STORAGE_KEY, '{broken');
  assert.throws(() => h.dj.save('song', entry(), 'Do not overwrite'));
  assert.equal(h.storage.get(djModule.STORAGE_KEY), '{broken');
  h.listeners.get('storage')({ key: djModule.STORAGE_KEY });
  assert.equal(h.dj.status().canEdit, false);
});

test('voices arriving later are used locally; stalled speech has a completion watchdog', () => {
  const voices = [];
  const h = harness([entry()], voices);
  h.dj.setEnabled(true);
  voices.push({ name: 'Installed', lang: 'en-US', localService: true });
  h.listeners.get('voiceschanged')();
  h.next(); h.start();
  assert.equal(h.spoken[0].voice.name, 'Installed');
  h.clock.tick(45000);
  assert.equal(h.song.paused, false);
});

test('muting stops the intro and resumes the owned media in its muted state', () => {
  const h = harness([entry()]);
  h.dj.setEnabled(true); h.next(); h.start();
  h.song.muted = true;
  h.event('volumechange');
  assert.equal(h.cancels, 1);
  assert.equal(h.song.paused, false);
  assert.equal(h.song.muted, true);
});

test('storage write failure preserves the saved entry and the active in-memory library', () => {
  const h = harness([entry('Original')]);
  h.host.localStorage.setItem = () => { throw new Error('Quota'); };
  assert.throws(() => h.dj.save('song', entry(), 'Replacement'));
  h.dj.setEnabled(true); h.next();
  assertStory(h.spoken[0].text, 'Original');
});


test('blocked voice enumeration and rejected utterances cannot disrupt the player', () => {
  const h = harness([entry()]);
  h.synth.getVoices = () => { throw new Error('Blocked'); };
  assert.doesNotThrow(() => h.listeners.get('voiceschanged')());
  assert.equal(h.dj.status().voice, '');
  h.dj.setEnabled(true); h.next();
  assert.equal(h.pauses, 0);
  h.synth.getVoices = () => [{ name: 'Local', lang: 'en', localService: true }];
  h.listeners.get('voiceschanged')();
  h.pip.SpeechSynthesisUtterance = class { constructor() { throw new Error('Blocked'); } };
  h.next('First');
  assert.doesNotThrow(() => h.next());
  assert.equal(h.pauses, 0);
});

test('voice choices use stable local IDs, persist, and apply only to the next intro', () => {
  const voices = [
    { name: 'Same name', voiceURI: 'local-us', lang: 'en-US', localService: true },
    { name: 'Same name', voiceURI: 'local-uk', lang: 'en-GB', localService: true },
    { name: 'Cloud', voiceURI: 'remote', lang: 'en-US', localService: false },
  ];
  const h = harness([], voices, 'local-uk');
  assert.deepEqual(h.dj.status().voices.map((item) => item.id), ['local-uk', 'local-us']);
  assert.equal(h.dj.status().voiceChoice, 'local-uk');
  assert.throws(() => h.dj.setVoice('remote'));
  assert.equal(h.storage.get(djModule.VOICE_STORAGE_KEY), 'local-uk');
  h.dj.setEnabled(true); h.next();
  assert.equal(h.spoken[0].voice, voices[1]);
  h.dj.setVoice('local-us');
  assert.equal(h.spoken[0].voice, voices[1], 'changing the choice must not alter active speech');
  assert.equal(h.storage.get(djModule.VOICE_STORAGE_KEY), 'local-us');
  h.start(); h.end();
  h.next('Third');
  assert.equal(h.spoken[1].voice, voices[0]);
  h.start(); h.end();
  h.dj.setVoice('');
  assert.equal(h.dj.status().voiceChoice, '');
  assert.equal(h.storage.get(djModule.VOICE_STORAGE_KEY), '');
});

test('unavailable saved voices fall back locally and return when installed voices arrive', () => {
  const voices = [{ name: 'Original', voiceURI: 'original', lang: 'en-US', localService: true }];
  const h = harness([], voices, 'later');
  assert.equal(h.dj.status().voiceFallback, true);
  assert.equal(h.dj.status().voiceChoice, '');
  assert.equal(h.dj.status().voice, 'Original');
  h.dj.setEnabled(true); h.next(); h.start(); h.end();
  voices.push({ name: 'Later', voiceURI: 'later', lang: 'en-US', localService: true });
  h.listeners.get('voiceschanged')();
  assert.equal(h.dj.status().voiceChoice, 'later');
  assert.equal(h.dj.status().voiceFallback, false);
  h.next('Third');
  assert.equal(h.spoken[1].voice, voices[1]);
  h.start(); h.end();
  voices.pop();
  h.listeners.get('voiceschanged')();
  assert.equal(h.dj.status().voice, 'Original');
  assert.equal(h.storage.get(djModule.VOICE_STORAGE_KEY), 'later', 'temporary absence must preserve the preference');
});

test('voice changes from another tab are applied and failed writes keep the current choice', () => {
  const voices = [
    { name: 'Original', voiceURI: 'original', lang: 'en-US', localService: true },
    { name: 'Other', voiceURI: 'other', lang: 'en-US', localService: true },
  ];
  const h = harness([], voices);
  h.storage.set(djModule.VOICE_STORAGE_KEY, 'other');
  h.listeners.get('storage')({ key: djModule.VOICE_STORAGE_KEY });
  assert.equal(h.dj.status().voiceChoice, 'other');
  h.host.localStorage.setItem = () => { throw new Error('Quota'); };
  assert.throws(() => h.dj.setVoice('original'));
  assert.equal(h.dj.status().voiceChoice, 'other');
  h.dj.setEnabled(true); h.next();
  assert.equal(h.spoken[0].voice, voices[1]);
});

test('preview uses the selected local voice with DJ off and leaves playback untouched', () => {
  const voices = [
    { name: 'Original', voiceURI: 'original', lang: 'en-US', localService: true },
    { name: 'Selected', voiceURI: 'selected', lang: 'en-GB', localService: true },
  ];
  for (const state of [{ paused: false }, { paused: true }, { element: null, paused: true }]) {
    const h = harness([], voices, 'selected');
    Object.assign(h.song, state);
    const stored = [...h.storage];
    assert.equal(h.dj.status().canPreview, true);
    h.dj.preview();
    assert.equal(h.spoken[0].voice, voices[1]);
    assert.equal(h.spoken[0].lang, 'en-GB');
    assert.equal(h.spoken[0].text, 'Coming up: First, by Artist.');
    assert.equal(h.dj.status().previewing, true);
    h.start(); h.end();
    assert.equal(h.dj.status().previewing, false);
    assert.equal(h.song.currentTime, 100);
    assert.equal(h.song.paused, state.paused);
    assert.equal(h.pauses, 0);
    assert.equal(h.plays, 0);
    assert.equal(h.observing, false);
    assert.equal(h.clock.timers.size, 0);
    assert.deepEqual([...h.storage], stored);
    h.dj.close();
  }
});

test('preview toggles to Stop and stale completions cannot stop a later sample', () => {
  const h = harness();
  h.dj.preview();
  const staleEnd = h.spoken[0].onend;
  h.dj.preview();
  assert.equal(h.cancels, 1);
  assert.equal(h.dj.status().previewing, false);
  h.dj.preview();
  staleEnd();
  assert.equal(h.dj.status().previewing, true);
  assert.equal(h.spoken.length, 2);
  h.start(); h.end();
  assert.equal(h.dj.status().previewing, false);
  assert.equal(h.cancels, 1);
});

test('voice changes, disable, transport, and close cancel previews without touching music', () => {
  for (const action of ['voice', 'storage', 'disable', 'transport', 'close']) {
    const h = harness();
    h.dj.setEnabled(true);
    h.dj.preview(); h.start();
    if (action === 'voice') h.dj.setVoice('');
    else if (action === 'storage') h.listeners.get('storage')({ key: djModule.VOICE_STORAGE_KEY });
    else if (action === 'disable') h.dj.setEnabled(false);
    else if (action === 'transport') h.dj.interrupt();
    else h.dj.close();
    assert.equal(h.dj.status().previewing, false, action);
    assert.equal(h.cancels, 1, action);
    assert.equal(h.pauses, 0, action);
    assert.equal(h.plays, 0, action);
    h.dj.close();
    assert.equal(h.clock.timers.size, 0, action);
    assert.equal(h.listeners.size, 0, action);
    const spoken = h.spoken.length;
    h.dj.preview();
    assert.equal(h.spoken.length, spoken, 'closed PiP cannot preview');
  }
});

test('previews skip unavailable or occupied speech and recover from errors, cold starts, and missing completion', () => {
  for (const scenario of ['remote', 'busy', 'missing', 'throw', 'error', 'cold', 'watchdog']) {
    const h = harness([], scenario === 'remote'
      ? [{ name: 'Cloud', lang: 'en-US', localService: false }] : undefined);
    if (scenario === 'busy') h.synth.speaking = true;
    if (scenario === 'missing') h.pip.SpeechSynthesisUtterance = undefined;
    if (scenario === 'throw') h.synth.speak = () => { throw new Error('Blocked'); };
    h.dj.preview();
    if (['remote', 'busy', 'missing'].includes(scenario)) {
      assert.equal(h.spoken.length, 0, scenario);
      assert.equal(h.cancels, 0, scenario);
    } else if (scenario === 'error') {
      h.synth.pending = false;
      h.spoken[0].onerror();
    } else if (scenario === 'cold') {
      h.clock.tick(4999);
      assert.equal(h.dj.status().previewing, true, 'an explicit preview allows a cold voice time to start');
      h.clock.tick(1);
      assert.equal(h.cancels, 1);
    } else if (scenario === 'watchdog') {
      h.start(); h.clock.tick(45000);
      assert.equal(h.cancels, 1);
    }
    assert.equal(h.dj.status().previewing, false, scenario);
    assert.equal(h.clock.timers.size, 0, scenario);
    assert.equal(h.pauses, 0, scenario);
    assert.equal(h.plays, 0, scenario);
    h.dj.close();
  }
});

test('previews and automatic intros cannot overlap or take over each other', () => {
  const h = harness();
  h.dj.setEnabled(true); h.next(); h.start();
  assert.equal(h.dj.status().canPreview, false);
  h.dj.preview();
  assert.equal(h.spoken.length, 1);
  assert.equal(h.cancels, 0);
  h.end();
  assert.equal(h.dj.status().canPreview, true);
  h.dj.preview();
  h.next('Third');
  assert.equal(h.spoken.length, 2, 'a track arriving during a preview must not queue another utterance');
  assert.equal(h.pauses, 1);
  h.start(); h.end();
  h.next('Fourth');
  assert.equal(h.spoken.length, 3, 'future automatic intros remain enabled');
  assert.equal(h.pauses, 2);
  h.dj.close();
});

test('random mode persists and selects a different local language-matched voice once per song', () => {
  const voices = [
    { name: 'French', voiceURI: 'fr', lang: 'fr-FR', localService: true },
    { name: 'Cloud', voiceURI: 'cloud', lang: 'en-US', localService: false },
    { name: 'Alpha', voiceURI: 'alpha', lang: 'en-US', localService: true },
    { name: 'Beta', voiceURI: 'beta', lang: 'en-GB', localService: true },
  ];
  const h = harness([entry('Saved artist intro', 'artist')], voices);
  let draws = 0;
  h.host.Math.random = () => { draws++; return 0; };
  h.dj.setVoice(djModule.RANDOM_VOICE);
  h.dj.setEnabled(true);
  assert.equal(h.storage.get(djModule.VOICE_STORAGE_KEY), djModule.RANDOM_VOICE);
  assert.equal(h.dj.status().voiceChoice, djModule.RANDOM_VOICE);
  assert.equal(h.dj.status().voiceFallback, false);
  assert.equal(h.spoken.length, 0, 'choosing Random or enabling DJ leaves the current song alone');
  assert.equal(draws, 0);
  for (const [index, expected] of ['alpha', 'beta', 'alpha'].entries()) {
    h.next(`Song ${index}`);
    assert.equal(h.spoken[index].voice.voiceURI, expected);
    assertStory(h.spoken[index].text, 'Saved artist intro');
    h.dj.update(); h.dj.status();
    h.listeners.get('voiceschanged')();
    assert.equal(draws, index + 1, 'refreshing and enumerating must not draw another voice');
    assert.equal(h.spoken[index].voice.voiceURI, expected);
    h.start(); h.end();
    assert.equal(h.plays, index + 1);
  }
  h.dj.close();
});

test('random mode restores from storage and adapts to reordered or removed voices by stable ID', () => {
  const voices = [
    { name: 'Same', voiceURI: 'alpha', lang: 'en-US', localService: true },
    { name: 'Same', voiceURI: 'beta', lang: 'en-US', localService: true },
  ];
  const h = harness([], voices, djModule.RANDOM_VOICE);
  assert.equal(h.dj.status().voiceChoice, djModule.RANDOM_VOICE);
  h.dj.setEnabled(true); h.next(); h.start(); h.end();
  const firstId = h.spoken[0].voice.voiceURI;
  voices.reverse();
  voices[0] = { ...voices[0] };
  h.listeners.get('voiceschanged')();
  h.next('Third');
  assert.notEqual(h.spoken[1].voice.voiceURI, firstId);
  h.start(); h.end();
  voices.splice(0, voices.length, { ...voices.find((item) => item.voiceURI === firstId) });
  h.listeners.get('voiceschanged')();
  h.next('Fourth');
  assert.equal(h.spoken[2].voice.voiceURI, firstId);
  h.start(); h.end();
  h.next('Fifth');
  assert.equal(h.spoken[3].voice.voiceURI, firstId, 'one eligible voice is allowed to repeat');
  h.dj.close();
});

test('random mode falls back to other local languages and skips safely when no local voice exists', () => {
  const voices = [
    { name: 'French', voiceURI: 'fr', lang: 'fr-FR', localService: true },
    { name: 'German', voiceURI: 'de', lang: 'de-DE', localService: true },
    { name: 'Cloud', voiceURI: 'cloud', lang: 'en-US', localService: false },
  ];
  const h = harness([], voices, djModule.RANDOM_VOICE);
  h.dj.setEnabled(true); h.next(); h.start(); h.end();
  h.next('Third');
  assert.notEqual(h.spoken[0].voice.voiceURI, h.spoken[1].voice.voiceURI);
  assert.ok(h.spoken.every((utterance) => utterance.voice.localService === true));
  h.start(); h.end();
  voices.splice(0, voices.length);
  h.listeners.get('voiceschanged')();
  h.next('Fourth');
  assert.equal(h.spoken.length, 2);
  assert.equal(h.pauses, 2, 'no local voice must never hold playback');
  assert.equal(h.dj.status().voiceChoice, djModule.RANDOM_VOICE);
  assert.equal(h.dj.status().canPreview, false);
  assert.equal(h.dj.status().voiceFallback, false);
  h.dj.close();
});

test('random previews vary independently and do not advance the song voice sequence', () => {
  const voices = [
    { name: 'Alpha', voiceURI: 'alpha', lang: 'en-US', localService: true },
    { name: 'Beta', voiceURI: 'beta', lang: 'en-US', localService: true },
  ];
  const h = harness([], voices, djModule.RANDOM_VOICE);
  h.dj.setEnabled(true); h.next(); h.start(); h.end();
  assert.equal(h.spoken[0].voice.voiceURI, 'alpha');
  h.dj.preview(); h.start(); h.end();
  h.dj.preview(); h.start(); h.end();
  assert.equal(h.spoken[1].voice.voiceURI, 'beta');
  assert.equal(h.spoken[2].voice.voiceURI, 'alpha');
  h.next('Third');
  assert.equal(h.spoken[3].voice.voiceURI, 'beta', 'the last song, not the last preview, defines the excluded voice');
  h.start(); h.end();
  h.dj.setEnabled(false);
  h.dj.preview();
  assert.equal(h.dj.status().previewing, true, 'random previews also work with DJ disabled');
  h.dj.close();
});

test('automatic DJ links name both actual tracks instead of randomly choosing an outgoing-only line', () => {
  const h = harness();
  h.dj.setEnabled(true);
  h.host.Math.random = () => (fixtureEntries.findIndex((entry) => entry.category === 'back') + 0.1) / fixtureEntries.length;
  h.next();
  assert.equal(h.spoken[0].text, 'First into Second, by Artist.');
  h.start(); h.end();
  h.host.Math.random = () => 0.6;
  h.next('Third', { artist: 'New Artist' });
  assert.ok(h.spoken[1].text.includes('Second') && h.spoken[1].text.includes('Third'));
  assert.ok(h.spoken[1].text.includes('Artist') && h.spoken[1].text.includes('New Artist'));
  h.start(); h.end();
  h.host.Math.random = () => 0;
  h.next('Fourth');
  assert.equal(h.spoken[2].text, 'Third into Fourth, by New Artist.');
  h.dj.close();
});

test('history follows observed tracks with DJ off and ignores incomplete metadata', () => {
  const h = harness();
  h.next('Second', { artist: '' });
  h.dj.setEnabled(true);
  h.host.Math.random = () => (fixtureEntries.findIndex((entry) => entry.category === 'back') + 0.1) / fixtureEntries.length;
  h.next('Second', { artist: 'Other Artist' });
  assert.equal(h.spoken[0].text, 'First, by Artist, into Second, by Other Artist.');
  h.start(); h.end(); h.dj.setEnabled(false);
  h.next('Third');
  h.dj.preview();
  assert.equal(h.spoken[1].text, 'That was Second, by Other Artist. Stay with me.');
  assert.equal(h.pauses, 1, 'preview must not pause the newly observed track');
  h.dj.close();
});

test('preview keeps its own pool and uses plain continuity copy when metadata is unavailable', () => {
  const h = harness();
  h.dj.preview(); h.start(); h.end();
  h.dj.preview(); h.start(); h.end();
  assert.equal(h.spoken[0].text, 'Coming up: First, by Artist.');
  assert.equal(h.spoken[1].text, 'Next up, Artist. This is First.');
  h.dj.setEnabled(true); h.next();
  assert.equal(h.spoken[2].text, 'First into Second, by Artist.');
  h.start(); h.end(); h.dj.setEnabled(false);
  Object.assign(h.song, { title: 'Plex Music', artist: '', element: null, paused: true });
  h.dj.preview();
  assert.equal(h.spoken[3].text, contentModule.entries.find((entry) => entry.category === 'continuity').text);
  h.start(); h.end();
  assert.equal(h.pauses, 1);
  assert.equal(h.plays, 1);
  assert.equal(h.song.paused, true);
  h.dj.close();
});

const wallTime = (hour, minute = 0, second = 0) => new Date(2026, 10, 10, hour, minute, second);
const savedArtist = () => [entry('A saved artist introduction.', 'artist')];

test('a successful time check leads into the DJ clip and is heard at most once for that boundary', () => {
  const h = harness(savedArtist(), undefined, '', { now: wallTime(16, 30) });
  h.dj.setEnabled(true); h.next();
  assert.ok(h.spoken[0].text.startsWith(`It's half past four. ${contentModule.timeEndings.evening[0]}`));
  assert.ok(h.spoken[0].text.endsWith('A saved artist introduction.'));
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false, 'preparing a clip does not consume the opportunity');
  h.start(); h.end();
  assert.equal(h.storage.get(djModule.TIME_STORAGE_KEY), String(wallTime(16, 30).getTime()));
  h.setTime(wallTime(16, 32)); h.next('Third');
  assertStory(h.spoken[1].text, 'A saved artist introduction.');
  h.start(); h.end();
  h.setTime(wallTime(17)); h.next('Fourth');
  assert.match(h.spoken[2].text, /^It's five o'clock/);
  h.start(); h.end();
  assert.equal(h.plays, 3);
  h.dj.close();
});

test('the first spoken clip gets one 50 percent decision and a loss is not retried in the same window', () => {
  for (const [chance, included] of [[0.4999, true], [0.5, false]]) {
    const h = harness(savedArtist(), undefined, '', { now: wallTime(16, 30) });
    let draws = 0;
    h.host.Math.random = () => { draws++; return chance; };
    h.dj.setEnabled(true); h.next();
    assert.equal(h.spoken[0].text.startsWith("It's half past four"), included);
    h.start(); h.end();
    const firstDraws = draws;
    for (const title of ['Third', 'Fourth', 'Fifth']) {
      h.next(title); h.start(); h.end();
      assertStory(h.spoken.at(-1).text, 'A saved artist introduction.');
    }
    assert.equal(draws, firstDraws, 'rapid track changes must not reroll a declined half-hour check');
    assert.equal(firstDraws, included ? 2 : 1);
    assert.equal(h.storage.get(djModule.TIME_STORAGE_KEY), String(wallTime(16, 30).getTime()));
    h.dj.close();
  }
});

test('half-hour decisions survive reopening, cover the whole window, and do not repeat after a backward clock change', () => {
  for (const chance of [0, 0.75]) {
    const h = harness(savedArtist(), undefined, '', { now: wallTime(16, 27) });
    h.host.Math.random = () => chance;
    h.dj.setEnabled(true); h.next(); h.start(); h.end(); h.dj.close();
    const reopened = harness([], undefined, '', { storage: h.storage, now: wallTime(16, 33) });
    reopened.dj.setEnabled(true); reopened.next();
    assertStory(reopened.spoken[0].text, 'A saved artist introduction.');
    reopened.start(); reopened.end();
    reopened.setTime(wallTime(16, 59)); reopened.next('Third');
    assert.match(reopened.spoken[1].text, /^We're coming up to five o'clock/);
    reopened.start(); reopened.end();
    reopened.setTime(wallTime(16, 30)); reopened.next('Fourth');
    assertStory(reopened.spoken[2].text, 'A saved artist introduction.');
    reopened.dj.close();
  }
});

test('time is considered only for a playing clip near a half hour, not by a timer or mid-song enable', () => {
  const h = harness(savedArtist());
  h.host.Math.random = () => { throw new Error('No clock draw expected outside the window'); };
  h.dj.setEnabled(true); h.next(); h.start(); h.end();
  assertStory(h.spoken[0].text, 'A saved artist introduction.');
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  h.dj.setEnabled(false); h.setTime(wallTime(16, 30)); h.next('Third');
  h.dj.setEnabled(true);
  assert.equal(h.spoken.length, 1, 'enabling at the boundary does not interrupt the current song');
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  h.host.Math.random = () => 0;
  h.next('Fourth'); h.clock.tick(250);
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false, 'a cold canceled clip has not played');
  h.next('Fifth'); h.start();
  assert.equal(h.storage.get(djModule.TIME_STORAGE_KEY), String(wallTime(16, 30).getTime()));
  h.dj.close();
});

test('preview can audition a clock link without consuming the automatic half-hour decision or changing music', () => {
  const h = harness([], undefined, '', { now: wallTime(16, 30) });
  h.song.paused = true;
  h.dj.preview();
  assert.match(h.spoken[0].text, /^It's half past four/);
  h.start(); h.end();
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  assert.equal(h.song.paused, true);
  assert.equal(h.pauses, 0);
  assert.equal(h.plays, 0);
  h.dj.setEnabled(true); h.next();
  assert.match(h.spoken[1].text, /^It's half past four/);
  h.start(); h.end();
  assert.equal(h.storage.get(djModule.TIME_STORAGE_KEY), String(wallTime(16, 30).getTime()));
  h.dj.close();
});

test('a time-state write failure leaves playback intact and keeps the in-session limit', () => {
  const h = harness(savedArtist(), undefined, '', { now: wallTime(16, 30) });
  h.host.localStorage.setItem = () => { throw new Error('Unavailable'); };
  h.dj.setEnabled(true); h.next();
  assert.doesNotThrow(() => h.start());
  h.end();
  h.next('Third');
  assertStory(h.spoken[1].text, 'A saved artist introduction.');
  h.start(); h.end();
  assert.equal(h.plays, 2);
  h.dj.close();
});

test('custom artist scripts keep their authored ending and built-in links are one utterance', () => {
  const h = harness(savedArtist());
  h.dj.setEnabled(true); h.next(); h.start(); h.end(); h.clock.tick(3000);
  assert.equal(h.spoken.length, 1);
  assertStory(h.spoken[0].text, 'A saved artist introduction.');
  assert.equal(h.plays, 1);
  h.dj.close();
});

test('every eligible song preserves automatic intros and few waits for the third change after an actual start', () => {
  for (const frequency of ['every', 'few']) {
    const h = harness(savedArtist(), undefined, '', { now: wallTime(14, 10) });
    h.dj.setListeningPreferences({ djFrequency: frequency });
    h.dj.setEnabled(true);
    for (let index = 0; index < 7; index++) {
      const before = h.spoken.length;
      h.next(`Song ${index}`);
      const eligible = frequency === 'every' || index % 3 === 0;
      assert.equal(h.spoken.length, before + Number(eligible), `${frequency}: song ${index}`);
      if (eligible) { h.start(); h.start(); h.end(); } // Duplicate starts must not move the anchor.
      h.dj.update(); h.event('loadedmetadata');
    }
    assert.equal(h.pauses, frequency === 'every' ? 7 : 3);
    h.dj.close();
  }
});

test('frequency skips cannot draw voices, scripts or clock decisions, pause, or retry the same song', () => {
  const voices = ['Alpha', 'Beta'].map((name) => ({ name, voiceURI: name, lang: 'en', localService: true }));
  const h = harness(savedArtist(), voices, djModule.RANDOM_VOICE);
  h.dj.setListeningPreferences({ djFrequency: 'few' }); h.dj.setEnabled(true);
  h.next(); h.start(); h.end();
  h.setTime(wallTime(16, 30));
  h.host.Math.random = () => { throw new Error('A frequency skip must not draw'); };
  h.next('Third'); h.dj.update(); h.event('playing');
  h.next('', { artist: '' }); h.next('Third', { artist: 'Artist' }); // Missing metadata is not another song.
  h.next('Fourth');
  assert.equal(h.spoken.length, 1); assert.equal(h.pauses, 1);
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  h.host.Math.random = () => 0;
  h.next('Fifth');
  assert.equal(h.spoken.length, 2);
  assert.equal(h.spoken[1].voice.voiceURI, 'Beta');
  h.start(); h.end();
  assert.ok(h.storage.has(djModule.TIME_STORAGE_KEY));
  h.dj.close();
});

test('few leaves the next boundary eligible after cold, blocked, failed, canceled or late audio', async () => {
  for (const failure of ['cold', 'blocked', 'failed', 'canceled', 'late']) {
    const h = builtInHarness('', savedArtist());
    h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false });
    h.dj.setEnabled(true); await settleSpeech(); h.completePreload();
    h.next('Started'); h.clips.at(-1).onend();
    h.next('Gap 1'); h.next('Gap 2');
    h.dj.save('artist', h.song, 'The next authored intro.');
    let staleStart;
    if (failure !== 'cold') {
      const clip = h.cache('The next authored intro.', 'kokoro:af_heart', failure !== 'blocked');
      if (failure === 'failed') clip.play = () => { throw new Error('Device failed'); };
      if (failure === 'canceled') clip.play = ({ onstart }) => { staleStart = onstart; return () => {}; };
    }
    h.next('Missed', { currentTime: failure === 'late' ? 0.2 : 0.05 });
    h.dj.interrupt(); staleStart?.(); h.song.paused = false;
    h.cache('The next authored intro.');
    h.next('Next chance');
    assert.equal(h.clips.at(-1).text, 'The next authored intro.', failure);
    h.clips.at(-1).onend();
    const count = h.clips.length;
    h.next('Next gap 1'); h.next('Next gap 2');
    assert.equal(h.clips.length, count, failure);
    h.next('Third boundary');
    assert.equal(h.clips.length, count + 1, failure);
    assert.equal(h.requests.length, 0, 'automatic misses must never prepare foreground audio');
    h.dj.close();
  }
});

test('authored-only includes saved songs and artists and both precise bundled catalogues, excluding generic links', async () => {
  const h = builtInHarness();
  h.dj.setListeningPreferences({ djFrequency: 'authored', djTimeChecks: false });
  h.dj.setEnabled(true); await settleSpeech(); h.completePreload();
  h.next('Unmatched');
  assert.equal(h.pauses, 0); assert.equal(h.clips.length, 0);
  for (const catalogue of contentModule.songCatalogues) {
    const title = catalogue.songs[0].title;
    const artist = catalogue.artists[0];
    h.cache(catalogue.songs[0].texts[0]);
    h.next(title, { artist });
    assert.equal(h.clips.at(-1).text, catalogue.songs[0].texts[0]); h.clips.at(-1).onend();
    const count = h.clips.length;
    h.next(`${title} (Live)`, { artist });
    assert.equal(h.clips.length, count, 'live suffix must not broaden authored matching');
    h.dj.save('artist', h.song, 'Saved artist override.'); h.cache('Saved artist override.');
    h.next('Custom artist track');
    assert.equal(h.clips.at(-1).text, 'Saved artist override.'); h.clips.at(-1).onend();
    h.dj.save('song', { title, artist }, 'Saved song override.'); h.cache('Saved song override.');
    h.next(title);
    assert.equal(h.clips.at(-1).text, 'Saved song override.'); h.clips.at(-1).onend();
    h.next('Different song');
    assert.equal(h.clips.at(-1).text, 'Saved artist override.'); h.clips.at(-1).onend();
  }
  h.dj.close();
});

test('authored-only cold overrides never fall through to artist, curated or generic audio', async () => {
  const song = { title: album.songs[0].title, artist: albumArtist };
  const h = builtInHarness('', [{ ...song, kind: 'artist', text: 'Ready artist.' },
    { ...song, kind: 'song', text: 'Cold song.' }]);
  h.dj.setListeningPreferences({ djFrequency: 'authored', djTimeChecks: false });
  h.dj.setEnabled(true); await settleSpeech();
  h.cache('Ready artist.'); h.cache(bitsFor(song.title)[0]);
  for (const text of contentModule.preloadTexts(null)) h.cache(text);
  h.next(song.title, { artist: song.artist }); assert.equal(h.pauses, 0);
  h.dj.save('song', song, '');
  h.next('Other'); h.clips.at(-1).onend();
  h.next(song.title); assert.equal(h.clips.at(-1).text, 'Ready artist.'); h.clips.at(-1).onend();
  h.dj.close();
});

test('authored-only gating does not draw a system voice, script or clock chance', () => {
  const voices = [{ name: 'Local', lang: 'en', voiceURI: 'local', localService: true }];
  const h = harness([], voices, djModule.RANDOM_VOICE, { now: wallTime(16, 30) });
  h.dj.setListeningPreferences({ djFrequency: 'authored' }); h.dj.setEnabled(true);
  h.host.Math.random = () => { throw new Error('Unmatched songs must not draw'); };
  h.next();
  assert.equal(h.spoken.length, 0); assert.equal(h.pauses, 0);
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  h.dj.close();
});

test('pending random built-in speakers survive frequency skips and cold misses until a valid start', async () => {
  const h = builtInHarness('kokoro:random', savedArtist());
  h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false });
  h.dj.setEnabled(true); await settleSpeech(); h.completePreload();
  h.next('Heard'); assert.equal(h.clips.at(-1).voice, 'kokoro:af_heart'); h.clips.at(-1).onend();
  await settleSpeech();
  const pending = h.preloads.at(-1).voice;
  assert.equal(pending, 'kokoro:am_puck');
  h.host.Math.random = () => 0.99;
  h.next('Skip 1'); await settleSpeech(); assert.equal(h.preloads.at(-1).voice, pending);
  h.next('Skip 2'); await settleSpeech(); assert.equal(h.preloads.at(-1).voice, pending);
  h.next('Cold'); await settleSpeech(); assert.equal(h.clips.length, 1);
  assert.equal(h.preloads.at(-1).voice, pending);
  h.completePreload(); h.next('Ready');
  assert.equal(h.clips.at(-1).voice, pending); h.clips.at(-1).onend();
  h.dj.close();
});

test('previews bypass both frequency modes without advancing automatic spacing or song rotation', () => {
  for (const frequency of ['few', 'authored']) {
    const h = harness(savedArtist());
    h.dj.setListeningPreferences({ djFrequency: frequency, djTimeChecks: false });
    h.dj.setEnabled(true); h.next(); h.start(); h.end();
    h.dj.preview(); h.start(); h.end();
    assert.equal(h.pauses, 1); assert.equal(h.spoken.length, 2);
    h.next('Third');
    assert.equal(h.spoken.length, frequency === 'few' ? 2 : 3);
    if (frequency === 'authored') { h.start(); h.end(); }
    h.dj.close();
  }
});

test('time checks off makes no draw or claim, then enabling retains the chance and persisted no-reroll guard', () => {
  for (const chance of [0, 0.75]) {
    const h = harness(savedArtist(), undefined, '', { now: wallTime(16, 30) });
    h.dj.setListeningPreferences({ djTimeChecks: false }); h.dj.setEnabled(true);
    h.host.Math.random = () => { throw new Error('Disabled clock must not draw'); };
    h.next('Clock off'); assertStory(h.spoken.at(-1).text, 'A saved artist introduction.'); h.start(); h.end();
    assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
    h.dj.setListeningPreferences({ djTimeChecks: true });
    h.host.Math.random = () => chance;
    h.next('Clock on'); assert.equal(h.spoken.at(-1).text.startsWith("It's half past four"), chance < 0.5);
    h.start(); h.end(); const claimed = h.storage.get(djModule.TIME_STORAGE_KEY);
    h.dj.setListeningPreferences({ djTimeChecks: false }); h.dj.setListeningPreferences({ djTimeChecks: true });
    h.host.Math.random = () => { throw new Error('A claimed clock must not reroll'); };
    h.next('No reroll'); assertStory(h.spoken.at(-1).text, 'A saved artist introduction.'); h.start(); h.end();
    assert.equal(h.storage.get(djModule.TIME_STORAGE_KEY), claimed);
    h.dj.close();
  }
});

test('time toggle cancels an unstarted clock clip and stale callbacks cannot claim or consume spacing', () => {
  const h = harness(savedArtist(), undefined, '', { now: wallTime(16, 30) });
  h.dj.setListeningPreferences({ djFrequency: 'few' }); h.dj.setEnabled(true); h.next();
  const stale = h.spoken.at(-1).onstart;
  h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false }); stale();
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false); assert.equal(h.song.paused, false);
  h.next('Fresh start'); assert.equal(h.spoken.length, 2); assertStory(h.spoken.at(-1).text, 'A saved artist introduction.');
  h.start(); h.end();
  assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false);
  h.dj.close();
});

test('time-off warming excludes clock clips and late completion or preference changes never interrupt mid-song', async () => {
  for (const action of ['frequency', 'time', 'transport', 'disable', 'close']) {
    const h = builtInHarness('', savedArtist(), { now: wallTime(16, 30) });
    h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false }); h.dj.setEnabled(true);
    await settleSpeech();
    assert.ok(h.preloads.every((job) => job.texts.every((text) => !text.includes("It's half past four"))));
    h.next('Cold'); await settleSpeech();
    assert.equal(h.pauses, 0);
    if (action === 'frequency') h.dj.setListeningPreferences({ djFrequency: 'every', djTimeChecks: false });
    if (action === 'time') h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: true });
    if (action === 'transport') h.dj.interrupt();
    if (action === 'disable') h.dj.setEnabled(false);
    if (action === 'close') h.dj.close();
    h.completePreload(); h.song.currentTime = 2; h.clock.tick(500); h.dj.update(); await settleSpeech();
    assert.equal(h.pauses, 0, action); assert.equal(h.clips.length, 0, action);
    assert.equal(h.storage.has(djModule.TIME_STORAGE_KEY), false, action);
    h.dj.close();
  }
});

test('few skips preserve curated unheard rotation and four-song authored lookahead', async () => {
  const h = builtInHarness();
  const title = album.songs[0].title;
  h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false }); h.dj.setEnabled(true);
  for (const text of bitsFor(title)) h.cache(text);
  const heard = new Set();
  for (let index = 0; index < bitsFor(title).length; index++) {
    h.next(title, { artist: albumArtist });
    assert.equal(heard.has(h.clips.at(-1).text), false); heard.add(h.clips.at(-1).text);
    h.clips.at(-1).onend(); await settleSpeech();
    const job = h.preloads.at(-1);
    assert.ok(album.songs[1].texts.includes(job.texts[0]));
    assert.ok(album.songs[2].texts.includes(job.texts[1]));
    const before = h.clips.length;
    h.next('Gap'); h.next(title); // A frequency-skipped repeat must leave the next bit unheard.
    assert.equal(h.clips.length, before);
    h.next('Uncached gap'); // At three changes, an unready generic clip also preserves eligibility.
  }
  assert.equal(heard.size, bitsFor(title).length); h.dj.close();
});

test('queued system speech retains its random speaker across failures and cannot consume the next turn', () => {
  const voices = ['Alpha', 'Beta'].map((name) => ({ name, voiceURI: name, lang: 'en', localService: true }));
  const h = harness(savedArtist(), voices, djModule.RANDOM_VOICE);
  h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false }); h.dj.setEnabled(true);
  h.next('Cold'); const failed = h.spoken[0];
  h.clock.tick(250); h.host.Math.random = () => 0.99;
  h.next('Retry'); assert.equal(h.spoken[1].voice.voiceURI, failed.voice.voiceURI);
  h.start(); h.end(); h.next('Gap 1'); h.next('Gap 2');
  assert.equal(h.spoken.length, 2);
  h.next('Next turn'); assert.notEqual(h.spoken[2].voice.voiceURI, failed.voice.voiceURI);
  h.start(); h.end(); h.dj.close();
});

test('listening changes and disable preserve actual-start spacing while close begins a fresh session', () => {
  const h = harness(savedArtist());
  h.dj.setListeningPreferences({ djFrequency: 'every', djTimeChecks: false }); h.dj.setEnabled(true);
  h.next('Started'); h.start();
  h.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false });
  assert.equal(h.song.paused, true, 'an already-started intro may finish normally');
  h.end(); h.dj.setEnabled(false); h.dj.setEnabled(true);
  h.next('Gap 1'); h.next('Gap 2'); assert.equal(h.spoken.length, 1);
  h.next('Third change'); assert.equal(h.spoken.length, 2); h.start(); h.end();
  h.dj.close();
  const reopened = harness([], undefined, '', { storage: h.storage });
  reopened.dj.setListeningPreferences({ djFrequency: 'few', djTimeChecks: false }); reopened.dj.setEnabled(true);
  reopened.next('New session'); assert.equal(reopened.spoken.length, 1); reopened.start(); reopened.end(); reopened.dj.close();
});

test('spoken forms use the same rendered text for lookahead, ready playback and previews without renaming saved keys', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const { readCatalogue, rewriteCatalogue } = await import('../scripts/dj-editor.mjs');
  const source = fs.readFileSync(require.resolve('../pip-dj-content.js'), 'utf8');
  const draft = readCatalogue(source), catalogue = draft.songCatalogues[0], song = catalogue.songs[1];
  catalogue.spokenArtist = 'The Presidents'; song.spokenTitle = 'Feather Plucking';
  song.texts = [
    'Here is {title} by {artist}, with a little room for the guitars to get comfortable before we carry on.',
    'Time for {title}, while {artist} keep the whole thing moving with another bright and cheerful turn at the microphone.',
  ];
  const sandbox = {}; vm.runInNewContext(rewriteCatalogue(source, draft), sandbox);
  const content = sandbox.PlexLyricsPipDjContent;
  const h = builtInHarness('', [], { content });
  const artist = catalogue.artists[1];
  Object.assign(h.song, { title: 'Kitty', artist });
  h.dj.setListeningPreferences({ djTimeChecks: false }); h.dj.setEnabled(true); await settleSpeech();
  const rendered = content.renderSongText(catalogue, song, song.texts[0]);
  assert.ok(h.preloads[0].texts.includes(rendered));
  assert.equal(h.pauses, 0, 'preparation keeps music running');
  h.completePreload(); await settleSpeech(); h.next(song.title, { artist });
  assertStory(h.clips.at(-1).text, rendered);
  assert.equal(h.song.title, 'Feather Pluckn'); assert.equal(h.song.artist, artist);
  h.clips.at(-1).onend();
  h.dj.preview(); h.resolve(); await settleSpeech();
  assert.match(h.clips.at(-1).text, /Feather Plucking/); assert.doesNotMatch(h.clips.at(-1).text, /\{title\}/);
  h.clips.at(-1).onend();
  h.dj.save('song', h.song, 'Literal {title} and {artist} stay exactly as the user saved them.');
  const custom = h.dj.textFor('song', h.song); h.cache(custom);
  h.next('Unknown', { artist }); h.next(song.title, { artist });
  assert.equal(h.clips.at(-1).text, custom);
  assert.match(h.clips.at(-1).text, /\{title\}/);
  const stored = JSON.parse(h.storage.get(djModule.STORAGE_KEY));
  assert.equal(stored.entries[0].title, song.title); assert.equal(stored.entries[0].artist, artist);
  h.dj.close();
});
