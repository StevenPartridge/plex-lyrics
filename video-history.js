((root) => {
  const curationPrompt = `Use the attached Plex Lyrics PiP JSON export to help me add missing music videos to TheAudioDB.

Read the checks array. Group repeated checks by artist and title, keeping different mixes and performances separate. Use the latest checkedAt for each track. Work through every track whose latest result is "missing", starting with the most frequent misses. Also review found videos with playback.status "failed" separately. A timeout alone does not establish a broken link. If none remain, tell me.

Newer checks include a reason, search attempts and the returned catalog artist, title and trackId when available. Use these to distinguish a missing track from a missing or invalid video link. Also review tracks whose latest source is "Wikidata". These are fallback matches that may still be missing from TheAudioDB. Treat videoUrl as a candidate to verify, and use wikidata.item to locate the source. Verify the identity of rejected matches before suggesting edits. Older checks may lack these details.

Look up the exact track on TheAudioDB and check its current music video link (strMusicVid). If the correct video is already there, mark it resolved. Otherwise, search YouTube for the official music video. Verify the artist, song, version and uploader using the artist’s or label’s channel or website. Open the watch link and check that the video is available. Flag any known embedding restrictions. If you find only a lyric video or a different performance, label it as an alternative for review. Leave uncertain matches open.

For each track, give me its status, TheAudioDB track page, a canonical YouTube watch URL when verified, and a short reason with an evidence link. For ready matches, show me where to paste each URL in TheAudioDB. If a track is missing from the catalog, find its MusicBrainz recording or release and give me the current import or editor-request steps. Ask for my approval before submitting any edits. After an approved edit, recheck the catalog link and report which changes are live.`;

  const databaseName = 'plexLyricsPipVideoHistory';
  const retentionMs = 30 * 24 * 60 * 60 * 1000;
  const maxChecks = 500;

  // Each completed, uncached catalog response adds one observation. The browser
  // serializes writes from different Plex tabs and keeps the history on-device.
  function create(host) {
    let connection;
    // Cached matches reuse their original object. Associate playback with the
    // exact insert, even if another tab looked up the same song meanwhile.
    let checkIds = new WeakMap();
    function database() {
      if (!connection) connection = openDatabase();
      return connection;
    }

    function openDatabase() {
      let blocked = false;
      return new Promise((resolve, reject) => {
        const request = host.indexedDB.open(databaseName, 2);
        // An older tab can hold the upgrade indefinitely. Fail all pending
        // operations together, including later attempts while it stays open.
        // The browser cannot cancel an open request, so close a late result.
        request.onblocked = () => {
          blocked = true;
          reject(new Error('Video history upgrade blocked'));
        };
        request.onupgradeneeded = event => {
          if (!event.oldVersion) {
            const checks = request.result.createObjectStore('checks', { autoIncrement: true });
            checks.createIndex('result', 'result');
          }
          request.transaction.objectStore('checks').createIndex('checkedAt', 'checkedAt');
        };
        request.onsuccess = () => {
          const db = request.result;
          if (blocked) { db.close(); connection = null; return; }
          db.onversionchange = () => { db.close(); connection = null; checkIds = new WeakMap(); };
          resolve(db);
        };
        request.onerror = () => {
          if (blocked) connection = null;
          reject(request.error);
        };
      }).catch(error => {
        if (!blocked) connection = null;
        throw error;
      });
    }

    // The timestamp index lets maintenance read keys without loading songs.
    // Ties use the auto-increment key, so simultaneous writes keep their order.
    function trim(checks, keep, ready) {
      const byTime = checks.index('checkedAt');
      const cutoff = new Date(Date.now() - retentionMs).toISOString();
      const expired = byTime.count(host.IDBKeyRange.upperBound(cutoff));
      const total = byTime.count();
      total.onsuccess = () => {
        const excess = Math.max(expired.result, total.result - keep);
        if (!excess) return ready();
        const oldest = byTime.getAllKeys(null, excess);
        oldest.onsuccess = () => {
          for (const key of oldest.result) checks.delete(key);
          ready();
        };
      };
    }

    async function transact(operations, keep = maxChecks) {
      const db = await database();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('checks', 'readwrite');
        const checks = tx.objectStore('checks');
        let result;
        tx.oncomplete = () => resolve(result?.());
        tx.onabort = () => reject(tx.error || new Error('Video history unavailable'));
        // Keep maintenance and the following operation atomic across tabs.
        trim(checks, keep, () => {
          result = operations(checks);
        });
      });
    }

    async function prune() {
      if (!connection) {
        const databases = await host.indexedDB.databases();
        if (!databases.some(db => db.name === databaseName)) return;
      }
      return transact(() => {});
    }

    function record({ artist, title }, match, diagnostics) {
      const write = transact(checks => {
        const added = checks.add({ ...diagnostics, checkedAt: new Date().toISOString(), artist, title,
          result: match ? 'found' : 'missing', videoUrl: match ? 'https://www.youtube.com/watch?v=' + match.id : null });
        return () => added.result;
      }, maxChecks - 1);
      if (match) checkIds.set(match, write);
      return write;
    }

    async function recordPlayback(match, status, reason) {
      const playback = { status, reason: reason || null, updatedAt: new Date().toISOString() };
      const key = await checkIds.get(match);
      if (key === undefined) return;
      return transact(checks => {
        const request = checks.get(key);
        request.onsuccess = () => {
          if (request.result) checks.put({ ...request.result, playback }, key);
        };
        return () => {};
      });
    }

    function summary() {
      return transact(checks => {
        const total = checks.count();
        const found = checks.index('result').count('found');
        const recent = [];
        const cursor = checks.openCursor(null, 'prev');
        cursor.onsuccess = () => {
          if (!cursor.result) return;
          recent.push(cursor.result.value);
          if (recent.length < 12) cursor.result.continue();
        };
        return () => ({ total: total.result, found: found.result, recent });
      });
    }

    function all(missingOnly = false) {
      return transact(checks => {
        const rows = missingOnly ? checks.index('result').getAll('missing') : checks.getAll();
        return () => rows.result;
      });
    }

    function clear() {
      // clear() keeps the auto-increment counter. A playback update in another
      // tab cannot reuse the key of a deleted observation for a new one.
      return transact(checks => {
        checks.clear();
        return () => {};
      });
    }

    return { record, recordPlayback, summary, all, clear, prune };
  }
  root.PlexLyricsPipVideoHistory = Object.freeze({ create, curationPrompt });
})(typeof globalThis !== 'undefined' ? globalThis : window);
