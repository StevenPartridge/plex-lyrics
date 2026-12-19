# Architecture

Plex Lyrics PiP is a Manifest V3 extension made of ordered classic scripts. It has no popup, framework, runtime bundler or analytics. Firefox uses an event-driven background script solely for optional permission checks and requests. Chrome has no background script.

## Runtime order

The first content script group in [the manifest](../manifest.json) runs in the Plex Host Page's main world. Order matters because each classic script exposes an interface for later scripts.

1. `lyrics-status.js` classifies Plex lyric empty/error states.
2. `pip-core.js` provides stable pure calculations.
3. `plex-adapter.js` creates the concrete Plex page Adapter.
4. `pip-history-view.js` builds the Video matches panel and handles export, deletion confirmation and advanced curation.
5. `pip-view.js` creates the PiP document and renders controller and lyric state.
6. `pip-video.js` manages YouTube frames, player messages, controls and the playback clock.
7. `plex-queue.js` reads the current occurrence and up to three contiguous, already-loaded successors in Plex order.
8. `video-catalog.js` matches recordings using TheAudioDB, Wikidata and YouTube metadata.
9. `video-history.js` stores local catalog checks and playback outcomes in IndexedDB.
10. `queued-video-session.js` coordinates lookups, playback, skipping and cancellation.
11. `pip-controller.js` manages the PiP lifecycle and session preferences.
12. `pip-page.js` enforces the one-load guard and starts the controller.

## Queue and video playback

While PiP is open, Up next uses only the [loaded queue](adr/0006-prepare-videos-from-the-loaded-plex-queue.md). It leaves Plex's queue UI, focus and scroll position untouched. Video opt-in allows lookups for the current song and immediate successor. The separate skipping choice extends lookahead through consecutive misses up to three successors. Skipping requires a confirmed miss or an upload explicitly reported as private, removed or blocked from embedding. The session tracks skipped occurrences until video playback starts to prevent repeat-all loops.

Each queue occurrence has a lookup state and a cancellation signal. Each prepared video has a distinct cue object, even when two occurrences share an upload. While one video plays, an inert standby player can cue the next match with autoplay off. Only that exact cue object can promote it. A changed prediction discards the standby player. A failed preparation still allows an ordinary cue at selection.

Plex owns playback until the session pauses an identified local recording. A hold records the queue occurrence, media element, source URL and pause position. It can cover a pending lookup when skipping is enabled. Starting a video requires a confirmed selection, a valid hold and a ready cue. A lost selection at readiness releases the unchanged recording. The session rejects out-of-order player events and clears ownership before teardown so a callback cannot finish the same turn twice.

At completion the session dispatches Next once. A pending advance holds the outgoing recording for up to two seconds while Plex takes over. If Plex ignores the click, the session resumes only the unchanged recording. User transport, seeking, a changed selection or a different output cancels recovery. A completed video leaves its recording paused at the confirmed end of a fully loaded, non-repeating queue. An unreadable successor alone cannot establish the end.

An autoplay block waits for the listener to press Play. A retry through PiP or an identified buffering or playing message from the embed starts a new startup deadline. A silent start prompts the listener to unmute the visible player. Either prompt makes the player reuse the activated frame across natural ends. Once audible playback starts, the video clock must advance within 12 seconds even if buffering and playback states alternate. Deliberate pauses suspend this deadline.

## Modules and Interfaces

### Pure core Module

`PlexLyricsPipCore` exposes preference normalization, clamping, time formatting, lyric hashes/signatures, the 0.5-second seek lead, and now-playing identity comparison. Its Interface has no DOM dependency and is the test surface for stable domain calculations.

### Plex page Adapter

`PlexLyricsPipPlexAdapter.create(hostWindow, options)` owns launcher and lyrics-panel discovery, mutation observation, playback snapshots and synthetic interactions with Plex controls. Its `createLyricsSnapshot({ browsing })` reports browsing when the Lyrics Surface is closed, without reading hidden stale rows.

The adapter scopes transport actions and click observation to the same Plex controls. Progress, seeking and video handoff require a single audio or video element inside the identified player. During a known transition, `mutePlayerOutput` can follow a replacement output in that player. It tracks which mutes it applied so release preserves existing listener mutes. Rating geometry comes from the Visible Rating Surface. The adapter can reacquire a replaced slider during a gesture while the same track, output and PiP session are current.

Timed lyrics require React line text that agrees with the visible rows. A local revision binds lyric clicks and keyboard actions to the recording, text and timestamps that were rendered. A track change invalidates the previous sheet until Plex supplies new text or distinct timing. Missing Media Session metadata disables seeking while preserving active-line display.

### PiP View Module

`PlexLyricsPipView.create(pipWindow, source, handlers, preferences)` owns the PiP document, CSS, accessibility, event wiring, presentation state, rating picker, line reconciliation, compact-height measurement, and smooth lyric scrolling. Its Interface is `mount`, `render`, `applyPreferences`, `closeRatingPicker`, `setNextTrack`, `setQueuedVideoState`, `setVideoHistory`, `measureCompactControllerHeight`, `resize`, `syncVolumeRangeLength`, and `teardown`. `resize` updates the responsive layout, lyric sizing, volume geometry, and active-line position together.

