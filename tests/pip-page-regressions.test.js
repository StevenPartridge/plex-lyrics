const assert = require('node:assert/strict');
const test = require('node:test');

const pipCore = require('../pip-core.js');
const plexAdapterModule = require('../plex-adapter.js');
globalThis.PlexLyricsPipCore = pipCore;
const pipViewModule = require('../pip-view.js');

class FakeClock {
  constructor() {
    this.nextId = 1;
    this.timers = new Map();
  }

  setTimeout(callback) {
    const id = this.nextId++;
    this.timers.set(id, callback);
    return id;
  }

  clearTimeout(id) {
    this.timers.delete(id);
  }

  runAll() {
    while (this.timers.size) {
      const timers = [...this.timers.values()];
      this.timers.clear();
      timers.forEach((callback) => callback());
    }
  }
}

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    Object.assign(this, init);
  }
}

function createElement(rect = { left: 0, top: 0, width: 0, height: 0 }) {
  const attributes = new Map();
  const listeners = new Map();
  const normalizedRect = {
    ...rect,
    right: rect.right ?? rect.left + rect.width,
    bottom: rect.bottom ?? rect.top + rect.height,
  };
  const classList = [];
  classList.add = (...names) => classList.push(...names);
  return {
    attributes,
    children: [],
    classList,
    className: '',
    dataset: {},
    disabled: false,
    hidden: false,
    isConnected: true,
    parentElement: null,
    scrollTop: 0,
    style: { setProperty() {} },
    textContent: '',
    addEventListener(type, listener) {
      const typeListeners = listeners.get(type) || [];
      typeListeners.push(listener);
      listeners.set(type, typeListeners);
    },
    append(...children) { this.children.push(...children); },
    appendChild(child) { this.children.push(child); },
    contains(child) { return this.children.includes(child); },
    closest() {
      return null;
    },
    dispatchEvent(event) {
      (listeners.get(event.type) || []).forEach((listener) => listener.call(this, event));
      return true;
    },
    focus() {},
    getAttribute(name) {
      return attributes.get(name) ?? null;
    },
    getBoundingClientRect() {
      return normalizedRect;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
    },
  };
}

function createAdapterHarness(document, navigator = {}) {
  const clock = new FakeClock();
  class FakeMutationObserver {
    observe() {}
  }
  const hostWindow = {
    PlexLyricsPipCore: pipCore,
    PointerEvent: FakeEvent,
    MouseEvent: FakeEvent,
    MutationObserver: FakeMutationObserver,
    addEventListener() {},
    clearTimeout: clock.clearTimeout.bind(clock),
    document,
    location: { hostname: 'app.plex.tv' },
    localStorage: {
      getItem() {
        return null;
      },
      removeItem() {},
      setItem() {},
    },
    navigator,
    requestAnimationFrame(callback) {
      callback(0);
      return 1;
    },
    setInterval() {
      return 1;
    },
    setTimeout: clock.setTimeout.bind(clock),
  };
  return { clock, source: plexAdapterModule.create(hostWindow) };
}

function createRatingDocument(initialRawValue = 6, options = {}) {
  const container = createElement({ left: -1000, top: 100, width: 100, height: 24 });
  const gestureSurface = createElement({ left: -1000, top: 100, width: 100, height: 24 });
  const transformedThumb = createElement({ left: -1490, top: -388, width: 1000, height: 1000 });
  const pointerCoordinates = [];
  let activeControl = transformedThumb;

  transformedThumb.parentElement = gestureSurface;
  transformedThumb.setAttribute('role', 'slider');
  transformedThumb.setAttribute('aria-label', 'Rate');
  transformedThumb.setAttribute('aria-valuemin', '0');
  transformedThumb.setAttribute('aria-valuemax', '10');
  transformedThumb.setAttribute('aria-valuenow', String(initialRawValue));
  transformedThumb.closest = (selector) => (
    selector.includes('PlayerControlsMetadata-ratingContainer') ? container : null
  );

  if (options.replaceOnHover) {
    const replacement = createElement({ left: -1490, top: -388, width: 1000, height: 1000 });
    replacement.parentElement = gestureSurface;
    for (const [name, value] of transformedThumb.attributes) {
      replacement.setAttribute(name, value);
    }
    replacement.closest = transformedThumb.closest;
    gestureSurface.addEventListener('pointerover', () => {
      transformedThumb.isConnected = false;
      activeControl = replacement;
    });
  }

  gestureSurface.addEventListener('pointerup', (event) => {
    const rect = container.getBoundingClientRect();
    const maximum = Number(activeControl.getAttribute('aria-valuemax'));
    const rawValue = Math.max(0, Math.min(
      maximum,
      Math.round(((event.clientX - rect.left) / rect.width) * maximum),
    ));
    const currentValue = Number(activeControl.getAttribute('aria-valuenow'));
    activeControl.setAttribute('aria-valuenow', rawValue === currentValue ? 0 : rawValue);
    pointerCoordinates.push(event.clientX);
  });

  return {
    document: {
      body: {},
      documentElement: {},
      getElementById() {
        return null;
      },
      querySelector() {
        return null;
      },
      querySelectorAll(selector) {
        return selector.includes('rating') || selector.includes('aria-label="Rate"')
          ? [activeControl]
          : [];
      },
    },
    pointerCoordinates,
    transformedThumb,
    getActiveControl() {
      return activeControl;
    },
  };
}

