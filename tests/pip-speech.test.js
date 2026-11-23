const assert = require('node:assert/strict');
const test = require('node:test');
const speechModule = require('../pip-speech.js');
const FakeClock = require('./helpers/fake-clock.js');

function harness() {
  const clock = new FakeClock();
  const messages = [];
  const sources = [];
  let client;
  let closes = 0;
  class Context {
    state = 'running'; destination = {};
    resume() { this.state = 'running'; return Promise.resolve(); }
    close() { closes++; this.state = 'closed'; return Promise.resolve(); }
    createBuffer() { return { copyToChannel() {} }; }
    createGain() { return { gain: {}, connect() {}, disconnect() {} }; }
    createBufferSource() {
      const source = { connect() {}, disconnect() {}, start() { this.started = true; }, stop() { this.stopped = true; } };
      sources.push(source); return source;
    }
  }
  const host = {
    location: { origin: 'https://app.plex.tv' },
    MessageChannel: class {
      constructor() {
        client = { start() {}, close() {}, postMessage(message) { messages.push(message); } };
        this.port1 = client; this.port2 = {};
      }
    },
    postMessage(message, origin, ports) {
      assert.equal(message.type, 'plex-lyrics-speech-connect');
      assert.equal(origin, 'https://app.plex.tv'); assert.equal(ports.length, 1);
    },
    setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock),
  };
  const speech = speechModule.create(host, { AudioContext: Context });
  const reply = (id, overrides = {}) => client.onmessage({ data: { id,
    audio: new Float32Array([0.1, -0.1]).buffer, sampleRate: 24000, ...overrides } });
  return { speech, clock, messages, sources, reply, get closes() { return closes; } };
}

test('packaged audio is prepared without playback and starts only when explicitly requested', async () => {
  const h = harness();
  const promise = h.speech.prepare('Sample', 'kokoro:af_heart');
  assert.equal(h.sources.length, 0);
  h.reply(h.messages.at(-1).id, { cached: true });
  const clip = await promise;
  assert.equal(clip.cached, true); assert.equal(clip.canPlay(), true);
  assert.equal(h.sources.length, 0);
  let starts = 0; let ends = 0;
  const stop = clip.play({ volume: 0.4, onstart() { starts++; }, onend() { ends++; } });
  assert.equal(starts, 1); assert.equal(h.sources[0].started, true);
  const staleEnd = h.sources[0].onended;
  stop(); staleEnd();
  assert.equal(ends, 0); assert.equal(h.sources[0].stopped, true);
  h.speech.close(); assert.equal(h.closes, 1); assert.equal(clip.canPlay(), false);
});

test('canceling preparation drops late worker results and clears every request timer', async () => {
  const h = harness(); const abort = new AbortController();
  const promise = h.speech.prepare('Sample', 'kokoro:am_puck', abort.signal);
  const id = h.messages.at(-1).id;
  abort.abort();
  await assert.rejects(promise, /canceled/);
  assert.deepEqual(h.messages.at(-1), { type: 'cancel', id });
  h.reply(id);
  assert.equal(h.sources.length, 0); assert.equal(h.clock.timers.size, 0);
  h.speech.close();
});

test('recent decoded clips bypass a worker busy with background preloads, with a bounded LRU', async () => {
  const h = harness();
  for (let index = 0; index < 13; index++) {
    const pending = h.speech.prepare(`Sample ${index}`, 'kokoro:af_heart');
    h.reply(h.messages.at(-1).id); await pending;
  }
  const count = h.messages.length;
  assert.equal(h.speech.ready('Sample 0', 'kokoro:af_heart'), null, 'evicted audio is not ready');
  const cached = await h.speech.prepare('Sample 12', 'kokoro:af_heart');
  assert.equal(cached.cached, true);
  assert.equal(h.messages.length, count, 'cached playback cannot wait behind inference in the worker');
  const evicted = h.speech.prepare('Sample 0', 'kokoro:af_heart');
  assert.equal(h.messages.length, count + 1, 'the oldest decoded clip must be evicted');
  h.reply(h.messages.at(-1).id); await evicted;
  h.speech.close();
});

test('background preloads decode ahead of time and ready lookup never queues inference', async () => {
  const h = harness();
  assert.equal(h.speech.ready('Generic link', 'kokoro:am_puck'), null);
  assert.equal(h.messages.length, 0);
  const preload = h.speech.preload(['Generic link'], 'kokoro:am_puck');
  assert.equal(h.messages.at(-1).type, 'preload', 'background work retains low worker priority');
  assert.equal(h.speech.ready('Generic link', 'kokoro:am_puck'), null);
  h.reply(h.messages.at(-1).id); await preload;
  const count = h.messages.length;
  const busy = h.speech.prepare('Slow preview', 'kokoro:af_heart');
  const clip = h.speech.ready('Generic link', 'kokoro:am_puck');
  assert.ok(clip.canPlay());
  clip.play({ volume: 0.4 });
  assert.equal(h.sources.length, 1, 'cached audio starts synchronously while inference is pending');
  assert.equal(h.speech.ready('Generic link', 'kokoro:af_heart'), null);
  assert.equal(h.messages.length, count + 1, 'ready never sends a worker message');
  h.reply(h.messages.at(-1).id); await busy;
  h.speech.close();
  assert.equal(h.speech.ready('Generic link', 'kokoro:am_puck'), null);
});

