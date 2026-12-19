(() => {
  // Export only a boolean check. Never accept page requests to change permissions.
  exportFunction(reply => {
    browser.runtime.sendMessage('check-video-permission').then(
      allowed => reply(allowed === true),
      () => reply(false),
    );
  }, window, { defineAs: 'plexLyricsCheckVideoPermission' });
  browser.runtime.onMessage.addListener(message => {
    if (message === 'video-permission-removed') {
      window.dispatchEvent(new Event('plex-lyrics-video-permission-removed'));
    }
  });
})();
