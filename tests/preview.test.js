const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const manifest = require('../manifest.json');

test('local preview serves the harness and all of its scripts with cache-busting queries', async () => {
  const { harnessAsset } = await import('../scripts/serve-harness.mjs');
  for (const file of ['tests/pip-harness.html', 'tests/helpers/queue-fixture.js', ...manifest.content_scripts[0].js]) {
    const asset = harnessAsset('/' + file + '?reset&queue');
    assert.deepEqual(asset.body, fs.readFileSync(path.join(__dirname, '..', file)));
    assert.equal(asset.type, file.endsWith('.html') ? 'text/html' : 'text/javascript');
  }
});

test('local preview denies directories, unrelated files, traversal and symlinks', async t => {
  const { harnessAsset } = await import('../scripts/serve-harness.mjs');
  for (const url of ['/', '/.git/config', '/tests/', '/tests/../.git/config', '/tests/%2e%2e/.git/HEAD',
    '/build/marketplace/', '/node_modules/eslint/package.json', '/firefox-background.js', '/video-match.js',
    '/manifest.json?reset', '/tests/helpers/browser-harness.js', '/.debug-profile/prefs.js']) {
    assert.equal(harnessAsset(url), null, url);
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pip-preview-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.symlinkSync(__filename, path.join(root, 'pip-page.js'));
  assert.equal(harnessAsset('/pip-page.js', root), null);
});
