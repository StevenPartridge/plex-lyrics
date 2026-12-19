(() => {
  const isPlex = url => url?.startsWith('https://app.plex.tv/');
  // Only a genuine extension action can open Firefox's permission prompt.
  browser.action.onClicked.addListener(tab => {
    if (!isPlex(tab.url)) return;
    browser.permissions.request({ data_collection: ['websiteContent'] }).catch(() => {});
  });
  browser.runtime.onMessage.addListener((message, sender) => {
    if (message !== 'check-video-permission' || !isPlex(sender.url)) return;
    return browser.permissions.getAll().then(grants => grants.data_collection?.includes('websiteContent') === true);
  });
  browser.permissions.onRemoved.addListener(async removed => {
    if (!removed.data_collection?.includes('websiteContent')) return;
    const tabs = await browser.tabs.query({ url: 'https://app.plex.tv/*' });
    await Promise.allSettled(tabs.map(tab => browser.tabs.sendMessage(tab.id, 'video-permission-removed')));
  });
})();
