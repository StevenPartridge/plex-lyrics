# Architecture

Plex Lyrics PiP is a Manifest V3 extension made of ordered classic scripts. It has no popup, framework, runtime bundler or analytics. Both packages include a [video library](video-library.md) in the extension options page and a background handler for individual link requests. Firefox also handles optional sharing permission in the background.

## Runtime order

The first content script group in [the manifest](../manifest.json) runs in the Plex Host Page's main world. Order matters because each classic script exposes an interface for later scripts.

1. `lyrics-status.js` classifies Plex lyric empty/error states.
2. `pip-core.js` provides stable pure calculations.
3. `plex-adapter.js` creates the concrete Plex page Adapter.
4. `video-library.js` parses YouTube IDs, normalizes tracks and defines the portable list format.
5. `library-client.js` coordinates one-track requests, template creation, deferral and editing for the active PiP.
6. `pip-video-editor.js` builds the link editor, library actions and recovery controls for previous checks.
7. `pip-view.js` creates the PiP document and renders controller and lyric state.
8. `youtube-frame.js` isolates the YouTube IFrame Player API and connects the player to PiP.
9. `pip-video.js` manages the video panel, player state, controls and the playback clock.
10. `plex-queue.js` reads the current occurrence and up to three contiguous, already-loaded successors in Plex order.
11. `video-history.js` limits, reads and clears checks saved by older builds.
12. `queued-video-session.js` coordinates saved links, playback and cancellation.
13. `pip-controller.js` manages the PiP lifecycle, display preferences and video activation.
14. `pip-page.js` enforces the one-load guard and starts the controller.

An additional isolated content script group loads `video-library.js` and `library-bridge.js` at document start. Firefox has two more groups for permission checks. The [runtime allowlist](../scripts/runtime.mjs) validates all groups, their execution worlds and browser projections.

## Queue and video playback

While PiP is open, Up next shows the immediate successor from the [loaded queue](adr/0006-prepare-videos-from-the-loaded-plex-queue.md). No step opens the queue UI, moves focus, changes scrolling or requests data from Plex to discover a successor. **Export loaded tracks** can include up to three contiguous successors after the current song. It emits a blank template without Plex identifiers. The [local library decision](adr/0008-use-a-local-video-library.md) removes external searches and automatic skipping.

With videos enabled, the session checks saved links for the current song and immediate successor. Album names come from the loaded track’s parent title or, for the confirmed current song, Media Session. A newly available album can change the applicable link on selection. The session rechecks that link before handoff. Missing entries, explicit blanks and storage failures leave playback with Plex.

**Save for later** defers the current queue occurrence even through seeks, refreshes and toggling videos while PiP stays open. **Play now** requests a fresh cue after a successful save and selection check. A library change discards obsolete reads and hidden cues. A visible video continues unless the listener explicitly requests a replacement.

Each queue occurrence has a lookup state and a cancellation signal. The successor lookup stays local. A failed read gets one fresh attempt when the song becomes current. A successful read with no link stays a miss. The successor lookup supplies the Up next indicator and lets the session mute the Plex output for up to 650 ms during a known transition to a linked song. If a newly attached recording has yet to signal playback, PiP can use that same interval to let Plex finish starting it before pausing it. Handoff, cancellation and timeout release the mute.

Only a confirmed current occurrence with a saved link can load the YouTube API or cue a video. PiP uses one player and gives each occurrence a distinct cue object. It can reuse a silent player after a natural end. Repeating the same upload requires a fresh frame so late events cannot end the new turn.

Plex owns playback until the session pauses an identified local recording. A hold records the queue occurrence, media element, source URL and pause position. Starting a video requires a confirmed selection, a valid hold and a ready cue. During the first 1.5 seconds of a hidden automatic cue, PiP can wait for a temporarily missing selection or capture one replacement output near the start of the same song. A ready cue releases the unchanged recording if the selection remains unconfirmed. Resuming the held recording, seeking or using Plex transport cancels the handoff. The session rejects out-of-order player events and clears ownership before teardown so a callback cannot finish the same turn twice.

