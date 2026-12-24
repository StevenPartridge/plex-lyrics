const assert = require('node:assert/strict');
const test = require('node:test');
const FakeClock = require('./helpers/fake-clock.js');
require('../video-library.js');
require('../youtube-frame.js');
require('../pip-video.js');

const origin = 'https://www.youtube-nocookie.com';
const first = Object.freeze({ id: 'IeTybKL1pM4', title: 'First' });
const second = Object.freeze({ id: 'M7lc1UVf-VE', title: 'Second' });

function fixture(width = 320, connect = true) {
  const clock = new FakeClock();
  const frames = [];
  const panels = [];
  const events = [];
  const doc = new EventTarget();
  doc.createElement = tag => {
    const node = Object.assign(new EventTarget(), {
      ownerDocument: doc, style: {}, children: [], clientWidth: width, clientHeight: 300,
      setAttribute() {}, focus() { this.focused = true; }, remove() { this.removed = true; },
      append(...nodes) { this.children.push(...nodes); }, appendChild(child) { this.children.push(child); if (connect) child.connect?.(); },
    });
    if (tag === 'iframe') {
      const frame = { node, commands: [] };
      node.getBoundingClientRect = () => ({
        left: 0, top: 0, right: node.clientWidth, bottom: node.clientHeight,
        width: node.clientWidth, height: node.clientHeight,
      });
      node.contentWindow = { 0: {
        location: { replace(url) { frame.url = new URL(url); } },
      } };
      frame.port = {
        postMessage(data) {
          if (data.event === 'mount') {
            frame.src = data.url;
            this.onmessage({ data: { event: 'mounted' } });
          } else if (data.func) frame.commands.push(data);
        },
        close() { this.closed = true; },
      };
      node.connect = (source = node.contentWindow, origin = 'null') => {
        pip.dispatchEvent(Object.assign(new Event('message'), {
          origin, source, ports: [frame.port], data: 'plex-lyrics-player',
        }));
      };
      frames.push(frame);
    }
    if (tag === 'section') panels.push(node);
    return node;
  };
  doc.body = doc.createElement('body');
  const lyrics = doc.createElement('section'); panels.pop();
  doc.querySelector = sel => sel === '.plc-pip-shell' ? doc.body : lyrics;
  const pip = Object.assign(new EventTarget(), { document: doc, innerWidth: width, innerHeight: 600 });
  const host = Object.assign(new EventTarget(), {
    location: { origin: 'https://app.plex.tv' },
    setInterval: clock.setInterval.bind(clock), clearInterval: clock.clearTimeout.bind(clock),
    setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock),
  });
  const callbacks = Object.fromEntries(['ready', 'playing', 'ended', 'blocked', 'error', 'returnToPlex']
    .map(key => [key, video => events.push({ key, video })]));
  const player = globalThis.PlexLyricsPipVideo.createQueuedPlayer(host, pip, callbacks);
  function message(event, info, frame = frames.at(-1)) {
    if (event === 'sample') {
      if (info.playerState === undefined) info = { ...frame.sample, ...info };
      if (info.id) info = { ...info, url: 'https://www.youtube.com/watch?v=' + info.id };
      if (info.id && frame.port.onmessage) frame.sample = info;
    }
    frame.port.onmessage?.({ data: { event, info } });
  }
  function state(video, playerState, currentTime = 0) {
    message('sample', { id: video.id, playerState, currentTime, muted: false, volume: 50 });
  }
  return { clock, doc, pip, frames, panels, lyrics, player, events, message, state, callbacks };
}

function playingFirst() {
  const h = fixture();
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
  h.state(first, 1, 0.01); h.message('sample', { currentTime: 0.3 });
  return h;
}

test('an unidentified sample cannot overwrite the selected clock or volume', () => {
  const h = playingFirst();
  const before = h.player.playback();
  h.message('sample', { playerState: 1, currentTime: 888, duration: 999, muted: true, volume: 0 });
  assert.deepEqual(h.player.playback(), before);
  h.player.destroy();
});

test('a still-playing frame must remain visible between resize events', () => {
  const h = playingFirst();
  h.frames[0].node.checkVisibility = () => false;
  h.state(first, 1, 1);
  assert.equal(h.frames[0].node.removed, true);
  assert.deepEqual(h.events.at(-1), { key: 'error', video: first });
  assert.equal(h.clock.timers.size, 0);
});

