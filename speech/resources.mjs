const allowed = new Set(['assets/kokoro-q8.onnx', 'assets/tokenizer.json',
  ...['af_heart', 'am_puck', 'af_bella', 'bf_emma', 'am_michael'].map((id) => `assets/voices/${id}.bin`),
  'vendor/ort-wasm-simd-threaded.mjs', 'vendor/ort-wasm-simd-threaded.wasm']);

export function packagedFetch(baseUrl, read) {
  const base = new URL(baseUrl);
  return (input, options) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, base);
    const method = options?.method || input?.method || 'GET';
    if (url.protocol !== base.protocol || url.host !== base.host || url.username || url.password
      || !url.pathname.startsWith(base.pathname) || url.search || url.hash || method !== 'GET'
      || !allowed.has(url.pathname.slice(base.pathname.length))) {
      return Promise.reject(new Error('Packaged speech resources only'));
    }
    return read(input, options);
  };
}
