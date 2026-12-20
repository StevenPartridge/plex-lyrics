const test = require('node:test');
const assert = require('node:assert/strict');
const queueReader = require('../plex-queue.js');

const controls = '[data-testid="playerControlsContainer"]';
const key = (id) => `queue-item--test-server--${id}`;

function fixture() {
  const ids = [9, 7, 3, 5, 2, 4].map(key);
  const queue = {
    playQueueID: '11', playQueueSelectedItemID: 7, currentIndex: 1,
    playQueueItems: ids, length: ids.length, playQueueShuffled: true, repeat: false,
  };
  const player = { isOpen: true, playQueue: queue };
  const entities = { playQueueItems: {}, metadataItems: {} };
  for (const id of [2, 3, 4, 5, 7, 9]) {
    const metadataKey = `metadata--${id}`;
    entities.playQueueItems[key(id)] = { playQueueItemID: String(id), metadataItem: metadataKey };
    entities.metadataItems[metadataKey] = { type: 'track', title: `Song ${id}`, grandparentTitle: 'Band' };
  }
  // A second occurrence of the same recording in the shuffled order.
  entities.playQueueItems[key(5)].metadataItem = 'metadata--3';
  entities.metadataItems['metadata--3'].originalTitle = 'Guest';
  const state = { ui: { audioVideoPlayer: player }, entities };
  const store = { getState: () => state };
  const provider = { memoizedProps: { store } };
  const positionProvider = { memoizedProps: { store: { getState: () => 42000 } }, return: provider };
  const anchor = { isConnected: true, __reactFiber$fixture: { return: positionProvider } };
  const metadata = { title: ' Song   7 ', artist: 'ＢＡＮＤ' };
  const host = {
    location: { origin: 'https://app.plex.tv' },
    navigator: { mediaSession: { metadata } },
    document: { querySelector: (selector) => (selector === controls ? anchor : null) },
  };
  return { host, queue, ids, player, state, entities, provider, store, metadata, anchor };
}

function forbidRead(target, name) {
  Object.defineProperty(target, name, { get() { throw new Error(`Unexpected read: ${name}`); } });
}

test('returns the current occurrence and at most three contiguous loaded occurrences in Plex order', () => {
  const f = fixture();
  // A good read must succeed without inspecting other state or obtaining a queue/UI/IO action.
  for (const name of ['click', 'focus', 'scrollIntoView']) forbidRead(f.anchor, name);
  for (const name of ['localStorage', 'fetch', 'XMLHttpRequest']) forbidRead(f.host, name);
  for (const name of ['cookie', 'querySelectorAll']) forbidRead(f.host.document, name);
  for (const name of ['subscribe', 'dispatch']) forbidRead(f.store, name);
  forbidRead(f.state, 'user');
  forbidRead(f.metadata, 'artwork');
  forbidRead(f.ids, 0);
  forbidRead(f.ids, 5);

  const snapshot = queueReader.read(f.host);
  assert.deepEqual(snapshot, {
    queueId: '11',
    atEnd: false,
    current: { id: key(7), artist: 'Band', title: 'Song 7' },
    upcoming: [
      { id: key(3), artist: 'Guest', title: 'Song 3' },
      { id: key(5), artist: 'Guest', title: 'Song 3' },
      { id: key(2), artist: 'Band', title: 'Song 2' },
    ],
  });
  f.entities.metadataItems['metadata--3'].title = 'Retitled';
  assert.equal(snapshot.upcoming[0].title, 'Song 3', 'results must be copies');
});

test('album-specific links use loaded album names and fall back to Media Session only for the confirmed selection', () => {
  const f = fixture();
  f.metadata.album = ' Current   Album ';
  f.entities.metadataItems['metadata--3'].parentTitle = ' Guest   Album ';
  const snapshot = queueReader.read(f.host);
  assert.equal(snapshot.current.album, 'Current Album');
  assert.deepEqual(snapshot.upcoming.map(entry => entry.album), ['Guest Album', 'Guest Album', undefined]);
  f.entities.metadataItems['metadata--7'].parentTitle = 'Queue Album';
  assert.equal(queueReader.read(f.host).current.album, 'Queue Album');
});

test('an empty lookahead confirms the end only at the final occurrence of a complete queue', () => {
  const f = fixture();
  delete f.entities.playQueueItems[key(3)];
  forbidRead(f.ids, 3);
  const end = () => {
    const snapshot = queueReader.read(f.host);
    assert.deepEqual(snapshot.upcoming, []);
    return snapshot.atEnd;
  };
  assert.equal(end(), false, 'unavailable successor');
  f.queue.playQueueItems = [key(9), key(7)];
  assert.equal(end(), false, 'incomplete queue');
  f.queue.length = 2;
  assert.equal(end(), true);
  f.queue.repeat = true;
  delete f.entities.playQueueItems[key(9)];
  assert.equal(end(), false, 'unavailable repeat-all successor');
});

