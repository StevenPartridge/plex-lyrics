# Remember the listener’s video playback choice

This decision replaces the per-session YouTube opt-in in [ADR 0008](0008-use-a-local-video-library.md) and [ADR 0009](0009-isolate-the-youtube-player.md). The listener can reopen PiP without enabling videos each time.

## Decision

**Play saved videos** defaults to off, including for users upgrading from session-only playback. A trusted choice in PiP can enable playback across sessions. Store one boolean in extension-origin IndexedDB, separate from track entries. A library import or a Plex site preference cannot enable playback. The setting applies to this extension installation across Plex accounts in one browser profile.

Restore the choice only when PiP opens. [Firefox permission checks](0007-optional-video-consent-and-history.md) apply on every restore. A missing choice or failed permission check leaves videos off. Ignore late results after cancellation, replacement or close.

Closing PiP releases playback and preserves the choice. Turning videos off or revoking website content permission stops playback and clears the opt-in. The video library remains available.

## Scope

The preference covers only the existing YouTube player for a confirmed linked song. The immediate successor lookup remains local. Queue limits and extension permissions stay unchanged. The preference does not enable background playback, catalog searches, automatic skipping or collection of playback history.
