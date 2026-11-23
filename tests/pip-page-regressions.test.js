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
    contains(child) { return this === child || this.children.some((el) => el === child || el.contains?.(child)); },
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

function createQueueHarness() {
  // The real Redux selector contract is recorded in docs/dj-queue-source.md.
  const track = (title, artist) => ({ type: 'track', title, grandparentTitle: artist });
  const state = { ui: { audioVideoPlayer: { isOpen: true, playQueue: {
    playQueueItems: ['queue:a', 'queue:b', 'queue:c'], currentIndex: 0,
    playQueueSelectedItemID: 'a', length: 3, repeat: false,
  } } }, entities: {
    playQueueItems: Object.fromEntries(['a', 'b', 'c'].map((id) => [`queue:${id}`, { playQueueItemID: id, metadataItem: `track:${id}` }])),
    metadataItems: { 'track:a': track('Float On', 'Modest Mouse'), 'track:b': track('Enter Sandman', 'Metallica'),
      'track:c': track('One', 'Metallica') },
  } };
  let reads = 0;
  const store = { getState() { reads++; return state; } };
  const anchor = createElement();
  anchor.__reactFiber$queue = { memoizedProps: {}, return: { memoizedProps: { store }, return: null } };
  const document = { querySelector: (selector) => selector === '[data-testid="playerControlsContainer"]' ? anchor : null };
  const metadata = { title: 'Float On', artist: 'Modest Mouse' };
  const h = createAdapterHarness(document, { mediaSession: { metadata } });
  return { ...h, state, anchor, metadata, queue: state.ui.audioVideoPlayer.playQueue, store, get reads() { return reads; } };
}

test('DJ reads the existing ordered Plex playback queue without UI actions or store serialization', () => {
  const h = createQueueHarness();
  h.anchor.__reactFiber$queue = { memoizedProps: { store: { getState: () => ({ positionMilliseconds: 42000 }) } },
    return: h.anchor.__reactFiber$queue };
  Object.defineProperty(h.state, 'user', { get() { throw new Error('Unrelated/private state must stay unread'); } });
  assert.deepEqual(h.source.getDjUpcomingSnapshot(), { title: 'Enter Sandman', artist: 'Metallica' });
  h.queue.playQueueItems = ['queue:a', 'queue:c', 'queue:b'];
  h.queue.playQueueShuffled = true;
  assert.deepEqual(h.source.getDjUpcomingSnapshot(), { title: 'One', artist: 'Metallica' });
  h.state.entities.metadataItems['track:c'].originalTitle = 'Actual Track Artist';
  assert.equal(h.source.getDjUpcomingSnapshot().artist, 'Actual Track Artist');
  h.queue.currentIndex = 2; h.queue.playQueueSelectedItemID = 'b';
  Object.assign(h.metadata, { title: 'Enter Sandman', artist: 'Metallica' });
  assert.equal(h.source.getDjUpcomingSnapshot(), null);
  h.queue.repeat = true;
  assert.equal(h.source.getDjUpcomingSnapshot().title, 'Float On');
  h.queue.length = 5;
  assert.equal(h.source.getDjUpcomingSnapshot(), null, 'an unloaded queue window never wraps');
});

test('DJ queue reads reject stale, incomplete, pending and unsupported playback state', () => {
  for (const change of [
    (h) => { h.metadata.title = 'Another song'; },
    (h) => { h.metadata.artist = ''; },
    (h) => { h.queue.playQueueSelectedItemID = 'b'; },
    (h) => { delete h.queue.playQueueSelectedItemID; delete h.state.entities.playQueueItems['queue:a'].playQueueItemID; },
    (h) => { h.queue.playQueueSelectedItemID = ''; h.state.entities.playQueueItems['queue:a'].playQueueItemID = ''; },
    (h) => { h.queue.currentIndex = -1; },
    (h) => { h.queue.isUpdatePending = true; },
    (h) => { h.state.ui.audioVideoPlayer.isPlayQueueLoading = true; },
    (h) => { h.state.ui.audioVideoPlayer.isOpen = false; },
    (h) => { h.state.ui.audioVideoPlayer.repeatOne = true; },
    (h) => { delete h.state.entities.metadataItems['track:b']; },
    (h) => { h.state.entities.metadataItems['track:b'].type = 'movie'; },
    (h) => { h.state.entities.playQueueItems['queue:b'].advertisement = true; },
    (h) => { h.anchor.isConnected = false; },
    (h) => { h.store.getState = () => { throw new Error('rendering'); }; },
  ]) {
    const h = createQueueHarness(); change(h);
    assert.equal(h.source.getDjUpcomingSnapshot(), null);
  }
  const h = createQueueHarness();
  let chain = h.anchor.__reactFiber$queue;
  for (let i = 0; i < 85; i++) chain = { memoizedProps: {}, return: chain };
  h.anchor.__reactFiber$queue = chain;
  assert.equal(h.source.getDjUpcomingSnapshot(), null);
  assert.equal(h.reads, 0, 'ancestor search is bounded');
  chain.return = chain;
  assert.equal(h.source.getDjUpcomingSnapshot(), null, 'cycles cannot hang a refresh');
});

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

