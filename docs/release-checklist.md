# Release checklist

## Preflight

- [ ] Work on the intended release branch and inspect `git status`.
- [ ] Confirm unrelated or dirty user changes are preserved.
- [ ] Read the product guardrails in `AGENTS.md` and relevant ADRs.
- [ ] Install exactly from the lockfile with `npm ci`.
- [ ] Confirm no debug profiles, recorders, screenshots, traces, or diagnostics are staged.

## Version and metadata

- [ ] Choose a version higher than the current manifest and the last store upload. Add its entry at the top of `CHANGELOG.md` and update any marketplace release copy.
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
- [ ] Test Heart and Puck, extra built-in choices, and a system voice. During cold generation and canceled/late intros, music must keep playing; only audio already decoded at the song start may acquire an automatic pause. Check immediate preparation of four authored successors or three outgoing links plus two generics, one final-30-second refill after ongoing work finishes, continued warming after one failed clip, bounded decoded cache reuse while the worker is busy, voice changes, seek/next/disable/close during preparation and audio, and correct resume position.
- [ ] Check Every eligible song, Every few songs (two skipped song changes after actual speech starts), and Only songs or artists with intros (saved song > saved artist > bundled song). Cold/failed attempts must leave the next boundary eligible. Check Preview independently, preference reload/storage sync, and the separate hour/half-hour switch without consuming or rerolling clock chances.
- [ ] In both song/artist editors, Hear draft must speak unsaved text verbatim in the chosen built-in/system voice, including with DJ off and playing/paused music. Verify no persistence until Save, a stable captured target across metadata changes, empty/over-limit feedback, Plex volume matching (60% without a meaningful snapshot), and deliberate mute/zero-volume skipping. Stop/edit/menu dismissal/Cancel/Save/Remove/voice/transport/seek/disable/close must invalidate pending and playing drafts; stale generation cannot play later. Keep random Preview intro and fixed Test voice independent, and preserve automatic rotations and clock chances.
- [ ] Skip intro appears only for automatic speech, including pending system startup. Check decoded playback, repeated Skip, completion/error/start-timeout races, disable/close, and replacement runs. Resume only DJ's unchanged owned pause; native/PiP transport, pause, seeking, identity/source/position changes must win. Preserve DJ opt-in and frequency, and keep Preview/Test voice/Hear draft Stop independent. Render small/large menus; use Enter/Space, check focus on active-intro exit and hidden-controls reachability. Frequency/voice precede the script disclosure; closing that level or Escape cancels draft playback/stale generation, preserves unsaved target/text, and returns focus safely.
- [ ] In loopback DJ Script Studio, load both albums (13 tracks/39 bits and 16 tracks/45 bits), render full-song/interlude editors, and audition track/variant order through a local voice. Check Stop and edits/selection/voice/tab-hide cancellation without Plex controls or draft writes. Use a disposable fixture for album/track CRUD, ordering, aliases, spoken forms, source notes, import/export/Undo and revision conflicts; keep it out of the shipping catalogue. Explicit placeholders must preview/synthesize the same text while canonical metadata remains the lookup key. Preserve generic/time blocks and the 84 existing bits.
- [ ] Verify bundled speech asset checksums and matching JS/WASM; include notices and corresponding third-party source materials in the store source submission. Confirm there are no external model/CDN/analytics requests and both archives remain below Firefox’s 200 MB upload limit.

## Manual Plex smoke test

- [ ] Temporarily install the Firefox/Zen package and enable `Access your data for https://app.plex.tv` if prompted.
- [ ] Temporarily install the Chrome package.
- [ ] On real Plex playback, test open/focus/close, song changes, timed/plain/no/error lyrics, lyric seeking, transport, progress, volume/mute, rating, compact/expanded sizing, and persisted preferences.
- [ ] Return to Plex and browse its queue or playlists without lyrics reopening, including in controller-only mode. Switch tabs, focus another application, and return to PiP to check all resume paths in each browser.
- [ ] Confirm no Up Next UI, external network request, analytics, or broader host access appears. Speech asset reads must remain inside the packaged extension.
- [ ] With DJ enabled, verify the source-backed local queue seam can prepare a full outgoing/incoming link while the queue stays closed and focus/scroll/playback stay untouched. Reorder/shuffle/skip, change the outgoing song, and try missing/late metadata: speech must match the actual transition or safely fall back/skip. Check same-artist stories, saved overrides and clock composition without duplicate names. With DJ off, no queue read should occur. Record the live Plex build; public source evidence and synthetic fixtures alone do not prove its private React tree is unchanged.

## Git handoff

- [ ] Review the complete branch diff adversarially.
- [ ] Commit only source, tests, tooling, and documentation.
- [ ] Leave a clean working tree; do not commit `build/`.
- [ ] Push or open a PR only when explicitly requested.
