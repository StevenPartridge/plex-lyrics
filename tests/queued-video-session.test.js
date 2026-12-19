const assert = require('node:assert/strict');
const test = require('node:test');
const settle = () => new Promise(resolve => setImmediate(resolve));
const { create } = require('../queued-video-session.js');
const FakeClock = require('./helpers/fake-clock.js');

const [A, B, C, D] = ['Opening song', 'Mic Check', 'Cha Cha', 'Following song'].map((title, index) =>
  ({ id: String(index), artist: 'Sophie Hunter', title }));
const videos = new Map([B, C].map(entry => [entry.title, { ...entry, id: 'video-' + entry.id }]));

function audio(entry, scheme) {
  return Object.assign(new EventTarget(), {
    localName: 'audio', currentSrc: scheme + entry.id, readyState: 4, paused: false,
    ended: false, muted: false, seeking: false, volume: 0.5, currentTime: 0.4,
    pauses: 0, resumes: 0,
    pause() { this.paused = true; this.pauses++; },
    async play() { this.paused = false; this.resumes++; this.dispatchEvent(new Event('play')); },
  });
}

function fixture({ scheme = 'blob:https://app.plex.tv/', synchronous = false, findVideo = entry => videos.get(entry.title) } = {}) {
  let queue = { queueId: 'q', current: A, upcoming: [B, C, D] };
  let media = audio(A, scheme);
  let outputs = [media];
  const status = [];
  const clicks = [];
  const cues = [];
  const preparations = [];
  let active, callbacks, stops = 0, destroys = 0;
  const container = { querySelectorAll: () => outputs };
  const controls = {
    closest: () => container, querySelector: () => null,
    contains: button => button?.parentElement === controls,
  };
  const doc = Object.assign(new EventTarget(), { querySelector: () => controls });
  const captures = new Map();
  const listen = doc.addEventListener.bind(doc);
  doc.addEventListener = (name, callback, capture) => {
    if (capture) captures.set(name, callback);
    listen(name, callback, capture);
  };
  const clock = new FakeClock();
  const nextTracks = [];
  const playback = [];
  const pip = Object.assign(new EventTarget(), { requestAnimationFrame: task => task() });
  const host = { setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock), document: doc, PlexLyricsPipQueue: { read: () => queue } };
  const source = {
    ...require('../plex-adapter.js').create({ ...host, PlexLyricsPipCore: require('../pip-core.js') }),
    hasPlayerControl: () => true,
    clickPlayerControl(type) { clicks.push(type); return true; },
  };
  const session = create(host, pip, source, {
    findVideo,
    createPlayer(events) {
      callbacks = events;
      return {
        prepare(video) { preparations.push(video); },
        cue(video) {
          active = { video, plays: 0, clears: 0, signal(event, reason) { callbacks[event](video, reason); } };
          cues.push(active);
          if (synchronous) active.signal('ready');
        },
        play() { active.plays++; if (synchronous) active.signal('playing'); },
        clear() { active.clears++; active = null; },
        destroy() { destroys++; },
      };
    },
    onNext: (entry, matched) => nextTracks.push({ entry, matched }),
    onPlayback: (match, status, reason) => playback.push({ match, status, reason }),
    onStatus: (text, ...prompts) => status.push({ text, prompts }), onStop: () => stops++,
  });
  function select(current, upcoming, reuse = false) {
    queue = { queueId: 'q', current, upcoming, atEnd: upcoming.length === 0 };
    if (reuse) {
      media.currentSrc = scheme + current.id; media.paused = media.ended = false; media.currentTime = 0.7;
    } else media = audio(current, scheme);
    outputs = [media];
    session.refresh();
  }
  async function handoff() {
    session.start(); await settle(); active.signal('ready'); select(B, [C, D]); active.signal('playing');
  }
  return {
    session, cues, preparations, clicks, source, doc, pip, select, handoff, clock, nextTracks, playback,
    emit(type) { captures.get(type)({ target: media, type }); },
    clickTransport(name = 'nextButton', inPlayer = true) {
      const button = { parentElement: inPlayer ? controls : null };
      doc.closest = selector => selector.includes('[data-testid="' + name + '"]') ? button : null;
      doc.dispatchEvent(new Event('click'));
    },
    get status() { return status.at(-1); }, get stops() { return stops; },
    get destroys() { return destroys; }, get player() { return active; }, get media() { return media; },
    get queue() { return queue; }, set queue(value) { queue = value; }, set outputs(value) { outputs = value; },
  };
}

test('playback diagnostics identify the catalog match across cue copies and ignore stale callbacks', async () => {
  const f = fixture();
  await f.handoff();
  const first = f.player;
  first.signal('error', 'timeout');
  first.signal('ended');
  f.session.refresh();
  first.signal('error', 'unplayable');
  assert.equal(f.playback.length, 2);
  assert.equal(f.playback[0].match, videos.get(B.title));
  assert.equal(f.playback[1].match, f.playback[0].match);
  assert.notEqual(f.playback[0].match, first.video);
  assert.deepEqual(f.playback.map(p => [p.status, p.reason]), [['started', undefined], ['failed', 'timeout']]);
});

