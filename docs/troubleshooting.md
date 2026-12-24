# Troubleshooting Plex Lyrics PiP

## I can’t find Lyrics PiP

1. Open [Plex Web](https://app.plex.tv) and play music in this tab. A self-hosted Plex URL, a desktop app or a different browser profile won’t run the extension.
2. Check that Plex Lyrics PiP is enabled and has site access. In Firefox or Zen, look in `about:addons` for **Access your data for https://app.plex.tv**.
3. Reload the Plex tab after installing the extension or changing site access. The launcher appears when Plex exposes its lyrics button or panel.

**PiP unavailable** means the browser hasn’t exposed Document Picture-in-Picture on this page. Try a browser with that capability. A floating video player alone can’t display the lyrics controller. If the window fails to open, click **Lyrics PiP** directly in the Plex tab.

## Lyrics are missing or stopped moving

- Choose **Display settings → Show lyrics** if lyrics are hidden. If you were browsing Plex, click inside PiP or switch away from the Plex tab to resume.
- **No lyrics for this song** means Plex has no lyrics to display. Try a track that shows lyrics in Plex. **Plex could not load lyrics** means Plex reported a loading error. Reopen its lyrics panel and try again.
- Plain lyrics have no timing. Even when a line is highlighted, seeking requires reliable timestamps for this recording. If the text differs between windows, try the next song and note whether the problem repeats.

## Some controls or Up next are missing

Choose **Display settings → Controls → Auto** and make the window taller and wider. Small windows show fewer controls. Check whether the same action works in Plex Web. If you’re casting to a remote player, try playing locally in the Plex tab. Seeking and video handoff need a single identifiable local output.

**Up next** appears only when Plex has already loaded a readable successor. A queue reload or repeat-one mode can leave it blank. The extension won’t open the queue to search for a song.

If a Plex Web update changed the player controls, reload the tab and check again. Include the Plex Web version and interface language in a report if Plex’s own controls work and PiP’s still don’t.

## Optional videos won’t start

Play locally with Plex unmuted, show lyrics and make room for the video. Open **Display settings → Music videos**, review **Privacy & terms** and turn on **Play saved videos**. In Firefox or Zen, click the toolbar button on Plex Web to grant website content permission first. Ordinary lyrics and the video library work without this grant.

- **The switch is off again.** Check the browser profile and extension installation. The choice is saved alongside your library. Revoking website content permission also turns videos off. After granting permission again, turn **Play saved videos** back on.
- **No link yet.** Choose **Add music video**, paste a YouTube link or 11-character ID and select **Play now**. **Save for later** leaves this play with Plex even after a seek.
- **A saved link doesn’t play.** Check the exact artist and title under **Open video library**. An album-specific entry takes priority, even if its video field is blank. Use **Only this album** for a specific release. If the track or queue is still loading, wait until Plex confirms the selection. Repeat-one mode can prevent a handoff.
- **The video is silent or unavailable.** Press **Play** or **Unmute** inside the video when prompted. Try enlarging PiP. Browser or embedding restrictions and timeouts can leave playback in Plex. Error 153 means YouTube could not identify the embedding page. If you report it, include the error number.
- **The video keeps playing.** A live stream may have no fixed end. Use **Return to Plex** to resume the held recording, then **Change video** to choose a recording with a fixed duration.

## I can’t import or find my links

The library belongs to this extension in this browser profile. Check the profile and installation before importing a backup. **Export loaded tracks** only includes the current song and up to three loaded successors. Use **Export** inside the library for a backup. A blank `youtubeId` in an import leaves an existing link alone. If another tab changed a row, reopen the preview before applying it. See the [video library guide](video-library.md).

## What happened to my old video checks?

If **Previous video checks** appears, export or delete those records even with playback off. They are separate from your library. You can import an old export and review suggestions before saving. No new checks are recorded. Opening PiP or accessing previous checks removes records aged 30 days or more and keeps at most 500.

If site storage is unavailable, try closing other Plex tabs and reopening PiP in the original profile. Clearing Plex site data can erase previous video checks and display preferences.

## Report a problem

[Open a bug report](https://github.com/StevenPartridge/plex-lyrics/issues/new?template=bug_report.yml) with the browser, extension and Plex Web versions, playback type, symptoms and steps to reproduce. Use generic song names.

Reports are public. Leave out account details, server addresses, tokens, network captures, listening history and library exports.