function createMountedViewHarness(source = {}, handlers = {}) {
  const { pipDocument } = createPipDocument();
  const created = [];
  const makeElement = pipDocument.createElement;
  pipDocument.createElement = (...args) => {
    const element = makeElement(...args);
    element.focus = () => { if (!element.disabled) pipDocument.activeElement = element; };
    created.push(element);
    return element;
  };
  pipDocument.createElementNS = (_namespace, name) => pipDocument.createElement(name);
  pipDocument.head = createElement();
  const documentListeners = new Map();
  pipDocument.addEventListener = (type, fn) => documentListeners.set(type, fn);
  const previousDocument = globalThis.document;
  globalThis.document = { documentElement: { lang: 'en' } };
  try {
    const view = pipViewModule.create({
      document: pipDocument, closed: false, requestAnimationFrame: () => 1,
    }, source, handlers);
    view.mount();
    return { view, created, documentListeners, pipDocument };
  } finally {
    globalThis.document = previousDocument;
  }
}

test('seek slider ignores keyboard-generated clicks and preserves pointer seeking', () => {
  const seeks = [];
  const keys = [];
  const { created } = createMountedViewHarness({
    seekPlaybackToFraction: (fraction) => seeks.push(fraction),
    seekPlaybackByKey: (key) => keys.push(key),
  });
  const progress = created.find((element) => element.className === 'plc-progress');
  progress.getBoundingClientRect = () => ({ left: 10, width: 100 });
  progress.dispatchEvent({ type: 'click', currentTarget: progress, detail: 0, clientX: 0 });
  assert.deepEqual(seeks, [], 'Enter/Space must not reset playback');
  progress.dispatchEvent({ type: 'click', currentTarget: progress, detail: 1, clientX: 60 });
  assert.deepEqual(seeks, [0.5]);
  progress.dispatchEvent({ type: 'keydown', key: 'ArrowRight', preventDefault() {} });
  assert.deepEqual(keys, ['ArrowRight']);
});

function createVoicePickerHarness() {
  const choices = [];
  const { view, created } = createMountedViewHarness({}, { changeDjVoice: (value) => choices.push(value) });
  const picker = created.find((element) => element.id === 'plc-dj-voice');
  const status = {
    voiceChoice: 'samantha', voiceId: 'samantha', voice: 'Samantha', voiceLang: 'en-US',
    canPreview: true, hasBuiltInVoices: true,
    voices: [
      { id: 'samantha', name: 'Samantha', lang: 'en-US', matchesLanguage: true },
      { id: 'kokoro:am_puck', name: 'Puck', lang: 'en-US', builtIn: true, featured: true },
    ],
  };
  view.updateDjStatus(status);
  return { view, picker, status, choices };
}

function createDraftEditorHarness() {
  const calls = [];
  const song = { title: 'Captured song', artist: 'Captured artist' };
  let status = { canEdit: true, canPreview: true, songText: 'Saved song text.', artistText: 'Saved artist text.' };
  let h;
  const handlers = {
    getDjText(kind, target) { calls.push(['read', kind, { ...target }]); return `Saved ${kind} text.`; },
    hearDjDraft(text) { calls.push(['hear', text]); status = { ...status, previewing: true, hearingDraft: true }; h.view.updateDjStatus(status); },
    stopDjDraftPreview() { calls.push(['stopDraft']); status = { ...status, previewing: false, hearingDraft: false }; h?.view.updateDjStatus(status); },
    saveDjText(...args) { calls.push(['save', ...args]); return true; },
  };
  h = createMountedViewHarness({ getNowPlayingSnapshot: () => song }, handlers);
  h.view.updateDjStatus(status);
  const byText = (value) => h.created.find((el) => el.textContent === value);
  const text = h.created.find((el) => el.id === 'plc-dj-text');
  const hear = h.created.find((el) => el.className.includes('plc-dj-hear'));
  const click = (el) => el.dispatchEvent({ type: 'click' });
  return { ...h, calls, song, text, hear, byText, click,
    setStatus(next) { status = { ...status, ...next }; h.view.updateDjStatus(status); },
  };
}

