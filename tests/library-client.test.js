const assert = require('node:assert/strict');
const test = require('node:test');
const FakeClock = require('./helpers/fake-clock.js');
const library = require('../video-library.js');
require('../library-client.js');

const track = { artist: 'Artist', title: 'Track', id: 'occurrence' };
const queue = { queueId: 'queue', current: track, upcoming: [] };
const youtubeId = 'MockUpload0';
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(t) {
  const host = new EventTarget();
  const clock = new FakeClock();
  let selection = queue;
  Object.assign(host, {
    PlexLyricsPipVideoLibrary: library,
    PlexLyricsPipQueue: { read: () => selection },
    setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock),
  });
  const requests = [];
  const state = [];
  const changes = [];
  const playback = { libraryChanged: options => changes.push(options) };
  let active = playback;
  host.addEventListener('plex-lyrics-library-request', event => requests.push(JSON.parse(event.detail)));
  const client = globalThis.PlexLyricsPipLibraryClient.create(host, {
    session: () => active, display: data => state.push(data),
  });
  t.after(() => client.close());
  return {
    client, state, requests, changes, clock,
    select(value) { selection = value; client.refresh(); },
    optOut() { active = null; client.refresh(); },
    changed() { host.dispatchEvent(new Event('plex-lyrics-library-changed')); },
    async reply(request, result = null) {
      const detail = JSON.stringify({ id: request.id, ok: true, result });
      host.dispatchEvent(new CustomEvent('plex-lyrics-library-response', { detail }));
      await tick();
    },
    async edit(playNow) {
      client.refresh();
      await this.reply(requests[0]);
      return client.edit({ identity: state.at(-1).identity, youtubeId, playNow });
    },
  };
}

test('Save for later survives a missing queue while the write resolves and expires on a fresh occurrence', async t => {
  const f = fixture(t);
  const saved = f.edit(false);
  await tick();
  assert.equal(f.requests[1].action, 'save');
  assert.equal(f.client.isDeferred(track, queue.queueId), true, 'suppress the link even before acknowledgement');
  f.select(null);
  await f.reply(f.requests[1], true);
  await saved;
  f.select(queue);
  assert.equal(f.client.isDeferred(track, queue.queueId), true);
  f.select({ ...queue, current: { ...track, id: 'copy' } });
  assert.equal(f.client.isDeferred(track, queue.queueId), false);
});

test('a stale Play now acknowledgement cannot start an unconfirmed or different recording', async t => {
  for (const selection of [null, { ...queue, current: { ...track, album: 'Live' } }]) {
    const f = fixture(t);
    const saved = f.edit(true);
    await tick();
    f.select(selection);
    await f.reply(f.requests[1], true);
    await saved;
    assert.deepEqual(f.changes, [{ playNow: false }]);
    f.select(queue);
    assert.equal(f.client.isDeferred(track, queue.queueId), true);
  }
});

test('an import during a metadata gap leaves the current song in Plex', async t => {
  const f = fixture(t);
  f.select(queue);
  await f.reply(f.requests[0]);
  f.select(null);
  f.changed();
  f.select(queue);
  assert.equal(f.client.isDeferred(track, queue.queueId), true);
  assert.equal(f.changes.length, 1);
});

test('superseded reads and a save finishing after opt-out cannot reopen the editor or start a player', async t => {
  const f = fixture(t);
  f.select(queue);
  const next = { ...queue, current: { ...track, id: 'second', title: 'Next' } };
  f.select(next);
  await f.reply(f.requests[1]);
  const identity = f.state.at(-1).identity;
  await f.reply(f.requests[0], { ...track, youtubeId });
  assert.equal(f.state.at(-1).track.title, 'Next');
  const saving = f.client.edit({ identity, playNow: true, youtubeId });
  f.optOut();
  await f.reply(f.requests[2], true);
  await saving;
  assert.equal(f.state.at(-1), null);
  assert.deepEqual(f.changes, []);
  assert.equal(f.client.isDeferred(next.current, next.queueId), true);
  assert.deepEqual(f.requests.map(item => item.action), ['lookup', 'lookup', 'save']);
});

test('cancelled, invalid, timed out and closed requests fail safely and leave no pending timers', async t => {
  const f = fixture(t);
  const abort = new AbortController();
  const cancelled = assert.rejects(f.client.findVideo(track, abort.signal));
  abort.abort();
  await cancelled;
  const invalid = assert.rejects(f.client.findVideo(track), /Invalid/);
  await f.reply(f.requests.at(-1), { ...track, title: 'Wrong', youtubeId });
  await invalid;
  const timed = assert.rejects(f.client.findVideo(track));
  f.clock.tick(5000);
  await timed;
  const closed = assert.rejects(f.client.findVideo(track));
  f.client.close();
  await closed;
  assert.equal(f.clock.timers.size, 0);
});
