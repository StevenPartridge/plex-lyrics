# Release checklist

## Video and marketplace review before distribution

- [ ] Check the [listings](marketplace.md) against the final features and publish the [privacy policy](../PRIVACY.md). Open its public URL while signed out. Confirm the Chrome privacy form and Firefox data declarations match the published policy.
- [ ] Resolve the [Phase 7 release checks](marketplace.md#release-checks) before distributing embedded playback. Confirm YouTube accepts the opaque origin and Plex referrer, resolve Made for Kids checks and live stream handling, and review the isolated remote API script and consent flow against both stores’ policies. Reconcile the session opt-in guardrail with the remembered choice in ADR 0010. If embedded playback is removed, update the packages and disclosures together.
- [ ] Compare the [store galleries](marketplace.md#promotional-artwork) to native PiP. Prepare a working test account, accessible music library and [reviewer instructions](marketplace.md#reviewer-instructions) in the private submission fields.
- [ ] Verify **Play saved videos** defaults to off on a fresh install and on upgrade from session-only playback. Check both on and off survive closing PiP, reloading Plex and restarting the browser with the same extension installation. Confirm closing PiP stops embedded playback.
- [ ] Test optional website content permission on Firefox and Zen. Verify denial leaves lyrics working. Grant through the toolbar button, then enable videos in PiP. Revoke in `about:addons` and confirm playback returns to Plex and pending requests stop. Grant again and check the opt-in stays off.
- [ ] Check Display settings while video plays, including Minimal and Hidden modes. Nothing may cover the iframe. Check **Privacy & terms** and external links before opting in.

## Open polish before the next release

- [ ] Verify the **Browsing** and **Rating focus** rows in [native Firefox](browser-smoke.md#compatibility-record) even if videos are omitted. With offline test data in Firefox 151, clicking Pause after browsing left lyrics suspended. Pressing Enter after clicking a half star cleared the saved score while its picker was closed. Confirm both on real Plex.
- [ ] Check that display settings fit at compact sizes and explain remembered playback and data sharing.
- [ ] Review saved links and transitions on real Plex playback in Chrome and Firefox/Zen. Check album-specific entries, audible starts before handoff, slow buffering, blocked autoplay and **Return to Plex**.

## Preflight

- [ ] Work on the intended release branch and inspect `git status`.
- [ ] Confirm unrelated or dirty user changes are preserved.
- [ ] Read the product guardrails in `AGENTS.md` and relevant ADRs.
- [ ] Install exactly from the lockfile with `npm ci`, then run `npx playwright-core install --only-shell chromium`.
- [ ] Confirm no debug profiles, recorders, screenshots, traces, or diagnostics are staged.

## Version and metadata

- [ ] Choose a version higher than the current manifest and the last store upload. Move the relevant Unreleased notes into the new entry in `CHANGELOG.md`. Update the README development status, privacy disclosures and marketplace copy.
- [ ] Leave the version bump to `npm run release -- <new-version>`; `manifest.json` remains the only release-version source.
- [ ] Do not copy the release version into `package.json`.

## Automated verification

- [ ] Run `npm run release -- <new-version>` with no errors, Firefox warnings, or notices. It rejects reused versions, bumps the manifest, and runs the complete `verify` workflow. If verification fails, it restores the manifest when no concurrent edit occurred; fix the failure and retry the same command.
- [ ] Record the reported timestamped build directory.
- [ ] Confirm both ZIP filenames use the manifest version.
- [ ] For [Mozilla source submission](https://extensionworkshop.com/documentation/publish/source-code-submission/), confirm that the Firefox ZIP still contains the readable source unchanged, including `manifest.json`. Reassess the need for a separate source archive if packaging starts transforming files or Mozilla requests one.
- [ ] Confirm `unzip -p <firefox-zip> manifest.json` contains the new version. Hand off the Firefox ZIP for Mozilla, its version, and the successful build directory. Only archives from the successful release run are publishable.
- [ ] Confirm the two builds match under file creation masks 022 and 077. Check the two ZIPs against `SHA256SUMS` in the reported build directory with `shasum -a 256 -c SHA256SUMS`.

## Visual harness

- [ ] Compare expanded 320×600 output with the known-good baseline.
- [ ] Compare compact controller output and restored expanded size.
- [ ] Resize the harness through 96 × 96, 160 × 160, 240 × 320, 320 × 320, 320 × 600, and 480 × 160. Check transport targets, active-line visibility, and text scaling in each layout.
- [ ] Use Minimal and Hidden, then restore Auto. Check A−/A+ in a tiny window and verify the menu remains reachable with controls hidden.
- [ ] Close and reopen PiP at a small saved size. Check native minimum dimensions in Chrome and Firefox/Zen separately from the harness.
- [ ] Check the close leaf, bottom dock, rating-open state, no-lyrics state, and artwork at 240 px wide.
- [ ] Exercise track reset and continuing active-line scroll.
- [ ] Use the harness Browse Plex control, wait at least ten seconds, then focus PiP and confirm lyrics resume.
- [ ] Check keyboard focus, half-star selection, seek keys, and readable empty states.
- [ ] Compare the empty video library and the offline queue demo. Check the link editor at narrow widths. Save a link for later, then try Play now. Confirm the unlinked song in the demo stays in Plex.

## Manual Plex smoke test

Keep a [native compatibility record](browser-smoke.md) for each tested browser and build.

- [ ] Temporarily install the Firefox/Zen package and enable `Access your data for https://app.plex.tv` if prompted.
- [ ] Temporarily install the Chrome package.
- [ ] On real Plex playback, test open/focus/close, song changes, timed/plain/no/error lyrics, lyric seeking, transport, progress, volume/mute, rating, compact/expanded sizing, and persisted preferences.
- [ ] Return to Plex and browse its queue or playlists without lyrics reopening, including in controller-only mode. Switch tabs, focus another application, and return to PiP to check all resume paths in each browser.
- [ ] Confirm ordinary lyrics playback makes no catalog or video requests and leaves Plex’s queue UI alone.
- [ ] Open the video library with playback off. Add, search, edit and remove a test track. Export a backup, a blank template and a missing-video list. Verify **Export loaded tracks** includes only the current entry and up to three loaded successors, without Plex identifiers.
- [ ] Preview JSON and spreadsheet imports, including invalid rows, duplicates and a replacement. Apply changes, undo them and check stale writes across tabs. Verify no service receives a list or search request.
- [ ] Enable videos on an unlinked song with a linked successor. Confirm Up next checks the link locally and the YouTube API and player load only after Plex selects the linked song. Check consecutive linked songs use one player and only the current ID reaches YouTube.
- [ ] Check **Add music video**, **Save for later**, **Play now**, **Only this album**, **Change video** and **Remove**. Reorder the queue or remove an upcoming link and verify a stale link cannot play. Unlinked songs and embed failures must keep their place in Plex.
- [ ] Verify previous checks are absent on a new profile. With older test records, export and delete them in Zen and Chrome. Check only approved suggestions import. Confirm saved library links survive deleting old checks and new playback never writes history.

## Git handoff

- [ ] Review the complete branch diff adversarially.
- [ ] Commit only source, tests, tooling, and documentation.
- [ ] Leave a clean working tree; do not commit `build/`.
- [ ] Push or open a PR only when explicitly requested.
- [ ] Only after an authorized upload, update the [submission record](submissions.md) with the exact source commit and ZIP digest. Tag that source commit on confirmed publication when authorized.
