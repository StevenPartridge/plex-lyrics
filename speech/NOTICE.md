# Bundled local speech

All inference code, model weights, tokenizer data, and voice styles are included in the extension. No CDN, model download, telemetry, account, or speech API is used at runtime. The worker accepts only the five packaged voices and bounded plain text. Its fetch policy and extension CSP allow only packaged speech resources.

## Sources and licenses

- **Kokoro v1.0 q8 ONNX model and tokenizer**: `onnx-community/Kokoro-82M-v1.0-ONNX`, revision `1939ad2a8e416c0acfeecc08a694d14ef25f2231`, originally developed by hexgrad. Source: https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231 . Apache 2.0; see `assets/licenses/Kokoro-Apache-2.0.txt`.
- **Heart, Puck, Bella, Emma, Michael voice styles and English phonemization rules**: `kokoro-js@1.2.1`, source revision `664c76a704021239ba59c84dcbaa4d3dece01fe9`. Source: https://github.com/hexgrad/kokoro/tree/664c76a704021239ba59c84dcbaa4d3dece01fe9/kokoro.js . Apache 2.0. The readable upstream phonemization source is retained in this repository at `speech/vendor/kokoro-phonemize.mjs` and is bundled unchanged into `vendor/runtime.mjs`.
- **ONNX Runtime Web 1.22.0**: https://github.com/microsoft/onnxruntime/tree/v1.22.0 . MIT; see `assets/licenses/ONNX-Runtime-MIT.txt`. The JavaScript and matching single-thread-compatible WASM/glue are pinned together. The vendor build replaces ONNX’s generic dynamic URL import with the one statically named packaged glue module; this narrowing is explicit and reproducible in the vendor script.
- **phonemizer 1.2.1**: https://github.com/xenova/phonemizer.js . Its JavaScript wrapper is Apache 2.0; see `assets/licenses/Phonemizer-Apache-2.0.txt`. It embeds **eSpeak NG**, licensed under GPL v3 or later; see `assets/licenses/eSpeak-NG-GPL-3.0.txt` and upstream sources at https://github.com/espeak-ng/espeak-ng . The wrapper's license does not replace the embedded engine's license.

Model/voice checksums are in `assets/checksums.json`; runtime checksums are in `vendor/checksums.json`. The repository's pinned `package-lock.json`, `speech/vendor/runtime-entry.mjs`, upstream phonemization source, and `scripts/vendor-speech.mjs` reproduce the JavaScript runtime and copy its matching WASM. Run `npm ci` followed by `npm run speech:vendor`; `node scripts/vendor-speech.mjs --check` checks the vendored output without changing files. Third-party licenses apply to their respective files; the extension's own source retains its existing license.

## Local lifetime

The engine runs in a worker owned by a hidden extension frame, reached through an isolated content-script port handoff. Generated PCM is held in a worker-local 24 MiB / 32-clip LRU, keyed by exact text and voice. Each open PiP also retains an 8 MiB / eight-clip decoded LRU, cleared on close, so repeated speech need not wait for a busy inference worker. It is never written to site storage or sent elsewhere. Canceled results may finish populating that cache, but cannot play. The worker is disposed two minutes after its last PiP client closes, releasing weights and cached audio. Page navigation also discards it.
