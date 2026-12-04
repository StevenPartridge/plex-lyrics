# Architecture

Plex Lyrics PiP is a store-reviewable Manifest V3 extension made of ordered classic scripts. It has no background process, popup, framework, runtime bundler, analytics, or external data source.

## Runtime order

`manifest.json` loads the following scripts into the Plex Host Page's main world:

1. `lyrics-status.js` classifies Plex lyric empty/error states.
2. `pip-core.js` provides stable pure calculations.
3. `plex-adapter.js` creates the concrete Plex page Adapter.
4. `pip-view.js` creates the PiP View Module.
5. `pip-controller.js` creates the lifecycle/controller Module.
6. `pip-page.js` enforces the one-load guard and starts the controller.

The globals are deliberately small and explicit. There is no generated runtime artifact to audit.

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

### PiP View Module

`PlexLyricsPipView.create(pipWindow, source, handlers, preferences)` owns the PiP document, CSS, accessibility, event wiring, presentation state, rating picker, line reconciliation, compact-height measurement, and smooth lyric scrolling. Its Interface is `mount`, `render`, `applyPreferences`, `closeRatingPicker`, `measureCompactControllerHeight`, `resize`, `syncVolumeRangeLength`, and `teardown`. `resize` updates the responsive layout, lyric sizing, volume geometry, and active-line position together.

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

The extension reads playback and lyrics from the Plex Host Page and operates Plex's existing controls. It stores the expanded PiP size, lyric font size, lyric visibility, and media-control mode in Plex Web origin local storage. Queue contents stay outside the extension's scope.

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
