const assert = require('node:assert/strict');
const test = require('node:test');

const pipControllerModule = require('../pip-controller.js');
const pipCore = require('../pip-core.js');
const FakeClock = require('./helpers/fake-clock.js');

function createControllerHarness() {
  const clock = new FakeClock();
  const hostListeners = new Map();
  const documentListeners = new Map();
  let mutationCallback;
  const storage = new Map([
    ['plexLyricsCompanionPipSize', JSON.stringify({ width: 400, height: 700 })],
    ['plexLyricsPipPreferences', JSON.stringify({ fontSize: 24, lyricsCollapsed: true })],
  ]);
  const pipListeners = new Map();
  const viewCalls = [];
  const sourceCalls = [];
  let createdView = null;

  const pipWindow = {
    closed: false,
    document: {},
    innerHeight: 240,
    innerWidth: 400,
    outerHeight: 240,
    outerWidth: 400,
    addEventListener(type, listener) {
      pipListeners.set(type, listener);
    },
    removeEventListener(type) { pipListeners.delete(type); },
    close() {
      this.closed = true;
    },
    focus() {},
    requestAnimationFrame(callback) {
      callback(0);
    },
    resizeTo(width, height) {
      this.innerWidth = width;
      this.innerHeight = height;
      this.outerWidth = width;
      this.outerHeight = height;
      viewCalls.push(['resizeTo', width, height]);
    },
  };

  const source = {
    createLyricsSnapshot(options) {
      sourceCalls.push(['createLyricsSnapshot', options]);
      return { activeIndex: -1, emptyState: 'waiting', hasLyrics: false, lines: [], mode: 'empty' };
    },
    ensureLauncher() {
      sourceCalls.push(['ensureLauncher']);
    },
    ensureLyricsVisible() {
      sourceCalls.push(['ensureLyricsVisible']);
    },
    observeRelevantMutations(callback) {
      mutationCallback = callback;
      sourceCalls.push(['observe']);
      return () => sourceCalls.push(['disconnect']);
    },
    requestLyricsPanelVisible(options) {
      sourceCalls.push(['requestLyricsPanelVisible', options]);
    },
    showToast() {},
    supportsDocumentPip() {
      return true;
    },
  };

  const viewModule = {
    create(_pipWindow, receivedSource, handlers, preferences) {
      assert.equal(receivedSource, source);
      viewCalls.push(['create', preferences]);
      createdView = {
        applyPreferences(nextPreferences, options) {
          viewCalls.push(['applyPreferences', nextPreferences, options]);
        },
        closeRatingPicker() {
          viewCalls.push(['closeRatingPicker']);
        },
        measureCompactControllerHeight() {
          return 212;
        },
        setNextTrack() {},
        setVideoHistory() {},
        mount() {
          viewCalls.push(['mount']);
        },
        setQueuedVideoState(enabled, status, canSetUp = false) {
          viewCalls.push(['setQueuedVideoState', enabled, status, canSetUp]);
        },
        render(snapshot, options) {
          viewCalls.push(['render', snapshot, options]);
        },
        resize() { viewCalls.push(['resize']); },
        teardown() {
          viewCalls.push(['teardown']);
        },
        handlers,
      };
      return createdView;
    },
  };

  const hostWindow = {
    PlexLyricsPipCore: pipCore,
    PlexLyricsPipQueue: { read: () => null },
    PlexLyricsPipVideoHistory: { create: () => ({ summary: async () => ({ total: 0, found: 0, recent: [] }) }) },
    PlexLyricsPipPlexAdapter: { create: () => source },
    PlexLyricsPipView: viewModule,
    addEventListener(type, listener) { hostListeners.set(type, listener); },
    removeEventListener(type) { hostListeners.delete(type); },
    clearInterval: clock.clearTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
    document: {
      visibilityState: 'visible',
      hasFocus: () => true,
      addEventListener(type, listener) { documentListeners.set(type, listener); },
      removeEventListener(type) { documentListeners.delete(type); },
    },
    documentPictureInPicture: {
      async requestWindow(options) {
        viewCalls.push(['requestWindow', options]);
        return pipWindow;
      },
    },
    localStorage: {
      getItem(key) {
        return storage.get(key) ?? null;
      },
      removeItem(key) {
        storage.delete(key);
      },
      setItem(key, value) {
        storage.set(key, value);
      },
    },
    setInterval: clock.setInterval.bind(clock),
    setTimeout: clock.setTimeout.bind(clock),
  };

  return {
    clock,
    hostWindow,
    hostListeners,
    documentListeners,
    mutate: () => mutationCallback(),
    controller: pipControllerModule.create(hostWindow),
    pipListeners,
    pipWindow,
    sourceCalls,
    storage,
    get view() {
      return createdView;
    },
    viewCalls,
  };
}

