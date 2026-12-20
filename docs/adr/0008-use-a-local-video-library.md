# Use a local library of listener-selected YouTube links

Phase 6 amends [ADR 0006](0006-prepare-videos-from-the-loaded-plex-queue.md) and [ADR 0007](0007-optional-video-consent-and-history.md). The host restriction, loaded queue limit, per-session consent for YouTube, Firefox sharing permission and playback ownership checks still apply. This decision retires external matching, automatic skipping and new history collection.

## Why

Listeners can choose a preferred recording, prepare lists in bulk and reuse links across sessions. Local links avoid sending song metadata to discovery services, managing search credentials or guessing whether an upload is the intended recording. The cost is an empty library on first use and the possibility of a wrong or unavailable link.

## Decisions

1. Store tracks and optional YouTube IDs in extension-origin IndexedDB shared by Plex accounts in the same browser profile. Compare artist and title locally, with an optional album. Prefer the exact album row, including an explicit blank, over a general entry. Save only the validated video ID from a URL. Do not use playback outcomes to infer links.
2. Keep bulk operations in the extension options page. Support portable JSON, CSV and tab-separated input, previews, explicit replacements, atomic writes and undo of the latest import in the open page. A copied prompt can help a listener prepare a list externally. The extension performs no research or upload.
3. While PiP is open, read the current occurrence and up to three contiguous successors already loaded in Plex order. Never open or manipulate the queue or request additional data. **Export loaded tracks** emits a blank template for that bounded selection. Exclude Plex queue and server identifiers. The user must supply any larger list.
4. Require video opt-in for this PiP session before consulting individual saved links for playback or loading YouTube. Check only the current song and immediate successor. Preserve ordinary playback for missing or unusable links. Only a confirmed end of an active video can ask Plex to advance once.
5. **Save for later** defers the current occurrence. **Play now** starts a fresh cue at the beginning after rechecking the selection. Manager changes cancel stale lookups and hidden cues while allowing visible playback to continue. Preserve the original recording’s position for a return to Plex.
6. Keep the extension’s full database out of the Plex page. The isolated bridge relays a lookup for one track at a time. Writes and opening the options page need a matching trusted PiP click. Main-world requests and replies can be observed by other scripts on the page. Validate data on each side and in the extension background.
7. Write no new match or playback history. Preserve expiry and the 500-record cap for previous checks in Plex site storage. Offer export and confirmed deletion independently of the library. Treat records imported from old exports as suggestions requiring explicit selection.

## Phase 7 remains open

The existing embedded YouTube player is retained for development. It can send the video ID, site origin and browser request information to YouTube during preparation, even for an upcoming video that never plays. Local selection does not resolve the integration, consent or distribution review. Decide how to handle embedded playback before publication, including the current custom message protocol, [player and platform checks](../marketplace.md#release-checks) and native browser behavior. Percentage-based seeking is outside Phase 6.