The API and matching cue have a shared 20-second deadline. If the player has yet to respond four seconds after Play, PiP checks again at ten seconds without sending another command. Buffering has a 15-second limit measured from Play. An explicit player error, skip or cancellation can end the wait earlier.

At completion the session dispatches Next once. A pending advance holds the outgoing recording for up to two seconds while Plex takes over. If Plex ignores the click, the session resumes only the unchanged recording. User transport, seeking, a changed selection or a different output cancels recovery. A completed video leaves its recording paused at the confirmed end of a fully loaded, non-repeating queue. An unreadable successor alone cannot establish the end.

An autoplay block waits for the listener to press Play. A retry through PiP or a buffering or playing event for the selected upload starts a new startup deadline. A silent start prompts the listener to unmute the visible player. Once audible playback starts, the video clock must advance within 12 seconds even if buffering and playback states alternate. Deliberate pauses suspend this deadline.

## Modules and Interfaces

### Pure core Module

`PlexLyricsPipCore` exposes preference normalization, clamping, time formatting, lyric hashes/signatures, the 0.5-second seek lead, and now-playing identity comparison. Its Interface has no DOM dependency and is the test surface for stable domain calculations.

### Plex page Adapter

`PlexLyricsPipPlexAdapter.create(hostWindow, options)` owns launcher and lyrics-panel discovery, mutation observation, playback snapshots and synthetic interactions with Plex controls. Its `createLyricsSnapshot({ browsing })` reports browsing when the Lyrics Surface is closed, without reading hidden stale rows.

The adapter scopes transport actions and click observation to the same Plex controls. Progress, seeking and video handoff require a single audio or video element inside the identified player. During a known transition, `mutePlayerOutput` can follow a replacement output in that player. It tracks which mutes it applied so release preserves existing listener mutes. Rating geometry comes from the Visible Rating Surface. The adapter can reacquire a replaced slider during a gesture while the same track, output and PiP session are current.

Timed lyrics require React line text that agrees with the visible rows. A local revision binds lyric clicks and keyboard actions to the recording, text and timestamps that were rendered. A track change invalidates the previous sheet until Plex supplies new text or distinct timing. Missing Media Session metadata disables seeking while preserving active-line display.

### PiP View Module

`PlexLyricsPipView.create(pipWindow, source, handlers, preferences)` owns the PiP document, CSS, accessibility, event wiring, presentation state, rating picker, line reconciliation, compact-height measurement, and smooth lyric scrolling. Its Interface is `mount`, `render`, `applyPreferences`, `closeRatingPicker`, `setNextTrack`, `setQueuedVideoState`, `setVideoTrack`, `setLegacyCount`, `measureCompactControllerHeight`, `resize`, `syncVolumeRangeLength`, and `teardown`. `resize` updates the responsive layout, lyric sizing, volume geometry, and active-line position together.

The CSS stays with the document implementation. Display settings exposes **Play saved videos**, **Open video library** and **Export loaded tracks** under **Music videos**. **Privacy & terms** expands to explain data sharing. The editor offers **Add music video** or **Change video** for the current track. Timed lyrics and the open half-star picker each use one Tab stop. Arrow keys, Home and End move focus without activating a line or rating. Active-line scrolling yields during keyboard exploration and resumes when focus leaves the lyrics.

### Video library and previous checks

`PlexLyricsPipVideoLibrary` normalizes artist, title and optional album into a local key. It trims and folds whitespace, normalizes Unicode and compares case-insensitively. The video ID, duration and export row number do not affect identity. An album-specific row takes priority over a general row even when its ID is blank. Only validated YouTube IDs survive URL parsing.

`library.html`, `library.css` and `library.js` provide the extension options page. Bulk operations run here without Plex or YouTube access. `library-store.js` owns extension-origin IndexedDB. It performs a whole batch in a single transaction, checking every expected prior value before committing. A stale edit aborts the batch. Undo uses the reverse changes for the latest import in the open page. Change notifications carry no songs. Other library pages refresh via BroadcastChannel and open PiP sessions receive invalidations via the extension background.

