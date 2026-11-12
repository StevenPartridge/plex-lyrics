# Bundled album DJ catalogue contract

Album research lives beside this file. The shipping text and album order live in
`songCatalogues` in [`pip-dj-content.js`](../../pip-dj-content.js). The Presidents
entry, `pusa-1995`, is the complete integration example. Adding a second album
requires another data object in that array, plus its research and coverage test.
The generic DJ link editor edits only `entries` and `timeEndings`; it preserves
the album data and rotation code.

## Album data

```js
{
  id: 'artist-album-year',
  artists: ['Exact artist name', 'An explicit artist alias'],
  songs: [
    {
      title: 'First Song',
      aliases: ['An explicit title alias'],
      texts: ['First finished spoken bit.', 'Second finished spoken bit.'],
    },
    // Remaining songs, in the album's original order.
  ],
}
```

This example illustrates fields; its placeholder texts are too short to ship.
Use a stable, unique lowercase ID, at least one artist name and song, and two or
three distinct plain-text bits per song. Full-song bits must be 15–35 words;
short interludes may use 8–22 words. Name those exceptions in the album's coverage
test. Every bit must be fewer than 500 JavaScript string characters.
Supply `aliases: []` when none are needed.
The existing mapping freezes the objects and their arrays.

Artist and title matching uses Unicode NFKC, collapsed whitespace, trimming, and
lowercase. Titles additionally ignore straight and curly apostrophes. Other
spelling changes require explicit aliases. Do not strip live/demo/remix suffixes
or match a title without its artist. Aliases must identify the same song, and
the same normalized artist/title pair cannot belong to two different entries.
The general data test rejects ambiguous keys.

The DJ playback snapshot exposes title and artist, so those identify the song;
the containing album controls authored order and the warming prediction. An
album tag is not required. If another album includes the same song, keep one
canonical artist/title entry instead of silently overwriting its index key.

Sources, editorial labels, and research notes stay in the album document. Runtime
`texts` contain only speech: no citations, Markdown, stage directions, or source
URLs. Keep the runtime copy equal to the document's `text` fences and add an
album-specific parity test like the Presidents test. Find the album by `id` in
tests so array order and the number of albums can change.

## Rotation and readiness

`createSongDeck(random)` owns independent per-song state for one PiP session:

- `has(song)` checks whether the artist/title pair is curated.
- `get(song, accept = () => true)` returns `{ text, commit }`, or `null` when no
  matching unheard alternative passes `accept`. A reservation remains stable
  while accepted. If it is cold, another ready unheard variant may replace it.
- Call `commit()` only on a valid speech-start callback. Warming, cancellation,
  or a skipped transition must not consume a bit. A replaced or already committed
  plan cannot consume a newer reservation.
- All alternatives are heard before refill, with no immediate repeat across
  refills. If only the last-heard bit is ready, skip that transition. Preview
  owns a separate deck; closing PiP resets both decks.

The runtime priority is saved song text, saved artist text, matching curated
bits, then generic links for an unmatched song. A matched song with no eligible
ready bit skips instead of substituting a generic link. No curated content is
written into the user's saved-text library.

At the automatic boundary, `get` filters exact composed text/voice pairs using
the synchronous decoded-audio lookup. Time-check prefixes are part of that exact
text. No worker call or asynchronous preparation runs between detection and
playback. The existing 100 ms detection limit and final playable/identity checks
still apply before music may pause.

## Background warming

`deck.preloadTexts(song)` reserves one bit for each of the next two songs in the
**authored** album order, then one for the current song. Predictions wrap at
the end. Two-song lookahead lets a preceding long track prepare both a short
interlude and the song after it.
This predicts ordinary album playback from bundled data; it does not inspect a
Plex queue or guarantee an unexpected shuffle jump will have ready audio.
Playback always rematches the actual incoming artist/title pair.

These three predictions come first in the inference batch, before generic
speech. They replace outgoing-song warmups for a matched album. Two generic
links, up to two recent custom entries, and one relevant clock-prefixed predicted
bit can share the batch, for at most eight texts. Unmatched songs retain three
generic warmups and up to two outgoing-song links. Existing byte/clip cache limits,
voice reservation, cancellation, and foreground-preview priority remain in
force. `preloadTexts` reserves choices without consuming them. Do not warm every
variant of every album: that would evict useful clips from the eight-clip PiP
cache. Content and speech assets ship locally.

## Verification and shared-checkout handoff

After adding data, run the content and DJ tests, then `npm run verify`. Include
exact album order and document parity, alias specificity, rotation, ready-only
selection, custom overrides, bounded preloading, and late/canceled speech in the
relevant regression coverage. Inspect and preserve other chats' files before
staging; stage only the intended album data, research, and tests.

The Presidents/shared-mechanism integration was verified with development
packages at manifest version 2.20. The final combined album release belongs to
the integrating chat: inspect the manifest at that time, choose a higher
version, add the changelog entry, and follow the
[release checklist](../release-checklist.md). Only ZIPs from a successful
`npm run release -- <new-version>` run are publishable. Do not treat earlier
development ZIPs as the combined release.
