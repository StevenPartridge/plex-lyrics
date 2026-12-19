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
    const PLAYER_CONTAINER = '[class*="Player-miniPlayerContainer-"], [class*="Player-fullPlayerContainer-"]';
    const PLEX_RATING_HOVER_SETTLE_MS = 180;
    const RATING_CONTROL_SELECTORS = [
      '[class*="PlayerControlsMetadata-ratingContainer"] [role="slider"]',
      '[data-testid="playerControls"] [role="slider"][aria-label="Rate" i]',
      '[role="slider"][aria-label="Rate" i]',
      '.rating.star-rating:not(.disabled)',
    ];
    let cachedArtworkTrackKey = '';
    let cachedArtworkUrl = '';
    let lastLyrics = null;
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
  const TRANSPORT_SELECTOR = Object.values(PLAYER_CONTROL_SELECTORS).flat().join(', ');

  function isVisibleEnabledControl(element) {
    if (!element || element.disabled || element.getAttribute('aria-disabled') === 'true') {
      return false;
    }
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getPlayerControlRoot() {
    return document.querySelector('[data-testid="playerControlsContainer"]')
      || document.querySelector('[data-testid="playerControls"]');
  }

  function getTransportRoot() {
    const container = getPlayerControlRoot();
    return container?.querySelector('[data-testid="playerControls"]') || container;
  }

  function observeTransportClicks(callback) {
    function onClick(event) {
      const button = event.target.closest?.(TRANSPORT_SELECTOR);
      if (button && getTransportRoot()?.contains(button)) callback();
    }
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }

  function findPlayerControl(type) {
    const selectors = PLAYER_CONTROL_SELECTORS[type] || [];
    const root = getTransportRoot();
    if (!root) return null;
    for (const selector of selectors) {
      const control = root.querySelector(selector);
      if (isVisibleEnabledControl(control)) return control;
    }
    return null;
  }

  function getPlayerContainer() {
    return getPlayerControlRoot()?.closest?.(PLAYER_CONTAINER);
  }

  function findOutput(player) {
    // A preview elsewhere in Plex can have a duration and even be playing.
    const outputs = player?.querySelectorAll('audio, video');
    return outputs?.length === 1 ? outputs[0] : null;
  }

  function getPrimaryMediaElement() {
    return findOutput(getPlayerContainer());
  }

  const transitionMutes = new WeakSet();

  // Plex may replace the output under the same player before it publishes
  // the next selection. Silence only outputs we can identify in that player.
  function mutePlayerOutput(media) {
    const player = getPlayerContainer();
    if (!media || media.muted || media.volume === 0 || media !== findOutput(player)) return null;
    const muted = new Set();
    function mute(output) {
      if (!output || output.muted || muted.has(output)) return;
      muted.add(output);
      transitionMutes.add(output);
      output.muted = true;
    }
    function refresh() {
      if (getPlayerContainer() === player) mute(findOutput(player));
    }
    mute(media);
    const observer = window.MutationObserver && new window.MutationObserver(refresh);
    observer?.observe(player, { childList: true, subtree: true });
    return {
      refresh,
      ownsMute: output => muted.has(output),
      release() {
        observer?.disconnect();
        for (const output of muted) {
          transitionMutes.delete(output);
          if (output.muted) output.muted = false;
        }
        muted.clear();
      },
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
    return Array.from(getPlayerControlRoot()?.querySelectorAll('[data-testid="volumeButton"], button[aria-label*="Volume" i]') || [])
      .find(isVisibleEnabledControl) || null;
  }

  function findVolumeSlider() {
    return getPlayerControlRoot()?.querySelector('[class*="PlayerControls-volumeSlider"] [role="slider"]');
  }

  function getVolumeSnapshot() {
    const button = findVolumeButton();
    const slider = findVolumeSlider();
    const media = getPrimaryMediaElement();
    // The button label is localized. A temporary handoff mute is separate
    // from the listener's volume setting and must not toggle Plex's mute.
    const muted = Boolean((media?.muted && !transitionMutes.has(media)) ||
      (button && /\bunmute\b/i.test(button.getAttribute('aria-label') || '')));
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

    const thumb = findVolumeSlider();
    const track = thumb && thumb.closest('[class*="PlayerControls-volumeSlider"]');
    if (!track) {
      scheduleUpdate(80);
      return;
    }
    const rect = track.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = rect.left + (rect.width / 2);
    // MouseEvent uses integer client coordinates. Choose the nearest slider pixel.
    const y = Math.round(rect.bottom - ((percentage / 100) * rect.height));
    const target = document.elementFromPoint(x, clamp(y, rect.top + 1, rect.bottom - 1)) || track;
    if (target !== track && !track.contains(target)) return;
    if (button && volumeState.muted) clickButton(button);
    if (!target.isConnected) return;
    dispatchMouseEvent(target, 'mousedown', x, y);
    dispatchMouseEvent(target, 'mouseup', x, y);
    dispatchMouseEvent(target, 'click', x, y);
    scheduleUpdate(80);
  }

  function findPlexRatingControl() {
    const root = getPlayerControlRoot();
    if (!root) return null;
    for (const selector of RATING_CONTROL_SELECTORS) {
      const control = Array.from(root.querySelectorAll(selector)).find(isVisibleEnabledControl);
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

  function setPlexRating(stars, { track = navigator.mediaSession?.metadata, signal } = {}) {
    const rating = clamp(Math.round((Number(stars) || 0) * 2) / 2, 0.5, 5);
    const key = core.getPlaybackKey(track);
    const media = getPrimaryMediaElement();
    const src = media?.currentSrc;
    const current = () => !signal?.aborted && key && core.getPlaybackKey(navigator.mediaSession?.metadata) === key
      && getPrimaryMediaElement() === media && media?.currentSrc === src;
    const snapshot = getPlexRatingSnapshot();
    if (!snapshot.available || !current()) return Promise.resolve(false);

    const control = snapshot.control;
    const slider = control.getAttribute('role') === 'slider';
    const rect = findPlexRatingCoordinateSurface(control).getBoundingClientRect();
    if (slider) {
      try {
        control.focus({ preventScroll: true });
      } catch (error) {
        control.focus();
      }
    }
    dispatchRatingHover(findPlexRatingGestureSurface(control), rect.left + rect.width / 2, rect.top + rect.height / 2);

    // Plex can replace a control on hover or during the gesture. Reacquire only
    // while the same PiP session, recording and now-playing identity own it.
    return new Promise((resolve) => {
      let pressed;
      let frame;
      function finish(saved) {
        signal?.removeEventListener('abort', cancel);
        if (saved) scheduleUpdate(120);
        resolve(saved);
      }
      function cancel() {
        window.clearTimeout(timer);
        if (frame) window.cancelAnimationFrame(frame);
        const surface = pressed;
        pressed = null;
        if (surface) dispatchPointerEvent(surface, 'pointercancel', rect.left, rect.top, 0);
        finish(false);
      }
      const timer = window.setTimeout(() => {
        const target = current() && findPlexRatingControl();
        if (!target || (target.getAttribute('role') === 'slider') !== slider) return cancel();
        const point = getPlexRatingPoint(findPlexRatingCoordinateSurface(target), rating, snapshot.maximum);
        if (!slider) {
          for (const event of ['mousemove', 'mousedown', 'mouseup', 'click']) {
            if (!current() || !target.isConnected) return cancel();
            dispatchMouseEvent(target, event, point.x, point.y);
          }
          return finish(true);
        }
        const surface = findPlexRatingGestureSurface(target);
        dispatchPointerEvent(surface, 'pointermove', point.x, point.y, 0);
        if (!current()) return cancel();
        pressed = surface;
        dispatchPointerEvent(surface, 'pointerdown', point.x, point.y, 1);
        if (signal?.aborted) return;
        frame = window.requestAnimationFrame(() => {
          const released = current() && findPlexRatingControl();
          if (!released || released.getAttribute('role') !== 'slider') return cancel();
          const releaseSurface = findPlexRatingGestureSurface(released);
          const release = getPlexRatingPoint(findPlexRatingCoordinateSurface(released), rating, snapshot.maximum);
          dispatchPointerEvent(releaseSurface, 'pointermove', release.x, release.y, 1);
          if (!current()) return cancel();
          dispatchPointerEvent(releaseSurface, 'pointerup', release.x, release.y, 0);
          finish(true);
        });
      }, PLEX_RATING_HOVER_SETTLE_MS);
      if (signal?.aborted) cancel();
      else signal?.addEventListener('abort', cancel, { once: true });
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

  function matchesLyricRow(line, text) {
    if (!Array.isArray(line?.spans)) return false;
    const offset = line.startOffset;
    if (typeof offset !== 'number' && !(typeof offset === 'string' && offset.trim())) return false;
    if (!Number.isFinite(Number(offset)) || Number(offset) < 0) return false;
    const words = line.spans.map(span => span?.text);
    return core.cleanText(words.join('')) === text || core.cleanText(words.join(' ')) === text;
  }

  function findTimedLyricsLineData(element, texts) {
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
          && lines.length === texts.length
          && lines.every((line, index) => matchesLyricRow(line, texts[index]))) {
          return lines;
        }
      }
      queue.push(fiber.return, fiber.alternate);
    }
    return null;
  }

  function getTimedLyricStartTimes(scroller, rows, texts) {
    if (!scroller || !rows.length) {
      return [];
    }
    const normalized = texts.map(core.cleanText);
    const lineData = findTimedLyricsLineData(rows[0], normalized)
      || findTimedLyricsLineData(scroller, normalized);
    return lineData?.map(line => Number(line.startOffset) / 1000) || [];
  }

  // Metadata, rendered rows and React timing props can arrive in separate updates.
  // A selected-row change alone cannot establish that a retained sheet is current.
  function lyricRevision(key, texts, startTimes) {
    if (!key || !texts.some(Boolean)) return null;
    const text = texts.join('\n');
    const timing = startTimes.join(',');
    if (lastLyrics?.text === text) {
      if (lastLyrics.key === key && lastLyrics.timing === timing) return lastLyrics.revision;
      if (lastLyrics.key !== key && (!timing || !lastLyrics.timing || lastLyrics.timing === timing)) return null;
    }
    const revision = (lastLyrics?.revision || 0) + 1;
    lastLyrics = { key, text, timing, revision };
    return revision;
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
    const texts = rows.map(getLyricLineText);
    const startTimes = getTimedLyricStartTimes(scroller, rows, texts);
    const key = core.getPlaybackKey(navigator.mediaSession?.metadata);
    const revision = lyricRevision(key, texts, startTimes);
    const stale = key && !revision;
    const lines = texts.map((text, index) => {
      return {
        text,
        active: !stale && hasClassPart(rows[index], 'AudioVideoLyrics-isLineSelected'),
        empty: text.length === 0,
        startTime: revision ? startTimes[index] ?? null : null,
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
      revision,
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

  function seekToLyricLine(index, expectedTextHash, expectedRevision = lastLyrics?.revision) {
    const snapshot = createSnapshot();
    if (!expectedRevision || expectedRevision !== snapshot.revision) return;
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
    const label = supported ? 'Lyrics PiP' : 'PiP unavailable';
    // Assigning even the same text replaces the text node, triggering our
    // document-wide childList observer and another debounced refresh.
    if (button.dataset.supported === String(supported) && button.textContent === label) return;
    button.textContent = label;
    button.title = supported
      ? 'Open the lyrics media controller'
      : 'This browser does not expose Document Picture-in-Picture here';
    button.setAttribute('aria-label', supported ? 'Open lyrics Picture-in-Picture' : 'Lyrics Picture-in-Picture unavailable');
    button.dataset.supported = String(supported);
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
      getPrimaryMediaElement,
      getRatingSnapshot,
      getVolumeSnapshot,
      hasPlayerControl,
      isPlaybackPlaying,
      mutePlayerOutput,
      observeRelevantMutations,
      observeTransportClicks,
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