test('Hear draft forwards unsaved text and Save/Remove retain the editor target through metadata and status refreshes', () => {
  for (const kind of ['song', 'artist']) for (const action of ['Save', 'Remove']) {
    const h = createDraftEditorHarness();
    h.click(h.byText(`Edit ${kind} intro…`));
    assert.deepEqual(h.calls.at(-1), ['read', kind, { title: 'Captured song', artist: 'Captured artist' }]);
    assert.equal(h.text.value, `Saved ${kind} text.`);
    h.text.value = '  Unsaved\nverbatim draft.  '; h.text.dispatchEvent({ type: 'input' });
    h.click(h.hear);
    assert.deepEqual(h.calls.at(-1), ['hear', h.text.value]);
    assert.equal(h.calls.some(([name]) => name === 'save'), false);
    assert.equal(h.hear.textContent, 'Stop');
    assert.equal(h.hear.getAttribute('aria-label'), 'Stop draft preview');
    assert.equal(h.byText('Preview intro').disabled, true);
    assert.equal(h.byText('Test voice').disabled, true);
    h.song.title = 'Next song'; h.song.artist = 'Next artist';
    h.setStatus({ songText: 'Other song text.', artistText: 'Other artist text.', canEdit: false });
    assert.equal(h.text.value, '  Unsaved\nverbatim draft.  ', 'refresh never replaces the open draft');
    h.click(h.byText(action));
    assert.deepEqual(h.calls.at(-1), ['save', kind, { title: 'Captured song', artist: 'Captured artist' }, action === 'Save' ? h.text.value : '']);
    assert.equal(h.created.find((el) => el.className === 'plc-dj-editor').hidden, true);
    assert.equal(h.pipDocument.activeElement, h.byText('Intro scripts…'), 'disabled entry buttons cannot receive returning focus');
    h.view.teardown();
  }
});

test('opening an editor reads the captured target even when periodic status still describes the previous song', () => {
  const h = createDraftEditorHarness();
  h.song.title = 'Just arrived'; h.song.artist = 'New artist';
  h.click(h.byText('Edit song intro…'));
  assert.deepEqual(h.calls.at(-1), ['read', 'song', { title: 'Just arrived', artist: 'New artist' }]);
  h.click(h.byText('Save'));
  assert.deepEqual(h.calls.at(-1), ['save', 'song', { title: 'Just arrived', artist: 'New artist' }, 'Saved song text.']);
  h.view.teardown();
});

test('automatic Skip intro is separate from preview Stop and returns focus on every active-intro exit', () => {
  let skips = 0;
  const h = createMountedViewHarness({}, { skipDjIntro: () => skips++ });
  const skip = h.created.find((el) => el.className.includes('plc-dj-skip'));
  const checkbox = h.created.find((el) => el.className === 'plc-dj-enabled');
  assert.equal(skip.type, 'button', 'native button supplies Enter/Space access');
  assert.equal(skip.textContent, 'Skip intro');
  assert.equal(skip.hidden, true);
  assert.equal(skip.disabled, true);
  for (const state of [{ previewing: true }, { previewing: true, testingVoice: true },
    { previewing: true, hearingDraft: true }, { preparing: true }]) {
    h.view.updateDjStatus(state);
    skip.dispatchEvent({ type: 'click' });
    assert.equal(skips, 0, 'preview and background preparation cannot expose automatic Skip');
    assert.equal(skip.hidden, true);
  }
  for (const started of [false, true]) {
    h.view.updateDjStatus({ introActive: true, speakingVoice: started ? 'Heart' : '' });
    assert.equal(skip.hidden, false);
    assert.equal(skip.disabled, false);
    skip.focus(); skip.dispatchEvent({ type: 'click' });
    h.view.updateDjStatus({ introActive: false });
    assert.equal(h.pipDocument.activeElement, checkbox);
    assert.equal(skip.hidden, true);
    skip.dispatchEvent({ type: 'click' });
  }
  assert.equal(skips, 2);
  h.view.teardown();
});

