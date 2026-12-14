const assert = require('node:assert/strict');
const test = require('node:test');
const { matchVideoCandidates } = require('../video-match.js');

// Fictional releases and IDs. The recording keys and publisher bindings are
// independent fixture evidence, never fields added to a YouTube search hit.
const studio = { artist: 'Glass Harbour', title: 'Low Water', recordingId: 'catalog:low-water:album' };
const concert = { ...studio, title: 'Low Water (Live at the Forum)', recordingId: 'catalog:low-water:forum' };
const remix = { artist: 'Mina Vale', title: 'Static (Night Mix)', recordingId: 'catalog:static:night-mix' };
const collaboration = { artist: 'Lía & Sol', title: 'Después (feat. Inés)', recordingId: 'catalog:despues:duet' };
const otherArtist = { artist: 'Paper Fires', title: 'Low Water', recordingId: 'catalog:paper-fires:low-water' };
const artist = 'UC8n79MFEyBn8QK9Vm7z2xWQ';
const label = 'UCKvNqSNzTm3xUb0tC1ynsAQ';
const copycat = 'UCRSLgDHrqfJVu8hUeN6F5Cg';
const music = 'X7zfG31qA9w';
const lyrics = 'Q9dR8mZp2Bk';
const live = 'Vq1Ws0LE0HM';
const other = 'r4Jf3Q9SKDs';
const headline = 'Glass Harbour - Low Water (Official Music Video)';

function hit(videoId, channelId, title, snippet = {}) {
  return {
    kind: 'youtube#searchResult',
    id: { kind: 'youtube#video', videoId },
    snippet: {
      channelId, title, channelTitle: channelId === label ? 'Vale Records' : 'Glass Harbour',
      description: '', liveBroadcastContent: 'none', ...snippet,
    },
  };
}

function binding(track, videoId, channelId, format) {
  return { ...track, videoId, channelId, format };
}

const official = hit(music, artist, headline);
const artistLyrics = hit(lyrics, artist, 'Glass Harbour – Low Water [Official Lyric Video]');
const labelLyrics = hit(lyrics, label, 'Glass Harbour - Low Water (Lyric Video)');
const musicProof = binding(studio, music, artist, 'music-video');
const lyricProof = binding(studio, lyrics, artist, 'lyric-video');
const unlabelledConcert = hit(live, artist, headline);
const concertProof = binding(concert, live, artist, 'music-video');
const publishers = [
  { artist: studio.artist, channelId: artist, role: 'artist' },
  ...[studio, remix, collaboration, otherArtist].map(track => ({ artist: track.artist, channelId: label, role: 'label' })),
];

function selectVideoCandidate(track, hits, recordings) {
  return matchVideoCandidates(track, hits, publishers, recordings).autoVideoId;
}