The CSS stays with the document implementation. Display settings groups video options under **Music videos** and keeps **Video matches** available independently. Timed lyrics and the open half-star picker each use one Tab stop. Arrow keys, Home and End move focus without activating a line or rating. Active-line scrolling yields during keyboard exploration and resumes when focus leaves the lyrics.

### Local history and export

`PlexLyricsPipHistoryView` handles presentation, JSON downloads and deletion confirmation. It asks the controller for records. `PlexLyricsPipVideoHistory` owns persistence. Saving requires separate session consent. The original match object identifies the inserted row for subsequent playback updates, including on cache hits. Playback outcomes leave catalog totals intact. Review, filtered export and confirmed deletion work with matching off.

IndexedDB version 2 indexes check timestamps. On opening PiP and on history access, maintenance removes checks aged 30 days or more and retains at most 500. Maintenance avoids creating a database for a new profile. When another tab blocks an upgrade, pending operations report unavailable storage. The late connection closes once the block clears so a later attempt can reopen the database.

### Lifecycle/controller Module

`PlexLyricsPipController.create(hostWindow)` owns preferences, expanded-size migration, open/focus/close/pagehide behavior, resize scheduling, the 500 ms periodic refresh, debounced relevant-mutation updates, foreground interaction policy, pending-open cancellation, and coordination between the Adapter and View. Its public Interface is `start`, `open`, `close`, and `stop`.

## Scheduling invariants

- The global observer watches only `class`, `aria-pressed`, `aria-selected`, and `data-selected` plus subtree changes.
- The observer excludes `aria-valuenow` because continuous playback updates would repeatedly reset the debounce timer. An unchanged launcher keeps its text node and attributes, avoiding another observer callback.
- A separate 500 ms interval directly refreshes playback, metadata, volume, rating, and lyrics. It bypasses the resettable mutation debounce, including during continuous relevant mutations.
- Focus or trusted pointer, keyboard, or wheel input in the Plex Host Page yields lyrics-panel control until host blur, document hiding, or PiP focus. There is no idle timeout. Synthetic Plex gestures cannot enter browsing state.
- Browsing affects only automatic panel opening. The View still reads media state every refresh and updates visible Plex lyrics.
- Concurrent open calls request one PiP window. Close and stop invalidate pending opens. A late window closes before mounting a View. Teardown removes session listeners.
- The initial Launcher action requests the browser window before changing Plex's panel. A rejected request leaves the panel alone.
- The View compares the last rendered identity, clock, transport, volume and rating values independently before checking the lyric signature. Advancing time can update the clock and progress without rewriting metadata or controls. Slider input invalidates the volume cache so a rejected change can revert on the next refresh.
- A changed now-playing identity cancels pending and animated lyric scrolling, cancels any unfinished rating gesture, closes the picker and resets lyrics to the top. Missing metadata does not replace the last confirmed identity.

## Data and permission scope

The [Firefox consent decision](adr/0007-optional-video-consent-and-history.md) describes the three Firefox-only scripts. On Firefox, the shared controller checks the current optional website content grant before each video opt-in. The isolated bridge reads a boolean from the extension background and forwards revocation. Only a toolbar action can request a grant. The Chrome projection omits the permission scripts, background and Gecko fields.

