# Architecture

Plex Lyrics PiP is a Manifest V3 extension made of ordered classic scripts. It has no popup, framework, runtime bundler or analytics. Firefox uses an event-driven background script solely for optional permission checks and requests. Chrome has no background script.

## Runtime order

`manifest.json` loads the following scripts into the Plex Host Page's main world:

1. `lyrics-status.js` classifies Plex lyric empty/error states.
2. `pip-core.js` provides stable pure calculations.
3. `plex-adapter.js` creates the concrete Plex page Adapter.
4. `pip-view.js` creates the PiP View Module.
5. `pip-video.js` provides the inline YouTube player, transport controls, and playback clock. While one video plays, an inert second player can cue the next match with autoplay off. Only the active player controls the lyrics surface and reports playback. If sound setup or an autoplay block requires a gesture, the session keeps reusing that iframe.
6. `plex-queue.js` reads the current occurrence and up to three already-loaded successors in shuffle order.
7. `video-catalog.js` tries up to three TheAudioDB track searches. When a guest credit moves to the title, an alternate release must match the primary artist, title and MusicBrainz recording ID. If no usable link remains, the catalog checks Wikidata and YouTube metadata. All requests share the same six-second deadline and cancellation signal.
8. `video-history.js` records completed lookups only with separate session consent. The original match object identifies the inserted row for subsequent playback updates, including on cache hits. Playback outcomes leave catalog totals intact. IndexedDB version 2 adds a timestamp index to existing checks. On opening PiP and on history access, maintenance removes checks aged 30 days or more and retains at most 500. A new profile gets no database from maintenance. Review, filtered export and confirmed deletion work independently of matching.
9. `queued-video-session.js` can prepare the immediate successor. Once Plex selects a matched queue occurrence, it pauses the local media element and starts the video. Video completion advances Plex once, and the new selection can start another video. With skipping enabled, the session searches through consecutive misses up to three loaded songs ahead and holds the selected recording during a pending lookup. Each skip requires a fresh selection and a held local recording. Tracking skipped occurrences until video playback stops a repeat-all queue from looping through misses.
10. `pip-controller.js` creates the lifecycle/controller Module.
11. `pip-page.js` enforces the one-load guard and starts the controller.

The globals are deliberately small and explicit. There is no generated runtime artifact to audit.

`video-match.js` is an offline experiment with fictional and public catalog fixtures. It is excluded from both browser packages. Runtime matching uses `video-catalog.js`.

The queue session gives each prepared occurrence its own cue object. The player can promote a pending or ready cue only when it receives that same object. A changed prediction discards the standby player. A failed preparation leaves the regular cue path available. Only the visible player receives a play command after Plex selects the song and the session holds its recording.

After a Next click, the session waits up to two seconds for Plex to take over. If Plex ignores the click, the session releases the unchanged recording it still holds. A user transport action, a changed selection or a different output cancels that recovery. A completed video leaves its recording paused at the confirmed end of a fully loaded, non-repeating queue. An unreadable successor alone cannot establish the end.

An autoplay block waits for the listener. A retry through PiP or an identified buffering or playing message from the embed starts a new startup deadline. Once playback starts, the video clock must advance within 12 seconds even if buffering and playback states alternate. Deliberate pauses suspend this deadline.

## Modules and Interfaces

### Pure core Module

`PlexLyricsPipCore` exposes preference normalization, clamping, time formatting, lyric hashes/signatures, the 0.5-second seek lead, and now-playing identity comparison. Its Interface has no DOM dependency and is the test surface for stable domain calculations.

### Plex page Adapter

`PlexLyricsPipPlexAdapter.create(hostWindow, options)` hides brittle Plex knowledge behind one concrete Interface:

- launcher and lyrics-panel discovery;
- playback, metadata, artwork, volume, and rating snapshots;
- synthetic Plex transport, seek, mute, volume, and rating interactions;
- Lyrics Snapshot construction, React timestamp discovery, stale-click validation, and lyric seeking;
- `createLyricsSnapshot({ browsing })` reports browsing when the Lyrics Surface is closed, without reading hidden stale rows;
- relevant mutation observation.

