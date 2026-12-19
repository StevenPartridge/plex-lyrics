# Separate Firefox sharing permission, video playback and local history

This decision amends [ADR 0006](0006-prepare-videos-from-the-loaded-plex-queue.md). The queue limits, allowed providers and selection checks still apply. Listening history is optional independently of video matching. Every PiP session starts with video matching, skipping and saving off.

## Firefox and Zen

The [Firefox consent model](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) requires an optional-only extension to declare no required transmission. Firefox declares `required: ["none"]` and `optional: ["websiteContent"]`. Site access to app.plex.tv is separate.

The shared page scripts run in the main world to reach Plex playback state. They cannot call extension permissions APIs. Firefox loads two additional scripts at document start. The page-side `firefox-permission.js` requires a positive response before starting matching. The isolated `firefox-bridge.js` exports a boolean check and forwards permission removal. A missing bridge, timeout, denial or a response after cancellation leaves videos off.

`firefox-background.js` handles the actual permission check. Only clicking the extension toolbar button on Plex Web requests permission. A page cannot trigger the browser prompt. A grant alone never starts a search. A removal notifies Plex tabs to stop matching, release playback and clear the session choices. The bridge never transports listening information. Chrome packages omit all three scripts.

## Local records

Saved records live on the Plex Web origin and can span Plex accounts. A separate checkbox authorizes new observations. Opening history, downloading selected records and clearing local history do not start matching. The limit is 500 records or 30 days, with cleanup on PiP open and history access. A browser that never reopens Plex can retain older records on disk. This design avoids a scheduled background task with access to listening history.
