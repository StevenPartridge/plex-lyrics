((root) => {
  const performanceClue = /\b(?:live|concert|festival|on stage|en vivo|ao vivo|en directo|unplugged|sessions?|(?:recorded|filmed|performed) at|before an audience)\b/;
  const editionClue = /\b(?:versions?|alternate|alternative take|(?:re)?mix(?:ed)?|edit|acoustic|remaster(?:ed)?|demo|sped up|slowed|re-?record(?:ing|ed)|karaoke|instrumental|visuali[sz]er|official audio)\b/;
  const videoEdit = / (?:\((?:studio )?video edit\)|\[(?:studio )?video edit\])$/;
  const entities = { '&amp;': '&', '&#39;': "'", '&quot;': '"', '&lt;': '<', '&gt;': '>' };

  function text(value) {
    if (typeof value !== 'string') return '';
    return value.normalize('NFC').toLowerCase().replace(/[–—]/g, '-').replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
      .replace(/\s+/g, ' ').trim();
  }

  function videoFormat(marker) {
    if (/^(?:official (?:music )?video|music video)$/.test(marker)) return 'music-video';
    if (/^(?:official )?lyrics? video$/.test(marker)) return 'lyric-video';
    return null;
  }

  function snippetText(value) {
    return text(value.replace(/&amp;|&#39;|&quot;|&lt;|&gt;/g, entity => entities[entity]));
  }

  function hasVersionClue(value) {
    const qualifiers = value.replace(/\b(?:studio version|video edit|mixed (?:(?:and|&|\+) mastered )?by)\b/g, '');
    return performanceClue.test(qualifiers) || editionClue.test(qualifiers);
  }

  function candidateFormat(headline, description, artist, song, role) {
    if (hasVersionClue(description.replace(artist, '').replace(song, ''))) return null;
    const byline = /^(?:the )?(?:official )?(?:music |lyrics? )?video by (.+?) performing\b(?: "([^"]+)")?/.exec(description);
    if (byline && (byline[1] !== artist || (byline[2] && byline[2] !== song))) return null;

    // A music video can use its own edit. Keep other qualifiers, features and
    // venues, including an explicit video-edit qualifier requested by Plex.
    const stripEdit = value => videoEdit.test(song) ? value : value.replace(videoEdit, '');
    const title = stripEdit(headline);
    const suffix = / (?:\(([^()]*)\)|\[([^\]]*)\])$/.exec(title);
    const titleFormat = suffix && videoFormat(suffix[1] ?? suffix[2]);
    const credit = stripEdit(titleFormat ? title.slice(0, suffix.index) : title);
    if (credit !== artist + ' - ' + song && !(role === 'artist' && credit === song)) return null;

    const intro = /^(?:the )?((?:official )?(?:music |lyrics? )?video)\b/.exec(description);
    const descriptionFormat = intro && videoFormat(intro[1]);
    if (titleFormat && descriptionFormat && titleFormat !== descriptionFormat) return null;
    return titleFormat || descriptionFormat;
  }

  // Accept a release declaration attached directly to a song-and-artist credit.
  // Album links, channel slogans and tour promotions can mention any release.
  function publisherEvidence(description, artist, song, album) {
    if (hasVersionClue(song) || hasVersionClue(album)) return null;
    const intro = /^(?:the )?(?:official )?(?:music |lyrics? )?video by /.exec(description);
    const credit = intro ? intro[0] + artist + ' performing "' + song + '"' : '"' + song + '" by ' + artist;
    if (!description.startsWith(credit)) return null;
    const tail = description.slice(credit.length).replace(/^\s*[-,]?\s*/, '');
    const studio = /^\((?:original |standard )?studio (?:version|recording)\)(?=[.!]|$)/.exec(tail);
    if (studio) return { kind: 'publisher-studio', statement: credit + ' ' + studio[0] };

    // "off her album ‘folklore.’", "from the album 'Give Up'" and
    // "off the folklore album". Compare the complete album, including subtitles.
    const quoted = /^(?:taken )?(?:from|off) (?:(?:the|their|her|his|our) )?(?:studio )?album (["'])(.+?)\1(?=[\s,.!]|$)/.exec(tail);
    const named = quoted || /^(?:taken )?(?:from|off) (?:(?:the|their|her|his|our) )?([^.!?]+?) album(?=[.!?](?:\s|$)|$)/.exec(tail);
    if (!album || !named) return null;
    const claimed = quoted ? quoted[2] : named[1];
    const matches = claimed === album || claimed === album + '.';
    return { kind: matches ? 'publisher-release' : 'album-conflict', statement: credit + ' ' + named[0] };
  }

  // Optional recording bindings are independently checked against an exact
  // local recording (e.g. an audited asset) and a video's actual soundtrack.
  function recordingStatus(track, videoId, channelId, format, recordings) {
    const evidence = recordings.filter(binding => binding?.videoId === videoId);
    if (!evidence.length) return 'review';
    for (const binding of evidence) {
      if (text(binding.artist) !== text(track.artist) || text(binding.title) !== text(track.title) ||
          binding.channelId !== channelId || binding.format !== format) return null;
      if (track.recordingId && binding.recordingId && binding.recordingId !== track.recordingId) return null;
    }
    const identities = new Set(evidence.map(binding => binding.recordingId));
    if (identities.size !== 1) return null;
    return text(track.recordingId) && identities.has(track.recordingId) ? 'confirmed' : 'review';
  }

  /**
   * track is the Plex now-playing snapshot. hits are YouTube search.list items.
   * publishers contains {artist, channelId, role} entries independently vetted
   * for this artist (official artist channel or label roster + label channel).
   * A publisher's explicit standard studio or matching album release credit
   * can authorize the video's own edit. Evidence describes the metadata used.
   * A bare title is review-only. Only autoVideoId authorizes playback.
   */
  function matchVideoCandidates(track, hits, publishers, recordings = []) {
    const candidates = [];
    const artist = text(track?.artist);
    const song = text(track?.title);
    const album = text(track?.album);
    if (!artist || !song || !Array.isArray(hits) || !Array.isArray(publishers) || !Array.isArray(recordings) ||
        (hasVersionClue(album) && !song.includes(album))) return { candidates, autoVideoId: null };

    for (const hit of hits) {
      const id = hit?.id;
      const snippet = hit?.snippet;
      if (id?.kind !== 'youtube#video' || typeof id.videoId !== 'string' || !/^[\w-]{11}$/.test(id.videoId)) continue;
      if (snippet?.liveBroadcastContent !== 'none' || typeof snippet.description !== 'string' ||
          typeof snippet.title !== 'string' || typeof snippet.channelId !== 'string' || !/^UC[\w-]{22}$/.test(snippet.channelId)) continue;

      const publisher = publishers.find(p => p?.channelId === snippet.channelId && text(p.artist) === artist &&
        (p.role === 'artist' || p.role === 'label'));
      if (!publisher) continue;
      const description = snippetText(snippet.description);
      const format = candidateFormat(snippetText(snippet.title), description, artist, song, publisher.role);
      if (!format) continue;
      const recording = recordingStatus(track, id.videoId, snippet.channelId, format, recordings);
      if (!recording) continue;
      const evidence = publisherEvidence(description, artist, song, album) ??
        { kind: recording === 'confirmed' ? 'recording-binding' : 'publisher-only' };
      const review = evidence.kind === 'publisher-only' || evidence.kind === 'album-conflict';
      candidates.push({
        videoId: id.videoId, channelId: snippet.channelId, title: snippet.title, publisherRole: publisher.role,
        format, status: review ? 'review' : 'auto-eligible', evidence,
      });
    }

    // Within each format retain the provider's result order for review.
    candidates.sort((a, b) => Number(a.format === 'lyric-video') - Number(b.format === 'lyric-video'));
    const autoVideoId = candidates.find(candidate => candidate.status === 'auto-eligible')?.videoId ?? null;
    return { candidates, autoVideoId };
  }

  const api = Object.freeze({ matchVideoCandidates });
  root.PlexLyricsPipVideoMatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
