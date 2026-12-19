((root) => {
  const playerContainer = '[class*="Player-miniPlayerContainer-"], [class*="Player-fullPlayerContainer-"]';
  const transportButtons = ['nextButton', 'previousButton', 'resumeButton', 'playButton', 'pauseButton']
    .map(id => '[data-testid="' + id + '"]').join(', ');

  const mediaEvents = ['ended', 'loadstart', 'loadeddata', 'play', 'playing', 'seeking', 'volumechange'];
  const advanceFailed = 'Could not advance · continuing in Plex';

  function sameEntry(a, b) {
    return a && b && a.id === b.id && a.title === b.title && a.artist === b.artist;
  }

  function create(host, pip, source, { findVideo, createPlayer, onStatus, onNext, onStop, onPlayback }) {
    const read = () => host.PlexLyricsPipQueue.read(host);
    let player;
    let turn;
    let advancing;
    let prepared;
    let entries = [];
    let boundary;
    let closed = false;
    let clearing = false;
    let videosOnly = false;
    const skipped = new Set();
    let status = '';
    let canSetUp = false;

    function message(text, setup = false) {
      if (text === status && setup === canSetUp) return;
      status = text;
      canSetUp = setup;
      onStatus?.(text, setup);
    }

    function selected(t, q) {
      return q?.queueId === t.queueId && sameEntry(t.entry, q.current);
    }

    function stillPaused(t) {
      const media = t.media;
      return media && source.getPrimaryMediaElement() === media && media.currentSrc === t.src && media.paused
        && !media.ended && !media.seeking && Math.abs(media.currentTime - t.position) < 0.1;
    }

    // Mute only across a known transition. Plex may recycle the outgoing
    // element or attach a fresh one before publishing the next Media Session.
    function releaseBoundary() {
      if (!boundary) return;
      const { muted, timer, observer } = boundary;
      boundary = null;
      host.clearTimeout(timer);
      observer?.disconnect();
      for (const media of muted) {
        if (media.muted) media.muted = false;
      }
    }

    function quietOutput() {
      const media = source.getPrimaryMediaElement();
      if (boundary && media?.closest?.(playerContainer) === boundary.container && !media.muted && !boundary.muted.has(media)) {
        boundary.muted.add(media);
        media.muted = true;
      }
    }

    function armBoundary(q, media) {
      const [outgoing, next] = entries;
      if (!next || next.state === 'unavailable' || (!videosOnly && (!next.match || next.failed))
        || !selected(outgoing, q) || !sameEntry(q.upcoming[0], next.entry)
        || !media || media.muted || media.volume === 0) return;
      const container = media.closest?.(playerContainer);
      if (!container) return;
      releaseBoundary();
      const transition = { outgoing, next, container, muted: new Set() };
      boundary = transition;
      transition.timer = host.setTimeout(() => {
        // Media Session changes need not fire another DOM event.
        refresh();
        if (boundary === transition) releaseBoundary();
      }, 650);
      quietOutput();
      if (host.MutationObserver) {
        boundary.observer = new host.MutationObserver(quietOutput);
        boundary.observer.observe(container, { childList: true, subtree: true });
      }
    }

    function mediaEvent(event) {
      if (event.target !== source.getPrimaryMediaElement()) return;
      if (event.type === 'seeking' || event.type === 'volumechange') {
        if (event.type === 'seeking' || (boundary?.muted.has(event.target) && !event.target.muted)) releaseBoundary();
        return;
      }
      if (event.type === 'ended') {
        if (event.target.ended) armBoundary(read(), event.target);
      } else {
        if (boundary && boundary.muted.has(event.target) && !event.target.muted) releaseBoundary();
        quietOutput();
        refresh();
      }
    }

    function ownsHold(t, q) {
      return (!q || selected(t, q)) && stillPaused(t);
    }

    function resumeHeld(t) {
      if (t.silentStart && t.position > 0) {
        try { t.media.currentTime = 0; } catch { /* The stream may no longer be seekable. */ }
      }
      t.media.play().catch(() => source.showToast('Playback paused', 'Press Play in Plex to continue.'));
    }

    // Dispatching Next does not confirm selection. Keep the outgoing hold
    // separate from the next cue until Plex takes over or the wait expires.
    function settleAdvance(t, resume = false) {
      if (!t || t !== advancing) return;
      advancing = null;
      host.clearTimeout(t.timer);
      t.removeListeners();
      if (resume) {
        releaseBoundary();
        if (ownsHold(t, read())) {
          resumeHeld(t);
          if (!closed && !turn) message(advanceFailed);
        }
      }
    }

    function finish(t, { advance = false, resume = true, reason = '' } = {}) {
      if (!t || turn !== t) return;
      // Clear ownership before the iframe teardown or a Plex click can call back.
      turn = null;
      clearing = true;
      try {
        t.removeListeners?.();
        if (t.video) player.clear();
        if (!t.media || !resume) return;
        let q = read();
        if (advance && selected(t, q) && stillPaused(t)) {
          if (q.atEnd) return; // The last video finished. Leave the recording paused.
          if (q.upcoming.length && source.hasPlayerControl('next')) {
            armBoundary(q, t.media);
            if (source.clickPlayerControl('next') && !closed) {
              advancing = t;
              watchPlayback(t, () => settleAdvance(t));
              t.timer = host.setTimeout(() => settleAdvance(t, true), 2000);
              queueMicrotask(refresh);
              return;
            }
            releaseBoundary();
            q = read(); // Even an unsuccessful click can change Plex's selection.
          }
          reason = advanceFailed;
        }
        if (ownsHold(t, q)) resumeHeld(t);
      } finally {
        clearing = false;
        if (!closed) message(reason || 'Watching the Plex queue');
      }
    }

    function holdSelected(t) {
      const media = source.getPrimaryMediaElement();
      const waiting = t.video ? 'Ready for ' + t.entry.title : 'Checking ' + t.entry.title;
      if (!media || !media.currentSrc || media.ended || media.seeking || media.paused || media.readyState < 2) {
        message(waiting + ' · waiting for local playback');
        return;
      }
      if ((media.muted && !boundary?.muted.has(media)) || media.volume === 0) {
        message(waiting + ' · Plex is muted');
        return;
      }
      t.media = media;
      t.src = media.currentSrc;
      t.silentStart = boundary?.next === t.slot && boundary.muted.has(media) && media.currentTime < 0.75;
      media.pause();
      releaseBoundary();
      if (!media.paused) { finish(t); return; }
      t.position = media.currentTime;
      watchPlayback(t, () => finish(t, { resume: false }));
    }

    function watchPlayback(t, cancel) {
      const media = t.media;
      const userTookOver = () => {
        if (!stillPaused(t)) cancel();
      };
      const transportClick = e => {
        if (e.target.closest?.(transportButtons)) cancel();
      };
      media.addEventListener('play', userTookOver);
      media.addEventListener('seeking', userTookOver);
      host.document.addEventListener('click', transportClick, true);
      t.removeListeners = () => {
        media.removeEventListener('play', userTookOver);
        media.removeEventListener('seeking', userTookOver);
        host.document.removeEventListener('click', transportClick, true);
      };
    }

    function followSelected(t) {
      if (t.media && !stillPaused(t)) { finish(t, { resume: false }); return; }
      if (!t.media) holdSelected(t);
      if (turn !== t || !t.media || t.phase !== 'ready') return;
      t.phase = 'starting';
      message('Starting ' + t.video.title);
      try { player.play(Math.round(t.media.volume * 100)); }
      catch { playerEvent('error', t.video); }
    }

    async function search(slot) {
      slot.state = 'searching';
      try {
        slot.match = await findVideo(slot.entry, slot.lookup.signal);
        slot.state = slot.match ? 'found' : 'missing';
      } catch {
        slot.state = 'unavailable';
      }
      if (!slot.lookup.signal.aborted) refresh();
    }

    function cue(t) {
      // The cue object identifies this occurrence even across duplicate uploads.
      t.video = prepared?.slot === t.slot ? prepared.video : { ...t.slot.match };
      prepared = null;
      t.phase = 'loading';
      message('Preparing ' + t.video.title);
      try { player.cue(t.video); } catch { playerEvent('error', t.video); }
    }

    // The recording can be held during a lookup using the same ownership and
    // cancellation rules as a video. Only a confirmed miss can advance Plex.
    function checkSelection(t, q) {
      if (t.slot.state === 'unavailable') {
        finish(t, { reason: 'Video catalog unavailable · continuing in Plex' });
        return;
      }
      if (t.slot.match && !t.slot.unplayable) {
        cue(t);
        if (turn === t) followSelected(t);
        return;
      }
      if (!t.media) holdSelected(t);
      if (turn !== t || !t.media) return;
      if (!stillPaused(t)) { finish(t, { resume: false }); return; }
      if (t.slot.state === 'searching') {
        message('Searching for ' + t.entry.title);
        return;
      }
      const next = q.upcoming[0];
      if (!next && !q.atEnd) {
        finish(t, { reason: advanceFailed });
        return;
      }
      if (!next || skipped.has(next.id)) {
        message('No more videos · turn off skipping to resume Plex');
        return;
      }
      skipped.add(t.entry.id);
      finish(t, { advance: true, reason: 'Skipping ' + t.entry.title });
    }

    function retainEntries(fresh) {
      for (const old of entries) if (!fresh.includes(old)) old.lookup.abort();
      entries = fresh;
      if (prepared && !fresh.includes(prepared.slot)) {
        prepared = null;
        player.prepare(null);
      }
    }

    function refresh() {
      if (!player || closed || clearing) return;
      const q = read();
      if (advancing && !ownsHold(advancing, q)) settleAdvance(advancing);
      if (!q?.queueId) {
        onNext?.(null);
        if (turn?.media && !stillPaused(turn)) finish(turn, { resume: false });
        else if (turn?.phase === 'checking' && turn.slot.state !== 'searching') finish(turn);
        return;
      }
      if (entries[0]?.queueId !== q.queueId) skipped.clear();
      const wanted = [q.current, ...q.upcoming.slice(0, videosOnly ? 3 : 1)];
      const fresh = [];
      let upcoming;
      for (const entry of wanted) {
        let slot = entries.find(s => s.queueId === q.queueId && sameEntry(s.entry, entry));
        // Repeat-all can put the old selection back in the lookahead immediately.
        if (!slot || (fresh.length && slot === entries[0])) {
          slot = { queueId: q.queueId, entry, lookup: new AbortController(), state: 'new' };
        }
        fresh.push(slot);
        // A reorder can move an in-flight search behind a new candidate.
        // Retain only contiguous misses and the first match or unresolved entry.
        if (fresh.length > 1 && (!videosOnly || (slot.state !== 'missing' && !slot.unplayable))) {
          upcoming = slot;
          break;
        }
      }
      retainEntries(fresh);
      const [current, next] = entries;
      if (boundary && !(boundary.next === current || (boundary.outgoing === current && boundary.next === next))) releaseBoundary();
      if (current.state === 'new') search(current);
      if (upcoming?.state === 'new' && current.state !== 'searching') search(upcoming);
      onNext?.(upcoming?.entry, !!upcoming?.match && !upcoming.failed);

      const check = videosOnly && !current.used &&
        (current.state === 'searching' || current.state === 'missing' || current.unplayable);
      const playCurrent = current.match && !current.used && !current.failed;
      if (turn && turn.slot !== current && (turn.media || turn.phase === 'checking' || turn.slot !== next || check || playCurrent)) {
        if (!turn.media) turn.slot.used = false;
        finish(turn, { resume: false });
      }
      if (check) {
        current.used = true;
        turn = { slot: current, entry: current.entry, queueId: q.queueId, phase: 'checking' };
      }
      if (turn) {
        if (turn.phase === 'checking') checkSelection(turn, q);
        else if (turn.slot === current) {
          followSelected(turn);
          if (turn?.phase === 'playing' && upcoming?.match && !upcoming.failed && !upcoming.used &&
              prepared?.slot !== upcoming) {
            prepared = { slot: upcoming, video: { ...upcoming.match } };
            player.prepare(prepared.video);
          }
        }
        return;
      }
      const slot = playCurrent ? current : next;
      if (slot?.match && !slot.failed && !slot.used && current.state !== 'searching') {
        slot.used = true;
        const t = { slot, entry: slot.entry, queueId: q.queueId };
        turn = t;
        cue(t);
        if (turn === t && slot === current) followSelected(t);
      } else if (!current.used && current.state !== 'found') {
        if (current.state === 'searching') message('Searching for ' + current.entry.title);
        else if (current.state === 'unavailable') message('Video catalog unavailable · continuing in Plex');
        else message('No catalog video for ' + current.entry.title);
      }
    }

    function playerEvent(event, video, reason) {
      const t = turn;
      if (!t || t.video !== video) return;
      if (event === 'error' || event === 'returnToPlex') {
        if (event === 'error' && reason !== 'size' && reason !== 'hidden') {
          onPlayback?.(t.slot.match, 'failed', reason || 'player_error');
        }
        t.slot.failed = true;
        t.slot.needsRoom = reason === 'size' && !t.media;
        if (reason === 'unplayable') {
          t.slot.unplayable = true;
          if (videosOnly && t.media) {
            t.video = null;
            t.phase = 'checking';
          } else {
            t.slot.used = false;
            finish(t, { reason: 'Video unavailable · continuing in Plex' });
          }
          refresh();
          return;
        }
        releaseBoundary();
        const status = reason === 'size' ? 'More room needed for video · continuing in Plex' : 'Video unavailable · continuing in Plex';
        finish(t, { reason: event === 'error' ? status : '' });
        return;
      }
      if (event === 'ready' && t.phase === 'loading') {
        t.phase = 'ready';
        message('Ready for ' + video.title, true);
        refresh();
        return;
      }
      const q = read();
      if (!t.media || !stillPaused(t) || (q && !selected(t, q))) { finish(t); return; }
      if (event === 'blocked') {
        onPlayback?.(t.slot.match, 'blocked', 'autoplay');
        message('Press Play in the video or return to Plex');
      } else if (event === 'playing') {
        onPlayback?.(t.slot.match, 'started');
        skipped.clear();
        t.phase = 'playing';
        message('Playing ' + video.title);
        refresh();
      } else if (event === 'ended' && t.phase === 'playing') {
        onPlayback?.(t.slot.match, 'completed');
        finish(t, { advance: true });
      }
    }

    function retryAfterResize() {
      const waiting = entries.filter(slot => slot.needsRoom);
      if (!waiting.length) return;
      for (const slot of waiting) {
        slot.needsRoom = slot.used = slot.failed = false;
      }
      pip.requestAnimationFrame(refresh);
    }

    function start() {
      if (player || closed) return;
      const callbacks = {};
      for (const event of ['ready', 'playing', 'ended', 'blocked', 'error', 'returnToPlex']) {
        callbacks[event] = (video, reason) => playerEvent(event, video, reason);
      }
      try { player = createPlayer(callbacks); } catch { stop(); return; }
      for (const name of mediaEvents) host.document.addEventListener(name, mediaEvent, true);
      for (const doc of [host.document, pip.document]) {
        doc?.addEventListener('pointerdown', releaseBoundary, true);
        doc?.addEventListener('keydown', releaseBoundary, true);
      }
      pip.addEventListener('resize', retryAfterResize);
      pip.addEventListener('pagehide', stop);
      message('Watching the Plex queue');
      refresh();
    }

    function setup() {
      refresh();
      if (turn?.phase === 'ready' && canSetUp) player.setup?.();
    }

    function setVideosOnly(enabled) {
      if (closed || videosOnly === enabled) return;
      videosOnly = enabled;
      skipped.clear();
      if (!enabled) {
        // Revocation cannot depend on a fresh snapshot during a Plex reload.
        retainEntries(entries.slice(0, 2));
        releaseBoundary();
        if (advancing?.phase === 'checking') settleAdvance(advancing, true);
        if (turn?.phase === 'checking') {
          turn.slot.used = false;
          finish(turn);
        }
      }
      refresh();
    }

    function stop() {
      if (closed) return;
      closed = true;
      for (const name of mediaEvents) host.document.removeEventListener(name, mediaEvent, true);
      for (const doc of [host.document, pip.document]) {
        doc?.removeEventListener('pointerdown', releaseBoundary, true);
        doc?.removeEventListener('keydown', releaseBoundary, true);
      }
      releaseBoundary();
      settleAdvance(advancing, true);
      for (const slot of entries) slot.lookup.abort();
      pip.removeEventListener('resize', retryAfterResize);
      pip.removeEventListener('pagehide', stop);
      finish(turn);
      player?.destroy();
      onStop?.();
    }

    return { start, refresh, setup, setVideosOnly, stop, playback: () => player?.playback(), control: (action, value) => player?.control(action, value) };
  }

  const api = Object.freeze({ create });
  root.PlexLyricsPipQueuedVideo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