test('frequency and voice precede secondary scripts; closing the level cancels only drafts and retains captured text', () => {
  const h = createDraftEditorHarness();
  const section = h.created.find((el) => el.className === 'plc-dj-section');
  const frequency = h.created.find((el) => el.id === 'plc-dj-frequency');
  const voice = h.created.find((el) => el.id === 'plc-dj-voice');
  const scripts = h.created.find((el) => el.id === 'plc-dj-scripts');
  const disclosure = h.byText('Intro scripts…');
  const menu = h.created.find((el) => el.id === 'plc-layout-menu');
  assert.equal(scripts.hidden, true);
  assert.equal(disclosure.type, 'button');
  assert.equal(disclosure.getAttribute('aria-controls'), scripts.id);
  assert.equal(disclosure.getAttribute('aria-expanded'), 'false');
  const index = (element) => section.children.indexOf(element);
  assert.ok(index(h.created.find((el) => el.children.includes(frequency))) < index(disclosure));
  assert.ok(index(h.created.find((el) => el.children.includes(voice))) < index(disclosure));
  assert.equal(section.children.includes(h.byText('Edit song intro…')), false);
  assert.equal(scripts.children.includes(h.byText('Edit song intro…')), true);
  h.click(disclosure); h.click(h.byText('Edit song intro…'));
  h.text.value = 'Keep this unsaved text.'; h.click(h.hear);
  const before = h.calls.filter(([name]) => name === 'stopDraft').length;
  h.click(disclosure);
  assert.equal(scripts.hidden, true);
  assert.ok(h.calls.filter(([name]) => name === 'stopDraft').length > before);
  h.song.title = 'Replacement'; h.song.artist = 'New artist';
  h.setStatus({ songText: 'Replacement text.' });
  h.click(disclosure);
  assert.equal(h.text.value, 'Keep this unsaved text.');
  assert.equal(disclosure.getAttribute('aria-expanded'), 'true');
  menu.hidden = false;
  h.documentListeners.get('keydown')({ key: 'Escape', target: h.text, preventDefault() {} });
  assert.equal(scripts.hidden, true);
  assert.equal(h.pipDocument.activeElement, disclosure);
  h.click(disclosure); h.click(h.byText('Save'));
  assert.deepEqual(h.calls.at(-1), ['save', 'song', { title: 'Captured song', artist: 'Captured artist' }, 'Keep this unsaved text.']);
  assert.equal(h.pipDocument.activeElement, h.byText('Edit song intro…'));
  h.view.teardown();
});

test('draft validation, Stop, editing, editor switching, cancel, menu dismissal and teardown use draft-only cancellation', () => {
  const h = createDraftEditorHarness();
  const info = h.created.find((el) => el.id === 'plc-dj-draft-info');
  const menu = h.created.find((el) => el.id === 'plc-layout-menu');
  const menuButton = h.created.find((el) => el.className === 'plc-layout-button');
  assert.equal(info.getAttribute('role'), 'status');
  assert.equal(h.text.getAttribute('aria-describedby'), info.id);
  h.click(h.byText('Edit song intro…'));
  for (const value of ['', ' \n ', 'a'.repeat(501)]) {
    h.text.value = value; h.text.dispatchEvent({ type: 'input' });
    assert.equal(h.hear.disabled, true);
    assert.equal(h.text.getAttribute('aria-invalid'), 'true');
    assert.match(info.textContent, value.length > 500 ? /500/ : /Enter text/);
    const before = h.calls.length; h.click(h.hear); assert.equal(h.calls.length, before);
  }
  h.text.value = 'a'.repeat(500); h.text.dispatchEvent({ type: 'input' });
  assert.equal(h.hear.disabled, false);
  assert.equal(h.text.getAttribute('aria-invalid'), 'false');
  h.setStatus({ previewing: true, testingVoice: true });
  assert.equal(h.hear.disabled, true, 'Test voice owns speech');
  h.setStatus({ previewing: false, testingVoice: false });
  h.click(h.hear); h.click(h.hear);
  assert.deepEqual(h.calls.at(-1), ['hear', h.text.value], 'the same action toggles Stop through the DJ');
  for (const dismiss of ['input', 'switch', 'Cancel', 'Save', 'Remove', 'toggle menu', 'Escape', 'outside', 'teardown']) {
    h.setStatus({ hearingDraft: false, previewing: false });
    h.click(h.byText('Edit song intro…')); h.click(h.hear);
    const before = h.calls.filter(([name]) => name === 'stopDraft').length;
    if (dismiss === 'input') h.text.dispatchEvent({ type: 'input' });
    else if (dismiss === 'switch') h.click(h.byText('Edit artist intro…'));
    else if (['Cancel', 'Save', 'Remove'].includes(dismiss)) h.click(h.byText(dismiss));
    else if (dismiss === 'toggle menu') { menu.hidden = false; h.click(menuButton); }
    else if (dismiss === 'Escape') { menu.hidden = false; h.documentListeners.get('keydown')({ key: 'Escape', preventDefault() {} }); }
    else if (dismiss === 'outside') h.documentListeners.get('pointerdown')({ target: {} });
    else h.view.teardown();
    assert.ok(h.calls.filter(([name]) => name === 'stopDraft').length > before, dismiss);
  }
});