test('the active YouTube embed identifies its source and keeps native controls enabled', () => {
  const h = playingFirst();
  const { node, url } = h.frames[0];
  assert.equal(url.origin, origin);
  assert.equal(url.searchParams.get('origin'), 'null');
  assert.equal(url.searchParams.get('widget_referrer'), 'https://app.plex.tv');
  assert.equal(h.frames[0].src, url.href);
  assert.match(node.src, /^data:text\/html/);
  assert.ok(!decodeURIComponent(node.src).includes(first.id));
  assert.equal(node.referrerPolicy, 'strict-origin-when-cross-origin');
  assert.equal(url.searchParams.get('controls'), '1');
  assert.equal(url.searchParams.get('autoplay'), '0');
  assert.match(node.title, /YouTube/);
  assert.equal(h.panels[0].children[1].children[0].textContent, 'YouTube');
  h.player.destroy();
});

test('no frame before a cue, only the isolated frame can connect, and cancellation closes the port', () => {
  const h = fixture(320, false);
  assert.equal(h.frames.length, 0);
  h.player.cue(first);
  const frame = h.frames[0];
  frame.node.connect({});
  frame.node.connect(frame.node.contentWindow, 'https://elsewhere.example');
  assert.equal(frame.url, undefined);
  frame.node.connect();
  assert.equal(frame.url.pathname, '/embed/' + first.id);
  h.player.clear();
  assert.equal(frame.port.closed, true);
  assert.equal(frame.node.removed, true);
  h.message('ready'); h.state(first, 5);
  assert.deepEqual(h.events, []);
  assert.equal(h.clock.timers.size, 0);
});

test('two slow cues can start automatically, including a reused player', () => {
  const h = fixture();
  for (const video of [first, second]) {
    h.player.cue(video);
    h.clock.tick(13000);
    if (video === first) h.message('ready');
    h.state(video, 5);
    assert.deepEqual(h.events.at(-1), { key: 'ready', video });
    h.player.play();
    h.state(video, 1, 0.01);
    h.message('sample', { currentTime: 0.3 });
    assert.deepEqual(h.events.at(-1), { key: 'playing', video });
    assert.equal(h.lyrics.style.visibility, 'hidden');
    h.state(video, 0);
  }
  assert.equal(h.frames.length, 1);
  h.player.destroy();
  assert.equal(h.clock.timers.size, 0);
});

test('pagehide and timeouts during startup ignore a late API handshake', () => {
  for (const during of ['pagehide', 'timeout']) {
    const h = fixture(320, false);
    h.player.cue(first);
    if (during === 'pagehide') h.pip.dispatchEvent(new Event('pagehide'));
    else h.clock.tick(20000);
    const frame = h.frames[0];
    frame.node.connect();
    assert.equal(frame.url, undefined);
    assert.equal(frame.node.removed, true);
    assert.deepEqual(h.events.map(e => e.key), during === 'timeout' ? ['error'] : []);
    assert.equal(h.clock.timers.size, 0);
  }
});

test('hidden playback cannot start, even before the API identifies the upload', () => {
  const h = fixture();
  h.player.cue(first);
  h.message('sample', { playerState: 1 });
  assert.equal(h.frames[0].node.removed, true);
  assert.deepEqual(h.events, [{ key: 'error', video: first }]);
  assert.equal(h.clock.timers.size, 0);
});

test('preparation needs CUED for the exact upload and never starts playback or takes focus', () => {
  const h = fixture();
  h.player.cue(first);
  assert.equal(h.frames[0].url.pathname, '/embed/' + first.id);
  assert.equal(h.frames[0].url.searchParams.get('autoplay'), '0');
  assert.equal(h.panels[0].inert, true);
  const back = h.panels[0].children[1].children[1];
  assert.equal(back.focused, undefined);
  h.player.play();
  h.message('ready');
  h.state(second, 5);
  h.message('sample', { playerState: 5 });
  h.message('sample', { playerState: 5, url: 'https://elsewhere.example/watch?v=' + first.id });
  assert.deepEqual(h.events, []);
  h.state(first, 5);
  h.state(first, 5);
  assert.deepEqual(h.events, [{ key: 'ready', video: first }]);
  assert.equal(h.events[0].video, first);
  assert.ok(!h.frames[0].commands.some(c => c.func === 'playVideo' || c.func === 'loadVideoById'));
  h.player.destroy();
  assert.equal(h.clock.timers.size, 0);
});

