export const SPEECH_FILES = Object.freeze([
  'speech/bridge.js', 'speech/engine.html', 'speech/engine.mjs', 'speech/resources.mjs',
  'speech/session.mjs', 'speech/worker.mjs', 'speech/NOTICE.md',
  'speech/assets/kokoro-q8.onnx', 'speech/assets/tokenizer.json', 'speech/assets/checksums.json',
  ...['af_heart', 'am_puck', 'af_bella', 'bf_emma', 'am_michael'].map((id) => `speech/assets/voices/${id}.bin`),
  ...['Kokoro-Apache-2.0', 'Phonemizer-Apache-2.0', 'ONNX-Runtime-MIT', 'ONNX-ThirdPartyNotices', 'eSpeak-NG-GPL-3.0']
    .map((name) => `speech/assets/licenses/${name}.txt`),
  'speech/vendor/runtime.mjs', 'speech/vendor/ort-wasm-simd-threaded.mjs',
  'speech/vendor/ort-wasm-simd-threaded.wasm', 'speech/vendor/checksums.json',
]);