test('aborted preloads cannot fill the ready cache with late PCM', async () => {
  const h = harness(); const abort = new AbortController();
  const preload = h.speech.preload(['Late link'], 'kokoro:am_puck', abort.signal);
  const id = h.messages.at(-1).id;
  abort.abort(); await assert.rejects(preload, /canceled/);
  h.reply(id);
  assert.equal(h.speech.ready('Late link', 'kokoro:am_puck'), null);
  h.speech.close();
});

test('one failed background clip does not discard the remaining buffer', async () => {
  const h = harness();
  const result = h.speech.preload(['One', 'Two', 'Three'], 'kokoro:am_puck').catch((error) => error);
  h.reply(h.messages.at(-1).id, { error: 'One failed' });
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.equal(h.messages.at(-1).text, 'Two');
  h.reply(h.messages.at(-1).id);
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.equal(h.messages.at(-1).text, 'Three');
  h.reply(h.messages.at(-1).id); await result;
  assert.equal(h.speech.ready('One', 'kokoro:am_puck'), null);
  assert.ok(h.speech.ready('Two', 'kokoro:am_puck'));
  assert.ok(h.speech.ready('Three', 'kokoro:am_puck'));
  assert.equal(h.sources.length, 0); h.speech.close();
});

test('a four-message buffer survives the other clips in the warming batch', async () => {
  const h = harness();
  const texts = [...Array.from({ length: 4 }, (_, i) => `Upcoming ${i}`),
    'Current', 'Generic one', 'Generic two', 'Clock', 'Custom one', 'Custom two'];
  for (const text of texts) {
    const p = h.speech.preload([text], 'kokoro:am_puck');
    h.reply(h.messages.at(-1).id); await p;
  }
  for (const text of texts.slice(0, 4)) assert.ok(h.speech.ready(text, 'kokoro:am_puck'), text);
  assert.equal(h.sources.length, 0); h.speech.close();
});

test('long decoded clips remain bounded by bytes before the twelve-clip limit', async () => {
  const h = harness();
  for (let index = 0; index < 4; index++) {
    const pending = h.speech.preload([`Long ${index}`], 'kokoro:am_puck');
    h.reply(h.messages.at(-1).id, { audio: new Float32Array(24000 * 45).buffer });
    await pending;
  }
  assert.equal(h.speech.ready('Long 0', 'kokoro:am_puck'), null, 'four 45-second clips exceed 16 MiB');
  for (let index = 1; index < 4; index++) assert.ok(h.speech.ready(`Long ${index}`, 'kokoro:am_puck'));
  assert.equal(h.sources.length, 0); h.speech.close();
});

test('canceling a partially failed buffer stops its remaining work and ignores late audio', async () => {
  const h = harness(); const abort = new AbortController();
  const pending = h.speech.preload(['Failed', 'In flight', 'Queued'], 'kokoro:am_puck', abort.signal);
  h.reply(h.messages.at(-1).id, { error: 'Failed' });
  for (let i = 0; i < 8; i++) await Promise.resolve();
  const request = h.messages.at(-1);
  assert.equal(request.text, 'In flight');
  abort.abort(); await assert.rejects(pending, /canceled/);
  h.reply(request.id);
  assert.equal(h.messages.some((message) => message.text === 'Queued'), false);
  assert.equal(h.speech.ready('In flight', 'kokoro:am_puck'), null);
  assert.equal(h.sources.length, 0); h.speech.close();
});

test('warm requests coalesce; errors and closing reject pending work without starting audio', async () => {
  const h = harness();
  const first = h.speech.warm(); const second = h.speech.warm();
  assert.equal(first, second); assert.equal(h.messages.length, 1);
  h.reply(h.messages.at(-1).id, { ready: true }); await first;
  assert.equal(h.speech.status(), 'ready');
  const failed = h.speech.prepare('Sample', 'kokoro:af_bella');
  h.reply(h.messages.at(-1).id, { error: 'Unavailable' });
  await assert.rejects(failed, /Unavailable/);
  const pending = h.speech.prepare('Sample', 'kokoro:bf_emma');
  h.speech.close();
  await assert.rejects(pending, /closed/);
  assert.equal(h.clock.timers.size, 0); assert.equal(h.sources.length, 0);
});

test('unresponsive engines time out and malformed PCM is never played', async () => {
  const h = harness();
  const stalled = h.speech.prepare('Sample', 'kokoro:af_heart');
  h.clock.tick(40000);
  await assert.rejects(stalled, /timed out/);
  const invalid = h.speech.prepare('Sample', 'kokoro:am_michael');
  h.reply(h.messages.at(-1).id, { audio: new Float32Array([NaN]).buffer });
  await assert.rejects(invalid, /Invalid built-in speech/);
  assert.equal(h.sources.length, 0); h.speech.close();
});
