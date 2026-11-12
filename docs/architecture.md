# Architecture

Plex Lyrics PiP is a store-reviewable Manifest V3 extension made of ordered classic scripts. Its UI has no framework or runtime bundler. The optional built-in speech engine runs in a packaged extension frame and worker with vendored WASM inference code; it has no background extension process, popup, analytics, or external data source. ADR 0005 records this deliberate exception to the classic-script-only runtime.

## Runtime order

`manifest.json` loads the following scripts into the Plex Host Page's main world:

1. `lyrics-status.js` classifies Plex lyric empty/error states.
2. `pip-core.js` provides stable pure calculations.
3. `plex-adapter.js` creates the concrete Plex page Adapter.
4. `pip-dj-content.js` owns the curated built-in scripts and shuffle pool.
5. `pip-speech.js` owns the built-in voice client and ready-audio playback.
6. `pip-dj.js` manages local text intros and speech/playback coordination.
7. `pip-view.js` creates the PiP View Module.
8. `pip-controller.js` creates the lifecycle/controller Module.
9. `pip-page.js` enforces the one-load guard and starts the controller.

The globals are deliberately small and explicit. The UI remains readable classic scripts. The separate speech runtime is vendored from pinned inputs with checksums, readable source, reproducibility checks, and bundled license notices.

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

Production uses the Plex DOM Adapter; tests use deterministic fake host windows. That makes the Seam real without inventing a generic media-provider abstraction. Rating geometry always comes from the Visible Rating Surface, while pointer events are dispatched to Plex's gesture element and stale controls are reacquired during the gesture.

### Local DJ Module

`PlexLyricsPipDj.create(hostWindow, pipWindow, source, onChange)` owns the text library, local voice selection, previews, transition timing, and temporary playback pause. Its Interface is `setEnabled`, `setListeningPreferences`, `setVoice`, `preview`, `testVoice`, `previewDraft`, `stopDraftPreview`, `textFor`, `update`, `interrupt`, `save`, `status`, and `close`. The controller creates one per open PiP and disposes it on teardown. The View only edits text and forwards user actions.

Entries in `plexLyricsPipDjText` are `{ version: 1, entries: [{ kind: "song" | "artist", title, artist, text }] }`. Normalized artist/title keys index an in-memory Map; exact songs win over artist fallback. Without a saved match, `PlexLyricsPipDjContent.createSongDeck(random)` selects an authored song bit when the normalized title and artist match, otherwise the DJ draws from `createDeck(random)`. The classic-script catalogue contains 42 short links: incoming-song, previous-song, both-song, and general continuity lines. The deck accepts `{current, previous}` metadata and an optional predicate on rendered text, filters out entries that lack their required context or ready audio, and favors the least-heard eligible templates, with random choice among ties and no immediate repeat when another ready line is available. `get` returns a plan whose `commit` records the template ID only on a valid speech-start callback; warming, cold misses, blocked/failed audio, and canceled runs do not advance heard history. Counts survive metadata, readiness, and voice changes within the PiP session. `next` remains an immediate-draw convenience for the authoring tool. Same-artist alternatives identify the artist once. The pool is scoped to one PiP session. The song catalogue holds 39 researched bits for the thirteen original songs on the Presidents' 1995 debut and 45 for all sixteen standard tracks on Modest Mouse's Good News for People Who Love Bad News, including its three interludes. Matching uses explicit artist/title aliases without stripping live/demo/remix suffixes. Each song deck reserves one shuffled bit per song, returns that same reservation for warming or skipped transitions, and commits it only on a valid speech-start callback. A ready-only lookup may replace a cold reservation with another unheard ready variant for that same song; if only the last-heard variant is ready at refill, it skips. All alternatives play before refill, with no immediate repeat; previews use a separate song deck. Built-in scripts never write to the saved catalogue. Writes re-read storage to preserve other-tab edits, and invalid data or failed writes never replace the saved catalogue. Saved text is capped at 500 characters. Generated PCM is cached only in bounded worker and PiP memory, without disk persistence or external requests. Built-in Kokoro voices are packaged; optional browser voices must be marked `localService === true`. The retired humor audit remains under `docs/`, outside the package.

The DJ retains the current and previous valid title/artist snapshots observed during this PiP session, even while intros are disabled. Missing metadata does not erase that history. Only a different normalized song key advances it; previews and automatic links share this context. Incoming means the just-started current song, not a queue lookup. Closing PiP discards observed song history.

The DJ is off by default. When enabled in an open PiP, capture listeners for media events check immediately and a separate timer checks at most every 500 ms, accelerating to 50 ms within 1.5 seconds of the predicted track end, around startup, and while resolving a transition. The timer accounts for playback rate; seeks and media events re-evaluate it. This leaves the existing render scheduler and mutation filtering intact. There is no queue access. Consecutive repeats with identical title/artist are intentionally not re-announced.

