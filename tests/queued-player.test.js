const assert = require('node:assert/strict');
const test = require('node:test');
const FakeClock = require('./helpers/fake-clock.js');
const videoCatalog = require('../video-catalog.js');
require('../pip-video.js');

const origin = 'https://www.youtube-nocookie.com';
const first = Object.freeze({ id: 'IeTybKL1pM4', title: 'First' });
const second = Object.freeze({ id: 'M7lc1UVf-VE', title: 'Second' });

function fixture(width = 320) {
  const clock = new FakeClock();
  const frames = [];
  const panels = [];
  const events = [];
  const doc = new EventTarget();
  doc.createElement = tag => {
    const node = Object.assign(new EventTarget(), {
      ownerDocument: doc, style: {}, children: [], clientWidth: width, clientHeight: 300,
      setAttribute() {}, focus() { this.focused = true; }, remove() { this.removed = true; },
      append(...nodes) { this.children.push(...nodes); }, appendChild(child) { this.children.push(child); },
    });
    if (tag === 'iframe') {
      const frame = { node, commands: [] };
      node.getBoundingClientRect = () => ({
        left: 0, top: 0, right: node.clientWidth, bottom: node.clientHeight,
        width: node.clientWidth, height: node.clientHeight,
      });
      node.contentWindow = {
        location: { replace(url) { frame.url = new URL(url); } },
        postMessage(payload, target) {
          assert.equal(target, origin);
          frame.commands.push(JSON.parse(payload));
        },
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
    PlexLyricsPipVideoCatalog: videoCatalog,
    location: { origin: 'https://app.plex.tv' },
    setInterval: clock.setInterval.bind(clock), clearInterval: clock.clearTimeout.bind(clock),
    setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock),
  });
  const callbacks = Object.fromEntries(['ready', 'playing', 'ended', 'blocked', 'error', 'returnToPlex']
    .map(key => [key, video => events.push({ key, video })]));
  const player = globalThis.PlexLyricsPipVideo.createQueuedPlayer(host, pip, callbacks);
  function message(event, info, frame = frames.at(-1), sender = origin) {
    host.dispatchEvent(Object.assign(new Event('message'), {
      origin: sender, source: frame.node.contentWindow, data: JSON.stringify({ event, info }),
    }));
  }
  function state(video, playerState, currentTime = 0) {
    message('infoDelivery', { videoData: { video_id: video.id }, playerState, currentTime, muted: false, volume: 50 });
  }
  return { clock, doc, pip, frames, panels, lyrics, player, events, message, state, callbacks };
}

function playingFirst() {
  const h = fixture();
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
  h.state(first, 1, 0.01); h.message('infoDelivery', { currentTime: 0.3 });
  return h;
}

test('the active YouTube embed identifies its source and keeps native controls enabled', () => {
  const h = playingFirst();
  const { node, url } = h.frames[0];
  assert.equal(url.origin, origin);
  assert.equal(url.searchParams.get('origin'), 'https://app.plex.tv');
  assert.equal(node.referrerPolicy, 'strict-origin-when-cross-origin');
  assert.equal(url.searchParams.get('controls'), '1');
  assert.equal(url.searchParams.get('autoplay'), '0');
  assert.match(node.title, /YouTube/);
  assert.equal(h.panels[0].children[1].children[0].textContent, 'YouTube');
  h.player.destroy();
});

