(() => {
  if (window.__plexLyricsPipPageLoaded) {
    return;
  }
  window.__plexLyricsPipPageLoaded = true;

  const controllerModule = window.PlexLyricsPipController;
  if (!controllerModule || !window.PlexLyricsPipCore
    || !window.PlexLyricsPipPlexAdapter || !window.PlexLyricsPipView || !window.PlexLyricsPipVideo
    || !window.PlexLyricsPipVideoLibrary || !window.PlexLyricsPipLibraryClient || !window.PlexLyricsPipVideoEditor
    || !window.PlexLyricsPipQueue || !window.PlexLyricsPipVideoHistory || !window.PlexLyricsPipQueuedVideo) {
    return;
  }

  controllerModule.create(window).start();
})();