`plexLyricsPipPreferences` stores `djFrequency` (`every`, `few`, or `authored`) and `djTimeChecks` (boolean), defaulting to `every` and true while retaining the existing explicit `djEnabled` opt-in. The controller applies these before enabling DJ, persists menu choices, and synchronizes DJ preferences through storage events without changing the local PiP layout. `few` admits the first eligible intro, then skips two valid normalized song changes after each valid automatic speech start; the third change is eligible. A session-local observed-song sequence and last-started sequence enforce spacing. Missing/unchanged metadata and polls do not advance the sequence. Unready, blocked, failed, canceled, or late attempts never move the last-started sequence; once due, each new boundary remains eligible until speech actually starts. `authored` admits saved song text, saved artist text, or an exact bundled song match, retaining that precedence and excluding general/outgoing links. Both gates run before script, automatic voice, or clock selection and before pause acquisition. Background preparation may reserve unheard bits but cannot commit them. Random automatic speakers retain their reservation across skipped and failed transitions, separately from preview choices, and advance heard history only on valid automatic starts. Closing PiP discards spacing and heard rotations. Changing listening rules cancels any unstarted automatic clip and pending boundary candidate; it never retries the current song.

The DJ voice preference remains in `plexLyricsPipDjVoice`. Empty/Auto now resolves to bundled Heart. Fixed IDs `kokoro:af_heart`, `kokoro:am_puck`, `kokoro:af_bella`, `kokoro:bf_emma`, and `kokoro:am_michael` select packaged styles; `kokoro:random` varies those speakers without immediate repeats. `system:auto`, the existing `random` preference, and stable installed-voice URIs retain optional system choices. Missing saved fixed voices fall back visibly without overwriting their preference. Storage events synchronize choices. The View rebuilds options only when the voice list changes and synchronizes the selected value on those rebuilds, preference changes, or a completed user choice. Ordinary status refreshes leave an in-progress native choice alone. The picker tooltip is assigned only when its text changes; even assigning the same `title` repeatedly can dismiss Firefox/Zen's native popup.

System Auto/Random exclude known character voices when ordinary local voices exist, prefer the browser language and labelled Premium/Enhanced variants, and keep the best variant of each Apple speaker in random pools. Manual system variants remain available. Quality labels are metadata hints, not measured scores. Preview and automatic random histories remain separate.

`preview` toggles one bundled song bit or random built-in text link, independent of DJ opt-in, automatic frequency, and playback, with its own decks. `testVoice` uses the same comparison sentence in every voice. Either action may prepare audio while music continues; Stop, voice changes, disable, transport/seek, and close invalidate the request and its callbacks. They never acquire a music pause. Preview preparation allows 30 seconds, system speech startup allows five seconds, and the whole run has a 45-second watchdog. Previews and automatic speech exclude each other.

`previewDraft(text)` uses that same run ownership, cancellation, startup deadlines and watchdog, with a separate draft purpose reported as `hearingDraft`. It validates a nonempty string of at most 500 UTF-16 code units and speaks it verbatim without normalization, interpolation, catalogue selection, clock planning, saving, or automatic/preview heard-history commits. Only the matching purpose toggles Stop; other purposes cannot take over a run. `stopDraftPreview` cancels only drafts, leaving random Preview and fixed Test voice alone. The View calls it on input, editor switching, menu dismissal, Cancel/Save/Remove, and teardown; `save` also cancels any draft before validation or storage. Editor targets are captured title/artist copies. Opening reads `textFor(kind, capturedSong)` directly instead of potentially stale periodic `songText`/`artistText`; subsequent metadata/status changes never replace the draft or its Save/Remove target.

All preview purposes read volume from `source.getDjPlaybackSnapshot()` before preparing and again immediately before speaking. An actual media element with a finite volume is meaningful even when paused or missing metadata; clamp it to 0–1. Without an element or with non-finite volume, use 0.6. A muted element or clamped zero skips speech with a visible notice, without drawing scripts or speakers, generating audio or changing music. A preview-local playback observer also cancels native transport/seek and mute/zero-volume changes with DJ off; cleanup removes it with the run. With DJ enabled, the existing observer handles those events. Gain is sampled at speech start; later nonzero volume adjustments apply to the next preview. Late generated clips and retained callbacks cannot play or affect a replacement run.

