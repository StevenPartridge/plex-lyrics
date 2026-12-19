((root) => {
  const mediaEvents = ['ended', 'loadstart', 'loadeddata', 'play', 'playing', 'seeking', 'volumechange'];
  const advanceFailed = 'Could not advance · continuing in Plex';

  // An error or explicit return ends any cue. Other player notifications
  // have authority only after the matching command for this occurrence.
  const playerEvents = {
    loading: ['ready'],
    starting: ['blocked', 'playing'],
    blocked: ['playing'],
    playing: ['ended'],
  };

  function sameEntry(a, b) {
    return a && b && a.id === b.id && a.title === b.title && a.artist === b.artist;
  }

  // A queue slot has one disposition. Only an explicit catalog miss or
  // embedding denial may authorize a skip. A completed turn stays retired
  // until Plex gives the occurrence a fresh turn in the loaded queue.
  /** @typedef {'new'|'searching'|'unavailable'|'missing'|'found'|'unplayable'|'needsRoom'|'done'} SlotState */
  function confirmedMiss(slot) {
    return slot.state === 'missing' || slot.state === 'unplayable';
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
    let videosOnly = false;
    const skipped = new Set();
    let status = '';

    function message(text) {
      if (text === status) return;
      status = text;
      onStatus?.(text);
    }

    function selected(t, q) {
      return q?.queueId === t.queueId && sameEntry(t.entry, q.current);
    }

    function stillPaused(t) {
      const media = t.media;
      return media && source.getPrimaryMediaElement() === media && media.currentSrc === t.src && media.paused
        && !media.ended && !media.seeking && Math.abs(media.currentTime - t.position) < 0.1;
    }

    // Limit silence to a known transition. Only the adapter identifies and
    // restores outputs, including those attached during a player update.
    function releaseBoundary() {
      if (!boundary) return;
      const { mute, timer } = boundary;
      boundary = null;
      host.clearTimeout(timer);
      mute.release();
    }

    function armBoundary(q, media) {
      const [outgoing, next] = entries;
      if (!next || (next.state !== 'found' && !(videosOnly && (next.state === 'searching' || confirmedMiss(next))))
        || !selected(outgoing, q) || !sameEntry(q.upcoming[0], next.entry)) return;
      const mute = source.mutePlayerOutput(media);
      if (!mute) return;
      releaseBoundary();
      const transition = { outgoing, next, mute };
      boundary = transition;
      transition.timer = host.setTimeout(() => {
        // Media Session changes need not fire another DOM event.
        refresh();
        if (boundary === transition) releaseBoundary();
      }, 650);
    }

    function mediaEvent(event) {
      if (event.target !== source.getPrimaryMediaElement()) return;
      if (event.type === 'seeking' || event.type === 'volumechange') {
        if (event.type === 'seeking' || (boundary?.mute.ownsMute(event.target) && !event.target.muted)) releaseBoundary();
        return;
      }
      if (event.type === 'ended') {
        if (event.target.ended) armBoundary(read(), event.target);
      } else {
        if (boundary?.mute.ownsMute(event.target) && !event.target.muted) releaseBoundary();
        boundary?.mute.refresh();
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

    function finish(t, { advance = false, resume = true, reason = '', outcome = 'done' } = {}) {
      if (!t || turn !== t || t.phase === 'finishing') return;
      // Reject re-entry before the iframe teardown or a Plex click can call back.
      const skipping = t.phase === 'checking';
      t.phase = 'finishing';
      if (t.slot.state === 'searching' && outcome === 'done') t.slot.lookup.abort();
      t.slot.state = outcome;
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
              advancing.skipping = skipping;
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
        turn = null;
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
      if ((media.muted && !boundary?.mute.ownsMute(media)) || media.volume === 0) {
        message(waiting + ' · Plex is muted');
        return;
      }
      t.media = media;
      t.src = media.currentSrc;
      t.silentStart = boundary?.next === t.slot && boundary.mute.ownsMute(media) && media.currentTime < 0.75;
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
      const stopObservingTransport = source.observeTransportClicks(cancel);
      media.addEventListener('play', userTookOver);
      media.addEventListener('seeking', userTookOver);
      t.removeListeners = () => {
        media.removeEventListener('play', userTookOver);
        media.removeEventListener('seeking', userTookOver);
        stopObservingTransport();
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
      const { signal } = slot.lookup;
      try {
        const match = await findVideo(slot.entry, signal);
        if (signal.aborted) return;
        slot.match = match;
        slot.state = match ? 'found' : 'missing';
      } catch {
        if (signal.aborted) return;
        slot.state = 'unavailable';
      }
      refresh();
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
      if (t.slot.state === 'found') {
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
      if (!confirmedMiss(t.slot)) { finish(t); return; }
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
      if (!player || closed || turn?.phase === 'finishing') return;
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
        if (fresh.length > 1 && (!videosOnly || !confirmedMiss(slot))) {
          upcoming = slot;
          break;
        }
      }
      retainEntries(fresh);
      const [current, next] = entries;
      if (boundary && !(boundary.next === current || (boundary.outgoing === current && boundary.next === next))) releaseBoundary();
      if (current.state === 'new') search(current);
      if (upcoming?.state === 'new' && current.state !== 'searching') search(upcoming);
      onNext?.(upcoming?.entry, upcoming?.state === 'found');

      const check = videosOnly && (current.state === 'searching' || confirmedMiss(current));
      const playCurrent = current.state === 'found';
      if (turn && turn.slot !== current && (turn.media || turn.phase === 'checking' || turn.slot !== next || check || playCurrent)) {
        finish(turn, { resume: false, outcome: turn.media ? 'done' : turn.slot.state });
      }
      if (check && !turn) {
        turn = { slot: current, entry: current.entry, queueId: q.queueId, phase: 'checking' };
      }
      if (turn) {
        if (turn.phase === 'checking') checkSelection(turn, q);
        else if (turn.slot === current) {
          followSelected(turn);
          if (turn?.phase === 'playing' && upcoming?.state === 'found' &&
              prepared?.slot !== upcoming) {
            prepared = { slot: upcoming, video: { ...upcoming.match } };
            player.prepare(prepared.video);
          }
        }
        return;
      }
      const slot = playCurrent ? current : next;
      if (slot?.state === 'found' && current.state !== 'searching') {
        const t = { slot, entry: slot.entry, queueId: q.queueId };
        turn = t;
        cue(t);
        if (turn === t && slot === current) followSelected(t);
      } else if (current.state === 'searching') message('Searching for ' + current.entry.title);
      else if (current.state === 'unavailable') message('Video catalog unavailable · continuing in Plex');
      else if (current.state === 'missing') message('No catalog video for ' + current.entry.title);
    }

    function playerEvent(event, video, reason) {
      const t = turn;
      if (!t || !video || t.video !== video || t.phase === 'finishing') return;
      if (event === 'error' || event === 'returnToPlex') {
        if (event === 'error' && reason !== 'size' && reason !== 'hidden') {
          onPlayback?.(t.slot.match, 'failed', reason || 'player_error');
        }
        if (reason === 'unplayable') {
          if (videosOnly && t.media) {
            t.slot.state = 'unplayable';
            t.video = null;
            t.phase = 'checking';
          } else {
            finish(t, { reason: 'Video unavailable · continuing in Plex', outcome: 'unplayable' });
          }
          refresh();
          return;
        }
        releaseBoundary();
        const status = reason === 'size' ? 'More room needed for video · continuing in Plex' : 'Video unavailable · continuing in Plex';
        const outcome = reason === 'size' && !t.media ? 'needsRoom' : 'done';
        finish(t, { reason: event === 'error' ? status : '', outcome });
        return;
      }
      if (!playerEvents[t.phase]?.includes(event)) return;
      if (event === 'ready') {
        t.phase = 'ready';
        message('Ready for ' + video.title);
        refresh();
        return;
      }
      const q = read();
      if (!t.media || !stillPaused(t) || (q && !selected(t, q))) { finish(t); return; }
      if (event === 'blocked') {
        t.phase = 'blocked';
        onPlayback?.(t.slot.match, 'blocked', 'autoplay');
        message('Press Play in the video or return to Plex');
      } else if (event === 'playing') {
        onPlayback?.(t.slot.match, 'started');
        skipped.clear();
        t.phase = 'playing';
        message('Playing ' + video.title);
        refresh();
      } else if (event === 'ended') {
        onPlayback?.(t.slot.match, 'completed');
        finish(t, { advance: true });
      }
    }

    function retryAfterResize() {
      const waiting = entries.filter(slot => slot.state === 'needsRoom');
      if (!waiting.length) return;
      for (const slot of waiting) slot.state = 'found';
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

    function setVideosOnly(enabled) {
      if (closed || videosOnly === enabled) return;
      videosOnly = enabled;
      skipped.clear();
      if (!enabled) {
        // Revocation cannot depend on a fresh snapshot during a Plex reload.
        retainEntries(entries.slice(0, 2));
        releaseBoundary();
        if (advancing?.skipping) settleAdvance(advancing, true);
        if (turn?.phase === 'checking') {
          finish(turn, { outcome: turn.slot.state });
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

    return { start, refresh, setVideosOnly, stop, playback: () => player?.playback(), control: (action, value) => player?.control(action, value) };
  }

  const api = Object.freeze({ create });
  root.PlexLyricsPipQueuedVideo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
