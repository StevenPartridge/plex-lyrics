((root) => {
  // Recovery only. Never create or populate history on a fresh install.
  const databaseName = 'plexLyricsPipVideoHistory';
  const retentionMs = 30 * 24 * 60 * 60 * 1000;
  const maxChecks = 500;

  function create(host) {
    let connection;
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
            request.transaction.abort();
            return;
          }
          request.transaction.objectStore('checks').createIndex('checkedAt', 'checkedAt');
        };
        request.onsuccess = () => {
          const db = request.result;
          if (blocked) { db.close(); connection = null; return; }
          db.onversionchange = () => { db.close(); connection = null; };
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

    async function count() {
      const databases = await host.indexedDB.databases();
      if (!databases.some(db => db.name === databaseName)) return 0;
      return transact(checks => {
        const size = checks.count();
        return () => size.result;
      });
    }

    function all() {
      return transact(checks => {
        const rows = checks.getAll();
        return () => rows.result;
      });
    }

    function clear() {
      return transact(checks => {
        checks.clear();
        return () => {};
      });
    }

    return { count, all, clear };
  }
  root.PlexLyricsPipVideoHistory = Object.freeze({ create });
})(typeof globalThis !== 'undefined' ? globalThis : window);