test('a second silent cue leaves controls, visibility and playback events with the current upload', () => {
  const h = playingFirst();
  const old = h.frames[0];
  h.player.prepare(second); h.player.prepare(second);
  assert.equal(h.frames.length, 2);
  const next = h.frames[1];
  assert.equal(next.url.searchParams.get('autoplay'), '0');
  h.message('onReady'); h.state(second, 5);
  assert.equal(h.panels[0].inert, false);
  assert.equal(h.panels[1].inert, true);
  assert.equal(h.lyrics.inert, true);
  assert.equal(h.player.playback().currentTime, 0.3);
  h.player.control('playPause');
  assert.equal(old.commands.at(-1).func, 'pauseVideo');
  assert.ok(next.commands.every(command => command.func === 'addEventListener'));
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
  h.message('infoDelivery', { playerState: 0, videoData: { video_id: first.id } }, old);
  h.player.clear(); h.player.cue(second);
  assert.equal(old.node.removed, true);
  assert.equal(h.frames.length, 2);
  assert.equal(h.events.at(-1).video, second);
  assert.equal(h.events.at(-1).key, 'ready');
  assert.equal(h.panels[1].inert, true);
  h.player.play(25);
  assert.equal(h.panels[1].inert, false);
  assert.deepEqual(next.commands.slice(-2).map(c => c.func), ['setVolume', 'playVideo']);
  h.state(second, 1, 0.01); h.message('infoDelivery', { currentTime: 0.4 });
  h.message('onError', 150, old);
  h.message('infoDelivery', { playerState: 0, videoData: { video_id: first.id } }, old);
  h.state(second, 0);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing', 'ended', 'ready', 'playing', 'ended']);
  h.player.destroy();
  assert.equal(h.clock.timers.size, 0);
});

test('a speculative error, cancellation or unsolicited start cannot disrupt the visible video', () => {
  for (const action of ['error', 'cancel', 'timeout', 'play']) {
    const h = playingFirst();
    h.player.prepare(second);
    const pending = h.frames[1];
    if (action === 'error') h.message('onError', 150);
    if (action === 'cancel') h.player.prepare(null);
    if (action === 'timeout') h.clock.tick(10000);
    if (action === 'play') { h.message('onReady'); h.state(second, 5); h.state(second, 1); }
    assert.equal(pending.node.removed, true);
    assert.equal(h.lyrics.inert, true);
    assert.equal(h.panels[0].inert, false);
    assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
    h.message('infoDelivery', { playerState: 0, videoData: { video_id: first.id } }, h.frames[0]);
    h.player.clear(); h.player.cue(second);
    assert.equal(h.frames[0].commands.at(-1).func, 'cueVideoById');
    h.message('onReady', undefined, pending);
    assert.equal(h.events.at(-1).key, 'ended');
    h.player.destroy();
    assert.equal(h.clock.timers.size, 0);
  }
});

test('a hidden player reporting playback is removed even before an upload ID arrives', () => {
  for (const [event, data] of [['onStateChange', 1], ['infoDelivery', { playerState: 1 }]]) {
    const h = playingFirst();
    h.player.prepare(second);
    h.message(event, data);
    assert.equal(h.frames[1].node.removed, true, event);
    assert.equal(h.player.playback().playing, true);
    assert.equal(h.panels[0].inert, false);
    assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
    h.player.destroy();
    assert.equal(h.clock.timers.size, 0);
  }
});

test('a cue still in flight is adopted once and teardown removes both frames', () => {
  const h = playingFirst();
  h.player.prepare(second);
  h.clock.tick(9800);
  h.message('infoDelivery', { playerState: 0, videoData: { video_id: first.id } }, h.frames[0]);
  h.player.clear(); h.player.cue(second);
  h.clock.tick(300); // The original speculative deadline has passed.
  assert.equal(h.events.at(-1).key, 'ended');
  h.message('onReady'); h.state(second, 5); h.state(second, 5);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing', 'ended', 'ready']);
  h.player.play(); h.state(second, 1); h.message('infoDelivery', { currentTime: 0.4 });
  h.player.prepare(first);
  assert.equal(h.frames.length, 3);
  h.pip.dispatchEvent(new Event('pagehide'));
  assert.ok(h.frames.every(frame => frame.node.removed));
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
  h.message('onReady');
  h.message('onStateChange', 5);
  h.state(second, 5);
  h.message('infoDelivery', { playerState: 5 });
  h.message('infoDelivery', { playerState: 5, videoData: { video_id: first.id } }, h.frames[0], 'https://elsewhere.example');
  assert.deepEqual(h.events, []);
  h.state(first, 5);
  h.state(first, 5);
  assert.deepEqual(h.events, [{ key: 'ready', video: first }]);
  assert.equal(h.events[0].video, first);
  assert.ok(!h.frames[0].commands.some(c => c.func === 'playVideo' || c.func === 'loadVideoById'));
  h.player.destroy();
  assert.equal(h.clock.timers.size, 0);
});

