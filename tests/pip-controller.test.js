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
  const djCalls = [];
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
        updateDjStatus() {},
        applyPreferences(nextPreferences, options) {
          viewCalls.push(['applyPreferences', nextPreferences, options]);
        },
        closeRatingPicker() {
          viewCalls.push(['closeRatingPicker']);
        },
        measureCompactControllerHeight() {
          return 212;
        },
        mount() {
          viewCalls.push(['mount']);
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
    PlexLyricsPipDj: { create() {
      djCalls.push(['create']);
      return {
        setEnabled(value) { djCalls.push(['enabled', value]); },
        setListeningPreferences(value) { djCalls.push(['listening', value.djFrequency, value.djTimeChecks]); },
        setVoice(value) { djCalls.push(['voice', value]); },
        preview() { djCalls.push(['preview']); },
        testVoice() { djCalls.push(['testVoice']); },
        skipIntro() { djCalls.push(['skipIntro']); },
        previewDraft(text) { djCalls.push(['draft', text]); },
        stopDraftPreview() { djCalls.push(['stopDraft']); },
        textFor(kind, song) { djCalls.push(['textFor', kind, song]); return 'Saved target text.'; },
        update() {}, status() { return {}; }, save() {},
        interrupt() { djCalls.push(['interrupt']); },
        close() { djCalls.push(['close']); },
      };
    } },
    PlexLyricsPipCore: pipCore,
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
    djCalls,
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
  assert.deepEqual(createdView[1], { fontSize: 24, lyricsMode: 'hidden', controlsMode: 'auto', djEnabled: false, djFrequency: 'every', djTimeChecks: true });

  harness.view.handlers.toggleLyrics();
  assert.ok(harness.viewCalls.some(([name, width, height]) => (
    name === 'resizeTo' && width === 400 && height === 700
  )));
  harness.view.handlers.changeFontSize(-1);
  harness.view.handlers.toggleLyrics();
  assert.deepEqual(
    JSON.parse(harness.storage.get('plexLyricsPipPreferences')),
    { fontSize: 22, lyricsMode: 'hidden', controlsMode: 'auto', djEnabled: false, djFrequency: 'every', djTimeChecks: true },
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
    fontSize: 24, lyricsMode: 'open', controlsMode: 'hidden', djEnabled: false, djFrequency: 'every', djTimeChecks: true,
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
    fontSize: 24, lyricsMode: 'hidden', controlsMode: 'auto', djEnabled: false, djFrequency: 'every', djTimeChecks: true,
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


test('DJ is off by default, persists opt-in, and is scoped to the PiP lifetime', async () => {
  const h = createControllerHarness();
  h.controller.start();
  assert.equal(h.djCalls.length, 0);
  await h.controller.open();
  assert.deepEqual(h.djCalls, [['create'], ['listening', 'every', true], ['enabled', false]]);
  h.view.handlers.toggleDj(true);
  assert.equal(JSON.parse(h.storage.get('plexLyricsPipPreferences')).djEnabled, true);
  h.view.handlers.changeDjVoice('local-test');
  assert.deepEqual(h.djCalls.at(-1), ['voice', 'local-test']);
  h.view.handlers.previewDjIntro();
  assert.deepEqual(h.djCalls.at(-1), ['preview']);
  h.view.handlers.testDjVoice();
  assert.deepEqual(h.djCalls.at(-1), ['testVoice']);
  const beforeSkip = [...h.storage];
  h.view.handlers.skipDjIntro();
  assert.deepEqual(h.djCalls.at(-1), ['skipIntro']);
  assert.deepEqual([...h.storage], beforeSkip, 'Skip never changes saved listening preferences');
  h.view.handlers.hearDjDraft('Unsaved, verbatim.');
  assert.deepEqual(h.djCalls.at(-1), ['draft', 'Unsaved, verbatim.']);
  h.view.handlers.stopDjDraftPreview();
  assert.deepEqual(h.djCalls.at(-1), ['stopDraft']);
  const target = { title: 'Captured song', artist: 'Captured artist' };
  assert.equal(h.view.handlers.getDjText('song', target), 'Saved target text.');
  assert.deepEqual(h.djCalls.at(-1), ['textFor', 'song', target]);
  h.view.handlers.beforePlaybackChange();
  assert.deepEqual(h.djCalls.at(-1), ['interrupt']);
  h.pipListeners.get('pagehide')();
  assert.deepEqual(h.djCalls.at(-1), ['close']);
  h.controller.stop();
  assert.equal(h.djCalls.filter(([name]) => name === 'close').length, 1);
});

test('listening controls persist, survive reopening, and synchronize storage without resetting local layout', async () => {
  const h = createControllerHarness(); h.controller.start(); await h.controller.open();
  h.view.handlers.toggleDj(true);
  h.view.handlers.changeDjFrequency('few'); h.view.handlers.toggleDjTimeChecks(false);
  const saved = JSON.parse(h.storage.get('plexLyricsPipPreferences'));
  assert.equal(saved.djEnabled, true); assert.equal(saved.djFrequency, 'few'); assert.equal(saved.djTimeChecks, false);
  assert.equal(saved.fontSize, 24); assert.equal(saved.lyricsMode, 'hidden');
  assert.deepEqual(h.djCalls.at(-1), ['listening', 'few', false]);
  h.controller.close(); h.pipWindow.closed = false; await h.controller.open();
  assert.deepEqual(h.djCalls.slice(-3), [['create'], ['listening', 'few', false], ['enabled', true]]);
  const sync = h.hostListeners.get('storage');
  h.storage.set('plexLyricsPipPreferences', JSON.stringify({ djEnabled: true, djFrequency: 'authored',
    djTimeChecks: true, fontSize: 32, lyricsMode: 'open' }));
  const before = h.djCalls.length; sync({ key: 'unrelated' }); assert.equal(h.djCalls.length, before);
  sync({ key: 'plexLyricsPipPreferences' });
  assert.deepEqual(h.djCalls.slice(-2), [['listening', 'authored', true], ['enabled', true]]);
  const applied = h.viewCalls.filter(([name]) => name === 'applyPreferences').at(-1)[1];
  assert.equal(applied.fontSize, 24); assert.equal(applied.lyricsMode, 'hidden');
  assert.equal(applied.djFrequency, 'authored'); assert.equal(applied.djTimeChecks, true);
  h.storage.delete('plexLyricsPipPreferences'); sync({ key: null });
  assert.deepEqual(h.djCalls.slice(-2), [['listening', 'every', true], ['enabled', false]]);
  h.controller.stop(); assert.equal(h.hostListeners.has('storage'), false);
});

test('a new controller restores persisted listening preferences before enabling automatic DJ', async () => {
  const h = createControllerHarness();
  h.storage.set('plexLyricsPipPreferences', JSON.stringify({ djEnabled: true, djFrequency: 'authored', djTimeChecks: false }));
  const controller = pipControllerModule.create(h.hostWindow); controller.start(); await controller.open();
  assert.deepEqual(h.djCalls, [['create'], ['listening', 'authored', false], ['enabled', true]]);
  controller.stop();
});

test('blocked preference storage keeps listening controls usable in the current PiP', async () => {
  const h = createControllerHarness(); await h.controller.open();
  h.hostWindow.localStorage.setItem = () => { throw new Error('Unavailable'); };
  assert.doesNotThrow(() => h.view.handlers.changeDjFrequency('few'));
  assert.doesNotThrow(() => h.view.handlers.toggleDjTimeChecks(false));
  assert.deepEqual(h.djCalls.at(-1), ['listening', 'few', false]);
  h.controller.close();
});