The bridge handles individual track lookups during an enabled PiP session. A save, removal or request to open the library must correspond to a trusted PiP click. The background checks the sending extension, tab, frame and Plex origin. It exposes no list or bulk operation to the host page. The client cancels stale reads, rejects invalid responses and bounds waits. Main-world messages are visible to page scripts, so a lookup response can reveal the link for a requested track.

`PlexLyricsPipVideoHistory` supports recovery of previous checks only. Its database remains on the Plex Web origin. On PiP open or history access, maintenance removes checks aged 30 days or more and retains at most 500. A new profile needs no history database. A blocked upgrade reports storage unavailable and closes any late connection. When records exist, **Previous video checks** offers export and confirmed deletion with videos off. An import of old checks presents the latest result for each song as a suggestion, with explicit approval before saving. No code records new checks or playback outcomes.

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

The extension runs on `https://app.plex.tv/*`. It reads playback and lyrics from the Plex Host Page, operates Plex’s existing controls and stores window size, lyric font size, lyric visibility and media-control mode in the site’s local storage. The video library uses extension storage shared across Plex accounts in one browser profile. See the [data and privacy details](../PRIVACY.md).

The [remembered playback choice](adr/0010-remember-video-playback.md) lives in extension-origin IndexedDB. A trusted opt-in enables **Play saved videos** for this installation across Plex accounts. Closing PiP releases playback. A new PiP window can restore the choice. Turning it off stops the video and clears the opt-in without changing library entries.

The [Firefox consent decision](adr/0007-optional-video-consent-and-history.md) still governs permission checks. Firefox and Zen require website content permission before enabling or restoring video playback. The isolated Firefox bridge reads a boolean from the background and forwards revocation. Only a toolbar action requests a grant. Revocation stops the session and clears the opt-in. Chrome omits the three Firefox permission scripts.

### YouTube player isolation

For a linked selection, `youtube-frame.js` creates an unprivileged `data:` frame inside the lyrics grid cell. Only that frame loads `https://www.youtube.com/iframe_api`. The `data:` URL gives the frame a unique opaque origin. This keeps the API script separate from Plex and PiP documents and extension APIs while allowing the nested YouTube player to retain its own origin.

PiP checks the frame window and opaque origin before accepting its message port. The frame uses the [IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) for controls, events and clock readings. The extension does not implement YouTube’s internal message protocol.

The Plex Host Page initiates navigation of the nested `www.youtube-nocookie.com` player so the browser can send the Plex Web origin as the HTTP `Referer`. The embed uses `origin=null` for the opaque parent and `widget_referrer=https://app.plex.tv` for the host. YouTube receives the video ID and browser request information, including the IP address, even if playback never starts. No external search, metadata service, API key, extension backend or additional host permission is involved.

The player starts with autoplay off. For an explicit **Play now**, PiP scales the held position to the cued video duration. It passes the start time in whole seconds to `loadVideoById`. Automatic starts and unknown durations use `playVideo` from the beginning. PiP checks visibility and size before requesting playback. It checks the selected ID against the URL returned by the API. Playback of an unexpected upload releases the held recording. The API has no documented live stream flag, so the player cannot reliably reject streams before playback.