test('controller owns preference migration, sizing, and PiP teardown', async () => {
  const harness = createControllerHarness();
  harness.controller.start();
  await harness.controller.open();

  const request = harness.viewCalls.find(([name]) => name === 'requestWindow');
  assert.deepEqual(request[1], {
    width: 400,
    height: 240,
    disallowReturnToOpener: true,
    preferInitialWindowPlacement: false,
  });
  assert.ok(harness.viewCalls.some(([name]) => name === 'mount'));
  assert.ok(harness.viewCalls.some(([name]) => name === 'render'));
  assert.deepEqual(
    harness.sourceCalls.find(([name]) => name === 'requestLyricsPanelVisible')[1],
    { force: true },
  );

  const createdView = harness.viewCalls.find(([name]) => name === 'create');
  assert.deepEqual(createdView[1], { fontSize: 24, lyricsMode: 'hidden', controlsMode: 'auto' });

  harness.view.handlers.toggleLyrics();
  assert.ok(harness.viewCalls.some(([name, width, height]) => (
    name === 'resizeTo' && width === 400 && height === 700
  )));
  harness.view.handlers.changeFontSize(-1);
  harness.view.handlers.toggleLyrics();
  assert.deepEqual(
    JSON.parse(harness.storage.get('plexLyricsPipPreferences')),
    { fontSize: 22, lyricsMode: 'hidden', controlsMode: 'auto' },
  );
  assert.deepEqual(
    JSON.parse(harness.storage.get('plexLyricsPipSize')),
    { width: 400, height: 700 },
  );
  assert.equal(harness.storage.has('plexLyricsCompanionPipSize'), false);
  assert.ok(harness.viewCalls.some(([name, width, height]) => (
    name === 'resizeTo' && width === 400 && height === 212
  )));
  assert.ok(harness.viewCalls.some(([name]) => name === 'closeRatingPicker'));

  const view = harness.pipListeners;
  assert.ok(view.has('resize'));
  assert.ok(view.has('pagehide'));

  harness.controller.close();
  assert.equal(harness.pipWindow.closed, true);
  assert.equal(harness.pipListeners.size, 0);
  assert.ok(harness.viewCalls.some(([name]) => name === 'teardown'));
  harness.controller.stop();
  assert.ok(harness.sourceCalls.some(([name]) => name === 'disconnect'));
  const disconnectCount = harness.sourceCalls.filter(([name]) => name === 'disconnect').length;
  harness.controller.stop();
  assert.equal(harness.sourceCalls.filter(([name]) => name === 'disconnect').length, disconnectCount);
});

const countCalls = (calls, name) => calls.filter(([call]) => call === name).length;

test('tiny expanded dimensions survive resize, controller-only mode, close, and reopen', async () => {
  const h = createControllerHarness();
  h.controller.start();
  await h.controller.open();
  h.view.handlers.toggleLyrics();
  h.pipWindow.innerWidth = 96;
  h.pipWindow.innerHeight = 128;
  h.pipListeners.get('resize')();
  h.clock.tick(350);
  assert.equal(countCalls(h.viewCalls, 'resize'), 1);
  assert.deepEqual(JSON.parse(h.storage.get('plexLyricsPipSize')), { width: 96, height: 128 });
  h.view.handlers.toggleLyrics();
  h.pipWindow.innerHeight = 96;
  h.pipListeners.get('resize')();
  h.clock.tick(350);
  h.view.handlers.toggleLyrics();
  assert.equal(h.pipWindow.innerWidth, 96);
  assert.equal(h.pipWindow.innerHeight, 128);
  h.controller.close();
  h.pipWindow.closed = false;
  await h.controller.open();
  assert.deepEqual(h.viewCalls.filter(([name]) => name === 'requestWindow').at(-1)[1], {
    width: 96, height: 128, disallowReturnToOpener: true, preferInitialWindowPlacement: false,
  });
  h.controller.stop();
});

