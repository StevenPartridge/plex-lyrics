# Changelog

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
