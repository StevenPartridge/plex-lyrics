import { ort, phonemize } from './vendor/runtime.mjs';
import { createSession, VOICE_IDS } from './session.mjs';
import { packagedFetch } from './resources.mjs';

// The inference runtime can read only this packaged directory, even if a dependency tries a CDN.
const base = new URL('.', import.meta.url);
self.fetch = packagedFetch(base, self.fetch.bind(self));
ort.env.wasm.numThreads = 1; // Plex does not provide cross-origin isolation for shared memory.
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = new URL('vendor/', base).href;

let loading;
async function load() {
  if (!loading) {
    loading = (async () => {
      const [model, tokenizer, ...styles] = await Promise.all([
        ort.InferenceSession.create(new URL('assets/kokoro-q8.onnx', base).href, { executionProviders: ['wasm'] }),
        self.fetch(new URL('assets/tokenizer.json', base)).then((response) => response.json()),
        ...VOICE_IDS.map((id) => self.fetch(new URL(`assets/voices/${id}.bin`, base))
          .then((response) => response.arrayBuffer()).then((buffer) => new Float32Array(buffer))),
      ]);
      return { model, vocab: tokenizer.model.vocab, voices: new Map(VOICE_IDS.map((id, index) => [id, styles[index]])) };
    })().catch((error) => { loading = null; throw error; });
  }
  return loading;
}
async function generate(text, voice) {
  const { model, vocab, voices } = await load();
  const phonemes = await phonemize(text, voice.startsWith('b') ? 'b' : 'a');
  const tokens = Array.from(phonemes).filter((letter) => Object.hasOwn(vocab, letter)).map((letter) => vocab[letter]);
  if (!tokens.length) throw new Error('No speech tokens');
  const chunks = [];
  for (let start = 0; start < tokens.length;) {
    let end = Math.min(start + 480, tokens.length);
    if (end < tokens.length) {
      const space = tokens.lastIndexOf(vocab[' '], end);
      if (space > start + 350) end = space + 1;
    }
    const part = tokens.slice(start, end);
    const ids = BigInt64Array.from([0, ...part, 0], BigInt);
    const offset = Math.min(part.length, 509) * 256;
    const output = await model.run({
      input_ids: new ort.Tensor('int64', ids, [1, ids.length]),
      style: new ort.Tensor('float32', voices.get(voice).slice(offset, offset + 256), [1, 256]),
      speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
    });
    chunks.push(output.waveform.data);
    start = end;
  }
  const audio = new Float32Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { audio.set(chunk, offset); offset += chunk.length; }
  return { audio };
}
const session = createSession({ load, generate, onIdle: () => self.postMessage({ type: 'idle' }) });
self.onmessage = ({ data }) => { if (data?.type === 'connect' && data.port) session.connect(data.port); };
