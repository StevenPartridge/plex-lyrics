((root) => {
  'use strict';

  function youtubeId(input) {
    if (typeof input !== 'string') return null;
    const value = input.trim();
    const validId = /^[\w-]{11}$/;
    if (validId.test(value)) return value;
    if (!/^(?:(?:https?:)?\/\/)?[a-z.-]+\//i.test(value) || /[\s\\]/.test(value)) return null;
    let url;
    try {
      url = new URL(value.replace(/^(?:(?:https?:)?\/\/)?/i, 'https://'));
    } catch {
      return null;
    }
    if (url.username || url.password || url.port) return null;
    let id;
    if (url.hostname === 'youtu.be') {
      id = url.pathname.slice(1);
    } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
      if (url.pathname === '/watch' && url.searchParams.getAll('v').length === 1) {
        id = url.searchParams.get('v');
      } else {
        id = /^\/(?:embed|shorts)\/([^/]+)$/.exec(url.pathname)?.[1];
      }
    } else if (['www.youtube-nocookie.com', 'youtube-nocookie.com'].includes(url.hostname)) {
      id = /^\/embed\/([^/]+)$/.exec(url.pathname)?.[1];
    }
    return id && validId.test(id) ? id : null;
  }

  function normalizeTrack(track) {
    if (typeof track?.artist !== 'string' || typeof track.title !== 'string'
      || (track.album != null && typeof track.album !== 'string')) return null;
    const artist = track.artist.trim();
    const title = track.title.trim();
    const album = track.album?.trim();
    if (!artist || !title || [artist, title, album].some(value => value?.length > 512)) return null;
    const result = { artist, title };
    if (album) result.album = album;
    if (Number.isFinite(track.duration) && track.duration > 0) result.duration = track.duration;
    return result;
  }

  function key(input) {
    const track = normalizeTrack(input);
    if (!track) return '';
    return JSON.stringify([track.artist, track.title, track.album || '']
      .map(value => value.normalize().toLowerCase().replace(/\s+/g, ' ')));
  }

  function find(rows, track) {
    const exact = key(track);
    if (!exact) return null;
    const generic = key({ ...track, album: '' });
    let fallback = null;
    for (const row of rows) {
      const candidate = key(row);
      if (candidate === exact) return row;
      if (candidate === generic) fallback = row;
    }
    return fallback;
  }

  const format = 'plex-lyrics-video-library';
  const maxSize = 16 * 1024 * 1024;
  const rowLimit = 10000;
  const tooMany = 'Import up to 10,000 tracks at a time.';

  function serialize(rows, { template = false } = {}) {
    const tracks = rows.map((row, index) => ({
      rowId: String(index + 1),
      ...normalizeTrack(row),
      youtubeId: template ? null : youtubeId(row.youtubeId),
    }));
    return JSON.stringify({ format, version: 1, tracks }, null, 2);
  }

  // A library can grow across many imports. Every export part must still be
  // small enough to restore through the same file picker.
  function exportParts(rows, options) {
    const parts = [];
    for (let start = 0; start < rows.length;) {
      let count = Math.min(rowLimit, rows.length - start);
      let text = serialize(rows.slice(start, start + count), options);
      while (count > 1 && new Blob([text]).size > maxSize) {
        count = Math.ceil(count / 2);
        text = serialize(rows.slice(start, start + count), options);
      }
      parts.push(text);
      start += count;
    }
    return parts;
  }

  // Accept a CSV file or the tab-separated text copied from a spreadsheet.
  function parseTable(text) {
    const separator = text.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ',';
    const tracks = [];
    let headers;
    let row = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i <= text.length; i++) {
      const char = text[i] || '\n';
      if (char === '"') {
        if (quoted && text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (quoted || (char !== separator && char !== '\n' && char !== '\r')) {
        field += char;
        if (field.length > 8192) throw new Error('A spreadsheet cell is too long.');
      } else {
        row.push(field.trim());
        if (row.length > 256) throw new Error('Remove unused columns before importing.');
        field = '';
        if (char === separator) continue;
        if (!headers) {
          headers = row.map(name => name.toLowerCase());
          if (!headers.includes('artist') || !headers.includes('title')) throw new Error('Include artist and title headers.');
          if (new Set(headers).size !== headers.length) throw new Error('Remove duplicate column headers.');
        } else if (row.some(Boolean)) {
          if (tracks.length >= rowLimit) throw new Error(tooMany);
          const get = name => row[headers.indexOf(name)];
          tracks.push(row.length !== headers.length ? null : {
            artist: get('artist'), title: get('title'), album: get('album'),
            duration: get('duration') ? Number(get('duration')) : null, youtubeId: get('youtubeid'),
          });
        }
        row = [];
      }
    }
    if (quoted) throw new Error('Check for an unclosed quote.');
    return tracks;
  }

  // Legacy exports contain repeated checks. Only the latest check for each
  // recording is a candidate, and it still needs an explicit decision.
  function suggestions(checks) {
    if (checks.length > rowLimit) throw new Error(tooMany);
    const latest = new Map();
    for (const check of checks) {
      const track = { artist: check?.artist, title: check?.title };
      const identity = key(track);
      if (identity && latest.get(identity)?.checkedAt >= check.checkedAt) continue;
      latest.set(identity || latest.size, {
        ...track, checkedAt: check?.checkedAt,
        youtubeId: check?.result === 'missing' ? null : check?.videoUrl || false,
      });
    }
    return [...latest.values()];
  }

  function parse(text) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('Paste a track list or choose a file.');
    if (text.length > maxSize) throw new Error('Split this list into smaller files.');
    text = text.trimStart();
    if (!text.startsWith('[') && !text.startsWith('{')) return { tracks: parseTable(text) };
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('Check the JSON syntax and try again.');
    }
    if (Array.isArray(data)) return { tracks: data };
    if (Array.isArray(data?.checks) && !data.format) {
      if (data.version !== 1) throw new Error('Unsupported history version.');
      return { tracks: suggestions(data.checks), history: true };
    }
    if (!Array.isArray(data?.tracks)) throw new Error('Expected a tracks array.');
    if (data.format !== format) throw new Error('Unknown library format.');
    if (data.version !== 1) throw new Error('Unsupported library version.');
    return { tracks: data.tracks };
  }

  function preview(text, rows) {
    const { tracks, history } = parse(text);
    if (!tracks.length) throw new Error('The track list is empty.');
    if (tracks.length > rowLimit) throw new Error(tooMany);
    const saved = new Map(rows.map(row => [key(row), row]));
    const seen = new Map();
    return tracks.map((item, index) => {
      const number = index + 1;
      const track = normalizeTrack(item);
      if (!track) return { number, kind: 'invalid', reason: 'Check artist, title and album' };
      const raw = item.youtubeId;
      const id = youtubeId(raw);
      const after = { ...track, youtubeId: id };
      if (item.duration != null && !track.duration) {
        return { number, after, kind: 'invalid', reason: 'Use seconds for duration' };
      }
      if (raw != null && raw !== '' && !id) {
        return { number, after, kind: 'invalid', reason: 'Check YouTube link or ID' };
      }
      const identity = key(track);
      const prior = seen.get(identity);
      if (prior) {
        if (id !== prior.after.youtubeId) {
          prior.kind = 'invalid';
          prior.reason = 'Different videos for one track';
          return { number, after, kind: 'invalid', reason: prior.reason };
        }
        return { number, after, kind: 'duplicate' };
      }
      const before = saved.get(identity) || null;
      let kind = 'add';
      if (before) {
        if (!id || before.youtubeId === id) kind = 'unchanged';
        else kind = before.youtubeId ? 'conflict' : 'link';
      }
      if (history && (kind === 'add' || kind === 'link')) kind = 'suggestion';
      const entry = { number, kind, before, after, history };
      // An album row takes precedence even if its link is blank. A newly
      // imported row must not silently suppress the listener's existing video.
      if (!before && track.album) {
        const fallback = saved.get(key({ ...track, album: '' }));
        if (fallback?.youtubeId && fallback.youtubeId !== id) {
          entry.kind = 'conflict';
          entry.inherited = fallback.youtubeId;
        }
      }
      seen.set(identity, entry);
      return entry;
    });
  }

  function changes(entries, replacements = new Set()) {
    return entries.filter(entry => entry.kind === 'add' || entry.kind === 'link'
      || (['conflict', 'suggestion'].includes(entry.kind) && replacements.has(entry.number)))
      .map(({ before, after }) => ({ before, after: before ? { ...before, youtubeId: after.youtubeId } : after }));
  }

  const api = Object.freeze({ youtubeId, normalizeTrack, key, find, serialize, exportParts, preview, changes, maxSize });
  root.PlexLyricsPipVideoLibrary = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
