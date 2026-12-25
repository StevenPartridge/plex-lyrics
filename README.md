# Plex Lyrics PiP

Keep lyrics above your other windows, jump to a line and control your music without switching back to Plex Web. You can also [pair songs with your own YouTube links](#add-your-own-music-videos).

[Get the Firefox add-on](https://addons.mozilla.org/en-US/firefox/addon/plex-lyrics-pip/) · [Try the development build in Chrome, Firefox or Zen](#load-a-development-build) · [Troubleshooting](docs/troubleshooting.md)

![Illustration of the floating controller playing Second Sun with the current lyric highlighted, plus its compact layout](images/controller-preview.svg)

Plex Lyrics PiP is an independent extension for [app.plex.tv](https://app.plex.tv/). You can play music from your own server through Plex Web. Opening its self-hosted URL directly won’t load the extension.

## Get started

1. Install the extension and reload Plex Web. In Firefox or Zen, allow **Access your data for https://app.plex.tv** if needed.
2. Play music locally in that tab and click **Lyrics PiP** in the player page.
3. Move the floating window where you want it. Click a timed line to jump to it, or choose **Hide** for compact controls. **Show Lyrics** brings the expanded window back.

Plex supplies the lyrics. A song can have timed lyrics that follow playback, plain text, or no lyrics at all. Browse your library freely while PiP stays open. If browsing closes Plex’s lyrics panel, the lyrics return when you leave the tab or focus PiP.

## Load a development build

The [2.29 release build](CHANGELOG.md#229--2026-12-25) includes **Up next** and optional **Music videos**. Store listings may still offer an earlier version. Check your extension version if these controls are missing.

Use the pair of packages from a single successful verification. Each timestamped directory contains the browser ZIPs, unpacked directories and `SHA256SUMS`. Development builds can share a version number.

| Browser | How to load the local build |
| --- | --- |
| Chrome | Go to `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the `chrome/` directory next to the ZIP. If you only have the Chrome ZIP, extract it first. |
| Firefox or Zen | Open `about:debugging` and choose **This Firefox → Load Temporary Add-on**. Select the Firefox ZIP. Load it again after restarting the browser. |

Back up your video library before switching installations. When updating an unpacked build, keep using the same directory and reload the extension so your library stays associated with that installation.

The development manifests target Chrome 116+ and Firefox 151+. Your browser must expose Document Picture-in-Picture on Plex Web. Reload any existing Plex tab after loading the extension. For a missing launcher, unavailable lyrics or remote playback issues, see the [troubleshooting guide](docs/troubleshooting.md).

## Using the window

Start at **320 × 600** for the full controller. Smaller windows reduce the controls to leave room for lyrics. The layout can fit **96 × 96**, though the browser may require a larger window and long lines can wrap across several rows.

| To do this | Use |
| --- | --- |
| Change text size or layout | Use **A−** and **A+** for text size. Under **⋯ → Controls**, choose **Auto**, **Minimal** or **Hidden**. |
| Seek to a timed lyric | Click the line, or Tab to the lyrics and use arrows, Home or End. Enter or Space seeks half a second before the line starts. |
| Rate a track | Open the star, then tap a half star or move with the arrows and press Enter. Select the current score again to clear it in Plex. |
| Reach settings quickly | Press **Alt+,** in PiP. Escape dismisses the menu or rating picker. |
| See what’s next | **Up next** shows an already-loaded successor. In smaller layouts, open **⋯** to see its full title. |

## Add your own music videos

Videos are off by default. You supply the links. PiP can play a linked video in place of the lyrics when Plex reaches that song. Songs without links keep playing in Plex in queue order.

1. Play music locally in Plex Web and keep lyrics visible in PiP. In Firefox or Zen, click the extension’s toolbar button on Plex Web and allow website content sharing.
2. Open **⋯ → Music videos**, read **Privacy & terms** and turn on **Play saved videos**. Close the menu.
3. Under the progress bar, choose **Add music video**. Paste a YouTube URL, short link or 11-character video ID. Select **Only this album** to limit the link to one release.
4. Choose **Save for later** to keep listening in Plex or **Play now** to save and switch. When both durations are known, **Play now** starts near the same percentage of the video. **Return to Plex** resumes the recording where it paused.

PiP remembers your choice across browser restarts. Turn off **Play saved videos** to stop automatic playback without erasing your links. Use **Change video** to replace a link or **Remove → Remove video** to delete it.

You can build a library with playback off. Under **Music videos**, choose **Open video library** to add a track or import a list. **Export loaded tracks** creates a blank JSON template for this song and up to three upcoming songs. Fill in `youtubeId` values and preview the import. See the [video library guide](docs/video-library.md) for spreadsheets, conflicts and backups, or [troubleshoot playback](docs/troubleshooting.md#optional-videos-wont-start).

## Privacy

Ordinary playback uses the lyrics and player state already in Plex Web. Artwork can load from Plex’s image URL. Display preferences stay in Plex site data. The extension leaves the queue panel alone and has no analytics.

- The video library and playback setting stay in extension storage in this browser profile, shared across Plex accounts. Review exports before sharing. The extension never uploads a list.
- With videos on, PiP checks the next song’s link locally. YouTube loads only for the current song when Plex confirms it and there’s a saved link. YouTube receives the video ID, Plex Web origin, IP address and browser information before playback. Closing PiP stops embedded playback without changing your setting.
- This build records no new match history. If records from an earlier build remain, **Previous video checks** lets you export or delete them. Only the latest 500 checks are retained, with expiry after 30 days on PiP open or history access.

Read the [full data and privacy details](PRIVACY.md). For support, [report a problem](https://github.com/StevenPartridge/plex-lyrics/issues/new?template=bug_report.yml) without tokens, server addresses or listening history.

## Development

Use Node.js 22.18 or later in the 22 series, or Node.js 24+, npm 10+, `zip` and `unzip`.

```sh
npm ci
npx playwright-core install --only-shell chromium
npm run verify
```

The checked-in `manifest.json` is the Firefox manifest and the version source for both browsers. Use `npm run build:firefox` to ZIP the extension files unchanged. Use `npm run build:chrome` to generate the Chrome manifest and package Chrome, or `npm run build` for both.

Verification runs static checks, unit tests, harness regressions and offline Chromium tests. It checks both ZIPs against the source files, runs both Firefox lint modes and repeats packaging under different file permissions. Find the verified files under `build/marketplace/<UTC timestamp>/`. These development commands preserve the manifest version.

For a live preview, run `npm run preview` and open the [visual harness](http://127.0.0.1:4173/tests/pip-harness.html?reset) or [offline queue demo](http://127.0.0.1:4173/tests/pip-harness.html?reset&queue). See [marketplace artwork](docs/marketplace.md#promotional-artwork) for the Firefox and Chrome screenshot commands, captions and promo tiles.

[Contributing](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [Native browser checks](docs/browser-smoke.md) · [Release checklist](docs/release-checklist.md) · [Submission record](docs/submissions.md)
