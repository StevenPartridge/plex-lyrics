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
- relevant mutation observation.

Production uses the Plex DOM Adapter; tests use deterministic fake host windows. That makes the Seam real without inventing a generic media-provider abstraction. Rating geometry always comes from the Visible Rating Surface, while pointer events are dispatched to Plex's gesture element and stale controls are reacquired during the gesture.

### PiP View Module

`PlexLyricsPipView.create(pipWindow, source, handlers, preferences)` owns the PiP document, exact CSS, accessibility, event wiring, presentation state, rating picker, line reconciliation, compact-height measurement, and smooth lyric scrolling. Its small Interface is `mount`, `render`, `applyPreferences`, `measureCompactControllerHeight`, `syncVolumeRangeLength`, and `teardown`.

The known-good CSS remains inside this Implementation so visual behavior and DOM behavior have strong locality. A separate stylesheet Module would be shallow and would add packaging concerns.

### Lifecycle/controller Module

`PlexLyricsPipController.create(hostWindow)` owns preferences, expanded-size migration, open/focus/close/pagehide behavior, resize scheduling, the 500 ms periodic refresh, debounced relevant-mutation updates, and coordination between the Adapter and View. Its public Interface is `start`, `open`, `close`, and `stop`.

`pip-page.js` is intentionally a thin bootstrap. The deletion test justifies it only as the one-load guard and composition root; it contains no domain behavior.

## Scheduling invariants

- The global observer watches only `class`, `aria-pressed`, `aria-selected`, and `data-selected` plus subtree changes.
- It does not watch `aria-valuenow`; Plex mutates playback position continuously and those changes previously starved lyric renders by repeatedly resetting the debounce timer.
- A separate 500 ms interval refreshes playback, metadata, volume, rating, and lyrics even when no relevant mutation occurs.
- The View updates controller state before returning early for an unchanged lyric signature.
- A changed now-playing identity cancels lyric scroll animation, closes the rating picker, and resets lyrics to the top before any new active line can scroll.

## Data and permission scope

The extension reads only state already present in the Plex Host Page and writes only through Plex's existing controls. It stores the expanded PiP size, lyric font size, and lyric visibility mode in local storage. It does not call `fetch`, open sockets, inspect a queue, or transmit listening data outside Plex.

The source manifest matches only `https://app.plex.tv/*`. Packaging removes Firefox-only fields for Chrome and removes Chrome-only fields for Firefox; it does not broaden the host scope.

## Verification

`npm run verify` checks source syntax, unit tests, harness contracts and seam regressions, both browser packages, exact runtime files, browser-specific manifests, prohibited debug/network code, archive integrity, Firefox lint, and byte reproducibility.

Visual verification uses `tests/pip-harness.html`. Compare the same expanded, compact, rating-open, and track-change scenarios before and after view changes.