test('hiding controls restores lyrics and expanded size, with a persistent way back', async () => {
  const h = createControllerHarness();
  await h.controller.open();
  h.view.handlers.changeControlsMode('hidden');
  assert.equal(h.pipWindow.innerHeight, 700);
  assert.deepEqual(JSON.parse(h.storage.get('plexLyricsPipPreferences')), {
    fontSize: 24, lyricsMode: 'open', controlsMode: 'hidden',
  });
  h.view.handlers.changeControlsMode('minimal');
  assert.equal(h.pipWindow.innerHeight, 700, 'control choices must not resize a lyric-visible window');
  h.controller.close();
  h.pipWindow.closed = false;
  await h.controller.open();
  assert.equal(h.viewCalls.filter(([name]) => name === 'create').at(-1)[1].controlsMode, 'minimal');
  h.view.handlers.changeControlsMode('hidden');
  h.view.handlers.toggleLyrics();
  assert.deepEqual(JSON.parse(h.storage.get('plexLyricsPipPreferences')), {
    fontSize: 24, lyricsMode: 'hidden', controlsMode: 'auto',
  });
  h.controller.close();
});

for (const eventType of ['pointerdown', 'keydown', 'wheel']) {
  test(`trusted ${eventType} gives the Plex tab control until blur`, async () => {
    const h = createControllerHarness();
    h.controller.start();
    await h.controller.open();
    const before = countCalls(h.sourceCalls, 'ensureLyricsVisible');
    h.documentListeners.get(eventType)?.({ isTrusted: true });
    h.clock.tick(10_000);
    assert.equal(countCalls(h.sourceCalls, 'ensureLyricsVisible'), before,
      'refresh must not reopen lyrics while the user browses Plex, even after ten seconds');
    assert.ok(countCalls(h.viewCalls, 'render') > 2, 'media controls must keep refreshing');
    h.hostListeners.get('blur')?.();
    h.clock.tick(500);
    assert.ok(countCalls(h.sourceCalls, 'ensureLyricsVisible') > before);
  });
}

test('focus yields, hidden tabs resume, and synthetic input cannot suspend lyrics', async () => {
  const h = createControllerHarness();
  h.controller.start();
  await h.controller.open();
  h.documentListeners.get('pointerdown')?.({ isTrusted: false });
  const before = countCalls(h.sourceCalls, 'ensureLyricsVisible');
  h.clock.tick(1000);
  assert.ok(countCalls(h.sourceCalls, 'ensureLyricsVisible') > before);
  h.hostListeners.get('focus')?.();
  const focused = countCalls(h.sourceCalls, 'ensureLyricsVisible');
  h.clock.tick(2000);
  assert.equal(countCalls(h.sourceCalls, 'ensureLyricsVisible'), focused);
  h.hostWindow.document.visibilityState = 'hidden';
  h.documentListeners.get('visibilitychange')?.();
  h.clock.tick(500);
  assert.ok(countCalls(h.sourceCalls, 'ensureLyricsVisible') > focused);
});

test('periodic refresh cannot be starved by continuous relevant mutations', async () => {
  const h = createControllerHarness();
  h.controller.start();
  await h.controller.open();
  const before = countCalls(h.viewCalls, 'render');
  for (let elapsed = 0; elapsed < 2000; elapsed += 20) {
    h.mutate();
    h.clock.tick(20);
  }
  assert.ok(countCalls(h.viewCalls, 'render') >= before + 4);
});

test('stop removes all host listeners and scheduled work, including startup work', () => {
  const h = createControllerHarness();
  h.controller.start();
  h.controller.stop();
  const before = h.sourceCalls.length;
  h.clock.tick(2000);
  assert.equal(h.sourceCalls.length, before);
  assert.equal(h.clock.timers.size, 0);
  assert.equal(h.hostListeners.size, 0);
  assert.equal(h.documentListeners.size, 0);
});

test('concurrent opens request one window and close cancels a pending open', async () => {
  const h = createControllerHarness();
  let resolveRequest;
  let requests = 0;
  h.hostWindow.documentPictureInPicture.requestWindow = () => {
    requests += 1;
    return new Promise((resolve) => { resolveRequest = resolve; });
  };
  h.controller.start();
  const first = h.controller.open();
  const second = h.controller.open();
  assert.equal(requests, 1);
  h.controller.close();
  resolveRequest(h.pipWindow);
  await Promise.all([first, second]);
  assert.equal(h.pipWindow.closed, true);
  assert.equal(countCalls(h.viewCalls, 'mount'), 0);
});

