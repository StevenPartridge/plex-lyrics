# Plex Lyrics PiP marketplace material

This copy covers the development build. Complete the [release checks](#release-checks) and match the disclosures to the submitted packages before publication.

## Chrome Web Store

Keep Plex Web lyrics above your other windows. Open **Lyrics PiP** on app.plex.tv to follow timed lyrics, jump to a line, adjust volume, rate a track or see what’s next. Plain lyrics work too. Plex supplies the lyrics.

Add YouTube links to a local library, one at a time or by importing a list. Optional video playback is off by default. Turn on **Play saved videos** to play linked videos automatically in place of lyrics. PiP remembers your choice across Plex accounts in this browser profile.

PiP checks the next song locally. YouTube loads only for the current song and receives the video ID, Plex Web origin, IP address and browser information. Songs without a link continue in Plex.

Plex Lyrics PiP is independent of Plex.

## Firefox Add-ons

Open **Lyrics PiP** in Plex Web to keep lyrics and playback controls in a floating window. Follow a timed line, read plain lyrics or hide them for compact controls. Up next uses the queue Plex has already loaded.

Add your own YouTube links to a local video library. Optional video playback is off by default. Grant website content permission and turn on **Play saved videos** to play linked videos automatically. PiP remembers your choice across Plex accounts in this browser profile.

PiP checks the next song locally. YouTube loads only for the current song and receives the video ID, Plex Web origin, IP address and browser information. Songs without a link continue in Plex.

Plex Lyrics PiP is independent of Plex.

## Privacy policy

Plex Lyrics PiP reads lyrics, artwork, track details, ratings and playback state from Plex Web to display and control your music. While PiP is open it reads the current song and up to three songs ahead from the queue already loaded in Plex. It never saves lyric text or sends it to a video service. The extension has no analytics, sells no data and sends no listening records to its developer.

Plex Web handles playback and saves any rating you choose. Showing artwork can load the image URL provided by Plex. The extension remembers window size, text size, lyric visibility and control layout in local storage on app.plex.tv.

### Local video library

The extension saves the artist, title, optional album and duration, and a YouTube video ID or empty entry in the extension’s own IndexedDB storage. Links come from your entries or imports. The extension keeps the ID from a pasted link and discards other URL details. All Plex accounts using this extension in the same browser profile share the library. Entries survive closing PiP and remain until you edit or remove them or the browser clears extension storage. In **Open video library**, choose **Edit → Remove track** and confirm to delete an entry.

The extension performs no online searches. You can edit, import or export the library without enabling playback. With videos enabled, individual lookups and edits pass through the Plex page, where other scripts on that page can observe the song and its associated video ID. The full library and bulk imports stay in the extension’s own page.

### Optional videos

Videos are off by default. In **Display settings → Music videos**, turn on **Play saved videos** to play linked videos automatically in place of lyrics. The extension stores this on/off choice in its own IndexedDB, separate from the links. The choice applies to all Plex accounts in this browser profile.

Closing PiP stops embedded playback and keeps your choice. When you reopen PiP, linked videos can play automatically, even after a browser restart. Turn off **Play saved videos** to stop playback and keep videos off on future opens. Your saved links remain available.

With videos on, PiP checks the next song’s link locally. It loads YouTube only for the current song, once Plex confirms the selection and PiP finds a saved link. Unlinked songs continue in Plex.

PiP loads the YouTube IFrame Player API from `www.youtube.com/iframe_api` in an isolated frame and embeds the privacy-enhanced player from `www.youtube-nocookie.com`. Loading can share the video ID, Plex Web origin, IP address and browser request information with YouTube before playback begins, even if playback fails. **Play now** may include a video start time calculated locally from the current song’s progress. The player may use cookies or similar storage, show ads and report playback information to YouTube.

The extension uses YouTube API Services. Using videos means you agree to the [YouTube Terms of Service](https://www.youtube.com/t/terms). See the [Google Privacy Policy](https://policies.google.com/privacy).

### Previous video checks

This build records no new checks or playback history. If an older development build saved checks, **Previous video checks** lets you choose **Export previous checks** or **Delete previous checks** even with videos off. These records can include song details, timestamps, past searches, provider identifiers, video links and playback outcomes. They remain separate from the library in IndexedDB on app.plex.tv. Other Plex accounts in this profile and code on that site can access them.

Opening PiP or accessing the records removes checks aged 30 days or more and keeps at most 500. Older records can remain until then. Clearing site data for app.plex.tv also removes those records and display preferences. Deleting previous checks leaves the extension library intact.

### Downloads and sharing

**Export loaded tracks** creates a JSON template for the current song and up to three loaded successors. The library’s **Export** and **Previous video checks → Export previous checks** create separate downloads. Review files before sharing them, including with an AI service. The extension does not upload these files. Deletion in the extension cannot erase downloads, copies you shared or activity held by YouTube.

## Support

Start with the [troubleshooting guide](troubleshooting.md). Use [GitHub Issues](https://github.com/StevenPartridge/plex-lyrics/issues) for questions, including privacy concerns. Include your browser and extension versions and steps to reproduce a problem. Keep listening history, exports, account details, server addresses and tokens out of public reports.

## Permissions

The extension runs only on `https://app.plex.tv/*`. It needs page access to open Document Picture-in-Picture and read Plex’s player, lyrics and loaded queue. No extra host access is requested for videos. Self-hosted Plex URLs are outside its scope.

Firefox and Zen may require enabling **Access your data for https://app.plex.tv**. Separately, Firefox declares `required: ["none"]` and optional `websiteContent` for embedded playback. Use the extension toolbar button on Plex to request it. Granting permission alone never starts playback. PiP checks the permission again before restoring an enabled setting. Revoking it in `about:addons` stops embedded playback and clears the saved opt-in.

## Reviewer instructions

1. Use a test Plex account and locally playing music on app.plex.tv. Click **Lyrics PiP**. With videos off, verify lyrics, playback controls and Up next work without catalog or YouTube traffic. The main-world scripts interact with Plex and PiP. The isolated bridge relays individual requests to extension storage.
2. Choose **Display settings → Music videos → Open video library**. Add a link for a test track with permission to embed it, leaving another track unlinked. Export and reimport a small list. Review the preview before saving. Verify these actions work without loading videos.
3. On Firefox, decline website content sharing and verify ordinary playback. Grant permission from the toolbar. Play the unlinked song with the linked one next. Read **Privacy & terms** and turn on **Play saved videos**. Expect no YouTube requests until Plex selects the linked song.
4. Check the API and embed requests against the policy above. Verify **Return to Plex** restores playback and songs without links play in order. Close PiP, reload Plex and reopen PiP. Verify videos are still enabled. On Firefox, revoke website content permission and confirm videos stop. Grant the permission again and confirm playback still requires opting back in.
5. Turn off **Play saved videos** and reopen PiP. Verify videos stay off and the library retains the saved link. Remove the test entry. Older installations can also export and delete previous checks.

## Promotional artwork

Run `npm run assets` after installing the Chromium test shell. It renders six 1280 × 800 PNGs in `build/marketplace-assets/`. The gallery uses the current controller, original fixture text and abstract artwork, with all external requests blocked. Older captures in `images/` and the archived release packet are historical references.

| File | What the listener sees |
| --- | --- |
| 01-lyrics.png | A full controller and the highlighted lyric |
| 02-compact.png | The same song with lyrics hidden |
| 03-timed.png | Keyboard focus on a line just before the current one |
| 04-rating.png | An open picker previewing three and a half stars |
| 05-layout.png | Minimal transport above the lyrics |
| 06-videos.png | The labeled offline video simulation and Up next |

The [floating lyrics window](../images/lyrics-window.svg) is a proposed promotional mark. Keep the installed icon and extension name unchanged pending a branding review. Check the gallery against the final native build before submission. The video simulation includes test controls. Use it only as a labeled demonstration, and obtain cleared footage for any live player capture.

## Release checks

Before submitting a build with videos, resolve and record these checks in the [release checklist](release-checklist.md).

Phase 7 uses the documented IFrame Player API in the development build. Store submission remains on hold until the following checks are resolved or embedded playback is removed.

- **Client identity.** Confirm that YouTube supports the API frame’s opaque origin (`origin=null`) with the Plex Web origin as `widget_referrer`. Verify the browser supplies the Plex Web origin in the embed’s HTTP `Referer` header and the real player responds in each browser. Check [YouTube’s minimum requirements](https://developers.google.com/youtube/terms/required-minimum-functionality) and [player parameters](https://developers.google.com/youtube/player_parameters). An offline test cannot establish acceptance.
- **Video eligibility.** The build does not perform the [Made for Kids lookup](https://developers.google.com/youtube/data/guides/made_for_kids_status) required by the [developer policies](https://developers.google.com/youtube/terms/developer-policies) for each embed. Resolve this before distribution. A new API request requires explicit approval. The [IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) has no documented flag for a live stream. Review how to handle videos with no predictable end.
- **Player behavior.** In native PiP, check that a single player has a viewport of at least 200 × 200 pixels, with controls and attribution unobstructed. More than half the player must be visible before automatic playback. Confirm upcoming links stay local.
- **Stores.** Review the isolated remote script against [Chrome’s Manifest V3 rules](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements) and [Mozilla’s add-on policies](https://extensionworkshop.com/documentation/publish/add-on-policies/). Publish the [privacy policy](#privacy-policy) at a public URL. Check consent, retention in inactive profiles, both listings and permission prompts against the final packages and [Chrome privacy](https://developer.chrome.com/docs/webstore/program-policies/privacy), [Chrome disclosure](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements) and [Firefox data consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) requirements.
