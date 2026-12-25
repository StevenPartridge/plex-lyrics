# Changelog

## 2.29 · 2026-12-25

- Show Up next from the local queue Plex has already loaded, without opening its queue panel.
- Pair songs with your own YouTube links in a local video library. Save a link for later, play it now or choose an album-specific version. Videos are off by default. PiP remembers your choice across sessions and Plex accounts in this browser profile. Firefox and Zen also require optional website content permission.
- Export a blank template for the current song and up to three loaded successors. Import JSON, CSV or spreadsheet rows, preview conflicts, undo the latest import and download a backup or a list of missing videos.
- Remove automated catalog searches, automatic skipping and new history recording. Export or delete previous video checks, or import reviewed suggestions from an older export. Existing checks expire after 30 days on PiP open or history access, with a maximum of 500.
- Start **Play now** near the same percentage of the video when both durations are available. Use **Return to Plex** to resume the recording where it paused.
- Wait for Plex to finish starting the selected song before pausing it. Allow extra time for slow video starts. Keep unlinked songs, uncertain selections and unsupported outputs in Plex.
- Group display and video settings, enlarge half-star targets on touchscreens, improve narrow lyric readability and support arrow keys for ratings and timed lyrics.
- Reduce redundant refresh work and add rendered browser, storage, network and packaging checks.
- Shelve DJ intros and remove the bundled speech engine and voices. The complete 2.28 experiment is preserved on `codex/dj-experiment` at `27cc0fd`.

## 2.28 · 2026-11-23

- Prepare natural outgoing-to-incoming DJ links from Plex's already-loaded local playback queue, without opening/flashing the queue, moving focus, requesting data, or broadening permissions. Validate playback against actual incoming metadata after skips, shuffle, reorder and stale predictions.
- Prefer complete two-song links over incoming-only and outgoing fallback lines. Add concise bridges to saved scripts and researched stories without repeating names already spoken; keep same-artist handovers natural and retain all 84 song bits, listening modes, optional clock checks, previews and Skip intro.
- Keep music playing during preparation and require decoded ready audio at the song boundary. Bound each preparation batch to twelve texts while reserving the queued link, four album successors, clock speech and recent saved scripts; retain existing memory limits, cancellation, voice reservations and actual-start-only commits.

## 2.27 · 2026-11-22

- Start built-in DJ preparation immediately while music keeps playing. Buffer one bit for each of the next four songs in a bundled album's authored order; for other songs, prepare three outgoing links and two reusable generic transitions without reading Plex's queue.
- Treat the final 30 playback seconds as one refill opportunity, allowing slow background work to finish instead of canceling it. Continue preparing remaining clips after an individual failure, retaining cancellation and foreground-preview priority.
- Expand the bounded PiP decoded cache to twelve clips/16 MiB so a full prediction batch fits by clip count. Preserve ready-at-start-or-skip playback, rotations, saved-script priority, voice choices, and both albums' 84 bits.

## 2.26 · 2026-11-12

- Extend loopback DJ Script Studio to edit both researched album catalogues and author new albums with canonical identities, explicit aliases, ordered tracks, two or three distinct spoken bits, short interlude limits, and separate research notes. Preserve all 84 existing bits, generic links/time endings, browser drafts, Undo, versioned JSON roundtrips, atomic saves and full-source revision conflicts.
- Audition an album in track/variant order, or hear one variant per track, using installed local voices and production text rendering. Show the current album, track, variant and exact spoken text; Stop and lifecycle/edit cancellation reject stale callbacks without controlling Plex or saving drafts.
- Add optional spoken artist/title forms through explicit name placeholders. Keep canonical Plex names/aliases as lookup keys, preserve literal prose and saved user scripts, and use the same rendered text for previews, bounded authored lookahead and ready-at-boundary audio. Retain the earlier outgoing rotation, listening modes/time switch, captured-target Hear draft and automatic-only Skip intro controls.

## 2.25 · 2026-11-12