test('a different upload cannot play in place of a selected recording', () => {
  const active = playingFirst();
  active.state(second, 1);
  assert.deepEqual(active.events.at(-1), { key: 'error', video: first });
  assert.equal(active.player.playback(), null);
  assert.equal(active.lyrics.inert, false);
});

test('a native click after a block arms the visible player, and a natural end retains it for a new cue', () => {
  const h = fixture();
  h.player.cue(first);
  h.message('sample', { playerState: 5, id: first.id, muted: false, volume: 50 });
  assert.deepEqual(h.events, []);
  h.message('ready');
  h.player.play();
  assert.equal(h.panels[0].inert, false);
  h.message('blocked');
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'blocked']);
  h.clock.tick(15000);
  assert.equal(h.panels[0].inert, false);
  h.state(first, 1, 0.01);
  h.message('sample', { playerState: 0 });
  assert.equal(h.events.length, 2);
  h.state(first, 1, 0.3);
  assert.equal(h.frames.length, 1, 'preserve the player that received the native click');
  h.state(second, 0);
  h.state(first, 0);
  h.state(first, 0);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'blocked', 'playing', 'ended']);
  assert.ok(h.events.every(e => e.video === first));
  h.player.clear();
  h.player.cue(second);
  assert.equal(h.frames.length, 1);
  assert.deepEqual(h.frames[0].commands.at(-1).args, [{ videoId: second.id, startSeconds: 0 }]);
  h.state(first, 5);
  h.state(first, 0);
  h.state(second, 5);
  h.player.play();
  h.state(second, 1, 0);
  h.message('sample', { currentTime: 0.25 });
  h.message('sample', { playerState: 0 });
  h.state(first, 0);
  assert.equal(h.events.at(-1).key, 'playing');
  h.state(second, 0);
  assert.deepEqual(h.events.slice(4).map(e => e.key), ['ready', 'playing', 'ended']);
  assert.ok(h.events.slice(4).every(e => e.video === second));
  h.player.destroy();
});

test('a blocked upload can wait for a gesture but a native or PiP retry has a fresh startup deadline', () => {
  for (const [gesture, state, limit, reason] of [
    ['native', 3, 15000, 'buffering_timeout'],
    ['native', 1, 5000, 'startup_timeout'],
    ['PiP', 3, 15000, 'buffering_timeout'],
    ['PiP', undefined, 10000, 'startup_timeout'],
  ]) {
    const h = fixture();
    const failures = [];
    h.callbacks.error = (video, reason) => failures.push([video, reason]);
    h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
    h.message('blocked');
    h.clock.tick(120000);
    assert.deepEqual(failures, []);
    if (gesture === 'PiP') {
      h.player.control('playPause');
      assert.equal(h.frames[0].commands.at(-1).func, 'playVideo');
    }
    if (state) h.state(first, state, 0.2);
    h.clock.tick(limit - 1);
    if (state) h.state(first, state, 0.2);
    assert.deepEqual(failures, []);
    h.clock.tick(1);
    assert.deepEqual(failures, [[first, reason]], gesture);
    assert.equal(h.player.playback(), null);
    assert.equal(h.frames[0].node.removed, true);
  }
});

test('returning or cancelling active playback discards its frame and late messages', () => {
  const h = fixture();
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
  const old = h.frames[0];
  h.panels[0].children[1].children[1].dispatchEvent(new Event('click'));
  assert.equal(h.events.at(-1).key, 'returnToPlex');
  assert.equal(h.events.at(-1).video, first);
  assert.equal(old.node.removed, true);
  h.player.cue(second);
  h.message('ready');
  h.state(second, 5);
  h.player.play();
  h.message('sample', { id: second.id, playerState: 0 }, old);
  h.message('blocked', undefined, old);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'returnToPlex', 'ready']);
  h.player.clear();
  assert.equal(h.frames[1].node.removed, true);
  h.player.destroy(); h.player.destroy(); h.player.cue(first);
  assert.equal(h.frames.length, 2);
});

