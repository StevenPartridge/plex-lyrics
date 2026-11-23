# Package local neural speech behind a prepared-audio Interface

Bundle Kokoro q8 weights and curated voice styles with a pinned WASM engine so DJ quality does not depend on installed system voices, while retaining system speech as an optional Adapter. This is a deliberate exception to ADR 0001's classic-script-only runtime: the UI remains classic scripts, while a narrowly web-accessible extension frame and dedicated worker isolate vendored inference code, enforce packaged-only reads, and maintain a bounded in-memory speech cache without broader host permissions, telemetry, cloud synthesis, or queue inspection. The larger download and inference latency are accepted; generation must finish before a Prepared intro may acquire a music pause, and stale or late work is discarded while music continues.

ADR 0006 permits a separate, narrow local queue read for background DJ preparation. The speech worker itself has no queue access, and ready-at-start-or-skip playback remains mandatory.