test('autoplay can recover and a voluntary return, resize or hidden window is not a playback failure', async () => {
  const f = fixture();
  f.session.start(); await settle(); f.select(B, [C]);
  const player = f.player;
  for (const event of ['ready', 'blocked', 'playing', 'ended', 'ended']) player.signal(event);
  assert.deepEqual(f.playback.map(p => p.status), ['blocked', 'started', 'completed']);
  for (const reason of ['size', 'hidden', 'returnToPlex']) {
    const g = fixture();
    await g.handoff();
    g.player.signal(reason === 'returnToPlex' ? reason : 'error', reason);
    assert.deepEqual(g.playback.map(p => p.status), ['started']);
  }
});

test('only a requested video can claim playback and duplicate player events cannot repeat a handoff', async () => {
  const f = fixture();
  f.select(B, [C]);
  f.session.start(); await settle();
  const cue = f.player;
  for (const event of ['playing', 'blocked', 'ended']) cue.signal(event);
  assert.deepEqual(f.playback, []);
  assert.deepEqual(f.clicks, []);
  assert.equal(f.media.paused, true);
  for (const event of ['ready', 'ready', 'blocked', 'blocked', 'playing', 'playing', 'blocked', 'ended', 'ended']) {
    cue.signal(event);
  }
  assert.equal(cue.plays, 1);
  assert.deepEqual(f.playback.map(row => row.status), ['blocked', 'started', 'completed']);
  assert.deepEqual(f.clicks, ['next']);
});

test('local blob and direct recordings yield to a cued video on Plex selection without a native ended event', async () => {
  for (const scheme of ['blob:https://app.plex.tv/', 'https://media.example/']) {
    for (const reuse of [true, false]) {
      const f = fixture({ scheme }); f.session.start(); await settle();
      const opening = f.media, cue = f.player;
      assert.equal(cue.video.title, B.title); cue.signal('ready');
      assert.equal(opening.paused, false); assert.equal(opening.muted, false);
      assert.equal(cue.plays, 0); assert.deepEqual(f.status, { text: 'Ready for ' + B.title, prompts: [] });
      f.select(B, [C, D], reuse);
      assert.equal(f.media.pauses, 1); assert.equal(f.media.muted, false);
      assert.ok(f.media.currentTime > 0, 'preserve the song position without rewinding');
      assert.equal(cue.plays, 1);
      cue.signal('ended'); assert.deepEqual(f.clicks, []);
      cue.signal('playing'); cue.signal('ended'); cue.signal('ended');
      assert.deepEqual(f.clicks, ['next']); assert.equal(f.media.resumes, 0);
    }
  }
});

test('Mic Check then Cha Cha advance once each with delayed Plex selections and late old callbacks', async () => {
  const f = fixture({ synchronous: true }); f.session.start(); await settle();
  const first = f.player; f.select(B, [C, D]);
  first.signal('ended'); first.signal('ended'); f.session.refresh(); await settle();
  const second = f.player;
  assert.notEqual(second.video, first.video);
  assert.equal(second.video.title, 'Cha Cha'); assert.equal(second.plays, 0);
  f.queue = null; f.session.refresh();
  f.select(C, [D]); first.signal('playing'); first.signal('ended');
  assert.equal(second.plays, 1); assert.equal(f.media.pauses, 1);
  second.signal('ended'); second.signal('ended'); f.session.refresh();
  assert.deepEqual(f.clicks, ['next', 'next']);
  f.select(D, []); assert.equal(f.media.paused, false); assert.equal(f.cues.length, 2);
});

test('a known selection waits silently for a late video cue and resumes at its held position', async () => {
  for (const initial of [false, true]) {
    const f = fixture();
    if (initial) f.select(B, [D]);
    f.session.start(); await settle();
    if (!initial) f.select(B, [D]);
    const held = f.media.currentTime;
    assert.equal(f.media.paused, true);
    f.player.signal('ready'); assert.equal(f.media.paused, true); assert.equal(f.media.currentTime, held);
    f.player.signal('returnToPlex'); assert.equal(f.media.resumes, 1);
    f.session.refresh(); assert.equal(f.cues.length, 1);
  }
});

test('a ready cue gives back its held song when the queue is no longer readable', async () => {
  for (const loss of ['loading', 'missing queue ID']) {
    const f = fixture();
    f.select(B, [D]);
    f.session.start(); await settle();
    const cue = f.player, selection = f.queue;
    assert.equal(f.media.paused, true);
    f.queue = loss === 'loading' ? null : { ...selection, queueId: null };
    cue.signal('ready');
    assert.equal(f.media.paused, false, loss);
    assert.equal(cue.clears, 1);
    f.queue = selection; f.session.refresh(); f.clock.tick(60000);
    assert.equal(f.media.resumes, 1);
    assert.equal(cue.plays, 0);
    assert.equal(f.cues.length, 1);
    assert.deepEqual(f.clicks, []);
  }
});

