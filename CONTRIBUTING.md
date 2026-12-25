# Contributing

Plex Lyrics PiP is intentionally small and store-reviewable. Preserve the current UX and validate changes at the deepest relevant Module Interface.

## Setup

- Node.js 22.18 or later in the 22 series, or Node.js 24+
- npm 10+
- `zip` and `unzip`
- Chrome 116+ and Firefox/Zen 151+ for manual extension smoke tests.

Install the pinned development tools and headless browser.

```sh
npm ci
npx playwright-core install --only-shell chromium
```

## Commands

```sh
npm run lint            # ESLint, manifest order, shell syntax and debug-probe scan
npm test                # core, status, controller, queue, video, and release tests
npm run harness         # rating, lyrics, scheduler, and harness-contract regressions
npm run test:browser    # offline Chromium network, player geometry and IndexedDB checks
npm run preview         # uncached visual fixture on localhost:4173
npm run build           # Firefox and Chrome packages
npm run verify          # every release-grade automated check
```

The loopback preview serves only the visual harness, its offline queue fixture and the shared runtime scripts. To start it, run the following command.

```sh
npm run preview
```

Then open [the visual harness](http://127.0.0.1:4173/tests/pip-harness.html?reset=1&width=320&height=600). Capture the expanded and compact states before and after any View change. Exercise rating values 0.5, 2.5, 4.5, and 5; the Plex fixture must record raw 1, 5, 9, and 10.

Use Browse Plex to check that its lyrics panel stays closed until PiP gains focus or the host tab loses focus. At widths below 320 px, the open rating picker temporarily replaces the lyrics tools so compact playback controls stay in place.

The GitHub Actions workflow uses `npm ci --engine-strict` and runs `npm run verify` on the minimum supported Node release and on Node 24. It uses read-only repository access and does not publish packages.

## Dependency review

Review weekly Dependabot proposals for npm and GitHub Actions. Check repository advisory alerts and run `npm audit` when reviewing updates, including development tools. Record any outstanding advisory, its impact and the next action in a tracking issue. Inspect the lockfile diff and integrity entries, keep actions pinned by commit, and require a green verification matrix before merging.

The [npm overrides](package.json) target specific versions of Cheerio and Multimatch used by `web-ext lint`. When either changes, check `npm ls css-what parse5 minimatch domutils` and remove overrides that upstream has made unnecessary. Forcing `domutils` 4 into Cheerio 1.2.0 breaks HTML scanning because its selector engine still calls `isTag`. Track [Cheerio’s dependency update](https://github.com/cheeriojs/cheerio/issues/5852) for a compatible fix.

## Change discipline

- Read `CONTEXT.md`, `docs/architecture.md`, and relevant ADRs first.
- Inspect and preserve existing dirty work.
- Review any change to the manifest script list alongside the allowlist in `scripts/runtime.mjs`. Mirror the shared script order in `tests/pip-harness.html`. Packaging copies only the scripts in the validated browser projection.
- Add a regression test when changing a fragile Plex seam.
- Do not broaden host permissions or add data transmission without explicit approval.
- Remove debug instrumentation before running full verification.
- Keep commits focused and do not commit generated build output.

## Versions and builds

`manifest.json` is the only release-version source. Use `npm run verify` for development checks and reproducible browser packages. For an authorized release, follow the [release checklist](docs/release-checklist.md), add the changelog entry and let `npm run release -- <new-version>` advance the manifest and verify both archives.

Firefox/Zen users may need to enable `Access your data for https://app.plex.tv` after temporary installation.