[Phase 7 release checks](marketplace.md#release-checks) remain open for native playback, opaque client identity, Made for Kids checks, consent and store review.

## Packaging and verification

The checked-in Firefox manifest matches only `https://app.plex.tv/*` and defines the extension version. [The runtime allowlist](../scripts/runtime.mjs) independently checks script order, execution worlds, host scope and permissions. The harness checks shared script order against the manifest.

Firefox packaging copies the manifest and all other files unchanged, including the classic background scripts. Both ZIPs use `docs/installed.md` as `README.md`. Only Chrome packaging generates a manifest. It sets the Chrome minimum to 116, uses `library-background.js` as a service worker and omits the Firefox permission scripts and Gecko settings. Verification compares every ZIP entry byte for byte with its source file or, for the Chrome manifest, the validated staging copy.

Development uses Node 22.18 or later in the 22 series, or Node 24+. Install with `npm ci` and `npx playwright-core install --only-shell chromium`. CI installs with strict engine checks and runs `npm run verify` on the minimum supported version and Node 24.

| Command | Coverage |
| --- | --- |
| `npm run lint` | ESLint, JavaScript and shell syntax, runtime allowlist and prohibited debug code |
| `npm test` | Unit tests for runtime behavior, library parsing, player messages, permissions and delivery tooling |
| `npm run harness` | Simulated Plex interactions, scheduling regressions and harness contracts |
| `npm run test:browser` | Offline Chromium layout, pointer and keyboard interaction, network boundaries, player handoff and real IndexedDB transactions |
| `npm run verify` | All checks above, package contents, browser manifests, network and debug restrictions, archive integrity, Firefox lint and byte reproducibility |

For an additional native Chrome extension test, install full Chromium with `npx playwright-core install chromium` and run `npm run test:extension`. It stages the unpacked extension in a temporary browser profile and exercises the two script worlds, Document PiP, the service worker, the options page and the shared library using an offline Plex fixture. CI uses the smaller headless shell, so this check runs separately.

Verification checks both marketplace and self-hosted Firefox lint with zero errors, warnings and notices. Packaging normalizes file modes, timestamps and archive order. Verification compares the SHA-256 digests of builds made under file creation masks 022 and 077. The successful run writes `SHA256SUMS` beside the two development ZIPs in `build/marketplace/<UTC timestamp>/`. [Submission records](submissions.md) track actual store uploads separately.

### Interpreting test results

The [player tests](../tests/queued-player.test.js) simulate frame connections and playback events for chosen uploads. The [session tests](../tests/queued-video-session.test.js) check consented handoff, cancellation, saved-link updates and recovery. [Browser tests](../tests/browser-network.test.js) intercept the API script and embed requests and simulate the player. They can verify request timing and isolation but cannot establish that YouTube accepts the frame or that playback works on Plex. [Native browser smoke tests](browser-smoke.md) cover real Plex Web, Document Picture-in-Picture, permissions and playback. Record the browser, OS, Plex Web version, source commit and package digest for each manual run. See the [release checklist](release-checklist.md) before distribution.

## Visual development

With lyrics open, Auto controls use the full controller at 320 × 560 and above. Narrower or shorter windows use a slim transport bar. Below 220 pixels wide or 180 pixels high, only play/pause and next remain. The smallest supported content viewport is 96 × 96. Browsers may impose a larger native window minimum. Controller-only mode retains full controls at 240 × 212 and above. At shorter heights the existing slim transport keeps its targets clear of the dock. Show lyrics remains available in Display settings.

The display menu offers **Auto**, **Minimal** and **Hidden** under **Controls**. It remains reachable in every mode, including via Alt+Comma. Hiding controls restores lyrics if necessary, so preferences cannot hide both surfaces. Switching control modes preserves the lyric-visible window size. On devices with a coarse pointer, the open rating picker borrows the dock's width for ten half-star targets. Below 310 px wide it also borrows the volume column until the picker closes.

The View measures lyric text at a common font size and weight, then uses the 95th-percentile width to scale the song consistently as the window narrows. Lyric text has a 12 px minimum and longer lines can wrap. Measurements are cached across active-line changes, and text-size buttons adjust the fitted size. Line spacing scales with the text. Resize cancels the previous scroll animation and follows the active line using its new geometry. When a wrapped line exceeds the viewport height, scrolling keeps the start of the line visible.

`npm run preview` serves only the [visual harness](http://127.0.0.1:4173/tests/pip-harness.html?reset), shared runtime scripts and test queue fixture on loopback with caching disabled. The harness supplies a Plex DOM fixture with transformed rating geometry and timed lyrics. Its Browse Plex control closes the fixture's Lyrics Surface through a trusted browser interaction. Focusing the PiP frame resumes lyrics through the same controller listener used in production.

On loopback the harness uses an in-memory library and simulated player. The [offline queue demo](http://127.0.0.1:4173/tests/pip-harness.html?reset&queue) also seeds three links and one unlinked song. The real session coordinates opt-in, selection and cancellation. The fixture ships in neither package. Compare expanded, compact, rating-open and track-change scenarios before and after View changes.

See [the project refresh review](project-refresh-review.md) for the changes, evidence, and remaining limitations.
