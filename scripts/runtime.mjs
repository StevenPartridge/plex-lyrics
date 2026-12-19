import assert from 'node:assert/strict';

// Review additions here independently of the source manifest. Lint, staging,
// package verification and the local preview all use the same allowlist.
export const runtimeScripts = [
  'lyrics-status.js',
  'pip-core.js',
  'plex-adapter.js',
  'pip-history-view.js',
  'pip-view.js',
  'pip-video.js',
  'plex-queue.js',
  'video-catalog.js',
  'video-history.js',
  'queued-video-session.js',
  'pip-controller.js',
  'pip-page.js',
];
export const firefoxScripts = ['firefox-background.js', 'firefox-permission.js', 'firefox-bridge.js'];

export function validateSource(source) {
  const matches = ['https://app.plex.tv/*'];
  const [background, permission, bridge] = firefoxScripts;
  assert.deepEqual(source.background, { scripts: [background] });
  assert.deepEqual(source.content_scripts, [
    { matches, js: runtimeScripts, world: 'MAIN' },
    { matches, js: [permission], run_at: 'document_start', world: 'MAIN' },
    { matches, js: [bridge], run_at: 'document_start', world: 'ISOLATED' },
  ], 'Review content script scope and order in scripts/runtime.mjs');
  for (const field of ['permissions', 'optional_permissions', 'host_permissions', 'optional_host_permissions',
    'web_accessible_resources', 'content_security_policy']) {
    assert.equal(source[field], undefined, 'Unexpected manifest field ' + field);
  }
}

/** @param {'chrome' | 'firefox'} browser */
export function projectManifest(source, browser) {
  validateSource(source);
  const manifest = structuredClone(source);
  if (browser === 'chrome') {
    delete manifest.browser_specific_settings;
    delete manifest.background;
    manifest.content_scripts = [manifest.content_scripts[0]];
  } else if (browser === 'firefox') {
    delete manifest.minimum_chrome_version;
  } else {
    throw new Error('Unknown browser ' + browser);
  }
  return manifest;
}