test('a direct catalog link cannot cue an upload identified as a conflicting recording or livestream', async () => {
  const entry = { artist: 'Example Artist', title: first.title };
  const requests = [];
  const findVideo = videoCatalog.create({ async fetch(url) {
    requests.push(url.hostname);
    const row = { strArtist: entry.artist, strTrack: entry.title, strMusicVid: 'https://youtu.be/' + first.id };
    return { ok: true, json: async () => ({ track: [row] }) };
  } });
  const match = await findVideo(entry, new AbortController().signal);
  assert.equal(match.id, first.id);
  for (const metadata of [{ title: 'Example Artist - First (Live at Wembley)' }, { isLive: true }]) {
    const h = fixture();
    const failures = [];
    h.callbacks.error = (video, reason) => failures.push([video, reason]);
    h.player.cue(match); h.message('onReady');
    h.message('initialDelivery', { playerState: 5, videoData: { video_id: match.id, ...metadata } });
    h.player.play();
    assert.deepEqual(failures, [[match, 'recording_mismatch']]);
    assert.deepEqual(h.events, []);
    assert.ok(!h.frames[0].commands.some(c => c.func === 'playVideo'));
    assert.equal(h.frames[0].node.removed, true);
    assert.equal(h.clock.timers.size, 0);
  }
  assert.deepEqual(requests, ['www.theaudiodb.com']);
});

test('music and lyric videos accept matching metadata and reject only conflicts tied to the current upload', () => {
  for (const label of ['Official Music Video', 'Official Lyric Video']) {
    const h = fixture();
    const match = { ...first, artist: 'Example Artist' };
    h.player.cue(match); h.message('onReady');
    const title = 'Example Artist - First (' + label + ')';
    h.message('infoDelivery', { playerState: 5, videoData: { video_id: match.id, title } });
    h.player.play(); h.state(match, 1, 0.01); h.state(match, 1, 0.3);
    const conflict = 'Example Artist - First (Remix)';
    h.message('infoDelivery', { videoData: { video_id: second.id, title: conflict } });
    h.message('infoDelivery', { videoData: { title: conflict } });
    assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
    h.message('infoDelivery', { videoData: { video_id: match.id, title: conflict } });
    assert.equal(h.events.at(-1).key, 'error');
    assert.equal(h.player.playback(), null);
    assert.equal(h.lyrics.inert, false);
  }
});

test('a native click after a block arms the visible player, and a natural end retains it for a new cue', () => {
  const h = fixture();
  h.player.cue(first);
  h.message('initialDelivery', { playerState: 5, videoData: { video_id: first.id }, muted: false, volume: 50 });
  assert.deepEqual(h.events, []);
  h.message('onReady');
  h.player.play();
  assert.equal(h.panels[0].inert, false);
  h.message('onAutoplayBlocked');
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'blocked']);
  h.clock.tick(15000);
  assert.equal(h.panels[0].inert, false);
  h.state(first, 1, 0.01);
  h.message('onStateChange', 0);
  assert.equal(h.events.length, 2);
  h.message('infoDelivery', { currentTime: 0.3 });
  h.player.prepare(second);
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
  h.message('infoDelivery', { currentTime: 0.25 });
  h.message('onStateChange', 0);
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
    ['PiP', undefined, 4000, 'startup_timeout'],
  ]) {
    const h = fixture();
    const failures = [];
    h.callbacks.error = (video, reason) => failures.push([video, reason]);
    h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
    h.message('onAutoplayBlocked');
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
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
  const old = h.frames[0];
  h.panels[0].children[1].children[1].dispatchEvent(new Event('click'));
  assert.equal(h.events.at(-1).key, 'returnToPlex');
  assert.equal(h.events.at(-1).video, first);
  assert.equal(old.node.removed, true);
  h.player.cue(second);
  h.message('onReady');
  h.state(second, 5);
  h.player.play();
  h.message('infoDelivery', { videoData: { video_id: second.id }, playerState: 0 }, old);
  h.message('onAutoplayBlocked', undefined, old);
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
    h.message('onError', code);
    assert.equal(reason, [100, 101, 150].includes(code) ? 'unplayable' : undefined);
    assert.equal(h.frames[0].node.removed, true);
  }
});