test('only confirmed removal or embed restrictions mark a video unplayable', () => {
  for (const code of [100, 101, 150, 153, 5, undefined]) {
    const h = fixture();
    let reason;
    h.callbacks.error = (video, cause) => { reason = cause; assert.equal(video, first); };
    h.player.cue(first);
    h.message('error', code);
    assert.equal(reason, [100, 101, 150].includes(code) ? 'unplayable' : undefined);
    assert.equal(h.frames[0].node.removed, true);
  }
});

test('a delayed response to Play can still start, with or without a buffering event', () => {
  for (const buffering of [false, true]) {
    const h = fixture();
    h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
    if (buffering) h.state(first, -1);
    h.clock.tick(7000);
    assert.deepEqual(h.events.map(event => event.key), ['ready']);
    if (buffering) {
      h.state(first, 3);
      h.clock.tick(6000);
    }
    h.state(first, 1, 0.01);
    h.message('sample', { currentTime: 0.3 });
    assert.deepEqual(h.events.at(-1), { key: 'playing', video: first });
    assert.equal(h.frames[0].commands.filter(cmd => cmd.func === 'playVideo').length, 1);
    h.player.destroy();
    assert.equal(h.clock.timers.size, 0);
  }
});

test('a buffering upload can start after four seconds and still needs a moving clock', () => {
  const h = fixture();
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
  // Zen delivered BUFFERING, then only volume updates until the first frame.
  h.state(first, -1);
  h.state(first, 3);
  h.message('sample', { muted: false, volume: 100 });
  h.clock.tick(11000);
  assert.deepEqual(h.events.map(e => e.key), ['ready']);
  assert.equal(h.panels[0].inert, false);
  const status = h.panels[0].children[1].children[0];
  assert.equal(status.textContent, 'Buffering…');
  h.state(first, 1, 0.016);
  h.message('sample', { currentTime: 0.016 });
  assert.equal(h.events.length, 1);
  h.clock.tick(280);
  h.message('sample', { currentTime: 0.297 });
  assert.equal(status.textContent, 'YouTube');
  h.clock.tick(6000);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
  h.player.destroy();
});

test('repeated buffering has a hard startup limit and late playback cannot reclaim the song', () => {
  const h = fixture();
  const failures = [];
  h.callbacks.error = (video, reason) => failures.push([video, reason]);
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
  for (let i = 0; i < 5; i++) { h.state(first, 3); h.clock.tick(2999); }
  assert.deepEqual(failures, []);
  h.clock.tick(5);
  assert.deepEqual(failures, [[first, 'buffering_timeout']]);
  assert.equal(h.frames[0].node.removed, true);
  h.state(first, 1); h.state(first, 1, 0.3); h.state(first, 0);
  assert.deepEqual(h.events.map(e => e.key), ['ready']);
  assert.equal(h.clock.timers.size, 0);
});

test('unrelated buffering cannot extend startup, but a first frame at the deadline gets a clock sample', () => {
  const h = fixture();
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
  h.state(second, 3);
  h.message('sample', { playerState: 3 });
  h.clock.tick(10000);
  assert.equal(h.events.at(-1).key, 'error');
  h.player.cue(second); h.message('ready'); h.state(second, 5); h.player.play();
  h.clock.tick(9990);
  h.state(second, 1, 0.01);
  h.clock.tick(280);
  h.message('sample', { currentTime: 0.29 });
  assert.equal(h.events.at(-1).key, 'playing');
  h.player.destroy();
});

test('returning to Plex during a slow start cancels both playback and its timeout', () => {
  const h = fixture();
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
  h.state(first, 3);
  h.clock.tick(5000);
  h.panels[0].children[1].children[1].dispatchEvent(new Event('click'));
  h.clock.tick(20000);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'returnToPlex']);
  assert.equal(h.frames[0].node.removed, true);
  assert.equal(h.clock.timers.size, 0);
});

