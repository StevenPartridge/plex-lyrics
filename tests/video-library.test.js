const assert = require('node:assert/strict');
const test = require('node:test');
const library = require('../video-library.js');

const id = 'aB_-9abc123';
test('YouTube input keeps only the case-sensitive video ID and ignores tracking, time and playlist data', () => {
  for (const input of [
    id, ' ' + id + ' ', 'youtube.com/watch?v=' + id + '&t=9',
    'https://www.youtube.com/watch?list=private&v=' + id + '#t=1',
    'https://m.youtube.com/watch?v=' + id, 'https://music.youtube.com/watch?v=' + id,
    'https://youtu.be/' + id + '?si=private', 'www.youtube.com/shorts/' + id,
    'https://youtube.com/embed/' + id + '?autoplay=1', 'https://www.youtube-nocookie.com/embed/' + id,
  ]) assert.equal(library.youtubeId(input), id, input);
  for (const input of [
    '', 'short', id + 'x', null, 123, {}, 'https://youtube.com/' + id,
    'https://youtu.be/' + id + '/more', 'https://youtu.be.example/' + id,
    'https://www.youtube.com:4000/watch?v=' + id, 'https://youtu.be@evil.test/' + id,
    'https://u:p@youtu.be/' + id, 'javascript:alert(1)', 'data:text/html,' + id,
    'youtube.com/watch?list=' + id, 'youtube.com/watch?v=' + id + '&v=other000000',
    'https://example.test/#https://youtu.be/' + id,
  ]) assert.equal(library.youtubeId(input), null, String(input));
});

const track = { artist: 'The Isles', title: 'Open Seá', album: 'Sunrise', duration: 202.5 };
const generic = { artist: track.artist, title: track.title, youtubeId: id };
const specific = { ...track, youtubeId: 'Ab_cD34E6-f' };

test('track identity keeps recording qualifiers and album, tolerates whitespace, NFC, case and duration changes', () => {
  const fromPlex = { ...track, artist: ' The Isles ', album: 'Sunrise ', server: 'private', youtubeId: id };
  assert.deepEqual(library.normalizeTrack(fromPlex), track);
  assert.deepEqual(library.normalizeTrack({ ...generic, album: '  ', duration: null }), {
    artist: track.artist, title: track.title,
  });
  for (const invalid of [null, {}, { artist: 'A', title: ' ' }, { ...track, title: 12 }, { ...track, album: {} }]) {
    assert.equal(library.normalizeTrack(invalid), null);
    assert.equal(library.key(invalid), '');
  }
  const variant = { artist: ' THE  ISLES ', title: 'OPEN SEA\u0301', album: 'sunrise', duration: 200 };
  assert.equal(library.key(variant), library.key(track));
  assert.notEqual(library.key(variant), library.key(generic));
  assert.notEqual(library.key({ artist: 'A|B', title: 'C' }), library.key({ artist: 'A', title: 'B|C' }));
  assert.deepEqual(library.find([generic, specific], variant), specific);
  assert.deepEqual(library.find([specific, generic], { ...variant, album: 'Other' }), generic);
  assert.equal(library.find([specific], generic), null);
  assert.equal(library.find([specific], { ...variant, title: 'Open Seá (Live)' }), null);
  assert.equal(library.find([generic], null), null);
});

test('backup and blank template contain portable fields only, and round-trip through the importer', () => {
  const input = [{ ...specific, source: 'private', ratingKey: 123 }, { ...generic, youtubeId: null }];
  const backup = library.serialize(input);
  assert.deepEqual(JSON.parse(backup), {
    format: 'plex-lyrics-video-library', version: 1,
    tracks: [{ rowId: '1', ...specific }, { rowId: '2', ...generic, youtubeId: null }],
  });
  const template = library.serialize(input, { template: true });
  assert.equal(template.includes(specific.youtubeId), false);
  assert.deepEqual(library.preview(template, []).map(entry => entry.after.youtubeId), [null, null]);
  assert.deepEqual(library.preview(backup, []).map(entry => entry.after), [specific, { ...generic, youtubeId: null }]);
  assert.throws(() => library.preview(backup.replace('"version": 1', '"version": 2'), []), /version/i);
  assert.throws(() => library.preview(backup.replace('plex-lyrics-video-library', 'different'), []), /format/i);
  assert.throws(() => library.preview('{}', []), /tracks/i);
  assert.throws(() => library.preview('[oops]', []), /JSON/);
});

