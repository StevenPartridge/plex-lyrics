# Release checklist

## Open polish before the next release

- [ ] Shorten wordy control labels and instructions, especially in the small display menu. Keep the video opt-in and data sharing clear.
- [ ] Review music video matches and transitions on real Plex playback in Chrome and Firefox/Zen. Check wrong recordings, audible starts before handoff, slow buffering, blocked autoplay and **Return to Plex**.

## Preflight

- [ ] Work on the intended release branch and inspect `git status`.
- [ ] Confirm unrelated or dirty user changes are preserved.
- [ ] Read the product guardrails in `AGENTS.md` and relevant ADRs.
- [ ] Install exactly from the lockfile with `npm ci`.
- [ ] Confirm no debug profiles, recorders, screenshots, traces, or diagnostics are staged.

## Version and metadata

- [ ] Choose a version higher than the current manifest and the last store upload. Move the relevant Unreleased notes into the new entry in `CHANGELOG.md`. Update the README development status, privacy disclosures and marketplace copy.
- [ ] Leave the version bump to `npm run release -- <new-version>`; `manifest.json` remains the only release-version source.
- [ ] Do not copy the release version into `package.json`.

## Automated verification

- [ ] Run `npm run release -- <new-version>` with no errors, Firefox warnings, or notices. It rejects reused versions, bumps the manifest, and runs the complete `verify` workflow. If verification fails, it restores the manifest when no concurrent edit occurred; fix the failure and retry the same command.
- [ ] Record the reported timestamped build directory.
- [ ] Confirm both ZIP filenames use the manifest version.
- [ ] Confirm `unzip -p <firefox-zip> manifest.json` contains the new version. Hand off the Firefox ZIP for Mozilla, its version, and the successful build directory. Only archives from the successful release run are publishable.
- [ ] Confirm the reproducibility assertion passes.

## Visual harness

- [ ] Compare expanded 320×600 output with the known-good baseline.
- [ ] Compare compact controller output and restored expanded size.
- [ ] Resize the harness through 96 × 96, 160 × 160, 240 × 320, 320 × 320, 320 × 600, and 480 × 160. Check transport targets, active-line visibility, and text scaling in each layout.
- [ ] Use Minimal and Hide controls, then restore Auto. Check A−/A+ in a tiny window and verify the menu remains reachable with controls hidden.
- [ ] Close and reopen PiP at a small saved size. Check native minimum dimensions in Chrome and Firefox/Zen separately from the harness.
- [ ] Check the close leaf, bottom dock, rating-open state, no-lyrics state, and artwork at 240 px wide.
- [ ] Exercise track reset and continuing active-line scroll.
- [ ] Use the harness Browse Plex control, wait at least ten seconds, then focus PiP and confirm lyrics resume.
- [ ] Check keyboard focus, half-star selection, seek keys, and readable empty states.

## Manual Plex smoke test

- [ ] Temporarily install the Firefox/Zen package and enable `Access your data for https://app.plex.tv` if prompted.
- [ ] Temporarily install the Chrome package.
- [ ] On real Plex playback, test open/focus/close, song changes, timed/plain/no/error lyrics, lyric seeking, transport, progress, volume/mute, rating, compact/expanded sizing, and persisted preferences.
- [ ] Return to Plex and browse its queue or playlists without lyrics reopening, including in controller-only mode. Switch tabs, focus another application, and return to PiP to check all resume paths in each browser.
- [ ] Confirm ordinary lyrics playback makes no extension network requests and leaves Plex’s queue UI alone.
- [ ] Enable queued music videos. Confirm TheAudioDB receives only artist and title or artist alone. A direct hit bypasses Wikidata. For a miss, check Wikidata receives only a public artist ID and YouTube oEmbed receives only a video URL. Check a fallback match plays, shows once in history with its source, and exports with the original search attempts. With skipping on, a failed fallback request must leave Plex playing. Disable the option and confirm catalog requests stop.
- [ ] Check **Skip songs without videos** with two misses between matches. Verify Up next, forward progress in Plex order, and cancellation during a lookup.
- [ ] Export video history in Zen and Chrome. Verify the JSON includes the checks and curation prompt and PiP stays open.

## Git handoff

- [ ] Review the complete branch diff adversarially.
- [ ] Commit only source, tests, tooling, and documentation.
- [ ] Leave a clean working tree; do not commit `build/`.
- [ ] Push or open a PR only when explicitly requested.