// Decisions declared before implementing the selector. "miss" identifies a
// genuine video intentionally withheld by the policy because evidence is absent.
const cases = [
  {
    name: 'official video ahead of artist lyrics', hits: [artistLyrics, official],
    evidence: [lyricProof, musicProof], expected: music,
  },
  {
    name: 'artist-published lyrics', hits: [artistLyrics], evidence: [lyricProof], expected: lyrics,
  },
  {
    name: 'label lyrics ahead of an unlabelled concert upload', hits: [unlabelledConcert, labelLyrics],
    evidence: [concertProof, binding(studio, lyrics, label, 'lyric-video')], expected: lyrics,
  },
  {
    name: 'requested remix with original also present', track: remix,
    hits: [hit(other, label, 'Mina Vale - Static (Official Video)'), hit(music, label, 'Mina Vale - Static (Night Mix) [Official Video]')],
    evidence: [binding({ ...remix, title: 'Static', recordingId: 'catalog:static:original' }, other, label, 'music-video'),
      binding(remix, music, label, 'music-video')], expected: music,
  },
  {
    name: 'collaboration with encoded artist separator and intact featured credit', track: collaboration,
    hits: [hit(music, label, 'Lía &amp; Sol — Después (feat. Inés) (Official Music Video)')],
    evidence: [binding(collaboration, music, label, 'music-video')], expected: music,
  },
  {
    name: 'only the requested live performance', track: concert,
    hits: [official, hit(live, artist, 'Glass Harbour - Low Water (Live at the Forum) [Official Video]')],
    evidence: [musicProof, concertProof], expected: live,
  },
  {
    name: 'same title by another artist on the same label', hits: [hit(other, label, 'Paper Fires - Low Water (Official Video)')],
    evidence: [binding(otherArtist, other, label, 'music-video')], expected: null,
  },
  {
    name: 'copied channel name and official title', hits: [hit(music, copycat, headline)],
    evidence: [musicProof], expected: null,
  },
  {
    name: 'unlabelled concert with the same artist, title, channel and broadcast status',
    hits: [unlabelledConcert], evidence: [concertProof], expected: null,
  },
  {
    name: 'conflicting live, session or edit qualifier on an otherwise bound video',
    hits: ['Live at Leeds', 'Tiny Desk Concert', 'Acoustic Session', 'Radio Edit', '2024 Remaster'].map(
      version => hit(music, artist, 'Glass Harbour - Low Water (' + version + ') [Official Video]')),
    evidence: [musicProof], expected: null,
  },
  {
    name: 'concert disclosure in the description of a studio-looking result',
    hits: [hit(music, artist, headline, { description: 'Recorded live at Brixton Academy.' })],
    evidence: [musicProof], expected: null,
  },
  {
    name: 'official audio and visualizer only',
    hits: [hit(other, label, 'Glass Harbour - Low Water (Official Audio)'), hit(music, artist, 'Glass Harbour - Low Water (Visualizer)')],
    evidence: [binding(studio, other, label, 'audio'), binding(studio, music, artist, 'visualizer')], expected: null,
  },
  {
    name: 'missing publisher ID in independent evidence', hits: [official],
    evidence: [{ ...musicProof, channelId: '' }], expected: null, miss: music,
  },
  {
    name: 'queued exact recording unresolved', track: { artist: studio.artist, title: studio.title },
    hits: [official], evidence: [musicProof], expected: null, miss: music,
  },
  {
    name: 'trusted channel but soundtrack unresolved', hits: [official],
    evidence: [{ ...musicProof, recordingId: '' }], expected: null, miss: music,
  },
  {
    name: 'same upload attributed to incompatible recordings', hits: [official],
    evidence: [musicProof, binding(concert, music, artist, 'music-video')], expected: null,
  },
  {
    name: 'ongoing and upcoming broadcasts',
    hits: ['live', 'upcoming'].map(value => hit(music, artist, headline, { liveBroadcastContent: value })),
    evidence: [musicProof], expected: null,
  },
  {
    name: 'artist credit contradicts the binding', track: collaboration,
    hits: [hit(music, label, 'Sol — Después (feat. Inés) (Official Music Video)')],
    evidence: [binding(collaboration, music, label, 'music-video')], expected: null,
  },
  {
    name: 'empty search result', hits: [], evidence: [musicProof], expected: null,
  },
];

for (const { name, track = studio, hits, evidence, expected } of cases) {
  test(name, () => {
    for (const candidates of [hits, [...hits].reverse()]) {
      assert.equal(selectVideoCandidate(track, candidates, evidence), expected);
    }
  });
}

test('quality on the declared fixture', t => {
  const counts = { correctPicks: 0, wrongPicks: 0, misses: 0, correctAbstentions: 0 };
  for (const { track = studio, hits, evidence, expected, miss } of cases) {
    const wanted = miss ?? expected;
    const picked = selectVideoCandidate(track, hits, evidence);
    if (picked === null) {
      counts[wanted === null ? 'correctAbstentions' : 'misses']++;
    } else {
      counts[picked === wanted ? 'correctPicks' : 'wrongPicks']++;
    }
  }
  t.diagnostic(JSON.stringify(counts));
  assert.deepEqual(counts, { correctPicks: 6, wrongPicks: 0, misses: 3, correctAbstentions: 10 });
});

