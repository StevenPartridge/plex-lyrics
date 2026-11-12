const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const importSpeech = (name) => import(pathToFileURL(path.join(__dirname, '../speech', name)));
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function port() {
  const messages = [];
  return { messages, start() {}, close() {}, postMessage(message) { messages.push(message); },
    send(data) { this.onmessage({ data }); } };
}

test('worker caches exact text/voice pairs and cancellation discards responses without losing the cache', async () => {
  const { createSession } = await importSpeech('session.mjs');
  const generated = [];
  let finish;
  const session = createSession({ load: async () => {}, onIdle() {},
    generate: (text, voice) => new Promise((resolve) => { generated.push([text, voice]); finish = resolve; }) });
  const client = port(); session.connect(client);
  client.send({ type: 'prepare', id: 1, text: 'Sample', voice: 'af_heart' }); await settle();
  client.send({ type: 'cancel', id: 1 });
  finish({ audio: new Float32Array([0.1, 0.2]) }); await settle();
  assert.equal(client.messages.some((item) => item.id === 1), false);
  client.send({ type: 'prepare', id: 2, text: 'Sample', voice: 'af_heart' }); await settle();
  assert.equal(generated.length, 1);
  assert.equal(client.messages.at(-1).cached, true);
  assert.deepEqual([...new Float32Array(client.messages.at(-1).audio)], [...new Float32Array([0.1, 0.2])]);
  client.send({ type: 'prepare', id: 3, text: 'Sample', voice: 'am_puck' }); await settle();
  assert.equal(generated.length, 2, 'a different voice must not reuse another speaker');
  finish({ audio: new Float32Array([0.3]) }); await settle();
});

test('worker LRU is bounded by clips and bytes, and cached playback does not detach future results', async () => {
  const { createSession, CACHE_BYTES, MAX_CLIPS } = await importSpeech('session.mjs');
  let generations = 0;
  const session = createSession({ load: async () => {}, onIdle() {},
    generate: async () => { generations++; return { audio: new Float32Array(24000 * 30) }; } });
  const client = port(); session.connect(client);
  for (let id = 1; id <= 12; id++) {
    client.send({ type: 'prepare', id, text: `Sample ${id}`, voice: 'af_heart' }); await settle();
  }
  client.send({ type: 'prepare', id: 13, text: 'Sample 12', voice: 'af_heart' }); await settle();
  assert.equal(client.messages.at(-1).cached, true);
  client.send({ type: 'prepare', id: 14, text: 'Sample 1', voice: 'af_heart' }); await settle();
  assert.equal(generations, 13, `old PCM must be evicted below ${CACHE_BYTES} bytes / ${MAX_CLIPS} clips`);
});

test('interactive requests go ahead of queued preload work without replaying canceled jobs', async () => {
  const { createSession } = await importSpeech('session.mjs');
  const order = []; const finishes = [];
  const session = createSession({ load: async () => {}, onIdle() {}, generate: (text) => {
    order.push(text); return new Promise((resolve) => finishes.push(() => resolve({ audio: new Float32Array([0.1]) })));
  } });
  const client = port(); session.connect(client);
  client.send({ id: 1, type: 'preload', text: 'First preload', voice: 'af_heart' }); await settle();
  client.send({ id: 2, type: 'preload', text: 'Queued preload', voice: 'af_heart' });
  client.send({ id: 3, type: 'prepare', text: 'Interactive intro', voice: 'am_puck' });
  finishes.shift()(); await settle();
  assert.deepEqual(order, ['First preload', 'Interactive intro']);
  client.send({ type: 'cancel', id: 2 });
  finishes.shift()(); await settle();
  assert.deepEqual(order, ['First preload', 'Interactive intro']);
  const preloaded = client.messages.find((item) => item.id === 1);
  assert.deepEqual([...new Float32Array(preloaded.audio)], [...new Float32Array([0.1])],
    'preloaded PCM must reach the playback cache before a transition');
  assert.equal(preloaded.sampleRate, 24000);
});

test('worker validates inputs, handles inference errors, and releases idle engines after close', async () => {
  const { createSession } = await importSpeech('session.mjs');
  let idle;
  const session = createSession({ load: async () => {}, generate: async () => { throw new Error('bad model'); },
    onIdle() {}, setTimer(fn, delay) { idle = { fn, delay }; }, clearTimer() {} });
  const client = port(); session.connect(client);
  client.send({ type: 'prepare', id: 1, text: 'x'.repeat(801), voice: 'af_heart' });
  client.send({ type: 'prepare', id: 2, text: 'Sample', voice: 'remote' });
  assert.equal(client.messages.filter((item) => item.error).length, 2);
  client.send({ type: 'prepare', id: 3, text: 'Sample', voice: 'af_heart' }); await settle();
  assert.match(client.messages.at(-1).error, /could not be prepared/);
  client.send({ type: 'close' }); assert.equal(idle.delay, 120000);
});

test('speech resource reads reject external hosts, traversal, unlisted files and outbound methods', async () => {
  const { packagedFetch } = await importSpeech('resources.mjs');
  const calls = [];
  const read = packagedFetch('chrome-extension://test-id/speech/', async (url) => { calls.push(String(url)); });
  await read('chrome-extension://test-id/speech/assets/kokoro-q8.onnx');
  await read('chrome-extension://test-id/speech/vendor/ort-wasm-simd-threaded.wasm');
  for (const url of ['https://huggingface.co/model.onnx', 'https://cdn.jsdelivr.net/runtime.js',
    'chrome-extension://other-id/speech/assets/kokoro-q8.onnx', '../manifest.json',
    'assets/unknown.bin', 'assets/voices/af_heart.bin?text=private', 'data:text/plain,private']) {
    await assert.rejects(read(url), /Packaged speech resources only/);
  }
  await assert.rejects(read('assets/tokenizer.json', { method: 'POST', body: 'private' }), /Packaged/);
  assert.equal(calls.length, 2);
});

test('bundled model, voices and runtime match their pinned checksums', () => {
  for (const directory of ['assets', 'vendor']) {
    const base = path.join(__dirname, '../speech', directory);
    const checksums = JSON.parse(fs.readFileSync(path.join(base, 'checksums.json'), 'utf8'));
    for (const [file, expected] of Object.entries(checksums)) {
      assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(base, file))).digest('hex'), expected, file);
    }
  }
});
