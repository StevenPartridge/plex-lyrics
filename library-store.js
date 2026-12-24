// Loaded only on the extension origin (manager and background), never in Plex.
((root) => {
  'use strict';
  const library = root.PlexLyricsPipVideoLibrary;
  // Keep the track database readable by builds that predate remembered playback.
  const databases = { tracks: 'plexLyricsPipVideoLibrary', preferences: 'plexLyricsPipVideoSettings' };

  function transaction(mode, run, name = 'tracks') {
    return new Promise((resolve, reject) => {
      const request = root.indexedDB.open(databases[name], 1);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Library upgrade blocked'));
      };
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => request.result.createObjectStore(name);
      request.onsuccess = () => {
        const db = request.result;
        try {
          if (blocked) return;
          const tx = db.transaction(name, mode);
          let conflict;
          tx.onabort = () => reject(conflict || tx.error || new Error('Library unavailable'));
          const result = run(tx.objectStore(name), () => {
            conflict = new DOMException('Library entry changed', 'ConflictError');
            tx.abort();
          });
          tx.oncomplete = () => resolve(result?.());
        } catch (error) {
          reject(error);
        } finally {
          // Closing defers to the active transaction, and leaves no connection
          // that might block another tab from upgrading the database.
          db.close();
        }
      };
    });
  }

  function videosEnabled() {
    return transaction('readonly', store => {
      const saved = store.get('playSavedVideos');
      return () => saved.result === true;
    }, 'preferences');
  }

  function setVideosEnabled(enabled) {
    return transaction('readwrite', store => {
      if (enabled === true) store.put(true, 'playSavedVideos');
      else store.delete('playSavedVideos');
    }, 'preferences');
  }

  function list() {
    return transaction('readonly', store => {
      const all = store.getAll();
      return () => all.result;
    });
  }

  async function lookup(input) {
    const track = library.normalizeTrack(input);
    if (!track) return null;
    return transaction('readonly', store => {
      const exact = store.get(library.key(track));
      const generic = track.album && store.get(library.key({ ...track, album: '' }));
      return () => exact.result ?? generic?.result ?? null;
    });
  }

  function row(input) {
    if (input === null) return null;
    const track = library.normalizeTrack(input);
    if (!track || (input.youtubeId !== null && library.youtubeId(input.youtubeId) !== input.youtubeId)) {
      throw new TypeError('Invalid library entry');
    }
    return { ...track, youtubeId: input.youtubeId };
  }

  let channel;
  function notifications() {
    return channel ||= new BroadcastChannel('plex-lyrics-library');
  }

  function subscribe(callback) {
    notifications().addEventListener('message', callback);
    return () => notifications().removeEventListener('message', callback);
  }

  function unchanged(current, before) {
    if (!before) return current === undefined;
    return current && ['artist', 'title', 'album', 'duration', 'youtubeId']
      .every(field => current[field] === before[field]);
  }

  async function apply(changes) {
    const edits = new Map();
    for (const change of changes) {
      const before = row(change.before);
      const after = row(change.after);
      const key = library.key(before || after);
      if (!key || edits.has(key) || (after && library.key(after) !== key)) {
        throw new TypeError('Expected one change per track');
      }
      edits.set(key, { before, after });
    }
    if (!edits.size) return;
    // A single read/write transaction serializes all editors. An outdated
    // preview (including undo) aborts the entire batch, even after queued writes.
    await transaction('readwrite', (store, conflict) => {
      for (const [key, { before, after }] of edits) {
        const read = store.get(key);
        read.onsuccess = () => {
          if (!unchanged(read.result, before)) {
            conflict();
          } else if (after) {
            store.put(after, key);
          } else {
            store.delete(key);
          }
        };
      }
    });

    // Notify other manager pages without exposing rows or echoing to the writer.
    // A manager also wakes the background to invalidate active PiP sessions.
    try {
      notifications().postMessage('changed');
      const runtime = (root.browser || root.chrome)?.runtime;
      if (runtime?.id && root.location.href.split('#')[0] === runtime.getURL('library.html')) {
        runtime.sendMessage('library-changed').catch(() => {});
      }
    } catch {
      // A closed listener or reloaded extension cannot undo a committed edit.
    }
  }

  const api = Object.freeze({ list, lookup, apply, subscribe, videosEnabled, setVideosEnabled });
  root.PlexLyricsPipLibraryStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
