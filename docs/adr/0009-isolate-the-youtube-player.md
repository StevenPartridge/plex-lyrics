# Isolate the official YouTube IFrame Player API

Phase 7 amends [ADR 0008](0008-use-a-local-video-library.md) for development builds. Library storage, the loaded queue limit, session consent, Firefox permission and Plex playback ownership still apply.

## Decision

Keep Up next local. The extension may check the immediate successor against the saved library, but only a confirmed current link can load YouTube. Keep a single player and reuse it after a natural end. A repeat of the same upload uses a fresh frame to distinguish late events.

Use the [documented YouTube API](https://developers.google.com/youtube/iframe_api_reference) for playback and state. The Plex page and extension pages must not execute provider scripts. The extension creates an opaque `data:` document from packaged source and accepts a dedicated message port after checking the source window and origin. The packaged markup contains no user data. Its script can control the nested player, with no access to the Plex DOM, extension APIs or library.

The outer document already has an opaque origin. Its sandbox allows scripts and preserves the embedded player's own origin. The inner iframe starts with an empty `srcdoc` so setting its embed URL cannot issue a request from the opaque document. Plex initiates the actual navigation. This lets the browser provide the real Plex referrer without modifying headers. See [architecture](../architecture.md#youtube-player-isolation) for the origin parameters.

A cue requires API readiness, CUED state and an exact video ID from the public video URL. The session must also confirm Plex ownership and player visibility before starting. A moving audible clock confirms playback. Only a confirmed end for that upload can trigger Next. Sampling stops when the session clears the turn, so a late end cannot disable the next clock.

For **Play now** only, use the held recording’s elapsed fraction to request a corresponding video start when both durations are available. Preserve the Plex position on return. Future occurrences still start at the beginning.

## Consequences

A first cue now includes loading the official library. Successors no longer contact YouTube in advance. This may make transitions slower. If the browser blocks the API, the isolated document or the embed, the session releases the held Plex recording.

This design needs no developer credential, additional extension permissions or hosted page. It does not resolve [publication requirements](../marketplace.md#release-checks), including eligibility checks, client identification, native PiP behavior and marketplace review of remote code.
