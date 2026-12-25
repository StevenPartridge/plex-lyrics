# Native browser smoke test

Make one private copy of the record below per browser and build. Use an isolated browser profile, a test Plex account and tracks you can rate and change. Keep the completed copy beside the verified ZIPs under ignored `build/`. Leave a row **Unrun** if the browser, account, test data or consent is unavailable.

## Before testing

1. Start with one successful `npm run verify` directory. Read the version in its projected manifest and the digest in `SHA256SUMS`. Record `git rev-parse HEAD` from the matching checkout and note any local edits included at build time.
2. In Chrome, open `chrome://extensions`, enable Developer mode and load the unpacked `chrome/` directory. For Firefox or Zen, use **Load Temporary Add-on** in `about:debugging` with the Firefox ZIP. Check site access to `https://app.plex.tv` and reload Plex Web. Keep optional video permissions off initially.
3. Start local music playback on [Plex Web](https://app.plex.tv/). Choose a short queue with timed, plain and missing lyrics. Open the browser's network monitor before clicking **Lyrics PiP**. Distinguish ordinary Plex traffic and artwork from extension-initiated requests.

For offline practice, run `npm run preview`. The [visual harness](http://127.0.0.1:4173/tests/pip-harness.html?reset) uses an iframe. Its [queue demo](http://127.0.0.1:4173/tests/pip-harness.html?reset&queue) simulates the queue, saved links and video. Only record a native pass from real Plex Web and Document Picture-in-Picture.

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
| Layout and input | Resize to the native minimum. Try Auto, Minimal, Hidden and controller-only mode. Restore lyrics and expanded size. Check pointer, keyboard and touch if available. | Unrun |
| Playback | Pause, resume, seek, change volume, mute, unmute and change tracks from PiP. Confirm each on Plex. | Unrun |
| Lyrics | Check late arrival, timed sync, plain text and missing lyrics. Seek from a timed line and confirm the half-second lead. Change songs while scrolling and check the new song starts at the top. | Unrun |
| Browsing | Browse Plex for ten seconds with its lyrics closed. Click Pause in PiP. Confirm playback pauses and lyrics return. Repeat by leaving the Plex tab instead. Check each path separately. | Unrun |
| Rating | Use a test track. Set 0.5, 2.5, 4.5 and 5 stars. Revisit the track to confirm persistence. Select the same rating to clear it. Restore the original rating. | Unrun |
| Rating focus | Click a new half-star score. After the picker closes, press Enter once. Expect the picker to reopen and the score to remain unchanged. Press Escape and check focus returns to the star. | Unrun |
| Queue and network | Confirm Up next follows loaded shuffle order. Verify the queue panel, focus and scroll stay untouched. Record destinations with videos off. Expect no catalog, YouTube API or embed requests. | Unrun |

## Library checks with playback off

Use only test data. The library is shared across Plex accounts using this extension in one browser profile. Keep exports private.

| Check | Expected behavior | Result and notes |
| --- | --- | --- |
| Library access | In **Display settings → Music videos**, open the library without enabling playback. Add a track with a link, another with a blank ID, reload and find each by artist or title. No player loads. | Unrun |
| Loaded tracks | Choose **Export loaded tracks**. Inspect the JSON for the current song and at most three loaded successors, blank IDs and no Plex identifiers. The queue panel stays untouched. | Unrun |
| Import | Fill one link, include a conflict and an invalid ID. Preview JSON and spreadsheet rows. Check only approved replacements apply. Undo the latest import. Check a full backup and a missing-video template. | Unrun |
| Previous checks | A new profile has no previous checks. With an older test profile, export previous checks, import only approved suggestions, cancel deletion, then confirm deletion of the test records. Saved links remain. | Unrun |

## Optional video checks

Proceed only with permission to load third-party content. Check destinations against the [privacy policy](../PRIVACY.md). Start each run with playback off in PiP.

| Check | Expected behavior | Result and notes |
| --- | --- | --- |
| Remembered choice | Check a new profile starts with **Play saved videos** off. Review **Privacy & terms**, enable playback and close PiP. Verify the embedded player stops. Reload Plex and reopen PiP. Check the choice is on again. Turn it off, reopen and confirm no YouTube requests. | Unrun |
| Firefox and Zen permission | Deny sharing and verify lyrics still work. Grant with the toolbar button. Confirm granting alone sends nothing. Revoke during playback and check Plex resumes. Grant again and reopen PiP. Verify videos remain off until enabled. | Unrun |
| Link and network | Enable videos on a queue of unlinked songs. No search or player loads. Save a link for later, seek, then turn videos off and back on. The song stays with Plex. Select a new occurrence and verify the linked video plays. | Unrun |
| Local lookup | Reopen PiP with videos enabled on an unlinked song with a linked successor. Verify Up next marks the link and no YouTube request occurs until Plex confirms the linked selection. | Unrun |
| Player isolation | Check that only the opaque frame loads the API from `www.youtube.com`. Confirm one nested `www.youtube-nocookie.com` player receives the selected ID, a Plex origin referrer, `origin=null` and the Plex Web origin as `widget_referrer`. Verify the real API connects. Record any browser policy block, timeout or error 153. | Unrun |
| Play now | During local playback, paste a short link or ID and choose **Play now**. Check that the start is near the same fraction of the video, or at the beginning if either duration is unknown. Check that automatic playback starts at the beginning. Test blocked autoplay, sound, controls and attribution. **Return to Plex** restores the held position. | Unrun |
| Editing | Use **Change video**, **Only this album** and **Remove**. Confirm a general link still applies to other albums. Change an upcoming link from the library while a video is visible. Current playback continues and only the new link can take over on selection. | Unrun |
| Queue order | Play consecutive linked tracks, then an unlinked song. Check that only one player exists and no upcoming ID reaches YouTube. The unlinked song plays in Plex. Confirm a denied embed leaves playback in Plex and a completed video advances at most once. | Unrun |
| Cancellation | Test a small window, a reordered queue, a user seek, disabling videos and closing PiP during separate handoffs. Check output ownership and ensure no late player appears. Confirm the last explicit playback choice survives reopening. | Unrun |

Remove the temporary extension and discard private test downloads when finished. Use the [release checklist](release-checklist.md) for additional distribution checks.
