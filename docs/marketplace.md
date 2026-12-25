# Plex Lyrics PiP marketplace material

These listings describe the full release with optional music videos. Copy only the fields for the intended browser. Keep [reviewer instructions](#reviewer-instructions) separate from public copy. See [release checks](#release-checks) for outstanding review items.

## Firefox Add-ons

### Summary

Keep Plex Web lyrics and controls in a floating window. Click a timed line to replay it, rate a song in half stars or pair it with a YouTube video you choose.

### Description

Follow the lyrics while you work in another window. Play a song in the Plex Web tab at app.plex.tv and click Lyrics PiP in the player.

- Read timed or plain lyrics supplied by Plex. Click a timed line or use the arrow keys and Enter to hear it again.
- See what’s up next, adjust volume and rate songs in half stars.
- Enlarge the text or choose Hide for a compact controller. Show Lyrics brings the words back.

Optional music videos

You choose the YouTube links. Playback is off by default. Songs without a link keep playing in Plex.

1. On Plex Web, click the extension’s toolbar button and allow website content sharing.
2. In the expanded PiP window, open ⋯ → Music videos. Read Privacy & terms, turn on Play saved videos and close the menu.
3. Choose Add music video under the progress bar. Paste a YouTube link or video ID. Use Only this album to match one release.
4. Choose Save for later to keep listening, or Play now to switch. Return to Plex resumes the song where it paused.

Linked videos can play automatically when Plex reaches the song. Turn off Play saved videos to stop autoplay. Open video library lets you add, import or back up links even with playback off.

PiP remembers your choice and shares the local video library across Plex accounts in this browser profile. It checks the next song locally. With playback enabled, YouTube loads only for the current song with a saved link and receives the video ID, Plex Web origin, IP address and browser information before playback.

Requires desktop Firefox 151 or later and local playback at app.plex.tv. Allow access to that site if prompted. Plex Lyrics PiP is independent of Plex.

## Chrome Web Store

### Description

Keep the words in sight without switching tabs. Play a song in the Plex Web tab at app.plex.tv and click Lyrics PiP to open a floating player.

- Click a timed line or use the arrow keys and Enter to hear it again. Plain lyrics from Plex work too.
- Adjust volume, rate songs in half stars and see what’s up next.
- Enlarge the text or choose Hide for a compact controller. Show Lyrics brings the words back.

Optional music videos

You choose the YouTube links. Playback is off by default. Songs without a link keep playing in Plex.

1. In the expanded PiP window, open ⋯ → Music videos. Read Privacy & terms, turn on Play saved videos and close the menu.
2. Choose Add music video under the progress bar. Paste a YouTube link or video ID. Use Only this album to match one release.
3. Choose Save for later to keep listening, or Play now to switch. Return to Plex resumes the song where it paused.

Linked videos can play automatically when Plex reaches the song. Turn off Play saved videos to stop autoplay. Open video library lets you add, import or back up links even with playback off.

PiP remembers your choice and shares the local video library across Plex accounts in this browser profile. It checks the next song locally. With playback enabled, YouTube loads only for the current song with a saved link and receives the video ID, Plex Web origin, IP address and browser information before playback.

Requires desktop Chrome 116 or later and local playback at app.plex.tv. Plex Lyrics PiP is independent of Plex.

## Store fields

- **Chrome summary** comes from the [manifest description](../manifest.json). Keep it within [132 characters](https://developer.chrome.com/docs/extensions/reference/manifest/description).
- **Chrome single purpose** — Follow and control the current Plex Web song in a floating player, with lyrics or an optional music video chosen by the listener.
- **Site access** — The extension needs access to `https://app.plex.tv/*` to add the Lyrics PiP button, read the current player, lyrics and loaded queue, and operate Plex’s controls. It does not run on self-hosted server URLs.
- **Support URL** — [GitHub Issues](https://github.com/StevenPartridge/plex-lyrics/issues). Check the public links from a signed-out browser before submitting.
- **Release notes** — See what’s up next without opening the Plex queue. Use the arrow keys and Enter to seek or rate a song. Half stars are easier to tap on touchscreens. You can now pair songs with YouTube links you choose. Open ⋯ → Music videos to manage your local library or turn on Play saved videos. Videos are off by default. PiP remembers your choice across Plex accounts in this browser profile.
- **Music video help** — The [listener guide](video-library.md) covers the first link, backups and batch imports. Both packages include [standalone instructions](installed.md).

## Privacy policy

Publish the [standalone privacy policy](../PRIVACY.md) for the matching build. Verify the text while signed out before entering its URL in either dashboard.

## Support

Start with the [troubleshooting guide](troubleshooting.md). Use [GitHub Issues](https://github.com/StevenPartridge/plex-lyrics/issues) for questions, including privacy concerns. Include your browser and extension versions and steps to reproduce a problem. Keep listening history, exports, account details, server addresses and tokens out of public reports.

## Permissions

The extension runs only on `https://app.plex.tv/*`. It needs page access to open Document Picture-in-Picture and read Plex’s player, lyrics and loaded queue. No extra host access is requested for videos. Self-hosted Plex URLs are outside its scope.

Firefox and Zen may require enabling **Access your data for https://app.plex.tv**. Separately, Firefox declares `required: ["none"]` and optional `websiteContent` for embedded playback. Use the extension toolbar button on Plex to request it. Granting permission alone never starts playback. PiP checks the permission again before restoring an enabled setting. Revoking it in `about:addons` stops embedded playback and clears the saved opt-in.

## Reviewer instructions

Provide dedicated test credentials privately to [Mozilla reviewers](https://extensionworkshop.com/documentation/publish/add-on-policies/) and in [Chrome test instructions](https://developer.chrome.com/docs/webstore/cws-dashboard-test-instructions). Give the account access to a small test library with timed lyrics, a playable queue and a cleared video example if applicable. Keep credentials out of public copy, source and ZIPs.

**Player review note** — Users supply links individually or by import. The extension stores video IDs in local IndexedDB. After opt-in, a confirmed current song with a saved link can load the YouTube IFrame Player API from www.youtube.com/iframe_api in an opaque, sandboxed frame. The frame has no extension APIs or access to the Plex document. It controls a nested youtube-nocookie.com player and exchanges commands and playback state with the packaged controller over a message port. Upcoming links stay local. This version has no catalog search, backend or YouTube Data API lookup, including for Made for Kids status.

1. Sign in at app.plex.tv, reload the tab after installation and play the test queue locally. Click **Lyrics PiP** in the player. With videos off, verify a timed lyric seeks, a half-star rating saves and Up next follows the queue without catalog or YouTube traffic. The main-world scripts interact with Plex and PiP. The isolated bridge relays individual requests to extension storage.
2. Choose **Display settings → Music videos → Open video library**. Add a link for a test track with permission to embed it, leaving another track unlinked. Export and reimport a small list. Review the preview before saving. Verify these actions work without loading videos.
3. On Firefox, decline website content sharing and verify ordinary playback. Grant permission from the toolbar. Play the unlinked song with the linked one next. Read **Privacy & terms** and turn on **Play saved videos**. Expect no YouTube requests until Plex selects the linked song.
4. Check the API and embed requests against the [privacy policy](../PRIVACY.md). Verify **Return to Plex** restores playback and songs without links play in order. Close PiP, reload Plex and reopen PiP. Verify videos are still enabled. On Firefox, revoke website content permission during a video and confirm playback returns to Plex. Grant the permission again, verify the switch stays off, then enable it.
5. With videos enabled, play the unlinked track locally, show lyrics and close the settings menu. Choose **Add music video** below the progress bar. Paste the test link and choose **Save for later**. Verify Plex continues. Open **Change video → Play now**, then **Return to Plex**. Use **Change video → Remove → Remove video** to clear the test link.
6. Turn off **Play saved videos** and reopen PiP. Verify videos stay off and the library retains the other saved link. Remove the test entry. Older installations can also export and delete previous checks.

## Promotional artwork

Run `npx playwright-core install --only-shell chromium firefox`, then `npm run assets -- firefox` and `npm run assets -- chrome`. Use the five named 1280 × 800 PNGs below from each browser’s subdirectory in `build/marketplace-assets/`. The harness uses fictional song data, original text and abstract artwork. It blocks external requests and opens the empty link editor without loading a video.

[Mozilla recommends](https://extensionworkshop.com/documentation/develop/create-an-appealing-listing/) separate captions. Use the numbered files in `firefox/` in this order.

| Screenshot | Firefox caption |
| --- | --- |
| 01-lyrics.png | Follow the highlighted line and see which song is up next. |
| 02-compact.png | Hide lyrics to keep just the controls. Choose Show Lyrics to bring them back. |
| 03-timed.png | Move to a timed line with the arrow keys and press Enter to hear it again. |
| 04-rating.png | Preview a three-and-a-half-star rating before saving it in Plex. |
| 05-videos.png | Paste a YouTube link for this song. Play it now or save it for next time. |

For [Chrome’s five screenshot slots](https://developer.chrome.com/docs/webstore/cws-dashboard-listing), use the numbered files in `chrome/`. The optional small and marquee promo tiles are `promo-440x280.png` and `promo-1400x560.png`. Keep the packaged 128 px store icon. The [floating lyrics mark](../images/lyrics-window.svg) is promotional artwork.

Compare the final native build with the gallery before uploading. Leave out the historical captures, the archived release packet and the simulated player with test-only controls.

## Release checks

Phase 7 uses the official IFrame Player API. Both packages include the player with videos off by default. Packaging verifies the files and offline behavior. Track these separate distribution questions in the [release checklist](release-checklist.md).

- **Both stores** — The build lacks the [Made for Kids lookup](https://developers.google.com/youtube/data/guides/made_for_kids_status) required by [YouTube’s developer policies](https://developers.google.com/youtube/terms/developer-policies) for each embed. A new API request requires explicit approval. The [IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) has no documented flag for a live stream. Decide how to handle videos with no predictable end.
- **Firefox** — [Mozilla requires self-contained add-ons](https://extensionworkshop.com/documentation/publish/add-on-policies/). [youtube-frame.js](../youtube-frame.js) loads a remote script from `www.youtube.com/iframe_api` in an isolated document. Resolve this with Mozilla or remove the loader before submission. Check [Firefox data consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/), including permission denial and revocation.
- **Chrome** — [Manifest V3](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements) allows remote code in contexts isolated from extension APIs, subject to reviewability and data policies. Explain the frame and message boundary in the review notes. Match the [privacy practices form](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) to actual use, including website content and optional sharing. Verify the [public policy](https://developer.chrome.com/docs/webstore/program-policies/privacy) and [in-product disclosures](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements).
- **Consent** — [ADR 0010](adr/0010-remember-video-playback.md) and the current code restore a saved opt-in across sessions. [Repository instructions](../AGENTS.md) require session opt-in for embeds. Resolve the difference before releasing videos and align the prompts, docs and tests with the chosen behavior.
- **Native playback** — Verify [YouTube’s client identity and player requirements](https://developers.google.com/youtube/terms/required-minimum-functionality). Confirm the opaque origin (`origin=null`), Plex origin in the HTTP `Referer` and `widget_referrer`, a working player and unobstructed controls. Confirm a viewport of at least 200 × 200 pixels and more than half the player visible before automatic playback. Test on real Plex in both browsers and record [native results](browser-smoke.md). Offline checks cannot establish acceptance.
