# Plex Lyrics PiP

Keep your Plex Web lyrics and controls in a floating window. This independent extension works only on [Plex Web](https://app.plex.tv/). It requires a browser with Document Picture-in-Picture enabled.

## Load a local build

- **Firefox or Zen** — Open `about:debugging`, choose **This Firefox → Load Temporary Add-on**, and select the Firefox ZIP. If the launcher is missing, enable **Access your data for https://app.plex.tv** for this extension. Temporary installations end when you restart the browser.
- **Chrome** — Extract the Chrome ZIP. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose the directory containing the extracted manifest.

Reload Plex Web, start playing a song in this tab and click **Lyrics PiP**. Plex supplies the lyrics, so some songs have plain text or no lyrics. Use **Hide** for compact controls and **Show Lyrics** to return. Open **⋯** for display options.

## Your choices

Lyrics and the loaded queue work without video services. The extension remembers window and display preferences in the Plex Web site data. It has no analytics.

## Music videos

Videos are off by default. You supply the YouTube links and the extension saves the video IDs locally. With playback enabled, linked videos can play automatically when Plex reaches the song. Songs without links continue in Plex.

1. Play a song locally in the Plex Web tab. Keep lyrics visible and leave room for a video. In Firefox or Zen, use the extension toolbar button on Plex Web to grant website content permission.
2. Open **⋯ → Music videos**, read **Privacy & terms** and turn on **Play saved videos**. Close the menu.
3. Under the progress bar, choose **Add music video**. Paste a YouTube link or 11-character video ID. **Only this album** limits the link to one release.
4. Choose **Save for later** to keep listening in Plex. **Play now** saves the link and starts the video near the same percentage of its length when both durations are known. If prompted, press **Play** inside the video.
5. **Return to Plex** resumes the song where it paused. Use **Change video** to replace a link or **Remove → Remove video** to delete it.

If the editor is missing, choose **Show Lyrics** and check that **Play saved videos** is on. Use a video with a fixed duration that allows embedding. If the video is unavailable, playback stays in Plex.

## Library and privacy

Open **⋯ → Music videos → Open video library** even with playback off. Choose **Add track** to save one entry. **Export loaded tracks** in PiP downloads a blank JSON template for this song and up to three upcoming tracks. Fill in `youtubeId` values and use **Import → Preview** in the library. Check replacements before applying changes. Back up your links with **Export → Full backup with video IDs → Download JSON**.

PiP remembers your choice and shares the library across Plex accounts in this browser profile. Closing PiP stops the player. Turn off **Play saved videos** to stop autoplay across sessions without erasing your links.

With videos on, PiP checks the next song’s link locally. YouTube loads only for the current song when Plex confirms it and there’s a saved link. YouTube receives the video ID, Plex Web origin, IP address and browser information before playback. See the [YouTube Terms of Service](https://www.youtube.com/t/terms) and [Google Privacy Policy](https://policies.google.com/privacy).

No new playback history is recorded. **Previous video checks** appears for records left by older builds. Export or delete them there. All downloads can contain listening data. Review them before sharing.

For help, visit the [project](https://github.com/StevenPartridge/plex-lyrics) or [report a problem](https://github.com/StevenPartridge/plex-lyrics/issues). Include browser, extension and Plex Web versions. Keep tokens, server addresses and listening data private.
