# Plex Lyrics PiP privacy policy

Plex Lyrics PiP reads lyrics, artwork, track details, ratings and playback state from Plex Web to display and control your music. While PiP is open it reads the current song and up to three songs ahead from the queue already loaded in Plex. It never saves lyric text or sends it to a video service. The extension has no analytics, sells no data and sends no listening records to its developer.

Plex Web handles playback and saves any rating you choose. Showing artwork can load the image URL provided by Plex. The extension remembers window size, text size, lyric visibility and control layout in local storage on app.plex.tv. It runs only on that site.

## Local video library

The extension saves the artist, title, optional album and duration, and a YouTube video ID or empty entry in the extension’s own IndexedDB storage. Links come from your entries or imports. The extension keeps the ID from a pasted link and discards other URL details. All Plex accounts using this extension in the same browser profile share the library. Entries survive closing PiP and remain until you edit or remove them or the browser clears extension storage. In **Open video library**, choose **Edit → Remove track** and confirm to delete an entry.

The extension performs no online searches. You can edit, import or export the library without enabling playback. With videos enabled, individual lookups and edits pass through the Plex page, where other scripts on that page can observe the song and its associated video ID. The full library and bulk imports stay in the extension’s own page.

## Optional videos

Videos are off by default. In **Display settings → Music videos**, turn on **Play saved videos** to play linked videos automatically in place of lyrics. The extension stores this on/off choice in its own IndexedDB, separate from the links. The choice applies to all Plex accounts in this browser profile.

Closing PiP stops embedded playback and keeps your choice. When you reopen PiP, linked videos can play automatically, even after a browser restart. Turn off **Play saved videos** to stop playback and keep videos off on future opens. Your saved links remain available.

Firefox and Zen also require optional website content permission for videos. Granting that permission alone does not turn videos on. You can revoke it in `about:addons`. Lyrics, playback controls and local library editing work without this permission.

With videos on, PiP checks the next song’s link locally. It loads YouTube only for the current song, once Plex confirms the selection and PiP finds a saved link. Unlinked songs continue in Plex.

PiP loads the YouTube IFrame Player API from `www.youtube.com/iframe_api` in an isolated frame and embeds the privacy-enhanced player from `www.youtube-nocookie.com`. Loading can share the video ID, Plex Web origin, IP address and browser request information with YouTube before playback begins, even if playback fails. **Play now** may include a video start time calculated locally from the current song’s progress. The player may use cookies or similar storage, show ads and report playback information to YouTube.

The extension uses YouTube API Services. Using videos means you agree to the [YouTube Terms of Service](https://www.youtube.com/t/terms). See the [Google Privacy Policy](https://policies.google.com/privacy).

## Previous video checks

This build records no new checks or playback history. If an older development build saved checks, **Previous video checks** lets you choose **Export previous checks** or **Delete previous checks** even with videos off. These records can include song details, timestamps, past searches, provider identifiers, video links and playback outcomes. They remain separate from the library in IndexedDB on app.plex.tv. Other Plex accounts in this profile and code on that site can access them.

Opening PiP or accessing the records removes checks aged 30 days or more and keeps at most 500. Older records can remain until then. Clearing site data for app.plex.tv also removes those records and display preferences. Deleting previous checks leaves the extension library intact.

## Downloads and sharing

**Export loaded tracks** creates a JSON template for the current song and up to three loaded successors. The library’s **Export** and **Previous video checks → Export previous checks** create separate downloads. Review files before sharing them, including with an AI service. The extension does not upload these files. Deletion in the extension cannot erase downloads, copies you shared or activity held by YouTube.

## Contact

Send privacy questions to the developer through the [project’s issue tracker](https://github.com/StevenPartridge/plex-lyrics/issues). Reports are public. Leave out listening history, account details, server addresses, tokens and exported files.
