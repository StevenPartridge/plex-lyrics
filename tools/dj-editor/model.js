/* Shared Studio draft validation; never loaded by the extension. */
((root) => {
  const content = root.PlexLyricsPipDjContent || require('../../pip-dj-content.js');
  const categories = ['incoming', 'back', 'link', 'continuity'];
  const dayparts = ['morning', 'afternoon', 'evening', 'night'];
  const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  function validateCatalogue(data) {
    if (!data || !Array.isArray(data.entries) || !data.timeEndings) fail('Expected links and time-check endings.');
    if (data.entries.length > 2000) fail('Keep the catalogue under 2,000 links.');
    const ids = new Set();
    const checkText = (text, label, allowed = [], required = []) => {
      if (typeof text !== 'string' || !text.trim() || text.length > 500 || text.trim().split(/\s+/).length > 30) {
        fail(`${label}: use 1–30 words and at most 500 characters.`);
      }
      const placeholders = [...text.matchAll(/\{([^{}]*)\}/g)].map((match) => match[1]);
      if (text.replace(/\{[^{}]*\}/g, '').match(/[{}]/) || placeholders.some((name) => !allowed.includes(name))) {
        fail(`${label}: use only the available placeholders.`);
      }
      if (required.some((name) => !placeholders.includes(name))) fail(`${label}: include ${required.map((name) => `{${name}}`).join(', ')}.`);
      return text;
    };
    const entries = data.entries.map((entry) => {
      if (!entry || typeof entry.id !== 'string' || !/^[a-z][a-z0-9-]{0,79}$/.test(entry.id) || ids.has(entry.id)) {
        fail('Every link needs a unique ID using lowercase letters, numbers, and hyphens.');
      }
      ids.add(entry.id);
      if (!categories.includes(entry.category)) fail(`${entry.id}: unknown category.`);
      const allowed = entry.category === 'incoming' ? ['title', 'artist']
        : entry.category === 'back' ? ['previousTitle', 'previousArtist']
          : entry.category === 'link' ? ['title', 'artist', 'previousTitle', 'previousArtist'] : [];
      const result = { id: entry.id, category: entry.category,
        text: checkText(entry.text, entry.id, allowed) };
      if (entry.category === 'link') {
        result.sameArtistText = checkText(entry.sameArtistText, `${entry.id} same artist`,
          ['title', 'previousTitle', 'artist'], ['title', 'previousTitle', 'artist']);
        if (result.sameArtistText.split('{artist}').length !== 2) fail(`${entry.id}: mention {artist} once in the same-artist version.`);
      } else if (entry.sameArtistText) fail(`${entry.id}: same-artist versions belong to handovers.`);
      return result;
    });
    if (!entries.some((entry) => entry.category === 'continuity')) fail('Keep at least one general link for missing song metadata.');
    const timeEndings = Object.fromEntries(dayparts.map((part) => {
      const lines = data.timeEndings[part];
      if (!Array.isArray(lines) || !lines.length || lines.length > 200) fail(`Keep 1–200 ${part} endings.`);
      return [part, lines.map((text) => checkText(text, `${part} ending`))];
    }));
    const result = { entries, timeEndings };
    if (data.songCatalogues !== undefined) result.songCatalogues = validateAlbums(data.songCatalogues);
    return result;
  }

  function validateAlbums(albums) {
    if (!Array.isArray(albums) || albums.length > 100) fail('Use at most 100 albums.');
    const ids = new Set(), keys = new Map(), identities = new Set();
    const name = (value, label) => {
      if (typeof value !== 'string' || !value.trim() || value.length > 200 || /[{}\r\n]/.test(value)) fail(`${label}: use a name of 1–200 characters without placeholders.`);
    };
    const fields = (value, allowed) => {
      if (!value || typeof value !== 'object' || Object.keys(value).some((key) => !allowed.includes(key))) fail('Unknown album/track field. Keep research in notes, outside spoken bits.');
    };
    for (const album of albums) {
      fields(album, ['id', 'title', 'artists', 'spokenArtist', 'notes', 'songs']);
      if (typeof album.id !== 'string' || !/^[a-z][a-z0-9-]{0,79}$/.test(album.id) || ids.has(album.id)) fail('Every album needs a unique lowercase ID.');
      ids.add(album.id); name(album.title, `${album.id} album title`);
      if (!Array.isArray(album.artists) || !album.artists.length || album.artists.length > 30) fail('Supply a canonical artist followed by optional aliases.');
      album.artists.forEach((artist) => name(artist, 'Artist'));
      const identity = content.catalogueKey({ artist: album.artists[0], title: album.title });
      if (identities.has(identity)) fail('Duplicate canonical album identity.');
      identities.add(identity);
      if (album.spokenArtist !== undefined) name(album.spokenArtist, 'Spoken artist');
      if (album.notes !== undefined && (typeof album.notes !== 'string' || album.notes.length > 16000)) fail('Keep research notes under 16,000 characters.');
      if (!Array.isArray(album.songs) || !album.songs.length || album.songs.length > 100) fail('Keep 1–100 ordered tracks per album.');
      album.songs.forEach((song, index) => {
        fields(song, ['title', 'aliases', 'spokenTitle', 'interlude', 'texts']);
        name(song.title, 'Track title');
        if (!Array.isArray(song.aliases) || song.aliases.length > 30) fail('Supply a track alias list.');
        song.aliases.forEach((alias) => name(alias, 'Track alias'));
        if (song.spokenTitle !== undefined) name(song.spokenTitle, 'Spoken title');
        if (song.interlude !== undefined && typeof song.interlude !== 'boolean') fail('Interlude must be true or false.');
        if (!Array.isArray(song.texts) || song.texts.length < 2 || song.texts.length > 3) fail(`${song.title}: supply two or three distinct bits.`);
        const rendered = song.texts.map((text) => {
          if (typeof text !== 'string' || /https?:|```|\[[^\]]+\]/i.test(text)
            || /[{}]/.test(text.replace(/\{(?:title|artist)\}/g, ''))) fail(`${song.title}: use spoken text with only {title} and {artist}; keep sources in notes.`);
          const spoken = content.renderSongText(album, song, text);
          const words = spoken.trim().split(/\s+/).length;
          const [min, max] = song.interlude ? [8, 22] : [15, 35];
          if (text !== text.trim() || text.length >= 500 || spoken.length >= 500 || words < min || words > max) fail(`${song.title}: use ${min}–${max} spoken words and fewer than 500 characters.`);
          return spoken;
        });
        if (new Set(rendered).size !== rendered.length) fail(`${song.title}: supply distinct spoken bits.`);
        for (const artist of album.artists) for (const title of [song.title, ...song.aliases]) {
          const key = content.catalogueKey({ artist, title }), owner = `${album.id}:${index}`;
          if (keys.has(key) && keys.get(key) !== owner) fail(`Artist/title alias collision: ${artist} / ${title}.`);
          keys.set(key, owner);
        }
      });
    }
    return JSON.parse(JSON.stringify(albums));
  }
  // Legacy link-only drafts/imports retain the disk albums rather than deleting them.
  function mergeDraft(input, baseline) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Expected a catalogue object.');
    if (input.version !== undefined && input.version !== 2) fail('Unsupported Studio export version.');
    return { entries: input.entries, timeEndings: input.timeEndings,
      songCatalogues: input.songCatalogues === undefined ? baseline.songCatalogues : input.songCatalogues };
  }
  const api = { validateCatalogue, validateAlbums, mergeDraft };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DjStudioModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