- Add accessible Skip intro during automatic DJ speech, including system startup. Cancel only that intro and immediately release its unchanged owned pause; user transport/pause/seek and changed media/source/song retain control. Keep DJ opt-in, listening frequency, heard rotations and preview Stop independent; reject repeated/stale callbacks across completion, errors and replacement runs.
- Put listening frequency and voice first in the existing DJ controls, with script editing behind a compact Intro scripts disclosure. Closing the level cancels draft playback and stale generation while retaining its unsaved text and captured target. Support Enter/Space, staged Escape dismissal, and safe focus after intro/editor exits, preserving PiP layout and menu sizing.

## 2.24 · 2026-11-12

- Add accessible Hear draft / Stop controls to the song and artist editor. Audition exact unsaved text with the selected built-in or local system voice, even with DJ off and music playing or paused; save only on explicit Save, retaining the editor's captured song/artist target across metadata changes.
- Share preview ownership, cancellation and deadlines without drawing catalogue text, adding time checks, or advancing automatic script/voice turns. Cancel on edits, editor lifecycle actions, voice changes, transport/seek, disabling DJ and PiP close, rejecting stale generation and callbacks. Preserve independent Preview intro and Test voice purposes and the existing frequency/time controls.
- Match all preview speech to current Plex media volume, clamped to 0–100% and checked again after generation. Use 60% when no meaningful volume snapshot is available; muted or zero-volume playback skips speech with clear feedback, and muting cancels an active preview. Preserve music's play/pause state throughout.

## 2.23 · 2026-11-12

- Add DJ listening frequency: Every eligible song, Every few songs, or Only songs or artists with intros. Every few songs skips two song changes after an automatic intro actually starts; cold, blocked, failed, late, or canceled clips leave the next boundary eligible without consuming script or voice turns.
- Include saved song scripts, saved artist scripts, and both researched song catalogues in authored-only mode, retaining that priority and excluding generic continuity/outgoing links. Keep explicit previews independent of automatic frequency.
- Add a separate saved hour/half-hour announcement switch. Preserve the existing window, 50% decision, persisted no-reroll guard, and claim only on valid speech start. Disabled time checks and frequency skips leave future chances available.
- Synchronize DJ preferences between Plex tabs and migrate to Every eligible song and time checks on without changing DJ opt-in. Preserve boundary-only ready audio, authored lookahead, local cache limits, and the existing PiP surfaces.

## 2.22 · 2026-11-12

- Rotate the two outgoing-song preload slots across all twelve announcement templates, using actual outgoing metadata and favoring templates not yet heard in this PiP session.
- Share template history with ready-at-boundary selection and count only valid speech starts. Cold, blocked, failed, late, or canceled speech preserves unheard choices; avoid immediate repeats whenever another eligible ready template exists.
- Preserve authored album rotation and lookahead, saved-script priority, bounded local caches, and boundary-only playback. Verify full template cycles, partial readiness, cancellation, voice/context changes, precedence, and unchanged rendered PiP layouts.

## 2.21 · 2026-11-11

- Bundle 84 researched DJ bits for all 29 standard-album tracks on the Presidents of the United States of America's 1995 debut and Modest Mouse's Good News for People Who Love Bad News, including shorter links for its interludes. Keep source notes outside the packaged catalogue.
- Shuffle alternatives independently for each song, preserve saved song and artist overrides, and count a bit only when speech starts. Choose another ready unheard alternative when a reservation is cold, with no immediate repeat across refills.
- Prioritize preparation for the next two tracks in the authored album sequence so a long song can cover an interlude and its successor. Retain bounded local caches, selected voices, and boundary-only playback without Plex queue inspection or late interruptions.

## 2.20 · 2026-11-11

- Start automatic built-in intros only from audio already decoded at the song boundary. Skip cold or late intros instead of interrupting a song after it has begun.
- Warm three generic transitions, then prepare outgoing-song links in the final 30 seconds while music continues. Transfer preloaded audio into the PiP cache so it can play immediately even while the speech worker is busy.
- Reserve random built-in voices before preparation; preserve playback ownership, preview cancellation, saved-script priority, and clock checks with focused timing and cache regressions.

