(() => {
  if (window.__plexLyricsPipPageLoaded) {
    return;
  }
  window.__plexLyricsPipPageLoaded = true;

  const controllerModule = window.PlexLyricsPipController;
  if (!controllerModule || !window.PlexLyricsPipCore
    || !window.PlexLyricsPipPlexAdapter || !window.PlexLyricsPipView) {
    return;
  }

  controllerModule.create(window).start();
})();
