((root) => {
  const PIP_DEFAULT_WIDTH = 320;
  const PIP_DEFAULT_HEIGHT = 600;
  const PIP_COMPACT_FALLBACK_HEIGHT = 240;
  const PIP_SIZE_STORAGE_KEY = 'plexLyricsPipSize';
  const PIP_LEGACY_SIZE_STORAGE_KEY = 'plexLyricsCompanionPipSize';
  const PIP_PREFERENCES_STORAGE_KEY = 'plexLyricsPipPreferences';
  const PIP_MIN_WIDTH = 96;
  const PIP_MIN_HEIGHT = 96;
  const PIP_MAX_WIDTH = 2000;
  const PIP_MAX_HEIGHT = 2000;

  function create(hostWindow = root) {
    const window = hostWindow;
    const core = window.PlexLyricsPipCore;
    const adapterModule = window.PlexLyricsPipPlexAdapter;
    const viewModule = window.PlexLyricsPipView;
    let pipWindow = null;
    let pipView = null;
    let queuedVideoSession = null;
    let library = null;
    let pipWindowChromeSize = null;
    let updateTimer = null;
    let pipSizeSaveTimer = null;
    let stopObserving = null;
    let updateInterval = null;
    let started = false;
    let browsingPlex = false;
    let pendingOpen = null;
    let removePipListeners = null;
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
        controlsMode: preferences.controlsMode === 'hidden' ? 'auto' : preferences.controlsMode,
      };
      savePreferences();
      pipView?.closeRatingPicker();
      pipView?.applyPreferences(preferences, { force: true });
      resizePipForLyrics(!currentlyHidden);
    }

    function changeControlsMode(controlsMode) {
      const wasLyricsHidden = core.shouldHideLyrics(preferences.lyricsMode);
      preferences = core.normalizePreferences({ ...preferences, controlsMode });
      savePreferences();
      pipView?.closeRatingPicker();
      pipView?.applyPreferences(preferences, { force: true });
      if (wasLyricsHidden && preferences.lyricsMode === 'open') resizePipForLyrics(false);
      else if (preferences.lyricsMode === 'hidden') resizePipForLyrics(true);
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
      library?.refresh();
      if (queuedVideoSession) queuedVideoSession.refresh();
      else pipView.setNextTrack(window.PlexLyricsPipQueue.read(window)?.upcoming[0]);
      if (!browsingPlex) {
        source.ensureLyricsVisible();
      }
      pipView.render(source.createLyricsSnapshot({ browsing: browsingPlex }), options);
    }

    function refresh() {
      window.clearTimeout(updateTimer);
      updateTimer = null;
      source.ensureLauncher();
      render();
    }

    function scheduleUpdate(delay = 100) {
      if (!started) return;
      window.clearTimeout(updateTimer);
      updateTimer = window.setTimeout(refresh, delay);
    }

    function yieldToPlex() {
      if (!isPipOpen() && !pendingOpen) return;
      browsingPlex = true;
      scheduleUpdate(0);
    }

    function handleHostInput(event) {
      // Plex gestures dispatched by this extension must never count as user activity.
      if (event.isTrusted && window.document.visibilityState !== 'hidden') {
        yieldToPlex();
      }
    }

    function resumeLyrics() {
      browsingPlex = false;
      scheduleUpdate(0);
    }

    function handleVisibilityChange() {
      if (window.document.visibilityState === 'hidden') {
        resumeLyrics();
      } else if (window.document.hasFocus()) {
        yieldToPlex();
      }
    }

    function clearPipState(openedPipWindow) {
      if (pipWindow && pipWindow !== openedPipWindow) {
        return;
      }
      window.clearTimeout(pipSizeSaveTimer);
      pipSizeSaveTimer = null;
      queuedVideoSession?.stop();
      library?.close();
      library = null;
      removePipListeners?.();
      removePipListeners = null;
      pipView?.teardown();
      pipView = null;
      pipWindow = null;
      pipWindowChromeSize = null;
      browsingPlex = false;
    }

    async function openPip() {
      if (pendingOpen) return;
      source.ensureLauncher();
      if (!source.supportsDocumentPip()) {
        source.showToast('Lyrics PiP unavailable', 'This browser does not expose Document Picture-in-Picture on Plex Web.');
        return;
      }
      const request = {};
      pendingOpen = request;
      browsingPlex = false;
      try {
        if (!isPipOpen()) {
          const openedPipWindow = await window.documentPictureInPicture.requestWindow(getPipRequestOptions());
          if (pendingOpen !== request) {
            openedPipWindow.close();
            return;
          }
          pipWindow = openedPipWindow;
          pipWindowChromeSize = {
            width: Math.max(0, Number(openedPipWindow.outerWidth) - Number(openedPipWindow.innerWidth)) || 0,
            height: Math.max(0, Number(openedPipWindow.outerHeight) - Number(openedPipWindow.innerHeight)) || 0,
          };
          const client = window.PlexLyricsPipLibraryClient.create(window, {
            session: () => queuedVideoSession,
            display: data => pipView?.setVideoTrack(data),
          });
          library = client;
          const history = window.PlexLyricsPipVideoHistory.create(window);
          const current = () => pipWindow === openedPipWindow && !openedPipWindow.closed;
          const permission = window.PlexLyricsPipVideoPermission;
          let permissionRequest = 0;
          const permissionHint = 'Firefox or Zen needs permission to share website content. Click the Plex Lyrics PiP toolbar button on Plex Web, allow sharing, then enable videos here.';
          function revokeVideos() {
            permissionRequest++;
            if (!current()) return;
            queuedVideoSession?.stop();
            pipView?.setQueuedVideoState(false, permissionHint);
          }
          const handlers = {
            changeFontSize,
            changeControlsMode,
            close: closePip,
            scheduleUpdate,
            toggleLyrics,
            editVideo: client.edit,
            openLibrary: client.open,
            queueTemplate: client.template,
            retryLibrary() { client.refresh(true); queuedVideoSession?.libraryChanged(); },
            async setQueuedVideos(enabled) {
              if (!current()) return;
              const request = ++permissionRequest;
              if (!enabled) {
                queuedVideoSession?.stop();
                pipView?.setQueuedVideoState(false, '');
                return;
              }
              if (queuedVideoSession) return;
              if (permission) {
                let allowed = false;
                try { allowed = await permission(); } catch { /* Missing bridge or unavailable permissions. */ }
                if (!current() || request !== permissionRequest) return;
                if (allowed !== true) { revokeVideos(); return; }
              }
              const session = window.PlexLyricsPipQueuedVideo.create(window, openedPipWindow, source, {
                findVideo: client.findVideo,
                isDeferred: client.isDeferred,
                onNext(entry, matched) { pipView?.setNextTrack(entry, matched); },
                createPlayer: (callbacks) => window.PlexLyricsPipVideo.createQueuedPlayer(window, openedPipWindow, callbacks),
                onStatus(message) {
                  if (queuedVideoSession === session) pipView?.setQueuedVideoState(true, message);
                },
                onStop() {
                  if (queuedVideoSession !== session) return;
                  queuedVideoSession = null;
                  client.refresh();
                  pipView?.setQueuedVideoState(false, '');
                  pipView?.setNextTrack(window.PlexLyricsPipQueue.read(window)?.upcoming[0]);
                },
              });
              queuedVideoSession = session;
              // During restoration the isolated bridge has authorized this
              // checkbox, but it must also be checked before the first lookup.
              pipView.setQueuedVideoState(true, '');
              client.refresh();
              session.start();
            },
            videoPlayback: () => queuedVideoSession?.playback(),
            videoControl: (action, value) => queuedVideoSession?.control(action, value),
            exportChecks: () => current() ? history.all() : undefined,
            clearHistory: () => current() ? history.clear() : undefined,
          };
          pipView = viewModule.create(openedPipWindow, source, handlers, preferences);
          pipView.mount();
          // Retain the previous expiry policy without creating any new history.
          history.count().then(count => {
            if (current()) pipView?.setLegacyCount(count);
          }, () => {
            if (current()) pipView?.setLegacyCount(null);
          });
          const handleResize = () => {
            if (pipWindow !== openedPipWindow) return;
            schedulePipSizeSave();
            openedPipWindow.requestAnimationFrame(() => {
              if (pipWindow === openedPipWindow) pipView?.resize();
            });
          };
          const handlePageHide = () => {
            if (pipWindow !== openedPipWindow) {
              return;
            }
            savePipSize(openedPipWindow);
            clearPipState(openedPipWindow);
          };
          const settingFailed = event => {
            if (current()) source.showToast('Video setting not saved', event.detail === 'off'
              ? 'Videos may resume next time. If they do, turn “Play saved videos” off again.'
              : 'Turn “Play saved videos” on again next time you open PiP.');
          };
          openedPipWindow.addEventListener('focus', resumeLyrics);
          openedPipWindow.addEventListener('resize', handleResize);
          openedPipWindow.addEventListener('pagehide', handlePageHide, { once: true });
          openedPipWindow.addEventListener('plex-lyrics-video-setting-failed', settingFailed);
          if (permission) window.addEventListener('plex-lyrics-video-permission-removed', revokeVideos);
          removePipListeners = () => {
            permissionRequest++;
            if (permission) window.removeEventListener('plex-lyrics-video-permission-removed', revokeVideos);
            openedPipWindow.removeEventListener?.('focus', resumeLyrics);
            openedPipWindow.removeEventListener?.('resize', handleResize);
            openedPipWindow.removeEventListener?.('pagehide', handlePageHide);
            openedPipWindow.removeEventListener?.('plex-lyrics-video-setting-failed', settingFailed);
          };
          // A manual choice, permission removal or window change always wins
          // over a delayed preference read. Recheck Firefox before any lookup.
          client.videosEnabled().then(enabled => {
            if (current() && permissionRequest === 0 && enabled === true) return handlers.setQueuedVideos(true);
          }, () => { /* Without extension storage the initial choice stays off. */ });
        } else {
          pipWindow.focus();
        }
        if (!browsingPlex) source.requestLyricsPanelVisible({ force: true });
        render({ force: true });
        scheduleUpdate(450);
      } catch (error) {
        if (pendingOpen !== request) return;
        closePip();
        source.showToast('Lyrics PiP did not open', error && error.name ? error.name : 'The browser rejected the PiP request.');
      } finally {
        if (pendingOpen === request) pendingOpen = null;
      }
    }

    function closePip() {
      pendingOpen = null;
      browsingPlex = false;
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
      // This clock bypasses the debounce so even continuous class mutations cannot starve it.
      updateInterval = window.setInterval(refresh, 500);
      window.addEventListener('pagehide', closePip);
      window.addEventListener('focus', yieldToPlex);
      window.addEventListener('blur', resumeLyrics);
      window.document?.addEventListener('visibilitychange', handleVisibilityChange);
      for (const type of ['pointerdown', 'keydown', 'wheel']) {
        window.document?.addEventListener(type, handleHostInput, { capture: true, passive: true });
      }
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
      window.removeEventListener?.('focus', yieldToPlex);
      window.removeEventListener?.('blur', resumeLyrics);
      window.document?.removeEventListener('visibilitychange', handleVisibilityChange);
      for (const type of ['pointerdown', 'keydown', 'wheel']) {
        window.document?.removeEventListener(type, handleHostInput, true);
      }
    }

    return Object.freeze({ close: closePip, open: openPip, start, stop });
  }

  const api = Object.freeze({ create });
  root.PlexLyricsPipController = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
