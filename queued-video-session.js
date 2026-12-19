((root) => {
  const mediaEvents = ['ended', 'loadstart', 'loadeddata', 'play', 'playing', 'seeking', 'volumechange'];
  const advanceFailed = 'Could not advance · continuing in Plex';
  const boundaryMs = 650;
  const nextDeadlineMs = 2000;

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
  /** @typedef {{ queueId: string, entry: {id: string, artist: string, title: string}, state: SlotState, lookup: AbortController, match?: object }} QueueSlot */
  /** @typedef {{ slot: QueueSlot, media: HTMLMediaElement, src: string, position: number, silentStart: boolean }} Hold */

  function confirmedMiss(slot) {
    return slot.state === 'missing' || slot.state === 'unplayable';
  }

  function checkForSkip(slot) {
    return slot.state === 'searching' || confirmedMiss(slot);
  }

  function create(host, pip, source, { findVideo, createPlayer, onStatus, onNext, onStop, onPlayback }) {
    const read = () => host.PlexLyricsPipQueue.read(host);
    let player;
    // Plex owns playback unless a selected turn has a hold. Only a valid
    // Next transfers that hold to pending recovery. The next cue may load
    // while we wait, but cannot acquire the output until Plex takes over.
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

    function selected(slot, q) {
      return q?.queueId === slot.queueId && sameEntry(slot.entry, q.current);
    }

    /** @param {Hold} hold */
    function stillPaused(hold) {
      const { media, src, position } = hold;
      return source.getPrimaryMediaElement() === media && media.currentSrc === src && media.paused
        && !media.ended && !media.seeking && Math.abs(media.currentTime - position) < 0.1;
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
      if (!next || (next.state !== 'found' && !(videosOnly && checkForSkip(next)))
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
      }, boundaryMs);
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

    function ownsHold(hold, q) {
      // Plex can temporarily lose the queue ID while retaining the entry.
      // A known change to either identity revokes the hold immediately.
      if (q?.queueId && q.queueId !== hold.slot.queueId) return false;
      if (q && !sameEntry(hold.slot.entry, q.current)) return false;
      return stillPaused(hold);
    }

    function resumeHeld({ media, silentStart, position }) {
      if (silentStart && position > 0) {
        try { media.currentTime = 0; } catch { /* The stream may no longer be seekable. */ }
      }
      media.play().catch(() => source.showToast('Playback paused', 'Press Play in Plex to continue.'));
    }

    // Dispatching Next does not confirm selection. Keep the outgoing hold
    // separate from the next cue until Plex takes over or the wait expires.
    function requestAdvance(hold, q, skipping) {
      if (!q.upcoming.length) return false;
      let clicked = false;
      try {
        if (!source.hasPlayerControl('next')) return false;
        armBoundary(q, hold.media);
        clicked = source.clickPlayerControl('next');
      } catch { /* Plex may replace the control during dispatch. */ }
      if (!clicked || closed || (skipping && !videosOnly)) {
        releaseBoundary();
        return false;
      }
      const pending = { hold, skipping };
      advancing = pending;
      pending.removeListeners = watchPlayback(hold, () => settleAdvance(pending));
      pending.timer = host.setTimeout(() => settleAdvance(pending, true), nextDeadlineMs);
      queueMicrotask(refresh);
      return true;
    }

    function settleAdvance(pending, resume = false) {
      if (!pending || pending !== advancing) return;
      advancing = null;
      host.clearTimeout(pending.timer);
      pending.removeListeners();
      if (resume) {
        releaseBoundary();
        if (ownsHold(pending.hold, read())) {
          resumeHeld(pending.hold);
          if (!closed && !turn) message(advanceFailed);
        }
      }
    }

    function finish(t, { advance = false, resume = true, reason = '', outcome = 'done' } = {}) {
      if (!t || turn !== t || t.phase === 'finishing') return;
      // Reject re-entry before the iframe teardown or a Plex click can call back.
      const { hold } = t;
      t.hold = null;
      const skipping = t.phase === 'checking';
      t.phase = 'finishing';
      if (t.slot.state === 'searching' && outcome === 'done') t.slot.lookup.abort();
      t.slot.state = outcome;
      try {
        t.removeListeners?.();
        if (t.video) player.clear();
        if (!hold || !resume) return;
        let q = read();
        if (advance && selected(hold.slot, q) && stillPaused(hold)) {
          if (q.atEnd) return; // The last video finished. Leave the recording paused.
          if (requestAdvance(hold, q, skipping)) return;
          q = read(); // Even an unsuccessful click can change Plex's selection.
          reason = advanceFailed;
        }
        if (ownsHold(hold, q)) resumeHeld(hold);
      } finally {
        turn = null;
        if (!closed) message(reason || 'Watching the Plex queue');
      }
    }

    function holdSelected(t) {
      if (advancing) return;
      const media = source.getPrimaryMediaElement();
      const waiting = (t.video ? 'Ready for ' : 'Checking ') + t.slot.entry.title;
      if (!media || !media.currentSrc || media.ended || media.seeking || media.paused || media.readyState < 2) {
        message(waiting + ' · waiting for local playback');
        return;
      }
      if ((media.muted && !boundary?.mute.ownsMute(media)) || media.volume === 0) {
        message(waiting + ' · Plex is muted');
        return;
      }
      // Capture ownership before calling Plex. Even pause can synchronously
      // close the session, replace the output or trigger a selection change.
      t.hold = {
        slot: t.slot, media, src: media.currentSrc, position: media.currentTime,
        silentStart: boundary?.next === t.slot && boundary.mute.ownsMute(media) && media.currentTime < 0.75,
      };
      try { media.pause(); }
      catch { finish(t); return; }
      finally { releaseBoundary(); }
      if (turn !== t) return;
      // A missing selection permits recovery of the unchanged recording.
      // Only a confirmed selection can begin a handoff or a skip.
      const q = read();
      if (!selected(t.slot, q) || !stillPaused(t.hold)) {
        finish(t, { resume: !q?.queueId });
        return;
      }
      t.removeListeners = watchPlayback(t.hold, () => finish(t, { resume: false }));
    }

    function watchPlayback(hold, cancel) {
      const { media } = hold;
      const userTookOver = () => {
        if (!stillPaused(hold)) cancel();
      };
      const stopObservingTransport = source.observeTransportClicks(cancel);
      media.addEventListener('play', userTookOver);
      media.addEventListener('seeking', userTookOver);
      return () => {
        media.removeEventListener('play', userTookOver);
        media.removeEventListener('seeking', userTookOver);
        stopObservingTransport();
      };
    }

    function followSelected(t) {
      if (t.hold && !stillPaused(t.hold)) { finish(t, { resume: false }); return; }
      if (!t.hold) holdSelected(t);
      if (turn !== t || !t.hold || t.phase !== 'ready') return;
      t.phase = 'starting';
      message('Starting ' + t.video.title);
      try { player.play(Math.round(t.hold.media.volume * 100)); }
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
      if (!t.hold) holdSelected(t);
      if (turn !== t || !t.hold) return;
      if (!stillPaused(t.hold)) { finish(t, { resume: false }); return; }
      if (t.slot.state === 'searching') {
        message('Searching for ' + t.slot.entry.title);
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
      skipped.add(t.slot.entry.id);
      finish(t, { advance: true, reason: 'Skipping ' + t.slot.entry.title });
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
      if (advancing && !ownsHold(advancing.hold, q)) settleAdvance(advancing);
      if (!q?.queueId) {
        onNext?.(null);
        if (turn?.hold && !stillPaused(turn.hold)) finish(turn, { resume: false });
        // Ready cancels the cue deadline. Never wait indefinitely on a
        // missing selection once a recording is paused for that cue.
        else if (turn?.hold && turn.phase === 'ready') finish(turn);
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

      const check = videosOnly && checkForSkip(current);
      const playCurrent = current.state === 'found';
      if (turn && turn.slot !== current) {
        const keepPreload = !turn.hold && turn.phase !== 'checking' && turn.slot === next && !check && !playCurrent;
        if (!keepPreload) finish(turn, { resume: false, outcome: turn.hold ? 'done' : turn.slot.state });
      }
      if (check && !turn) {
        turn = { slot: current, phase: 'checking' };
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
        const t = { slot };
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
          if (videosOnly && t.hold) {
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
        const outcome = reason === 'size' && !t.hold ? 'needsRoom' : 'done';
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
      if (!t.hold || !ownsHold(t.hold, q)) { finish(t); return; }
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
