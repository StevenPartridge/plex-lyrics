# Keep a classic-script, store-reviewable runtime

Plex Lyrics PiP uses ordered IIFE Modules loaded directly by `manifest.json`, with CSS retained inside the PiP View Implementation. We rejected a framework, runtime bundler, and separate stylesheet because they add generated artifacts and review complexity without improving the single-page extension's behavior, testing leverage, or locality.