test('silent or stalled starts, cue timeouts, and embed errors return control', () => {
  for (const phase of ['cue', 'startup', 'muted', 'error']) {
    const h = fixture();
    h.player.cue(first);
    if (phase !== 'cue') {
      h.message('ready'); h.state(first, 5); h.player.play();
      if (phase === 'error') h.message('error', 150);
      if (phase === 'muted') {
        h.state(first, 1);
        h.message('sample', { currentTime: 0.3, muted: true });
      }
    }
    h.clock.tick(phase === 'cue' ? 20000 : 11000);
    assert.ok(!h.events.some(e => e.key === 'playing' || e.key === 'ended'));
    assert.equal(h.events.at(-1).key, 'error');
    assert.equal(h.events.at(-1).video, first);
    assert.equal(h.frames[0].node.removed, true);
    assert.equal(h.clock.timers.size, 0);
  }
});

test('small, hidden, or prematurely playing embeds fail before a handoff can complete', () => {
  const small = fixture(199);
  small.player.cue(first);
  assert.equal(small.frames.length, 0);
  assert.deepEqual(small.events, [{ key: 'error', video: first }]);
  for (const during of ['preload', 'resize', 'hide']) {
    const h = fixture();
    h.player.cue(first); h.message('ready'); h.state(first, 5);
    if (during === 'preload') h.state(first, 1);
    if (during === 'resize') {
      h.panels[0].children[0].clientHeight = 199;
      h.pip.dispatchEvent(new Event('resize'));
    }
    if (during === 'hide') {
      h.player.play();
      h.doc.hidden = true;
      h.doc.dispatchEvent(new Event('visibilitychange'));
    }
    assert.equal(h.events.at(-1).key, 'error');
    assert.equal(h.frames[0].node.removed, true);
  }
});

test('scripted playback requires a visible 200 × 200 iframe with more than half its area on screen', () => {
  for (const condition of ['cropped', 'hidden', 'small', 'visible']) {
    const h = fixture();
    h.player.cue(first); h.message('ready'); h.state(first, 5);
    const { node, commands } = h.frames[0];
    node.clientWidth = 200;
    node.clientHeight = condition === 'small' ? 199 : 200;
    node.checkVisibility = () => condition !== 'hidden';
    // Half of the player is below the viewport boundary at top = 500.
    const top = condition === 'cropped' ? 500 : 499;
    const rect = node.getBoundingClientRect();
    node.getBoundingClientRect = () => ({ ...rect, top, bottom: top + rect.height });
    h.player.play();
    assert.equal(commands.some(c => c.func === 'playVideo'), condition === 'visible', condition);
    if (condition !== 'visible') {
      assert.equal(h.events.at(-1).key, 'error');
      assert.equal(node.removed, true);
      assert.equal(h.lyrics.inert, false);
    }
    h.player.destroy();
  }
});

test('a retry or resume cannot restart a YouTube player that left the PiP viewport', () => {
  for (const action of ['PiP retry', 'native retry', 'paused resume', 'resize']) {
    const h = fixture();
    h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
    if (action.includes('retry')) h.message('blocked');
    else {
      h.state(first, 1, 0.2); h.state(first, 1, 0.5); h.state(first, 2, 0.5);
    }
    const { node, commands } = h.frames[0];
    h.pip.innerWidth = 140;
    if (action === 'native retry') h.state(first, 3);
    else if (action === 'resize') h.pip.dispatchEvent(new Event('resize'));
    else assert.equal(h.player.control('playPause'), true, 'consume the gesture without toggling Plex');
    assert.equal(commands.filter(c => c.func === 'playVideo').length, 1, action);
    assert.equal(h.events.at(-1).key, 'error', action);
    assert.equal(node.removed, true, action);
    assert.equal(h.clock.timers.size, 0);
    h.player.destroy();
  }
});

test('only a blocked or silent start asks for a direct gesture in the selected video', () => {
  const h = fixture();
  h.player.cue(first);
  h.message('ready');
  h.state(first, 5);
  assert.equal(h.panels[0].inert, true);
  h.player.play();
  const [status, back] = h.panels[0].children[1].children;
  assert.equal(status.textContent, 'YouTube');
  h.message('blocked');
  assert.equal(status.textContent, 'Press Play in the YouTube video.');
  assert.equal(back.textContent, 'Return to Plex');
  h.message('sample', { playerState: 1, id: first.id, currentTime: 0.01, muted: true });
  assert.equal(status.textContent, 'Unmute the YouTube video for sound.');
  h.message('sample', { currentTime: 0.5, muted: false });
  assert.equal(status.textContent, 'YouTube');
  assert.deepEqual(h.events.map(event => event.key), ['ready', 'blocked', 'playing']);
  h.player.destroy();
});

