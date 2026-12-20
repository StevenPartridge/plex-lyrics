((root) => {
  'use strict';
  // Firefox loads the same two classic scripts in its background manifest.
  const worker = typeof root.importScripts === 'function';
  if (worker) root.importScripts('video-library.js', 'library-store.js');
  const api = root.browser || root.chrome;
  const { runtime } = api;
  const library = root.PlexLyricsPipVideoLibrary;
  const store = root.PlexLyricsPipLibraryStore;

  if (worker) {
    api.action.onClicked.addListener(() => runtime.openOptionsPage().catch(() => {}));
  }

  const isPlex = sender => sender?.id === runtime.id && sender.frameId === 0
    && Number.isInteger(sender.tab?.id) && sender.url?.startsWith('https://app.plex.tv/');

  // Keep only open PiP sessions. There is no tabs permission or tab enumeration.
  const sessions = new Set();
  runtime.onConnect.addListener(port => {
    if (port.name !== 'plex-lyrics-library' || !isPlex(port.sender)) return;
    sessions.add(port);
    port.onDisconnect.addListener(() => sessions.delete(port));
  });

  function notify(except) {
    for (const port of sessions) {
      if (port.sender.tab.id === except) continue;
      try { port.postMessage('library-changed'); } catch { sessions.delete(port); }
    }
  }

  async function handle(message, tabId) {
    const { action, youtubeId, beforeYoutubeId, beforeExists } = message;
    if (action === 'open') {
      await runtime.openOptionsPage();
      return true;
    }
    const track = library.normalizeTrack(message.track);
    if (!track || !['lookup', 'save', 'remove'].includes(action)) throw new TypeError();
    const current = await store.lookup(track);
    if (action === 'lookup') return current;

    // An album-specific save may override a generic match. It must never
    // replace or remove the generic entry as a side effect.
    const before = library.key(current) === library.key(track) ? current : null;
    if (Boolean(before) !== beforeExists || (before?.youtubeId ?? null) !== beforeYoutubeId
      || (action === 'remove' && !before)) {
      throw new Error('Library entry changed');
    }
    if (action === 'save' && (!youtubeId || library.youtubeId(youtubeId) !== youtubeId)) throw new TypeError();
    const after = action === 'save' ? { ...(before || track), youtubeId } : null;
    await store.apply([{ before, after }]);
    notify(tabId);
    return true;
  }

  runtime.onMessage.addListener((message, sender, reply) => {
    if (message === 'library-changed' && sender.id === runtime.id
      && sender.url?.split('#')[0] === runtime.getURL('library.html')) {
      notify();
      reply(true);
      return;
    }
    if (message?.type !== 'plex-lyrics-library' || !isPlex(sender)) return;
    handle(message, sender.tab.id).then(result => reply({ ok: true, result }), () => reply({ ok: false }));
    return true;
  });
})(globalThis);