test('a buffering upload can start after four seconds and still needs a moving clock', () => {
  const h = fixture();
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
  // Zen delivered BUFFERING, then only volume updates until the first frame.
  h.state(first, -1);
  h.state(first, 3);
  h.message('infoDelivery', { muted: false, volume: 100 });
  h.clock.tick(11000);
  assert.deepEqual(h.events.map(e => e.key), ['ready']);
  assert.equal(h.panels[0].inert, false);
  const status = h.panels[0].children[1].children[0];
  assert.equal(status.textContent, 'Buffering…');
  h.state(first, 1, 0.016);
  h.message('infoDelivery', { currentTime: 0.016 });
  assert.equal(h.events.length, 1);
  h.clock.tick(280);
  h.message('infoDelivery', { currentTime: 0.297 });
  assert.equal(status.textContent, 'YouTube');
  h.clock.tick(6000);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
  h.player.destroy();
});

test('repeated buffering has a hard startup limit and late playback cannot reclaim the song', () => {
  const h = fixture();
  const failures = [];
  h.callbacks.error = (video, reason) => failures.push([video, reason]);
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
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
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
  h.state(second, 3);
  h.message('onStateChange', 3);
  h.message('infoDelivery', { playerState: 3 });
  h.clock.tick(4000);
  assert.equal(h.events.at(-1).key, 'error');
  h.player.cue(second); h.message('onReady'); h.state(second, 5); h.player.play();
  h.clock.tick(3990);
  h.state(second, 1, 0.01);
  h.clock.tick(280);
  h.message('infoDelivery', { currentTime: 0.29 });
  assert.equal(h.events.at(-1).key, 'playing');
  h.player.destroy();
});

test('returning to Plex during a slow start cancels both playback and its timeout', () => {
  const h = fixture();
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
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
      h.message('onReady'); h.state(first, 5); h.player.play();
      if (phase === 'error') h.message('onError', 150);
      if (phase === 'muted') {
        h.state(first, 1);
        h.message('infoDelivery', { currentTime: 0.3, muted: true });
      }
    }
    h.clock.tick(11000);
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
    h.player.cue(first); h.message('onReady'); h.state(first, 5);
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
    h.player.cue(first); h.message('onReady'); h.state(first, 5);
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
    h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
    if (action.includes('retry')) h.message('onAutoplayBlocked');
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
  h.message('onReady');
  h.state(first, 5);
  assert.equal(h.panels[0].inert, true);
  h.player.play();
  const [status, back] = h.panels[0].children[1].children;
  assert.equal(status.textContent, 'YouTube');
  h.message('onAutoplayBlocked');
  assert.equal(status.textContent, 'Press Play in the YouTube video.');
  assert.equal(back.textContent, 'Return to Plex');
  h.message('infoDelivery', { playerState: 1, videoData: { video_id: first.id }, currentTime: 0.01, muted: true });
  assert.equal(status.textContent, 'Unmute the YouTube video for sound.');
  h.message('infoDelivery', { currentTime: 0.5, muted: false });
  assert.equal(status.textContent, 'YouTube');
  assert.deepEqual(h.events.map(event => event.key), ['ready', 'blocked', 'playing']);
  h.player.destroy();
});

test('unmuting a silent start without an autoplay block keeps the same iframe for the next upload', () => {
  const h = fixture();
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
  h.message('infoDelivery', { playerState: 1, videoData: { video_id: first.id }, currentTime: 0.1, muted: true });
  const status = h.panels[0].children[1].children[0];
  assert.equal(status.textContent, 'Unmute the YouTube video for sound.');
  h.message('infoDelivery', { currentTime: 0.4, muted: false });
  assert.deepEqual(h.events.map(event => event.key), ['ready', 'playing']);
  assert.equal(status.textContent, 'YouTube');
  h.player.prepare(second);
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
  h.message('onReady');
  h.state(first, 5);
  h.player.play();
  h.message('onAutoplayBlocked');
  h.panels[0].children[1].children[1].dispatchEvent(new Event('click'));
  assert.deepEqual(h.events.map(event => event.key), ['ready', 'blocked', 'returnToPlex']);
  assert.equal(h.frames[0].node.removed, true);
  assert.equal(h.clock.timers.size, 0);
});