test('unmuting a silent start without an autoplay block keeps the same iframe for the next upload', () => {
  const h = fixture();
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
  h.message('sample', { playerState: 1, id: first.id, currentTime: 0.1, muted: true });
  const status = h.panels[0].children[1].children[0];
  assert.equal(status.textContent, 'Unmute the YouTube video for sound.');
  h.message('sample', { currentTime: 0.4, muted: false });
  assert.deepEqual(h.events.map(event => event.key), ['ready', 'playing']);
  assert.equal(status.textContent, 'YouTube');
  assert.equal(h.frames.length, 1);
  h.state(first, 0);
  h.player.clear();
  h.player.cue(second);
  assert.equal(h.frames.length, 1);
  assert.equal(h.frames[0].commands.at(-1).func, 'cueVideoById');
  assert.deepEqual(h.frames[0].commands.at(-1).args, [{ videoId: second.id, startSeconds: 0 }]);
  h.state(second, 5); h.player.play(); h.state(second, 1, 0.1); h.state(second, 1, 0.4);
  assert.deepEqual(h.events.map(event => event.key), ['ready', 'playing', 'ended', 'ready', 'playing']);
  h.player.destroy();
  assert.equal(h.clock.timers.size, 0);
});

test('a blocked listener can leave immediately without enabling sound', () => {
  const h = fixture();
  h.player.cue(first);
  h.message('ready');
  h.state(first, 5);
  h.player.play();
  h.message('blocked');
  h.panels[0].children[1].children[1].dispatchEvent(new Event('click'));
  assert.deepEqual(h.events.map(event => event.key), ['ready', 'blocked', 'returnToPlex']);
  assert.equal(h.frames[0].node.removed, true);
  assert.equal(h.clock.timers.size, 0);
});

test('recueing the same upload for another occurrence isolates messages sent by the previous iframe', () => {
  const h = fixture();
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play(); h.state(first, 1);
  h.message('sample', { currentTime: 0.4 }); h.state(first, 0);
  const old = h.frames[0];
  const nextOccurrence = { ...first };
  h.player.clear(); h.player.cue(nextOccurrence); h.message('ready'); h.state(nextOccurrence, 5);
  assert.equal(h.frames.length, 2);
  h.player.play(); h.state(nextOccurrence, 1); h.message('sample', { currentTime: 0.4 });
  h.message('sample', { playerState: 0, id: first.id }, old);
  assert.equal(h.events.at(-1).key, 'playing');
  assert.equal(h.events.at(-1).video, nextOccurrence);
  h.state(nextOccurrence, 0);
  assert.equal(h.events.at(-1).key, 'ended');
  h.player.destroy();
});

test('clock samples confirm playback and repeated stationary samples do not extend a stalled turn', () => {
  const h = fixture();
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
  h.state(first, 1, 0.05); h.state(first, 1, 0.30); h.state(first, 1, 0.60);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
  h.clock.tick(11000);
  h.state(first, 1, 0.60);
  h.clock.tick(1000);
  assert.equal(h.events.at(-1).key, 'error');
  h.state(first, 0);
  assert.ok(!h.events.some(e => e.key === 'ended'));
});

test('alternating PLAYING and BUFFERING cannot extend a frozen playback clock', () => {
  const h = playingFirst();
  const failures = [];
  h.callbacks.error = (video, reason) => failures.push([video, reason]);
  h.state(first, 3, 0.3);
  h.clock.tick(11000); h.state(first, 1, 0.6); // Actual progress on recovery.
  h.clock.tick(4000); h.state(first, 3, 0.6);
  h.clock.tick(4000); h.state(first, 1, 0.6);
  h.clock.tick(3999); h.state(first, 3, 0.6);
  assert.deepEqual(failures, []);
  h.clock.tick(1);
  assert.deepEqual(failures, [[first, 'playback_timeout']]);
  assert.equal(h.player.playback(), null);
  assert.equal(h.clock.timers.size, 0);
});

