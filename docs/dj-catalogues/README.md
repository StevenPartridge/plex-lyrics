# Bundled album DJ catalogue contract

Album research lives beside this file. The shipping text and album order live in
`songCatalogues` in [`pip-dj-content.js`](../../pip-dj-content.js). The Presidents
entry, `pusa-1995`, is the complete integration example.
DJ Script Studio (`npm run dj:edit`) loads both existing albums and can add, edit,
reorder, or delete albums and tracks. New researched content still needs its
evidence and a coverage test; Studio does not fetch facts or add albums itself.

## Album data

```js
{
  id: 'artist-album-year',
  title: 'Canonical album title',
  // artists[0] is canonical; later entries are exact artist aliases.
  artists: ['Exact artist name', 'An explicit artist alias'],
  spokenArtist: 'Optional pronunciation for explicit artist placeholders',
  notes: 'Optional editorial/source notes; never sent to speech.',
  songs: [
    {
      title: 'First Song',
      aliases: ['An explicit title alias'],
      spokenTitle: 'Optional spoken name',
      interlude: false, // true enables the shorter word range
      texts: ['First finished spoken bit.', 'Second finished spoken bit.'],
    },
    // Remaining songs, in the album's original order.
  ],
}
```

This example illustrates fields; its placeholder texts are too short to ship.
Use a stable, unique lowercase ID, at least one artist name and song, and two or
three distinct plain-text bits per song. Full-song bits must be 15–35 words;
short interludes marked `interlude: true` may use 8–22 words. The three existing
Good News interludes now carry this flag; their original texts are unchanged.
Both source and rendered bits must be fewer than 500 UTF-16 code units. Word
limits apply to the actual rendered speech. Two or three rendered bits must be
distinct. Album/track names and aliases are nonempty strings up to 200 characters;
IDs are unique lowercase letters/numbers/hyphens, starting with a letter, at most
80 characters. Studio allows up to 100 albums, 100 tracks per album and 30 artist
names/title aliases per track, within the existing 1 MiB request limit.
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

Full research and source evidence belong in the album document. Studio also
round-trips an optional album `notes` field (up to 16,000 characters) in drafts,
exports and catalogue saves. It is editorial data only: neither rendering,
lookahead nor synthesis consumes it. Existing album evidence remains in these
documents, outside the package. Runtime `texts` contain only speech: no citations,
Markdown, stage directions, or source URLs.
Keep the runtime copy equal to the document's `text` fences and add an
album-specific parity test like the Presidents test. Find the album by `id` in
tests so array order and the number of albums can change.

## Spoken forms and migration

`renderSongText(album, song, text)` is the production renderer and Studio preview
renderer. In an album bit, only explicit `{title}` and `{artist}` placeholders
resolve to `spokenTitle || title` and `spokenArtist || artists[0]`. Ordinary title
words in prose are never replaced. For example, `{title} has a body of its own`
may pronounce the title differently while leaving the ordinary word “body” alone.
Authors must deliberately replace a name mention with a placeholder to opt it in.
The editor displays and auditions the exact rendered sentence below each bit.

Generic incoming/previous/handover placeholders use the same optional forms when
the original title/artist metadata exactly matches a catalogue entry, including
its aliases. Same-artist eligibility still compares original metadata. Unknown
songs keep their original metadata. Ready-audio filtering, lookahead, clock
composition and synthesis all receive the rendered string; cache keys remain the
exact final text/voice pair. Canonical Plex metadata, normalized lookup keys and
saved song/artist priority do not change. A spoken form never becomes a matching
alias automatically. Saved user scripts (`plexLyricsPipDjText`, version 1) stay
verbatim, including literal braces, and require no migration.

All existing 84 bits remain literal and unchanged. Their albums gain canonical
album `title` fields and the three explicit interlude flags. Missing spoken
forms preserve existing speech. No automatic rewrite of researched copy occurs.

## Studio draft and save contract

