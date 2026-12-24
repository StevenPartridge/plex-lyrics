((root) => {
  const mediaEvents = ['ended', 'loadstart', 'loadeddata', 'play', 'playing', 'seeking', 'volumechange'];
  const advanceFailed = 'Could not advance · continuing in Plex';
  const boundaryMs = 650;
  const freshOutputSeconds = 0.25;
  const handoffMs = 1500;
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

  // A completed turn stays retired until Plex selects it again.
  /** @typedef {'new'|'reading'|'retryOnSelection'|'unavailable'|'missing'|'found'|'needsRoom'|'done'} SlotState */
  /** @typedef {{ queueId: string, entry: {id: string, artist: string, title: string, album?: string}, state: SlotState, playNow: boolean, started?: boolean, lookup: AbortController, match?: object }} QueueSlot */
  /** @typedef {{ slot: QueueSlot, media: HTMLMediaElement, src: string, position: number, silentStart: boolean }} Hold */

  function create(host, pip, source, { findVideo, isDeferred, createPlayer, onStatus, onNext, onStop }) {
    const read = () => host.PlexLyricsPipQueue.read(host);
    let player;
    // Plex owns playback unless a selected turn has a hold. Only a valid
    // Next transfers that hold to pending recovery. Wait for Plex to
    // confirm its new selection before sending another link to the player.
    let turn;
    let advancing;
    let entries = [];
    let boundary;
    let closed = false;
    let status = '';

    function message(text) {
      if (text === status) return;
      status = text;
      onStatus?.(text);
    }

    function selected(slot, q) {
      return q?.queueId === slot.queueId && sameEntry(slot.entry, q.current);
    }

    function visibleSlot() {
      return turn?.hold && ['starting', 'playing', 'blocked'].includes(turn.phase) ? turn.slot : null;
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
      if (next?.state !== 'found' || !selected(outgoing, q)
        || !sameEntry(q.upcoming[0], next.entry) || q.upcoming[0].album !== next.entry.album) return;
      muteTransition(outgoing, next, media);
    }

    function muteTransition(outgoing, next, media) {
      const mute = source.mutePlayerOutput(media);
      if (!mute) return;
      releaseBoundary();
      const transition = { outgoing, next, mute, settled: false };
      boundary = transition;
      transition.timer = host.setTimeout(() => {
        // Media Session changes need not fire another DOM event.
        transition.settled = true;
        refresh();
        if (boundary === transition) releaseBoundary();
      }, boundaryMs);
    }

    function mediaEvent(event) {
      if (event.target !== source.getPrimaryMediaElement()) return;
      if (event.type === 'playing' && boundary) boundary.settled = true;
      if (event.type === 'seeking' || event.type === 'volumechange') {
        // Pointer input can release the mute before the seek event arrives.
        if (event.type === 'seeking' && turn?.waitedForStart && !turn.hold) finish(turn);
        if (event.type === 'seeking' || (boundary?.mute.ownsMute(event.target) && !event.target.muted)) releaseBoundary();
        return;
      }
      if (event.type === 'ended') {
        if (event.target.ended) armBoundary(read(), event.target);
      } else {
        if (boundary?.mute.ownsMute(event.target) && !event.target.muted) releaseBoundary();
        boundary?.mute.refresh();
        refresh({ started: event.type === 'playing' });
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
    function requestAdvance(hold, q) {
      if (!q.upcoming.length) return false;
      let clicked = false;
      try {
        if (!source.hasPlayerControl('next')) return false;
        armBoundary(q, hold.media);
        clicked = source.clickPlayerControl('next');
      } catch { /* Plex may replace the control during dispatch. */ }
      if (!clicked || closed) {
        releaseBoundary();
        return false;
      }
      const pending = { hold };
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

    function endHandoffWindow(t) {
      host.clearTimeout(t.handoffTimer);
      t.handoffTimer = null;
    }

    function finish(t, { advance = false, resume = true, reason = '', outcome = 'done' } = {}) {
      if (!t || turn !== t || t.phase === 'finishing') return;
      // Reject re-entry before the iframe teardown or a Plex click can call back.
      const { hold } = t;
      t.hold = null;
      t.phase = 'finishing';
      t.slot.state = outcome;
      try {
        if (boundary?.next === t.slot) releaseBoundary();
        endHandoffWindow(t);
        t.removeListeners?.();
        player.clear();
        if (!hold || !resume) return;
        let q = read();
        if (advance && selected(hold.slot, q) && stillPaused(hold)) {
          if (q.atEnd) return; // The last video finished. Leave the recording paused.
          if (requestAdvance(hold, q)) return;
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
      const waiting = 'Ready for ' + t.slot.entry.title;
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
      // Only a confirmed selection can begin a handoff.
      const q = read();
      if (!selected(t.slot, q) || !stillPaused(t.hold)) {
        finish(t, { resume: !q?.queueId });
        return;
      }
      if (t.slot.entry.album !== q.current.album) {
        finish(t, { outcome: 'new' });
        queueMicrotask(refresh);
        return;
      }
      t.removeListeners?.();
      t.removeListeners = watchPlayback(t.hold, () => finish(t, { resume: false }), refresh);
    }

    function watchPlayback(hold, cancel, onReplacement = cancel) {
      const { media } = hold;
      const userTookOver = event => {
        if (stillPaused(hold)) return;
        if (event.type === 'play' && media.currentSrc !== hold.src) onReplacement();
        else cancel();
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

    // Plex can publish a selection before swapping the audio element or URL.
    // Revalidate the new recording once, only while the cue is still hidden.
    function checkHold(t) {
      if (!t.hold || stillPaused(t.hold)) return true;
      const media = source.getPrimaryMediaElement();
      if (!t.handoffTimer || (t.hold.media === media && t.hold.src === media.currentSrc) ||
          t.hold.media.seeking || media?.seeking || media?.currentTime > handoffMs / 1000) {
        finish(t, { resume: false });
        return false;
      }
      if (!media?.currentSrc || media.readyState < 2 || media.paused || media.ended ||
          media.muted || !media.volume) return false;
      t.removeListeners?.();
      t.removeListeners = null;
      t.hold = null;
      endHandoffWindow(t);
      return true;
    }

    function followSelected(t) {
      if (!checkHold(t)) return;
      if (!t.hold) {
        if (!t.waitedForStart && !t.slot.started && !t.slot.playNow) waitForStart(t);
        if (t.waitedForStart && boundary && !boundary.settled) return;
        holdSelected(t);
      }
      if (turn !== t || !t.hold || t.phase !== 'ready') return;
      endHandoffWindow(t);
      t.phase = 'starting';
      message('Starting ' + t.video.title);
      const { media, position } = t.hold;
      const length = media.duration;
      const progress = t.slot.playNow && Number.isFinite(length) && position > 0 && position < length
        ? position / length : 0;
      try { player.play(Math.round(media.volume * 100), progress); }
      catch { playerEvent('error', t.video); }
    }

    async function readLink(slot) {
      slot.state = 'reading';
      // The lookup may still be pending when Plex selects this song.
      const upcoming = slot !== entries[0];
      const { signal } = slot.lookup;
      try {
        const match = await findVideo(slot.entry, signal);
        if (signal.aborted) return;
        slot.match = match;
        slot.state = match ? 'found' : 'missing';
      } catch {
        if (signal.aborted) return;
        slot.state = upcoming ? 'retryOnSelection' : 'unavailable';
      }
      refresh();
    }

    // A newly attached output can report paused=false before Plex's own
    // Play arrives. Keep it quiet until playing or the existing mute limit.
    function waitForStart(t) {
      // A playing event or timeout may already have settled this transition.
      if (boundary?.settled) return;
      const media = source.getPrimaryMediaElement();
      if (!media?.currentSrc || media.paused || media.ended || media.seeking || media.currentTime >= freshOutputSeconds) return;
      if (!boundary) muteTransition(null, t.slot, media);
      if (!boundary?.mute.ownsMute(media)) return;
      t.waitedForStart = true;
      t.removeListeners = source.observeTransportClicks(() => finish(t));
    }

    function cue(t) {
      // The cue object identifies this occurrence even across duplicate uploads.
      t.video = { ...t.slot.match };
      t.phase = 'loading';
      if (!t.slot.playNow) {
        t.handoffTimer = host.setTimeout(() => {
          t.handoffTimer = null;
          if (t === turn) refresh();
        }, handoffMs);
      }
      message('Preparing ' + t.video.title);
      try { player.cue(t.video); } catch { playerEvent('error', t.video); }
    }

    function retainEntries(fresh) {
      for (const old of entries) if (!fresh.includes(old)) old.lookup.abort();
      entries = fresh;
    }

    function refresh({ playNow = false, started = false } = {}) {
      if (!player || closed || turn?.phase === 'finishing') return;
      const q = read();
      if (advancing && !ownsHold(advancing.hold, q)) settleAdvance(advancing);
      if (!q?.queueId) {
        onNext?.(null);
        // Ready cancels the player timeout. Only the short handoff window
        // can keep a ready cue waiting for a missing Plex selection.
        if (turn?.hold && !turn.handoffTimer) {
          if (!stillPaused(turn.hold)) finish(turn, { resume: false });
          else if (turn.phase === 'ready') finish(turn);
        }
        return;
      }
      // Repeat-all can put the old selection back in the lookahead immediately.
      const fresh = [q.current, ...q.upcoming.slice(0, 1)].map((entry, index) => {
        const slot = entries.find(s => s.queueId === q.queueId && sameEntry(s.entry, entry));
        // Selecting a song can reveal an album missing from the lookahead.
        // Recheck its link, but leave an active or retired turn alone.
        if (slot && (!index || slot !== entries[0])
          && (slot.entry.album === entry.album || visibleSlot() === slot || slot.state === 'done')) return slot;
        const deferred = !index && isDeferred?.(entry, q.queueId);
        return { queueId: q.queueId, entry, lookup: new AbortController(),
          playNow: index === 0 && playNow, state: deferred ? 'done' : 'new' };
      });
      retainEntries(fresh);
      const [current, next] = entries;
      if (started) current.started = true;
      if (boundary && !(boundary.next === current || (boundary.outgoing === current && boundary.next === next))) releaseBoundary();
      if (turn && turn.slot !== current) {
        // Late album details can invalidate a hidden cue while the same
        // recording is held. Give it back before reading the updated link.
        finish(turn, { resume: selected(turn.slot, q) });
      }
      if (current.state === 'new' || current.state === 'retryOnSelection') readLink(current);
      // Look ahead in the local library for Up next and the transition mute.
      // Only the confirmed selection can reach the embedded player.
      if (next?.state === 'new' && current.state !== 'reading') readLink(next);
      onNext?.(next?.entry, next?.state === 'found');

      if (turn) {
        followSelected(turn);
        return;
      }
      if (current.state === 'found') {
        const t = { slot: current };
        turn = t;
        cue(t);
        if (turn === t) followSelected(t);
      } else if (current.state === 'reading') message('Checking saved videos');
      else if (current.state === 'unavailable') message('Saved videos unavailable · continuing in Plex');
      else if (current.state === 'missing') message('No saved video for ' + current.entry.title);
    }

    function playerEvent(event, video, reason) {
      const t = turn;
      if (!t || !video || t.video !== video || t.phase === 'finishing') return;
      if (event === 'error' || event === 'returnToPlex') {
        releaseBoundary();
        const status = reason === 'size' ? 'More room needed for video · continuing in Plex' : 'Video unavailable · continuing in Plex';
        const outcome = reason === 'size' && !t.hold ? 'needsRoom' : 'done';
        finish(t, { reason: event === 'error' ? status : '', outcome });
        if (reason === 'unplayable') refresh();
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
        message('Press Play in the video or return to Plex');
      } else if (event === 'playing') {
        t.phase = 'playing';
        message('Playing ' + video.title);
        refresh();
      } else if (event === 'ended') {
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

    function libraryChanged({ playNow = false } = {}) {
      if (!player || closed) return;
      releaseBoundary();
      const current = entries[0];
      // Discard stale reads and hidden cues. Only Play now can replace
      // a visible video or override Return to Plex for this occurrence.
      const visible = visibleSlot();
      const keepCurrent = !playNow && (visible || current?.state === 'done');
      if (playNow || !visible) finish(turn);
      retainEntries(keepCurrent ? [current] : []);
      if (!turn) message('Watching the Plex queue');
      refresh({ playNow });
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

    return { start, refresh, libraryChanged, stop, playback: () => player?.playback(), control: (action, value) => player?.control(action, value) };
  }

  const api = Object.freeze({ create });
  root.PlexLyricsPipQueuedVideo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
