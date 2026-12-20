((root) => {
  // Plex Web 4.163.0 (8246fd2), modules 31017/37140/24828, selects entries by
  // offset into playQueueItems, then resolves each queue item and its metadata.
  const controls = '[data-testid="playerControlsContainer"]';
  const maxAncestors = 80;
  const maxUpcoming = 3;

  function findPlaybackState(anchor) {
    const fiberKey = Object.getOwnPropertyNames(anchor).find((name) => name.startsWith('__reactFiber$'));
    if (!fiberKey) return null;
    const visited = new Set();
    for (let fiber = anchor[fiberKey]; fiber && visited.size < maxAncestors && !visited.has(fiber); fiber = fiber.return) {
      visited.add(fiber);
      const store = fiber.memoizedProps?.store;
      if (typeof store?.getState !== 'function') continue;
      // The player also has a nested Redux Provider for playback position.
      const state = store.getState();
      if (state?.ui?.audioVideoPlayer && state.entities) return state;
    }
    return null;
  }

  function identifier(value) {
    if (typeof value === 'string' && value.trim()) return value;
    if (Number.isSafeInteger(value) && value >= 0) return String(value);
    return null;
  }

  function cleanText(value) {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  }

  function matchesName(name, mediaSessionName) {
    return name.normalize('NFKC').toLowerCase() === cleanText(mediaSessionName).normalize('NFKC').toLowerCase();
  }

  function entryAt(ids, index, entities, selectedId) {
    // This entity key identifies an occurrence, including its Plex server scope.
    // Two copies of the same metadata item get different queue-item keys.
    const id = identifier(ids[index]);
    if (!id || !Object.hasOwn(entities.playQueueItems, id)) return null;
    const item = entities.playQueueItems[id];
    const itemId = identifier(item?.playQueueItemID);
    if (!itemId || item.advertisement || (selectedId !== undefined && itemId !== selectedId)) return null;
    const metadataKey = identifier(item.metadataItem);
    if (!metadataKey || !Object.hasOwn(entities.metadataItems, metadataKey)) return null;
    const track = entities.metadataItems[metadataKey];
    if (track?.type !== 'track') return null;
    const title = cleanText(track.title);
    const artist = cleanText(track.originalTitle || track.grandparentTitle);
    if (!title || !artist) return null;
    const entry = { id, artist, title };
    const album = cleanText(track.parentTitle);
    if (album) entry.album = album;
    return entry;
  }

  function read(hostWindow) {
    try {
      if (hostWindow.location.origin !== 'https://app.plex.tv') return null;
      const anchor = hostWindow.document.querySelector(controls);
      if (!anchor?.isConnected) return null;
      const state = findPlaybackState(anchor);
      const player = state?.ui.audioVideoPlayer;
      const queue = player?.playQueue;
      if (!player?.isOpen || player.isPlayQueueLoading || player.isMediaLoading || player.repeatOne
        || !queue || queue.isUpdatePending) return null;

      const ids = queue.playQueueItems;
      const index = queue.currentIndex;
      const { entities } = state;
      if (!Array.isArray(ids) || !Number.isInteger(index) || index < 0 || index >= ids.length
        || !entities.playQueueItems || !entities.metadataItems) return null;
      const current = entryAt(ids, index, entities, identifier(queue.playQueueSelectedItemID));
      const playing = hostWindow.navigator.mediaSession?.metadata;
      if (!current || !matchesName(current.title, playing?.title) || !matchesName(current.artist, playing?.artist)) return null;
      const album = cleanText(playing.album);
      if (!current.album && album) current.album = album;

      const upcoming = [];
      const canWrap = queue.repeat === true && queue.length === ids.length;
      for (let offset = 1; offset <= maxUpcoming && offset < ids.length; offset++) {
        const nextIndex = index + offset;
        if (nextIndex >= ids.length && !canWrap) break;
        const next = entryAt(ids, nextIndex % ids.length, entities);
        if (!next || next.id === current.id || upcoming.some((entry) => entry.id === next.id)) break;
        upcoming.push(next);
      }
      // An empty lookahead can also mean an unloaded or unsupported successor.
      const atEnd = !queue.repeat && queue.length === ids.length && index === ids.length - 1;
      return { queueId: identifier(queue.playQueueID), current, upcoming, atEnd };
    } catch {
      // A detached React tree or a changed private store contract yields no snapshot.
      return null;
    }
  }

  const api = Object.freeze({ read });
  root.PlexLyricsPipQueue = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
