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

Choose **Display settings → Auto controls** and make the window taller and wider. Small windows show fewer controls. Check whether the same action works in Plex Web. If you’re casting to a remote player, try playing locally in the Plex tab. Seeking and video handoff need a single identifiable local output.

**Up next** appears only when Plex has already loaded a readable successor. A queue reload or repeat-one mode can leave it blank. The extension won’t open the queue to search for a song.

If a Plex Web update changed the player controls, reload the tab and check again. Include the Plex Web version and interface language in a report if Plex’s own controls work and PiP’s still don’t.

## Optional videos won’t start

Play locally with Plex unmuted, show lyrics and make room for the video. Open **Display settings → Music videos**. Read the sharing notice before choosing **Play music videos when available** for this PiP session.

In Firefox or Zen, video matching also needs permission to share website content. If you want to grant it, click the extension’s toolbar button while on Plex Web, allow sharing and then enable videos in PiP. Ordinary lyrics work without this permission.

If autoplay is blocked, press **Play** inside the video or choose **Return to Plex**. A missing match, unavailable catalog or unsuitable player size can leave playback in Plex. If playback stopped after skipped songs, turn off **Skip songs without videos**.

## Video matches are empty or unavailable

Open **Display settings → Video matches** to review saved checks. Saving starts off each session. To save the first checks, choose **Save match history locally** under **Music videos** before enabling videos.

**Local history unavailable** can mean another Plex tab is blocking a storage upgrade or the browser restricts site storage. Close other Plex tabs when convenient and reopen PiP in the same profile. Check the site’s storage settings if it persists. Clearing site data can erase saved history and preferences.

## Report a problem

[Open a bug report](https://github.com/StevenPartridge/plex-lyrics/issues/new?template=bug_report.yml) with the browser, extension and Plex Web versions, playback type, symptoms and steps to reproduce. Use generic song names.

Reports are public. Leave out account details, server addresses, tokens, network captures, listening history and video match exports.