The adapter scopes controls to the Plex player. Progress, seeking and video handoff share the same media selection and require a single audio or video element inside the identified player. Rating geometry comes from the Visible Rating Surface. The adapter can reacquire a replaced slider during a gesture while the same track, output and PiP session are current.

Timed lyrics require React line text that agrees with the visible rows. A local revision binds lyric clicks and keyboard actions to the recording, text and timestamps that were rendered. A track change invalidates the previous sheet until Plex supplies new text or distinct timing. Missing Media Session metadata disables seeking while preserving active-line display.

### PiP View Module

`PlexLyricsPipView.create(pipWindow, source, handlers, preferences)` owns the PiP document, CSS, accessibility, event wiring, presentation state, rating picker, line reconciliation, compact-height measurement, and smooth lyric scrolling. Its Interface is `mount`, `render`, `applyPreferences`, `closeRatingPicker`, `setNextTrack`, `setQueuedVideoState`, `setVideoHistory`, `measureCompactControllerHeight`, `resize`, `syncVolumeRangeLength`, and `teardown`. `resize` updates the responsive layout, lyric sizing, volume geometry, and active-line position together.

The known-good CSS remains inside this Implementation so visual behavior and DOM behavior have strong locality. A separate stylesheet Module would be shallow and would add packaging concerns.

### Lifecycle/controller Module

`PlexLyricsPipController.create(hostWindow)` owns preferences, expanded-size migration, open/focus/close/pagehide behavior, resize scheduling, the 500 ms periodic refresh, debounced relevant-mutation updates, foreground interaction policy, pending-open cancellation, and coordination between the Adapter and View. Its public Interface is `start`, `open`, `close`, and `stop`.

`pip-page.js` is intentionally a thin bootstrap. The deletion test justifies it only as the one-load guard and composition root; it contains no domain behavior.

## Scheduling invariants

- The global observer watches only `class`, `aria-pressed`, `aria-selected`, and `data-selected` plus subtree changes.
- It does not watch `aria-valuenow`; Plex mutates playback position continuously and those changes previously starved lyric renders by repeatedly resetting the debounce timer.
- A separate 500 ms interval directly refreshes playback, metadata, volume, rating, and lyrics. It bypasses the resettable mutation debounce, including during continuous relevant mutations.
- Focus or trusted pointer, keyboard, or wheel input in the Plex Host Page yields lyrics-panel control until host blur, document hiding, or PiP focus. There is no idle timeout. Synthetic Plex gestures cannot enter browsing state.
- Browsing affects only automatic panel opening. The View still renders media state every refresh; visible Plex lyrics continue to update.
- Concurrent open calls request one PiP window. Close and stop invalidate pending opens; a late window is closed before mounting a View. Session listeners are removed on teardown.
- The initial Launcher action requests the browser window before changing Plex's panel. A rejected request leaves the panel alone.
- The View updates controller state before returning early for an unchanged lyric signature.
- A changed now-playing identity cancels pending and animated lyric scrolling, cancels any unfinished rating gesture, closes the picker and resets lyrics to the top. Missing metadata does not replace the last confirmed identity.

## Data and permission scope

The [Firefox consent decision](adr/0007-optional-video-consent-and-history.md) describes the three Firefox-only scripts. On Firefox, the shared controller checks the current optional website content grant before each video opt-in. The isolated bridge reads a boolean from the extension background and forwards revocation. Only a toolbar action can request a grant. The Chrome projection omits the permission scripts, background and Gecko fields.

