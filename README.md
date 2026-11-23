# Plex Lyrics PiP

WebExtension helper for Plex Music listeners who want Plex Web lyrics in a local Picture-in-Picture window.

Plex lyrics are useful, but the web player keeps them tied to the Plex tab. This extension adds a small `Lyrics PiP` button inside Plex Web and mirrors the lyrics Plex already shows into a portrait Picture-in-Picture window.

## Features

- Opens a focused lyrics Picture-in-Picture view from Plex Web.
- Uses full media controls in roomy windows, a slim transport bar in smaller windows, and play/pause plus next in the smallest windows.
- Fits lyric text to the song's typical line width as the window narrows, keeping one size across active-line changes.
- Offers Auto, Minimal, and hidden media controls through the `⋯` display menu, which stays available in every size.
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
- Stores the last PiP viewport size, lyric text size, lyric visibility, and media-control mode as local UI preferences.
- Offers optional local speech intros for selected songs or artists, only while PiP is open.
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

Resize PiP to switch layouts automatically. The content supports sizes down to 96 × 96 pixels, though your browser may enforce a larger window minimum. Open `⋯` and choose `Minimal` for just play/pause and next, or `Hide controls` to give the window to lyrics. Choose `Auto controls` to restore the responsive controller. The same menu contains lyric size and visibility controls at sizes where the full controller is hidden.

### Optional DJ intros

Open `⋯` and enable **DJ intros**; it starts off. Two albums have researched song-specific DJ bits: the thirteen original songs on the Presidents of the United States of America's 1995 debut have three each; all sixteen standard tracks on Modest Mouse's Good News for People Who Love Bad News have two or three each, including shorter interlude links. Matching songs rotate through all their alternatives in a shuffled order before repeating, with no immediate repeat at refill. Other songs without saved text draw from 42 short DJ links: some introduce the incoming song, some look back at the previous song, some name both, and some simply keep you company between tracks. Ready, eligible links favor templates heard least often this PiP session, with no immediate repeat when another ready line is available. Closing PiP starts fresh rotations next time.

Each link is one spoken clip. Automatic links prefer a complete outgoing-to-incoming handover, such as ‘That was Float On, by Modest Mouse. Next, Enter Sandman, from Metallica.’ Previous-song references use tracks actually observed while PiP is open. Saved song text still wins over saved artist text, then researched song stories, then general links. Stories and saved scripts gain a short bridge that adds missing title/artist names without changing their text or repeating names they already speak. Same-artist handovers name the artist once; the Presidents use their concise authored spoken name. Preview and Hear draft retain their existing behavior. The earlier joke/riddle experiment remains in its [editorial audit](docs/dj-humor-audit.md).

Choose **Listening frequency** in the same menu: **Every eligible song** preserves the original behavior; **Every few songs** skips two song changes after an automatic intro actually starts, making the third change eligible; **Only songs or artists with intros** plays saved song scripts, saved artist scripts, and the bundled researched song bits, in that order, without general or outgoing-song links. Cold, blocked, failed, late, or canceled clips do not restart the spacing: the next ready song boundary remains eligible. Spacing and heard rotations last for the open PiP session. Frequency skips do not use a script, speaker turn, or clock chance. Preview remains independent of automatic frequency. The frequency choice is saved locally and synchronized between Plex tabs; old preferences keep Every eligible song and the existing DJ opt-in.

During an automatic intro, open `⋯` and choose **Skip intro** to stop that intro and immediately resume the same song if DJ still owns its pause. This works during system voice startup too. It leaves DJ enabled and keeps the selected frequency: an intro that started still counts toward spacing; one skipped before starting does not. A user transport or seek action, or a different song/source, prevents DJ from resuming playback. Preview and draft **Stop** controls remain separate.