The loopback API reads `{ entries, timeEndings, songCatalogues, revision, token }`.
The revision is a SHA-256 of the entire source, including runtime logic. PUT
requires that revision, the per-process token, the exact loopback Host and Origin,
and JSON. Server-side validation rejects album IDs/identities, overlapping
artist/title aliases across different tracks/albums, invalid text and unknown
album/track fields before any write. It checks the final revision and atomically
renames one replacement source file, with no await between those operations.
Two concurrent saves from the same revision cannot both succeed.

Only changed data blocks are rewritten; untouched generic/time blocks and all
runtime code remain byte-identical. No-op saves preserve the whole source.
Strings, ordering, aliases, optional forms and notes survive JSON/source
roundtrips, including quotes, Unicode, newlines and literal dollar sequences.
Studio exports `{ version: 2, entries, timeEndings, songCatalogues }`. Unversioned
legacy link/time imports and existing `plex-lyrics-dj-studio-draft-v1` browser
drafts keep the currently loaded albums when the album field is absent; an
explicit empty album array deletes them. An older restored revision remains
older, so it cannot overwrite disk edits. Import replaces the working draft only
after its dialog, and Undo restores the preceding draft. Deleting albums, tracks
or variants and reordering tracks also support Undo. Edits remain browser-local
until explicit Save; failed validation or revision conflicts retain the draft.
Export is the recovery path for a conflict. For ZIP installations, run
`npm run build`, load/reload the updated browser package, then reload Plex.
Reloading an old ZIP does not pick up checkout edits. Direct source-loaded
development installs can reload their extension and Plex. No editor data touches
Plex-origin user scripts.

## Sequential local audition

Studio uses its existing installed-local-voice workflow, excluding remote
voices. **Audition album** captures a snapshot of every track in authored order,
playing either all variants per track or the first variant of each track. The
status names the album, canonical track, variant and sequence position, and shows
the exact spoken text. **Hear bit** uses the same runner. Neither action saves a
draft, advances runtime rotations, changes opt-in nor controls Plex playback.
There is no cloud speech or runtime service.

Stop, editing, selection/workspace/voice changes, import, save/discard, tab hiding
and pagehide cancel the owned run. Per-utterance/run identity guards reject old
start/end/error callbacks, including after replacement or between-track Stop.
Startup has a five-second deadline; each started bit has a 45-second watchdog.
Failure stops the sequence rather than advancing past unheard bits. An occupied
speech engine is reported without canceling unrelated speech. The loopback tool
cannot use the extension's origin-private packaged Kokoro frame; runtime Heart/
Puck remain available in PiP. Studio's local system audition uses the same final
rendered text but pronunciation/timing can differ by selected voice.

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

`deck.preloadTexts(song)` reserves one bit for each of the next four songs in the
**authored** album order, then one for the current song. Predictions wrap at
the end. Preparation starts immediately, letting a preceding long track prepare
several short successors. This predicts ordinary album playback from bundled
data; it does not inspect a Plex queue or guarantee an unexpected shuffle jump
will have ready audio. Playback always rematches the actual incoming artist/title.

These five raw predictions follow any known queued transition in the inference batch. They replace outgoing-song warmups for a matched album and remain useful after skips. The DJ separately reads the narrow local queue seam documented in [the source evidence](../dj-queue-source.md), never through the content deck. Queue preparation uses saved song > saved artist > bundled story priority and composes a bridge without duplicate names. The batch reserves the queued link, five raw album bits (or three outgoing fallbacks), one relevant clock transition, two recent custom scripts and two generics before filling spare slots with composed authored handovers. Album batches use one queued variant; other batches can use three. At most twelve distinct texts are submitted, with room for every mandatory category in the worst case. The final 30 playback
seconds offer one refill, allowing ongoing work to finish first. Background
preparation continues past an individual failed clip; cancellation still stops
remaining work. Voice reservation and foreground-preview priority remain in force.
`preloadTexts` reserves choices without consuming them. Do not warm every variant
of every album: that would evict useful clips from the twelve-clip/16 MiB PiP
cache. The worker cache remains bounded to 32 clips/24 MiB. Content and speech
assets ship locally.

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
