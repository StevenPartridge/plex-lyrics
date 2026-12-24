const assert = require('node:assert/strict');
const test = require('node:test');
const source = require('../manifest.json');

test('staging projects only reviewed scripts and preserves the source manifest', async () => {
  const { projectManifest, runtimeScripts, firefoxScripts } = await import('../scripts/runtime.mjs');
  const original = structuredClone(source);
  for (const browser of ['chrome', 'firefox']) {
    const result = projectManifest(source, browser);
    assert.equal(result.version, source.version);
    assert.deepEqual(result.options_ui, { page: 'library.html', open_in_tab: true });
    assert.deepEqual(result.content_scripts[0].js, runtimeScripts);
    assert.equal(runtimeScripts[runtimeScripts.indexOf('pip-video.js') - 1], 'youtube-frame.js');
    assert.deepEqual(result.content_scripts.at(-1), {
      matches: ['https://app.plex.tv/*'], world: 'ISOLATED', run_at: 'document_start',
      js: ['video-library.js', 'library-bridge.js'],
    });
    assert.equal(result.content_scripts.length, browser === 'chrome' ? 2 : 4);
    assert.deepEqual(result.background, browser === 'chrome' ? { service_worker: 'library-background.js' }
      : { scripts: ['video-library.js', 'library-store.js', 'library-background.js', firefoxScripts[0]] });
    for (const file of ['video-match.js', 'video-catalog.js', 'pip-history-view.js', 'library-store.js']) {
      assert.ok(!runtimeScripts.includes(file));
    }
  }
  assert.deepEqual(source, original);
  assert.throws(() => projectManifest(source, 'typo'));
});

test('staging rejects out-of-order scripts, private paths and broader host scope', async () => {
  const { projectManifest } = await import('../scripts/runtime.mjs');
  for (const change of [
    input => input.content_scripts[0].js.reverse(),
    input => input.content_scripts[0].js.push('../debug.js'),
    input => input.content_scripts[1].js.push('video-match.js'),
    input => { input.options_ui.page = '../private.html'; },
    input => { input.content_scripts.at(-1).world = 'MAIN'; },
    input => input.background.scripts.push('debug.js'),
    input => input.content_scripts[0].matches.push('<all_urls>'),
    input => { input.host_permissions = ['<all_urls>']; },
  ]) {
    const input = structuredClone(source);
    change(input);
    for (const browser of ['chrome', 'firefox']) assert.throws(() => projectManifest(input, browser));
  }
});