TheAudioDB has a page-local rolling budget of 30 requests per minute across track, retry and artist lookups. Provider cooldowns survive toggling videos, but contain no song information. A limit leaves playback with Plex. Rate limiting does not grant publication rights. See [provider release checks](marketplace.md#release-checks).

Disabling skipping immediately cancels searches and preparation beyond the immediate successor, even while Plex reloads its queue. Reordering cancels lookups beyond the first match or unresolved candidate. Unsearchable metadata, ambiguous recordings and unverified guest credits cannot authorize a skip. The player checks the current upload's own title and live flag for conflicting performance details using existing iframe messages. A mismatch returns control to Plex and records a playback failure separately from the catalog result.

The video catalog uses one request helper with fixed endpoints. TheAudioDB receives artist and title for track searches or artist alone to recover an absent artist ID. Wikidata receives only the validated MusicBrainz artist ID in a fixed query for the performer’s English song labels and YouTube IDs. The catalog caches the artist results for the session and compares titles locally. It checks up to three distinct candidates through YouTube oEmbed, requiring a matching title and uploader name. A matching music video takes priority over a lyric video. Each service backs off independently after rate limiting. Aborts and service errors leave the lookup unresolved so the queue cannot skip the song on that basis.

The extension reads playback and lyrics from the Plex Host Page and operates Plex's existing controls. It stores the expanded PiP size, lyric font size, lyric visibility, and media-control mode in Plex Web origin local storage. While PiP is open, Up next reads the local playback queue already in Plex’s memory. All catalog requests require the session opt-in and omit credentials and referrer. Queue occurrence IDs stay in the page. The session discards stale search results when the queue changes or PiP closes. Preparing a matched video loads a privacy-enhanced YouTube embed with the video ID and browser origin. Player messages must come from the expected iframe and YouTube origin. The session can mute the player output for up to 650 ms at a known boundary while Plex publishes its selection. Confirmed playback pauses the native track and releases the mute. Cancellation and timeout also release it. The video occupies the lyrics grid cell and supplies playback state to the existing controls.

The source manifest matches only `https://app.plex.tv/*`. Packaging removes Firefox-only fields for Chrome and removes Chrome-only fields for Firefox; it does not broaden the host scope.

## Verification

`npm run verify` checks source syntax, unit tests, harness contracts and seam regressions, offline Chromium integration tests, both browser packages, exact runtime files, browser-specific manifests, prohibited debug/network code, archive integrity, Firefox lint and byte reproducibility. Browser tests intercept navigations, artwork, provider requests and embeds on a synthetic Plex page. Real IndexedDB and layout run in temporary, isolated contexts.

Visual verification uses `tests/pip-harness.html`. Compare the same expanded, compact, rating-open, and track-change scenarios before and after view changes.

## Visual development

With lyrics open, Auto controls use the full controller at 320 × 560 and above. Narrower or shorter windows use a slim transport bar. Below 220 pixels wide or 180 pixels high, only play/pause and next remain. The smallest supported content viewport is 96 × 96. Browsers may impose a larger native window minimum. Controller-only mode retains full controls at 240 × 212 and above. At shorter heights the existing slim transport keeps its targets clear of the dock. Show lyrics remains available in Display settings.

The display menu also offers Minimal and Hide controls. It remains reachable in every mode. Hiding controls restores lyrics if necessary, so preferences cannot hide both surfaces. Switching control modes does not resize a lyric-visible window.

The View measures lyric text at a common font size and weight, then uses the 95th-percentile width to scale the song consistently as the window narrows. A single exceptional line can wrap without shrinking the entire song. Measurements are cached across active-line changes, and text-size buttons adjust the fitted size. Line spacing scales with the text. Resize cancels the previous scroll animation and follows the active line using its new geometry.

`npm run preview` serves the repository on loopback with `Cache-Control: no-store`. The harness loads the production scripts in manifest order and supplies a concrete Plex DOM fixture, including transformed rating geometry and timed lyrics. Its Browse Plex control closes the fixture's Lyrics Surface through a trusted browser interaction. Focusing the PiP frame resumes lyrics through the same controller listener used in production.

See [the project refresh review](project-refresh-review.md) for the changes, evidence, and remaining limitations.
