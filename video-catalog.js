((root) => {
  // TheAudioDB's v1 test key permits 30 requests per minute.
  const audioDbOrigin = 'https://www.theaudiodb.com';
  const endpoint = audioDbOrigin + '/api/v1/json/123/searchtrack.php';
  const pageLimits = new WeakMap();
  const remaster = /\s*(?:[-–—]\s*|[([])(?:\d{4}\s+)?remaster(?:ed)?(?:\s+(?:in\s+)?\d{4})?[)\]]?$/i;
  const featured = /^(.+?)\s+(?:feat(?:uring)?|ft)\.?\s+(.+)$/i;
  // Lowercase "with" can introduce a guest. Preserve band names such as
  // Sleeping With Sirens and never accept a primary artist alone as evidence.
  const withGuest = /^(.+?)\s+with\s+(.+)$/;
  const musicBrainzId = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
  const titleCredit = /\s*[([](?:feat(?:uring)?|ft)\.?\s+([^()\[\]]+)[)\]]$/i;

  function plainText(value) {
    if (typeof value !== 'string') return '';
    return value.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐‑‒–—]/g, '-');
  }

  function normalized(value) {
    return plainText(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
      .replace(/'/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  // A numeric spelling is only a search hint. The record must independently
  // credit the requested artist, either by name or by its catalog alias.
  function alternateArtist(artist) {
    if (/\s+and\s+/i.test(artist)) return artist.replace(/\s+and\s+/gi, ' & ');
    if (/\s+&\s+/.test(artist)) return artist.replace(/\s+&\s+/g, ' and ');
    const tens = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    const units = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    return artist.replace(/^[a-z]+(?=\s)/i, word => {
      const name = word.toLowerCase();
      if (tens.includes(name)) return String((tens.indexOf(name) + 2) * 10);
      return units.includes(name) ? String(units.indexOf(name) + 1) : word;
    });
  }

  function queries(artist, title) {
    const base = title.replace(remaster, '').trim() || title;
    const attempts = [{ artist, title: base, strategy: base === title ? 'exact' : 'remaster' }];
    const plainArtist = plainText(artist);
    const plainTitle = plainText(base);
    if (plainArtist !== artist || plainTitle !== base) {
      attempts.push({ artist: plainArtist, title: plainTitle, strategy: 'punctuation' });
    }
    const credit = featured.exec(plainArtist);
    const guest = withGuest.exec(plainArtist);
    if (credit) attempts.push({ artist: credit[1], title: plainTitle, strategy: 'primary_artist' });
    else {
      if (guest) {
        attempts.push({ artist: guest[1], title: plainTitle + ' (feat. ' + guest[2] + ')', strategy: 'title_credit' });
      }
      const alias = alternateArtist(plainArtist);
      if (alias !== plainArtist && attempts.length < 3) {
        attempts.push({ artist: alias, title: plainTitle, strategy: 'artist_alias' });
      }
    }
    return attempts;
  }

  function youtubeId(link) {
    if (typeof link !== 'string' || !link.trim()) return null;
    const address = link.trim().replace(/^(?:\/\/)?(?=(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)\/)/i, 'https://');
    let url;
    try { url = new URL(address); } catch { return null; }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    let id;
    if (url.hostname === 'youtu.be') id = url.pathname.slice(1);
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
      id = url.pathname === '/watch' ? url.searchParams.get('v') : /^\/embed\/([^/]+)$/.exec(url.pathname)?.[1];
    }
    return typeof id === 'string' && /^[\w-]{11}$/.test(id) ? id : null;
  }

  function matchRank(artist, title, row) {
    if (typeof row?.strArtist !== 'string' || typeof row.strTrack !== 'string') return 0;
    const sameArtist = normalized(row.strArtist) === normalized(artist);
    const alias = normalized(row.strArtistAlternate) === normalized(artist);
    const credit = featured.exec(artist);
    let track = row.strTrack;
    if (!sameArtist && !alias) {
      if (!credit || normalized(row.strArtist) !== normalized(credit[1])) return 0;
      // A guest may be credited on the title instead. Keep all mix and
      // performance qualifiers and reject a conflicting guest.
      const guest = titleCredit.exec(track);
      if (!guest || normalized(guest[1]) !== normalized(credit[2])) return 0;
      track = track.slice(0, guest.index);
    }
    const exact = normalized(track) === normalized(title);
    if (!exact && normalized(track.replace(remaster, '')) !== normalized(title.replace(remaster, ''))) return 0;
    const artistRank = sameArtist ? 3 : alias ? 2 : 1;
    return artistRank * 2 + Number(exact);
  }

  function bestRow(artist, title, rows) {
    let best = { reason: 'track_missing', rank: 0 };
    const track = credits({ artist, title });
    for (const row of rows) {
      const rank = matchRank(artist, title, row);
      if (!rank) {
        // An exact primary artist and bare title can identify the performer
        // for Wikidata, but cannot establish which recording the link uses.
        if (!best.rank && track.guest && matchRank(track.artist, track.title, row)) {
          best = { row, reason: 'match_rejected', rank: 0, missingGuest: true };
        } else if (!best.row && row) best = { row, reason: 'match_rejected', rank: 0 };
        continue;
      }
      const id = youtubeId(row.strMusicVid);
      if (best.id && !id) continue;
      if (best.id && id !== best.id && rank === best.rank) {
        const recording = row.strMusicBrainzID;
        if (typeof recording !== 'string' || !musicBrainzId.test(recording) || recording !== best.row.strMusicBrainzID) {
          best.ambiguous = true;
        }
      }
      if (!!best.id === !!id && best.rank >= rank) continue;
      let reason = 'matched';
      if (!id) reason = String(row.strMusicVid ?? '').trim() ? 'invalid_video_url' : 'video_missing';
      best = { row, id, reason, rank };
    }
    // A later, higher-ranked row can resolve a tie. Array order cannot.
    if (best.ambiguous) throw new Error('Ambiguous recording');
    return best;
  }

  function remember(cache, key, value, limit) {
    if (cache.size >= limit) cache.delete(cache.keys().next().value);
    cache.set(key, value);
    return value;
  }

  function credits(entry) {
    const artist = plainText(entry.artist);
    const title = plainText(entry.title).replace(remaster, '');
    const parts = featured.exec(artist) || withGuest.exec(artist);
    const guest = titleCredit.exec(title);
    return {
      artist: parts?.[1] || artist,
      guest: parts?.[2] || guest?.[1],
      title: guest ? title.slice(0, guest.index) : title,
    };
  }

  // A direct catalog link can point at a different upload. Use only the title
  // supplied by the existing player, which may omit the artist or be absent.
  function conflictsWithRecording(entry, uploadTitle) {
    if (!normalized(uploadTitle) || !normalized(entry?.title)) return false;
    if (/^youtube(?: video player)?$/i.test(uploadTitle)) return false;
    const { artist, guest, title } = credits(entry);
    const heading = plainText(uploadTitle).replace(remaster, '');
    const text = ' ' + normalized(heading) + ' ';
    const rest = text.replace(' ' + normalized(title) + ' ', ' ');
    if (rest === text) return true;

    // Remove the requested song and credits first. "Live" can itself be a
    // band or part of a song name, and an explicitly requested mix is valid.
    const names = [artist, alternateArtist(artist)].map(normalized);
    const lead = names.find(name => name && rest.includes(' ' + name + ' '));
    const other = normalized(guest);
    const hasGuest = other && rest.includes(' ' + other + ' ');
    let qualifiers = lead ? rest.replace(' ' + lead + ' ', ' ') : rest;
    if (hasGuest) qualifiers = qualifiers.replace(' ' + other + ' ', ' ');
    const labelOnly = /^(?:official )?(?:music |lyrics? )?video$/.test(rest.trim());
    if (artist && !lead && heading.includes(' - ') && !labelOnly) return true;
    if (/\b(?:feat(?:uring)?|ft|with(?! lyrics?\b))\b/.test(qualifiers) && !hasGuest) return true;
    const performance = /\b(?:live|concert|festival|on stage|en vivo|ao vivo|en directo|unplugged|sessions?|(?:recorded|performed) at)\b/;
    const variant = /\b(?:acoustic|acustic[ao]|acoustique|akustik|(?:re)?mix|edit|version|solo|demo|alternate|sped up|slowed|cover|karaoke|instrumental|official audio)\b/;
    return performance.test(qualifiers) || variant.test(qualifiers);
  }

  // A Wikidata song may link to a remix, archive performance or audio-only
  // upload. Match the complete YouTube title after removing only video labels.
  function videoRank({ artist, guest, title }, metadata) {
    const heading = plainText(metadata.title);
    const label = /\s*[(\[](?:(?:official\s+)?(?:4k\s+|hd\s+)?(?:music\s+|lyrics?\s+)?video|4k|hd|\p{L}+'s cut)[)\]]/giu;
    const stripped = heading.replace(label, '').trim();
    const extra = /\s+[([]?(?:feat(?:uring)?|ft)\.?\s+(.+?)[)\]]?$/i.exec(stripped);
    const body = normalized(extra ? stripped.slice(0, extra.index) : stripped);
    const song = normalized(title);
    const uploader = normalized(metadata.author_name).replace(/\s/g, '').replace(/vevo$/, '');
    if (!song || !uploader || / - topic$/i.test(metadata.author_name)) return 0;

    function fits(lead, other) {
      if (extra && normalized(extra[1]) !== normalized(other)) return false;
      const name = normalized(lead);
      const initials = name.split(' ').map(word => word[0]).join('');
      if (uploader !== name.replace(/\s/g, '') &&
          !(initials.length >= 3 && uploader === initials && /vevo$/i.test(metadata.author_name))) return false;
      return body === name + ' ' + song || body === song + ' ' + name ||
        (body === song && /(?:music|lyrics?|official)\s+video/i.test(heading));
    }
    // A joint single can reverse the two credits only when both appear.
    if (!fits(artist, guest) && !(guest && extra && fits(guest, artist))) return 0;
    // A plausible solo upload is inconclusive, even on the right channel.
    if (guest && !extra) return null;
    return /\blyrics? video\b/i.test(heading) ? 1 : 2;
  }

  function create(host, onCheck) {
    const cache = new Map();
    const artistIds = new Map();
    const artistVideos = new Map();
    // Toggling videos starts a fresh catalog. Keep only rate limits across sessions.
    if (!pageLimits.has(host)) pageLimits.set(host, { audioDbRequests: [], retryAfter: new Map() });
    const { audioDbRequests, retryAfter } = pageLimits.get(host);

    async function request(url, signal) {
      signal.throwIfAborted();
      const now = Date.now();
      if (now < retryAfter.get(url.origin)) throw new Error('Catalog rate limit');
      if (url.origin === audioDbOrigin) {
        while (audioDbRequests.length && audioDbRequests[0] <= now - 60_000) audioDbRequests.shift();
        if (audioDbRequests.length >= 30) throw new Error('Catalog rate limit');
        audioDbRequests.push(now);
      }
      const options = { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', signal };
      if (url.origin === 'https://query.wikidata.org') {
        options.headers = { 'Api-User-Agent': 'PlexLyricsPiP (https://github.com/StevenPartridge/plex-lyrics)' };
      }
      const response = await host.fetch(url, options);
      // Even if this lookup was just cancelled, an observed cooldown still applies.
      if (response.status === 429) {
        const received = Date.now();
        const header = response.headers?.get('Retry-After') || '';
        const until = /^\d+$/.test(header) ? received + Number(header) * 1000 : Date.parse(header);
        const earliest = Math.max(received + 60_000, retryAfter.get(url.origin) || 0);
        retryAfter.set(url.origin, Number.isFinite(until) ? Math.max(earliest, until) : earliest);
      }
      signal.throwIfAborted();
      if (url.origin === 'https://www.youtube.com' && [404, 410].includes(response.status)) return null;
      if (!response.ok) throw new Error('Catalog unavailable');
      const data = await response.json();
      signal.throwIfAborted();
      if (!data || typeof data !== 'object') throw new Error('Invalid catalog response');
      return data;
    }

    async function lookup(query, signal) {
      const url = new URL(endpoint);
      url.searchParams.set('s', query.artist);
      url.searchParams.set('t', query.title);
      const data = await request(url, signal);
      if (data.track !== null && !Array.isArray(data.track)) throw new Error('Invalid catalog response');
      return data.track || [];
    }

    async function resolveArtist(artist, best, signal) {
      // Require the matching performer and song, or an independent artist search.
      const fromTrack = (best.rank || best.missingGuest) && best.row.strMusicBrainzArtistID;
      if (fromTrack) return validArtistId(fromTrack);
      const key = normalized(artist);
      if (artistIds.has(key)) return artistIds.get(key);
      const url = new URL('search.php', endpoint);
      url.searchParams.set('s', artist);
      const data = await request(url, signal);
      if (data.artists !== null && !Array.isArray(data.artists)) throw new Error('Invalid artist response');
      const ids = new Set((data.artists || []).filter(row => normalized(row?.strArtist) === key)
        .map(row => validArtistId(row.strMusicBrainzID)).filter(Boolean));
      return remember(artistIds, key, ids.size === 1 ? [...ids][0] : null, 64);
    }

    function validArtistId(value) {
      return typeof value === 'string' && musicBrainzId.test(value) ? value.toLowerCase() : null;
    }

    async function videosForArtist(artistId, signal) {
      if (artistVideos.has(artistId)) return artistVideos.get(artistId);
      // P434 is the MusicBrainz artist ID, P175 the performer and P1651 the
      // YouTube video ID. Only a validated UUID is interpolated into SPARQL.
      const url = new URL('https://query.wikidata.org/sparql');
      url.searchParams.set('format', 'json');
      url.searchParams.set('query', 'SELECT DISTINCT ?song ?label ?video WHERE { ' +
        '?artist wdt:P434 "' + artistId + '" . ?song wdt:P175 ?artist ; wdt:P1651 ?video ; ' +
        'rdfs:label ?label . FILTER(LANG(?label)="en") } LIMIT 500');
      const data = await request(url, signal);
      const rows = data.results?.bindings;
      if (!Array.isArray(rows)) throw new Error('Invalid Wikidata response');
      const videos = [];
      for (const row of rows) {
        const item = /^https?:\/\/www\.wikidata\.org\/entity\/(Q[1-9]\d*)$/.exec(row?.song?.value);
        const id = row?.video?.value;
        if (!item || typeof row?.label?.value !== 'string' || typeof id !== 'string') {
          throw new Error('Invalid Wikidata binding');
        }
        if (/^[\w-]{11}$/.test(id)) videos.push({ title: normalized(row.label.value), id, item: item[1] });
      }
      return remember(artistVideos, artistId, videos, 24);
    }

    async function wikidata(track, best, signal) {
      const artistId = await resolveArtist(track.artist, best, signal);
      if (!artistId) return { reason: 'artist_missing' };
      const videos = await videosForArtist(artistId, signal);
      const title = normalized(track.title);
      const candidates = new Map();
      for (const video of videos) {
        if (video.title === title) candidates.set(video.id, video.item);
      }
      if (!candidates.size) return { artistId, reason: 'video_missing' };
      // Bound the work even if a single song has many versions. Prefer a
      // matching music video over a lyric video from the same artist.
      let chosen, missingGuest = false;
      for (const [id, item] of [...candidates].slice(0, 3)) {
        const url = new URL('https://www.youtube.com/oembed');
        url.searchParams.set('url', 'https://www.youtube.com/watch?v=' + id);
        url.searchParams.set('format', 'json');
        const metadata = await request(url, signal);
        if (!metadata) continue;
        if (typeof metadata.title !== 'string' || typeof metadata.author_name !== 'string') {
          throw new Error('Invalid YouTube metadata');
        }
        const rank = videoRank(track, metadata);
        if (rank === null) missingGuest = true;
        if (!rank) continue;
        chosen = { artistId, item, id, reason: 'matched' };
        if (rank === 2) break;
      }
      if (!chosen && missingGuest) throw new Error('Unverified recording credit');
      return chosen || { artistId, reason: 'video_rejected' };
    }

    return async function findVideo(entry, signal) {
      const { artist, title } = entry;
      const track = credits(entry);
      // Only a completed search can return a miss and authorize a skip.
      if (!normalized(track.artist) || !normalized(track.title) || (track.guest && !normalized(track.guest))) {
        throw new Error('Unsearchable track metadata');
      }
      const key = JSON.stringify([artist, title]);
      if (cache.has(key)) return cache.get(key);

      // All retries share the original time budget and produce a single check.
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
      const attempts = [];
      let best;
      const searches = queries(artist, title);
      for (const query of searches) {
        const rows = await lookup(query, deadline);
        const movedCredit = query.strategy === 'title_credit';
        const candidate = movedCredit ? bestRow(query.artist, query.title, rows) : bestRow(artist, title, rows);
        attempts.push({ ...query, reason: candidate.reason });
        if (!best || candidate.rank || candidate.missingGuest || !best.row) {
          best = { ...candidate, strategy: query.strategy };
        }
        // Don't turn a direct but unverified link into additional lookups.
        // A "with" credit still has its dedicated title/recording search.
        if (candidate.missingGuest && !withGuest.test(artist)) break;
        // A compilation may omit the guest but link the exact same recording.
        // Require both the credited entry and its MusicBrainz recording ID.
        const recording = candidate.row?.strMusicBrainzID;
        if (movedCredit && candidate.reason === 'video_missing' && attempts.length < 3 &&
            typeof recording === 'string' && musicBrainzId.test(recording)) {
          const simple = { artist: query.artist, title: searches[0].title, strategy: 'same_recording' };
          const releases = await lookup(simple, deadline);
          const same = releases.filter(row => row?.strMusicBrainzID === recording);
          const linked = bestRow(simple.artist, simple.title, same);
          const reason = releases.length && !same.length ? 'match_rejected' : linked.reason;
          attempts.push({ ...simple, reason });
          if (linked.id) best = { ...linked, strategy: simple.strategy };
        }
        if (candidate.rank) break;
      }
      deadline.throwIfAborted();
      if (best.missingGuest && youtubeId(best.row.strMusicVid)) throw new Error('Unverified recording credit');
      const fallback = best.id ? null : await wikidata(track, best, deadline);
      deadline.throwIfAborted();
      const { row } = best;
      const id = best.id || fallback?.id;
      if (!id && best.missingGuest) throw new Error('Unverified recording credit');
      const match = id ? { id, artist, title } : null;
      remember(cache, key, match, 64);
      onCheck?.(entry, match, {
        reason: id ? 'matched' : best.reason, strategy: fallback?.id ? 'wikidata' : best.strategy, attempts,
        source: best.id ? 'TheAudioDB' : fallback?.id ? 'Wikidata' : null,
        ...(fallback && { wikidata: fallback }),
        trackId: row?.idTrack ?? null, catalogArtist: row?.strArtist ?? null, catalogTitle: row?.strTrack ?? null,
        repairedVideoUrl: !!best.id && !/^https?:\/\//i.test(row.strMusicVid.trim()),
      });
      return match;
    };
  }

  const api = Object.freeze({ create, conflictsWithRecording });
  root.PlexLyricsPipVideoCatalog = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
