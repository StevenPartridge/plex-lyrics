# Contributing

Plex Lyrics PiP is intentionally small and store-reviewable. Preserve the current UX and validate changes at the deepest relevant Module Interface.

## Setup

Requirements:

- Node.js 22 or newer;
- npm 10 or newer;
- `zip` and `unzip`;
- Python 3 for the local visual preview;
- Chrome 116+ and Firefox/Zen 151+ for manual extension smoke tests.

Install the pinned developer dependency:

```sh
npm ci
npx playwright-core install --only-shell chromium
```

## Commands

```sh
npm run lint            # syntax, manifest order, shell syntax, debug-probe scan
npm test                # core, status, controller, queue, video, and release tests
npm run harness         # rating, lyrics, scheduler, and harness-contract regressions
npm run test:browser    # offline Chromium network, player geometry and IndexedDB checks
npm run preview         # uncached visual fixture on localhost:4173
npm run build           # Firefox and Chrome packages
npm run verify          # every release-grade automated check
```

To render the visual harness:

```sh
npm run preview
```

Then open [the visual harness](http://127.0.0.1:4173/tests/pip-harness.html?reset=1&width=320&height=600). Capture the expanded and compact states before and after any View change. Exercise rating values 0.5, 2.5, 4.5, and 5; the Plex fixture must record raw 1, 5, 9, and 10.

Use Browse Plex to check that its lyrics panel stays closed until PiP gains focus or the host tab loses focus. At widths below 320 px, the open rating picker temporarily replaces the lyrics tools so compact playback controls stay in place.

The GitHub Actions workflow runs `npm run verify` on Node 22 and 24 for pushes and pull requests. It uses read-only repository access and does not publish packages.

## Change discipline

- Read `CONTEXT.md`, `docs/architecture.md`, and relevant ADRs first.
- Inspect and preserve existing dirty work.
- Add a regression test when changing a fragile Plex seam.
- Do not broaden host permissions or add data transmission without explicit approval.
- Remove debug instrumentation before running full verification.
- Keep commits focused and do not commit generated build output.

## Versions and builds

`manifest.json` is the only release-version source. Use `npm run verify` for development checks and reproducible browser packages. For an authorized release, follow the [release checklist](docs/release-checklist.md), add the changelog entry and let `npm run release -- <new-version>` advance the manifest and verify both archives.

Firefox/Zen users may need to enable `Access your data for https://app.plex.tv` after temporary installation.
