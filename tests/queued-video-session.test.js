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

function fixture({ scheme = 'blob:https://app.plex.tv/', synchronous = false, findVideo = entry => videos.get(entry.title), isDeferred } = {}) {
  let queue = { queueId: 'q', current: A, upcoming: [B, C, D] };
  let media = audio(A, scheme);
  let outputs = [media];
  const status = [];
  const clicks = [];
  const cues = [];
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
    findVideo, isDeferred,
    createPlayer(events) {
      callbacks = events;
      return {
        cue(video) {
          active = { video, plays: 0, clears: 0, signal(event, reason) { callbacks[event](video, reason); } };
          cues.push(active);
          if (synchronous) active.signal('ready');
        },
        play(_volume, progress) {
          active.progress = progress;
          active.plays++;
          if (synchronous) active.signal('playing');
        },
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
    session.start(); await settle(); select(B, [C, D]); active.signal('ready'); active.signal('playing');
  }
  return {
    session, cues, clicks, source, doc, pip, select, handoff, clock, nextTracks, playback,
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

test('a blocked start, recovery, failure and late player events never publish playback history', async () => {
  const f = fixture();
  f.session.start(); await settle();
  f.select(B, [C]);
  const first = f.player;
  for (const event of ['ready', 'blocked', 'playing', 'error', 'ended']) first.signal(event);
  assert.equal(f.media.resumes, 1);
  assert.deepEqual(f.clicks, []);
  f.session.refresh(); await settle();
  f.select(C, []);
  const next = f.player;
  for (const event of ['ready', 'playing', 'ended']) next.signal(event);
  assert.deepEqual(f.playback, []);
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
  assert.equal(cue.clears, 1);
  assert.deepEqual(f.clicks, ['next']);
});

test('local blob and direct recordings yield to a video on Plex selection without a native ended event', async () => {
  for (const scheme of ['blob:https://app.plex.tv/', 'https://media.example/']) {
    for (const reuse of [true, false]) {
      const f = fixture({ scheme }); f.session.start(); await settle();
      assert.equal(f.media.paused, false); assert.equal(f.media.muted, false);
      assert.deepEqual(f.cues, []);
      f.select(B, [C, D], reuse);
      const cue = f.player;
      assert.equal(cue.video.title, B.title);
      assert.equal(cue.plays, 0);
      cue.signal('ready');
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
  f.select(B, [C, D]);
  const first = f.player;
  first.signal('ended'); first.signal('ended'); f.session.refresh(); await settle();
  f.queue = null; f.session.refresh();
  assert.deepEqual(f.cues, [first]);
  f.select(C, [D]); first.signal('playing'); first.signal('ended');
  const second = f.player;
  assert.notEqual(second.video, first.video);
  assert.equal(second.video.title, 'Cha Cha');
  assert.equal(second.plays, 1); assert.equal(f.media.pauses, 1);
  second.signal('ended'); second.signal('ended'); f.session.refresh();
  assert.deepEqual(f.clicks, ['next', 'next']);
  f.select(D, []); assert.equal(f.media.paused, false); assert.equal(f.cues.length, 2);
});

test('a just-attached recording can finish starting before yielding to its linked video', async () => {
  for (const start of ['playing', 'late album', 'late play', 'deadline', 'skip', 'seek', 'close']) {
    const f = fixture();
    f.session.start(); await settle();
    f.media.currentSrc = 'blob:next';
    f.media.currentTime = 0.02;
    if (start === 'late play') f.media.paused = true;
    const current = start === 'late album' ? { ...B, album: 'New release' } : B;
    f.queue = { queueId: 'q', current, upcoming: [C] };
    f.session.refresh();
    await settle();
    const cue = f.player;
    if (start === 'late play') {
      f.media.paused = false;
      f.emit('play');
    }
    assert.equal(f.media.muted, true, start);
    assert.equal(f.media.pauses, 0);
    f.clock.tick(200);
    const plays = ['playing', 'late album', 'late play'].includes(start);
    if (plays) { await f.media.play(); f.emit('playing'); }
    if (start === 'skip') f.clickTransport();
    if (start === 'seek') {
      f.doc.dispatchEvent(new Event('pointerdown'));
      f.media.currentTime = 50;
      f.emit('seeking');
    }
    if (start === 'close') f.session.stop();
    if (start === 'deadline') f.clock.tick(450);
    cue.signal('ready');
    const handedOff = plays || start === 'deadline';
    assert.equal(cue.plays, Number(handedOff), start);
    assert.equal(f.media.paused, handedOff, start);
    assert.equal(f.media.muted, false, start);
    f.session.stop();
    assert.equal(f.clock.timers.size, 0);
  }
});

test('a hidden cue survives Plex replacing the outgoing audio after selecting the next song', async () => {
  for (const reuse of [true, false]) {
    const f = fixture();
    f.session.start(); await settle();
    const outgoing = f.media;
    outgoing.currentTime = 185;
    f.queue = { queueId: 'q', current: B, upcoming: [C] };
    f.session.refresh();
    const cue = f.player;
    f.clock.tick(200);
    f.select(B, [C], reuse);
    f.emit('playing');
    cue.signal('ready');
    assert.equal(cue.plays, 1, 'the replacement recording yields to the same video');
    assert.equal(f.media.paused, true);
    assert.equal(f.cues.length, 1);
    assert.equal(outgoing.resumes, 0);
    cue.signal('returnToPlex');
    assert.equal(f.media.resumes, 1);
    assert.deepEqual(f.clicks, []);
    f.session.stop();
    assert.equal(f.clock.timers.size, 0);
  }
});

test('a ready video waits briefly for Plex to confirm the same selection again', async () => {
  const f = fixture();
  f.session.start(); await settle();
  f.select(B, [C]);
  const cue = f.player;
  const selection = f.queue;
  f.queue = null;
  cue.signal('ready');
  f.clock.tick(500);
  assert.equal(cue.plays, 0);
  f.queue = selection;
  f.session.refresh();
  assert.equal(cue.plays, 1);
  f.session.stop();
  assert.equal(f.media.resumes, 1);
  assert.equal(f.clock.timers.size, 0);
});

test('replacement audio cannot take over a cue after transport, a seek, another replacement or a late switch', async () => {
  for (const action of ['transport', 'seek', 'resume', 'late', 'mid-song', 'twice', 'queue']) {
    const f = fixture();
    f.session.start(); await settle();
    f.select(B, [C]);
    const cue = f.player;
    if (action === 'transport') f.clickTransport('playButton');
    if (action === 'seek') {
      f.media.seeking = true;
      f.media.dispatchEvent(new Event('seeking'));
    }
    if (action === 'resume') await f.media.play();
    if (action === 'late') f.clock.tick(1500);
    if (action === 'twice') f.select(B, [C]);
    if (action === 'queue') f.queue = null;
    f.media.currentSrc += '-new';
    f.media.paused = false;
    f.media.currentTime = action === 'mid-song' ? 45 : 0.05;
    f.emit('playing');
    cue.signal('ready');
    f.clock.tick(2000);
    f.session.refresh();
    assert.equal(cue.plays, 0, action);
    assert.equal(f.media.paused, false, action);
    assert.equal(cue.clears, 1, action);
    f.session.stop();
    assert.equal(f.clock.timers.size, 0);
  }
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
    f.clock.tick(1500);
    assert.equal(f.media.paused, false, loss);
    assert.equal(cue.clears, 1);
    f.queue = selection; f.session.refresh(); f.clock.tick(60000);
    assert.equal(f.media.resumes, 1);
    assert.equal(cue.plays, 0);
    assert.equal(f.cues.length, 1);
    assert.deepEqual(f.clicks, []);
  }
});

test('a saved link survives a queue reload but needs a fresh selection after pausing Plex', async () => {
  for (const loss of ['none', 'loading', 'selection changed']) {
    const f = fixture();
    f.session.start(); await settle();
    f.queue = null;
    f.session.refresh();
    assert.deepEqual(f.cues, []);
    assert.equal(f.media.pauses, 0);
    const pause = f.media.pause.bind(f.media);
    f.media.pause = () => {
      pause();
      if (loss === 'loading') f.queue = null;
      if (loss === 'selection changed') f.queue.current = D;
    };
    f.select(B, [D], true);
    const [cue] = f.cues;
    cue.signal('ready');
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
    const f = fixture(); f.session.start(); await settle(); f.select(B, [D]);
    const p = f.player; p.signal('ready');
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
  const f = fixture(); f.session.start(); await settle();
  f.select(B, [C, D]); await settle();
  const first = f.player;
  f.select(C, [B, D]); await settle();
  const second = f.player; first.signal('ready'); first.signal('playing'); first.signal('ended');
  assert.equal(second.video.title, C.title);
  assert.equal(first.clears, 1);
  assert.equal(first.plays, 0);
  f.select(D, []); second.signal('ready'); second.signal('ended');
  assert.equal(second.clears, 1);
  assert.equal(second.plays, 0);
  assert.equal(f.media.pauses, 0); assert.deepEqual(f.clicks, []);
});

test('an unconfirmed selection cannot advance, and disabling during lookahead leaves Plex playing', async () => {
  const f = fixture(); await f.handoff(); const p = f.player;
  f.queue = null; p.signal('ended'); assert.deepEqual(f.clicks, []); assert.equal(f.media.resumes, 1);
  const g = fixture(); g.session.start(); await settle(); g.session.stop();
  assert.deepEqual(g.cues, []);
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
  for (const action of ['timeout', 'stop', 'pagehide']) {
    const f = fixture();
    await f.handoff();
    f.player.signal('ended');
    await settle();
    const held = f.media.currentTime;
    f.clock.tick(650);
    assert.equal(f.media.paused, true, action);
    if (action === 'stop') f.session.stop();
    else if (action === 'pagehide') f.pip.dispatchEvent(new Event('pagehide'));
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

test('an unavailable successor leaves Plex in charge after a video or an unlinked song', async () => {
  for (const track of [B, A]) {
    const f = fixture({ synchronous: true });
    f.select(track, []);
    f.queue.atEnd = false;
    f.session.start(); await settle();
    if (track === B) f.player.signal('ended');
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

test('a failed Up next read gets exactly one fresh lookup when that song becomes current', async () => {
  for (const outcome of ['fails early', 'fails during selection', 'still unavailable']) {
    let reject, reads = 0;
    const f = fixture({ findVideo(entry) {
      if (entry !== B) return null;
      if (++reads === 1) return new Promise((_, fail) => { reject = fail; });
      if (outcome === 'still unavailable') throw Error('offline');
      return videos.get(entry.title);
    } });
    f.session.start(); await settle();
    if (outcome === 'fails during selection') f.select(B, []);
    reject(Error('timeout')); await settle();
    f.session.refresh(); await settle();
    if (outcome !== 'fails during selection') {
      assert.equal(reads, 1);
      assert.equal(f.cues.length, 0);
      f.select(B, []); await settle();
    }
    f.session.refresh(); await settle();
    assert.equal(reads, 2, outcome);
    if (outcome === 'still unavailable') assert.equal(f.media.pauses, 0);
    else {
      f.player.signal('ready');
      assert.equal(f.player.plays, 1);
    }
    f.session.stop();
  }
});

test('a failed local library read keeps Plex playing and does not repeat on each refresh', async () => {
  let calls = 0;
  const f = fixture({ findVideo: async () => { calls++; throw Error('timeout'); } });
  f.select(A, []); f.session.start(); await settle();
  for (let i = 0; i < 4; i++) f.session.refresh();
  assert.equal(calls, 1);
  assert.equal(f.media.pauses, 0);
  assert.match(f.status.text, /saved videos unavailable/i);
});

test('a matched successor is quiet through a late identity update and a failed video returns to its start', async () => {
  const f = fixture(); f.session.start(); await settle();
  f.media.ended = true; f.emit('ended');
  assert.equal(f.media.muted, true);
  f.queue = null; f.media.currentSrc += '-next'; f.media.ended = false;
  f.media.currentTime = 0.08; f.emit('playing');
  assert.equal(f.media.muted, true); assert.equal(f.media.pauses, 0);
  assert.deepEqual(f.cues, []);
  f.queue = { queueId: 'q', current: B, upcoming: [C] }; f.session.refresh();
  assert.equal(f.media.muted, false); assert.equal(f.media.paused, true);
  f.player.signal('ready');
  f.player.signal('error');
  assert.equal(f.media.paused, false); assert.equal(f.media.currentTime, 0);
  assert.deepEqual(f.clicks, []);
});

test('boundary silence ends on timeout, user action, reorder or disable, and respects an existing mute', async () => {
  for (const action of ['timeout', 'skip', 'off', 'seek', 'user', 'already muted']) {
    const f = fixture(); f.session.start(); await settle();
    if (action === 'already muted') f.media.muted = true;
    f.media.ended = true; f.emit('ended');
    assert.equal(f.media.muted, true);
    if (action === 'timeout') {
      f.clock.tick(649);
      assert.equal(f.media.muted, true);
      f.clock.tick(1);
    }
    if (action === 'skip') { f.queue.upcoming = [D]; f.session.refresh(); }
    if (action === 'off' || action === 'already muted') f.session.stop();
    if (action === 'seek') f.emit('seeking');
    if (action === 'user') f.doc.dispatchEvent(new Event('pointerdown'));
    assert.equal(f.media.muted, action === 'already muted');
    assert.deepEqual(f.cues, []);
    assert.equal(f.media.pauses, 0);
    f.session.stop();
  }
});

test('during video playback and a pending Next, only the selected link reaches the player', async () => {
  const f = fixture();
  f.session.start(); await settle();
  f.select(B, [C, D]); await settle();
  const first = f.player;
  first.signal('ready');
  first.signal('playing');
  f.session.refresh(); f.session.refresh();
  assert.deepEqual(f.nextTracks.at(-1), { entry: C, matched: true });
  assert.deepEqual(f.cues, [first]);
  assert.equal(f.player, first);
  assert.equal(f.status.text, 'Playing ' + B.title);
  assert.deepEqual(f.clicks, []);
  first.signal('ended'); await settle();
  assert.deepEqual(f.cues, [first]);
  assert.deepEqual(f.clicks, ['next']);
  f.select(C, [D]);
  const second = f.player;
  assert.equal(second.video.title, C.title);
  assert.equal(second.plays, 0);
  second.signal('ready');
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
  assert.deepEqual(f.cues.map(cue => cue.video.title), [B.title]);
  f.queue.upcoming = [D]; f.session.refresh(); await settle();
  assert.deepEqual(f.nextTracks.at(-1), { entry: D, matched: false });
  assert.equal(f.cues.length, 1);
});

test('a different occurrence of the same upload refreshes Up next without disturbing playback', async () => {
  const checked = [];
  const f = fixture({ synchronous: true, findVideo(entry) { checked.push(entry); return videos.get(entry.title); } });
  f.select(B, [C]); f.session.start(); await settle();
  const first = f.player;
  const again = { ...C, id: 'new occurrence' };
  f.queue.upcoming = [again]; f.session.refresh(); await settle();
  assert.deepEqual(checked, [B, C, again]);
  assert.deepEqual(f.nextTracks.at(-1), { entry: again, matched: true });
  assert.deepEqual(f.cues, [first]);
  assert.equal(f.player, first);
  assert.equal(first.clears, 0);
  first.signal('ended'); f.select(again, []);
  assert.equal(f.player.video.id, videos.get(C.title).id);
  assert.equal(f.player.plays, 1);
});

test('enlarging the PiP can retry a selected video that did not fit without looking it up again', async () => {
  const searches = [];
  const f = fixture({ findVideo(entry) { searches.push(entry); return videos.get(entry.title); } });
  f.select(B, []);
  f.media.paused = true;
  f.session.start(); await settle();
  const first = f.player; first.signal('error', 'size');
  f.session.refresh();
  assert.equal(f.cues.length, 1);
  assert.match(f.status.text, /More room needed/);
  f.pip.dispatchEvent(new Event('resize'));
  assert.equal(f.player.video.id, first.video.id);
  assert.notEqual(f.player.video, first.video);
  assert.deepEqual(searches, [B]);
  assert.equal(f.media.pauses, 0);
  f.session.stop();
});

test('unlinked songs stay in Plex and a saved Up next link stays local until Plex selects it', async () => {
  const checked = [];
  const f = fixture({ synchronous: true, findVideo(entry) { checked.push(entry); return videos.get(entry.title); } });
  f.select(A, [D, C, B]);
  f.session.start(); await settle();
  assert.equal(f.session.setVideosOnly, undefined);
  assert.deepEqual(checked, [A, D]);
  assert.deepEqual(f.nextTracks.at(-1), { entry: D, matched: false });
  assert.deepEqual(f.cues, []);
  assert.equal(f.media.pauses, 0);
  assert.match(f.status.text, /no saved video/i);
  f.media.ended = true; f.emit('ended');
  assert.equal(f.media.muted, false);
  f.select(D, [C, B]); await settle();
  assert.deepEqual(checked, [A, D, C]);
  assert.deepEqual(f.nextTracks.at(-1), { entry: C, matched: true });
  assert.equal(f.media.pauses, 0);
  assert.deepEqual(f.cues, []);
  f.select(C, []);
  assert.equal(f.player.video.title, C.title);
  assert.equal(f.player.plays, 1);
  assert.deepEqual(checked, [A, D, C]);
  assert.deepEqual(f.clicks, []);
});

test('an embedding denial, manual return or playback failure leaves the current song in Plex', async () => {
  for (const reason of ['unplayable', 'returnToPlex', 'size', 'timeout', 'livestream']) {
    const f = fixture();
    await f.handoff();
    const first = f.player;
    if (reason === 'returnToPlex') first.signal(reason);
    else first.signal('error', reason);
    first.signal('ended'); f.session.refresh();
    assert.deepEqual(f.clicks, [], reason);
    assert.equal(f.media.resumes, 1, reason);
  }
});

test('a denied video returns to Plex without retrying it or loading the linked successor', async () => {
  const f = fixture();
  f.session.start(); await settle();
  f.select(B, [C]); await settle();
  f.player.signal('error', 'unplayable');
  f.session.refresh();
  assert.deepEqual(f.nextTracks.at(-1), { entry: C, matched: true });
  assert.deepEqual(f.clicks, []);
  assert.equal(f.media.resumes, 1);
  assert.deepEqual(f.cues.map(c => c.video.title), [B.title]);
});

test('the album on selection can rule out a general link before any cue or pause', async () => {
  const f = fixture({ synchronous: true, findVideo: entry => entry.album ? null : videos.get(entry.title) });
  f.session.start(); await settle();
  assert.deepEqual(f.nextTracks.at(-1), { entry: B, matched: true });
  f.select({ ...B, album: 'Another release' }, []);
  await settle();
  assert.deepEqual(f.cues, []);
  assert.equal(f.media.pauses, 0);
  assert.deepEqual(f.clicks, []);
});

test('a late album replaces a hidden cue and restores the held song before consulting its album link', async () => {
  for (const albumLink of [null, { ...videos.get(B.title), id: 'album-video' }]) {
    const f = fixture({ findVideo: entry => entry.album ? albumLink : videos.get(entry.title) });
    f.select(B, []);
    f.media.currentTime = 68;
    f.session.start(); await settle();
    const stale = f.player;
    assert.equal(f.media.paused, true);
    f.queue.current = { ...B, album: 'Another release' };
    // A stale ready message can arrive before the next periodic refresh.
    if (albumLink) f.session.refresh();
    stale.signal('ready');
    assert.equal(stale.plays, 0);
    assert.equal(stale.clears, 1);
    assert.equal(f.media.resumes, 1);
    await settle();
    stale.signal('ready'); stale.signal('playing'); stale.signal('ended');
    if (albumLink) {
      assert.equal(f.player.video.id, albumLink.id);
      f.player.signal('ready');
      assert.equal(f.player.plays, 1);
      f.player.signal('returnToPlex');
    } else assert.equal(f.cues.length, 1);
    assert.equal(f.media.paused, false);
    assert.equal(f.media.currentTime, 68);
    assert.deepEqual(f.clicks, []);
  }
});

test('a late album leaves an already visible video and a voluntary return to Plex intact', async () => {
  for (const state of ['starting', 'blocked', 'playing']) {
    const f = fixture({ findVideo: entry => entry.album ? null : videos.get(entry.title) });
    f.select(B, []);
    f.session.start(); await settle();
    const active = f.player;
    active.signal('ready');
    if (state !== 'starting') active.signal(state);
    f.queue.current = { ...B, album: 'Another release' };
    f.session.refresh(); await settle();
    assert.equal(f.player, active);
    assert.equal(active.plays, 1);
    assert.equal(f.media.resumes, 0);
    active.signal('returnToPlex');
    f.queue.current = B;
    f.session.refresh(); await settle();
    assert.equal(f.media.resumes, 1);
    assert.equal(f.cues.length, 1);
  }
});

test('pausing Plex can reveal an album that rules out the selected video', async () => {
  const f = fixture({ synchronous: true, findVideo: entry => entry.album ? null : videos.get(entry.title) });
  f.session.start(); await settle();
  const pause = f.media.pause.bind(f.media);
  f.media.pause = () => {
    pause();
    f.queue.current = { ...B, album: 'Another release' };
  };
  f.select(B, [], true); await settle();
  const [stale] = f.cues;
  assert.equal(stale.plays, 0);
  assert.equal(stale.clears, 1);
  assert.equal(f.media.resumes, 1);
  assert.equal(f.media.paused, false);
});

test('Save for later retires just this occurrence across seeks and library or queue refreshes', async () => {
  let saved;
  const f = fixture({
    synchronous: true,
    findVideo: () => saved,
    isDeferred: (entry, queueId) => saved && queueId === 'q' && entry.id === B.id,
  });
  f.select(B, []);
  f.session.start(); await settle();
  saved = videos.get(B.title);
  f.session.libraryChanged();
  f.media.currentTime = 42; f.emit('seeking');
  const snapshot = f.queue;
  f.queue = null; f.session.refresh();
  f.queue = snapshot; f.session.refresh();
  f.session.libraryChanged(); await settle();
  assert.deepEqual(f.cues, []);
  assert.equal(f.media.pauses, 0);
  assert.equal(f.media.currentTime, 42);
  assert.equal(f.status.text, 'Watching the Plex queue');
  f.select({ ...B, id: 'repeat' }, []); await settle();
  assert.equal(f.player.video.id, saved.id);
  assert.equal(f.player.plays, 1);
});

test('Play now passes the held fraction only for this selection and only for finite lengths', async () => {
  for (const [duration, expected] of [[240, 0.25], [Infinity, 0], [NaN, 0], [0, 0], [50, 0]]) {
    let defer = true;
    const f = fixture({ synchronous: true, isDeferred: () => defer });
    f.select(B, [C]);
    f.session.start(); await settle();
    f.media.currentTime = 60;
    f.media.duration = duration;
    defer = false;
    f.session.libraryChanged({ playNow: true }); await settle();
    assert.equal(f.player.progress, expected);
    f.player.signal('returnToPlex');
    assert.equal(f.media.currentTime, 60);
    f.select(C, []);
    f.media.duration = 240;
    f.media.currentTime = 60;
    await settle();
    assert.equal(f.player.video.id, videos.get(C.title).id);
    assert.equal(f.player.progress, 0);
    f.session.stop();
  }
});

test('only Play now can reactivate a deferred or returned occurrence at the current Plex position', async () => {
  let defer = true;
  const f = fixture({ synchronous: true, isDeferred: () => defer });
  f.select(B, []);
  f.session.start(); await settle();
  f.media.currentTime = 84;
  assert.deepEqual(f.cues, []);
  defer = false;
  f.session.libraryChanged({ playNow: true }); await settle();
  assert.equal(f.player.plays, 1);
  assert.equal(f.media.paused, true);
  f.player.signal('returnToPlex');
  f.session.libraryChanged(); await settle();
  assert.equal(f.cues.length, 1);
  assert.equal(f.media.currentTime, 84);
  assert.equal(f.media.paused, false);
  f.session.libraryChanged({ playNow: true }); await settle();
  assert.equal(f.cues.length, 2);
  assert.equal(f.player.plays, 1);
  assert.equal(f.media.paused, true);
});

test('removing a link during an unfinished cue returns the hold and rejects late messages', async () => {
  let saved = videos.get(B.title);
  const f = fixture({ findVideo: () => saved });
  f.select(B, []);
  f.session.start(); await settle();
  const stale = f.player;
  assert.equal(f.media.paused, true);
  saved = null;
  f.session.libraryChanged(); await settle();
  stale.signal('ready'); stale.signal('playing'); stale.signal('ended');
  assert.equal(stale.clears, 1);
  assert.equal(stale.plays, 0);
  assert.equal(f.media.resumes, 1);
  assert.deepEqual(f.clicks, []);
});

test('editing a saved successor updates its link locally until Plex selects it', async () => {
  let next = videos.get(C.title);
  const f = fixture({ synchronous: true, findVideo: entry => entry === C ? next : videos.get(entry.title) });
  f.select(B, [C]);
  f.session.start(); await settle();
  const original = f.player;
  assert.deepEqual(f.nextTracks.at(-1), { entry: C, matched: true });
  next = { ...next, id: 'new-next' };
  f.session.libraryChanged(); await settle();
  assert.deepEqual(f.cues, [original]);
  assert.equal(original.clears, 0);
  original.signal('ended'); await settle();
  assert.deepEqual(f.cues, [original]);
  f.select(C, []);
  assert.equal(f.player.video.id, 'new-next');
  assert.equal(f.player.plays, 1);
});

test('library edits leave visible playback running until an explicit Play now', async () => {
  const library = new Map(videos);
  const f = fixture({ synchronous: true, findVideo: entry => library.get(entry.title) });
  f.select(B, [C]);
  f.session.start(); await settle();
  const original = f.player;
  const position = f.media.currentTime;
  library.set(B.title, { ...videos.get(B.title), id: 'new-current' });
  f.session.libraryChanged(); await settle();
  assert.equal(f.player, original);
  assert.equal(f.media.resumes, 0);
  assert.deepEqual(f.cues, [original]);
  f.session.libraryChanged({ playNow: true }); await settle();
  original.signal('ended');
  assert.equal(original.clears, 1);
  assert.equal(f.player.video.id, 'new-current');
  assert.equal(f.player.plays, 1);
  assert.equal(f.media.paused, true);
  f.player.signal('error');
  assert.equal(f.media.paused, false);
  assert.equal(f.media.currentTime, position);
  assert.deepEqual(f.clicks, []);
});

test('removing a link invalidates a pending local read even while the queue is temporarily unavailable', async () => {
  let pending;
  const f = fixture({ findVideo: (entry, signal) => pending ? null
    : new Promise(resolve => { pending = { signal, resolve }; }) });
  f.select(B, []);
  f.session.start();
  const queue = f.queue;
  f.queue = null;
  f.session.libraryChanged();
  assert.equal(pending.signal.aborted, true);
  pending.resolve(videos.get(B.title)); await settle();
  f.queue = queue; f.session.refresh(); await settle();
  assert.deepEqual(f.cues, []);
  assert.equal(f.media.pauses, 0);
  assert.deepEqual(f.clicks, []);
});

test('a short repeat-all queue can replay a linked video after an unlinked song', async () => {
  const f = fixture({ synchronous: true });
  f.select(B, [A]); f.session.start(); await settle();
  for (let i = 0; i < 2; i++) {
    assert.equal(f.player.plays, 1);
    f.player.signal('ended');
    f.select(A, [B]); await settle();
    assert.equal(f.media.pauses, 0);
    f.select(B, [A]); await settle();
  }
  assert.deepEqual(f.clicks, ['next', 'next']);
  assert.equal(f.player.plays, 1);
});