test('recueing the same upload for another occurrence isolates messages sent by the previous iframe', () => {
  const h = fixture();
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play(); h.state(first, 1);
  h.message('infoDelivery', { currentTime: 0.4 }); h.state(first, 0);
  const old = h.frames[0];
  const nextOccurrence = { ...first };
  h.player.clear(); h.player.cue(nextOccurrence); h.message('onReady'); h.state(nextOccurrence, 5);
  assert.equal(h.frames.length, 2);
  h.player.play(); h.state(nextOccurrence, 1); h.message('infoDelivery', { currentTime: 0.4 });
  h.message('infoDelivery', { playerState: 0, videoData: { video_id: first.id } }, old);
  assert.equal(h.events.at(-1).key, 'playing');
  assert.equal(h.events.at(-1).video, nextOccurrence);
  h.state(nextOccurrence, 0);
  assert.equal(h.events.at(-1).key, 'ended');
  h.player.destroy();
});

test('full timestamp packets confirm playback and repeated stationary packets do not extend a stalled turn', () => {
  const h = fixture();
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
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
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
  h.state(first, 1, 0.05); h.message('infoDelivery', { currentTime: 0.30 }); h.state(first, 2, 0.30);
  h.clock.tick(120000);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
  h.state(first, 1, 0.30); h.clock.tick(11000); h.message('infoDelivery', { currentTime: 11.25 });
  h.clock.tick(11000);
  assert.equal(h.events.length, 2);
  h.state(first, 3, 11.25); h.clock.tick(11000); h.state(first, 3, 11.25); h.clock.tick(1000);
  assert.equal(h.events.at(-1).key, 'error');
  h.player.destroy();
});

test('a near-end Mic Check seek that stays in BUFFERING releases the held track without advancing', () => {
  const h = fixture();
  const video = { id: 'HHkZ6wiL0yo', title: 'Mic Check' };
  h.player.cue(video); h.message('onReady'); h.state(video, 5); h.player.play();
  h.state(video, 1, 0.01039); h.message('infoDelivery', { currentTime: 0.20539 });
  // In Chrome the media clock jumped to this seek target while only the
  // first 18.752 seconds were buffered. No further frame or end event arrived.
  h.message('infoDelivery', {
    videoData: { video_id: video.id }, playerState: 3, currentTime: 215.921, duration: 218,
  });
  h.message('onStateChange', 3);
  h.clock.tick(12000);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing', 'error']);
  assert.equal(h.events.at(-1).video, video);
  h.player.destroy();
});

test('terminal time and anonymous end signals wait for confirmation from the exact upload', () => {
  const h = fixture();
  const video = { id: 'HHkZ6wiL0yo', title: 'Mic Check' };
  h.player.cue(video); h.message('onReady'); h.state(video, 5); h.player.play();
  h.state(video, 1, 216.109854); h.message('infoDelivery', { currentTime: 216.375368 });
  h.message('infoDelivery', { currentTime: 217.921 });
  h.message('onStateChange', 0);
  h.message('infoDelivery', { playerState: 0, currentTime: 217.921, duration: 218 });
  h.state(second, 0, 217.921);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing']);
  h.message('infoDelivery', {
    videoData: { video_id: video.id }, playerState: 0, currentTime: 217.921, duration: 218,
  });
  h.message('onStateChange', 0); h.clock.tick(12000);
  assert.deepEqual(h.events.map(e => e.key), ['ready', 'playing', 'ended']);
  assert.equal(h.events.at(-1).video, video);
  h.player.destroy();
});

