// Install the Firefox requirement before the shared page controller runs.
// A disconnected extension or an absent isolated bridge must never grant access.
Object.defineProperty(window, 'PlexLyricsPipVideoPermission', {
  value: () => new Promise(resolve => {
    if (typeof window.plexLyricsCheckVideoPermission !== 'function') return resolve(false);
    const timeout = setTimeout(() => resolve(false), 2000);
    window.plexLyricsCheckVideoPermission(allowed => {
      clearTimeout(timeout);
      resolve(allowed === true);
    });
  }),
});
