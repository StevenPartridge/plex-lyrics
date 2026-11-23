# Keep host and data scope narrow

The extension matches exactly `https://app.plex.tv/*`, consumes only Plex-provided page state, and adds no analytics, external lyrics, queue inspection, or new data transmission. Self-hosted Plex support or broader permissions require an explicit opt-in design and a new decision because the current scope is part of the privacy and marketplace-review contract.

ADR 0006 supersedes only the queue-inspection restriction for the user-approved, read-only DJ preparation described there; the remaining boundaries stand.
