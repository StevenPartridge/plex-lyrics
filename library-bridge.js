(() => {
  'use strict';
  if (window !== window.top || location.origin !== 'https://app.plex.tv') return;
  const library = globalThis.PlexLyricsPipVideoLibrary;
  const { runtime } = globalThis.browser || globalThis.chrome;
  const picture = window.documentPictureInPicture;
  if (!picture) return;

  let active;
  let gesture;
  let port;
  let consent;
  const enabled = pip => Boolean(consent?.checked && consent.isConnected && consent.ownerDocument === pip.document);

  // Capture in the isolated world, before MAIN handles this button. The token
  // is valid only during the same native click dispatch, for one matching request.
  function capture(event) {
    gesture = null;
    // Check the native click, since script-driven checkbox changes can
    // produce a trusted change event even when the click was synthetic.
    if (event.target.matches?.('input[data-action="queuedVideos"]')) {
      consent = event.isTrusted && event.target.checked ? event.target : null;
      if (!consent) disconnect();
      return;
    }
    if (!event.isTrusted) return;
    const button = event.target.closest?.('button[data-action]');
    const action = button?.dataset.action;
    if (action === 'openLibrary') {
      gesture = { event, action: 'open' };
      return;
    }
    if (!['saveVideo', 'playVideoNow', 'removeVideo'].includes(action)) return;
    const form = button.closest('form');
    if (!form) return;
    const { artist, title, album } = form.dataset;
    const specific = form.querySelector('[data-action="albumOnly"]')?.checked;
    const key = library.key({ artist, title, album: specific ? album : '' });
    const youtubeId = library.youtubeId(form.querySelector('[data-action="videoLink"]')?.value);
    gesture = { event, action: action === 'removeVideo' ? 'remove' : 'save', key, youtubeId };
  }

  function disconnect() {
    port?.disconnect();
    port = null;
  }

  // Start listening on the first opted-in lookup. Keep unrelated PiP sessions
  // and ordinary lyrics playback independent of the extension background.
  function subscribe(pip) {
    if (pip !== active || port || !runtime.id) return;
    const connection = runtime.connect({ name: 'plex-lyrics-library' });
    port = connection;
    connection.onMessage.addListener(message => {
      if (message === 'library-changed' && picture.window === pip && enabled(pip)) {
        window.dispatchEvent(new Event('plex-lyrics-library-changed'));
      }
    });
    // MV3 can suspend the background between messages.
    connection.onDisconnect.addListener(() => {
      if (port !== connection) return;
      port = null;
      if (!runtime.lastError && picture.window === pip && enabled(pip)) subscribe(pip);
    });
  }

  function observe() {
    const pip = picture.window;
    if (!pip || pip.closed || pip === active) return;
    consent = null;
    active = pip;
    pip.addEventListener('click', capture, true);
    pip.addEventListener('change', () => {
      if (active === pip && !enabled(pip)) disconnect();
    });
    pip.addEventListener('pagehide', () => {
      if (active !== pip) return;
      active = gesture = consent = null;
      disconnect();
    }, { once: true });
  }
  picture.addEventListener('enter', observe);
  observe();

  function authorize({ action, track, youtubeId, beforeYoutubeId, beforeExists }, pip) {
    const type = 'plex-lyrics-library';
    if (action !== 'lookup') {
      const token = gesture;
      gesture = null;
      if (!token?.event.eventPhase || token.action !== action) return;
      if (action === 'open') return { type, action };
      if (!token.key || token.key !== library.key(track)) return;
      if (action === 'save' && (!token.youtubeId || youtubeId !== token.youtubeId)) return;
      if (typeof beforeExists !== 'boolean'
        || (beforeYoutubeId !== null && library.youtubeId(beforeYoutubeId) !== beforeYoutubeId)) return;
    }
    const normalized = library.normalizeTrack(track);
    if (!normalized || !enabled(pip)) return;
    if (action === 'lookup') return { type, action, track: normalized };
    return { type, action, track: normalized, beforeExists, beforeYoutubeId, youtubeId: action === 'save' ? youtubeId : undefined };
  }

  let pending = 0;
  window.addEventListener('plex-lyrics-library-request', async event => {
    const pip = picture.window;
    if (!pip || pip.closed || typeof event.detail !== 'string' || event.detail.length > 12288) return;
    let data;
    try { data = JSON.parse(event.detail); } catch { return; }
    const id = data?.id;
    if (!id || typeof id !== 'string' || id.length > 64) return;
    const message = authorize(data, pip);
    let reply;
    if (message && pending < 8) {
      pending++;
      try {
        if (message.action === 'lookup') subscribe(pip);
        reply = await runtime.sendMessage(message);
      } catch {
        // The extension may have been reloaded since this tab was opened.
      } finally {
        pending--;
      }
    }
    if (picture.window !== pip || pip.closed) return;
    const ok = reply?.ok === true && (data.action !== 'lookup' || enabled(pip));
    const detail = JSON.stringify({ id, ok, result: ok ? reply.result : null });
    window.dispatchEvent(new CustomEvent('plex-lyrics-library-response', { detail }));
  });
})();
