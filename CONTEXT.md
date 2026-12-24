# Plex Lyrics PiP

Plex Lyrics PiP mirrors the music state already present in Plex Web into a local Document Picture-in-Picture controller without becoming a separate media or lyrics provider.

## Language

**Plex Host Page**:
The `https://app.plex.tv` document that owns playback, lyrics, metadata, volume, and rating state.
_Avoid_: Backend, Plex API

**Launcher**:
The injected `Lyrics PiP` button that opens the local Picture-in-Picture window from a trusted user gesture.
_Avoid_: Toolbar popup, extension popup

**PiP Controller**:
The touch-first Picture-in-Picture surface containing now playing, transport, progress, volume, rating, and lyric controls.
_Avoid_: Popup, companion app

**Controller-only mode**:
The compact PiP presentation in which lyrics are hidden while all media controls remain available.
_Avoid_: Collapsed player, mini player

**Expanded size**:
The last persisted PiP width and height used while lyrics are visible.
_Avoid_: Window size, compact size

**Lyrics Surface**:
The Plex Host Page panel from which the extension reads timed or plain lyrics.
_Avoid_: Lyrics provider, lyrics API

**Browsing Plex**:
The period in which the listener controls the Plex Host Page while the PiP Controller remains open. Lyrics resume automatically when the listener leaves the Plex tab or returns to PiP.
_Avoid_: Idle timeout, paused playback

**Timed lyrics**:
Plex lyrics with per-line start offsets and an active line that follows playback.
_Avoid_: Synced text

**Plain lyrics**:
Plex lyrics without usable per-line timing.
_Avoid_: Static lyrics

**Lyrics Snapshot**:
A display-ready reading of lyric mode, lines, timing, active line, and empty/error state at one moment.
_Avoid_: Lyrics response, payload

**Now-playing identity**:
The normalized title-and-artist pair used to recognize a track change.
_Avoid_: Track ID, rating ID

**Visible Rating Surface**:
The on-screen Plex rating container whose width defines rating coordinates even when its slider thumb has transformed geometry.
_Avoid_: Slider thumb, rating track

**Plex rating value**:
Plex's raw integer rating from 0 through 10, where each step is half a displayed star.
_Avoid_: Star count

### Video library

**Video library** is the collection of tracks and optional YouTube IDs a listener saves in the extension in one browser profile. Tracks may have no link yet.

A **saved link** associates an artist and title with a YouTube video ID. An album can narrow it to a particular release. A track saved for that album takes priority over a general entry.

**Play saved videos** is the listener’s choice to play linked videos automatically in PiP. It defaults to off. This extension remembers the choice across Plex accounts in the same browser profile. Closing PiP stops playback without changing the choice.

A **queue occurrence** is one position in Plex’s loaded playback order. Two copies of a song can share a saved link and still have separate turns. Queue identifiers stay on the Plex Host Page.

**Previous video checks** are records from older development builds in Plex site data. They are available for export and deletion. Only a reviewed import adds them to the video library.

## Relationships

- The **Launcher** opens exactly one **PiP Controller** for a **Plex Host Page**.
- The **PiP Controller** mirrors one **Lyrics Snapshot** and one **now-playing identity** at a time.
- A **Lyrics Snapshot** contains either **timed lyrics**, **plain lyrics**, or an empty/error state.
- **Controller-only mode** preserves the **expanded size** for the next lyric-visible session.
- A displayed half-star maps to one integer step of the **Plex rating value** using the **Visible Rating Surface**.
- **Save for later** keeps the current queue occurrence with Plex. **Play now** requests a handoff to the chosen video during this occurrence.
- **Up next** follows the immediate loaded successor, including songs without a saved link. With videos enabled, PiP checks that link locally. Only the current queue occurrence confirmed by Plex can load a YouTube player.

## Example dialogue

> **Developer:** "The title changed before the new Lyrics Snapshot arrived. Should the PiP Controller keep its old scroll position?"
> **Domain expert:** "No. A new now-playing identity resets the Lyrics Surface view to the top immediately; timed lyrics may resume active-line tracking when the new snapshot arrives."

## Flagged ambiguities

- “Controller” can mean the visible **PiP Controller** or the lifecycle Module in code. In product language it means the visible surface; architecture documents say “controller Module” for coordination code.
- Plex displays stars from 0 to 5, but the **Plex rating value** is raw 0–10. Never pass displayed star counts directly to Plex.
