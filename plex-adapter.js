((root) => {
  function create(hostWindow = root, options = {}) {
    const window = hostWindow;
    const document = window.document;
    const navigator = window.navigator;
    const location = window.location;
    const core = window.PlexLyricsPipCore;
    const clamp = core.clamp;
    const BUTTON_ID = 'plex-lyrics-pip-button';
    const TOAST_ID = 'plex-lyrics-pip-toast';
    const LYRICS_BUTTON_SELECTORS = [
      '[data-testid="lyricsButton"]',
      'button[aria-label="Lyrics" i]',
      '[role="button"][aria-label="Lyrics" i]',
    ];
    const LYRICS_SCROLLER_SELECTOR = '[class*="AudioVideoLyrics-scroller"]';
    const LYRICS_LINE_SELECTOR = 'div[class*="AudioVideoLyrics-line-"]';
    const LYRICS_AUTO_OPEN_COOLDOWN_MS = 1800;
    const PLEX_RATING_HOVER_SETTLE_MS = 180;
    const RATING_CONTROL_SELECTORS = [
      '[class*="PlayerControlsMetadata-ratingContainer"] [role="slider"]',
      '[data-testid="playerControls"] [role="slider"][aria-label="Rate" i]',
      '[role="slider"][aria-label="Rate" i]',
      '.rating.star-rating:not(.disabled)',
    ];
    let cachedArtworkTrackKey = '';
    let cachedArtworkUrl = '';
    let lastLyricsOpenAttemptAt = 0;
    const scheduleUpdate = typeof options.scheduleUpdate === 'function'
      ? options.scheduleUpdate
      : () => {};
    const openPip = typeof options.openPip === 'function' ? options.openPip : () => {};

  function supportsDocumentPip() {
    return Boolean(window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function');
  }

  function hasClassPart(element, fragment) {
    return Boolean(element && Array.from(element.classList || []).some((className) => className.includes(fragment)));
  }

  function isLikelyPlexPage() {
    return location.hostname.endsWith('plex.tv')
      || /\bplex\b/i.test(document.title)
      || Boolean(document.querySelector('[data-testid="lyricsButton"], [data-testid="playerControls"]'));
  }

  function getLyricsSurfaceStatus() {
    if (!window.PlexLyricsStatus || typeof window.PlexLyricsStatus.findLyricsStatus !== 'function') {
      return null;
    }
    return window.PlexLyricsStatus.findLyricsStatus(document);
  }


  function isMainLyricsButton(element) {
    if (!element) {
      return false;
    }
    const testId = element.getAttribute('data-testid') || '';
    const ariaLabel = (element.getAttribute('aria-label') || '').trim().toLowerCase();
    return testId === 'lyricsButton' || ariaLabel === 'lyrics';
  }

  function findLyricsButton() {
    for (const selector of LYRICS_BUTTON_SELECTORS) {
      const button = Array.from(document.querySelectorAll(selector)).find(isMainLyricsButton);
      if (button) {
        return button;
      }
    }
    return null;
  }

  function isSelectedPanelButton(button) {
    return Boolean(button) && (
      button.getAttribute('aria-pressed') === 'true'
      || button.getAttribute('aria-selected') === 'true'
      || button.getAttribute('data-selected') === 'true'
      || hasClassPart(button, 'isSelected')
      || hasClassPart(button, 'isActive')
      || button.closest('[aria-pressed="true"], [aria-selected="true"], [data-selected="true"]')
    );
  }

  function isLyricsVisible(button = findLyricsButton()) {
    return isSelectedPanelButton(button);
  }

  function dispatchMouseEvent(target, type, x, y) {
    target.dispatchEvent(new window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      view: window,
    }));
  }

  function clickButton(button) {
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    dispatchMouseEvent(button, 'mouseover', x, y);
    dispatchMouseEvent(button, 'mousedown', x, y);
    dispatchMouseEvent(button, 'mouseup', x, y);
    dispatchMouseEvent(button, 'click', x, y);
  }

  function requestLyricsPanelVisible(options = {}) {
    const button = findLyricsButton();
    if (!isVisibleEnabledControl(button) || isLyricsVisible(button)) {
      return false;
    }
    const now = Date.now();
    if (!options.force && now - lastLyricsOpenAttemptAt < LYRICS_AUTO_OPEN_COOLDOWN_MS) {
      return false;
    }
    lastLyricsOpenAttemptAt = now;
    clickButton(button);
    return true;
  }

  function ensureLyricsVisibleForPip() {
    if (requestLyricsPanelVisible()) {
      scheduleUpdate(650);
    }
  }

  const PLAYER_CONTROL_SELECTORS = {
    previous: [
      '[data-testid="previousButton"]',
      '[data-testid="skipPreviousButton"]',
      '[aria-label="Previous" i]',
      '[aria-label*="Previous track" i]',
    ],
    next: [
      '[data-testid="nextButton"]',
      '[data-testid="skipNextButton"]',
      '[aria-label="Next" i]',
      '[aria-label*="Next track" i]',
    ],
    pause: [
      '[data-testid="pauseButton"]',
      '[aria-label="Pause" i]',
    ],
    play: [
      '[data-testid="resumeButton"]',
      '[data-testid="playButton"]',
      '[aria-label="Resume" i]',
      '[aria-label="Play" i]',
    ],
  };

  function isVisibleEnabledControl(element) {
    if (!element || element.disabled || element.getAttribute('aria-disabled') === 'true') {
      return false;
    }
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getPlayerControlRoot() {
    return document.querySelector('[data-testid="playerControls"]') || document;
  }

  function findPlayerControl(type) {
    const selectors = PLAYER_CONTROL_SELECTORS[type] || [];
    const playerControlRoot = getPlayerControlRoot();
    const roots = playerControlRoot === document ? [document] : [playerControlRoot, document];
    for (const root of roots) {
      for (const selector of selectors) {
        const control = root.querySelector(selector);
        if (isVisibleEnabledControl(control)) {
          return control;
        }
      }
    }
    return null;
  }

  function getPrimaryMediaElement() {
    return Array.from(document.querySelectorAll('audio, video')).find((element) => {
      const duration = Number(element.duration);
      return Number.isFinite(duration) && duration > 0;
    }) || document.querySelector('audio, video');
  }

  function getDjPlaybackSnapshot() {
    const element = getPrimaryMediaElement();
    const metadata = getMediaSessionMetadata();
    return {
      title: metadata.title, artist: metadata.artist, element,
      mediaSource: element?.currentSrc || element?.src || '',
      currentTime: Number(element?.currentTime) || 0,
      duration: Number(element?.duration) || 0,
      paused: !element || element.paused, ended: Boolean(element?.ended),
      seeking: Boolean(element?.seeking), muted: Boolean(element?.muted),
      volume: Number(element?.volume), playbackRate: Number(element?.playbackRate) || 1,
    };
  }

  function getDjUpcomingSnapshot() {
    // Plex Web 4.163.0 selectors 29606/37140/23498/84074; see docs/dj-queue-source.md.
    // Only the playback control's ancestors are searched, never arbitrary page/store objects.
    const anchor = document.querySelector('[data-testid="playerControlsContainer"]')
      || document.querySelector('[data-testid="playerControls"]');
    if (!anchor?.isConnected) return null;
    try {
      let fiber = getReactFiber(anchor);
      const visited = new Set();
      while (fiber && visited.size < 80 && !visited.has(fiber)) {
        visited.add(fiber);
        const store = fiber.memoizedProps?.store;
        if (typeof store?.getState === 'function') {
          const state = store.getState();
          const player = state?.ui?.audioVideoPlayer;
          // Plex nests a position-only Redux Provider inside the app Provider.
          if (!player || !state?.entities) { fiber = fiber.return; continue; }
          const queue = player?.playQueue;
          const ids = queue?.playQueueItems;
          const index = queue?.currentIndex;
          if (!player?.isOpen || player.isPlayQueueLoading || player.repeatOne || queue?.isUpdatePending
            || !Array.isArray(ids) || !Number.isInteger(index) || index < 0 || index >= ids.length) return null;
          const items = state?.entities?.playQueueItems;
          const metadata = state?.entities?.metadataItems;
          const item = items?.[ids[index]];
          const selected = queue.playQueueSelectedItemID;
          if (!item || selected == null || selected === '' || item.playQueueItemID == null || item.playQueueItemID === ''
            || String(item.playQueueItemID) !== String(selected)) return null;
          const names = (entry) => {
            const track = metadata?.[entry?.metadataItem];
            if (entry?.advertisement || track?.type !== 'track') return null;
            const title = core.cleanText(track.title);
            const artist = core.cleanText(track.originalTitle || track.grandparentTitle);
            return title && artist ? { title, artist } : null;
          };
          const current = names(item);
          const playing = getMediaSessionMetadata();
          const normalized = (text) => core.cleanText(text).normalize('NFKC').toLowerCase();
          if (!current || normalized(current.title) !== normalized(playing.title)
            || normalized(current.artist) !== normalized(playing.artist)) return null;
          let next = index + 1;
          if (next >= ids.length) {
            // A partial loaded window must never wrap or infer an unseen successor.
            if (!queue.repeat || queue.length !== ids.length) return null;
            next = 0;
          }
          return names(items?.[ids[next]]);
        }
        fiber = fiber.return;
      }
    } catch (ignored) { /* Private Plex/React state can disappear during a render. */ }
    return null;
  }

  function observeDjPlayback(callback) {
    const types = ['play', 'playing', 'pause', 'ended', 'emptied', 'loadedmetadata',
      'durationchange', 'seeking', 'seeked', 'ratechange', 'volumechange'];
    const mediaEvent = (event) => {
      if (event.target === getPrimaryMediaElement()) callback(event.type);
    };
    const userEvent = (event) => {
      if (!event.isTrusted) return;
      if (event.type === 'keydown') {
        if (event.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
        if ([' ', 'MediaPlayPause', 'MediaTrackNext', 'MediaTrackPrevious', 'MediaStop'].includes(event.key)) callback('user');
      } else if (['play', 'pause', 'next', 'previous'].some((type) => findPlayerControl(type)?.contains(event.target))) {
        callback('user');
      }
    };
    for (const type of types) document.addEventListener(type, mediaEvent, true);
    document.addEventListener('click', userEvent, true);
    document.addEventListener('keydown', userEvent, true);
    return () => {
      for (const type of types) document.removeEventListener(type, mediaEvent, true);
      document.removeEventListener('click', userEvent, true);
      document.removeEventListener('keydown', userEvent, true);
    };
  }

  function isPlaybackPlaying() {
    const mediaElement = getPrimaryMediaElement();
    if (mediaElement) {
      return !mediaElement.paused && !mediaElement.ended;
    }
    return Boolean(findPlayerControl('pause'));
  }

  function getMediaSessionMetadata() {
    const metadata = navigator.mediaSession && navigator.mediaSession.metadata;
    if (!metadata) {
      return {};
    }
    const artwork = Array.from(metadata.artwork || [])
      .filter((item) => item && item.src)
      .sort((left, right) => getArtworkPixelArea(right.sizes) - getArtworkPixelArea(left.sizes));
    return {
      title: core.cleanText(metadata.title),
      artist: core.cleanText(metadata.artist),
      album: core.cleanText(metadata.album),
      artworkUrl: artwork.length ? artwork[0].src : '',
    };
  }

  function getArtworkPixelArea(sizes) {
    const match = String(sizes || '').match(/(\d+)x(\d+)/i);
    return match ? Number(match[1]) * Number(match[2]) : 0;
  }

  function getDisplayedArtworkUrl() {
    const player = document.querySelector('[data-testid="playerControlsContainer"]');
    if (!player) {
      return '';
    }
    const candidates = [player, ...player.querySelectorAll('div')];
    for (const candidate of candidates) {
      const rect = candidate.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) {
        continue;
      }
      const backgroundImage = window.getComputedStyle(candidate).backgroundImage;
      const match = backgroundImage && backgroundImage.match(/^url\(["']?(.*?)["']?\)$/);
      if (match && match[1]) {
        return match[1];
      }
    }
    return '';
  }

  function getNowPlayingSnapshot() {
    const mediaElement = getPrimaryMediaElement();
    const metadata = getMediaSessionMetadata();
    const duration = mediaElement && Number.isFinite(mediaElement.duration) ? mediaElement.duration : 0;
    const currentTime = mediaElement && Number.isFinite(mediaElement.currentTime) ? mediaElement.currentTime : 0;
    const title = metadata.title || 'Plex Music';
    const artist = metadata.artist || '';
    const artworkTrackKey = `${title.toLocaleLowerCase()}|${artist.toLocaleLowerCase()}`;
    if (artworkTrackKey !== cachedArtworkTrackKey) {
      cachedArtworkTrackKey = artworkTrackKey;
      cachedArtworkUrl = metadata.artworkUrl || getDisplayedArtworkUrl();
    } else if (metadata.artworkUrl) {
      cachedArtworkUrl = metadata.artworkUrl;
    } else if (!cachedArtworkUrl) {
      cachedArtworkUrl = getDisplayedArtworkUrl();
    }
    return {
      title,
      artist,
      album: metadata.album || '',
      artworkUrl: cachedArtworkUrl,
      currentTime,
      duration,
      progress: duration > 0 ? clamp(currentTime / duration, 0, 1) : 0,
    };
  }

  function clickPlayerControl(action) {
    const type = action === 'playPause'
      ? (isPlaybackPlaying() ? 'pause' : 'play')
      : action;
    const control = findPlayerControl(type);
    if (!control) {
      showToast('Playback control unavailable', 'Plex did not expose that player button in the page right now.');
      return false;
    }
    clickButton(control);
    scheduleUpdate(120);
    return true;
  }

  function seekPlaybackToFraction(fraction) {
    const mediaElement = getPrimaryMediaElement();
    if (!mediaElement || !Number.isFinite(mediaElement.duration) || mediaElement.duration <= 0) {
      return;
    }
    mediaElement.currentTime = mediaElement.duration * clamp(Number(fraction) || 0, 0, 1);
    scheduleUpdate(40);
  }

  function seekPlaybackByKey(key) {
    const mediaElement = getPrimaryMediaElement();
    if (!mediaElement || !Number.isFinite(mediaElement.duration) || mediaElement.duration <= 0) {
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) {
      return;
    }
    if (key === 'Home') {
      mediaElement.currentTime = 0;
    } else if (key === 'End') {
      mediaElement.currentTime = mediaElement.duration;
    } else {
      const change = key === 'ArrowLeft' ? -5 : 5;
      mediaElement.currentTime = clamp(mediaElement.currentTime + change, 0, mediaElement.duration);
    }
    scheduleUpdate(40);
  }

  function findVolumeButton() {
    return Array.from(document.querySelectorAll('[data-testid="volumeButton"], button[aria-label*="Volume" i]'))
      .find(isVisibleEnabledControl) || null;
  }

  function findVolumeSlider() {
    return document.querySelector('[class*="PlayerControls-volumeSlider"] [role="slider"]');
  }

  function getVolumeSnapshot() {
    const button = findVolumeButton();
    const slider = findVolumeSlider();
    const muted = Boolean(button && /\bunmute\b/i.test(button.getAttribute('aria-label') || ''));
    const maximum = Number(slider && slider.getAttribute('aria-valuemax')) || 100;
    const rawValue = Number(slider && slider.getAttribute('aria-valuenow'));
    const value = Number.isFinite(rawValue) ? clamp(Math.round((rawValue / maximum) * 100), 0, 100) : 0;
    return {
      available: Boolean(button || slider),
      muted,
      value: muted ? 0 : value,
    };
  }

  function togglePlexMute() {
    const button = findVolumeButton();
    if (button) {
      clickButton(button);
      scheduleUpdate(80);
    }
  }

  function setPlexVolume(value) {
    const percentage = clamp(Number(value) || 0, 0, 100);
    const volumeState = getVolumeSnapshot();
    const button = findVolumeButton();
    if (percentage <= 0) {
      if (button && !volumeState.muted) {
        clickButton(button);
      }
      scheduleUpdate(80);
      return;
    }

    if (button && volumeState.muted) {
      clickButton(button);
    }

    const thumb = findVolumeSlider();
    const track = thumb && thumb.closest('[class*="PlayerControls-volumeSlider"]');
    if (!track) {
      scheduleUpdate(80);
      return;
    }
    const rect = track.getBoundingClientRect();
    const x = rect.left + (rect.width / 2);
    const y = rect.bottom - ((percentage / 100) * rect.height);
    const target = document.elementFromPoint(x, clamp(y, rect.top + 1, rect.bottom - 1)) || track;
    dispatchMouseEvent(target, 'mousedown', x, y);
    dispatchMouseEvent(target, 'mouseup', x, y);
    dispatchMouseEvent(target, 'click', x, y);
    scheduleUpdate(80);
  }

  function findPlexRatingControl() {
    for (const selector of RATING_CONTROL_SELECTORS) {
      const control = Array.from(document.querySelectorAll(selector)).find(isVisibleEnabledControl);
      if (control) {
        return control;
      }
    }
    return null;
  }

  function getPlexRatingSnapshot() {
    const control = findPlexRatingControl();
    if (!control) {
      return { available: false, value: 0 };
    }
    const isModernSlider = control.getAttribute('role') === 'slider';
    const maximum = isModernSlider
      ? (Number(control.getAttribute('aria-valuemax')) || 10)
      : 10;
    const rawValue = Number(isModernSlider
      ? control.getAttribute('aria-valuenow')
      : control.dataset.value);
    return {
      available: true,
      control,
      maximum,
      value: Number.isFinite(rawValue) && rawValue > 0
        ? clamp((rawValue / maximum) * 5, 0, 5)
        : 0,
    };
  }

  function getRatingSnapshot() {
    const snapshot = getPlexRatingSnapshot();
    return { available: snapshot.available, value: snapshot.value };
  }

  function dispatchPointerEvent(target, type, x, y, buttons) {
    const EventConstructor = window.PointerEvent || window.MouseEvent;
    target.dispatchEvent(new EventConstructor(type, {
      bubbles: true,
      buttons,
      cancelable: true,
      clientX: x,
      clientY: y,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'mouse',
      view: window,
    }));
  }

  function dispatchRatingHover(target, x, y) {
    dispatchPointerEvent(target, 'pointerover', x, y, 0);
    dispatchPointerEvent(target, 'pointerenter', x, y, 0);
    dispatchPointerEvent(target, 'pointermove', x, y, 0);
    dispatchMouseEvent(target, 'mouseover', x, y);
    dispatchMouseEvent(target, 'mouseenter', x, y);
    dispatchMouseEvent(target, 'mousemove', x, y);
  }

  function getPlexRatingPoint(surface, rating, maximum) {
    const rect = surface.getBoundingClientRect();
    const desiredValue = (rating / 5) * maximum;
    return {
      x: Math.min(rect.right - 1, rect.left + ((desiredValue / maximum) * rect.width)),
      y: rect.top + (rect.height / 2),
    };
  }

  function findPlexRatingGestureSurface(control) {
    if (!control || control.getAttribute('role') !== 'slider') {
      return control;
    }
    return control.parentElement || control;
  }

  function findPlexRatingCoordinateSurface(control) {
    if (!control || control.getAttribute('role') !== 'slider') {
      return control;
    }
    return control.closest('[class*="PlayerControlsMetadata-ratingContainer"]')
      || findPlexRatingGestureSurface(control);
  }

  function setPlexRating(stars) {
    const rating = clamp(Math.round((Number(stars) || 0) * 2) / 2, 0.5, 5);
    const snapshot = getPlexRatingSnapshot();
    if (!snapshot.available || !snapshot.control) {
      return Promise.resolve(false);
    }
    const control = snapshot.control;
    const gestureSurface = findPlexRatingGestureSurface(control);
    const coordinateSurface = findPlexRatingCoordinateSurface(control);
    const rect = coordinateSurface.getBoundingClientRect();

    return new Promise((resolve) => {
      if (control.getAttribute('role') === 'slider') {
        try {
          control.focus({ preventScroll: true });
        } catch (error) {
          control.focus();
        }
        const hoverX = rect.left + (rect.width / 2);
        const hoverY = rect.top + (rect.height / 2);
        dispatchRatingHover(gestureSurface, hoverX, hoverY);
        window.setTimeout(() => {
          const currentControl = control.isConnected ? control : findPlexRatingControl();
          if (!currentControl) {
            resolve(false);
            return;
          }
          const currentGestureSurface = findPlexRatingGestureSurface(currentControl);
          const currentCoordinateSurface = findPlexRatingCoordinateSurface(currentControl);
          const point = getPlexRatingPoint(currentCoordinateSurface, rating, snapshot.maximum);
          dispatchPointerEvent(currentGestureSurface, 'pointermove', point.x, point.y, 0);
          dispatchPointerEvent(currentGestureSurface, 'pointerdown', point.x, point.y, 1);
          window.requestAnimationFrame(() => {
            const releasedControl = currentControl.isConnected ? currentControl : findPlexRatingControl();
            if (!releasedControl) {
              resolve(false);
              return;
            }
            const releasedSurface = findPlexRatingGestureSurface(releasedControl);
            const releasedCoordinateSurface = findPlexRatingCoordinateSurface(releasedControl);
            const releasedPoint = getPlexRatingPoint(releasedCoordinateSurface, rating, snapshot.maximum);
            dispatchPointerEvent(releasedSurface, 'pointermove', releasedPoint.x, releasedPoint.y, 1);
            dispatchPointerEvent(releasedSurface, 'pointerup', releasedPoint.x, releasedPoint.y, 0);
            scheduleUpdate(120);
            resolve(true);
          });
        }, PLEX_RATING_HOVER_SETTLE_MS);
      } else {
        const hoverX = rect.left + (rect.width / 2);
        const hoverY = rect.top + (rect.height / 2);
        dispatchRatingHover(gestureSurface, hoverX, hoverY);
        window.setTimeout(() => {
          const currentControl = control.isConnected ? control : findPlexRatingControl();
          if (!currentControl) {
            resolve(false);
            return;
          }
          const currentGestureSurface = findPlexRatingGestureSurface(currentControl);
          const currentCoordinateSurface = findPlexRatingCoordinateSurface(currentControl);
          const { x, y } = getPlexRatingPoint(currentCoordinateSurface, rating, snapshot.maximum);
          dispatchMouseEvent(currentControl, 'mousemove', x, y);
          dispatchMouseEvent(currentControl, 'mousedown', x, y);
          dispatchMouseEvent(currentControl, 'mouseup', x, y);
          dispatchMouseEvent(currentControl, 'click', x, y);
          scheduleUpdate(120);
          resolve(true);
        }, PLEX_RATING_HOVER_SETTLE_MS);
      }
    });
  }

  function findLyricsScroller() {
    const scrollers = Array.from(document.querySelectorAll(LYRICS_SCROLLER_SELECTOR))
      .filter((element) => element.querySelector(LYRICS_LINE_SELECTOR));
    return scrollers.find((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }) || scrollers[0] || null;
  }

  function isTimedLyricsActive() {
    const toggle = document.querySelector('[data-testid="toggleTimedLyrics"], button[aria-label*="Timed Lyrics" i]');
    if (!toggle) {
      return false;
    }
    return toggle.getAttribute('aria-pressed') === 'true'
      || toggle.getAttribute('aria-selected') === 'true'
      || hasClassPart(toggle, 'AudioVideoLyrics-isTimedLyricsActive');
  }

  function getLyricLineText(row) {
    const textElement = row.querySelector('span');
    if (textElement) {
      return textElement.textContent.trim();
    }
    const clone = row.cloneNode(true);
    clone.querySelectorAll('svg, button').forEach((element) => element.remove());
    return clone.textContent.trim();
  }

  function getReactFiber(element) {
    if (!element) {
      return null;
    }
    const fiberKey = Object.getOwnPropertyNames(element).find((key) => (
      key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')
    ));
    return fiberKey ? element[fiberKey] : null;
  }

  function isTimedLyricsLineData(value) {
    return Boolean(value)
      && typeof value === 'object'
      && Array.isArray(value.spans)
      && Number.isFinite(Number(value.startOffset));
  }

  function findTimedLyricsLineData(element, expectedLineCount) {
    const firstFiber = getReactFiber(element);
    if (!firstFiber) {
      return null;
    }
    const queue = [firstFiber];
    const visited = new Set();
    while (queue.length && visited.size < 80) {
      const fiber = queue.shift();
      if (!fiber || visited.has(fiber)) {
        continue;
      }
      visited.add(fiber);
      const propsCandidates = [
        fiber.memoizedProps,
        fiber.pendingProps,
        fiber.stateNode && fiber.stateNode.props,
      ];
      for (const props of propsCandidates) {
        const lines = props && props.lines;
        if (Array.isArray(lines)
          && lines.length === expectedLineCount
          && lines.every(isTimedLyricsLineData)) {
          return lines;
        }
      }
      queue.push(fiber.return, fiber.alternate);
    }
    return null;
  }

  function getTimedLyricStartTimes(scroller, rows) {
    if (!scroller || !rows.length) {
      return [];
    }
    const lineData = findTimedLyricsLineData(rows[0], rows.length)
      || findTimedLyricsLineData(scroller, rows.length);
    if (!lineData) {
      return [];
    }
    return lineData.map((line) => {
      const startOffset = Number(line.startOffset);
      return Number.isFinite(startOffset) && startOffset >= 0 ? startOffset / 1000 : null;
    });
  }

  function createSnapshot({ browsing = false } = {}) {
    if (browsing && !isLyricsVisible()) {
      return {
        mode: 'browsing', lines: [], activeIndex: -1, hasLyrics: false,
        emptyState: 'browsing',
        emptyText: 'Browsing Plex',
        emptyDetail: 'Lyrics resume when you leave the Plex tab. Your playback controls still work here.',
        statusText: 'Lyrics paused while you browse Plex',
      };
    }
    const scroller = findLyricsScroller();
    const rows = scroller ? Array.from(scroller.querySelectorAll(LYRICS_LINE_SELECTOR)) : [];
    const startTimes = getTimedLyricStartTimes(scroller, rows);
    const lines = rows.map((row, index) => {
      const text = getLyricLineText(row);
      return {
        text,
        active: hasClassPart(row, 'AudioVideoLyrics-isLineSelected'),
        empty: text.length === 0,
        startTime: startTimes[index] ?? null,
      };
    });
    const activeIndex = lines.findIndex((line) => line.active);
    const textLineCount = lines.filter((line) => !line.empty).length;
    const lyricsSurfaceStatus = textLineCount === 0 ? getLyricsSurfaceStatus() : null;
    const statusCopy = lyricsSurfaceStatus && window.PlexLyricsStatus.copyForStatus(lyricsSurfaceStatus.status);
    const emptyMode = lyricsSurfaceStatus
      ? (lyricsSurfaceStatus.status === 'lyrics-load-error' ? 'load-error' : 'no-lyrics')
      : 'empty';
    const mode = textLineCount === 0
      ? emptyMode
      : (isTimedLyricsActive() || activeIndex >= 0 ? 'timed' : 'plain');
    lines.forEach((line) => {
      line.seekable = mode === 'timed' && !line.empty && Number.isFinite(line.startTime);
    });
    return {
      mode,
      lines,
      activeIndex,
      hasLyrics: textLineCount > 0,
      emptyState: lyricsSurfaceStatus ? lyricsSurfaceStatus.status : 'waiting',
      emptyText: statusCopy
        ? statusCopy.pipStatus
        : 'Waiting for lyrics',
      emptyDetail: statusCopy ? statusCopy.pipEmptyDetail : 'Play a song with lyrics in Plex to follow along here.',
      statusText: textLineCount > 0
        ? (mode === 'timed' ? 'Timed lyrics from Plex' : 'Plain lyrics from Plex')
        : (statusCopy ? statusCopy.pipStatus : 'Waiting for Plex lyrics'),
    };
  }

  function seekToLyricLine(index, expectedTextHash) {
    const snapshot = createSnapshot();
    const line = snapshot.lines[index];
    if (!line || !line.seekable || String(core.hashText(line.text)) !== String(expectedTextHash)) {
      return;
    }
    const mediaElement = getPrimaryMediaElement();
    const seekTime = core.getLyricSeekTime(line.startTime);
    if (!mediaElement || seekTime === null) {
      return;
    }
    const duration = Number(mediaElement.duration);
    mediaElement.currentTime = Number.isFinite(duration) && duration > 0
      ? clamp(seekTime, 0, duration)
      : seekTime;
    scheduleUpdate(60);
  }


  function showToast(title, detail = '') {
    let element = document.getElementById(TOAST_ID);
    if (!element) {
      element = document.createElement('div');
      element.id = TOAST_ID;
      element.setAttribute('role', 'status');
      element.setAttribute('aria-live', 'polite');
      (document.body || document.documentElement).appendChild(element);
    }
    element.replaceChildren();
    const titleElement = document.createElement('div');
    titleElement.textContent = title;
    titleElement.style.cssText = 'font-size:14px;font-weight:800;line-height:1.25;';
    const detailElement = document.createElement('div');
    detailElement.textContent = detail;
    detailElement.style.cssText = 'margin-top:3px;color:#aeb6c2;font-size:12px;line-height:1.35;';
    element.append(titleElement, detailElement);
    element.style.cssText = `
      position:fixed;left:50%;bottom:146px;z-index:2147483647;max-width:320px;
      padding:12px 15px;transform:translateX(-50%);border:1px solid rgba(229,160,13,.4);
      border-radius:12px;background:rgba(15,19,25,.97);box-shadow:0 16px 46px rgba(0,0,0,.42);
      color:#f4f6fb;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
      pointer-events:none;opacity:1;transition:opacity 180ms ease,transform 180ms ease;
    `;
    window.clearTimeout(showToast.hideTimer);
    showToast.hideTimer = window.setTimeout(() => {
      element.style.opacity = '0';
      element.style.transform = 'translateX(-50%) translateY(6px)';
    }, 3600);
  }

  function ensureButton() {
    const existing = document.getElementById(BUTTON_ID);
    const shouldShow = isLikelyPlexPage() && Boolean(findLyricsButton() || findLyricsScroller());
    if (!shouldShow) {
      if (existing) {
        existing.remove();
      }
      return;
    }
    let button = existing;
    if (!button) {
      button = document.createElement('button');
      button.id = BUTTON_ID;
      button.type = 'button';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        openPip();
      });
      (document.body || document.documentElement).appendChild(button);
    }
    const supported = supportsDocumentPip();
    button.textContent = supported ? 'Lyrics PiP' : 'PiP unavailable';
    button.title = supported
      ? 'Open the lyrics media controller'
      : 'This browser does not expose Document Picture-in-Picture here';
    button.setAttribute('aria-label', supported ? 'Open lyrics Picture-in-Picture' : 'Lyrics Picture-in-Picture unavailable');
    button.dataset.supported = supported ? 'true' : 'false';
    button.style.cssText = `
      position:fixed;right:18px;bottom:92px;z-index:2147483647;min-width:110px;height:44px;
      padding:0 16px;border:1px solid ${supported ? 'rgba(255,226,150,.72)' : 'rgba(128,139,154,.38)'};
      border-radius:999px;background:${supported ? '#e5a00d' : 'rgba(18,23,31,.94)'};
      box-shadow:0 12px 34px rgba(0,0,0,.38);color:${supported ? '#0b0e13' : '#c4ccd8'};
      cursor:pointer;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
      font-size:13px;font-weight:850;letter-spacing:.01em;line-height:42px;touch-action:manipulation;
    `;
  }

  function observeRelevantMutations(callback) {
    const observer = new window.MutationObserver(callback);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'aria-pressed', 'aria-selected', 'data-selected'],
    });
    return () => observer.disconnect();
  }

  function hasPlayerControl(type) {
    return Boolean(findPlayerControl(type));
  }

    return Object.freeze({
      clickPlayerControl,
      createLyricsSnapshot: createSnapshot,
      ensureLauncher: ensureButton,
      ensureLyricsVisible: ensureLyricsVisibleForPip,
      getNowPlayingSnapshot,
      getDjPlaybackSnapshot,
      getDjUpcomingSnapshot,
      observeDjPlayback,
      getRatingSnapshot,
      getVolumeSnapshot,
      hasPlayerControl,
      isPlaybackPlaying,
      observeRelevantMutations,
      requestLyricsPanelVisible,
      seekPlaybackByKey,
      seekPlaybackToFraction,
      seekToLyricLine,
      setRating: setPlexRating,
      setVolume: setPlexVolume,
      showToast,
      supportsDocumentPip,
      toggleMute: togglePlexMute,
    });
  }

  const api = Object.freeze({ create });
  root.PlexLyricsPipPlexAdapter = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
