const assert = require('node:assert/strict');
const test = require('node:test');

const pipControllerModule = require('../pip-controller.js');
const pipCore = require('../pip-core.js');
const plexAdapterModule = require('../plex-adapter.js');

class FakeClock {
  constructor() {
    this.now = 0;
    this.nextId = 1;
    this.timers = new Map();
  }

  setTimeout(callback, delay = 0) {
    const id = this.nextId++;
    this.timers.set(id, { callback, due: this.now + Number(delay), interval: 0 });
    return id;
  }

  setInterval(callback, delay = 0) {
    const id = this.nextId++;
    const interval = Number(delay);
    this.timers.set(id, { callback, due: this.now + interval, interval });
    return id;
  }

  clearTimeout(id) {
    this.timers.delete(id);
  }

  tick(milliseconds) {
    const target = this.now + milliseconds;
    while (true) {
      let nextId = null;
      let nextTimer = null;
      for (const [id, timer] of this.timers) {
        if (timer.due <= target && (!nextTimer || timer.due < nextTimer.due)) {
          nextId = id;
          nextTimer = timer;
        }
      }
      if (!nextTimer) {
        break;
      }
      this.now = nextTimer.due;
      if (nextTimer.interval > 0) {
        nextTimer.due += nextTimer.interval;
      } else {
        this.timers.delete(nextId);
      }
      nextTimer.callback();
    }
    this.now = target;
  }
}

function runSchedulerScenario() {
  const clock = new FakeClock();
  let observerCallback = null;
  let observerOptions = null;
  let updateChecks = 0;

  class FakeMutationObserver {
    constructor(callback) {
      observerCallback = callback;
    }

    observe(_target, options) {
      observerOptions = options;
    }
  }

  const document = {
    documentElement: {},
    title: '',
    getElementById() {
      updateChecks += 1;
      return null;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  const window = {
    MutationObserver: FakeMutationObserver,
    PlexLyricsPipController: pipControllerModule,
    PlexLyricsPipCore: pipCore,
    PlexLyricsPipPlexAdapter: plexAdapterModule,
    PlexLyricsPipView: { create() { throw new Error('PiP should not open in this scenario'); } },
    addEventListener() {},
    clearInterval: clock.clearTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
    document,
    location: { hostname: 'example.test' },
    localStorage: {
      getItem() {
        return null;
      },
      removeItem() {},
      setItem() {},
    },
    navigator: {},
    setInterval: clock.setInterval.bind(clock),
    setTimeout: clock.setTimeout.bind(clock),
  };

  pipControllerModule.create(window).start();

  const emitAttributeMutation = (attributeName) => {
    if (observerOptions.attributeFilter.includes(attributeName)) {
      observerCallback([{ attributeName, type: 'attributes' }]);
    }
  };

  for (let elapsed = 0; elapsed < 1000; elapsed += 50) {
    emitAttributeMutation('aria-valuenow');
    clock.tick(50);
  }
  const checksDuringPlayback = updateChecks;
  clock.tick(101);

  return {
    checksAfterPlaybackSettles: updateChecks,
    checksDuringPlayback,
    observedAttributes: observerOptions.attributeFilter,
  };
}

test('continuous playback value mutations do not starve lyrics updates', () => {
  const current = runSchedulerScenario();

  assert.ok(
    !current.observedAttributes.includes('aria-valuenow'),
    'the global observer should ignore Plex playback-position changes',
  );
  assert.deepEqual(
    Array.from(current.observedAttributes),
    ['class', 'aria-pressed', 'aria-selected', 'data-selected'],
    'only state changes that can alter controls or lyrics should trigger global mutation updates',
  );
  assert.ok(current.checksDuringPlayback > 0, 'current build should keep updating during playback');
  assert.ok(
    current.checksAfterPlaybackSettles >= current.checksDuringPlayback,
    'updates should continue after playback value mutations settle',
  );
});