**Hour / half-hour announcements** has its own switch, enabled by default. Near each local `:00` or `:30`—within three minutes either side—the first automatic clip that actually starts gets one 50% chance to include a time check. Both outcomes are remembered locally, so more song changes or reopening PiP do not reroll that half-hour. The wording distinguishes “coming up to,” “it's,” and “just after” the time, with a brief line suited to the time of day. There is no scheduled interruption if no song starts nearby. Switching announcements off makes no decision and leaves a future chance available; switching back on does not reset a previously considered boundary. The switch is saved and synchronized between Plex tabs. With announcements enabled, Preview may include a time check without using up the automatic chance.

Choose **DJ voice** to use the bundled **Heart** or **Puck** voices. **Auto · Heart (built-in)** is the default. **Bella**, **Emma**, and **Michael** are included under More built-in voices, and **Random · built-in** varies the speaker per song. All five share the same packaged Kokoro model and run entirely on your device, without installing system voices, downloading a model at first use, or contacting a speech service. The model and runtime make the extension download substantially larger. [Bundled speech sources and licenses](speech/NOTICE.md).

System voices remain optional in their own narration, other-language, and character/novelty groups. **Auto · system** prefers ordinary narration and labelled Premium/Enhanced variants; **Random · system** avoids consecutive speaker repeats when possible. Existing saved system voice choices and the old random preference are preserved. The resolved choice and any missing-voice fallback appear below the picker. The browser can silently substitute a system voice; bundled voices use the selected voice style directly.

Use **Test voice** for the same short sentence with each voice, independently of the intro shuffle and clock announcements. It works with DJ off and never changes music playback. The button becomes **Stop sample**, including while speech is preparing. Repeated samples reuse the local cache. **Improve voice quality** explains the built-in and optional system choices.

Use **Preview intro** below the voice picker to audition a bundled song bit for a matching song, or a random built-in DJ link otherwise. It uses the selected DJ voice or Random mode, works with DJ intros off, and keeps music's current play/pause state. It uses the current and previously observed song when available; without metadata, it uses a general music link. Preview has its own rotations and always auditions built-in material, even if the current song has saved custom text. The button becomes **Stop** during the preview; changing voices, disabling DJ, using PiP transport/seek controls, or closing PiP cancels it. Preview is unavailable during an automatic intro or while the speech engine is otherwise occupied.

Frequency and voice appear near the top of the DJ controls. For a custom intro, expand **Intro scripts…** and choose **Add song intro…** (or **Add artist intro…**) for what is currently playing, then save the suggested announcement or your own text. Song-specific text takes priority over artist text, then the built-in pool. Use the same editor to edit or remove an entry. Entries are plain text, limited to 500 characters each, so a growing library needs no stored audio files or TTS service. The built-in lines do not modify your saved entries. Closing the script level stops draft speech and pending generation while retaining the unsaved text and captured target when reopened. Escape inside it closes that level and returns focus to **Intro scripts…**; Escape again closes the menu.

Use **Hear draft** beside Save to audition the editor's exact unsaved text with the selected voice, including with DJ off or music paused. It adds no clock line, makes no clock decision, and advances no automatic script or speaker turn. It never saves; only **Save** changes that captured song or artist entry, even if now playing changes while the editor is open. Empty or over-limit drafts cannot be auditioned. The button becomes **Stop** during preparation and playback. Editing again, opening another entry, dismissing the menu, Cancel, Save, Remove, voice changes, transport/seek, disabling DJ, and closing PiP cancel the draft and invalidate late audio. Editor actions leave the separate random Preview intro and fixed Test voice samples alone.

All three preview actions match the current Plex media element's volume, clamped to 0–100%, sampled again immediately before speech starts after generation. Paused playback and missing song metadata still provide a meaningful volume when the media element exists. With no media element or a non-finite volume reading, previews use 60%. Muted media or zero volume skips speech with an explanation; muting Plex during a preview stops it. Previews never change music's play/pause state.

The [1995 Presidents catalogue](docs/dj-catalogues/pusa-1995.md) and [2004 Modest Mouse catalogue](docs/dj-catalogues/modest-mouse-good-news-2004.md) contain the bundled scripts and their source-backed research notes. They play automatically for matching titles and artist names; no pasting is needed. Common title spellings are included, while live/demo suffixes and bonus songs retain the general links. A song's rotation advances when speech starts. If the reserved bit is cold, another ready unheard bit for that song may play; unheard bits stay available for a later visit.

