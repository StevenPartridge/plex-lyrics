(() => {
  if (window.__plexLyricsPipPageLoaded) {
    return;
  }
  window.__plexLyricsPipPageLoaded = true;

  const controllerModule = window.PlexLyricsPipController;
  if (!controllerModule) {
    return;
  }

  controllerModule.create(window).start();
})();
