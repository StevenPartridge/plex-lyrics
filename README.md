# Plex Lyrics PiP

WebExtension helper for Plex Music listeners who want Plex Web lyrics in a local Picture-in-Picture window.

Plex lyrics are useful, but the web player keeps them tied to the Plex tab. This extension adds a small `Lyrics PiP` button inside Plex Web and mirrors the lyrics Plex already shows into a portrait Picture-in-Picture window.

## Features

- Opens a focused lyrics Picture-in-Picture view from Plex Web.
- Uses a touch-first controller layout with large previous, play/pause, next, and seek controls.
- Shows track title, artist, album, elapsed time, duration, and volume.
- Gives volume a dedicated full-height column beside now-playing, playback, progress, and the bottom dock.
- Mirrors Plex's displayed album art behind the controller with a soft directional fade.
- Uses the browser's native system UI font stack for dependable platform rendering.
- Combines lyric sizing and visibility into one contextual control: `A− · Hide · A+` while lyrics are visible and `Show Lyrics` while they are hidden.
- Pins lyrics closed, asks the browser to resize PiP around the controller, and lets artwork and controls fill later manual resizes; `Show Lyrics` restores the expanded size.
- Expands the compact rating tile into an inline five-star control, supports Plex's half-star scores, and collapses after selection or an outside click. Below 320 px, the picker temporarily uses the lyrics-tools row to keep playback controls in place.
- Resets lyrics to the top as soon as now-playing changes, so a new song's intro begins at the start of its lyric sheet.
- Places the contextual lyrics control and rating trigger together in a bottom dock immediately above the lyrics.
- Uses a square, window-flush top-left corner leaf for Close: a small resting surface with a full touch target that expands on hover or keyboard focus.
- Lets you browse Plex, change playlists, or open its queue without forcing its lyrics panel back open.
- Resumes the lyrics panel when you leave the Plex tab or return to PiP, including controller-only mode.
- Shows a browsing state when Plex lyrics are hidden, while media and volume controls keep working.
- Mirrors Plex-provided timed or plain lyrics without fetching another source.
- Makes synced lyric lines clickable (and keyboard accessible) to jump to half a second before that line begins.
- Distinguishes no lyrics and Plex lyric load errors inside the PiP empty state.
- Stores the last PiP viewport size, lyric text size, and lyric visibility mode as local UI preferences.
- Keeps the toolbar icon passive; there is no popup or background keep-open mode.

## Browser Support

Plex Lyrics PiP depends on the Document Picture-in-Picture API. The marketplace manifest targets:

- Chrome 116 or newer.
- Firefox 151 or newer, including compatible Firefox-based browsers where Document Picture-in-Picture is enabled.

The public marketplace build injects only on `https://app.plex.tv/*`. Self-hosted Plex URLs can be revisited later with an opt-in permission flow, but the default package stays narrow for store review.

## Installation

### Temporary Firefox Load

1. Open Firefox and go to `about:debugging`.
2. Click `This Firefox`.
3. Click `Load Temporary Add-on`.
4. Select this repository's `manifest.json`.
5. If Firefox or Zen does not enable it automatically, open the extension's permissions and enable `Access your data for https://app.plex.tv`.

### Temporary Chrome Load

1. Open Chrome and go to `chrome://extensions`.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select this repository folder.

## Usage

1. Open Plex Web and start music playback.
2. Click the in-page `Lyrics PiP` button.
3. Use `Hide` for a compact media-controller-only window and `Show Lyrics` to restore the expanded lyric view.
4. While lyrics are visible, use the flanking `A−` and `A+` segments to tune lyric size.
5. Use the speaker button and volume slider to control Plex playback volume.
6. Use the compact star or score tile to open the inline half-star rating control and rate the current track through Plex.
7. Click a synced lyric line to jump to just before it begins.
8. Return to Plex to browse freely. When you switch tabs, leave the browser, or focus PiP, lyrics resume automatically.
9. Close PiP when you are done.

## Manual Smoke Test

- Open PiP from the injected `Lyrics PiP` button: PiP should open after the trusted page click.
- Timed lyrics: the current Plex line should be highlighted and smoothly scrolled in PiP.
- Timed lyric seeking: clicking a future or earlier line should seek to 0.5 seconds before its Plex timestamp without changing play/pause state; `Enter` and `Space` should work from a focused line too.
- Plain lyrics: the PiP should show the lyric sheet without implying live sync.
- Lyrics control: `A− · Hide · A+` should resize lyrics in 2 px steps or hide them; hidden mode should collapse this to `Show Lyrics` and remember both settings.
- Pinned controller: `Hide` should remove the lyric area and shrink PiP around now-playing, rating, volume, progress, and playback controls; `Show Lyrics` should restore its previous expanded size.
- Bottom dock: the contextual lyrics control and compact star rating trigger should stay on one row at normal widths and adapt without horizontal overflow at the 240 px minimum.
- Close leaf: the top-left × should occupy only the corner at rest, expand to show `Close` on hover/focus, and retain a 44 px hit target.
- Volume: the dedicated right-side column should span the controller height, follow Plex's 0–100 volume control, and toggle mute from its speaker button.
- Rating: the compact tile should show `☆` when unrated or the current orange score over a subdued star when rated; opening it should expand inline, expose ten half-star choices, close on selection or an outside click, and pass the exact score through Plex. Choosing the selected score again should clear it.
- Track change: advancing to a different title during its silent intro should reset the lyric viewport to the top instead of preserving the previous song's scroll position.
- Artwork: the current cover should appear behind the controller, fading from the left into the control surface, and update on track changes.
- No lyrics: the PiP should show `No lyrics for this song` and keep watching for the next track.
- Plex lyric load error: the PiP should show `Plex could not load lyrics`.
- Browsing Plex: return to the Plex tab, open its queue or another playlist, and keep browsing for at least ten seconds. The extension must not reopen lyrics. Media controls in PiP should remain available.
- Resume: switch tabs, focus another application, or return to PiP. Plex lyrics should reopen and tracking should resume. Return to Plex again to confirm it yields each time.
- Close PiP: Plex lyrics should stop being forced open.

## Privacy

Plex Lyrics PiP does not fetch lyrics, call external APIs, run analytics, or transmit listening data elsewhere. Lyric text, artwork URLs, and track metadata stay in the current Plex page and PiP window. When you explicitly choose a star score, the extension operates Plex Web's existing rating control so Plex can save that rating. Artwork and ratings are not persisted by the extension. The only extension-saved values are the last expanded PiP viewport size, lyric text size, and lyric visibility mode, stored locally as UI preferences.

## Packaging

Install the pinned developer tooling with `npm ci`, then run the complete verification workflow:

```sh
npm run verify
```

For packaging without the full verification pass, run:

```sh
npm run build
```

The script writes deterministic Chrome and Firefox review ZIPs under `build/marketplace/` and includes only the intended runtime files, icons, README, and license. `manifest.json` is the only release-version source.

For an uncached visual preview of the production runtime, run `npm run preview` and open [the local harness](http://127.0.0.1:4173/tests/pip-harness.html?reset). Its Browse Plex button exercises the foreground interaction policy without a Plex account. Use `npm run preview -- --port 4175` if the default port is busy.

See [CONTRIBUTING.md](CONTRIBUTING.md), [docs/architecture.md](docs/architecture.md), and [docs/release-checklist.md](docs/release-checklist.md) for the development and release process.