test('the shared controller reads the video clock and targets the active embed for transport, seek and volume', () => {
  const h = fixture();
  assert.equal(h.player.control('playPause'), false);
  h.player.cue(first); h.message('onReady'); h.state(first, 5); h.player.play();
  h.state(first, 1, 3); h.message('infoDelivery', { currentTime: 4, duration: 100 });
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

test('production catalog and embed discriminate recording matches from playback outcomes', async t => {
  // Fictional, independently labelled examples. This is a regression score,
  // not a prediction of accuracy on any particular library.
  const examples = [
    // Requested artist, title, catalog artist and title, upload title, ground truth.
    ['Vale', 'Motion', 'Vale', 'Motion', 'Vale - Motion (Official Music Video)', 'correct'],
    ['Vale', 'Motion', 'Vale', 'Motion', 'Vale - Motion (Lyric Video)', 'correct'],
    ['Vale', 'Motion (2009 Remaster)', 'Vale', 'Motion', 'Vale - Motion', 'correct'],
    ['North & Sun', 'Été', 'North and Sun', 'Ete', 'North & Sun - Été', 'correct'],
    ['유리', '밤', '유리', '밤', '유리 - 밤', 'correct'],
    ['Vale feat. Rui', 'Motion', 'Vale', 'Motion (feat. Rui)', 'Vale feat. Rui - Motion', 'correct'],
    ['Vale', 'Motion (Acoustic)', 'Vale', 'Motion (Acoustic)', 'Vale - Motion (Acoustic)', 'correct'],
    ['Vale', 'Motion', 'Vale', 'Motion', 'Vale - Motion', 'unavailable'],
    ['Vale', 'Motion', 'Vale', 'Motion', 'Vale - Motion (Live)', 'wrong'],
    ['Vale', 'Motion', 'Vale', 'Motion', 'Vale - Motion (En concert)', 'wrong'],
    ['Vale', 'Motion', 'Vale', 'Motion', 'Vale - Motion (Acústico)', 'wrong'],
    ['Vale', 'Motion', 'Vale', 'Motion', 'Vale - Motion (Remix)', 'wrong'],
    ['Vale', 'Motion', 'Vale', 'Motion', 'Vale - Motions', 'wrong'],
    ['Vale', 'Motion', 'Vale', 'Motion', 'Kite - Motion', 'wrong'],
    ['Vale', 'Motion', 'Vale', 'Motion (Live)', 'Vale - Motion (Live)', 'wrong'],
    ['Vale feat. Rui', 'Motion', 'Vale', 'Motion', 'Vale - Motion', 'wrong'],
    ['Vale', 'Motion', 'Kite', 'Motion', 'Kite - Motion', 'wrong'],
    ['Vale', 'Motion', null, null, null, 'missing'],
  ];
  const score = { correct: 0, wrongAccepted: 0, rejected: 0, unavailable: 0, falseMiss: 0, started: 0, missing: 0 };
  for (const [artist, title, strArtist, strTrack, upload, label] of examples) {
    const find = videoCatalog.create({ async fetch(url) {
      const track = strArtist ? [{ strArtist, strTrack, strMusicVid: 'https://youtu.be/' + first.id }] : null;
      return { ok: true, json: async () => url.pathname.endsWith('/search.php') ? { artists: null } : { track } };
    } });
    const match = await find({ artist, title }, new AbortController().signal).catch(error => {
      assert.match(error.message, /Unverified recording credit/);
      return null;
    });
    const h = fixture();
    let failure;
    h.callbacks.error = (_, reason) => { failure = reason; };
    if (match) {
      h.player.cue(match);
      h.message('onReady');
      if (label === 'unavailable') h.message('onError', 150);
      else h.message('initialDelivery', { playerState: 5, videoData: { video_id: match.id, title: upload } });
    }
    const ready = h.events.some(event => event.key === 'ready');
    if (ready) {
      h.player.play();
      h.state(match, 1, 0.01);
      h.message('infoDelivery', { currentTime: 0.4 });
      if (h.events.some(event => event.key === 'playing')) score.started++;
    }
    h.player.destroy();
    if (label === 'correct') score[ready ? 'correct' : 'falseMiss']++;
    else if (label === 'unavailable' && failure === 'unplayable') score.unavailable++;
    else if (ready) { score.wrongAccepted++; t.diagnostic('Unexpected cue for ' + upload); }
    else if (label === 'wrong') score.rejected++;
    else if (label === 'missing') score.missing++;
  }
  t.diagnostic('Offline production fixtures ' + JSON.stringify(score));
  assert.deepEqual(score, { correct: 7, wrongAccepted: 0, rejected: 9, unavailable: 1, falseMiss: 0, started: 7, missing: 1 });
});