test('a preloaded video survives a queue reload but needs a fresh selection after pausing Plex', async () => {
  for (const loss of ['none', 'loading', 'selection changed']) {
    const f = fixture();
    f.session.start(); await settle();
    const cue = f.player;
    f.queue = null;
    cue.signal('ready');
    assert.equal(cue.clears, 0);
    assert.equal(f.media.pauses, 0);
    const pause = f.media.pause.bind(f.media);
    f.media.pause = () => {
      pause();
      if (loss === 'loading') f.queue = null;
      if (loss === 'selection changed') f.queue.current = D;
    };
    f.select(B, [D], true);
    assert.equal(cue.plays, loss === 'none' ? 1 : 0, loss);
    assert.equal(f.media.resumes, loss === 'loading' ? 1 : 0, loss);
    assert.deepEqual(f.clicks, []);
  }
});

test('a paused, muted or unavailable output stays under Plex control until the listener plays it', async () => {
  for (const condition of ['paused', 'muted', 'seeking', 'unloaded', 'absent', 'ambiguous']) {
    const f = fixture(); f.select(B, [C]);
    if (condition === 'unloaded') f.media.readyState = 0;
    else if (condition === 'absent') f.outputs = [];
    else if (condition === 'ambiguous') f.outputs = [f.media, {}];
    else f.media[condition] = true;
    f.session.start(); await settle(); f.player.signal('ready');
    assert.equal(f.player.plays, 0); assert.equal(f.media.pauses, 0);
    f.outputs = [f.media]; f.media.paused = f.media.muted = f.media.seeking = false; f.media.readyState = 4;
    f.session.refresh(); assert.equal(f.player.plays, 1);
  }
});

test('the Plex output is used even when an unrelated preview appears first in the document', async () => {
  const f = fixture(); const preview = audio(A, 'https://preview.example/');
  f.doc.querySelectorAll = () => [preview, f.media];
  await f.handoff(); assert.equal(f.media.paused, true); assert.equal(preview.pauses, 0);
});

test('a blocked video remains available for a click or a return to the held Plex song', async () => {
  for (const play of [true, false]) {
    const f = fixture(); f.session.start(); await settle(); const p = f.player; p.signal('ready'); f.select(B, [D]);
    p.signal('blocked'); f.session.refresh(); assert.equal(p.clears, 0); assert.equal(f.media.paused, true);
    assert.match(f.status.text, /Press Play/);
    if (play) { p.signal('playing'); p.signal('ended'); assert.deepEqual(f.clicks, ['next']); }
    else { p.signal('returnToPlex'); assert.deepEqual(f.clicks, []); assert.equal(f.media.resumes, 1); }
  }
});

test('an error, cancellation or PiP close resumes only the held recording at its pause position', async () => {
  for (const end of ['error', 'returnToPlex', 'stop', 'pagehide']) {
    const f = fixture(); await f.handoff(); const p = f.player, pos = f.media.currentTime;
    if (end === 'stop') f.session.stop();
    else if (end === 'pagehide') f.pip.dispatchEvent(new Event('pagehide'));
    else p.signal(end);
    p.signal('ended'); assert.deepEqual(f.clicks, []); assert.equal(f.media.resumes, 1);
    assert.equal(f.media.currentTime, pos); assert.equal(f.media.volume, 0.5);
    f.session.stop(); f.session.stop(); assert.equal(f.destroys, 1); assert.equal(f.stops, 1);
  }
});

test('closing PiP as Plex yields the recording cannot strand a paused output or start the video', async () => {
  const f = fixture({ synchronous: true });
  f.select(B, []);
  const pause = f.media.pause.bind(f.media);
  f.media.pause = () => {
    pause();
    f.pip.dispatchEvent(new Event('pagehide'));
  };
  f.session.start(); await settle();
  f.session.stop();
  assert.equal(f.media.resumes, 1);
  assert.equal(f.media.paused, false);
  assert.equal(f.cues[0].plays, 0);
  assert.equal(f.clock.timers.size, 0);
});

test('user transport, seeks, selection changes and replaced sources cancel stale video completion', async () => {
  for (const action of ['resume', 'seek', 'next', 'source', 'occurrence', 'queue']) {
    const f = fixture(); await f.handoff(); const p = f.player;
    if (action === 'resume') { f.media.paused = false; f.media.dispatchEvent(new Event('play')); }
    if (action === 'seek') { f.media.currentTime = 14; f.media.dispatchEvent(new Event('seeking')); }
    if (action === 'next') f.clickTransport();
    if (action === 'source') f.media.currentSrc += '-new';
    if (action === 'occurrence') f.queue.current = { ...B, id: 'another copy' };
    if (action === 'queue') f.queue.queueId = 'new';
    p.signal('ended'); f.session.refresh();
    assert.deepEqual(f.clicks, []); assert.equal(f.media.resumes, 0);
  }
});