Automatic intros must be ready at the start or they are skipped. A song must be detected within its first 100 ms; enabling DJ or opening PiP never interrupts the current song. With DJ enabled, built-in voices can read the upcoming title/artist from Plex's already-loaded local playback state, without opening or flashing the queue, moving focus, fetching data, or adding permissions. A changed successor replaces obsolete preparation. The read is conservative: unavailable, loading, stale or unsupported state yields no prediction. Actual incoming metadata always decides playback, so skips, shuffle and reorder cannot make a stale prepared pair announce the wrong song. [Source evidence and limits](docs/dj-queue-source.md).

Preparation starts immediately. The exact queued link comes first; bundled album tracks also reserve one raw story for each of the next four authored songs and the current song, preserving short-interlude coverage. Other songs retain three outgoing links and two reusable generics as safe fallbacks. Each batch holds at most twelve distinct texts, reserving room for the queued link, a relevant clock link, two recent saved scripts and two generics before filling remaining slots with composed album handovers. Album batches prepare one queued variant; other batches can prepare three. The final 30 playback seconds offer one refill after ongoing work finishes. Full ready handovers beat incoming-only speech and outgoing/general fallback lines. A ready standalone saved/story clip may still play after an unexpected jump; an unready override or curated song with no ready unheard bit skips without substituting a generic link. Preparation and cold/blocked/failed/canceled attempts do not advance histories, spacing or clock chances. Random built-in voices keep their speaker reservation until speech actually starts.

Music **keeps playing during preparation**. At the song boundary, only audio already decoded in the PiP can acquire a pause and start synchronously. Cold generation, a busy worker, late metadata, blocked audio, or playback changes cannot cause an intro to interrupt the song later. The exact text/voice worker cache holds at most 24 MiB or 32 clips; each open PiP retains at most 16 MiB or twelve decoded clips. Background clips prepare serially, and a failed clip does not discard the remaining batch. Preview requests go ahead of queued background work and may still need time to generate uncached speech. System voices retain a 250 ms speech-start deadline. Every spoken run has a 45-second watchdog. Timing remains best effort; late detection skips speech. Consecutive repeats with the same title/artist do not trigger another intro.

Closing PiP or disabling DJ cancels pending speech and releases only a pause owned by that intro. Manual transport or seeking cancels without forcing playback to resume. Generated speech is never written to disk or sent elsewhere. The model/cache worker releases its memory two minutes after the last PiP client closes; navigating away also discards it. Packaged asset reads replace external downloads; there is no analytics or cloud speech service. The narrow local DJ queue read stays within the Plex page. Bulk catalogue import and fact gathering remain future work.

## Manual Smoke Test

- Open PiP from the injected `Lyrics PiP` button: PiP should open after the trusted page click.
- Timed lyrics: the current Plex line should be highlighted and smoothly scrolled in PiP.
- Timed lyric seeking: clicking a future or earlier line should seek to 0.5 seconds before its Plex timestamp without changing play/pause state; `Enter` and `Space` should work from a focused line too.
- Plain lyrics: the PiP should show the lyric sheet without implying live sync.
- Lyrics control: `A− · Hide · A+` should adjust the preferred lyric size or hide lyrics. The displayed size scales to fit the window. Hidden mode should collapse this to `Show Lyrics` and remember both settings.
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
- DJ: use Preview with DJ off, music playing, and music paused; check the selected voice and unchanged playback state. Check incoming, previous, and both-song references after changing tracks, including consecutive songs by the same artist. Check Stop, voice changes, and close cancel preview. Enable DJ intros and play another song without saved text; music should resume after one short clip. Near `:00` or `:30`, a time check may play once, without rerolling on subsequent songs or reopening PiP. Choose another DJ voice and check persistence. Save a song or artist intro and check it keeps its own wording. Test next/seek, disable, and close during speech. With DJ off or no local voice, automatic playback should be uninterrupted.

## Privacy

