# Repository instructions

Read `CONTEXT.md`, `docs/architecture.md`, the relevant files under `docs/adr/`, and `docs/architecture-review-2.14.md` before changing runtime behavior.

## Product guardrails

The current Plex Lyrics PiP UX is intentional. Preserve layout, copy, sizing, transitions, touch targets, rating interaction, lyric scrolling, and compact/expanded behavior unless asked.

Keep the extension limited to `https://app.plex.tv/*`. Follow [ADR 0006](docs/adr/0006-prepare-videos-from-the-loaded-plex-queue.md) for Up next and video matching. While PiP is open, read only the current entry and up to three already-loaded successors. Never open, close, flash, or toggle Plex's queue, move focus or scroll, or request data to discover the next song.

Require session opt-in for catalog requests, YouTube embeds and match history, and separate opt-in for skipping. Do not add self-hosted Plex permissions, analytics, external lyric fetching, broader queue inspection or other data transmission without explicit approval.

Preserve dirty user changes. Inspect `git status` and the relevant diff before editing, stage only intended files, and never reset or overwrite unrelated work.

## Developer workflow

- Use Node 22+ and `npm ci`. Run `npm test` for units and `npm run harness` for seam regressions.
- Run `npm run preview` and open [the local harness](http://127.0.0.1:4173/tests/pip-harness.html?reset) for visual checks.
- Run `npm run verify` for all checks. For packaging alone use `npm run build`, `npm run build:chrome` or `npm run build:firefox`. Development builds preserve the manifest version and write to ignored `build/marketplace/<UTC timestamp>/`.

Only for release or publishable-build requests, follow `docs/release-checklist.md`. Add the changelog entry, then run `npm run release -- <new-version>` to advance `manifest.json` (the only version source) once and verify both packages. Hand off only that successful run’s ZIPs with version and paths.

After temporarily loading Firefox or Zen, the user may need to enable the optional site permission named `Access your data for https://app.plex.tv` before the content scripts can run.

## Generated and local files

Do not commit `build/`, `node_modules/`, `.debug-profile/`, `web-ext-artifacts/`, browser profiles, screenshots, traces, recordings, temporary fixtures, or debug probes. Remove `console` instrumentation, test hooks, recorders, and stale diagnostics before release.

## Fragile Plex seams

Changes to any of these areas require focused regression tests and a rendered harness comparison:

- global mutation filtering and the independent 500 ms refresh;
- Plex selector or stale-control discovery;
- rating hover expansion, visible-container coordinates, transformed slider thumbs, and raw 0–10 values;
- exact half-star read, write, toggle-to-clear, and persistence behavior;
- late lyric arrival, private React timestamp extraction, active-line signatures, and 0.5-second seek lead;
- track-change reset-to-top and scroll-animation cancellation;
- PiP open, resize, pagehide, close, and preference migration;
- queue order, video consent, catalog matching, playback handoff, skipping, and cancellation;
- Firefox/Chrome manifest projections and packaged runtime file lists.

## Commits

Use small, reviewable commits with an imperative Conventional Commit-style subject such as `test:`, `refactor:`, `build:`, `docs:`, or `chore:`. Do not commit generated archives. Do not push or create a pull request unless the user asks.

## Project references

Use [GitHub Issues](docs/agents/issue-tracker.md) for `StevenPartridge/plex-lyrics`, the default [five triage roles](docs/agents/triage-labels.md), and the [single-context domain guide](docs/agents/domain.md).
