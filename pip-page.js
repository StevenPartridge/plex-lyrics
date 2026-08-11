(() => {
  if (window.__plexLyricsPipPageLoaded) {
    return;
  }
  window.__plexLyricsPipPageLoaded = true;

  const core = window.PlexLyricsPipCore;
  if (!core) {
    return;
  }

  const BUTTON_ID = 'plex-lyrics-pip-button';
  const TOAST_ID = 'plex-lyrics-pip-toast';
  const LYRICS_BUTTON_SELECTORS = [
    '[data-testid="lyricsButton"]',
    'button[aria-label="Lyrics" i]',
    '[role="button"][aria-label="Lyrics" i]',
  ];
  const LYRICS_SCROLLER_SELECTOR = '[class*="AudioVideoLyrics-scroller"]';
  const LYRICS_LINE_SELECTOR = 'div[class*="AudioVideoLyrics-line-"]';
  const PIP_DEFAULT_WIDTH = 320;
  const PIP_DEFAULT_HEIGHT = 600;
  const PIP_COMPACT_FALLBACK_HEIGHT = 240;
  const PIP_SIZE_STORAGE_KEY = 'plexLyricsPipSize';
  const PIP_LEGACY_SIZE_STORAGE_KEY = 'plexLyricsCompanionPipSize';
  const PIP_PREFERENCES_STORAGE_KEY = 'plexLyricsPipPreferences';
  const PIP_MIN_WIDTH = 240;
  const PIP_MIN_HEIGHT = 320;
  const PIP_MAX_WIDTH = 2000;
  const PIP_MAX_HEIGHT = 2000;
  const LYRICS_AUTO_OPEN_COOLDOWN_MS = 1800;
  const PLEX_RATING_HOVER_SETTLE_MS = 180;
  const RATING_CONTROL_SELECTORS = [
    '[class*="PlayerControlsMetadata-ratingContainer"] [role="slider"]',
    '[data-testid="playerControls"] [role="slider"][aria-label="Rate" i]',
    '[role="slider"][aria-label="Rate" i]',
    '.rating.star-rating:not(.disabled)',
  ];

  let pipWindow = null;
  let updateTimer = null;
  let pipSizeSaveTimer = null;
  let scrollAnimationFrame = null;
  let lastRenderedPlaybackSnapshot = null;
  let lastSignature = '';
  let lastLyricsOpenAttemptAt = 0;
  let lastPresentationHidden = null;
  let cachedArtworkTrackKey = '';
  let cachedArtworkUrl = '';
  let preferences = readPreferences();
  let expandedPipSize = readSavedPipSize();
  let pipWindowChromeSize = null;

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

  function supportsDocumentPip() {
    return Boolean(window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function');
  }

  function clamp(number, min, max) {
    return Math.min(max, Math.max(min, number));
  }

  function normalizePipSize(size) {
    if (!size) {
      return null;
    }
    const width = Math.round(Number(size.width));
    const height = Math.round(Number(size.height));
    if (!Number.isFinite(width) || !Number.isFinite(height)) {
      return null;
    }
    return {
      width: clamp(width, PIP_MIN_WIDTH, PIP_MAX_WIDTH),
      height: clamp(height, PIP_MIN_HEIGHT, PIP_MAX_HEIGHT),
    };
  }

  function readSavedPipSize() {
    try {
      const storedSize = window.localStorage.getItem(PIP_SIZE_STORAGE_KEY)
        || window.localStorage.getItem(PIP_LEGACY_SIZE_STORAGE_KEY);
      return normalizePipSize(JSON.parse(storedSize));
    } catch (error) {
      return null;
    }
  }

  function readPreferences() {
    try {
      return core.normalizePreferences(JSON.parse(window.localStorage.getItem(PIP_PREFERENCES_STORAGE_KEY)));
    } catch (error) {
      return core.normalizePreferences();
    }
  }

  function savePreferences() {
    try {
      window.localStorage.setItem(PIP_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    } catch (error) {
      // Preferences remain usable for this PiP session when storage is blocked.
    }
  }

  function savePipSize(sourceWindow = pipWindow, options = {}) {
    if (!sourceWindow || (preferences.lyricsMode === 'hidden' && !options.force)) {
      return;
    }
    try {
      const size = normalizePipSize({
        width: sourceWindow.innerWidth,
        height: sourceWindow.innerHeight,
      });
      if (size) {
        expandedPipSize = size;
        window.localStorage.setItem(PIP_SIZE_STORAGE_KEY, JSON.stringify(size));
        window.localStorage.removeItem(PIP_LEGACY_SIZE_STORAGE_KEY);
      }
    } catch (error) {
      // UI preferences are best-effort during private browsing and teardown.
    }
  }

  function schedulePipSizeSave(delay = 350) {
    if (preferences.lyricsMode === 'hidden') {
      return;
    }
    window.clearTimeout(pipSizeSaveTimer);
    pipSizeSaveTimer = window.setTimeout(() => savePipSize(), delay);
  }

  function resizePipForLyrics(lyricsHidden) {
    const pipDocument = getPipDocument();
    if (!pipDocument || typeof pipWindow.resizeTo !== 'function') {
      return;
    }

    try {
      if (!pipWindowChromeSize) {
        pipWindowChromeSize = {
          width: Math.max(0, Number(pipWindow.outerWidth) - Number(pipWindow.innerWidth)) || 0,
          height: Math.max(0, Number(pipWindow.outerHeight) - Number(pipWindow.innerHeight)) || 0,
        };
      }
      const chromeWidth = pipWindowChromeSize.width;
      const chromeHeight = pipWindowChromeSize.height;
      if (lyricsHidden) {
        const desiredInnerHeight = measureCompactControllerHeight(pipDocument);
        pipWindow.resizeTo(
          Math.round(Number(pipWindow.innerWidth) + chromeWidth),
          Math.round(desiredInnerHeight + chromeHeight),
        );
      } else {
        const size = expandedPipSize || readSavedPipSize() || {
          width: PIP_DEFAULT_WIDTH,
          height: PIP_DEFAULT_HEIGHT,
        };
        pipWindow.resizeTo(
          Math.round(size.width + chromeWidth),
          Math.round(size.height + chromeHeight),
        );
      }
    } catch (error) {
      // Some browsers ignore scripted PiP resizing; the compact layout still applies.
    }
  }

  function getPipRequestOptions() {
    const size = readSavedPipSize() || {
      width: PIP_DEFAULT_WIDTH,
      height: PIP_DEFAULT_HEIGHT,
    };
    return {
      width: size.width,
      height: preferences.lyricsMode === 'hidden' ? PIP_COMPACT_FALLBACK_HEIGHT : size.height,
      disallowReturnToOpener: true,
      preferInitialWindowPlacement: false,
    };
  }

  function getStylePixels(style, property) {
    const value = Number.parseFloat(style[property]);
    return Number.isFinite(value) ? value : 0;
  }

  function measureCompactControllerHeight(pipDocument) {
    const controller = pipDocument.querySelector('.plc-controller');
    const identity = pipDocument.querySelector('.plc-identity');
    const transport = pipDocument.querySelector('.plc-transport');
    const playbackStack = pipDocument.querySelector('.plc-playback-stack');
    const volume = pipDocument.querySelector('.plc-volume');
    const volumeValue = pipDocument.querySelector('.plc-volume-value');
    const volumeButton = pipDocument.querySelector('.plc-volume-button');
    const timeline = pipDocument.querySelector('.plc-timeline');
    const bottomDock = pipDocument.querySelector('.plc-bottom-dock');
    if (!controller || !identity || !transport || !playbackStack || !volume
      || !volumeValue || !volumeButton || !timeline || !bottomDock) {
      return PIP_COMPACT_FALLBACK_HEIGHT;
    }

    const playbackStyle = pipWindow.getComputedStyle(playbackStack);
    const volumeStyle = pipWindow.getComputedStyle(volume);
    const controllerStyle = pipWindow.getComputedStyle(controller);
    const playbackHeight = identity.getBoundingClientRect().height
      + transport.getBoundingClientRect().height
      + getStylePixels(playbackStyle, 'rowGap')
      + getStylePixels(playbackStyle, 'paddingTop')
      + getStylePixels(playbackStyle, 'paddingBottom');
    const volumeHeight = volumeValue.getBoundingClientRect().height
      + 58
      + volumeButton.getBoundingClientRect().height
      + (getStylePixels(volumeStyle, 'rowGap') * 2)
      + getStylePixels(volumeStyle, 'paddingTop')
      + getStylePixels(volumeStyle, 'paddingBottom');
    const primaryHeight = Math.max(playbackHeight, volumeHeight);
    return Math.ceil(
      primaryHeight
      + timeline.getBoundingClientRect().height
      + bottomDock.getBoundingClientRect().height
      + (getStylePixels(controllerStyle, 'rowGap') * 2)
      + getStylePixels(controllerStyle, 'paddingTop')
      + getStylePixels(controllerStyle, 'paddingBottom'),
    );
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
    target.dispatchEvent(new MouseEvent(type, {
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
    if (!isPipOpen()) {
      return;
    }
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

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) {
      return '0:00';
    }
    const wholeSeconds = Math.floor(seconds);
    const minutes = Math.floor(wholeSeconds / 60);
    const remainingSeconds = wholeSeconds % 60;
    return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
  }

  function clickPlayerControl(action) {
    const type = action === 'playPause'
      ? (isPlaybackPlaying() ? 'pause' : 'play')
      : action;
    const control = findPlayerControl(type);
    if (!control) {
      showToast('Playback control unavailable', 'Plex did not expose that player button in the page right now.');
      return;
    }
    clickButton(control);
    scheduleUpdate(120);
  }

  function seekPlaybackFromEvent(event) {
    const mediaElement = getPrimaryMediaElement();
    if (!mediaElement || !Number.isFinite(mediaElement.duration) || mediaElement.duration <= 0) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    mediaElement.currentTime = mediaElement.duration * fraction;
    scheduleUpdate(40);
  }

  function seekPlaybackFromKeyboard(event) {
    const mediaElement = getPrimaryMediaElement();
    if (!mediaElement || !Number.isFinite(mediaElement.duration) || mediaElement.duration <= 0) {
      return;
    }
    const seekKeys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!seekKeys.includes(event.key)) {
      return;
    }
    event.preventDefault();
    if (event.key === 'Home') {
      mediaElement.currentTime = 0;
    } else if (event.key === 'End') {
      mediaElement.currentTime = mediaElement.duration;
    } else {
      const change = event.key === 'ArrowLeft' ? -5 : 5;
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

  function createSnapshot() {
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
        ? statusCopy.pipEmptyText
        : 'Waiting for Plex to make lyrics available.',
      statusText: statusCopy ? statusCopy.pipStatus : 'Waiting for Plex lyrics',
    };
  }

  function hashText(text) {
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) {
      hash = ((hash << 5) - hash + text.charCodeAt(index)) | 0;
    }
    return hash >>> 0;
  }

  function getSnapshotSignature(snapshot) {
    return [
      snapshot.mode,
      snapshot.emptyState || '',
      snapshot.activeIndex,
      snapshot.lines.length,
      snapshot.lines.map((line) => `${line.active ? 1 : 0}:${line.empty ? 1 : 0}:${line.seekable ? 1 : 0}:${Number.isFinite(line.startTime) ? Math.round(line.startTime * 1000) : ''}:${hashText(line.text)}`).join(','),
    ].join('|');
  }

  function seekToLyricLine(index, expectedTextHash) {
    const snapshot = createSnapshot();
    const line = snapshot.lines[index];
    if (!line || !line.seekable || String(hashText(line.text)) !== String(expectedTextHash)) {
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

  function getPipDocument() {
    if (!pipWindow) {
      return null;
    }
    try {
      if (pipWindow.closed) {
        pipWindow = null;
        lastSignature = '';
        return null;
      }
      return pipWindow.document;
    } catch (error) {
      pipWindow = null;
      lastSignature = '';
      showToast('Lyrics PiP lost access', error && error.name ? error.name : 'The browser closed the PiP document.');
      return null;
    }
  }

  function isPipOpen() {
    try {
      return Boolean(pipWindow && !pipWindow.closed);
    } catch (error) {
      pipWindow = null;
      lastSignature = '';
      scrollAnimationFrame = null;
      return false;
    }
  }

  function createToolButton(pipDocument, action, text, label) {
    const button = pipDocument.createElement('button');
    button.className = 'plc-tool';
    button.type = 'button';
    button.dataset.action = action;
    button.textContent = text;
    button.setAttribute('aria-label', label);
    button.title = label;
    return button;
  }

  function setupPipDocument() {
    const pipDocument = getPipDocument();
    if (!pipDocument) {
      return;
    }
    pipDocument.title = 'Plex Lyrics Controller';
    pipDocument.documentElement.lang = document.documentElement.lang || 'en';

    const style = pipDocument.createElement('style');
    style.textContent = `
      :root {
        color-scheme: dark;
        --gold: #e5a00d;
        --gold-bright: #ffc84f;
        --ink: #080b10;
        --panel: #111722;
        --muted: #9aa5b5;
        --lyrics-font-size: 20px;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      * { box-sizing: border-box; }
      html, body {
        width: 100%; height: 100%; margin: 0; overflow: hidden;
        background: #080b10; color: #f9f5ec;
      }
      button { font: inherit; touch-action: manipulation; }
      button:focus-visible { outline: 2px solid #9be7c7; outline-offset: 2px; }
      [hidden] { display: none !important; }

      .plc-pip-shell {
        display: grid; grid-template-rows: auto minmax(0, 1fr);
        width: 100%; height: 100%; overflow: hidden;
        background:
          radial-gradient(circle at 50% -18%, rgba(229,160,13,.16), transparent 35%),
          linear-gradient(180deg, #0e131c 0%, #080b10 100%);
        border: 0;
      }
      .plc-controller {
        position: relative; z-index: 2; isolation: isolate; display: grid;
        grid-template-columns: minmax(0,1fr) 48px; grid-template-rows: auto auto auto;
        column-gap: 4px; row-gap: 7px;
        padding: 0 8px 8px; overflow: hidden; border-bottom: 1px solid rgba(255,255,255,.08);
        background: linear-gradient(180deg, rgba(20,27,39,.98), rgba(13,18,27,.98));
        box-shadow: 0 12px 30px rgba(0,0,0,.28);
      }
      .plc-controller > :not(.plc-artwork, .plc-corner-leaf) { position: relative; z-index: 1; }
      .plc-artwork {
        position: absolute; inset: 0; z-index: 0; overflow: hidden; border-radius: inherit;
        background: #111722; pointer-events: none;
      }
      .plc-artwork-image {
        width: 78%; height: 100%; object-fit: cover; object-position: left center;
        opacity: .32; filter: saturate(.82) contrast(1.08); transform: scale(1.04);
      }
      .plc-artwork::after {
        position: absolute; inset: 0; content: "";
        background:
          linear-gradient(90deg, rgba(17,23,34,.02) 0%, rgba(17,23,34,.42) 38%, rgba(17,23,34,.98) 82%),
          linear-gradient(180deg, rgba(17,23,34,.36) 0%, rgba(17,23,34,.16) 42%, rgba(13,18,27,.94) 100%);
      }
      .plc-corner-leaf {
        position: absolute; top: 0; left: 0; z-index: 8; display: block;
        width: 44px; height: 44px; padding: 0; overflow: visible;
        border: 0; background: transparent; color: #fff; cursor: pointer;
      }
      .plc-corner-leaf__surface {
        position: absolute; top: 0; left: 0; display: grid; width: 22px; height: 22px;
        grid-template-columns: auto 0; align-items: center; justify-content: center; gap: 0;
        padding: 0 3px 0 6px; overflow: hidden; border-radius: 0 0 10px 0;
        background: rgba(25,32,43,.92); box-shadow: 2px 2px 10px rgba(0,0,0,.24);
        white-space: nowrap; transition: width 150ms cubic-bezier(.2,.8,.2,1), height 150ms cubic-bezier(.2,.8,.2,1), background-color 150ms ease;
      }
      .plc-corner-leaf__icon {
        grid-column: 1; grid-row: 1; display: grid; min-width: 0; place-items: center;
        font-size: 13px; font-weight: 650; line-height: 1; transition: font-size 150ms ease;
      }
      .plc-corner-leaf__label {
        grid-column: 2; grid-row: 1; min-width: 0; max-width: 0; overflow: hidden;
        font-size: 9px; font-weight: 900; line-height: 1; opacity: 0; transform: translateX(3px);
        transition: max-width 150ms ease, opacity 100ms ease, transform 150ms ease;
      }
      .plc-corner-leaf:hover .plc-corner-leaf__surface,
      .plc-corner-leaf:focus-visible .plc-corner-leaf__surface {
        width: 64px; height: 30px; grid-template-columns: auto minmax(0,1fr); justify-content: stretch; gap: 4px;
        background: rgba(48,31,30,.97);
      }
      .plc-corner-leaf:hover .plc-corner-leaf__label,
      .plc-corner-leaf:focus-visible .plc-corner-leaf__label {
        max-width: 100%; opacity: 1; transform: none;
      }
      .plc-corner-leaf:hover .plc-corner-leaf__icon,
      .plc-corner-leaf:focus-visible .plc-corner-leaf__icon { font-size: 15px; }
      .plc-corner-leaf:focus-visible { outline: none; }
      .plc-corner-leaf:focus-visible .plc-corner-leaf__surface {
        outline: 2px solid #9be7c7; outline-offset: -1px;
      }

      .plc-primary {
        grid-column: 1; grid-row: 1; display: grid; min-width: 0; min-height: 116px; align-items: stretch;
      }
      .plc-playback-stack {
        display: grid; min-width: 0; gap: 9px; align-content: center; padding: 3px 0 0;
      }
      .plc-bottom-dock {
        grid-column: 1; grid-row: 3; display: grid;
        grid-template-columns: 100px 38px;
        gap: 4px; align-items: stretch; justify-content: start; overflow: hidden;
        transition: grid-template-columns 190ms cubic-bezier(.2,.8,.2,1);
      }
      .plc-bottom-dock[data-rating-open="true"] {
        grid-template-columns: 100px 148px;
      }
      .plc-tool {
        display: grid; min-width: 0; height: 44px; place-items: center;
        padding: 0 6px; border: 1px solid rgba(255,255,255,.12); border-radius: 10px;
        background: rgba(255,255,255,.045); color: #cbd2dd; cursor: pointer;
        font-size: 11px; font-weight: 850; letter-spacing: .01em;
      }
      .plc-tool:hover { background: rgba(255,255,255,.09); color: #fff; }
      .plc-tool[aria-pressed="true"] {
        border-color: rgba(255,200,79,.7); background: rgba(229,160,13,.2); color: var(--gold-bright);
      }
      .plc-tool:disabled { opacity: .36; cursor: default; }

      .plc-lyrics-control {
        display: grid; width: 100px; max-width: 100%; grid-template-columns: 28px minmax(0,1fr) 28px; min-width: 0; height: 44px;
        overflow: hidden; border: 1px solid rgba(255,255,255,.12); border-radius: 10px;
        background: rgba(255,255,255,.045);
      }
      .plc-lyrics-control[data-lyrics-hidden="true"] { grid-template-columns: minmax(0,1fr); }
      .plc-lyrics-control .plc-tool {
        height: 42px; padding: 0 3px; border: 0; border-radius: 0; background: transparent;
      }
      .plc-lyrics-control .plc-tool + .plc-tool { border-left: 1px solid rgba(255,255,255,.1); }
      .plc-lyrics-control .plc-tool:hover { background: rgba(255,255,255,.09); }
      .plc-lyrics-control .plc-lyrics-toggle { padding-inline: 4px; }
      .plc-lyrics-control[data-lyrics-hidden="true"] .plc-lyrics-toggle { border-left: 0; }

      .plc-rating-panel {
        position: relative; width: 100%; max-width: 148px; min-width: 0; height: 44px; overflow: hidden;
        border: 1px solid rgba(255,255,255,.12); border-radius: 10px;
        background: rgba(255,255,255,.045);
        transition: border-color 160ms ease, background-color 160ms ease;
      }
      .plc-rating-panel[data-open="true"] {
        border-color: rgba(255,200,79,.48); background: rgba(229,160,13,.075);
      }
      .plc-rating-panel:has(.plc-rating-hit:focus-visible) {
        box-shadow: inset 0 0 0 2px #9be7c7;
      }
      .plc-rating-trigger {
        position: absolute; inset: 0; z-index: 2; display: grid; width: 100%; height: 100%; place-items: center;
        padding: 0; border: 0; background: transparent; color: #b7c0cd; cursor: pointer;
        line-height: 1; opacity: 1; transform: scale(1);
        transition: opacity 100ms ease, transform 170ms cubic-bezier(.2,.8,.2,1), background-color 120ms ease;
      }
      .plc-rating-trigger:hover { background: rgba(255,255,255,.06); color: #fff; }
      .plc-rating-trigger:disabled { cursor: default; opacity: .35; }
      .plc-rating-compact-star {
        grid-area: 1 / 1; color: currentColor; font-size: 20px; line-height: 1;
        transition: opacity 140ms ease, transform 170ms cubic-bezier(.2,.8,.2,1);
      }
      .plc-rating-compact-value {
        grid-area: 1 / 1; color: var(--gold-bright); font-size: 13px; font-weight: 900;
        font-variant-numeric: tabular-nums; letter-spacing: -.04em; opacity: 0;
      }
      .plc-rating-trigger[data-rated="true"] .plc-rating-compact-star {
        color: #8b7040; font-size: 31px; opacity: .24; transform: rotate(-8deg) scale(1.08);
      }
      .plc-rating-trigger[data-rated="true"] .plc-rating-compact-value { opacity: 1; }
      .plc-rating-panel[data-open="true"] .plc-rating-trigger {
        pointer-events: none; opacity: 0; transform: scale(.68);
      }
      .plc-rating-picker {
        position: absolute; inset: 0; z-index: 1; display: grid; min-width: 0; place-items: center;
        opacity: 0; pointer-events: none; transform: translateX(-8px) scaleX(.72); transform-origin: left center;
        transition: opacity 120ms ease 30ms, transform 190ms cubic-bezier(.2,.8,.2,1);
      }
      .plc-rating-panel[data-open="true"] .plc-rating-picker {
        opacity: 1; pointer-events: auto; transform: none;
      }
      .plc-rating-visuals {
        display: grid; width: 100%; height: 100%; grid-template-columns: repeat(5,minmax(0,1fr));
        align-items: center; padding: 0 5px; pointer-events: none;
      }
      .plc-rating-star-visual {
        position: relative; display: block; width: 1em; height: 1em; min-width: 0; justify-self: center;
        color: #626d7d; font-size: clamp(19px,7vw,24px); line-height: 1;
      }
      .plc-rating-star-outline, .plc-rating-star-fill {
        position: absolute; top: 0; left: 0; display: block; width: 100%; height: 100%;
      }
      .plc-rating-star-fill {
        width: var(--rating-fill, 0%); overflow: hidden;
        color: var(--gold-bright); white-space: nowrap;
      }
      .plc-rating-hits {
        position: absolute; inset: 0; display: grid; grid-template-columns: repeat(10,minmax(0,1fr));
      }
      .plc-rating-hit {
        min-width: 0; height: 100%; padding: 0; border: 0; background: transparent; cursor: pointer;
      }
      .plc-rating-hit:hover, .plc-rating-hit:focus-visible { background: rgba(255,255,255,.055); }
      .plc-rating-hit:focus-visible { outline: 0; }

      .plc-identity { min-width: 0; padding-inline: 0; text-align: center; }
      .plc-kicker {
        margin-bottom: 3px; color: var(--gold-bright); font-size: 8px; font-weight: 900;
        letter-spacing: .18em; line-height: 1; text-transform: uppercase;
      }
      .plc-track-title, .plc-track-meta {
        min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .plc-track-title { font-size: 17px; font-weight: 850; line-height: 1.2; letter-spacing: -.015em; }
      .plc-track-meta { margin-top: 2px; color: #aeb8c6; font-size: 11.5px; font-weight: 650; line-height: 1.2; }

      .plc-transport { display: grid; grid-template-columns: repeat(3, 48px); gap: 13px; justify-content: center; align-items: center; }
      .plc-transport-button {
        display: grid; width: 48px; height: 48px; place-items: center; justify-self: center; padding: 0;
        border: 1px solid rgba(255,255,255,.15); border-radius: 50%;
        background: rgba(255,255,255,.055); color: #f9f5ec; cursor: pointer;
      }
      .plc-transport-button[data-action="playPause"] {
        width: 52px; height: 52px; margin: -2px;
        border-color: rgba(255,213,115,.78); background: rgba(229,160,13,.09); color: var(--gold-bright);
        box-shadow: 0 7px 24px rgba(229,160,13,.14), inset 0 0 0 1px rgba(229,160,13,.04);
      }
      .plc-transport-button:hover { transform: translateY(-1px); background: rgba(255,255,255,.11); }
      .plc-transport-button[data-action="playPause"]:hover { background: rgba(229,160,13,.2); }
      .plc-transport-button:disabled { opacity: .35; cursor: default; transform: none; }
      .plc-icon { position: relative; display: block; width: 18px; height: 18px; }
      .plc-transport-button[data-action="previous"] .plc-icon::before,
      .plc-transport-button[data-action="next"] .plc-icon::before,
      .plc-transport-button[data-action="playPause"][data-state="paused"] .plc-icon::before {
        position: absolute; top: 2px; width: 0; height: 0; content: "";
      }
      .plc-transport-button[data-action="previous"] .plc-icon::before {
        left: 5px; border-top: 7px solid transparent; border-right: 10px solid currentColor; border-bottom: 7px solid transparent;
      }
      .plc-transport-button[data-action="next"] .plc-icon::before {
        left: 3px; border-top: 7px solid transparent; border-bottom: 7px solid transparent; border-left: 10px solid currentColor;
      }
      .plc-transport-button[data-action="previous"] .plc-icon::after,
      .plc-transport-button[data-action="next"] .plc-icon::after,
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::before,
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::after {
        position: absolute; content: ""; background: currentColor;
      }
      .plc-transport-button[data-action="previous"] .plc-icon::after { top: 2px; left: 1px; width: 3px; height: 14px; }
      .plc-transport-button[data-action="next"] .plc-icon::after { top: 2px; right: 1px; width: 3px; height: 14px; }
      .plc-transport-button[data-action="playPause"][data-state="paused"] .plc-icon::before {
        left: 6px; border-top: 8px solid transparent; border-bottom: 8px solid transparent; border-left: 12px solid currentColor;
      }
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::before,
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::after {
        top: 2px; width: 4px; height: 15px; border-radius: 1px;
      }
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::before { left: 4px; }
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::after { right: 4px; }

      .plc-timeline {
        grid-column: 1; grid-row: 2; display: grid;
        grid-template-columns: 34px minmax(0,1fr) 34px; gap: 7px; align-items: center;
      }
      .plc-time { color: #7f8a99; font-size: 9px; font-variant-numeric: tabular-nums; font-weight: 800; }
      .plc-time:last-child { text-align: right; }
      .plc-progress {
        position: relative; width: 100%; height: 20px; padding: 0; border: 0; background: transparent; cursor: pointer;
      }
      .plc-progress::before {
        position: absolute; top: 8px; right: 0; left: 0; height: 4px; border-radius: 99px;
        background: rgba(149,160,178,.25); content: "";
      }
      .plc-progress-fill {
        position: absolute; top: 8px; left: 0; width: 0; height: 4px; border-radius: 99px;
        background: linear-gradient(90deg, #d58d00, var(--gold-bright)); transition: width 280ms linear;
      }
      .plc-progress-fill::after {
        position: absolute; top: 50%; right: -5px; width: 10px; height: 10px; transform: translateY(-50%);
        border-radius: 50%; background: var(--gold-bright); box-shadow: 0 0 0 3px rgba(229,160,13,.15); content: "";
      }

      .plc-volume {
        grid-column: 2; grid-row: 1 / -1;
        display: grid; grid-template-rows: 11px minmax(58px,1fr) 32px; gap: 6px; place-items: center;
        min-width: 0; padding: 3px 0; border-left: 1px solid rgba(255,255,255,.07);
      }
      .plc-volume-button {
        position: relative; display: grid; width: 32px; height: 32px; place-items: center; padding: 0;
        border: 1px solid rgba(255,255,255,.12); border-radius: 50%;
        background: rgba(255,255,255,.045); color: #d8dee8; cursor: pointer;
      }
      .plc-volume-icon { display: block; width: 22px; height: 22px; overflow: visible; }
      .plc-volume-waves { transition: opacity 120ms ease; }
      .plc-volume-button::after { display: none; content: ""; }
      .plc-volume-button[data-muted="true"]::after {
        position: absolute; top: 7px; left: 16px; display: block; width: 2px; height: 18px;
        border-radius: 2px; background: #ef6b6b; transform: rotate(42deg);
      }
      .plc-volume-button[data-muted="true"] .plc-volume-waves { opacity: 0; }
      .plc-volume-track {
        position: relative; display: grid; width: 40px; height: 100%; min-height: 58px; place-items: center;
      }
      .plc-volume-range {
        position: absolute; width: 58px; height: 40px; margin: 0; transform: rotate(-90deg);
        appearance: none; -webkit-appearance: none; background: transparent; cursor: pointer;
      }
      .plc-volume-range::-webkit-slider-runnable-track {
        height: 4px; border-radius: 99px;
        background: linear-gradient(90deg, var(--gold-bright) 0 var(--volume-percent, 0%), rgba(149,160,178,.25) var(--volume-percent, 0%) 100%);
      }
      .plc-volume-range::-webkit-slider-thumb {
        width: 16px; height: 16px; margin-top: -6px; appearance: none; -webkit-appearance: none;
        border: 2px solid #151b24; border-radius: 50%; background: var(--gold-bright);
        box-shadow: 0 0 0 3px rgba(229,160,13,.15);
      }
      .plc-volume-range::-moz-range-track {
        height: 4px; border-radius: 99px; background: rgba(149,160,178,.25);
      }
      .plc-volume-range::-moz-range-progress {
        height: 4px; border-radius: 99px; background: var(--gold-bright);
      }
      .plc-volume-range::-moz-range-thumb {
        width: 14px; height: 14px; border: 2px solid #151b24; border-radius: 50%; background: var(--gold-bright);
      }
      .plc-volume-range:disabled, .plc-volume-button:disabled { cursor: default; opacity: .35; }
      .plc-volume-value {
        max-width: 46px; overflow: hidden; color: #9ca7b6; font-size: 8px; font-weight: 850;
        font-variant-numeric: tabular-nums; line-height: 1; text-align: center; white-space: nowrap;
      }

      .plc-status {
        position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0;
        overflow: hidden; border: 0; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap;
      }
      .plc-lyrics-viewport {
        min-height: 0; width: 100%; overflow-x: hidden; overflow-y: auto;
        padding: 24px 22px 42px; scrollbar-width: thin; scrollbar-color: var(--gold) #151b24;
        scroll-padding-block: 40%;
      }
      .plc-lines { display: flex; min-height: 100%; flex-direction: column; gap: .65em; justify-content: flex-start; }
      .plc-line {
        position: relative; margin: 0; padding-left: .72em; border-left: 3px solid transparent;
        overflow-wrap: anywhere; color: #8793a5;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: var(--lyrics-font-size); font-weight: 670; line-height: 1.38; opacity: .8;
        transition: color 380ms ease, opacity 380ms ease, transform 380ms ease, border-color 380ms ease;
      }
      .plc-line.is-active {
        border-color: var(--gold); color: #fffaf0; font-weight: 820; opacity: 1; transform: translateX(2px);
        text-shadow: 0 1px 18px rgba(255,223,148,.08);
      }
      .plc-line.is-seekable {
        padding-right: .55em; border-radius: 9px; cursor: pointer; touch-action: manipulation;
      }
      .plc-line.is-seekable:hover {
        background: rgba(255,255,255,.055); color: #f4f6fa; opacity: 1;
      }
      .plc-line.is-seekable:focus-visible {
        outline: 2px solid var(--gold-bright); outline-offset: 3px;
      }
      .plc-line.is-empty { min-height: .8em; opacity: 0; }
      body[data-mode="plain"] .plc-line { color: #d9dfe8; opacity: .94; }
      .plc-empty { margin: auto 0; color: #b7c0cd; font-size: var(--lyrics-font-size); font-weight: 720; line-height: 1.45; }

      body[data-lyrics-hidden="true"] .plc-pip-shell { grid-template-rows: minmax(0,1fr) 0; }
      body[data-lyrics-hidden="true"] .plc-controller {
        align-self: stretch; grid-template-rows: minmax(0,1fr) auto auto;
        width: 100%; height: 100%; margin: 0; border: 0; border-radius: 0; box-shadow: none;
      }
      body[data-lyrics-hidden="true"] .plc-primary { min-height: 0; height: 100%; }
      body[data-lyrics-hidden="true"] .plc-artwork-image {
        width: 100%; height: 100%; object-fit: cover; opacity: .44; transform: scale(1.02);
      }

      @media (min-height: 460px) {
        body[data-lyrics-hidden="true"] .plc-transport {
          grid-template-columns: repeat(3, clamp(48px, 10vh, 64px));
          gap: clamp(13px, 4vw, 20px);
        }
        body[data-lyrics-hidden="true"] .plc-transport-button {
          width: clamp(48px, 10vh, 64px); height: clamp(48px, 10vh, 64px);
        }
        body[data-lyrics-hidden="true"] .plc-transport-button[data-action="playPause"] {
          width: clamp(52px, 11vh, 70px); height: clamp(52px, 11vh, 70px);
        }
        body[data-lyrics-hidden="true"] .plc-track-title { font-size: clamp(17px, 3.5vh, 22px); }
      }

      @media (prefers-reduced-motion: reduce) {
        .plc-line, .plc-progress-fill, .plc-transport-button,
        .plc-corner-leaf__surface, .plc-corner-leaf__icon, .plc-corner-leaf__label,
        .plc-bottom-dock, .plc-rating-panel, .plc-rating-trigger, .plc-rating-picker { transition: none; }
      }
      @media (max-height: 430px) {
        .plc-controller { gap: 5px; }
        .plc-primary { min-height: 110px; }
        .plc-playback-stack { gap: 6px; padding-top: 6px; }
        .plc-track-title { font-size: 15px; }
        .plc-transport-button { width: 44px; height: 44px; }
        .plc-transport-button[data-action="playPause"] { width: 48px; height: 48px; }
      }
      @media (max-width: 319px) {
        .plc-bottom-dock[data-rating-open="true"] { grid-template-columns: minmax(0,1fr); }
        .plc-bottom-dock[data-rating-open="true"] .plc-lyrics-control { grid-column: 1 / -1; }
        .plc-bottom-dock[data-rating-open="true"] .plc-rating-panel { grid-column: 1 / -1; grid-row: 2; }
      }
      @media (max-width: 255px) {
        .plc-bottom-dock { grid-template-columns: 100px 38px; gap: 3px; }
        .plc-tool { height: 42px; padding: 0 4px; }
        .plc-lyrics-control { height: 42px; }
        .plc-lyrics-control .plc-tool { height: 40px; }
        .plc-rating-panel { height: 42px; }
        .plc-controller { padding-inline: 6px; }
        .plc-lyrics-viewport { padding-inline: 16px; }
      }
    `;

    const shell = pipDocument.createElement('main');
    shell.className = 'plc-pip-shell';

    const controller = pipDocument.createElement('header');
    controller.className = 'plc-controller';
    controller.setAttribute('aria-label', 'Plex media controller');

    const artwork = pipDocument.createElement('div');
    artwork.className = 'plc-artwork';
    artwork.setAttribute('aria-hidden', 'true');
    const artworkImage = pipDocument.createElement('img');
    artworkImage.className = 'plc-artwork-image';
    artworkImage.alt = '';
    artworkImage.hidden = true;
    artworkImage.addEventListener('error', () => {
      artworkImage.dataset.failedSrc = artworkImage.dataset.src || '';
      artworkImage.hidden = true;
    });
    artwork.appendChild(artworkImage);

    const closeButton = pipDocument.createElement('button');
    closeButton.className = 'plc-corner-leaf';
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Close Lyrics PiP');
    closeButton.title = 'Close Lyrics PiP';
    closeButton.addEventListener('click', closePip);
    const closeSurface = pipDocument.createElement('span');
    closeSurface.className = 'plc-corner-leaf__surface';
    closeSurface.setAttribute('aria-hidden', 'true');
    const closeIcon = pipDocument.createElement('span');
    closeIcon.className = 'plc-corner-leaf__icon';
    closeIcon.textContent = '×';
    const closeLabel = pipDocument.createElement('span');
    closeLabel.className = 'plc-corner-leaf__label';
    closeLabel.textContent = 'Close';
    closeSurface.append(closeIcon, closeLabel);
    closeButton.appendChild(closeSurface);

    const lyricsButton = createToolButton(pipDocument, 'toggleLyrics', 'Hide', 'Hide lyrics and pin the controller open');
    const fontDownButton = createToolButton(pipDocument, 'fontDown', 'A−', 'Decrease lyric text size');
    const fontUpButton = createToolButton(pipDocument, 'fontUp', 'A+', 'Increase lyric text size');
    lyricsButton.classList.add('plc-lyrics-toggle');
    lyricsButton.addEventListener('click', toggleLyricsVisibility);
    fontDownButton.addEventListener('click', () => changeFontSize(-1));
    fontUpButton.addEventListener('click', () => changeFontSize(1));
    const lyricsControl = pipDocument.createElement('div');
    lyricsControl.className = 'plc-lyrics-control';
    lyricsControl.setAttribute('aria-label', 'Lyrics display controls');
    lyricsControl.append(fontDownButton, lyricsButton, fontUpButton);

    const ratingPanel = pipDocument.createElement('div');
    ratingPanel.className = 'plc-rating-panel';
    ratingPanel.dataset.open = 'false';
    const ratingTrigger = pipDocument.createElement('button');
    ratingTrigger.className = 'plc-rating-trigger';
    ratingTrigger.type = 'button';
    ratingTrigger.setAttribute('aria-expanded', 'false');
    ratingTrigger.setAttribute('aria-label', 'Rate this track');
    ratingTrigger.title = 'Rate this track';
    const ratingCompactStar = pipDocument.createElement('span');
    ratingCompactStar.className = 'plc-rating-compact-star';
    ratingCompactStar.setAttribute('aria-hidden', 'true');
    ratingCompactStar.textContent = '☆';
    const ratingCompactValue = pipDocument.createElement('span');
    ratingCompactValue.className = 'plc-rating-compact-value';
    ratingCompactValue.setAttribute('aria-hidden', 'true');
    ratingTrigger.append(ratingCompactStar, ratingCompactValue);

    const ratingPicker = pipDocument.createElement('div');
    ratingPicker.className = 'plc-rating-picker';
    ratingPicker.setAttribute('aria-label', 'Star rating');
    ratingPicker.setAttribute('aria-hidden', 'true');
    const ratingVisuals = pipDocument.createElement('div');
    ratingVisuals.className = 'plc-rating-visuals';
    ratingVisuals.setAttribute('aria-hidden', 'true');
    for (let star = 1; star <= 5; star += 1) {
      const visual = pipDocument.createElement('span');
      visual.className = 'plc-rating-star-visual';
      const outline = pipDocument.createElement('span');
      outline.className = 'plc-rating-star-outline';
      outline.textContent = '☆';
      const fill = pipDocument.createElement('span');
      fill.className = 'plc-rating-star-fill';
      fill.textContent = '★';
      visual.append(outline, fill);
      ratingVisuals.appendChild(visual);
    }
    const ratingHits = pipDocument.createElement('div');
    ratingHits.className = 'plc-rating-hits';
    for (let halfStep = 1; halfStep <= 10; halfStep += 1) {
      const rating = halfStep / 2;
      const hitButton = pipDocument.createElement('button');
      hitButton.className = 'plc-rating-hit';
      hitButton.type = 'button';
      hitButton.tabIndex = -1;
      hitButton.dataset.rating = String(rating);
      hitButton.setAttribute('aria-label', `Rate ${rating} ${rating === 1 ? 'star' : 'stars'}`);
      hitButton.addEventListener('pointerenter', () => previewPipRating(pipDocument, rating));
      hitButton.addEventListener('focus', () => previewPipRating(pipDocument, rating));
      hitButton.addEventListener('click', async () => {
        if (ratingPanel.dataset.pending === 'true') {
          return;
        }
        ratingPanel.dataset.pending = 'true';
        const saved = await setPlexRating(rating);
        delete ratingPanel.dataset.pending;
        if (!saved) {
          setRatingPickerOpen(pipDocument, false, { focusTrigger: true });
          showToast('Rating unavailable', 'Plex did not expose its player rating control for this track.');
          return;
        }
        setRatingPickerOpen(pipDocument, false, { focusTrigger: true });
        scheduleUpdate(180);
      });
      ratingHits.appendChild(hitButton);
    }
    ratingPicker.addEventListener('pointerleave', () => {
      clearPipRatingPreview(pipDocument);
      updatePipRating(pipDocument);
    });
    ratingPicker.append(ratingVisuals, ratingHits);
    ratingTrigger.addEventListener('click', () => {
      const willOpen = ratingPanel.dataset.open !== 'true';
      setRatingPickerOpen(pipDocument, willOpen, { focusPicker: willOpen });
    });
    ratingPanel.append(ratingTrigger, ratingPicker);
    pipDocument.addEventListener('pointerdown', (event) => {
      if (ratingPanel.dataset.open === 'true' && !ratingPanel.contains(event.target)) {
        setRatingPickerOpen(pipDocument, false);
      }
    });
    pipDocument.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && ratingPanel.dataset.open === 'true') {
        event.preventDefault();
        setRatingPickerOpen(pipDocument, false, { focusTrigger: true });
      }
    });

    const identity = pipDocument.createElement('div');
    identity.className = 'plc-identity';
    const kicker = pipDocument.createElement('div');
    kicker.className = 'plc-kicker';
    kicker.textContent = 'Now playing';
    const title = pipDocument.createElement('div');
    title.className = 'plc-track-title';
    title.textContent = 'Plex Music';
    const meta = pipDocument.createElement('div');
    meta.className = 'plc-track-meta';
    identity.append(kicker, title, meta);

    const transport = pipDocument.createElement('div');
    transport.className = 'plc-transport';
    transport.setAttribute('aria-label', 'Playback controls');
    [
      ['previous', 'Previous track'],
      ['playPause', 'Play or pause'],
      ['next', 'Next track'],
    ].forEach(([action, label]) => {
      const button = pipDocument.createElement('button');
      button.className = 'plc-transport-button';
      button.type = 'button';
      button.dataset.action = action;
      button.setAttribute('aria-label', label);
      button.title = label;
      button.addEventListener('click', () => clickPlayerControl(action));
      const icon = pipDocument.createElement('span');
      icon.className = 'plc-icon';
      icon.setAttribute('aria-hidden', 'true');
      button.appendChild(icon);
      transport.appendChild(button);
    });

    const timeline = pipDocument.createElement('div');
    timeline.className = 'plc-timeline';
    const elapsed = pipDocument.createElement('div');
    elapsed.className = 'plc-time plc-time-elapsed';
    elapsed.textContent = '0:00';
    const progress = pipDocument.createElement('button');
    progress.className = 'plc-progress';
    progress.type = 'button';
    progress.setAttribute('role', 'slider');
    progress.setAttribute('aria-label', 'Seek track');
    progress.setAttribute('aria-valuemin', '0');
    progress.setAttribute('aria-valuemax', '100');
    progress.addEventListener('click', seekPlaybackFromEvent);
    progress.addEventListener('keydown', seekPlaybackFromKeyboard);
    const progressFill = pipDocument.createElement('span');
    progressFill.className = 'plc-progress-fill';
    progress.appendChild(progressFill);
    const duration = pipDocument.createElement('div');
    duration.className = 'plc-time plc-time-duration';
    duration.textContent = '0:00';
    timeline.append(elapsed, progress, duration);

    const volume = pipDocument.createElement('div');
    volume.className = 'plc-volume';
    volume.setAttribute('aria-label', 'Volume controls');
    const volumeButton = pipDocument.createElement('button');
    volumeButton.className = 'plc-volume-button';
    volumeButton.type = 'button';
    volumeButton.setAttribute('aria-label', 'Mute');
    volumeButton.title = 'Mute';
    volumeButton.addEventListener('click', togglePlexMute);
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const volumeIcon = pipDocument.createElementNS(svgNamespace, 'svg');
    volumeIcon.classList.add('plc-volume-icon');
    volumeIcon.setAttribute('viewBox', '0 0 24 24');
    volumeIcon.setAttribute('aria-hidden', 'true');
    const speakerPath = pipDocument.createElementNS(svgNamespace, 'path');
    speakerPath.setAttribute('d', 'M3.5 9.25v5.5h4L12.5 19V5l-5 4.25h-4Z');
    speakerPath.setAttribute('fill', 'currentColor');
    const volumeWaves = pipDocument.createElementNS(svgNamespace, 'g');
    volumeWaves.classList.add('plc-volume-waves');
    volumeWaves.setAttribute('fill', 'none');
    volumeWaves.setAttribute('stroke', 'currentColor');
    volumeWaves.setAttribute('stroke-linecap', 'round');
    volumeWaves.setAttribute('stroke-width', '1.75');
    const innerWave = pipDocument.createElementNS(svgNamespace, 'path');
    innerWave.setAttribute('d', 'M15.25 8.8c1.25 1.45 1.25 4.95 0 6.4');
    const outerWave = pipDocument.createElementNS(svgNamespace, 'path');
    outerWave.setAttribute('d', 'M18 6.4c2.7 3.05 2.7 8.15 0 11.2');
    volumeWaves.append(innerWave, outerWave);
    volumeIcon.append(speakerPath, volumeWaves);
    volumeButton.appendChild(volumeIcon);
    const volumeRange = pipDocument.createElement('input');
    volumeRange.className = 'plc-volume-range';
    volumeRange.type = 'range';
    volumeRange.min = '0';
    volumeRange.max = '100';
    volumeRange.step = '1';
    volumeRange.value = '0';
    volumeRange.setAttribute('aria-label', 'Playback volume');
    volumeRange.addEventListener('input', () => setPlexVolume(volumeRange.value));
    const volumeTrack = pipDocument.createElement('div');
    volumeTrack.className = 'plc-volume-track';
    volumeTrack.appendChild(volumeRange);
    const volumeValue = pipDocument.createElement('div');
    volumeValue.className = 'plc-volume-value';
    volumeValue.textContent = '0%';
    volume.append(volumeValue, volumeTrack, volumeButton);

    const playbackStack = pipDocument.createElement('div');
    playbackStack.className = 'plc-playback-stack';
    playbackStack.append(identity, transport);
    const primary = pipDocument.createElement('div');
    primary.className = 'plc-primary';
    primary.appendChild(playbackStack);

    const bottomDock = pipDocument.createElement('div');
    bottomDock.className = 'plc-bottom-dock';
    bottomDock.dataset.ratingOpen = 'false';
    bottomDock.append(lyricsControl, ratingPanel);

    const status = pipDocument.createElement('div');
    status.className = 'plc-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.textContent = 'Waiting for Plex lyrics';

    const viewport = pipDocument.createElement('section');
    viewport.className = 'plc-lyrics-viewport';
    viewport.setAttribute('aria-label', 'Lyrics from Plex');
    const lines = pipDocument.createElement('div');
    lines.className = 'plc-lines';
    viewport.appendChild(lines);

    controller.append(artwork, closeButton, primary, timeline, bottomDock, volume, status);
    shell.append(controller, viewport);
    pipDocument.head.replaceChildren(style);
    pipDocument.body.replaceChildren(shell);
    applyPresentationState(pipDocument, { force: true });
  }

  function changeFontSize(direction) {
    preferences = {
      ...preferences,
      fontSize: core.adjustFontSize(preferences.fontSize, direction),
    };
    savePreferences();
    applyPresentationState(getPipDocument(), { force: true });
  }

  function toggleLyricsVisibility() {
    const currentlyHidden = core.shouldHideLyrics(preferences.lyricsMode);
    if (!currentlyHidden) {
      savePipSize(pipWindow, { force: true });
    }
    preferences = {
      ...preferences,
      lyricsMode: currentlyHidden ? 'open' : 'hidden',
    };
    savePreferences();
    const pipDocument = getPipDocument();
    setRatingPickerOpen(pipDocument, false);
    applyPresentationState(pipDocument, { force: true });
    resizePipForLyrics(!currentlyHidden);
  }

  function applyPresentationState(pipDocument, options = {}) {
    if (!pipDocument || !pipDocument.body) {
      return;
    }
    const lyricsHidden = core.shouldHideLyrics(preferences.lyricsMode);
    pipDocument.documentElement.style.setProperty('--lyrics-font-size', `${preferences.fontSize}px`);
    pipDocument.body.dataset.lyricsHidden = lyricsHidden ? 'true' : 'false';

    const viewport = pipDocument.querySelector('.plc-lyrics-viewport');
    if (viewport) {
      viewport.hidden = lyricsHidden;
      viewport.setAttribute('aria-hidden', lyricsHidden ? 'true' : 'false');
    }

    const lyricsButton = pipDocument.querySelector('.plc-tool[data-action="toggleLyrics"]');
    const lyricsControl = pipDocument.querySelector('.plc-lyrics-control');
    if (lyricsButton) {
      lyricsButton.textContent = lyricsHidden ? 'Show Lyrics' : 'Hide';
      lyricsButton.setAttribute('aria-pressed', preferences.lyricsMode === 'hidden' ? 'true' : 'false');
      lyricsButton.setAttribute('aria-label', lyricsHidden ? 'Show lyrics in PiP' : 'Hide lyrics and pin the controller open');
      lyricsButton.title = lyricsButton.getAttribute('aria-label');
    }
    if (lyricsControl) {
      lyricsControl.dataset.lyricsHidden = lyricsHidden ? 'true' : 'false';
    }

    const fontDownButton = pipDocument.querySelector('.plc-tool[data-action="fontDown"]');
    const fontUpButton = pipDocument.querySelector('.plc-tool[data-action="fontUp"]');
    if (fontDownButton) {
      fontDownButton.hidden = lyricsHidden;
      fontDownButton.disabled = preferences.fontSize <= core.FONT_SIZE_MIN;
    }
    if (fontUpButton) {
      fontUpButton.hidden = lyricsHidden;
      fontUpButton.disabled = preferences.fontSize >= core.FONT_SIZE_MAX;
    }

    if (!lyricsHidden && (options.force || lastPresentationHidden === true)) {
      pipWindow.requestAnimationFrame(scrollActiveLine);
    }
    pipWindow.requestAnimationFrame(() => syncVolumeRangeLength(pipDocument));
    lastPresentationHidden = lyricsHidden;
  }

  function syncVolumeRangeLength(pipDocument = getPipDocument()) {
    if (!pipDocument) {
      return;
    }
    const track = pipDocument.querySelector('.plc-volume-track');
    const range = pipDocument.querySelector('.plc-volume-range');
    if (!track || !range) {
      return;
    }
    range.style.width = `${Math.max(58, Math.round(track.getBoundingClientRect().height))}px`;
  }

  function formatRatingValue(rating) {
    return Number(rating).toFixed(Number(rating) % 1 ? 1 : 0);
  }

  function renderPipRatingStars(pipDocument, ratingValue) {
    if (!pipDocument) {
      return;
    }
    const rating = clamp(Number(ratingValue) || 0, 0, 5);
    Array.from(pipDocument.querySelectorAll('.plc-rating-star-visual')).forEach((visual, index) => {
      const fill = clamp((rating - index) * 100, 0, 100);
      visual.style.setProperty('--rating-fill', `${fill}%`);
    });
  }

  function previewPipRating(pipDocument, ratingValue) {
    const panel = pipDocument?.querySelector('.plc-rating-panel');
    if (!panel || panel.dataset.open !== 'true') {
      return;
    }
    panel.dataset.previewRating = String(ratingValue);
    renderPipRatingStars(pipDocument, ratingValue);
  }

  function clearPipRatingPreview(pipDocument) {
    const panel = pipDocument?.querySelector('.plc-rating-panel');
    if (panel) {
      delete panel.dataset.previewRating;
    }
  }

  function setRatingPickerOpen(pipDocument, open, options = {}) {
    if (!pipDocument) {
      return;
    }
    const dock = pipDocument.querySelector('.plc-bottom-dock');
    const panel = pipDocument.querySelector('.plc-rating-panel');
    const trigger = pipDocument.querySelector('.plc-rating-trigger');
    const picker = pipDocument.querySelector('.plc-rating-picker');
    const hits = Array.from(pipDocument.querySelectorAll('.plc-rating-hit'));
    if (!dock || !panel || !trigger || !picker) {
      return;
    }
    const willOpen = Boolean(open && !trigger.disabled);
    if (!willOpen) {
      clearPipRatingPreview(pipDocument);
    }
    dock.dataset.ratingOpen = willOpen ? 'true' : 'false';
    panel.dataset.open = willOpen ? 'true' : 'false';
    trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    picker.setAttribute('aria-hidden', willOpen ? 'false' : 'true');
    hits.forEach((hit) => {
      hit.tabIndex = willOpen ? 0 : -1;
    });
    if (willOpen) {
      updatePipRating(pipDocument);
      if (options.focusPicker) {
        const selected = hits.find((hit) => hit.getAttribute('aria-pressed') === 'true');
        (selected || hits[0])?.focus();
      }
    } else {
      updatePipRatingVisualsFromPlex(pipDocument);
      if (options.focusTrigger) {
        trigger.focus();
      }
    }
  }

  function updatePipRatingVisualsFromPlex(pipDocument) {
    renderPipRatingStars(pipDocument, getPlexRatingSnapshot().value);
  }

  function updatePipRating(pipDocument) {
    const snapshot = getPlexRatingSnapshot();
    const panel = pipDocument.querySelector('.plc-rating-panel');
    const trigger = pipDocument.querySelector('.plc-rating-trigger');
    const compactStar = pipDocument.querySelector('.plc-rating-compact-star');
    const compactValue = pipDocument.querySelector('.plc-rating-compact-value');
    const hits = Array.from(pipDocument.querySelectorAll('.plc-rating-hit'));
    if (trigger) {
      trigger.disabled = !snapshot.available;
      trigger.dataset.rated = snapshot.value > 0 ? 'true' : 'false';
      const ratingLabel = snapshot.value > 0
        ? `${formatRatingValue(snapshot.value)} of 5 stars`
        : 'unrated';
      trigger.setAttribute('aria-label', snapshot.available
        ? `Rate this track, currently ${ratingLabel}`
        : 'Rating unavailable for this track');
      trigger.title = trigger.getAttribute('aria-label');
    }
    if (compactStar) {
      compactStar.textContent = snapshot.value > 0 ? '★' : '☆';
    }
    if (compactValue) {
      compactValue.textContent = snapshot.value > 0 ? formatRatingValue(snapshot.value) : '';
    }
    hits.forEach((hit) => {
      const rating = Number(hit.dataset.rating);
      const selected = snapshot.value === rating;
      hit.setAttribute('aria-pressed', selected ? 'true' : 'false');
      hit.setAttribute('aria-label', selected
        ? `Clear ${formatRatingValue(rating)}-star rating`
        : `Rate ${formatRatingValue(rating)} ${rating === 1 ? 'star' : 'stars'}`);
      hit.title = hit.getAttribute('aria-label');
    });
    const previewRating = Number(panel?.dataset.previewRating);
    const displayedRating = panel?.dataset.open === 'true' && Number.isFinite(previewRating)
      ? previewRating
      : snapshot.value;
    renderPipRatingStars(pipDocument, displayedRating);
    if (!snapshot.available) {
      setRatingPickerOpen(pipDocument, false);
    }
  }

  function updateNowPlaying(pipDocument, snapshot = getNowPlayingSnapshot()) {
    const artwork = pipDocument.querySelector('.plc-artwork-image');
    const title = pipDocument.querySelector('.plc-track-title');
    const meta = pipDocument.querySelector('.plc-track-meta');
    const progress = pipDocument.querySelector('.plc-progress');
    const progressFill = pipDocument.querySelector('.plc-progress-fill');
    const elapsed = pipDocument.querySelector('.plc-time-elapsed');
    const duration = pipDocument.querySelector('.plc-time-duration');
    if (artwork) {
      if (snapshot.artworkUrl && artwork.dataset.failedSrc !== snapshot.artworkUrl) {
        if (artwork.dataset.src !== snapshot.artworkUrl) {
          artwork.dataset.src = snapshot.artworkUrl;
          delete artwork.dataset.failedSrc;
          artwork.src = snapshot.artworkUrl;
        }
        artwork.hidden = false;
      } else {
        artwork.hidden = true;
        if (!snapshot.artworkUrl) {
          delete artwork.dataset.src;
          delete artwork.dataset.failedSrc;
          artwork.removeAttribute('src');
        }
      }
    }
    if (title) {
      title.textContent = snapshot.title;
      title.title = snapshot.title;
    }
    if (meta) {
      const metadataParts = [snapshot.artist, snapshot.album]
        .filter((value, index, values) => value && values.indexOf(value) === index);
      meta.textContent = metadataParts.join(' • ');
      meta.title = metadataParts.join(' — ');
      meta.hidden = metadataParts.length === 0;
    }
    const progressPercent = snapshot.progress * 100;
    const roundedProgressPercent = Math.round(progressPercent);
    if (progress) {
      progress.setAttribute('aria-valuenow', String(roundedProgressPercent));
      progress.setAttribute('aria-valuetext', snapshot.duration > 0
        ? `${formatTime(snapshot.currentTime)} of ${formatTime(snapshot.duration)}`
        : `${formatTime(snapshot.currentTime)} elapsed`);
      progress.disabled = snapshot.duration <= 0;
    }
    if (progressFill) {
      progressFill.style.width = `${progressPercent.toFixed(2)}%`;
    }
    if (elapsed) {
      elapsed.textContent = formatTime(snapshot.currentTime);
    }
    if (duration) {
      duration.textContent = formatTime(snapshot.duration);
    }
  }

  function updatePipVolume(pipDocument) {
    const snapshot = getVolumeSnapshot();
    const button = pipDocument.querySelector('.plc-volume-button');
    const range = pipDocument.querySelector('.plc-volume-range');
    const value = pipDocument.querySelector('.plc-volume-value');
    if (button) {
      button.disabled = !snapshot.available;
      button.dataset.muted = snapshot.muted ? 'true' : 'false';
      button.setAttribute('aria-label', snapshot.muted ? 'Unmute' : 'Mute');
      button.title = snapshot.muted ? 'Unmute' : 'Mute';
    }
    if (range) {
      range.disabled = !snapshot.available;
      range.value = String(snapshot.value);
      range.style.setProperty('--volume-percent', `${snapshot.value}%`);
      range.setAttribute('aria-valuetext', snapshot.muted ? 'Muted' : `${snapshot.value} percent`);
    }
    if (value) {
      value.textContent = snapshot.muted ? 'Muted' : `${snapshot.value}%`;
    }
  }

  function updatePipControls(pipDocument) {
    const playing = isPlaybackPlaying();
    const playPauseButton = pipDocument.querySelector('.plc-transport-button[data-action="playPause"]');
    if (playPauseButton) {
      playPauseButton.dataset.state = playing ? 'playing' : 'paused';
      playPauseButton.setAttribute('aria-label', playing ? 'Pause' : 'Play');
      playPauseButton.title = playing ? 'Pause' : 'Play';
      playPauseButton.disabled = !findPlayerControl(playing ? 'pause' : 'play');
    }
    const previousButton = pipDocument.querySelector('.plc-transport-button[data-action="previous"]');
    if (previousButton) {
      previousButton.disabled = !findPlayerControl('previous');
    }
    const nextButton = pipDocument.querySelector('.plc-transport-button[data-action="next"]');
    if (nextButton) {
      nextButton.disabled = !findPlayerControl('next');
    }
  }

  function easeInOutCubic(progress) {
    return progress < 0.5
      ? 4 * progress * progress * progress
      : 1 - Math.pow(-2 * progress + 2, 3) / 2;
  }

  function animateViewportScroll(viewport, targetTop) {
    if (!isPipOpen() || viewport.hidden) {
      return;
    }
    const prefersReducedMotion = Boolean(pipWindow.matchMedia && pipWindow.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (prefersReducedMotion) {
      viewport.scrollTop = targetTop;
      return;
    }
    const startTop = viewport.scrollTop;
    const delta = targetTop - startTop;
    if (Math.abs(delta) < 1) {
      return;
    }
    cancelLyricsScrollAnimation();
    const duration = 620;
    const startTime = pipWindow.performance ? pipWindow.performance.now() : Date.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      viewport.scrollTop = startTop + (delta * easeInOutCubic(progress));
      if (progress < 1 && isPipOpen()) {
        scrollAnimationFrame = pipWindow.requestAnimationFrame(tick);
      } else {
        scrollAnimationFrame = null;
      }
    };
    scrollAnimationFrame = pipWindow.requestAnimationFrame(tick);
  }

  function cancelLyricsScrollAnimation() {
    if (scrollAnimationFrame && pipWindow) {
      pipWindow.cancelAnimationFrame(scrollAnimationFrame);
    }
    scrollAnimationFrame = null;
  }

  function resetLyricsViewportToTop(viewport) {
    cancelLyricsScrollAnimation();
    viewport.scrollTop = 0;
  }

  function scrollActiveLine() {
    const pipDocument = getPipDocument();
    if (!pipDocument) {
      return;
    }
    const viewport = pipDocument.querySelector('.plc-lyrics-viewport');
    const activeLine = pipDocument.querySelector('.plc-line.is-active');
    if (!viewport || !activeLine || viewport.hidden) {
      return;
    }
    const viewportRect = viewport.getBoundingClientRect();
    const activeLineRect = activeLine.getBoundingClientRect();
    const activeLineTop = viewport.scrollTop + (activeLineRect.top - viewportRect.top);
    const maxScrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    const targetTop = Math.min(
      maxScrollTop,
      Math.max(0, activeLineTop - (viewport.clientHeight * 0.5) + (activeLineRect.height * 0.55)),
    );
    animateViewportScroll(viewport, targetTop);
  }

  function createLineElement(pipDocument, line, index) {
    const element = pipDocument.createElement(line.empty ? 'div' : 'p');
    element.dataset.index = String(index);
    element.dataset.empty = line.empty ? 'true' : 'false';
    element.dataset.textHash = String(hashText(line.text));
    if (!line.empty) {
      element.textContent = line.text;
      element.addEventListener('click', () => {
        if (element.dataset.seekable === 'true') {
          seekToLyricLine(index, element.dataset.textHash);
        }
      });
      element.addEventListener('keydown', (event) => {
        if (element.dataset.seekable !== 'true' || (event.key !== 'Enter' && event.key !== ' ')) {
          return;
        }
        event.preventDefault();
        seekToLyricLine(index, element.dataset.textHash);
      });
    }
    updateLineElement(element, line);
    return element;
  }

  function updateLineElement(element, line) {
    element.className = `plc-line${line.active ? ' is-active' : ''}${line.empty ? ' is-empty' : ''}${line.seekable ? ' is-seekable' : ''}`;
    element.dataset.seekable = line.seekable ? 'true' : 'false';
    if (line.active) {
      element.setAttribute('aria-current', 'true');
    } else {
      element.removeAttribute('aria-current');
    }
    if (line.empty) {
      element.setAttribute('aria-hidden', 'true');
    } else {
      element.removeAttribute('aria-hidden');
    }
    if (line.seekable) {
      element.setAttribute('role', 'button');
      element.setAttribute('tabindex', '0');
      element.setAttribute('aria-label', `Jump to: ${line.text}`);
      element.title = 'Jump to this lyric';
    } else {
      element.removeAttribute('role');
      element.removeAttribute('tabindex');
      element.removeAttribute('aria-label');
      element.removeAttribute('title');
    }
  }

  function canPatchLines(linesRoot, snapshot) {
    if (linesRoot.dataset.kind !== 'lyrics' || linesRoot.children.length !== snapshot.lines.length) {
      return false;
    }
    return snapshot.lines.every((line, index) => {
      const element = linesRoot.children[index];
      return element
        && element.dataset.empty === (line.empty ? 'true' : 'false')
        && element.dataset.textHash === String(hashText(line.text));
    });
  }

  function syncLyricsLines(pipDocument, linesRoot, snapshot) {
    if (!snapshot.hasLyrics) {
      if (linesRoot.dataset.kind === 'empty' && linesRoot.dataset.emptyState === snapshot.emptyState) {
        return;
      }
      const empty = pipDocument.createElement('p');
      empty.className = 'plc-empty';
      empty.textContent = snapshot.emptyText;
      linesRoot.dataset.kind = 'empty';
      linesRoot.dataset.emptyState = snapshot.emptyState;
      linesRoot.replaceChildren(empty);
      return;
    }
    if (canPatchLines(linesRoot, snapshot)) {
      snapshot.lines.forEach((line, index) => updateLineElement(linesRoot.children[index], line));
      return;
    }
    linesRoot.dataset.kind = 'lyrics';
    delete linesRoot.dataset.emptyState;
    linesRoot.replaceChildren(...snapshot.lines.map((line, index) => createLineElement(pipDocument, line, index)));
  }

  function renderPip(snapshot = null, options = {}) {
    const pipDocument = getPipDocument();
    if (!pipDocument) {
      return;
    }
    const viewport = pipDocument.querySelector('.plc-lyrics-viewport');
    const linesRoot = pipDocument.querySelector('.plc-lines');
    const status = pipDocument.querySelector('.plc-status');
    if (!viewport || !linesRoot || !status) {
      return;
    }

    const nowPlaying = getNowPlayingSnapshot();
    const trackChanged = core.hasTrackChanged(lastRenderedPlaybackSnapshot, nowPlaying);
    lastRenderedPlaybackSnapshot = {
      artist: nowPlaying.artist,
      title: nowPlaying.title,
    };
    if (trackChanged) {
      resetLyricsViewportToTop(viewport);
      setRatingPickerOpen(pipDocument, false);
    }
    applyPresentationState(pipDocument);
    updatePipControls(pipDocument);
    updateNowPlaying(pipDocument, nowPlaying);
    updatePipVolume(pipDocument);
    updatePipRating(pipDocument);
    ensureLyricsVisibleForPip();

    if (!snapshot) {
      snapshot = createSnapshot();
    }

    const signature = getSnapshotSignature(snapshot);
    if (!options.force && signature === lastSignature) {
      return;
    }
    const previousScrollTop = viewport.scrollTop;
    lastSignature = signature;
    pipDocument.body.dataset.mode = snapshot.mode;
    status.textContent = snapshot.statusText || (snapshot.mode === 'timed'
      ? 'Timed lyrics from Plex'
      : (snapshot.mode === 'plain' ? 'Plain lyrics from Plex' : 'Waiting for Plex lyrics'));
    syncLyricsLines(pipDocument, linesRoot, snapshot);
    if (trackChanged) {
      resetLyricsViewportToTop(viewport);
    } else if (snapshot.activeIndex >= 0 && !viewport.hidden) {
      pipWindow.requestAnimationFrame(scrollActiveLine);
    } else {
      viewport.scrollTop = previousScrollTop;
    }
  }

  async function openPip() {
    ensureButton();
    if (!supportsDocumentPip()) {
      showToast('Lyrics PiP unavailable', 'This browser does not expose Document Picture-in-Picture on Plex Web.');
      return;
    }
    requestLyricsPanelVisible({ force: true });
    try {
      if (!isPipOpen()) {
        lastRenderedPlaybackSnapshot = null;
        pipWindow = await window.documentPictureInPicture.requestWindow(getPipRequestOptions());
        const openedPipWindow = pipWindow;
        pipWindowChromeSize = {
          width: Math.max(0, Number(openedPipWindow.outerWidth) - Number(openedPipWindow.innerWidth)) || 0,
          height: Math.max(0, Number(openedPipWindow.outerHeight) - Number(openedPipWindow.innerHeight)) || 0,
        };
        lastSignature = '';
        lastPresentationHidden = null;
        setupPipDocument();
        openedPipWindow.addEventListener('resize', () => {
          schedulePipSizeSave();
          openedPipWindow.requestAnimationFrame(() => syncVolumeRangeLength(openedPipWindow.document));
        });
        openedPipWindow.addEventListener('pagehide', () => {
          savePipSize(openedPipWindow);
          window.clearTimeout(pipSizeSaveTimer);
          pipSizeSaveTimer = null;
          lastRenderedPlaybackSnapshot = null;
          pipWindow = null;
          pipWindowChromeSize = null;
          lastSignature = '';
        }, { once: true });
      } else {
        pipWindow.focus();
      }
      renderPip(createSnapshot(), { force: true });
      scheduleUpdate(450);
    } catch (error) {
      lastRenderedPlaybackSnapshot = null;
      pipWindow = null;
      lastSignature = '';
      showToast('Lyrics PiP did not open', error && error.name ? error.name : 'The browser rejected the PiP request.');
    }
  }

  function scheduleUpdate(delay = 100) {
    window.clearTimeout(updateTimer);
    updateTimer = window.setTimeout(() => {
      ensureButton();
      if (isPipOpen()) {
        renderPip();
      }
    }, delay);
  }

  function closePip() {
    const currentPipWindow = pipWindow;
    pipWindow = null;
    pipWindowChromeSize = null;
    lastSignature = '';
    lastPresentationHidden = null;
    cancelLyricsScrollAnimation();
    window.clearTimeout(pipSizeSaveTimer);
    pipSizeSaveTimer = null;
    lastRenderedPlaybackSnapshot = null;
    if (!currentPipWindow) {
      return;
    }
    try {
      if (!currentPipWindow.closed) {
        savePipSize(currentPipWindow);
        currentPipWindow.close();
      }
    } catch (error) {
      // The browser may already be tearing down the PiP window during navigation.
    }
  }

  const observer = new MutationObserver(() => scheduleUpdate());
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'aria-pressed', 'aria-selected', 'data-selected'],
  });

  window.setInterval(scheduleUpdate, 500);
  window.addEventListener('pagehide', closePip);
  window.setTimeout(scheduleUpdate, 500);
})();
