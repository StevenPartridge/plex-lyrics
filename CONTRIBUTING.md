# Contributing

Plex Lyrics PiP is intentionally small and store-reviewable. Preserve the current UX and validate changes at the deepest relevant Module Interface.

## Setup

Requirements:

- Node.js 22 or newer;
- npm 10 or newer;
- `zip` and `unzip`;
- Chrome 116+ and Firefox/Zen 151+ for manual extension smoke tests.

Install the pinned developer dependency:

```sh
npm ci
```

## Commands

```sh
npm run lint            # syntax, manifest order, shell syntax, debug-probe scan
npm test                # core, status, controller, sizing, and lifecycle tests
npm run harness         # rating, lyrics, scheduler, and harness-contract regressions
npm run build           # Firefox and Chrome packages
npm run verify          # every release-grade automated check
```

To render the visual harness:

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

Then open `http://127.0.0.1:4173/tests/pip-harness.html?reset=1&width=320&height=600`. Capture the expanded and compact states before and after any View change. Exercise rating values 0.5, 2.5, 4.5, and 5; the Plex fixture must record raw 1, 5, 9, and 10.

## Change discipline

- Read `CONTEXT.md`, `docs/architecture.md`, and relevant ADRs first.
- Inspect and preserve existing dirty work.
- Add a regression test when changing a fragile Plex seam.
- Do not broaden host permissions or add data transmission without explicit approval.
- Remove debug instrumentation before running full verification.
- Keep commits focused and do not commit generated build output.

## Versions and builds

Change only `manifest.json` when setting a release version. The private `package.json` version is intentionally not a product version. Run `npm run verify`; successful output names the timestamped directory containing both browser archives. Repeated builds from identical source produce identical ZIP hashes.

Firefox/Zen users may need to enable `Access your data for https://app.plex.tv` after temporary installation.