test('listener pause survives a long wait, resumed progress refreshes the deadline, and buffering is bounded', () => {
  const h = fixture();
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
  h.state(first, 1, 0.05); h.message('sample', { currentTime: 0.30 }); h.state(first, 2, 0.30);
  h.clock.tick(120000);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
  h.state(first, 1, 0.30); h.clock.tick(11000); h.message('sample', { currentTime: 11.25 });
  h.clock.tick(11000);
  assert.equal(h.events.length, 2);
  h.state(first, 3, 11.25); h.clock.tick(11000); h.state(first, 3, 11.25); h.clock.tick(1000);
  assert.equal(h.events.at(-1).key, 'error');
  h.player.destroy();
});

test('a near-end Mic Check seek that stays in BUFFERING releases the held track without advancing', () => {
  const h = fixture();
  const video = { id: 'HHkZ6wiL0yo', title: 'Mic Check' };
  h.player.cue(video); h.message('ready'); h.state(video, 5); h.player.play();
  h.state(video, 1, 0.01039); h.message('sample', { currentTime: 0.20539 });
  // In Chrome the media clock jumped to this seek target while only the
  // first 18.752 seconds were buffered. No further frame or end event arrived.
  h.message('sample', {
    id: video.id, playerState: 3, currentTime: 215.921, duration: 218,
  });
  h.message('sample', { playerState: 3 });
  h.clock.tick(12000);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing', 'error']);
  assert.equal(h.events.at(-1).video, video);
  h.player.destroy();
});

test('terminal time and anonymous end signals wait for confirmation from the exact upload', () => {
  const h = fixture();
  const video = { id: 'HHkZ6wiL0yo', title: 'Mic Check' };
  h.player.cue(video); h.message('ready'); h.state(video, 5); h.player.play();
  h.state(video, 1, 216.109854); h.message('sample', { currentTime: 216.375368 });
  h.message('sample', { currentTime: 217.921 });
  h.message('sample', { playerState: 0, currentTime: 217.921, duration: 218 });
  h.state(second, 0, 217.921);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
  h.message('sample', {
    id: video.id, playerState: 0, currentTime: 217.921, duration: 218,
  });
  h.message('sample', { playerState: 0 }); h.clock.tick(12000);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing', 'ended']);
  assert.equal(h.events.at(-1).video, video);
  h.player.destroy();
});

test('the shared controller reads the video clock and targets the active embed for transport, seek and volume', () => {
  const h = fixture();
  assert.equal(h.player.control('playPause'), false);
  h.player.cue(first); h.message('ready'); h.state(first, 5); h.player.play();
  h.state(first, 1, 3); h.message('sample', { currentTime: 4, duration: 100 });
  assert.deepEqual(h.player.playback(), { currentTime: 4, duration: 100, progress: 0.04, playing: true, muted: false, volume: 50 });
  for (const [action, value, func, args] of [
    ['playPause', null, 'pauseVideo', []], ['seek', 0.75, 'seekTo', [75, true]],
    ['seekKey', 'ArrowRight', 'seekTo', [9, true]], ['volume', '34', 'setVolume', [34]], ['mute', null, 'mute', []],
  ]) {
    assert.equal(h.player.control(action, value), true);
    const sent = h.frames[0].commands.at(-1);
    assert.deepEqual([sent.func, sent.args], [func, args]);
  }
  assert.equal(h.player.control('next'), false);
  h.state(first, 2, 4); h.player.control('playPause');
  assert.equal(h.frames[0].commands.at(-1).func, 'playVideo');
  h.player.clear();
  assert.equal(h.player.playback(), null);
  h.player.destroy();
});

test('Play now scales the held fraction to the cued duration and falls back to a normal start', () => {
  for (const [fraction, duration, startSeconds] of [
    [0.25, 180, 45], [0.5, 321, 160], [0.25, 0], [0.25, Infinity], [0, 180], [1, 180], [NaN, 180],
  ]) {
    const h = fixture();
    h.player.cue(first);
    h.message('ready');
    h.message('sample', { id: first.id, playerState: 5, duration });
    h.player.play(50, fraction);
    const commands = h.frames[0].commands;
    assert.deepEqual(commands.map(c => c.func), ['setVolume', startSeconds ? 'loadVideoById' : 'playVideo']);
    if (startSeconds) assert.deepEqual(commands.at(-1).args, [{ videoId: first.id, startSeconds }]);
    h.player.destroy();
  }
});
