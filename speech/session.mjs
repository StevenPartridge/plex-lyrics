export const VOICE_IDS = Object.freeze(['af_heart', 'am_puck', 'af_bella', 'bf_emma', 'am_michael']);
export const CACHE_BYTES = 24 * 1024 * 1024;
export const MAX_CLIPS = 32;

// A worker-local, bounded LRU. PCM never leaves this device or persists to disk.
export function createSession({ load, generate, onIdle, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const clients = new Set();
  const cache = new Map();
  const queue = [];
  let bytes = 0;
  let busy = false;
  let idleTimer;
  function remember(key, clip) {
    if (!(clip.audio instanceof Float32Array) || !clip.audio.length || clip.audio.length > 24000 * 45
      || !clip.audio.every(Number.isFinite)) throw new Error('Invalid speech');
    cache.set(key, clip);
    bytes += clip.audio.byteLength;
    while (bytes > CACHE_BYTES || cache.size > MAX_CLIPS) {
      const oldest = cache.keys().next().value;
      bytes -= cache.get(oldest).audio.byteLength;
      cache.delete(oldest);
    }
    return clip;
  }
  async function drain() {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const job = queue.shift();
      const { client, id, voice, text, type } = job;
      if (!client.jobs.has(id)) continue;
      try {
        await load();
        if (!client.jobs.has(id)) continue;
        if (type === 'warm') client.port.postMessage({ id, ready: true });
        else {
          const key = JSON.stringify([voice, text]);
          let clip = cache.get(key);
          const cached = Boolean(clip);
          if (clip) { cache.delete(key); cache.set(key, clip); }
          else clip = remember(key, await generate(text, voice));
          if (client.jobs.has(id) && type === 'preload') client.port.postMessage({ id, ready: true, cached });
          else if (client.jobs.has(id)) {
            const audio = clip.audio.slice(); // The cached buffer must not be transferred/detached.
            client.port.postMessage({ id, audio: audio.buffer, sampleRate: 24000, cached }, [audio.buffer]);
          }
        }
      } catch (ignored) {
        if (client.jobs.has(id)) client.port.postMessage({ id, error: 'Built-in speech could not be prepared. Try again or choose a system voice.' });
      } finally { client.jobs.delete(id); }
    }
    busy = false;
  }
  function connect(port) {
    clearTimer(idleTimer);
    if (clients.size >= 4) { port.postMessage({ error: 'Local speech is busy.' }); port.close(); return; }
    const client = { port, jobs: new Set() };
    clients.add(client);
    port.onmessage = ({ data }) => {
      if (!clients.has(client)) return;
      if (data?.type === 'close') {
        client.jobs.clear();
        clients.delete(client);
        port.close();
        if (!clients.size) idleTimer = setTimer(onIdle, 120000);
        return;
      }
      if (data?.type === 'cancel') { client.jobs.delete(data.id); return; }
      if (!Number.isSafeInteger(data?.id) || data.id < 1 || client.jobs.has(data.id)) return;
      if (!['warm', 'prepare', 'preload'].includes(data.type) || (data.type !== 'warm'
        && (!VOICE_IDS.includes(data.voice) || typeof data.text !== 'string'
          || !data.text.trim() || data.text.length > 800)) || client.jobs.size >= 4 || queue.length >= 8) {
        port.postMessage({ id: data.id, error: 'Invalid or busy local speech request.' });
        return;
      }
      client.jobs.add(data.id);
      const job = { ...data, client };
      if (data.type === 'prepare') queue.unshift(job);
      else queue.push(job);
      void drain();
    };
    port.start();
    port.postMessage({ connected: true });
  }
  return Object.freeze({ connect });
}
