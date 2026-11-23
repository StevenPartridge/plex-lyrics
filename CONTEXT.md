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

**Prepared intro**:
A spoken DJ intro whose audio is ready to play. Preparing it does not pause music.
_Avoid_: Pending playback, speech request

**Upcoming song**:
The successor currently named in Plex's loaded playback queue; it may change before playback starts.
_Avoid_: Guaranteed next song, incoming song

**Incoming song**:
The song that has just started, identified by Plex's actual now-playing metadata.
_Avoid_: Queue prediction, upcoming song

**Plex rating value**:
Plex's raw integer rating from 0 through 10, where each step is half a displayed star.
_Avoid_: Star count

## Relationships

- The **Launcher** opens exactly one **PiP Controller** for a **Plex Host Page**.
- The **PiP Controller** mirrors one **Lyrics Snapshot** and one **now-playing identity** at a time.
- A **Lyrics Snapshot** contains either **timed lyrics**, **plain lyrics**, or an empty/error state.
- **Controller-only mode** preserves the **expanded size** for the next lyric-visible session.
- A displayed half-star maps to one integer step of the **Plex rating value** using the **Visible Rating Surface**.

## Example dialogue

> **Developer:** "The title changed before the new Lyrics Snapshot arrived. Should the PiP Controller keep its old scroll position?"
> **Domain expert:** "No. A new now-playing identity resets the Lyrics Surface view to the top immediately; timed lyrics may resume active-line tracking when the new snapshot arrives."

## Flagged ambiguities

- “Controller” can mean the visible **PiP Controller** or the lifecycle Module in code. In product language it means the visible surface; architecture documents say “controller Module” for coordination code.
- Plex displays stars from 0 to 5, but the **Plex rating value** is raw 0–10. Never pass displayed star counts directly to Plex.