test('voice picker preserves a pending selection across periodic status refreshes', () => {
  const { view, picker, status, choices } = createVoicePickerHarness();
  // Native selects may expose the highlighted option before committing a change.
  picker.value = 'kokoro:am_puck';
  view.updateDjStatus(status);
  assert.equal(picker.value, 'kokoro:am_puck', 'refresh must not reset the option being chosen');
  picker.dispatchEvent({ type: 'change' });
  assert.deepEqual(choices, ['kokoro:am_puck']);
  const saved = { ...status, voiceChoice: 'kokoro:am_puck', voiceId: 'kokoro:am_puck', voice: 'Puck' };
  view.updateDjStatus(saved);
  view.updateDjStatus({ ...saved, preparing: true });
  assert.equal(picker.value, 'kokoro:am_puck', 'successful choices survive later speech-status refreshes');
});

test('unchanged voice status does not mutate the native picker tooltip', () => {
  const { view, picker, status } = createVoicePickerHarness();
  let title = picker.title;
  let writes = 0;
  Object.defineProperty(picker, 'title', {
    get: () => title,
    set(value) { title = value; writes++; },
  });
  // Rewriting this attribute dismisses Firefox/Zen's native select popup.
  view.updateDjStatus(status);
  assert.equal(writes, 0, 'periodic refresh must leave an unchanged tooltip alone');
  view.updateDjStatus({ ...status, preparing: true });
  assert.equal(writes, 1, 'a new description should still reach the tooltip');
  view.updateDjStatus({ ...status, preparing: true });
  assert.equal(writes, 1, 'repeated speech status must not keep rewriting the tooltip');
});