test('only transport clicks inside the Plex player cancel a video, including skip button variants', async () => {
  for (const name of ['skipPreviousButton', 'skipNextButton']) {
    const f = fixture();
    await f.handoff();
    const playing = f.player;
    f.clickTransport('playButton', false);
    assert.equal(playing.clears, 0, 'an unrelated play button cannot cancel the video');
    f.clickTransport(name);
    assert.equal(playing.clears, 1);
    playing.signal('ended');
    assert.deepEqual(f.clicks, []);
    assert.equal(f.media.resumes, 0);
  }
});

test('an unfinished load can be reordered or skipped without pausing the wrong song', async () => {
  const f = fixture(); f.session.start(); await settle(); const first = f.player;
  f.queue.upcoming = [C, B, D]; f.session.refresh(); await settle();
  const second = f.player; first.signal('ready'); first.signal('playing'); first.signal('ended');
  assert.equal(second.video.title, C.title);
  f.select(D, []); second.signal('ready'); second.signal('ended');
  assert.equal(f.media.pauses, 0); assert.deepEqual(f.clicks, []);
});

test('an unconfirmed selection cannot advance, and disabling during preload leaves Plex playing', async () => {
  const f = fixture(); await f.handoff(); const p = f.player;
  f.queue = null; p.signal('ended'); assert.deepEqual(f.clicks, []); assert.equal(f.media.resumes, 1);
  const g = fixture(); g.session.start(); await settle(); g.player.signal('ready'); g.session.stop();
  assert.equal(g.media.pauses, 0); assert.equal(g.media.resumes, 0);
});

test('a failed Next does not retry, and finishing the final video does not replay its recording', async () => {
  const f = fixture(); await f.handoff(); f.source.clickPlayerControl = type => { f.clicks.push(type); return false; };
  const p = f.player; p.signal('ended'); p.signal('ended');
  assert.deepEqual(f.clicks, ['next']); assert.equal(f.media.resumes, 1);
  const g = fixture(); g.select(B, []); g.session.start(); await settle(); g.player.signal('ready'); g.player.signal('playing');
  g.player.signal('ended');
  assert.deepEqual(g.clicks, []); assert.equal(g.media.resumes, 0);
});

test('a dispatched but ignored Next returns the held recording to Plex once', async () => {
  for (const action of ['timeout', 'stop', 'pagehide', 'skip timeout', 'skip off']) {
    const f = fixture();
    if (action.startsWith('skip')) {
      f.session.start(); await settle();
      f.session.setVideosOnly(true);
    } else {
      await f.handoff();
      f.player.signal('ended');
    }
    await settle();
    const held = f.media.currentTime;
    f.clock.tick(650);
    assert.equal(f.media.paused, true, action);
    if (action === 'stop') f.session.stop();
    else if (action === 'pagehide') f.pip.dispatchEvent(new Event('pagehide'));
    else if (action === 'skip off') f.session.setVideosOnly(false);
    else f.clock.tick(3000);
    assert.equal(f.media.paused, false, action);
    assert.equal(f.media.muted, false);
    assert.equal(f.media.currentTime, held);
    f.session.refresh(); f.session.stop(); f.clock.tick(30000);
    assert.equal(f.media.resumes, 1);
    assert.deepEqual(f.clicks, ['next']);
    assert.equal(f.clock.timers.size, 0);
  }
});

test('after Next, user takeover or a different selection cancels any pending resume', async () => {
  for (const action of ['play', 'transport', 'seek', 'source', 'occurrence', 'queue', 'replacement']) {
    const f = fixture();
    await f.handoff();
    const original = f.media;
    f.player.signal('ended'); await settle();
    if (action === 'play') { await original.play(); original.pause(); }
    if (action === 'transport') f.clickTransport();
    if (action === 'seek') { original.seeking = true; original.dispatchEvent(new Event('seeking')); original.seeking = false; }
    if (action === 'source') original.currentSrc += '-new';
    if (action === 'occurrence') f.queue.current = { ...B, id: 'another copy' };
    if (action === 'queue') f.queue.queueId = 'replacement';
    if (action === 'replacement') f.select(D, []);
    f.session.refresh(); f.clock.tick(30000); f.session.stop();
    assert.equal(original.resumes, action === 'play' ? 1 : 0, action);
    assert.deepEqual(f.clicks, ['next']);
  }
});

test('an ignored skip stops reporting a transition once Plex resumes', async () => {
  const f = fixture();
  f.select(A, [D]);
  f.session.start(); f.session.setVideosOnly(true); await settle();
  f.clock.tick(3000);
  assert.equal(f.media.paused, false);
  assert.match(f.status.text, /continuing in Plex/);
  assert.deepEqual(f.clicks, ['next']);
});