async function selectRating(source, clock, rating) {
  const result = source.setRating(rating);
  clock.runAll();
  assert.equal(await result, true);
}

test('rating uses visible Plex geometry and preserves exact half-star raw values', async () => {
  const fixture = createRatingDocument();
  const { clock, source } = createAdapterHarness(fixture.document);

  assert.equal(source.getRatingSnapshot().value, 3, 'raw 6 should read as 3 stars');

  for (const [stars, rawValue] of [[0.5, 1], [2.5, 5], [4.5, 9], [5, 10]]) {
    await selectRating(source, clock, stars);
    assert.equal(
      Number(fixture.transformedThumb.getAttribute('aria-valuenow')),
      rawValue,
      `${stars} stars should reach Plex as raw ${rawValue}`,
    );
    assert.equal(source.getRatingSnapshot().value, stars);
  }

  assert.deepEqual(
    fixture.pointerCoordinates,
    [-990, -950, -910, -901],
    'coordinates should come from the visible 100px container, not the transformed thumb',
  );

  await selectRating(source, clock, 2.5);
  assert.equal(source.getRatingSnapshot().value, 2.5);
  await selectRating(source, clock, 2.5);
  assert.equal(source.getRatingSnapshot().value, 0, 'selecting the same half-star should clear it');
});

test('rating reacquires the Plex control after hover-triggered rerenders', async () => {
  const fixture = createRatingDocument(0, { replaceOnHover: true });
  const { clock, source } = createAdapterHarness(fixture.document);

  assert.equal('findPlayerControl' in source, false, 'the Adapter should not expose Plex DOM controls');
  await selectRating(source, clock, 4.5);

  assert.equal(fixture.transformedThumb.isConnected, false);
  assert.equal(fixture.getActiveControl().getAttribute('aria-valuenow'), '9');
  assert.equal(source.getRatingSnapshot().value, 4.5);
});