test('partially populated results, other resource types, and malformed IDs stay in Plex', () => {
  const badId = 12345678901;
  const candidates = [
    null, {}, { id: { kind: 'youtube#channel', channelId: artist }, snippet: official.snippet },
    hit(badId, artist, headline), hit(music, artist, headline, { description: null }),
  ];
  assert.equal(selectVideoCandidate(studio, candidates, [musicProof, { ...musicProof, videoId: badId }]), null);
  assert.equal(selectVideoCandidate(studio, [official]), null);
  assert.equal(selectVideoCandidate(studio, [official], []), null);
});

// Offline excerpts from the public watch pages, with search.list field names.
// Each watch URL is https://www.youtube.com/watch?v=<videoId>. Ownership was
// checked on the official channel pages (https://www.youtube.com/channel/<id>).
// The label's artist roster is https://www.subpop.com/artists/the_postal_service.
// These track fields describe public releases, independent of any Plex library.
const taylor = 'UCqECaJ8Gagnn7YCbPEzWH6g';
const subPop = 'UCsgEkEWaXKQwrhlLHFbcQFw';
const radiohead = 'UCq19-LqvG35A-30oyAiPiqA';
const publicPublishers = [
  { artist: 'Taylor Swift', channelId: taylor, role: 'artist' },
  { artist: 'The Postal Service', channelId: subPop, role: 'label' },
  { artist: 'Radiohead', channelId: radiohead, role: 'artist' },
];
const publicHits = [
  hit('i50QUXDeC80', taylor, 'Taylor Swift - cardigan (cabin in candlelight version / Visualizer)', { channelTitle: 'Taylor Swift' }),
  hit('zLSUp53y-HQ', taylor, 'Taylor Swift - cardigan (Official Lyric Video)', {
    channelTitle: 'Taylor Swift', description: 'Official lyric video by Taylor Swift performing “cardigan” – off her album ‘folklore.’',
  }),
  hit('K-a8s8OLBSE', taylor, 'Taylor Swift - cardigan', {
    channelTitle: 'Taylor Swift', description: 'Music video by Taylor Swift performing "cardigan" off the folklore album.',
  }),
  hit('0wrsZog8qXg', subPop, 'The Postal Service - Such Great Heights [OFFICIAL VIDEO]', {
    channelTitle: 'Sub Pop', description: '"Such Great Heights" by the Postal Service\nFrom the album \'Give Up\', released February 18th, 2023 on Sub Pop Records.',
  }),
  hit('IvmpTmkpcq0', radiohead, 'Radiohead - Live in Vaison-la-Romaine (May 2001)', { channelTitle: 'Radiohead' }),
  hit('u5CVsCnxyXg', radiohead, 'Radiohead - No Surprises', {
    channelTitle: 'Radiohead', description: '‘No Surprises’ is taken from ‘OK Computer’ out on XL Recordings.',
  }),
];

for (const [artist, title, album, expected, expectedAuto] of [
  ['Taylor Swift', 'cardigan', 'folklore', [['K-a8s8OLBSE', 'music-video'], ['zLSUp53y-HQ', 'lyric-video']], 'K-a8s8OLBSE'],
  ['The Postal Service', 'Such Great Heights', 'Give Up', [['0wrsZog8qXg', 'music-video']], '0wrsZog8qXg'],
  ['Radiohead', 'No Surprises', 'OK Computer', [], null],
]) {
  test('public catalog review table for ' + title, t => {
    for (const hits of [publicHits, [...publicHits].reverse()]) {
      const { candidates, autoVideoId } = matchVideoCandidates({ artist, title, album }, hits, publicPublishers);
      assert.equal(autoVideoId, expectedAuto);
      assert.deepEqual(candidates.map(c => [c.videoId, c.format]), expected);
      for (const candidate of candidates) {
        assert.equal(candidate.status, 'auto-eligible');
        assert.equal(candidate.evidence.kind, 'publisher-release');
        assert.ok(candidate.evidence.statement.includes(album.toLowerCase()));
      }
    }
    t.diagnostic([artist, title, ...expected.map(([id, format]) => id + ' (' + format + ')'), 'autoplay ' + (expectedAuto || 'withheld')].join(' | '));
  });
}