test('resamples reordered entries, the selected occurrence, and the active queue', () => {
  const f = fixture();
  const before = queueReader.read(f.host);
  f.queue.playQueueItems = [key(9), key(7), key(2), key(3), key(5), key(4)];
  const after = queueReader.read(f.host);
  assert.equal(before.upcoming[0].id, key(3));
  assert.equal(after.upcoming[0].id, key(2));
  f.queue.currentIndex = 2;
  f.queue.playQueueSelectedItemID = '2';
  assert.equal(queueReader.read(f.host), null, 'Media Session still describes the outgoing song');
  Object.assign(f.metadata, { title: 'Song 2', artist: 'Band' });
  assert.deepEqual(queueReader.read(f.host).current, after.upcoming[0]);
  f.queue.playQueueID = '12';
  assert.equal(queueReader.read(f.host).queueId, '12');
  delete f.queue.playQueueID;
  assert.equal(queueReader.read(f.host).queueId, null);
});

test('stops at the first unavailable, unsupported, or repeated occurrence', () => {
  for (const change of [
    (f) => { delete f.ids[3]; },
    (f) => { delete f.entities.playQueueItems[key(5)]; },
    (f) => { f.entities.playQueueItems[key(5)].playQueueItemID = ''; },
    (f) => { f.entities.playQueueItems[key(5)].metadataItem = 'missing'; },
    (f) => { f.entities.playQueueItems[key(5)].advertisement = true; },
    (f) => { f.ids[3] = key(3); },
    (f) => { f.ids[3] = key(7); },
    (f) => { f.ids[3] = key(9); f.entities.metadataItems['metadata--9'].type = 'movie'; },
    (f) => { f.ids[3] = key(9); f.entities.metadataItems['metadata--9'].grandparentTitle = ''; },
  ]) {
    const f = fixture();
    change(f);
    forbidRead(f.ids, 4);
    assert.deepEqual(queueReader.read(f.host).upcoming.map((entry) => entry.id), [key(3)]);
  }
});

test('wraps repeat-all only inside a completely loaded queue and stops before repeating the current occurrence', () => {
  const f = fixture();
  f.queue.playQueueItems = [key(3), key(7), key(5)];
  f.queue.length = 3;
  const upcoming = () => queueReader.read(f.host).upcoming.map((entry) => entry.id);
  assert.deepEqual(upcoming(), [key(5)]);
  f.queue.repeat = true;
  assert.deepEqual(upcoming(), [key(5), key(3)]);
  f.queue.length = 100;
  assert.deepEqual(upcoming(), [key(5)]);
  f.queue.playQueueItems.length = 2;
  assert.deepEqual(upcoming(), []);
});

test('returns null for stale selection, unsupported players, incomplete identities and unavailable state', () => {
  for (const change of [
    (f) => { f.host.location.origin = 'https://plex.example'; },
    (f) => { f.anchor.isConnected = false; },
    (f) => { delete f.anchor.__reactFiber$fixture; },
    (f) => { f.store.getState = () => { throw new Error('temporary render'); }; },
    (f) => { f.player.isOpen = false; },
    (f) => { f.player.isPlayQueueLoading = true; },
    (f) => { f.player.isMediaLoading = true; },
    (f) => { f.player.repeatOne = true; },
    (f) => { f.queue.isUpdatePending = true; },
    (f) => { f.queue.currentIndex = -1; },
    (f) => { f.queue.currentIndex = 6; },
    (f) => { f.queue.currentIndex = '1'; },
    (f) => { delete f.queue.playQueueSelectedItemID; },
    (f) => { f.queue.playQueueSelectedItemID = '3'; },
    (f) => { delete f.entities.playQueueItems[key(7)].playQueueItemID; },
    (f) => { f.entities.playQueueItems[key(7)].advertisement = true; },
    (f) => { delete f.entities.metadataItems; },
    (f) => { f.host.navigator.mediaSession.metadata = null; },
    (f) => { f.metadata.title = 'Another song'; },
    (f) => { f.metadata.artist = ''; },
  ]) {
    const f = fixture();
    change(f);
    assert.equal(queueReader.read(f.host), null);
  }
});

test('searches only bounded ancestors of the connected playback controls', () => {
  const f = fixture();
  let reads = 0;
  f.store.getState = () => { reads++; return f.state; };
  let chain = f.provider;
  for (let i = 0; i < 80; i++) chain = { return: chain };
  f.anchor.__reactFiber$fixture = chain;
  assert.equal(queueReader.read(f.host), null);
  assert.equal(reads, 0);
  chain.return = chain;
  chain.child = f.provider;
  assert.equal(queueReader.read(f.host), null);
  assert.equal(reads, 0);
});