function createPipDocument() {
  const viewport = createElement({ left: 0, top: 0, width: 320, height: 200 });
  viewport.clientHeight = 200;
  viewport.scrollHeight = 900;
  const linesRoot = createElement();
  const status = createElement();
  const body = createElement();
  const documentElement = createElement();

  const pipDocument = {
    body,
    documentElement,
    createElement() {
      const element = createElement();
      element.getBoundingClientRect = () => {
        const index = Number(element.dataset.index) || 0;
        return { left: 20, right: 300, top: 90 + (index * 310), bottom: 130 + (index * 310), width: 280, height: 40 };
      };
      return element;
    },
    querySelector(selector) {
      if (selector === '.plc-lyrics-viewport') return viewport;
      if (selector === '.plc-lines') return linesRoot;
      if (selector === '.plc-status') return status;
      if (selector === '.plc-line.is-active') {
        return linesRoot.children.find((element) => element.className.includes('is-active')) || null;
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };

  return { linesRoot, pipDocument, status, viewport };
}

function lyricSnapshot(activeIndex) {
  const texts = ['First timed line', 'Second timed line'];
  return {
    activeIndex,
    emptyState: 'waiting',
    hasLyrics: true,
    lines: texts.map((text, index) => ({
      active: index === activeIndex,
      empty: false,
      seekable: true,
      startTime: 12 + (index * 22),
      text,
    })),
    mode: 'timed',
    statusText: 'Timed lyrics from Plex',
  };
}

test('song changes reset lyrics to the top before later active-line tracking resumes', () => {
  const metadata = { album: 'Album', artist: 'Artist', artwork: [], title: 'First track' };
  const hostDocument = {
    body: {},
    documentElement: {},
    getElementById() {
      return null;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  const { source } = createAdapterHarness(hostDocument, { mediaSession: { metadata } });
  const { linesRoot, pipDocument, viewport } = createPipDocument();
  const pipWindow = {
    cancelAnimationFrame() {},
    closed: false,
    document: pipDocument,
    matchMedia() {
      return { matches: true };
    },
    requestAnimationFrame(callback) {
      callback(0);
      return 1;
    },
  };
  const view = pipViewModule.create(pipWindow, source, {}, pipCore.DEFAULT_PREFERENCES);

  view.render(lyricSnapshot(0));
  assert.equal(linesRoot.children[0].getAttribute('aria-current'), 'true');

  viewport.scrollTop = 384;
  metadata.title = 'Second track';
  view.render(lyricSnapshot(-1));
  assert.equal(viewport.scrollTop, 0, 'new now-playing identity should win over stale lyric scroll');

  view.render(lyricSnapshot(1));
  assert.equal(linesRoot.children[1].getAttribute('aria-current'), 'true');
  assert.ok(viewport.scrollTop > 0, 'a later active timed line should resume viewport tracking');
});

test('responsive view fits a stable lyric width and reflows the active line on resize', () => {
  const { pipDocument, viewport } = createPipDocument();
  const properties = new Map();
  pipDocument.documentElement.style.setProperty = (name, value) => properties.set(name, value);
  let measurements = 0;
  const createPipElement = pipDocument.createElement;
  pipDocument.createElement = (tag) => tag === 'canvas' ? {
    getContext: () => ({ measureText(text) { measurements += 1; return { width: text.length * 10 }; } }),
  } : createPipElement(tag);
  const { source } = createAdapterHarness({
    body: {}, documentElement: {}, getElementById: () => null,
    querySelector: () => null, querySelectorAll: () => [],
  });
  const pipWindow = {
    document: pipDocument, closed: false, innerWidth: 320, innerHeight: 600,
    matchMedia: () => ({ matches: true }), cancelAnimationFrame() {},
    requestAnimationFrame(callback) { callback(0); return 1; },
  };
  const view = pipViewModule.create(pipWindow, source, {}, pipCore.DEFAULT_PREFERENCES);
  const snapshot = lyricSnapshot(0);
  snapshot.lines.push({ ...snapshot.lines[0], active: false, text: 'x'.repeat(400) });
  view.render(snapshot);
  assert.equal(pipDocument.body.dataset.layout, 'full');
  const font = () => parseFloat(properties.get('--lyrics-font-size'));
  assert.equal(font(), 20, 'one extreme line must not make every lyric tiny');
  snapshot.lines[0].active = false;
  snapshot.lines[1].active = true;
  snapshot.activeIndex = 1;
  view.render(snapshot);
  assert.equal(measurements, 3, 'active-line changes reuse the song measurement');
  pipWindow.innerWidth = 96;
  pipWindow.innerHeight = 96;
  viewport.clientHeight = 72;
  viewport.scrollTop = 0;
  view.resize();
  assert.equal(pipDocument.body.dataset.layout, 'tiny');
  assert.equal(font(), 7);
  assert.ok(viewport.scrollTop > 0, 'resize must follow the active lyric in the new viewport');
  view.applyPreferences({ fontSize: 24 });
  assert.equal(font(), 8.4, 'text controls still work at the smallest size');
  pipWindow.innerWidth = 320;
  pipWindow.innerHeight = 320;
  view.resize();
  assert.equal(pipDocument.body.dataset.layout, 'slim');
  view.applyPreferences({ controlsMode: 'minimal' });
  assert.equal(pipDocument.body.dataset.layout, 'tiny');
  view.applyPreferences({ controlsMode: 'hidden' });
  assert.equal(pipDocument.body.dataset.controlsMode, 'hidden');
  assert.equal(viewport.hidden, false);
  view.applyPreferences({ controlsMode: 'auto' });
  pipWindow.innerHeight = 600;
  view.resize();
  assert.equal(pipDocument.body.dataset.layout, 'full');
  assert.equal(font(), 20);
  view.teardown();
});

test('browsing Plex suppresses stale hidden lyrics without misreporting missing lyrics', () => {
  const button = createElement({ left: 0, top: 0, width: 40, height: 40 });
  button.setAttribute('data-testid', 'lyricsButton');
  let surfaceReads = 0;
  const document = {
    querySelector(selector) {
      if (selector.includes('AudioVideoLyrics-scroller')) surfaceReads += 1;
      return null;
    },
    querySelectorAll(selector) {
      if (selector.includes('AudioVideoLyrics-scroller')) surfaceReads += 1;
      return selector.includes('lyricsButton') ? [button] : [];
    },
  };
  const { source } = createAdapterHarness(document);
  const snapshot = source.createLyricsSnapshot({ browsing: true });
  assert.equal(snapshot.emptyState, 'browsing');
  assert.equal(snapshot.hasLyrics, false);
  assert.equal(snapshot.activeIndex, -1);
  assert.equal(surfaceReads, 0, 'a hidden panel can retain stale rows and must not be read');
  button.setAttribute('aria-pressed', 'true');
  assert.notEqual(source.createLyricsSnapshot({ browsing: true }).emptyState, 'browsing',
    'visible lyrics should continue updating while Plex is focused');
});

test('history distinguishes startup buffering from a later stall and keeps old timeouts readable', () => {
  const list = createElement();
  const history = createElement();
  history.ownerDocument = { createElement: () => createElement() };
  history.querySelector = selector => selector === 'ul' ? list : createElement();
  const view = pipViewModule.create({ document: { querySelector: () => history } }, {});
  const recent = ['buffering_timeout', 'playback_timeout', 'timeout', 'player_error'].map(reason => ({
    result: 'found', artist: 'Artist', title: 'Song', checkedAt: '2026-12-07T22:45:15.123Z',
    playback: { status: 'failed', reason },
  }));
  view.setVideoHistory({ total: 4, found: 4, recent });
  assert.deepEqual(list.children.map(row => row.textContent), [
    'Artist — Song · Buffering timed out', 'Artist — Song · Playback stalled',
    'Artist — Song · Video timed out', 'Artist — Song · Playback failed',
  ]);
});

function mountVideoMenu(t, handlers = {}, makeElement = () => createElement()) {
  const { pipDocument } = createPipDocument();
  const elements = [];
  const original = globalThis.document;
  globalThis.document = { documentElement: { lang: 'en' } };
  t.after(() => { globalThis.document = original; });
  pipDocument.head = createElement();
  pipDocument.addEventListener = () => {};
  pipDocument.createElementNS = (_namespace, name) => pipDocument.createElement(name);
  pipDocument.createElement = name => {
    const element = makeElement(name);
    elements.push(element);
    return element;
  };
  const view = pipViewModule.create({ document: pipDocument, requestAnimationFrame: () => 1 }, {}, handlers);
  view.mount();
  for (const checkbox of elements.filter(e => e.type === 'checkbox')) {
    checkbox.parentElement = elements.find(e => e.contains(checkbox));
  }
  pipDocument.querySelector = selector => elements.find(e =>
    selector === '.' + e.className || selector === `[data-action="${e.dataset.action}"]`);
  return { view, elements };
}

test('the video menu only offers skipping while music videos are enabled', t => {
  const { view, elements } = mountVideoMenu(t);
  const videos = elements.find(e => e.dataset.action === 'queuedVideos');
  const skip = elements.find(e => e.dataset.action === 'videosOnly');
  assert.equal(videos.parentElement.children[1].trim(), 'Play music videos when available');
  assert.match(videos.parentElement.title, /TheAudioDB.*Wikidata.*YouTube/);
  assert.equal(elements.some(e => e.id === 'plc-queue-video-disclosure'), false);
  assert.equal(skip.parentElement.hidden, true);

  view.setQueuedVideoState(true, '');
  assert.equal(videos.checked, true);
  assert.equal(skip.parentElement.hidden, false);
  skip.checked = true;
  view.setQueuedVideoState(false, '');
  assert.equal(videos.checked, false);
  assert.equal(skip.parentElement.hidden, true);
  view.setQueuedVideoState(true, '');
  assert.equal(skip.checked, false);
});

test('a history download never navigates the PiP window and includes every check and the prompt', async t => {
  require('../video-history.js');
  const downloads = [];
  const timers = [];
  const checks = [{ title: 'First', result: 'missing' }, { title: 'Second', result: 'found', source: 'Wikidata' }];
  t.mock.method(globalThis, 'setTimeout', callback => timers.push(callback));
  const { elements } = mountVideoMenu(t, { exportChecks: async () => checks }, name => {
    const element = createElement();
    if (name === 'a') element.click = () => downloads.push({ topLevel: true });
    if (name === 'iframe') {
      element.contentDocument = { createElement: () => ({
        click() { downloads.push({ topLevel: false, url: this.href, filename: this.download }); },
      }) };
      element.remove = () => { element.isConnected = false; };
    }
    return element;
  });
  elements.find(e => e.className === 'plc-video-history').hidden = false;
  const button = elements.find(e => e.dataset.action === 'exportChecks');
  button.dispatchEvent({ type: 'click', isTrusted: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].topLevel, false, 'Zen closes PiP on top-level downloads');
  assert.match(downloads[0].filename, /^plex-video-checks-.*\.json$/);
  const data = await (await fetch(downloads[0].url)).json();
  assert.deepEqual(data.checks, checks);
  assert.equal(data.catalog, 'TheAudioDB');
  assert.equal(data.fallbackCatalog, 'Wikidata');
  assert.match(data.curationPrompt, /Wikidata/);
  assert.equal(data.curationPrompt, globalThis.PlexLyricsPipVideoHistory.curationPrompt);
  timers.forEach(callback => callback());
  assert.equal(elements.find(e => e.contentDocument).isConnected, false);
});

test('seek slider ignores keyboard-generated clicks and preserves pointer seeking', () => {
  const { pipDocument } = createPipDocument();
  const created = [];
  const makeElement = pipDocument.createElement;
  pipDocument.createElement = (...args) => {
    const element = makeElement(...args);
    created.push(element);
    return element;
  };
  pipDocument.createElementNS = (_namespace, name) => pipDocument.createElement(name);
  pipDocument.head = createElement();
  pipDocument.addEventListener = () => {};
  const previousDocument = globalThis.document;
  globalThis.document = { documentElement: { lang: 'en' } };
  const seeks = [];
  const keys = [];
  try {
    const view = pipViewModule.create({
      document: pipDocument, closed: false, requestAnimationFrame: () => 1,
    }, {
      seekPlaybackToFraction: (fraction) => seeks.push(fraction),
      seekPlaybackByKey: (key) => keys.push(key),
    });
    view.mount();
    const progress = created.find((element) => element.className === 'plc-progress');
    progress.getBoundingClientRect = () => ({ left: 10, width: 100 });
    progress.dispatchEvent({ type: 'click', currentTarget: progress, detail: 0, clientX: 0 });
    assert.deepEqual(seeks, [], 'Enter/Space must not reset playback');
    progress.dispatchEvent({ type: 'click', currentTarget: progress, detail: 1, clientX: 60 });
    assert.deepEqual(seeks, [0.5]);
    progress.dispatchEvent({ type: 'keydown', key: 'ArrowRight', preventDefault() {} });
    assert.deepEqual(keys, ['ArrowRight']);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('late React timestamps enable seeking and stale lyric clicks cannot seek a changed track', () => {
  const span = createElement();
  span.textContent = 'A lyric from the current song';
  const row = createElement();
  row.classList.push('AudioVideoLyrics-isLineSelected-demo');
  row.querySelector = () => span;
  const scroller = createElement({ left: 0, top: 0, width: 300, height: 500 });
  scroller.querySelector = () => row;
  scroller.querySelectorAll = () => [row];
  const audio = { duration: 180, currentTime: 60, paused: true };
  const document = {
    querySelector() { return null; },
    querySelectorAll(selector) {
      if (selector === 'audio, video') return [audio];
      if (selector.includes('AudioVideoLyrics-scroller')) return [scroller];
      return [];
    },
  };
  const { source } = createAdapterHarness(document);
  assert.equal(source.createLyricsSnapshot().lines[0].seekable, false);
  // Plex can attach timing props after the lyric DOM is already visible.
  row.__reactFiber$fixture = {
    memoizedProps: { lines: [{ startOffset: 12000, spans: [{ text: span.textContent }] }] },
  };
  const ready = source.createLyricsSnapshot();
  assert.equal(ready.lines[0].seekable, true);
  assert.equal(ready.lines[0].startTime, 12);
  assert.equal(ready.statusText, 'Timed lyrics from Plex');
  const displayedHash = pipCore.hashText(span.textContent);
  source.seekToLyricLine(0, displayedHash);
  assert.equal(audio.currentTime, 11.5);
  assert.equal(audio.paused, true);
  span.textContent = 'The next song has replaced these lyrics';
  audio.currentTime = 2;
  source.seekToLyricLine(0, displayedHash);
  assert.equal(audio.currentTime, 2, 'a click on the previous snapshot must not seek the next song');
});
