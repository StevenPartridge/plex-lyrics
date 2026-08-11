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
  return {
    attributes,
    children: [],
    classList: [],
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