A new song must be detected within its first 100 ms. Native system speech retains the pause/start flow and 250 ms start deadline. Automatic built-in speech uses only a synchronous `speech.ready(text, voice)` lookup of complete, decoded PCM in the PiP. A miss skips that transition without requesting generation; no promise or worker roundtrip occurs between detection and playback. Before acquiring a pause, media identity, concrete source/element, playing state, current position, and the running audio context are checked again. Late preparation never interrupts an ongoing song. Completion resumes only the same media/source/identity at the captured pause position. Every spoken run has a 45-second watchdog, and stale callbacks cannot act on replacement runs. Only explicit previews may call asynchronous foreground `speech.prepare`.

When DJ is enabled or the built-in voice changes, a cancelable background pass warms three generic continuity links for uncatalogued songs, or two for a matched album. A matched authored song additionally reserves and warms one bit for each of the next two songs in its bundled album sequence and one for the current song; predictions wrap at the last track. The three album predictions precede generic inference, and a long track can prepare both a short interlude and its following song. This is a bounded prediction from local authored data, not a Plex queue read. For other songs, the final 30 playback seconds, adjusted for playback rate, trigger one pass preparing two back-announcements about the outgoing song. `deck.preloadTexts(song)` selects those slots across all twelve outgoing templates using the same heard history as ready-at-boundary selection, favoring unheard templates without counting preparation as speech. The generic subset rotates on track changes; periodic refreshes do not restart preparation. Random built-in mode reserves its next speaker before warming, independently of preview choices. A batch includes up to two recently saved scripts and, when relevant, one clock-prefixed predicted song bit (or generic link) forecast for the transition. A batch holds at most eight texts, including the saved entries. Warming neither commits heard history nor claims clock chances. Voice/source/track changes, user transport/seek, disabling DJ, and close invalidate background jobs. Completed exact text/voice audio remains bounded to 24 MiB/32 clips in the worker and 8 MiB/eight decoded clips per PiP. Preload responses transfer PCM into that playback cache at low worker priority, while foreground previews take precedence over queued background jobs. An already running inference need not finish for a cached intro to start. Uncatalogued incoming-track names cannot be prepared before they appear in Plex metadata; no queue is read. Actual incoming metadata always decides playback. Saved song text wins over saved artist text, then curated song bits, then the general deck. An unready saved override skips. A curated song selects among its ready unheard bits, skipping when none are eligible instead of substituting a general link or consuming its rotation. The reusable data and deck contract is in [the catalogue integration guide](dj-catalogues/README.md).

Each intro is a single spoken clip, with no joke dialogue, answer delays, or separate mandatory track cue. Saved song/artist scripts retain their authored endings. Transport, disable, close, identity/source/position changes, and speech errors cancel the run. Duplicate/stale completion callbacks cannot affect a later run. Playlist import and fact generation remain future work.

`PlexLyricsPipDjContent.timeCheck(date)` finds a local `:00` or `:30` boundary within three minutes, inclusive. It returns an epoch boundary and time/daypart lines, distinguishing approaching, exact (within 30 seconds), and just-passed time. Automatic speech gets one 50% draw for that boundary; an eligible line is prefixed to the same utterance on a win. Built-in automatic speech uses the first applicable time/daypart variant, matching the prewarmed clip; a winning link that is not ready is skipped without claiming the boundary. The boundary is claimed only by a valid speech-start event, including a losing draw, and persisted in `plexLyricsPipDjTimeBoundary`. Cold/blocked speech does not consume the chance. The maximum of memory and storage prevents rerolls after reopening or moving the clock backward; storage failure retains the in-session guard. A new half-hour gets a fresh draw. Preview can audition time lines without claiming a boundary, and no timer creates speech independently of song transitions. Tests cover both window edges, midnight, quarter-hour timezones, and repeated local times at a daylight-saving transition.

With `djTimeChecks` off, automatic clips and new previews omit time prefixes, background batches omit clock clips, and no clock random decision or claim occurs. Toggling back on leaves the persisted no-reroll guard intact and preserves any unclaimed future chance. Frequency skips cannot claim that chance. A previously started clip may finish normally when listening preferences change.

`npm run dj:edit` serves a loopback-only authoring tool outside the extension runtime. It reads the built-in links and frozen `timeEndings` from `pip-dj-content.js`, previews links with the production deck rules, and atomically saves only those two data blocks after template validation and a full-source revision check. Host/origin checks and a per-process write token constrain the local save API. Browser drafts and JSON import/export do not affect Plex-origin saved song/artist scripts. No editor files are packaged.

### Built-in Speech Module

`PlexLyricsPipSpeech.create(hostWindow, pipWindow, onChange)` exposes `voices`, `warm`, `preload`, `prepare`, `status`, and `close`. It hides the port handoff and audio-device lifecycle. `prepare` resolves a clip with `canPlay` and synchronous `play`; it does not start audio. Playback handles cancel only their own AudioBufferSource, and closing PiP rejects pending work and disposes its audio context. Tests use the same Interface with deferred generation and fake audio devices.

