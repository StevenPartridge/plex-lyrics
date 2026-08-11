((root) => {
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

  function create(hostWindow = root) {
    const window = hostWindow;
    const core = window.PlexLyricsPipCore;
    const adapterModule = window.PlexLyricsPipPlexAdapter;
    const viewModule = window.PlexLyricsPipView;
    let pipWindow = null;
    let pipView = null;
    let pipWindowChromeSize = null;
    let updateTimer = null;
    let pipSizeSaveTimer = null;
    let stopObserving = null;
    let updateInterval = null;
    let started = false;
    let preferences = readPreferences();
    let expandedPipSize = readSavedPipSize();

    const source = adapterModule.create(window, {
      openPip,
      scheduleUpdate,
    });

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
        width: core.clamp(width, PIP_MIN_WIDTH, PIP_MAX_WIDTH),
        height: core.clamp(height, PIP_MIN_HEIGHT, PIP_MAX_HEIGHT),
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

    function resizePipForLyrics(lyricsHidden) {
      if (!pipWindow || !pipView || typeof pipWindow.resizeTo !== 'function') {
        return;
      }
      try {
        if (!pipWindowChromeSize) {
          pipWindowChromeSize = {
            width: Math.max(0, Number(pipWindow.outerWidth) - Number(pipWindow.innerWidth)) || 0,
            height: Math.max(0, Number(pipWindow.outerHeight) - Number(pipWindow.innerHeight)) || 0,
          };
        }
        if (lyricsHidden) {
          pipWindow.resizeTo(
            Math.round(Number(pipWindow.innerWidth) + pipWindowChromeSize.width),
            Math.round(pipView.measureCompactControllerHeight() + pipWindowChromeSize.height),
          );
        } else {
          const size = expandedPipSize || readSavedPipSize() || {
            width: PIP_DEFAULT_WIDTH,
            height: PIP_DEFAULT_HEIGHT,
          };
          pipWindow.resizeTo(
            Math.round(size.width + pipWindowChromeSize.width),
            Math.round(size.height + pipWindowChromeSize.height),
          );
        }
      } catch (error) {
        // Some browsers ignore scripted PiP resizing; the compact layout still applies.
      }
    }

    function changeFontSize(direction) {
      preferences = {
        ...preferences,
        fontSize: core.adjustFontSize(preferences.fontSize, direction),
      };
      savePreferences();
      pipView?.applyPreferences(preferences, { force: true });
    }

    function toggleLyrics() {
      const currentlyHidden = core.shouldHideLyrics(preferences.lyricsMode);
      if (!currentlyHidden) {
        savePipSize(pipWindow, { force: true });
      }
      preferences = {
        ...preferences,
        lyricsMode: currentlyHidden ? 'open' : 'hidden',
      };
      savePreferences();
      pipView?.closeRatingPicker();
      pipView?.applyPreferences(preferences, { force: true });
      resizePipForLyrics(!currentlyHidden);
    }

    function isPipOpen() {
      try {
        return Boolean(pipWindow && !pipWindow.closed);
      } catch (error) {
        pipWindow = null;
        pipView = null;
        pipWindowChromeSize = null;
        return false;
      }
    }

    function render(options = {}) {
      if (!isPipOpen() || !pipView) {
        return;
      }
      source.ensureLyricsVisible();
      pipView.render(source.createLyricsSnapshot(), options);
    }

    function scheduleUpdate(delay = 100) {
      window.clearTimeout(updateTimer);
      updateTimer = window.setTimeout(() => {
        source.ensureLauncher();
        render();
      }, delay);
    }

    function clearPipState(openedPipWindow) {
      if (pipWindow && pipWindow !== openedPipWindow) {
        return;
      }
      window.clearTimeout(pipSizeSaveTimer);
      pipSizeSaveTimer = null;
      pipView?.teardown();
      pipView = null;
      pipWindow = null;
      pipWindowChromeSize = null;
    }

    async function openPip() {
      source.ensureLauncher();
      if (!source.supportsDocumentPip()) {
        source.showToast('Lyrics PiP unavailable', 'This browser does not expose Document Picture-in-Picture on Plex Web.');
        return;
      }
      source.requestLyricsPanelVisible({ force: true });
      try {
        if (!isPipOpen()) {
          pipWindow = await window.documentPictureInPicture.requestWindow(getPipRequestOptions());
          const openedPipWindow = pipWindow;
          pipWindowChromeSize = {
            width: Math.max(0, Number(openedPipWindow.outerWidth) - Number(openedPipWindow.innerWidth)) || 0,
            height: Math.max(0, Number(openedPipWindow.outerHeight) - Number(openedPipWindow.innerHeight)) || 0,
          };
          pipView = viewModule.create(openedPipWindow, source, {
            changeFontSize,
            close: closePip,
            scheduleUpdate,
            toggleLyrics,
          }, preferences);
          pipView.mount();
          openedPipWindow.addEventListener('resize', () => {
            schedulePipSizeSave();
            openedPipWindow.requestAnimationFrame(() => pipView?.syncVolumeRangeLength());
          });
          openedPipWindow.addEventListener('pagehide', () => {
            if (pipWindow !== openedPipWindow) {
              return;
            }
            savePipSize(openedPipWindow);
            clearPipState(openedPipWindow);
          }, { once: true });
        } else {
          pipWindow.focus();
        }
        render({ force: true });
        scheduleUpdate(450);
      } catch (error) {
        clearPipState(pipWindow);
        source.showToast('Lyrics PiP did not open', error && error.name ? error.name : 'The browser rejected the PiP request.');
      }
    }

    function closePip() {
      const currentPipWindow = pipWindow;
      if (!currentPipWindow) {
        return;
      }
      savePipSize(currentPipWindow);
      clearPipState(currentPipWindow);
      try {
        if (!currentPipWindow.closed) {
          currentPipWindow.close();
        }
      } catch (error) {
        // The browser may already be tearing down the PiP window during navigation.
      }
    }

    function start() {
      if (started) {
        return;
      }
      started = true;
      source.ensureLauncher();
      stopObserving = source.observeRelevantMutations(() => scheduleUpdate());
      updateInterval = window.setInterval(scheduleUpdate, 500);
      window.addEventListener('pagehide', closePip);
      window.setTimeout(scheduleUpdate, 500);
    }

    function stop() {
      if (!started) {
        return;
      }
      started = false;
      closePip();
      stopObserving?.();
      stopObserving = null;
      window.clearInterval(updateInterval);
      updateInterval = null;
      window.clearTimeout(updateTimer);
      updateTimer = null;
      window.removeEventListener?.('pagehide', closePip);
    }

    return Object.freeze({ close: closePip, open: openPip, start, stop });
  }

  const api = Object.freeze({ create });
  root.PlexLyricsPipController = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