test('rejected PiP requests leave the Plex panel alone and allow retry', async () => {
  const h = createControllerHarness();
  h.controller.start();
  const requestWindow = h.hostWindow.documentPictureInPicture.requestWindow;
  h.hostWindow.documentPictureInPicture.requestWindow = async () => { throw new Error('Rejected'); };
  await h.controller.open();
  assert.equal(countCalls(h.sourceCalls, 'requestLyricsPanelVisible'), 0);
  h.hostWindow.documentPictureInPicture.requestWindow = requestWindow;
  await h.controller.open();
  assert.equal(countCalls(h.viewCalls, 'mount'), 1);
});

test('browsing during a pending open is preserved when the window arrives', async () => {
  const h = createControllerHarness();
  let resolveRequest;
  h.hostWindow.documentPictureInPicture.requestWindow = () => new Promise((resolve) => { resolveRequest = resolve; });
  h.controller.start();
  const opening = h.controller.open();
  h.documentListeners.get('pointerdown')({ isTrusted: true });
  resolveRequest(h.pipWindow);
  await opening;
  h.clock.tick(1000);
  assert.equal(countCalls(h.sourceCalls, 'requestLyricsPanelVisible'), 0);
  assert.equal(countCalls(h.sourceCalls, 'ensureLyricsVisible'), 0);
  assert.deepEqual(h.sourceCalls.find(([name]) => name === 'createLyricsSnapshot')[1], { browsing: true });
  h.pipListeners.get('focus')();
  h.clock.tick(500);
  assert.ok(countCalls(h.sourceCalls, 'ensureLyricsVisible') > 0);
});

test('old PiP pagehide callbacks cannot clear a replacement session', async () => {
  const h = createControllerHarness();
  h.controller.start();
  await h.controller.open();
  const oldPageHide = h.pipListeners.get('pagehide');
  h.controller.close();
  const replacement = { ...h.pipWindow, closed: false };
  h.hostWindow.documentPictureInPicture.requestWindow = async () => replacement;
  await h.controller.open();
  const before = countCalls(h.viewCalls, 'teardown');
  oldPageHide();
  assert.equal(countCalls(h.viewCalls, 'teardown'), before);
  h.controller.close();
  assert.equal(replacement.closed, true);
});

test('Firefox needs both a live permission and session consent, including after revocation', async () => {
  const h = createControllerHarness();
  let decide, starts = 0, stops = 0;
  h.hostWindow.PlexLyricsPipVideoPermission = () => new Promise(resolve => { decide = resolve; });
  h.hostWindow.PlexLyricsPipVideoCatalog = { create: () => null };
  h.hostWindow.PlexLyricsPipQueuedVideo = {
    create(_host, _pip, _source, options) {
      return { start() { starts++; }, stop() { stops++; options.onStop(); }, refresh() {} };
    },
  };
  h.controller.start();
  await h.controller.open();
  const actions = h.view.handlers;
  const denied = actions.setQueuedVideos(true);
  assert.equal(starts, 0);
  decide(false);
  await denied;
  assert.match(h.viewCalls.at(-1)[2], /Firefox.*toolbar/);
  const revoked = actions.setQueuedVideos(true);
  h.hostListeners.get('plex-lyrics-video-permission-removed')();
  decide(true);
  await revoked;
  assert.equal(starts, 0);
  const granted = actions.setQueuedVideos(true);
  decide(true);
  await granted;
  assert.equal(starts, 1);
  h.hostListeners.get('plex-lyrics-video-permission-removed')();
  assert.equal(stops, 1);
  const pending = actions.setQueuedVideos(true);
  h.controller.close();
  decide(true);
  await pending;
  assert.equal(starts, 1);
  assert.equal(h.hostListeners.has('plex-lyrics-video-permission-removed'), false);
});