TheAudioDB has a page-local rolling budget of 30 requests per minute across track, retry and artist lookups. Provider cooldowns survive toggling videos, but contain no song information. A limit leaves playback with Plex. Rate limiting does not grant publication rights. See [provider release checks](marketplace.md#release-checks).

Disabling skipping immediately cancels searches and preparation beyond the immediate successor, even while Plex reloads its queue. Reordering cancels lookups beyond the first match or unresolved candidate. Unsearchable metadata, ambiguous recordings and unverified guest credits cannot authorize a skip. The player checks the current upload's own title and live flag for conflicting performance details using existing iframe messages. A mismatch returns control to Plex and records a playback failure separately from the catalog result.

The video catalog uses one request helper with fixed endpoints. TheAudioDB receives artist and title for up to three track searches or artist alone to recover an absent artist ID. When a guest credit moves to the title, an alternate release must match the primary artist, title and MusicBrainz recording ID. If no usable link remains, Wikidata receives only the validated MusicBrainz artist ID in a fixed query for the performer’s English song labels and YouTube IDs. The catalog caches the artist results for the session and compares titles locally. It checks up to three distinct candidates through YouTube oEmbed, requiring a matching title and uploader name. A matching music video takes priority over a lyric video. Requests for a lookup share a six-second deadline and cancellation signal. Each service backs off independently after rate limiting. Aborts and service errors leave the lookup unresolved so the queue cannot skip the song on that basis.

The extension reads playback and lyrics from the Plex Host Page and operates Plex's existing controls. It stores the expanded PiP size, lyric font size, lyric visibility, and media-control mode in Plex Web origin local storage. While PiP is open, Up next reads the local playback queue already in Plex’s memory. All catalog requests require the session opt-in and omit credentials and referrer. Queue occurrence IDs stay in the page. The session discards stale search results when the queue changes or PiP closes. Preparing a matched video loads a privacy-enhanced YouTube embed with the video ID and browser origin. Player messages must come from the expected iframe and YouTube origin. The session can mute the player output for up to 650 ms at a known boundary while Plex publishes its selection. Confirmed playback pauses the native track and releases the mute. Cancellation and timeout also release it. The video occupies the lyrics grid cell and supplies playback state to the existing controls.

## Packaging and verification

The source manifest matches only `https://app.plex.tv/*` and defines the extension version. [The runtime allowlist](../scripts/runtime.mjs) independently checks script order, execution worlds, host scope and permissions. Staging copies the scripts from the validated browser projection. Chrome excludes the Firefox permission scripts, background and Gecko fields. Firefox excludes the Chrome minimum version. The harness checks shared script order against the manifest.

Development uses Node 22.18 or later in the 22 series, or Node 24+. Install with `npm ci` and `npx playwright-core install --only-shell chromium`. CI installs with strict engine checks and runs `npm run verify` on the minimum supported version and Node 24.

| Command | Coverage |
| --- | --- |
| `npm run lint` | ESLint, JavaScript and shell syntax, runtime allowlist and prohibited debug code |
| `npm test` | Unit tests for runtime behavior, provider responses, player messages, permissions and delivery tooling |
| `npm run harness` | Simulated Plex interactions, scheduling regressions and harness contracts |
| `npm run test:browser` | Offline Chromium layout, pointer and keyboard interaction, network boundaries, player handoff and real IndexedDB transactions |
| `npm run verify` | All checks above, package contents, browser manifests, network and debug restrictions, archive integrity, Firefox lint and byte reproducibility |

Verification checks both marketplace and self-hosted Firefox lint with zero errors, warnings and notices. Packaging normalizes file modes, timestamps and archive order. Verification compares the SHA-256 digests of builds made under file creation masks 022 and 077. The successful run writes `SHA256SUMS` beside the two development ZIPs in `build/marketplace/<UTC timestamp>/`. [Submission records](submissions.md) track actual store uploads separately.

### Interpreting test results

The [production matching fixture](../tests/queued-player.test.js) runs `video-catalog.js` and `pip-video.js` against 18 fictional examples with simulated provider responses and player messages. Seven correct matches reached a simulated start. Nine wrong candidates were rejected, zero wrong candidates were accepted, one upload was unavailable and one song was missing. This regression score measures only those examples. Live accuracy and playback reliability remain unmeasured. The separate `video-match.js` experiment is excluded from both packages.

Browser tests intercept navigation, artwork, provider requests and embeds in isolated contexts. [Native browser smoke tests](browser-smoke.md) cover real Plex Web, Document Picture-in-Picture, permissions and playback. Record the browser, OS, Plex Web version, source commit and package digest for each manual run. See the [release checklist](release-checklist.md) before distribution.

## Visual development

With lyrics open, Auto controls use the full controller at 320 × 560 and above. Narrower or shorter windows use a slim transport bar. Below 220 pixels wide or 180 pixels high, only play/pause and next remain. The smallest supported content viewport is 96 × 96. Browsers may impose a larger native window minimum. Controller-only mode retains full controls at 240 × 212 and above. At shorter heights the existing slim transport keeps its targets clear of the dock. Show lyrics remains available in Display settings.

The display menu also offers Minimal and Hide controls. It remains reachable in every mode, including via Alt+Comma. Hiding controls restores lyrics if necessary, so preferences cannot hide both surfaces. Switching control modes preserves the lyric-visible window size. On devices with a coarse pointer, the open rating picker borrows the dock's width for ten half-star targets. Below 310 px wide it also borrows the volume column until the picker closes.

The View measures lyric text at a common font size and weight, then uses the 95th-percentile width to scale the song consistently as the window narrows. Lyric text has a 12 px minimum and longer lines can wrap. Measurements are cached across active-line changes, and text-size buttons adjust the fitted size. Line spacing scales with the text. Resize cancels the previous scroll animation and follows the active line using its new geometry. When a wrapped line exceeds the viewport height, scrolling keeps the start of the line visible.

`npm run preview` serves only the [visual harness](http://127.0.0.1:4173/tests/pip-harness.html?reset), shared runtime scripts and test queue fixture on loopback with caching disabled. The harness supplies a Plex DOM fixture with transformed rating geometry and timed lyrics. Its Browse Plex control closes the fixture's Lyrics Surface through a trusted browser interaction. Focusing the PiP frame resumes lyrics through the same controller listener used in production.

The [offline queue demo](http://127.0.0.1:4173/tests/pip-harness.html?reset&queue) substitutes a loaded queue, provider responses and a simulated player. The real session still coordinates opt-in, selection, skipping and cancellation. The fixture runs only on loopback with the queue parameter and ships in neither browser package. Compare expanded, compact, rating-open and track-change scenarios before and after View changes.

See [the project refresh review](project-refresh-review.md) for the changes, evidence, and remaining limitations.
