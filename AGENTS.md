# Repository instructions

Read `CONTEXT.md`, `docs/architecture.md`, the relevant files under `docs/adr/`, and `docs/architecture-review-2.14.md` before changing runtime behavior.

## Product guardrails

The current Plex Lyrics PiP UX is intentional. Do not casually redesign its layout, copy, sizing, transitions, touch targets, rating interaction, lyric scrolling, or compact/expanded behavior. The extension is limited to `https://app.plex.tv/*`; do not add self-hosted Plex permissions, analytics, external lyric fetching, or other data transmission without explicit approval. The opt-in DJ may read already-loaded local playback queue metadata only as scoped in `docs/adr/0006-seamless-local-dj-queue.md`. Never open, close, flash, or toggle Plex's queue, move focus/scroll, or request data to discover a successor. Broader queue inspection requires explicit approval.

Preserve dirty user changes. Inspect `git status` and the relevant diff before editing, stage only intended files, and never reset or overwrite unrelated work.

## Developer workflow

- Install pinned tooling with `npm ci` using Node 22 or newer.
- Run unit tests with `npm test`.
- Run harness/seam regressions with `npm run harness`.
- Serve `tests/pip-harness.html` from the repository root for visual checks, for example with `python3 -m http.server 4173 --bind 127.0.0.1`.
- Run the complete release-grade workflow with `npm run verify`.
- Package both browsers with `npm run build`, or one browser with `npm run build:chrome` / `npm run build:firefox`.

For a release or publishable-build request, follow `docs/release-checklist.md` and run `npm run release -- <new-version>`. Add the matching changelog entry first; the command advances `manifest.json` exactly once and verifies both browser packages. Hand off only the ZIPs from that successful run, with their version and paths. Ordinary `build` and `verify` runs preserve the version and produce development packages.

`manifest.json` is the only release-version source. Packaging projects that manifest into browser-specific variants and writes ignored output below `build/marketplace/<UTC timestamp>/`.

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
- Firefox/Chrome manifest projections and packaged runtime file lists.

## Commits

Use small, reviewable commits with an imperative Conventional Commit-style subject such as `test:`, `refactor:`, `build:`, `docs:`, or `chore:`. Do not commit generated archives. Do not push or create a pull request unless the user asks.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `StevenPartridge/plex-lyrics`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default five-role label vocabulary. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repository with root `CONTEXT.md` and `docs/adr/`. See `docs/agents/domain.md`.
