const path = require('node:path');
const manifest = require('../../manifest.json');

const root = path.resolve(__dirname, '../..');
const scripts = manifest.content_scripts.find(script => script.world === 'MAIN').js;

// Use Plex's origin by default so the real queue reader and cross-origin requests run.
// Everything, including the initial navigation, is fulfilled locally. No
// server, user browser profile, external network or injected runtime hooks.
async function openHarness(browser, { artwork, onRequest, hasTouch, params = {}, reducedMotion, origin = 'https://app.plex.tv' } = {}) {
  // Firefox rejects offline navigations before route.fulfill can serve the
  // fixture. Keep the same route allowlist and a dead loopback proxy there.
  const network = browser.browserType().name() === 'firefox'
    ? { proxy: { server: 'http://127.0.0.1:1' } } : { offline: true };
  const context = await browser.newContext({ ...network, hasTouch, serviceWorkers: 'block', reducedMotion });
  context.setDefaultTimeout(5000);
  const url = new URL('/tests/pip-harness.html?title=First&artist=Fixture&album=Private', origin);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  if (artwork) url.searchParams.set('artwork', artwork);
  const assets = new Map(scripts.map(name => [origin + '/' + name + '?harness', name]));
  assets.set(origin + '/tests/helpers/queue-fixture.js', 'tests/helpers/queue-fixture.js');
  assets.set(url.href, 'tests/pip-harness.html');
  const requests = [];
  const errors = [];
  context.on('weberror', err => errors.push(err.error()));
  await context.routeWebSocket('**/*', socket => {
    errors.push(new Error('Unexpected WebSocket ' + socket.url()));
    return socket.close();
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const file = assets.get(request.url());
    if (file && request.method() === 'GET') {
      assets.delete(request.url());
      return route.fulfill({ path: path.join(root, file) });
    }
    requests.push(request);
    const response = await onRequest?.(request);
    return response ? route.fulfill(response) : route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  await page.goto(url.href);
  const pip = page.frameLocator('#pip-frame');
  await pip.getByRole('button', { name: 'Display settings' }).waitFor();
  return { context, page, pip, requests, errors };
}

module.exports = { openHarness };