test('reviewing, filtering and clearing local history never starts video matching', async () => {
  const h = createControllerHarness();
  const calls = [];
  h.hostWindow.PlexLyricsPipVideoHistory.create = () => ({
    async prune() { calls.push('prune'); },
    async summary() { calls.push('summary'); return {}; },
    async clear() { calls.push('clear'); },
    async all(missingOnly) { calls.push(missingOnly); return []; },
  });
  h.controller.start();
  await h.controller.open();
  const actions = h.view.handlers;
  assert.deepEqual(calls, ['prune']);
  await actions.reviewHistory();
  await actions.exportChecks(true);
  await actions.clearHistory();
  assert.deepEqual(calls, ['prune', 'summary', true, 'clear', 'summary']);
  h.controller.close();
  await actions.reviewHistory();
  await actions.clearHistory();
  assert.equal(await actions.exportChecks(false), undefined);
  assert.equal(calls.length, 5, 'a closed PiP loses access');
});

test('recording match history requires separate consent and stops on opt-out or session close', async () => {
  const h = createControllerHarness();
  const writes = [];
  let check, playback;
  h.hostWindow.PlexLyricsPipVideoHistory.create = () => ({
    async record() { writes.push('check'); },
    async recordPlayback() { writes.push('playback'); },
    async summary() { return {}; },
  });
  h.hostWindow.PlexLyricsPipVideoCatalog = { create(_host, onCheck) { check = onCheck; } };
  h.hostWindow.PlexLyricsPipQueuedVideo = {
    create(_host, _pip, _source, options) {
      playback = options.onPlayback;
      return { start() {}, stop: options.onStop, refresh() {} };
    },
  };
  h.controller.start();
  await h.controller.open();
  const actions = h.view.handlers;
  actions.setQueuedVideos(true);
  check(); playback();
  assert.deepEqual(writes, []);
  actions.setSaveHistory(true);
  check(); playback();
  assert.deepEqual(writes, ['check', 'playback']);
  actions.setSaveHistory(false);
  check(); playback();
  actions.setSaveHistory(true);
  const stale = check;
  actions.setQueuedVideos(false);
  actions.setQueuedVideos(true);
  check(); playback();
  actions.setSaveHistory(true);
  stale();
  h.controller.close();
  check(); playback();
  assert.deepEqual(writes, ['check', 'playback']);
});

test('queue matching starts on opt-in, keeps lyrics updating, and stops on toggle or PiP close', async () => {
  const h = createControllerHarness();
  const calls = [];
  const findVideo = () => null;
  h.hostWindow.PlexLyricsPipVideoCatalog = { create: () => findVideo };
  h.hostWindow.PlexLyricsPipQueuedVideo = {
    create(host, pip, source, options) {
      assert.equal(host, h.hostWindow);
      assert.equal(pip, h.pipWindow);
      assert.equal(options.findVideo, findVideo);
      return {
        start() { calls.push('start'); options.onStatus('Ready for Mic Check', true); },
        setup() { calls.push('setup'); },
        setVideosOnly(enabled) { calls.push(['videosOnly', enabled]); },
        refresh() { calls.push('refresh'); },
        stop() { calls.push('stop'); options.onStop(); },
      };
    },
  };
  h.controller.start();
  await h.controller.open();
  h.clock.tick(1000);
  assert.deepEqual(calls, []);
  h.view.handlers.setQueuedVideos(true);
  h.view.handlers.setQueuedVideos(true);
  assert.deepEqual(calls, ['start']);
  assert.deepEqual(h.viewCalls.at(-1), ['setQueuedVideoState', true, 'Ready for Mic Check', true]);
  h.view.handlers.setVideosOnly(true);
  assert.deepEqual(calls.at(-1), ['videosOnly', true]);
  h.view.handlers.setVideosOnly(false);
  assert.deepEqual(calls.at(-1), ['videosOnly', false]);
  h.view.handlers.setupVideoSound();
  assert.equal(calls.at(-1), 'setup');
  const renders = countCalls(h.viewCalls, 'render');
  h.clock.tick(1000);
  assert.ok(calls.includes('refresh'));
  assert.ok(countCalls(h.viewCalls, 'render') > renders);
  h.view.handlers.setQueuedVideos(false);
  h.clock.tick(500);
  assert.equal(calls.at(-1), 'stop');
  assert.deepEqual(h.viewCalls.filter(([name]) => name === 'setQueuedVideoState').at(-1),
    ['setQueuedVideoState', false, '', false]);
  h.view.handlers.setQueuedVideos(true);
  h.pipListeners.get('pagehide')();
  assert.deepEqual(calls.slice(-2), ['start', 'stop']);
  h.controller.stop();
});