test('review excludes uncertain artist, publisher, and edition before ranking', () => {
  const song = { artist: studio.artist, title: studio.title };
  const review = (track, hits, trust = publishers) => matchVideoCandidates(track, hits, trust).candidates;
  assert.deepEqual(review(song, [official], []), []);
  assert.deepEqual(review(song, [hit(music, copycat, headline)]), []);
  assert.deepEqual(review(song, [official], [{ artist: otherArtist.artist, channelId: artist, role: 'artist' }]), []);
  assert.deepEqual(review(song, [hit(music, label, 'Low Water [Official Video]')]), []);
  assert.deepEqual(review(song, [hit(music, artist, headline, { description: 'From our acoustic session.' })]), []);
  assert.deepEqual(review({ ...song, album: 'Live at the Forum' }, [official]), []);
  assert.deepEqual(review(song, [hit(live, artist, 'Glass Harbour - Low Water (Live at Leeds) [Official Video]')]), []);
  assert.deepEqual(review(song, [hit(music, label, 'Glass Harbour - Low Water [Official Audio]')]), []);
  assert.deepEqual(review(song, [hit(music, artist, 'Low Water', { description: 'Provided to YouTube by Vale Records' })]), []);
  assert.deepEqual(review(song, [hit(lyrics, artist, 'Low Water [Official Lyric Video]')]).map(c => c.videoId), [lyrics]);
});

test('an undisclosed concert can reach review from snippets alone, never autoplay', () => {
  const track = { title: studio.title, artist: studio.artist, album: 'Glass Harbour', duration: 217 };
  const result = matchVideoCandidates(track, [unlabelledConcert], publishers);
  assert.equal(result.autoVideoId, null);
  assert.deepEqual(result.candidates.map(c => [c.videoId, c.status]), [[live, 'review']]);
  assert.deepEqual(matchVideoCandidates(track, [unlabelledConcert], publishers, [concertProof]).candidates, []);
});

test('a conflicting publisher credit in the description excludes the upload', () => {
  for (const description of [
    'Official music video by Paper Fires performing “Low Water”.',
    'Official lyric video by Glass Harbour performing “High Water”.',
  ]) {
    const result = matchVideoCandidates(studio, [hit(music, artist, headline, { description })], publishers, [musicProof]);
    assert.deepEqual(result, { candidates: [], autoVideoId: null });
  }
});

const releaseTrack = { artist: studio.artist, title: studio.title, album: 'Tidal Pools' };
const releaseCredit = 'Official music video by Glass Harbour performing "Low Water" from the album "Tidal Pools".';

test('vetted publisher can identify the original studio version without Plex album or recording ID', () => {
  const track = { title: studio.title, artist: studio.artist };
  const description = 'Official music video by Glass Harbour performing “Low Water” (original studio version).';
  const result = matchVideoCandidates(track, [hit(music, artist, headline, { description })], publishers);
  assert.equal(result.autoVideoId, music);
  assert.equal(result.candidates[0].evidence.kind, 'publisher-studio');
});

test('album promotion, an abbreviated claim, or a different album cannot establish the release version', () => {
  for (const description of [
    'Watch our video! Stream the album "Tidal Pools" now.',
    'Official music video by Glass Harbour performing "Low Water". Buy the Tidal Pools album.',
    'Official music video by Glass Harbour performing "Low Water" from the album "Tidal Pools: Reimagined".',
    'Official music video by Glass Harbour performing "Low Water" from the album "Tidal Po…',
    'Official music video by Glass Harbour performing "Low Water" from the album "Other Album".',
  ]) {
    const result = matchVideoCandidates(releaseTrack, [hit(music, artist, headline, { description })], publishers);
    assert.equal(result.autoVideoId, null, description);
  }
});