Plex Lyrics PiP does not fetch lyrics, call external APIs, run analytics, or transmit listening data elsewhere. Lyric text, artwork URLs, and track metadata stay on your device in the Plex page, PiP, and the local speech worker as needed. When you explicitly choose a star score, the extension operates Plex Web's existing rating control so Plex can save that rating. Artwork and ratings are not persisted by the extension. The extension saves the expanded PiP viewport size, lyric text size, lyric visibility, media-control mode, DJ opt-in, listening frequency, time-announcement switch, DJ voice choice, last considered half-hour timestamp, and user-authored song/artist intro text locally. These use Plex Web origin local storage, which is accessible to that origin and is cleared with its site data; they are not synced to Plex or across browsers. Built-in speech uses only the packaged Kokoro weights, voice styles, and WASM engine. Generated audio remains in a bounded memory cache and is never persisted or transmitted. Optional system speech uses only voices reported by the browser as local (`SpeechSynthesisVoice.localService`); remote voices are excluded.

## Packaging

For a store upload, add the new version's notes to `CHANGELOG.md`, then run `npm run release -- <new-version>`. This command requires a version higher than the current manifest, advances it once, and runs the complete verification workflow. Use the ZIPs reported by that successful release run. A failed verification restores the manifest if it has not been edited concurrently, so the same target version can be retried.

Install the pinned developer tooling with `npm ci`, then run the complete verification workflow:

```sh
npm run verify
```

For packaging without the full verification pass, run:

```sh
npm run build
```

The script writes deterministic Chrome and Firefox review ZIPs under `build/marketplace/` and includes only the intended runtime files, icons, README, and license. `manifest.json` is the only release-version source. The `build` and `verify` commands preserve the current version for development; use `release` when preparing a new store upload.

For an uncached visual preview of the production runtime, run `npm run preview` and open [the local harness](http://127.0.0.1:4173/tests/pip-harness.html?reset). Its Browse Plex button exercises the foreground interaction policy without a Plex account. Use `npm run preview -- --port 4175` if the default port is busy.

To browse and author the built-in DJ catalogue, run `npm run dj:edit` and open [DJ Script Studio](http://127.0.0.1:4174/). Filter or search links and time-check endings, add or duplicate a line, edit or delete it, and preview it with sample track metadata and installed local voices. Same-artist and missing-metadata scenarios show when each script is eligible. Changes remain a browser-local draft until **Save to catalogue** writes `pip-dj-content.js`. For a ZIP installation, run `npm run build`, load/reload the updated browser package, then reload Plex. For a direct source-loaded development install, reload the extension and Plex. JSON export/import provides a portable draft copy. Saving refuses to overwrite concurrent source edits. Each daypart retains at least one ending, and the library retains one general link. Use `npm run dj:edit -- --port 4176` for another port. The loopback-only tool is development tooling and is excluded from browser packages. Choose **Researched albums** to edit either existing album or add one with canonical artist/title names, aliases, ordered tracks, and two or three bits per track. Mark short interludes explicitly, keep sources in research notes, and use optional spoken forms only through explicit `{title}` / `{artist}` placeholders. The exact rendered text is previewed beside each bit. **Audition album** plays all variants or the first of each track in sequence using a local voice, showing album/track/variant progress; Stop, edits, switching tabs and leaving the tool cancel it without controlling Plex or saving. Album edits participate in browser drafts, Undo, JSON export/import, validation and revision conflicts. Legacy link-only drafts/imports retain the albums. See the [authoring/runtime contract](docs/dj-catalogues/README.md).

To exercise a specific DJ link in the harness, add `&djSample=incoming-01`, `&djSample=back-01`, or `&djSample=link-01`. Incoming links work with Preview immediately. Previous/both-song links need an observed track change first; enable DJ intros and press Next. This fixture pins a real catalogue entry without changing the packaged runtime.

See [CONTRIBUTING.md](CONTRIBUTING.md), [docs/architecture.md](docs/architecture.md), and [docs/release-checklist.md](docs/release-checklist.md) for the development and release process.
