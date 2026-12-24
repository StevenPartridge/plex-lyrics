# Plex Lyrics PiP

Keep lyrics above your other windows, jump to a line, and control your music without switching back to Plex Web.

[Get the Firefox add-on](https://addons.mozilla.org/en-US/firefox/addon/plex-lyrics-pip/) · [Try the development build in Chrome, Firefox or Zen](#load-a-development-build) · [Troubleshooting](docs/troubleshooting.md)

![Illustration of the floating controller playing Second Sun with the current lyric highlighted, plus its compact layout](images/controller-preview.svg)

Plex Lyrics PiP is an independent extension for [app.plex.tv](https://app.plex.tv/). You can play music from your own server through Plex Web. Opening its self-hosted URL directly won’t load the extension.

## Get started

1. Install the extension and reload Plex Web. In Firefox or Zen, allow **Access your data for https://app.plex.tv** if needed.
2. Play music locally in that tab and click **Lyrics PiP** in the player page.
3. Move the floating window where you want it. Click a timed line to jump to it, or choose **Hide** for compact controls. **Show Lyrics** brings the expanded window back.

Plex supplies the lyrics. A song can have timed lyrics that follow playback, plain text, or no lyrics at all. Browse your library freely while PiP stays open. If browsing closes Plex’s lyrics panel, the lyrics return when you leave the tab or focus PiP.

## Load a development build

The [development changes](CHANGELOG.md#unreleased) include **Up next** and experimental **Music videos**. The Firefox store version may differ. No Chrome store link has been verified for this project.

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

Open **⋯ → Music videos**. Use **Open video library** to add or import links with playback off. To play linked videos automatically, review **Privacy & terms** and turn on **Play saved videos**. Firefox and Zen also need website content permission. Request it with the extension toolbar button on Plex Web.

Videos are off by default. PiP remembers your choice when you close the window, reload Plex or restart the browser. Turn off **Play saved videos** to keep videos off until you enable them again.

1. Choose **Add music video** and paste a YouTube URL, short link or 11-character video ID. Select **Only this album** to distinguish a particular release.
2. Choose **Save for later** to keep listening in Plex, or **Play now** to save the link and start the video at about the same percentage of its length when both durations are known. **Return to Plex** resumes the held recording. Use **Change video** to replace a link or **Remove** to delete it.
3. For a batch, choose **Export loaded tracks** in **Music videos**. The JSON template includes the current song and up to three already-loaded successors. Fill in `youtubeId` values and review the import in **Open video library**. The [video library guide](docs/video-library.md) covers spreadsheets, lists prepared by an AI assistant, conflicts and backups.

There is no automatic video search. Linked songs can play automatically while videos are enabled. Songs without links stay in Plex in their original order. Embedded playback remains experimental pending [Phase 7 review](docs/marketplace.md#release-checks).

## Privacy

Ordinary playback uses the lyrics and player state already in Plex Web. Artwork can load from Plex’s image URL. Display preferences stay in Plex site data. The extension leaves the queue panel alone and has no analytics.

- The video library and playback setting stay in extension storage in this browser profile, shared across Plex accounts. Review exports before sharing. The extension never uploads a list.
- With videos on, PiP checks the next song’s link locally. YouTube loads only for the current song when Plex confirms it and there’s a saved link. YouTube receives the video ID, Plex Web origin, IP address and browser information before playback. Closing PiP stops embedded playback without changing your setting.
- This build records no new match history. If records from an earlier build remain, **Previous video checks** lets you export or delete them. Only the latest 500 checks are retained, with expiry after 30 days on PiP open or history access.

Read the [full data and privacy details](docs/marketplace.md#privacy-policy). For support, [report a problem](https://github.com/StevenPartridge/plex-lyrics/issues/new?template=bug_report.yml) without tokens, server addresses or listening history.

## Development

Use Node.js 22.18 or later in the 22 series, or Node.js 24+, npm 10+, `zip` and `unzip`.

```sh
npm ci
npx playwright-core install --only-shell chromium
npm run verify
```

Verification runs static checks, unit tests, harness regressions and offline Chromium tests. It builds both browser packages, checks the ZIP contents and digests, runs both Firefox lint modes and repeats packaging under different file permissions. Find the verified files under `build/marketplace/<UTC timestamp>/`. Use `npm run build` to package without verification. Both commands preserve the version in `manifest.json`.

For a live preview, run `npm run preview` and open the [visual harness](http://127.0.0.1:4173/tests/pip-harness.html?reset) or [offline queue demo](http://127.0.0.1:4173/tests/pip-harness.html?reset&queue). Run `npm run assets` to render [six current promotional views](docs/marketplace.md#promotional-artwork) in `build/marketplace-assets/`.

[Contributing](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [Native browser checks](docs/browser-smoke.md) · [Release checklist](docs/release-checklist.md) · [Submission record](docs/submissions.md)