test('live or alternate evidence vetoes a publisher release credit', () => {
  for (const conflict of [
    'Recorded live at the Forum.', 'Recorded at the Forum.', 'Filmed at Glastonbury Festival.',
    'The cabin in candlelight version.', 'VIP mix.', 'Radio Edit.', 'From an acoustic session.',
  ]) {
    const description = releaseCredit + ' ' + conflict;
    const result = matchVideoCandidates(releaseTrack, [hit(music, artist, headline, { description })], publishers);
    assert.deepEqual(result, { candidates: [], autoVideoId: null }, conflict);
  }
  for (const suffix of ['(Live at Leeds)', '(Demo)', '(Extended Mix)']) {
    const result = matchVideoCandidates(releaseTrack, [hit(live, artist, headline + ' ' + suffix, { description: releaseCredit })], publishers);
    assert.equal(result.autoVideoId, null, suffix);
  }
  const liveAlbum = { ...releaseTrack, album: 'Live at the Forum' };
  assert.equal(matchVideoCandidates(liveAlbum, [hit(music, artist, headline, { description: releaseCredit })], publishers).autoVideoId, null);
});

test('studio music-video edit wins over an ambiguous title and a live alternative', () => {
  const bare = hit(other, artist, headline);
  const performance = hit(live, artist, headline, { description: releaseCredit + ' Recorded at the Forum for a concert film.' });
  for (const title of [
    'Glass Harbour - Low Water (Studio Video Edit) [Official Video]',
    'Glass Harbour - Low Water [Official Video] (Video Edit)',
  ]) {
    const edit = hit(music, artist, title, { description: releaseCredit });
    const result = matchVideoCandidates(releaseTrack, [bare, performance, edit], publishers);
    assert.equal(result.autoVideoId, music);
    assert.deepEqual(result.candidates.map(c => [c.videoId, c.status, c.evidence.kind]), [
      [other, 'review', 'publisher-only'], [music, 'auto-eligible', 'publisher-release'],
    ]);
  }
});

// Artist-nominated spot check. These are independently verified public uploads,
// not rows read from a Plex library. Retain the relevant watch-page excerpts.
const sophie = 'UCuhJPILnb8Ic87tVrzaZ1Eg';
const ppcocaine = 'UCQQrs40oDr157oma0O6Dl9g';
const spotPublishers = [
  { artist: 'Sophie Hunter', channelId: sophie, role: 'artist' },
  { artist: 'ppcocaine', channelId: ppcocaine, role: 'artist' },
];
const spotHits = [
  hit('X89DMLTEzCs', sophie, 'Sophie Hunter - Cha Cha (Official Music Video)', {
    channelTitle: 'Sophie Hunter', description: 'WAIL! is out now on all platforms\nmixed + mastered by kyle williams',
  }),
  hit('j41Swu7Py0k', ppcocaine, 'ppcocaine ft Ashwin Gane - Like Me Remix (Official Music Video)', {
    channelTitle: 'ppcocaine inc', description: 'The remix of “Like Me” featuring ppcocaine and Ashwin Gane is here!',
  }),
  hit('lLep6P6HaPI', ppcocaine, 'ppcocaine - Like Me (Official Music Video)', {
    channelTitle: 'ppcocaine inc', description: 'listen & download Like Me by ppcocaine',
  }),
  hit('Ttzijna8mgQ', ppcocaine, 'ppcocaine  “DDLG” (Official Music Video) Dir. By @ppcocaine & @shotbylate', {
    channelTitle: 'ppcocaine inc', description: 'Watch The Official Music Video For "DDLG" Performed By ppcocaine',
  }),
];

for (const [artist, title, album, expectedReview] of [
  ['Sophie Hunter', 'Cha Cha', 'WAIL!', ['X89DMLTEzCs']],
  ['ppcocaine', 'Like Me', 'Like Me', ['lLep6P6HaPI']],
  ['ppcocaine', 'DDLG', 'DDLG', []],
]) {
  test('artist spot check for ' + title, t => {
    const { candidates, autoVideoId } = matchVideoCandidates({ artist, title, album }, spotHits, spotPublishers);
    assert.equal(autoVideoId, null);
    assert.deepEqual(candidates.map(c => c.videoId), expectedReview);
    assert.ok(candidates.every(c => c.evidence.kind === 'publisher-only'));
    t.diagnostic([artist, title, 'review ' + (expectedReview.join(', ') || 'none'), 'autoplay withheld'].join(' | '));
  });
}
