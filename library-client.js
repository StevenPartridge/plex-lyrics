((root) => {
  'use strict';

  // The extension owns the database. Plex only needs one answer per track.
  function create(host, { session, display }) {
    const library = host.PlexLyricsPipVideoLibrary;
    const pending = new Map();
    let serial = 0;
    let closed = false;
    let editing = null;
    let deferred = null;
    let lastKnown = null;

    function receive(event) {
      if (typeof event.detail !== 'string') return;
      let reply;
      try { reply = JSON.parse(event.detail); } catch { return; }
      pending.get(reply?.id)?.(reply);
    }

    function request(action, fields, signal) {
      return new Promise((resolve, reject) => {
        if (closed || signal?.aborted) return reject(new Error('Library request cancelled'));
        const id = crypto.randomUUID() + '-' + ++serial;
        const cancel = () => finish(null);
        const timer = host.setTimeout(cancel, 5000);
        function finish(reply) {
          pending.delete(id);
          host.clearTimeout(timer);
          signal?.removeEventListener('abort', cancel);
          if (reply?.ok === true) resolve(reply.result);
          else reject(new Error('Video library unavailable or changed'));
        }
        pending.set(id, finish);
        signal?.addEventListener('abort', cancel, { once: true });
        // A write or options-page request must arrive during the trusted click.
        host.dispatchEvent(new CustomEvent('plex-lyrics-library-request', {
          detail: JSON.stringify({ id, action, ...fields }),
        }));
      });
    }

    async function lookup(track, signal) {
      const result = await request('lookup', { track: library.normalizeTrack(track) }, signal);
      if (result === null) return null;
      if (!library.find([result], track) || (result.youtubeId !== null &&
          (!result.youtubeId || library.youtubeId(result.youtubeId) !== result.youtubeId))) {
        throw new Error('Invalid library response');
      }
      return result;
    }

    function selection(queue = host.PlexLyricsPipQueue.read(host)) {
      const track = library.normalizeTrack(queue?.current || host.navigator?.mediaSession?.metadata);
      if (!track) return null;
      const occurrence = queue?.queueId ? JSON.stringify([queue.queueId, queue.current.id]) : '';
      const song = library.key({ ...track, album: '' });
      return { track, occurrence, song, identity: JSON.stringify([occurrence, library.key(track)]) };
    }

    function samePlay(a, b) {
      return a && b && a.song === b.song && (!a.occurrence || !b.occurrence || a.occurrence === b.occurrence);
    }

    function refresh(force = false, notice = '') {
      if (!session() && !editing && !deferred) return;
      const current = selection();
      // A transient loss of the queue cannot prove a different selection.
      if (current?.occurrence) {
        if (deferred) deferred = samePlay(deferred, current) ? current : null;
        lastKnown = current;
      } else if (current && !lastKnown) lastKnown = current;
      if (!session() || !current) {
        if (editing) display(null);
        editing = null;
        return;
      }
      if (!force && editing?.identity === current.identity) return;
      if (editing) display(null);
      editing = current;
      lookup(current.track).then(row => {
        if (editing !== current || closed || !session()) return;
        current.row = row;
        display({ ...current, notice });
      }, () => {
        if (editing === current && !closed && session()) display({ ...current, unavailable: true });
      });
    }

    function changed() {
      if (closed || !session()) return;
      deferred = selection() || lastKnown || deferred;
      refresh(true);
      session().libraryChanged();
    }

    async function edit({ identity, albumOnly, youtubeId, remove, playNow }) {
      const target = editing;
      const playback = session();
      if (!target || !playback || closed || target.identity !== identity || selection()?.identity !== identity) {
        refresh();
        throw new Error('The Plex track changed');
      }
      const track = { ...target.track };
      if (!albumOnly) delete track.album;
      const prior = library.key(target.row) === library.key(track) ? target.row : null;
      if (remove && !prior) throw new Error('No link to remove');
      if (playNow && !target.occurrence) throw new Error('Plex queue unavailable');
      // A second lookup can observe the committed row before the response
      // arrives. Only a successful, still-current Play now may lift this hold.
      deferred = target;
      const saved = await request(remove ? 'remove' : 'save', {
        track, youtubeId: remove ? null : youtubeId, beforeExists: Boolean(prior), beforeYoutubeId: prior?.youtubeId || null,
      });
      if (saved !== true) throw new Error('Could not save video');
      if (closed) return;
      const stillCurrent = selection()?.identity === identity;
      const start = Boolean(playNow && playback === session() && stillCurrent && editing === target);
      if (start) deferred = null;
      refresh(true, stillCurrent ? (remove ? 'Removed' : start ? 'Saved' : 'Saved for next play') : '');
      session()?.libraryChanged({ playNow: start });
    }

    host.addEventListener('plex-lyrics-library-response', receive);
    host.addEventListener('plex-lyrics-library-changed', changed);
    return {
      refresh, edit,
      videosEnabled: () => request('videosEnabled'),
      open: () => request('open'),
      async findVideo(entry, signal) {
        const row = await lookup(entry, signal);
        return row?.youtubeId ? { artist: entry.artist, title: entry.title, id: row.youtubeId } : null;
      },
      isDeferred: (current, queueId) => Boolean(samePlay(deferred, selection({ current, queueId }))),
      template() {
        const queue = host.PlexLyricsPipQueue.read(host);
        const current = selection(queue);
        if (!current || closed) return null;
        return library.serialize([current.track, ...(queue?.upcoming || []).slice(0, 3)], { template: true });
      },
      close() {
        closed = true;
        host.removeEventListener('plex-lyrics-library-response', receive);
        host.removeEventListener('plex-lyrics-library-changed', changed);
        for (const finish of pending.values()) finish(null);
      },
    };
  }
  root.PlexLyricsPipLibraryClient = Object.freeze({ create });
})(globalThis);