test('voice picker reconciles failed saves, external choices, and rebuilt voice lists', () => {
  const { view, picker, status } = createVoicePickerHarness();
  picker.value = 'kokoro:am_puck';
  picker.dispatchEvent({ type: 'change' });
  view.updateDjStatus(status);
  assert.equal(picker.value, 'samantha', 'a failed save must restore the authoritative preference');
  const external = { ...status, voiceChoice: 'kokoro:am_puck', voiceId: 'kokoro:am_puck', voice: 'Puck' };
  view.updateDjStatus(external);
  assert.equal(picker.value, 'kokoro:am_puck', 'choices from another Plex tab remain synchronized');
  const replaceOptions = picker.replaceChildren;
  picker.replaceChildren = function (...options) {
    replaceOptions.call(this, ...options);
    this.value = ''; // A rebuilt native select defaults to its first option.
  };
  view.updateDjStatus({ ...external, voices: [...status.voices,
    { id: 'kokoro:af_bella', name: 'Bella', lang: 'en-US', builtIn: true }],
  });
  assert.equal(picker.value, 'kokoro:am_puck', 'voice enumeration must restore the saved selection');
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

test('DJ adapter reads the active media and scopes event listeners with complete cleanup', () => {
  const media = { duration: 180, currentTime: 179.5, paused: false, ended: false, volume: 0.4, playbackRate: 2, currentSrc: 'track-a' };
  const listeners = new Map();
  const document = {
    querySelectorAll: () => [media], querySelector: () => media,
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type) => listeners.delete(type),
  };
  const { source } = createAdapterHarness(document, { mediaSession: { metadata: { title: 'Song', artist: 'Artist' } } });
  const snapshot = source.getDjPlaybackSnapshot();
  assert.equal(snapshot.title, 'Song');
  assert.equal(snapshot.element, media);
  assert.equal(snapshot.mediaSource, 'track-a');
  assert.equal(snapshot.playbackRate, 2);
  assert.equal(snapshot.currentTime, 179.5);
  const calls = [];
  const stop = source.observeDjPlayback((type) => calls.push(type));
  listeners.get('playing')({ target: {}, type: 'playing' });
  listeners.get('playing')({ target: media, type: 'playing' });
  listeners.get('keydown')({ type: 'keydown', isTrusted: false, key: ' ' });
  listeners.get('keydown')({ type: 'keydown', isTrusted: true, key: ' ', target: { closest: () => ({}) } });
  listeners.get('keydown')({ type: 'keydown', isTrusted: true, key: 'MediaPlayPause' });
  assert.deepEqual(calls, ['playing', 'user']);
  stop();
  assert.equal(listeners.size, 0);
});

test('production Plex Adapter user and media events revoke the DJ pause before Skip or stale completion can resume it', () => {
  globalThis.PlexLyricsPipDjContent = require('../pip-dj-content.js');
  const djModule = require('../pip-dj.js');
  for (const action of ['native pause click', 'native pause key', 'native seeking', 'changed source']) {
    const listeners = new Map();
    const clock = new FakeClock();
    let plays = 0;
    let cancels = 0;
    const media = { duration: 180, currentTime: 100, paused: false, ended: false, seeking: false,
      muted: false, volume: 0.4, currentSrc: 'source-a', playbackRate: 1,
      pause() { this.paused = true; listeners.get('pause')?.({ type: 'pause', target: this }); },
      play() { plays++; this.paused = false; listeners.get('playing')?.({ type: 'playing', target: this }); },
    };
    const pause = createElement({ left: 0, top: 0, width: 40, height: 40 });
    const document = {
      querySelectorAll: (selector) => selector === 'audio, video' ? [media] : [],
      querySelector: (selector) => selector.includes('pauseButton') ? pause : null,
      addEventListener: (type, listener) => listeners.set(type, listener),
      removeEventListener: (type) => listeners.delete(type),
    };
    const metadata = { title: 'First', artist: 'Artist' };
    const { source } = createAdapterHarness(document, { mediaSession: { metadata } });
    const utterances = [];
    const host = { Math, performance: { now: () => 0 }, navigator: { language: 'en-US' },
      localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, removeEventListener() {},
      setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock),
    };
    const synth = { pending: false, speaking: false, paused: false,
      getVoices: () => [{ name: 'Local', voiceURI: 'local', lang: 'en-US', localService: true }],
      addEventListener() {}, removeEventListener() {},
      speak(utterance) { this.pending = true; utterances.push(utterance); },
      cancel() { this.pending = false; cancels++; },
    };
    const dj = djModule.create(host, { speechSynthesis: synth, SpeechSynthesisUtterance: class {} }, source);
    dj.setListeningPreferences({ djTimeChecks: false }); dj.setEnabled(true);
    metadata.title = 'Second'; media.currentTime = 0.05; dj.update();
    assert.equal(dj.status().introActive, true);
    const lateEnd = utterances[0].onend;
    if (action === 'native pause click') listeners.get('click')({ type: 'click', isTrusted: true, target: pause });
    if (action === 'native pause key') listeners.get('keydown')({ type: 'keydown', isTrusted: true, key: 'MediaPlayPause' });
    if (action === 'native seeking') {
      media.seeking = true; listeners.get('seeking')({ type: 'seeking', target: media });
      media.seeking = false; media.currentTime = 0.05;
    }
    if (action === 'changed source') media.currentSrc = 'replacement-source';
    dj.skipIntro(); lateEnd();
    assert.equal(plays, 0, action);
    assert.equal(cancels, 1, action);
    assert.equal(dj.status().introActive, false, action);
    dj.close();
    assert.equal(clock.timers.size, 0);
    assert.equal(listeners.size, 0);
  }
});