test('pasted JSON previews additions, linking, conflicts and duplicates before applying any changes', () => {
  const saved = [{ ...generic, youtubeId: null }, specific];
  const input = [
    { ...generic, youtubeId: 'https://youtu.be/' + id + '?si=private' },
    { ...specific, youtubeId: id },
    { ...specific, album: 'Sunset', youtubeId: null },
    { ...specific, album: 'Sunset', youtubeId: null },
    { ...specific, album: 'Live', youtubeId: 'oops' },
    { ...specific, duration: -8 },
    null, { ...specific, artist: '  ' },
  ];
  const result = library.preview(JSON.stringify(input), saved);
  assert.deepEqual(result.map(entry => entry.kind), [
    'link', 'conflict', 'add', 'duplicate', 'invalid', 'invalid', 'invalid', 'invalid',
  ]);
  assert.deepEqual(library.changes(result), [
    { before: saved[0], after: generic },
    { before: null, after: { ...specific, album: 'Sunset', youtubeId: null } },
  ]);
  assert.deepEqual(library.changes(result, new Set([2]))[1], { before: specific, after: { ...specific, youtubeId: id } });
  assert.deepEqual(library.changes(library.preview(JSON.stringify([{ ...specific, youtubeId: null }]), saved)), []);
  assert.deepEqual(saved, [{ ...generic, youtubeId: null }, specific]);
});

test('CSV and pasted spreadsheet lists support reordered headers, quoted punctuation and blank templates', () => {
  const csv = '\ufefftitle,ARTIST,Album,duration,youtubeId,server\r\n'
    + '"These ""Walls""","A, B",Live,129,https://youtu.be/' + id + ',private\r\n'
    + 'Quiet Night,C,,,,\r\n'
    + 'Missing field,C,,';
  const entries = library.preview(csv, []);
  assert.deepEqual(entries.map(entry => entry.kind), ['add', 'add', 'invalid']);
  assert.deepEqual(library.changes(entries).map(change => change.after), [
    { artist: 'A, B', title: 'These "Walls"', album: 'Live', duration: 129, youtubeId: id },
    { artist: 'C', title: 'Quiet Night', youtubeId: null },
  ]);
  assert.deepEqual(library.preview('artist\ttitle\nA\tSong', [])[0].after, {
    artist: 'A', title: 'Song', youtubeId: null,
  });
  assert.throws(() => library.preview('artist,title\n"unclosed,Song', []), /quote/i);
  assert.throws(() => library.preview('title,album\nSong,Live', []), /artist/i);
  assert.throws(() => library.preview('artist,title,Artist\nA,Song,B', []), /duplicate/i);
});

test('conflicting duplicate inputs never silently choose a video, and oversized imports are rejected', () => {
  const input = [generic, { ...generic, youtubeId: specific.youtubeId }];
  const entries = library.preview(JSON.stringify(input), []);
  assert.deepEqual(entries.map(entry => entry.kind), ['invalid', 'invalid']);
  assert.deepEqual(library.changes(entries), []);
  assert.throws(() => library.preview(JSON.stringify(Array(10001).fill(generic)), []), /10,000/);
  assert.throws(() => library.preview('[]', []), /empty/i);
});

test('legacy history suggestions require individual review and never store diagnostics or replace links by default', () => {
  const checks = [
    { ...track, result: 'found', videoUrl: 'https://youtu.be/' + id, checkedAt: '2024-02-01', catalog: 'private' },
    { ...track, result: 'found', videoUrl: 'https://youtu.be/' + specific.youtubeId, checkedAt: '2024-01-01' },
    { artist: 'B', title: 'Untitled', result: 'missing', videoUrl: null },
  ];
  const history = JSON.stringify({ version: 1, checks });
  const entries = library.preview(history, []);
  assert.deepEqual(entries.map(entry => entry.kind), ['suggestion', 'suggestion']);
  assert.deepEqual(library.changes(entries), []);
  assert.deepEqual(library.changes(entries, new Set([1])), [{ before: null, after: generic }]);
  assert.deepEqual(library.changes(entries, new Set([2])), [
    { before: null, after: { artist: 'B', title: 'Untitled', youtubeId: null } },
  ]);
  const saved = { ...generic, youtubeId: specific.youtubeId };
  assert.deepEqual(library.changes(library.preview(history, [saved])), []);
  assert.throws(() => library.preview(JSON.stringify({ version: 2, checks }), []), /version/i);
});

test('large backups split into independently restorable parts within import limits', () => {
  const input = Array.from({ length: 10001 }, (_, i) => ({ ...generic, title: 'Song ' + i }));
  const parts = library.exportParts(input);
  assert.equal(parts.length, 2);
  const restored = parts.flatMap(text => library.changes(library.preview(text, [])).map(change => change.after));
  assert.deepEqual(restored, input);
});

test('linking a saved track preserves local metadata and spelling', () => {
  const input = [{ ...generic, artist: 'THE ISLES', album: track.album }];
  const before = { ...specific, youtubeId: null };
  const changes = library.changes(library.preview(JSON.stringify(input), [before]));
  assert.deepEqual(changes, [{ before, after: { ...specific, youtubeId: id } }]);
});

test('album imports cannot quietly hide a link saved for all albums', () => {
  for (const youtubeId of [null, specific.youtubeId]) {
    const row = { ...specific, youtubeId };
    const entries = library.preview(JSON.stringify([row]), [generic]);
    assert.deepEqual(library.changes(entries), []);
    assert.equal(entries[0].kind, 'conflict');
    assert.deepEqual(library.changes(entries, new Set([1])), [{ before: null, after: row }]);
  }
});
