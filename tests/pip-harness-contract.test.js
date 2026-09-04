const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const projectRoot = path.resolve(__dirname, '..');
const harness = fs.readFileSync(path.join(projectRoot, 'tests/pip-harness.html'), 'utf8');
const view = fs.readFileSync(path.join(projectRoot, 'pip-view.js'), 'utf8');

test('visual harness loads the production modules in manifest order', () => {
  const manifest = require('../manifest.json');
  const productionScripts = manifest.content_scripts[0].js;
  const harnessScripts = Array.from(harness.matchAll(/<script src="\.\.\/([^"?]+)(?:\?[^"]*)?">/g))
    .map((match) => match[1]);

  assert.deepEqual(harnessScripts, productionScripts);
});

test('visual harness preserves the transformed Plex rating-thumb regression fixture', () => {
  assert.match(harness, /width:\s*1000px;\s*height:\s*1000px/);
  assert.match(harness, /PlayerControlsMetadata-ratingContainer/);
  assert.match(harness, /mockCommittedRating/);
});

test('visual harness includes timed track-change and active-line scenarios', () => {
  assert.match(harness, /simulateTrackLyrics/);
  assert.match(harness, /lyricStepMs/);
  assert.match(harness, /startOffset/);
});

test('controller docks the lyric tools above a full-width bottom progress track', () => {
  assert.match(view, /\.plc-bottom-dock\s*{\s*grid-column:\s*1;\s*grid-row:\s*2;/);
  assert.match(view, /\.plc-timeline\s*{\s*grid-column:\s*1\s*\/\s*-1;\s*grid-row:\s*3;/);
  assert.match(view, /\.plc-progress:not\(:disabled\):hover::before/);
  assert.match(view, /overflow:\s*hidden;\s*overflow:\s*clip/);
  assert.match(view, /\.plc-controller\s*>\s*\.plc-status\s*{\s*position:\s*absolute/);
  assert.match(view, /controller\.append\(artwork, closeButton, primary, bottomDock, volume, timeline, status\)/);
});
