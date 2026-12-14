# Keep host and data scope narrow

ADR 0006 amends the original queue and transmission limits for Up next and opt-in music videos. The host restriction still applies.

The extension matches exactly `https://app.plex.tv/*`, consumes only Plex-provided page state, and adds no analytics, external lyrics, queue inspection, or new data transmission. Self-hosted Plex support or broader permissions require an explicit opt-in design and a new decision because the current scope is part of the privacy and marketplace-review contract.
