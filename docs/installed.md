# Plex Lyrics PiP

Keep your Plex Web lyrics and controls in a floating window. This independent extension works only on [Plex Web](https://app.plex.tv/). It requires a browser with Document Picture-in-Picture enabled.

## Load a local build

- **Firefox or Zen** — Open `about:debugging`, choose **This Firefox → Load Temporary Add-on**, and select the Firefox ZIP. If the launcher is missing, enable **Access your data for https://app.plex.tv** for this extension. Temporary installations end when you restart the browser.
- **Chrome** — Extract the Chrome ZIP. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose the directory containing the extracted manifest.

Reload Plex Web, start playing a song in this tab and click **Lyrics PiP**. Plex supplies the lyrics, so some songs have plain text or no lyrics. Use **Hide** for compact controls and **Show Lyrics** to return. Open **⋯** for display options.

## Your choices

Lyrics and the loaded queue work without video services. The extension remembers window and display preferences in the Plex Web site data. It has no analytics.

**Music videos** is optional. Enabling it sends artists and titles to TheAudioDB and can involve Wikidata and YouTube. Firefox and Zen also need permission to share website content. Use the extension toolbar button on Plex Web if you want to grant it. Skipping and local match history are separate choices. All three start off each session. Choose **Return to Plex** to resume the recording.

Open **⋯ → Video matches** to review, download or clear saved checks. Saved checks are shared by Plex accounts in the same browser profile. Exports can include listening history and upcoming songs.

For help, visit the [project](https://github.com/StevenPartridge/plex-lyrics) or [report a problem](https://github.com/StevenPartridge/plex-lyrics/issues). Include browser, extension and Plex Web versions. Keep tokens, server addresses and listening data private.