test('an unavailable successor leaves Plex in charge after a video or a confirmed miss', async () => {
  for (const track of [B, A]) {
    const f = fixture({ synchronous: true });
    f.select(track, []);
    f.queue.atEnd = false;
    f.session.start(); await settle();
    if (track === B) f.player.signal('ended');
    else f.session.setVideosOnly(true);
    f.session.refresh();
    assert.deepEqual(f.clicks, []);
    assert.equal(f.media.paused, false);
    assert.equal(f.media.muted, false);
  }
});

test('two consecutive occurrences of the same recording receive distinct video callbacks', async () => {
  const f = fixture({ synchronous: true });
  const again = { ...B, id: 'repeat' };
  f.select(B, [again, D]); f.session.start(); await settle();
  const first = f.player;
  first.signal('ended'); f.select(again, [D]); await settle();
  const second = f.player;
  assert.equal(first.video.id, second.video.id); assert.notEqual(first.video, second.video);
  first.signal('ended'); second.signal('ended');
  assert.deepEqual(f.clicks, ['next', 'next']);
});

test('a rejected Next cannot restart the previous recording after the host changes its selection', async () => {
  const f = fixture(); await f.handoff();
  f.source.clickPlayerControl = () => { f.queue.current = D; return false; };
  f.player.signal('ended');
  assert.equal(f.media.resumes, 0);
});

test('a disappearing Next button releases the outgoing hold exactly once without restarting a replacement', async () => {
  for (const changed of [false, true]) {
    const f = fixture();
    await f.handoff(); await settle();
    const cue = f.player;
    f.source.clickPlayerControl = type => {
      f.clicks.push(type);
      if (changed) f.queue.current = D;
      throw Error('detached control');
    };
    cue.signal('ended'); cue.signal('ended');
    assert.equal(f.media.muted, false);
    f.session.stop(); f.clock.tick(3000);
    assert.deepEqual(f.clicks, ['next']);
    assert.equal(f.media.resumes, changed ? 0 : 1);
    assert.equal(f.clock.timers.size, 0);
  }
});

test('late lookup results cannot cue a skipped occurrence, a reordered successor or a closed PiP', async () => {
  for (const action of ['stop', 'pagehide', 'reorder', 'queue change']) {
    const requests = [];
    const f = fixture({ findVideo(entry, signal) {
      if (entry === A) return null;
      return new Promise(resolve => requests.push({ entry, signal, resolve }));
    } });
    f.session.start(); await settle();
    const first = requests[0];
    assert.equal(first.entry, B);
    if (action === 'stop') f.session.stop();
    if (action === 'pagehide') f.pip.dispatchEvent(new Event('pagehide'));
    if (action === 'reorder') f.queue.upcoming = [C, B];
    if (action === 'queue change') f.queue.queueId = 'replacement';
    // Resolve before Plex emits another refresh.
    first.resolve(videos.get(B.title));
    await settle();
    assert.equal(first.signal.aborted, true);
    assert.equal(f.cues.length, 0);
    assert.equal(f.media.pauses, 0);
    assert.deepEqual(f.clicks, []);
  }
});

test('a lookup may span selection of its own occurrence and waits for a fresh queue identity', async () => {
  let resolve;
  const f = fixture({ findVideo: entry => entry === B ? new Promise(r => { resolve = r; }) : null });
  f.session.start(); await settle();
  f.queue = null;
  resolve(videos.get(B.title)); await settle();
  assert.equal(f.cues.length, 0);
  f.select(B, [C]);
  const video = f.player;
  video.signal('ready'); video.signal('playing'); video.signal('ended'); video.signal('ended');
  assert.deepEqual(f.clicks, ['next']);
});

test('a failed catalog request keeps Plex playing and does not repeat on each refresh', async () => {
  let calls = 0;
  const f = fixture({ findVideo: async () => { calls++; throw Error('timeout'); } });
  f.select(A, []); f.session.start(); await settle();
  for (let i = 0; i < 4; i++) f.session.refresh();
  assert.equal(calls, 1);
  assert.equal(f.media.pauses, 0);
  assert.match(f.status.text, /catalog unavailable/i);
});

test('an unsearchable title does not authorize skipping the current song', async () => {
  const findVideo = require('../video-catalog.js').create({
    fetch: async () => ({ ok: true, json: async () => ({ track: null, artists: null }) }),
  });
  const f = fixture({ findVideo });
  f.select({ ...A, title: '...' }, [B]);
  f.session.start(); f.session.setVideosOnly(true); await settle();
  assert.deepEqual(f.clicks, []);
  assert.equal(f.media.paused, false);
});