## 2.19 · 2026-11-11

- Stop repeated tooltip assignments from dismissing the native DJ voice menu in Firefox/Zen. Verify voice selection through live Plex refreshes and cover unchanged tooltip updates with a regression test.

## 2.18 · 2026-11-11

- Avoid resetting a pending DJ voice choice to the saved value during periodic status refreshes. Continue synchronizing saved preferences, failed saves, and changes to the available voice list.

## 2.17 · 2026-11-11

- Bundle offline Kokoro speech with Heart and Puck, plus Bella, Emma, and Michael; keep optional system voices and existing saved choices.
- Preload the model and reusable speech, cache exact text/voice audio in bounded memory, and keep music playing until a complete intro is ready. Cancel stale generation and skip late intros without acquiring a pause.
- Add DJ Script Studio for browsing, adding, editing, and deleting built-in links and time checks, with context previews, local voice auditions, draft undo, JSON import/export, and conflict-safe catalogue saves.
- Replace the joke/riddle experiment with 42 short DJ links that identify the incoming song, previous song, both, or simply keep the music moving. References use observed playback metadata, with alternatives for two songs by the same artist.
- Give the first spoken automatic intro within three minutes of each local hour or half-hour one 50% chance of a time/daypart check. Remember either outcome across PiP sessions; blocked speech and previews do not use up the chance.
- Make Preview audition random DJ links from its own pool without changing playback, including while DJ intros are off.
- Add opt-in DJ intros using editable local song/artist text with bundled or optional system voices, active only while PiP is open. No cloud TTS or queue access.
- Add a saved local DJ voice picker with bundled and installed browser/system choices; missing system voices visibly fall back to Auto.
- Add a fixed Test voice/Stop sample button for voice comparisons, alongside the separate random intro preview.
- Add a persistent Random local voice option that changes DJ voices per song, prefers your browser's language, and avoids consecutive voice repeats when possible.
- Prefer narration voices and labelled Enhanced/Premium variants in system Auto and Random; group character voices separately and expose speech failures without silently retrying another voice.
- Check immediately on media events and more frequently near predicted track endings; cancel system speech that misses its 250 ms startup deadline.
- Preserve playback ownership across manual controls, late speech, track changes, and PiP teardown.

## 2.16 · 2026-09-19

- Adapt the controller to full, slim, and tiny windows, with play/pause and next in the smallest layout and content support down to 96 × 96 pixels.
- Add persistent Auto, Minimal, and Hide controls options in a display menu that remains available at every size.
- Scale lyric text and spacing to typical line width while preserving active-line tracking and manual text-size adjustment.
- Remember small expanded sizes across controller-only mode and reopening.
- Add a release command that requires a higher version and matching release notes before verifying both browser packages.

## 2.15 · 2026-09-04

- Yield Plex's lyrics panel to the listener while browsing, then resume on tab departure or PiP focus. Keep media controls updating throughout.
- Refine the controller's typography, playback emphasis, lyric contrast, empty states, and full-width progress hit target.
- Prevent relevant-mutation starvation, duplicate PiP requests, late opens after close, delayed work after stop, and keyboard activation resetting playback.
- Add deterministic foreground, scheduling, lifecycle, and late-lyrics regressions, an uncached local preview, and a Node 22/24 CI workflow.

## 2.14 — 2026-08-10

- Refactored the 2.13 implementation into deep Plex Adapter, PiP View, lifecycle/controller, and pure core Modules without changing the user experience.
- Added durable regression coverage for mutation starvation, transformed rating geometry, exact half-stars, song reset-to-top, active timed lyrics, preferences, sizing, and PiP teardown.
- Added pinned developer tooling and one deterministic `npm run verify` workflow for both Firefox/Zen and Chrome packages.
- Added architecture, domain, contributor, release, and future-agent documentation.

There are no new permissions, analytics, external lyric sources, queue features, or data transmissions in 2.14.
