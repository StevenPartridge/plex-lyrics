# Your video library

Plex Lyrics PiP plays the YouTube links you choose. An empty library leaves every song in Plex. You can prepare your library with playback off. PiP checks the next song’s link locally and waits for Plex to select that song before loading its video.

**Play saved videos** is off by default. PiP remembers this setting across Plex accounts in the same browser profile. Closing PiP stops the player. Turn the setting off if you want videos to stay off next time.

## Add one link

1. Play a song locally in the [Plex Web](https://app.plex.tv/) tab and click **Lyrics PiP**. If you see just the controller, choose **Show Lyrics**. In Firefox or Zen, grant website content permission from the extension toolbar button on Plex Web.
2. Open **⋯ (Display settings) → Music videos**, review **Privacy & terms** and turn on **Play saved videos**. Close the menu.
3. Under the progress bar, choose **Add music video** or **Change video**. Paste a YouTube watch URL, a `youtu.be` link or an 11-character video ID. Pick a video with a fixed duration that allows embedding. The library keeps the ID and discards extra parameters such as a start time.
4. Select **Only this album** when the link belongs to a particular release. The option appears when Plex supplies an album.
5. Choose **Save for later** to finish this play in Plex. Choose **Play now** to save the link and switch once Plex confirms the track. **Return to Plex** resumes the recording where it paused.

If you choose **Play now** a quarter of the way through a song, PiP requests a start about a quarter of the way through the video. The two recordings may differ. If either duration is missing, the video starts at the beginning. Automatic playback on future plays starts at the beginning.

To remove a link, open **Change video → Remove → Remove video**. If the video is visible, return to Plex first. A failed embed or an unlinked song leaves the recording in Plex. Only the normal completion of a video can take you to the next song automatically.

## Prepare a list

Open **Display settings → Music videos**. You can manage links while playback is off. To pair one song manually, choose **Open video library → Add track**, enter the artist and title as they appear in Plex, paste the link and choose **Save track**.

| Action | What you get |
| --- | --- |
| **Export loaded tracks** | A blank JSON template for the current track and up to three consecutive songs already loaded in Plex order. You may get just the current track. |
| **Open video library** | The extension’s own page to search, add, edit, remove, import or export tracks. You can also use the extension’s options. |

To work on an entire artist, album or playlist, supply a list you already have. The extension never opens Plex’s queue or fetches the rest of a collection. Start with **Import** to paste rows or choose a JSON, CSV or TSV file. Include the header row in a spreadsheet.

```csv
artist,title,album,duration,youtubeId
The Example Band,First Light,Live Session,211,
The Example Band,Long Way Home,,,
```

Only `artist` and `title` are required. Leave the album blank for any release. Duration is optional and uses seconds. Enter a YouTube link or ID in `youtubeId`, or leave it blank to put a new track on the **Missing video** list.

The library also accepts a JSON array of tracks or an exported object like this one.

```json
{
  "format": "plex-lyrics-video-library",
  "version": 1,
  "tracks": [
    { "rowId": "1", "artist": "The Example Band", "title": "First Light", "album": "Live Session", "duration": 211, "youtubeId": null },
    { "rowId": "2", "artist": "The Example Band", "title": "Long Way Home", "youtubeId": null }
  ]
}
```

The library compares artist and title, ignoring case and extra whitespace. An exact album entry takes priority over the same song saved for any album, even if the album entry has no link. Punctuation, accents and recording labels matter. Duration and `rowId` do not decide which track plays. Row numbers belong to one export. They contain no Plex identifiers.

## Ask an assistant for links

In **Open video library → Export**, choose **Template for missing videos** or **Blank template for all tracks**. Choose **Copy JSON** or **Download JSON**. **Copy AI prompt** gives you instructions to send with the list. You can also use a small **Export loaded tracks** template directly.

Review any file before sharing it. An assistant or another person can see the songs you send. The extension never contacts an AI service or uploads your list. Ask for verified IDs in the empty `youtubeId` fields only. Keep uncertain results blank. Check the proposed videos yourself, particularly when multiple releases have the same title.

## Review and undo an import

1. Choose **Import**, paste or select the completed list, then choose **Preview**. Split large lists into files of at most 16 MB and 10,000 tracks each.
2. Review new tracks and links. A blank link leaves an existing link alone. Check individual replacements only when you want to overwrite a saved ID. If an album entry would override or hide a saved general link, the preview asks you to confirm that exception. Invalid and duplicate rows do not create extra entries. Correct conflicting IDs for the same track in the source list.
3. Choose **Apply** after checking the change count. The library updates all selected rows together. A changed row in another tab can block the transaction. Preview again before retrying.
4. **Undo import** reverses the most recent import in that open library page. Reloading or closing the page ends that opportunity. If another edit would be overwritten, undo stops.

Edits in the library update future playback. They leave an already visible video playing. Use **Play now** from PiP when you want to switch immediately.

## Backups and previous checks

Use **Export → Full backup with video IDs → Download JSON** before changing installations or profiles. For a split backup, download each numbered part and import each file when restoring. Imports merge with existing entries. To delete a track directly, use **Edit → Remove track → Confirm removal**. Plex accounts sharing the extension in one browser profile also share its video library.

Earlier development builds could save video checks in Plex site data. If **Previous video checks** appears in Display settings, choose **Export previous checks**. You can import that file in the library. Review the latest suggestion per song and select only the ones you want. To clear the original records, choose **Delete previous checks** and confirm. Downloads and saved links remain separate.

See the [privacy details](../PRIVACY.md) and [troubleshooting guide](troubleshooting.md).
