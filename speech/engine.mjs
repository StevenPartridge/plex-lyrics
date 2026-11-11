let worker;
window.addEventListener('message', (event) => {
  const sameOriginFixture = event.origin === location.origin && ['127.0.0.1', 'localhost'].includes(location.hostname);
  if (event.source !== parent || (event.origin !== 'https://app.plex.tv' && !sameOriginFixture)
    || event.data?.type !== 'plex-lyrics-speech-port' || event.ports.length !== 1) return;
  if (!worker) {
    worker = new Worker(new URL('worker.mjs', import.meta.url), { type: 'module' });
    worker.onmessage = (message) => {
      if (message.data?.type === 'idle') { worker.terminate(); worker = null; }
    };
    worker.onerror = () => { worker?.terminate(); worker = null; };
  }
  worker.postMessage({ type: 'connect', port: event.ports[0] }, [event.ports[0]]);
});
