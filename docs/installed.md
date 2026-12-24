# Plex Lyrics PiP

Keep your Plex Web lyrics and controls in a floating window. This independent extension works only on [Plex Web](https://app.plex.tv/). It requires a browser with Document Picture-in-Picture enabled.

## Load a local build

- **Firefox or Zen** — Open `about:debugging`, choose **This Firefox → Load Temporary Add-on**, and select the Firefox ZIP. If the launcher is missing, enable **Access your data for https://app.plex.tv** for this extension. Temporary installations end when you restart the browser.
- **Chrome** — Extract the Chrome ZIP. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose the directory containing the extracted manifest.

Reload Plex Web, start playing a song in this tab and click **Lyrics PiP**. Plex supplies the lyrics, so some songs have plain text or no lyrics. Use **Hide** for compact controls and **Show Lyrics** to return. Open **⋯** for display options.

## Your choices

Lyrics and the loaded queue work without video services. The extension remembers window and display preferences in the Plex Web site data. It has no analytics.

## Music videos

Open **⋯ → Music videos → Open video library** to add links or import a list. **Export loaded tracks** downloads a JSON template for the current song and up to three loaded successors. Fill in `youtubeId` values, then use **Import** in the library and review the preview. The extension keeps your library in this browser profile, shared across Plex accounts. Back it up with **Export** before changing installations.

Videos are off by default. In Firefox or Zen, use the toolbar button on Plex Web to grant website content permission. Review **Privacy & terms** and turn on **Play saved videos** for automatic playback. PiP remembers your choice across Plex accounts in this browser profile. Unlinked songs continue in Plex.

PiP checks the next song’s link locally. YouTube loads only for the current song when Plex confirms it and there’s a saved link. YouTube receives the video ID, Plex Web origin, IP address and browser information before playback. Closing PiP stops the embedded player. Turn off **Play saved videos** to keep videos off next time.

Choose **Add music video** and paste a YouTube link or video ID. **Only this album** limits the link to one release. Choose **Save for later** to keep listening or **Play now** to start the video at about the same percentage of its length when both durations are known. **Return to Plex** resumes the recording. Use **Change video** to edit a link or **Remove** to delete it.

No new playback history is recorded. **Previous video checks** appears for records left by older builds. Export or delete them there. All downloads can contain listening data. Review them before sharing.

For help, visit the [project](https://github.com/StevenPartridge/plex-lyrics) or [report a problem](https://github.com/StevenPartridge/plex-lyrics/issues). Include browser, extension and Plex Web versions. Keep tokens, server addresses and listening data private.