test('a matched successor is quiet through a late identity update and a failed video returns to its start', async () => {
  const f = fixture(); f.session.start(); await settle(); f.player.signal('ready');
  f.media.ended = true; f.emit('ended');
  assert.equal(f.media.muted, true);
  f.queue = null; f.media.currentSrc += '-next'; f.media.ended = false;
  f.media.currentTime = 0.08; f.emit('playing');
  assert.equal(f.media.muted, true); assert.equal(f.media.pauses, 0);
  f.queue = { queueId: 'q', current: B, upcoming: [C] }; f.session.refresh();
  assert.equal(f.media.muted, false); assert.equal(f.media.paused, true);
  f.player.signal('error');
  assert.equal(f.media.paused, false); assert.equal(f.media.currentTime, 0);
  assert.deepEqual(f.clicks, []);
});

test('boundary silence ends on timeout, user action, reorder or disable, and respects an existing mute', async () => {
  for (const action of ['timeout', 'skip', 'off', 'seek', 'user', 'already muted']) {
    const f = fixture(); f.session.start(); await settle(); f.player.signal('ready');
    if (action === 'already muted') f.media.muted = true;
    f.media.ended = true; f.emit('ended');
    assert.equal(f.media.muted, true);
    if (action === 'timeout') f.clock.tick(651);
    if (action === 'skip') { f.queue.upcoming = [D]; f.session.refresh(); }
    if (action === 'off' || action === 'already muted') f.session.stop();
    if (action === 'seek') f.emit('seeking');
    if (action === 'user') f.doc.dispatchEvent(new Event('pointerdown'));
    assert.equal(f.media.muted, action === 'already muted');
    assert.equal(f.media.pauses, 0);
    f.session.stop();
  }
});

test('the next video is prepared only once during playback and waits for Plex to select its occurrence', async () => {
  const f = fixture();
  f.session.start(); await settle();
  const first = f.player;
  first.signal('ready');
  f.select(B, [C, D]); await settle();
  assert.deepEqual(f.preparations, []);
  first.signal('playing');
  f.session.refresh(); f.session.refresh();
  assert.equal(f.preparations.length, 1);
  const [prepared] = f.preparations;
  assert.equal(prepared.title, C.title);
  assert.notEqual(prepared, videos.get(C.title));
  assert.equal(f.player, first);
  assert.equal(f.status.text, 'Playing ' + B.title);
  assert.deepEqual(f.clicks, []);
  first.signal('ended'); await settle();
  const second = f.player;
  assert.equal(second.video, prepared);
  second.signal('ready');
  assert.equal(second.plays, 0);
  f.select(C, [D]);
  assert.equal(second.plays, 1);
  assert.deepEqual(f.clicks, ['next']);
});

test('Up next resolves during the active video and ignores a lookup reordered out of the queue', async () => {
  let finishLookup;
  const f = fixture({ findVideo: entry => entry === C ? new Promise(r => { finishLookup = r; }) : videos.get(entry.title) });
  await f.handoff();
  assert.deepEqual(f.nextTracks.at(-1), { entry: C, matched: false });
  finishLookup(videos.get(C.title)); await settle();
  assert.deepEqual(f.nextTracks.at(-1), { entry: C, matched: true });
  assert.equal(f.preparations[0].title, C.title);
  f.queue.upcoming = [D]; f.session.refresh(); await settle();
  assert.deepEqual(f.nextTracks.at(-1), { entry: D, matched: false });
  assert.deepEqual(f.preparations.slice(1), [null]);
  assert.equal(f.cues.length, 1);
});

test('a different occurrence of the same upload replaces the prepared player without disturbing playback', async () => {
  const f = fixture({ synchronous: true });
  f.select(B, [C]); f.session.start(); await settle();
  const first = f.player;
  const again = { ...C, id: 'new occurrence' };
  f.queue.upcoming = [again]; f.session.refresh(); await settle();
  const [old, cancelled, replacement] = f.preparations;
  assert.equal(cancelled, null);
  assert.equal(old.id, replacement.id);
  assert.notEqual(old, replacement);
  assert.equal(f.player, first);
  assert.equal(first.clears, 0);
  first.signal('ended'); f.select(again, []);
  assert.equal(f.player.video, replacement);
  assert.equal(f.player.plays, 1);
});

test('enlarging the PiP can rearm a matched successor that did not fit without looking it up again', async () => {
  const searches = [];
  const f = fixture({ findVideo(entry) { searches.push(entry); return videos.get(entry.title); } });
  f.session.start(); await settle();
  const first = f.player; first.signal('error', 'size');
  f.session.refresh();
  assert.equal(f.nextTracks.at(-1).matched, false);
  f.pip.dispatchEvent(new Event('resize'));
  assert.equal(f.nextTracks.at(-1).matched, true);
  assert.notEqual(f.player.video, first.video);
  assert.deepEqual(searches, [A, B]);
  assert.equal(f.media.pauses, 0);
  f.session.stop();
});

