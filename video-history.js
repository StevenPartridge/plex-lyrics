((root) => {
  const curationPrompt = `Use the attached Plex Lyrics PiP JSON export to help me add missing music videos to TheAudioDB.

Read the checks array. Group repeated checks by artist and title, keeping different mixes and performances separate. Use the latest checkedAt for each track. Work through every track whose latest result is "missing", starting with the most frequent misses. Also review found videos with playback.status "failed" separately. A timeout alone does not establish a broken link. If none remain, tell me.

Newer checks include a reason, search attempts and the returned catalog artist, title and trackId when available. Use these to distinguish a missing track from a missing or invalid video link. Also review tracks whose latest source is "Wikidata". These are fallback matches that may still be missing from TheAudioDB. Treat videoUrl as a candidate to verify, and use wikidata.item to locate the source. Verify the identity of rejected matches before suggesting edits. Older checks may lack these details.

Look up the exact track on TheAudioDB and check its current music video link (strMusicVid). If the correct video is already there, mark it resolved. Otherwise, search YouTube for the official music video. Verify the artist, song, version and uploader using the artist’s or label’s channel or website. Open the watch link and check that the video is available. Flag any known embedding restrictions. If you find only a lyric video or a different performance, label it as an alternative for review. Leave uncertain matches open.

For each track, give me its status, TheAudioDB track page, a canonical YouTube watch URL when verified, and a short reason with an evidence link. For ready matches, show me where to paste each URL in TheAudioDB. If a track is missing from the catalog, find its MusicBrainz recording or release and give me the current import or editor-request steps. Ask for my approval before submitting any edits. After an approved edit, recheck the catalog link and report which changes are live.`;

  // Each completed, uncached catalog response adds one observation. The browser
  // serializes writes from different Plex tabs and keeps the history on-device.
  function create(host) {
    let connection;
    // Cached matches reuse their original object. Associate playback with the
    // exact insert, even if another tab looked up the same song meanwhile.
    const checkIds = new WeakMap();
    function database() {
      if (!connection) connection = new Promise((resolve, reject) => {
        const request = host.indexedDB.open('plexLyricsPipVideoHistory', 1);
        request.onupgradeneeded = () => {
          const checks = request.result.createObjectStore('checks', { autoIncrement: true });
          checks.createIndex('result', 'result');
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); connection = null; };
          resolve(db);
        };
        request.onerror = () => reject(request.error);
      }).catch(error => { connection = null; throw error; });
      return connection;
    }

    async function transact(mode, operations) {
      const db = await database();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('checks', mode);
        const result = operations(tx.objectStore('checks'));
        tx.oncomplete = () => resolve(result());
        tx.onabort = () => reject(tx.error || new Error('Video history unavailable'));
      });
    }

    function record({ artist, title }, match, diagnostics) {
      const write = transact('readwrite', checks => {
        const added = checks.add({ checkedAt: new Date().toISOString(), artist, title,
          result: match ? 'found' : 'missing', videoUrl: match ? 'https://www.youtube.com/watch?v=' + match.id : null,
          ...diagnostics });
        return () => added.result;
      });
      if (match) checkIds.set(match, write);
      return write;
    }

    async function recordPlayback(match, status, reason) {
      const playback = { status, reason: reason || null, updatedAt: new Date().toISOString() };
      const key = await checkIds.get(match);
      if (key === undefined) return;
      return transact('readwrite', checks => {
        const request = checks.get(key);
        request.onsuccess = () => {
          if (request.result) checks.put({ ...request.result, playback }, key);
        };
        return () => {};
      });
    }

    function summary() {
      return transact('readonly', checks => {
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

    function all() {
      return transact('readonly', checks => {
        const rows = checks.getAll();
        return () => rows.result;
      });
    }
    return { record, recordPlayback, summary, all };
  }
  root.PlexLyricsPipVideoHistory = Object.freeze({ create, curationPrompt });
})(typeof globalThis !== 'undefined' ? globalThis : window);
