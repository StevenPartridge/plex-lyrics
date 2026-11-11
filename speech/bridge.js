// This isolated-world script alone resolves the extension URL. The Plex page cannot choose it.
(() => {
  const runtime = (globalThis.browser || globalThis.chrome)?.runtime;
  if (!runtime?.getURL || location.origin !== 'https://app.plex.tv') return;
  let frame;
  let ready = false;
  let waiting = [];
  const engineUrl = runtime.getURL('speech/engine.html');
  const parsedUrl = new URL(engineUrl);
  const engineOrigin = `${parsedUrl.protocol}//${parsedUrl.host}`;
  const forward = (port) => frame.contentWindow.postMessage({ type: 'plex-lyrics-speech-port' }, engineOrigin, [port]);
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin
      || event.data?.type !== 'plex-lyrics-speech-connect' || event.ports.length !== 1) return;
    if (ready) { forward(event.ports[0]); return; }
    waiting.push(event.ports[0]);
    if (frame) return;
    frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'Local DJ speech';
    frame.setAttribute('aria-hidden', 'true');
    frame.src = engineUrl;
    frame.addEventListener('load', () => {
      ready = true;
      for (const port of waiting) forward(port);
      waiting = [];
    }, { once: true });
    document.documentElement.appendChild(frame);
  });
})();
