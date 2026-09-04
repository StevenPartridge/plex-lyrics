# Release checklist

## Preflight

- [ ] Work on the intended release branch and inspect `git status`.
- [ ] Confirm unrelated or dirty user changes are preserved.
- [ ] Read the product guardrails in `AGENTS.md` and relevant ADRs.
- [ ] Install exactly from the lockfile with `npm ci`.
- [ ] Confirm no debug profiles, recorders, screenshots, traces, or diagnostics are staged.

## Version and metadata

- [ ] Update `manifest.json` exactly once to the target version.
- [ ] Update `CHANGELOG.md` and any marketplace release copy.
- [ ] Do not copy the release version into `package.json`.

## Automated verification

- [ ] Run `npm run verify` with no errors, Firefox warnings, or notices.
- [ ] Record the reported timestamped build directory.
- [ ] Confirm both ZIP filenames use the manifest version.
- [ ] Confirm the reproducibility assertion passes.

## Visual harness

- [ ] Compare expanded 320×600 output with the known-good baseline.
- [ ] Compare compact controller output and restored expanded size.
- [ ] Check the close leaf, bottom dock, rating-open state, 240 px minimum width, no-lyrics state, and artwork.
- [ ] Exercise track reset and continuing active-line scroll.
- [ ] Use the harness Browse Plex control, wait at least ten seconds, then focus PiP and confirm lyrics resume.
- [ ] Check keyboard focus, half-star selection, seek keys, and readable empty states.

## Manual Plex smoke test

- [ ] Temporarily install the Firefox/Zen package and enable `Access your data for https://app.plex.tv` if prompted.
- [ ] Temporarily install the Chrome package.
- [ ] On real Plex playback, test open/focus/close, song changes, timed/plain/no/error lyrics, lyric seeking, transport, progress, volume/mute, rating, compact/expanded sizing, and persisted preferences.
- [ ] Return to Plex and browse its queue or playlists without lyrics reopening, including in controller-only mode. Switch tabs, focus another application, and return to PiP to check all resume paths in each browser.
- [ ] Confirm no Up Next UI, new network request, analytics, or broader host access appears.

## Git handoff

- [ ] Review the complete branch diff adversarially.
- [ ] Commit only source, tests, tooling, and documentation.
- [ ] Leave a clean working tree; do not commit `build/`.
- [ ] Push or open a PR only when explicitly requested.
