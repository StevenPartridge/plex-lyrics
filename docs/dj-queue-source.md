# Seamless DJ queue source

The reader is grounded in the public [Plex Web 4.163.0 client bundle](https://app.plex.tv/desktop/js/main-8792-0fadf59092c873ab638b-plex-4.163.0-8246fd2.js), retrieved from the [official desktop entry point](https://app.plex.tv/desktop/) on 2026-11-23. The bundle SHA-256 was `bdb3e4ce5d49b5eb6be48e11a4aea0f33a357561f8bf1e1303d31255f701cd97`. Temporary downloaded source is excluded from the repository and packages.

The relevant webpack modules establish the following contract:

| Evidence | Read-only contract |
| --- | --- |
| 29606, 52746, 31017 | The audio/video playback state is `state.ui.audioVideoPlayer`; its `playQueue` is an existing nested state object. |
| 37140 | Plex resolves an offset from `playQueue.currentIndex` into the ordered `playQueue.playQueueItems` entity-ID array, with repeat wrapping. Shuffle is reflected in this order. |
| 23498, 84074 | Queue items are under `state.entities.playQueueItems`; each item's `metadataItem` references `state.entities.metadataItems`. |
| 57491, 28510 | The queue exposes `playQueueSelectedItemID`, `currentIndex`, `length`, `isUpdatePending`, and `repeat`; current index derives from the selected queue item. |
| MediaSession metadata assignment | Track title is `metadata.title`; artist is `metadata.originalTitle || metadata.grandparentTitle`. The adapter uses the same artist precedence. |
| App render and player controls | The app renders a React Redux Provider with the app store, and playback renders `data-testid="playerControlsContainer"`. Plex also nests a position-only store Provider; unrecognized ancestor stores must be skipped. |

The adapter walks at most 80 `return` ancestors from the connected playback control, inspecting only `memoizedProps.store`. It calls only `getState`, never dispatch, selectors with side effects, model methods, network, or arbitrary object traversal. It continues past unrelated stores, then reads only the listed playback fields and the current/next referenced entities. It returns a copied title/artist pair, retaining no store, entity map, queue ID, token, or full queue snapshot.

Current queue metadata must match MediaSession title/artist, and both selected item IDs must be present and equal. Closed/loading players, repeat-one, pending queue updates, missing/invalid indexes, absent names/entities, advertisements, and non-track items yield no prediction. The reader wraps only when repeat is enabled and the entire queue is loaded; it never infers a successor outside a partial loaded window.

The DJ calls this seam only with DJ enabled and a built-in speaker being prepared, at most twice per second between explicit track/voice/preferences resets. A changed successor cancels the obsolete background pass. No queue data chooses a spoken song: automatic selection rebuilds text from actual observed previous/current metadata and requires an exact decoded text/voice cache hit, then rechecks the concrete playing media before pausing. A stale queue prediction cannot name a different incoming song.

The former implementation survives in local unreachable Git blob `05187c19b4aeffdc2e5598e6887601156c4cd905`: `scheduleQueueInspection` clicked the queue button and `completeQueueInspection` reopened lyrics after sampling visible queue rows. That changes the user's panel and causes the rejected flash. None of those actions or UI elements are restored.

Tests use minimal fixtures of these real source contracts, including nested Providers, reorder/shuffle, repeat, missing IDs, partial windows and stale metadata. No live Plex tab or browser automation surface was exposed during this implementation, so attachment to the user's current React tree and real Plex playback remain manual smoke checks. Public source evidence supports the implemented contract; it does not prove every deployed Plex build exposes the same private state.

The orchestrating chat separately rendered the actual runtime and an ignored 2.27 (`1dedfcf`) baseline in its in-app browser. Expanded 320×600 screenshots matched visually; visible control labels and bounding rectangles were identical at 96×96, 160×160, 240×320, 320×320, 320×600, and 480×160. Expanded and compact screenshots were captured outside the repository. This comparison verifies presentation preservation, not a live Plex queue or generated-voice audition.

The 2.28 release workflow passed 200 unit tests and 24 harness regressions, speech provenance checks, exact package-file/host-scope checks, archive integrity, zero-error/warning/notice Firefox lint, and byte-reproducible Chrome/Firefox packaging. The successful output is `build/marketplace/20261123080926/`. An independent baseline comparison confirmed all 84 song bits and canonical identities/aliases are unchanged; the sole catalogue addition is the Presidents' concise spoken artist form.