An isolated content script resolves `speech/engine.html` with the extension runtime and forwards a MessagePort to that exact extension origin. Only that HTML entry is web-accessible, and only to `https://app.plex.tv/*`. Its dedicated worker uses the q8 Kokoro v1.0 model, five voice-style vectors, English phonemization, and matching ONNX Runtime WASM. The iframe/worker CSP allows only self-hosted scripts, WASM, and resource reads. An additional explicit resource allowlist rejects external hosts, arbitrary files, queries, and outbound methods. There are no new browser permissions, external model downloads, or telemetry.

Exact text/voice pairs use a worker-local 24 MiB / 32-clip LRU. Each PiP keeps an additional 8 MiB / eight-clip decoded LRU so already-heard audio bypasses a worker busy generating a preload. Closing PiP clears that decoded cache. Reply buffers are copied before transfer so cached PCM is never detached. Canceling a caller discards its queued work and response; an already-running inference may finish into the cache but cannot play. The worker terminates after two minutes without a PiP client, releasing the model and cache. One-thread WASM avoids relying on cross-origin isolation or WebGPU support. Vendoring provenance, licenses (including the embedded eSpeak NG engine), checksums, and regeneration instructions are in `speech/NOTICE.md`.

### PiP View Module

`PlexLyricsPipView.create(pipWindow, source, handlers, preferences)` owns the PiP document, CSS, accessibility, event wiring, presentation state, rating picker, line reconciliation, compact-height measurement, and smooth lyric scrolling. Its Interface is `mount`, `render`, `applyPreferences`, `closeRatingPicker`, `measureCompactControllerHeight`, `resize`, `syncVolumeRangeLength`, `updateDjStatus`, and `teardown`. `resize` updates the responsive layout, lyric sizing, volume geometry, and active-line position together.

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
- A changed now-playing identity cancels lyric scroll animation, closes the rating picker, and resets lyrics to the top before any new active line can scroll.

## Data and permission scope

The extension reads state already present in the Plex Host Page. Normal controls operate Plex's existing controls; the opt-in DJ directly pauses/resumes the current media element while speaking. It stores the expanded PiP size, lyric font size, lyric visibility, media-control mode, DJ opt-in, listening frequency, time-announcement switch, DJ voice choice, last considered half-hour timestamp, and user-authored intro text in Plex Web origin local storage. That origin can access this data; clearing its site data removes it. The speech worker reads only explicitly allowlisted packaged assets. The extension does not open sockets, inspect a queue, or transmit listening data externally; generated audio exists only in bounded worker and PiP memory.

The source manifest matches only `https://app.plex.tv/*`. Packaging removes Firefox-only fields for Chrome and removes Chrome-only fields for Firefox; it does not broaden the host scope.

## Verification

`npm run verify` checks source syntax, unit tests, harness contracts and seam regressions, both browser packages, exact runtime files, browser-specific manifests, prohibited debug/network code, archive integrity, Firefox lint, and byte reproducibility.

Visual verification uses `tests/pip-harness.html`. Compare the same expanded, compact, rating-open, and track-change scenarios before and after view changes.

## Visual development

With lyrics open, Auto controls use the full controller at 320 × 560 and above. Narrower or shorter windows use a slim transport bar. Below 220 pixels wide or 180 pixels high, only play/pause and next remain. The smallest supported content viewport is 96 × 96; browsers may impose a larger native window minimum. Controller-only mode retains full controls at widths of at least 240 pixels.

The display menu also offers Minimal and Hide controls. It remains reachable in every mode. Hiding controls restores lyrics if necessary, so preferences cannot hide both surfaces. Switching control modes does not resize a lyric-visible window.

The View measures lyric text at a common font size and weight, then uses the 95th-percentile width to scale the song consistently as the window narrows. A single exceptional line can wrap without shrinking the entire song. Measurements are cached across active-line changes, and text-size buttons adjust the fitted size. Line spacing scales with the text. Resize cancels the previous scroll animation and follows the active line using its new geometry.

`npm run preview` serves the repository on loopback with `Cache-Control: no-store`. The harness loads the production scripts in manifest order and supplies a concrete Plex DOM fixture, including transformed rating geometry and timed lyrics. Its Browse Plex control closes the fixture's Lyrics Surface through a trusted browser interaction. Focusing the PiP frame resumes lyrics through the same controller listener used in production.

See [the project refresh review](project-refresh-review.md) for the changes, evidence, and remaining limitations.
