const assert = require('node:assert/strict');
const test = require('node:test');

const pipControllerModule = require('../pip-controller.js');
const pipCore = require('../pip-core.js');

function createControllerHarness() {
  const storage = new Map([
    ['plexLyricsCompanionPipSize', JSON.stringify({ width: 400, height: 700 })],
    ['plexLyricsPipPreferences', JSON.stringify({ fontSize: 24, lyricsCollapsed: true })],
  ]);
  const pipListeners = new Map();
  const viewCalls = [];
  const sourceCalls = [];
  let nextTimerId = 1;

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
    createLyricsSnapshot() {
      return { activeIndex: -1, emptyState: 'waiting', hasLyrics: false, lines: [], mode: 'empty' };
    },
    ensureLauncher() {
      sourceCalls.push(['ensureLauncher']);
    },
    ensureLyricsVisible() {
      sourceCalls.push(['ensureLyricsVisible']);
    },
    observeRelevantMutations() {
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
      return {
        applyPreferences(nextPreferences, options) {
          viewCalls.push(['applyPreferences', nextPreferences, options]);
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
        syncVolumeRangeLength() {},
        teardown() {
          viewCalls.push(['teardown']);
        },
        handlers,
      };
    },
  };

  const hostWindow = {
    PlexLyricsPipCore: pipCore,
    PlexLyricsPipPlexAdapter: { create: () => source },
    PlexLyricsPipView: viewModule,
    addEventListener() {},
    clearInterval() {},
    clearTimeout() {},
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
    setInterval() {
      return nextTimerId++;
    },
    setTimeout() {
      return nextTimerId++;
    },
  };

  return {
    controller: pipControllerModule.create(hostWindow),
    pipListeners,
    pipWindow,
    sourceCalls,
    storage,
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
  assert.deepEqual(createdView[1], { fontSize: 24, lyricsMode: 'hidden' });

  const view = harness.pipListeners;
  assert.ok(view.has('resize'));
  assert.ok(view.has('pagehide'));

  harness.controller.close();
  assert.equal(harness.pipWindow.closed, true);
  assert.ok(harness.viewCalls.some(([name]) => name === 'teardown'));
  harness.controller.stop();
  assert.ok(harness.sourceCalls.some(([name]) => name === 'disconnect'));
});
