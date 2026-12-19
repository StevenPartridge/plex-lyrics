# Native browser smoke test

Make one private copy of the record below per browser and build. Use an isolated browser profile, a test Plex account and tracks you can rate or skip. Keep the completed copy beside the verified ZIPs under ignored `build/`. Leave a row **Unrun** if the browser, account, test data or consent is unavailable.

## Before testing

1. Start with one successful `npm run verify` directory. Read the version in its projected manifest and the digest in `SHA256SUMS`. Record `git rev-parse HEAD` from the matching checkout and note any local edits included at build time.
2. In Chrome, open `chrome://extensions`, enable Developer mode and load the unpacked `chrome/` directory. For Firefox or Zen, use **Load Temporary Add-on** in `about:debugging` with the Firefox ZIP. Check site access to `https://app.plex.tv` and reload Plex Web. Keep optional video permissions off initially.
3. Start local music playback on [Plex Web](https://app.plex.tv/). Choose a short queue with timed, plain and missing lyrics. Open the browser's network monitor before clicking **Lyrics PiP**. Distinguish ordinary Plex traffic and artwork from extension-initiated requests.

For offline practice, run `npm run preview`. The [visual harness](http://127.0.0.1:4173/tests/pip-harness.html?reset) uses an iframe. Its [queue demo](http://127.0.0.1:4173/tests/pip-harness.html?reset&queue) simulates the queue, provider responses and video. Only record a native pass from real Plex Web and Document Picture-in-Picture.

## Compatibility record

| Field | Value |
| --- | --- |
| Date and tester | |
| Browser and version | |
| Operating system and version | |
| Plex Web version | |
| Extension version, source commit and build directory | |
| Package filename and SHA-256 | |
| Native minimum size and input devices | |
| Known limitations and follow-up | |

Use **Pass**, **Fail**, **Blocked** or **Unrun** for each row. Record reproducible failures with the window size, action and observed result. Use only hostnames for network notes. Omit song details, account identifiers, server addresses, request URLs, tokens, exported history and network captures.

| Check | Expected behavior | Result and notes |
| --- | --- | --- |
| PiP lifecycle | A user click opens one window. A second click focuses it. Try the extension's close control and the native window close button separately. Reopen and check saved preferences. | Unrun |
| Layout and input | Resize to the native minimum. Try Auto, Minimal, Hide controls and controller-only mode. Restore lyrics and expanded size. Check pointer, keyboard and touch if available. | Unrun |
| Playback | Pause, resume, seek, change volume, mute, unmute and change tracks from PiP. Confirm each on Plex. | Unrun |
| Lyrics | Check late arrival, timed sync, plain text and missing lyrics. Seek from a timed line and confirm the half-second lead. Change songs while scrolling and check the new song starts at the top. | Unrun |
| Browsing | Browse Plex for ten seconds with its lyrics closed. Verify playback still updates. Focus PiP or leave the Plex tab to resume lyrics. | Unrun |
| Rating | Use a test track. Set 0.5, 2.5, 4.5 and 5 stars. Revisit the track to confirm persistence. Select the same rating to clear it. Restore the original rating. | Unrun |
| Queue and network | Confirm Up next follows loaded shuffle order. Verify the queue panel, focus and scroll stay untouched. Record destinations with videos off. Expect no catalog or embed loads. | Unrun |

## Optional video checks

Proceed only with permission to share test metadata and load third-party content. Check destinations against the [privacy policy](marketplace.md#privacy-policy). Start each run with matching, saving and skipping off.

| Check | Expected behavior | Result and notes |
| --- | --- | --- |
| Firefox and Zen permission | Deny sharing and verify lyrics still work. Grant with the toolbar button. Confirm granting alone sends nothing. Revoke during a later video test and check Plex resumes. | Unrun |
| Matching and network | Enable videos in Display settings. Record destinations for direct matches, fallback and misses. Confirm no overlapping audio or playback of an unselected prediction. | Unrun |
| Handoff | Test a match, a miss and the end of a queue. Check sound, controls, attribution and a blocked autoplay gesture. Verify **Return to Plex** and small-window fallback. | Unrun |
| Cancellation | Change selection, disable videos and close PiP during separate lookups. Check requests stop, the local output is restored and no late player appears. | Unrun |
| Skipping | Enable separately on a test queue with two misses followed by a match. Confirm order and single advances. Service failures must leave playback with Plex. Disable skipping and check normal order. | Unrun |
| History | Verify saving starts off. Enable it for fresh checks, disable videos, then review and export all and missing checks. Confirm PiP stays open. Cancel clearing, then clear only the test profile's records and reopen. | Unrun |

Remove the temporary extension and discard private test downloads when finished. Use the [release checklist](release-checklist.md) for additional distribution checks.
