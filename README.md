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

The development manifests target Chrome 116+ and Firefox 151+. Your browser must expose Document Picture-in-Picture on Plex Web. Reload any existing Plex tab after loading the extension. For a missing launcher, unavailable lyrics or remote playback issues, see the [troubleshooting guide](docs/troubleshooting.md).

## Using the window

Start at **320 × 600** for the full controller. Smaller windows reduce the controls to leave room for lyrics. The layout can fit **96 × 96**, though the browser may require a larger window and long lines can wrap across several rows.

| To do this | Use |
| --- | --- |
| Change text size or layout | **A−** and **A+**, or **⋯ → Display**. Choose Auto, Minimal or Hide controls. |
| Seek to a timed lyric | Click the line, or Tab to the lyrics and use arrows, Home or End. Enter or Space seeks half a second before the line starts. |
| Rate a track | Open the star, then tap a half star or move with the arrows and press Enter. Select the current score again to clear it in Plex. |
| Reach settings quickly | Press **Alt+,** in PiP. Escape dismisses the menu or rating picker. |
| See what’s next | **Up next** shows an already-loaded successor. In smaller layouts, open **⋯** to see its full title. |

## Privacy and optional videos

Ordinary playback uses the lyrics and player state already in Plex Web. Artwork can load from Plex’s image URL. The extension remembers your display preferences in Plex site data. There is no analytics service. The queue stays closed unless you open it yourself.

**Music videos**, saving local history and skipping all start off each PiP session. You can use all lyric features without them.

- In **⋯ → Music videos**, review the notice before enabling playback. On Firefox or Zen, clicking the extension toolbar button on Plex Web requests separate permission to share website content. You can revoke it in `about:addons`.
- Enabling matching sends the current and next artist and song title to TheAudioDB. Matching may use Wikidata and YouTube. A matched YouTube video can replace the lyrics automatically. A catalog link can be wrong or unplayable. Press **Play** or **Unmute** inside the video if prompted, or choose **Return to Plex**.
- **Skip songs without videos** can skip the current track immediately. It checks up to three songs ahead in the order Plex has already loaded. A catalog outage or a player timeout leaves playback with Plex. Turn skipping off to resume after a run of misses.
- Choose **Save match history locally** before starting videos if you want the first checks included. **⋯ → Video matches** lets you review, export or delete checks even with videos off. Only the latest 500 are kept. Records aged 30 days expire on PiP open or history access. All Plex accounts in this browser profile share these records.
- JSON exports may include upcoming songs. Review them before sharing. **Advanced curation** lets you copy a research prompt. The extension never uploads the file.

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
