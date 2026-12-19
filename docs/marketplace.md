# Plex Lyrics PiP marketplace material

This copy covers the development build. Complete the [release checks](#release-checks) and match the disclosures to the submitted packages before publication.

## Chrome Web Store

Keep Plex Web lyrics above your other windows. Open **Lyrics PiP** on app.plex.tv to follow timed lyrics, jump to a line, adjust volume, rate a track or see what’s next. Plain lyrics work too. Plex supplies the lyrics.

If you enable optional videos for this session, the extension sends artists and titles for the current and next song to TheAudioDB. Matching may use Wikidata and YouTube. YouTube videos play automatically in place of lyrics. Saving local match history and skipping songs each require a separate choice. Skipping extends matching to three songs ahead.

Plex Lyrics PiP is independent of Plex.

## Firefox Add-ons

Open **Lyrics PiP** in Plex Web to keep lyrics and playback controls in a floating window. Follow a timed line, read plain lyrics or hide them for compact controls. Up next uses the queue Plex has already loaded.

Optional videos require website content permission and your choice in each session. TheAudioDB receives artists and titles for the current and next song. Matching may use Wikidata and YouTube. Matched YouTube videos play automatically. You choose separately whether to save local match history and whether to skip unmatched songs, which checks up to three songs ahead.

Plex Lyrics PiP is independent of Plex.

## Privacy policy

Plex Lyrics PiP reads lyrics, artwork, track details, ratings and playback state from Plex Web to display and control your music. While PiP is open it reads the current song and up to three songs ahead from the queue already loaded in Plex. It never saves lyric text or sends it to a video service. The extension has no analytics, sells no data and sends no listening records to its developer.

Plex Web handles playback and saves any rating you choose. Showing artwork can load the image URL provided by Plex. The extension remembers window size, text size, lyric visibility and control layout in local storage on app.plex.tv.

### Optional videos

**Play music videos when available** lets the extension match the current and next song and automatically play a matching video in this PiP session. **Skip songs without videos** can skip the current song immediately and extend matching to as many as three upcoming songs. Both options start off. Disable videos or close PiP to stop matching and embedded playback.

| Service | What it receives and why |
| --- | --- |
| TheAudioDB | Artist and song title, including search variants, to find a video. An artist-only search may identify the performer. |
| Wikidata | A public MusicBrainz artist ID to look up possible videos. Song titles are compared locally. |
| YouTube | A candidate video URL for a metadata check. Preparing a video loads its ID and the Plex Web origin in a privacy-enhanced YouTube player, including for upcoming videos you may never play. |

Services can see your IP address and browser request information. Catalog and metadata searches omit credentials and the page referrer. The browser can still send the website origin. The player may use cookies or similar storage, show ads and share additional playback information with YouTube. The extension uses YouTube API Services. By using the video feature you agree to the [YouTube Terms of Service](https://www.youtube.com/t/terms). See the [Google Privacy Policy](https://policies.google.com/privacy).

### Local history and deletion

**Save match history locally** is a separate choice for this session. Completed checks can include upcoming songs, timestamps, artists, titles, search attempts, provider IDs, results, video links and playback outcomes. The extension stores these in IndexedDB on app.plex.tv. Plex accounts using the same browser profile share this storage. Code running on that site can access it.

History holds the latest 500 checks at most. When PiP opens or history is accessed, the extension removes records aged 30 days or more. Older records can remain on disk until then. Turning off saving leaves existing records in place.

Open **Display settings → Video matches** even with videos off. Export all checks or only missing matches as JSON. The download includes your selected records and a prompt for reviewing them. The extension does not upload it. Review it before sharing.

**Clear history** removes local records for this profile. Clearing site data for app.plex.tv also removes preferences. Neither action erases downloads or data held by YouTube or other services. Manage YouTube activity through YouTube.

## Support

Start with the [troubleshooting guide](troubleshooting.md). Use [GitHub Issues](https://github.com/StevenPartridge/plex-lyrics/issues) for questions, including privacy concerns. Include your browser and extension versions and steps to reproduce a problem. Keep listening history, exports, account details, server addresses and tokens out of public reports.

## Permissions

The extension runs only on `https://app.plex.tv/*`. It needs page access to open Document Picture-in-Picture and read Plex’s player, lyrics and loaded queue. No extra host access is requested for videos. Self-hosted Plex URLs are outside its scope.

Firefox and Zen may require enabling **Access your data for https://app.plex.tv**. Separately, Firefox declares `required: ["none"]` and optional `websiteContent` for transmitting song details. Use the extension toolbar button on Plex or the permissions page in `about:addons` to grant it. Revoke it in `about:addons`. Granting permission alone never starts a video search. Each browser still requires the choice in PiP.

## Reviewer instructions

1. Use a test Plex account and a locally playing music queue on app.plex.tv. Click **Lyrics PiP**. With videos off, verify lyrics, playback controls and Up next work without catalog or YouTube requests. The page scripts run in the main world to interact with Plex and the PiP document.
2. On Firefox, first decline website content transmission and verify ordinary playback. Grant permission, then enable videos in **Display settings → Music videos**. Inspect the provider requests against the table above. Check that **Return to Plex** restores playback.
3. On a test queue, enable skipping separately. Confirm it checks at most three loaded successors. Opt into history and select a new, uncached song. Turn videos off. Review and clear the test records without restarting matching. Reopen PiP and verify the session options start off.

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

- **TheAudioDB.** The [provider’s terms](https://www.theaudiodb.com/docs_terms_of_use.php) require a paid subscription for app store publication. Confirm production access and key handling before distribution. [Test key 123](https://www.theaudiodb.com/free_music_api) is for development. Each Plex page limits requests to 30 per rolling minute across toggles and backs off on HTTP 429. Other tabs can still share provider limits.
- **YouTube integration.** Review the [developer policies](https://developers.google.com/youtube/terms/developer-policies) and [documented IFrame API](https://developers.google.com/youtube/iframe_api_reference). The custom message protocol is undocumented. Obtain permission or use a supported integration. Resolve [Made for Kids checks](https://developers.google.com/youtube/data/guides/made_for_kids_status) before embedding, and review consent and retention, including inactive profiles. A new API request requires explicit approval.
- **Player behavior.** Verify [YouTube’s minimum requirements](https://developers.google.com/youtube/terms/required-minimum-functionality) in native PiP. Check the origin referrer, a viewport of at least 200 × 200 pixels, unobstructed controls and attribution, and only one automatic player with more than half its area visible before playback.
- **Stores.** Publish the [privacy policy](#privacy-policy) at a public URL. Check both listings, disclosure changes and permission prompts against the final packages and [Chrome privacy](https://developer.chrome.com/docs/webstore/program-policies/privacy), [Chrome disclosure](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements), [Mozilla add-on policies](https://extensionworkshop.com/documentation/publish/add-on-policies/) and [Firefox data consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) requirements.