test('videos only looks past adjacent misses, then skips each confirmed selection once and plays the match', async () => {
  const searched = [];
  const f = fixture({ synchronous: true, findVideo(entry) { searched.push(entry); return videos.get(entry.title); } });
  f.select(B, [A, D, C]);
  f.session.start(); await settle();
  assert.deepEqual(searched, [B, A]);
  f.session.setVideosOnly(true); await settle();
  assert.deepEqual(searched, [B, A, D, C]);
  assert.deepEqual(f.nextTracks.at(-1), { entry: C, matched: true });
  assert.equal(f.preparations.length, 1);
  assert.equal(f.preparations[0].title, C.title);
  assert.deepEqual(f.clicks, []);
  const first = f.player;
  first.signal('ended'); first.signal('ended');
  assert.equal(f.media.muted, true);
  for (const [track, upcoming] of [[A, [D, C]], [D, [C]]]) {
    f.select(track, upcoming, true);
    assert.equal(f.media.paused, true);
    assert.equal(f.media.muted, true);
    f.session.refresh(); f.session.refresh(); await settle();
  }
  f.select(C, [], true);
  assert.deepEqual(f.clicks, ['next', 'next', 'next']);
  assert.equal(f.media.muted, false);
  assert.equal(f.media.paused, true);
  assert.equal(f.player.plays, 1);
  assert.equal(f.player.video.title, C.title);
  assert.equal(f.player.video, f.preparations[0]);
  assert.deepEqual(searched, [B, A, D, C]);
});

test('videos only holds an unknown track during lookup and cancels safely on user input, failure or disable', async () => {
  for (const action of ['miss', 'hit', 'error', 'resume', 'seek', 'off', 'close', 'replacement']) {
    let resolve, reject;
    const f = fixture({ synchronous: true, findVideo: entry => entry === A
      ? new Promise((yes, no) => { resolve = yes; reject = no; }) : videos.get(entry.title) });
    f.session.start(); f.session.setVideosOnly(true);
    const original = f.media;
    assert.equal(original.paused, true);
    assert.deepEqual(f.clicks, []);
    if (action === 'off') f.session.setVideosOnly(false);
    if (action === 'close') f.session.stop();
    if (action === 'resume') await original.play();
    if (action === 'seek') { original.currentTime = 20; original.dispatchEvent(new Event('seeking')); }
    if (action === 'replacement') f.select(C, []);
    if (action === 'error') reject(Error('offline'));
    else resolve(action === 'hit' ? { ...A, id: 'video-A' } : null);
    await settle(); f.session.refresh();
    assert.equal(f.clicks.length, action === 'miss' ? 1 : 0, action);
    if (['off', 'close', 'error'].includes(action)) assert.equal(original.resumes, 1, action);
    if (action === 'hit') { assert.equal(original.resumes, 0); assert.equal(f.player.plays, 1); }
    if (action === 'replacement') assert.equal(original.resumes, 0);
  }
});

test('taking Plex playback back during a skip lookup cancels the search and retires that occurrence', async () => {
  let pending;
  const f = fixture({ synchronous: true, findVideo(entry, signal) {
    return new Promise(resolve => { pending = { signal, resolve }; });
  } });
  f.select(B, []);
  f.session.start(); f.session.setVideosOnly(true);
  assert.equal(f.media.paused, true);
  await f.media.play();
  assert.equal(pending.signal.aborted, true);
  pending.resolve(videos.get(B.title)); await settle();
  f.session.refresh(); f.session.setVideosOnly(false); f.session.setVideosOnly(true);
  assert.equal(f.media.pauses, 1);
  assert.equal(f.media.paused, false);
  assert.deepEqual(f.clicks, []);
  assert.deepEqual(f.cues, []);
});

test('videos only never advances paused playback or a stale selection, and stops a repeat-all miss loop', async () => {
  const f = fixture({ findVideo: () => null });
  f.select(A, [D]); f.media.paused = true;
  f.session.start(); f.session.setVideosOnly(true); await settle();
  assert.deepEqual(f.clicks, []);
  await f.media.play(); f.session.refresh();
  assert.deepEqual(f.clicks, ['next']);
  f.select(D, [A]); await settle();
  assert.equal(f.media.paused, true);
  assert.deepEqual(f.clicks, ['next']);
  assert.match(f.status.text, /no more videos/i);
  f.session.setVideosOnly(false);
  assert.equal(f.media.paused, false);
  const g = fixture({ findVideo: () => null });
  g.select(A, []); g.session.start(); await settle(); g.session.setVideosOnly(true);
  assert.deepEqual(g.clicks, []);
  assert.equal(g.media.paused, true);
  g.session.stop();
  assert.equal(g.media.paused, false);
});

test('videos only skips an embedding denial, but honors a manual return and ordinary playback failures', async () => {
  for (const reason of ['unplayable', 'returnToPlex', 'size', 'timeout', 'recording_mismatch']) {
    const f = fixture();
    await f.handoff(); f.session.setVideosOnly(true);
    const first = f.player;
    if (reason === 'returnToPlex') first.signal(reason);
    else first.signal('error', reason);
    first.signal('ended'); f.session.refresh();
    assert.deepEqual(f.clicks, reason === 'unplayable' ? ['next'] : [], reason);
    assert.equal(f.media.resumes, reason === 'unplayable' ? 0 : 1, reason);
  }
});

