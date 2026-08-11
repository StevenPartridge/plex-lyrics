# Architecture review for 2.14

## Baseline

The known-good product baseline was version 2.13 in `build/marketplace/20260811025604/`. Before refactoring:

- all 10 existing automated tests passed;
- JavaScript and packaging syntax passed;
- both baseline archives passed `unzip -t`;
- a fresh package matched every unpacked baseline file;
- Firefox `web-ext lint` reported zero errors, warnings, or notices;
- the browser harness captured expanded, compact, and rating-open states;
- browser interaction confirmed raw rating values 1/5/9/10, half-star clearing, 384→0 song-change scroll reset, and continuing active-line tracking.

The expanded and compact post-refactor captures were byte-identical to their 2.13 baseline PNGs.

## Findings

The 2,277-line `pip-page.js` mixed Plex discovery, synthetic input, private React lyric extraction, state, scheduling, lifecycle, CSS, document construction, rendering, accessibility, and event handling. Shared closure state made the most fragile behavior difficult to reach through stable Interfaces.

The deepest risks were:

- rating coordinates accidentally following the transformed 1000×1000 slider thumb;
- controls becoming stale during Plex hover/rerender behavior;
- continuous `aria-valuenow` mutations resetting the update debounce;
- stale lyrics arriving after now-playing metadata changed;
- smooth scroll work surviving track reset or PiP teardown;
- browser-specific manifest fields or unintended files leaking into packages.

## Accepted refactors

1. **Concrete Plex page Adapter** — owns selectors, snapshots, synthetic host interactions, relevant mutations, rating geometry, and Lyrics Snapshot extraction. Its small Interface creates leverage and selector locality.
2. **PiP View Module** — owns exact CSS/DOM, accessibility, view events, rating presentation, line reconciliation, compact measurement, and scroll animation. Pixel identity demonstrates behavior preservation.
3. **Lifecycle/controller Module** — owns preferences, expanded size, PiP lifecycle, scheduling, and coordination. Fake source and View Adapters make teardown and migration deterministic to test.
4. **Pure core Module** — owns stable calculations and Lyrics Snapshot signatures with no DOM knowledge.
5. **Thin bootstrap** — retains only the one-load guard and composition startup.

Each major Module passes the deletion test: removing it would spread Plex knowledge, visual state, or timer/lifecycle ordering back across callers and tests.

## Rejected alternatives

- **Framework or runtime bundler:** no demonstrated product or testing benefit; generated output would reduce store reviewability.
- **One file per control:** shallow Interfaces would fragment tightly coupled layout and accessibility rules.
- **Separate CSS Module:** it would expose little more than a string or URL and add packaging concerns.
- **Generic DOM/event wrappers:** they mirror native calls and fail the deletion test.
- **Universal lyrics/media provider Interface:** Plex is the only provider; another abstraction would be hypothetical.
- **Event bus or global store:** one PiP session has local coordination state, so indirection adds no leverage.

## Verification outcome

The refactor passed 13 tests before tooling expansion, pixel-identical expanded and compact comparisons, interactive rating/track-change browser checks, Firefox lint, package integrity, and intended-file inspection. The final workflow expands this to unit, lifecycle, harness-contract, packaging, security-scope, and reproducibility checks through `npm run verify`.

## Remaining risks

- Plex selectors and private React fiber shapes can change without notice.
- Real Plex can replace rating controls at timing points not represented by the deterministic fixture.
- Document Picture-in-Picture resizing and optional host-permission UX vary across Firefox/Zen and Chrome versions.
- Automated harnesses cannot prove trusted-user-gesture handling or every real Plex playback state.

These risks require the manual Plex smoke checks in `docs/release-checklist.md`; they do not justify broader permissions or speculative abstractions.
