const assert = require('node:assert/strict');
const test = require('node:test');
const source = require('../manifest.json');

test('staging projects only reviewed scripts and preserves the source manifest', async () => {
  const { projectManifest, runtimeScripts, firefoxScripts } = await import('../scripts/runtime.mjs');
  const original = structuredClone(source);
  for (const browser of ['chrome', 'firefox']) {
    const result = projectManifest(source, browser);
    const scripts = [...(result.background?.scripts || []), ...result.content_scripts.flatMap(entry => entry.js)];
    const allowed = browser === 'chrome' ? runtimeScripts : [...runtimeScripts, ...firefoxScripts];
    assert.deepEqual(scripts.sort(), [...allowed].sort());
    assert.equal(result.version, source.version);
    assert.ok(!scripts.includes('video-match.js'));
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
    input => input.background.scripts.push('debug.js'),
    input => input.content_scripts[0].matches.push('<all_urls>'),
    input => { input.host_permissions = ['<all_urls>']; },
  ]) {
    const input = structuredClone(source);
    change(input);
    for (const browser of ['chrome', 'firefox']) assert.throws(() => projectManifest(input, browser));
  }
});
