((root) => {
  const VOICES = Object.freeze([
    ['af_heart', 'Heart', 'en-US'], ['am_puck', 'Puck', 'en-US'],
    ['af_bella', 'Bella', 'en-US'], ['bf_emma', 'Emma', 'en-GB'], ['am_michael', 'Michael', 'en-US'],
  ].map(([id, name, lang], index) => Object.freeze({ voiceURI: `kokoro:${id}`, name, lang,
    localService: true, builtIn: true, featured: index < 2 })));

  function create(hostWindow, pipWindow, onChange = () => {}) {
    let port;
    let context;
    let serial = 0;
    let closed = false;
    let warming;
    let ready = false;
    let state = 'idle';
    const pending = new Map();
    const playing = new Set();
    const decoded = new Map();
    let decodedBytes = 0;
    const notify = () => { if (!closed) onChange(); };
    function activate() {
      if (closed) return;
      try {
        if (!context) context = new pipWindow.AudioContext();
        if (context.state === 'suspended') void context.resume().catch(() => {});
      } catch (ignored) { /* An unavailable audio device is reported before playback. */ }
    }
    function connect() {
      if (port) return;
      const channel = new hostWindow.MessageChannel();
      port = channel.port1;
      port.onmessage = ({ data }) => {
        if (closed || data?.connected) return;
        if (data?.error && !data.id) {
          for (const job of pending.values()) job.reject(new Error(data.error));
          return;
        }
        const job = pending.get(data?.id);
        if (job) data.error ? job.reject(new Error(data.error)) : job.resolve(data);
      };
      port.start();
      hostWindow.postMessage({ type: 'plex-lyrics-speech-connect' }, hostWindow.location.origin, [channel.port2]);
    }
    function request(payload, signal) {
      if (closed || signal?.aborted) return Promise.reject(new Error('Speech preparation canceled'));
      try { connect(); } catch (error) { return Promise.reject(error); }
      const id = ++serial;
      return new Promise((resolve, reject) => {
        const cleanup = () => {
          hostWindow.clearTimeout(timer);
          signal?.removeEventListener('abort', abort);
          pending.delete(id);
        };
        const finish = (fn, value) => { cleanup(); fn(value); };
        const abort = () => {
          port?.postMessage({ type: 'cancel', id });
          finish(reject, new Error('Speech preparation canceled'));
        };
        const timer = hostWindow.setTimeout(() => {
          port?.postMessage({ type: 'cancel', id });
          finish(reject, new Error('Built-in voice preparation timed out. Choose a system voice or try again.'));
        }, 40000);
        pending.set(id, { resolve: (value) => finish(resolve, value), reject: (error) => finish(reject, error) });
        signal?.addEventListener('abort', abort, { once: true });
        port.postMessage({ ...payload, id });
      });
    }
    function warm() {
      activate(); // Called synchronously from the PiP user gesture, before any model work.
      if (ready || closed) return Promise.resolve();
      if (warming) return warming;
      state = 'loading'; notify();
      warming = request({ type: 'warm' }).then(() => { ready = true; state = 'ready'; })
        .catch((error) => { state = 'error'; throw error; })
        .finally(() => { warming = null; notify(); });
      return warming;
    }
    // This synchronous lookup is the only automatic-transition playback path.
    // A cache miss must never queue work or wait for the inference worker.
    function readyClip(text, id) {
      if (closed) return null;
      const key = JSON.stringify([id, text]);
      const existing = decoded.get(key);
      if (!existing) return null;
      decoded.delete(key); decoded.set(key, existing);
      return existing.clip;
    }
    async function prepare(text, id, signal, type = 'prepare') {
      if (!VOICES.some((voice) => voice.voiceURI === id)) throw new Error('Choose a built-in voice');
      if (closed || signal?.aborted) throw new Error('Speech preparation canceled');
      activate();
      const key = JSON.stringify([id, text]);
      const existing = readyClip(text, id);
      if (existing) {
        state = 'ready'; notify();
        return Object.freeze({ ...existing, cached: true });
      }
      state = ready ? 'ready' : 'loading'; notify();
      let data;
      try {
        data = await request({ type, voice: id.slice('kokoro:'.length), text }, signal);
        if (closed || signal?.aborted) throw new Error('Speech preparation canceled');
        if (!context || context.state === 'closed') throw new Error('Audio playback is unavailable');
        ready = true; state = 'ready'; notify();
      } catch (error) { if (!closed && !signal?.aborted) { state = 'error'; notify(); } throw error; }
      const samples = new Float32Array(data.audio);
      if (data.sampleRate !== 24000 || !samples.length || samples.length > 24000 * 45
        || !samples.every(Number.isFinite)) throw new Error('Invalid built-in speech');
      const buffer = context.createBuffer(1, samples.length, data.sampleRate);
      buffer.copyToChannel(samples, 0);
      const clip = Object.freeze({
        cached: Boolean(data.cached),
        canPlay: () => !closed && context.state === 'running',
        play({ volume, onstart, onend }) {
          if (closed || context.state !== 'running') throw new Error('Audio playback is blocked');
          const source = context.createBufferSource();
          const gain = context.createGain();
          source.buffer = buffer;
          gain.gain.value = Math.min(1, Math.max(0, volume));
          source.connect(gain); gain.connect(context.destination);
          let stopped = false;
          const disconnect = () => { source.disconnect(); gain.disconnect(); playing.delete(stop); };
          const stop = () => {
            if (stopped) return;
            stopped = true; source.onended = null;
            try { source.stop(); } catch (ignored) { /* Audio may have just ended. */ }
            disconnect();
          };
          source.onended = () => { if (!stopped) { stopped = true; disconnect(); onend?.(); } };
          playing.add(stop);
          try { source.start(); onstart?.(); } catch (error) { stop(); throw error; }
          return stop;
        },
      });
      if (decoded.has(key)) { decodedBytes -= decoded.get(key).bytes; decoded.delete(key); }
      decoded.set(key, { clip, bytes: samples.byteLength });
      decodedBytes += samples.byteLength;
      while (decodedBytes > 16 * 1024 * 1024 || decoded.size > 12) {
        const oldest = decoded.keys().next().value;
        decodedBytes -= decoded.get(oldest).bytes;
        decoded.delete(oldest);
      }
      return clip;
    }
    return Object.freeze({
      voices: VOICES, warm, prepare, ready: readyClip, status: () => state,
      async preload(texts, voice, signal) {
        if (!VOICES.some((item) => item.voiceURI === voice)) return;
        let failure;
        for (const text of texts) {
          if (closed || signal?.aborted) return;
          try { await prepare(text, voice, signal, 'preload'); }
          catch (error) {
            if (closed || signal?.aborted) throw error;
            failure = error;
          }
        }
        if (failure) throw failure;
      },
      close() {
        if (closed) return;
        closed = true;
        for (const stop of playing) stop();
        decoded.clear(); decodedBytes = 0;
        for (const job of pending.values()) job.reject(new Error('Speech window closed'));
        port?.postMessage({ type: 'close' }); port?.close(); port = null;
        if (context) void context.close().catch(() => {});
      },
    });
  }
  const api = Object.freeze({ create, voices: VOICES });
  root.PlexLyricsPipSpeech = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