test('an unavailable preload is skipped only at its own turn and never cued twice', async () => {
  const f = fixture({ synchronous: true });
  f.session.start(); await settle();
  f.player.signal('error', 'unplayable');
  f.session.refresh();
  assert.deepEqual(f.clicks, []);
  f.session.setVideosOnly(true); await settle();
  assert.deepEqual(f.nextTracks.at(-1), { entry: C, matched: true });
  f.select(B, [C]); await settle();
  assert.deepEqual(f.clicks, ['next', 'next']);
  assert.deepEqual(f.cues.map(c => c.video.title), [B.title, C.title]);
});

test('a short repeat-all queue can replay a matched video after each run of misses', async () => {
  const f = fixture({ synchronous: true });
  f.select(B, [A]); f.session.start(); f.session.setVideosOnly(true); await settle();
  for (let i = 0; i < 2; i++) {
    assert.equal(f.player.plays, 1);
    f.player.signal('ended');
    f.select(A, [B]); await settle();
    f.select(B, [A]); await settle();
  }
  assert.deepEqual(f.clicks, ['next', 'next', 'next', 'next']);
  assert.equal(f.player.plays, 1);
});

test('videos only handles synchronous Next, selector churn and a failed Next without repeated clicks', async () => {
  for (const action of ['sync', 'failed', 'stale']) {
    const f = fixture({ synchronous: true });
    f.session.start(); await settle();
    f.source.clickPlayerControl = type => {
      f.clicks.push(type);
      if (action === 'sync') f.select(B, [C, D]);
      return action !== 'failed';
    };
    if (action === 'stale') f.queue = null;
    f.session.setVideosOnly(true); await settle();
    f.session.refresh(); f.session.refresh();
    assert.deepEqual(f.clicks, action === 'stale' ? [] : ['next']);
    if (action === 'sync') assert.equal(f.player.plays, 1);
    if (action === 'failed') assert.equal(f.media.paused || f.media.muted, false);
  }
});

test('turning off skipping or reordering the queue cancels deeper searches and restores the immediate successor', async () => {
  for (const action of ['off', 'off during loading', 'reorder']) {
    let lookup;
    const f = fixture({ synchronous: true, findVideo: (entry, signal) => entry === C
      ? new Promise(resolve => { lookup = { signal, resolve }; }) : videos.get(entry.title) });
    f.select(B, [D, C, A]);
    f.session.start(); f.session.setVideosOnly(true); await settle();
    assert.equal(lookup.signal.aborted, false);
    const queue = f.queue;
    if (action === 'off during loading') f.queue = null;
    if (action.startsWith('off')) f.session.setVideosOnly(false);
    else { f.queue.upcoming = [A]; f.session.refresh(); }
    assert.equal(lookup.signal.aborted, true, action);
    lookup.resolve(videos.get(C.title)); await settle();
    f.queue = queue; f.session.refresh();
    assert.equal(f.nextTracks.at(-1).entry, action.startsWith('off') ? D : undefined);
    assert.deepEqual(f.preparations, []);
    assert.equal(f.player.video.title, B.title);
    assert.deepEqual(f.clicks, []);
  }
});

test('turning off skipping clears a deeper prepared video even while Plex is loading', async () => {
  const f = fixture({ synchronous: true });
  f.select(B, [A, D, C]);
  f.session.start(); f.session.setVideosOnly(true); await settle();
  assert.equal(f.preparations[0].title, C.title);
  f.queue = null;
  f.session.setVideosOnly(false);
  assert.equal(f.preparations.at(-1), null);
  assert.equal(f.player.video.title, B.title);
});

test('reordering a search behind an earlier match or unresolved entry cancels it inside the lookahead', async () => {
  for (const matched of [true, false]) {
    const first = { ...B, id: 'another' };
    let pending;
    const f = fixture({ synchronous: true, findVideo(entry, signal) {
      if (entry === C) return new Promise(resolve => { pending = { signal, resolve }; });
      if (entry === first && !matched) throw Error('unavailable');
      return videos.get(entry.title);
    } });
    f.select(B, [D, C]);
    f.session.start(); f.session.setVideosOnly(true); await settle();
    assert.equal(pending.signal.aborted, false);
    f.queue.upcoming = [first, D, C];
    f.session.refresh();
    assert.equal(pending.signal.aborted, true);
    pending.resolve(videos.get(C.title)); await settle();
    assert.deepEqual(f.nextTracks.at(-1), { entry: first, matched });
    assert.deepEqual(f.preparations.map(video => video.title), matched ? [B.title] : []);
    assert.deepEqual(f.clicks, []);
  }
});
