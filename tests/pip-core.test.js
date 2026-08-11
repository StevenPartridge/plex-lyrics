const assert = require('node:assert/strict');
const test = require('node:test');

const pipCore = require('../pip-core.js');

test('normalizes and clamps persisted PiP preferences', () => {
  assert.deepEqual(
    pipCore.normalizePreferences({ fontSize: 99, lyricsMode: 'hidden' }),
    { fontSize: 32, lyricsMode: 'hidden' },
  );
  assert.deepEqual(
    pipCore.normalizePreferences({ fontSize: 'bad', lyricsMode: 'bogus' }),
    { fontSize: 20, lyricsMode: 'open' },
  );
  assert.equal(pipCore.normalizePreferences({ lyricsMode: 'sync' }).lyricsMode, 'open');
});

test('font size controls move in readable two-pixel steps', () => {
  assert.equal(pipCore.adjustFontSize(20, 1), 22);
  assert.equal(pipCore.adjustFontSize(20, -1), 18);
  assert.equal(pipCore.adjustFontSize(32, 1), 32);
  assert.equal(pipCore.adjustFontSize(14, -1), 14);
});

test('lyrics can be pinned open or hidden', () => {
  assert.equal(pipCore.shouldHideLyrics('hidden'), true);
  assert.equal(pipCore.shouldHideLyrics('open'), false);
  assert.equal(pipCore.shouldHideLyrics('sync'), false);
});

test('seeks just before a timed lyric and clamps the beginning of a track', () => {
  assert.equal(pipCore.getLyricSeekTime(42.25), 41.75);
  assert.equal(pipCore.getLyricSeekTime(0.2), 0);
  assert.equal(pipCore.getLyricSeekTime(10, 1.25), 8.75);
  assert.equal(pipCore.getLyricSeekTime('not-a-time'), null);
  assert.equal(pipCore.getLyricSeekTime(-1), null);
});

test('detects a new track identity without treating initial render as a change', () => {
  assert.equal(pipCore.hasTrackChanged(
    { title: 'First', artist: 'Artist' },
    { title: 'Second', artist: 'Artist' },
  ), true);
  assert.equal(pipCore.hasTrackChanged(
    { title: 'First', artist: 'Artist' },
    { title: 'First', artist: 'Artist' },
  ), false);
  assert.equal(pipCore.hasTrackChanged(null, { title: 'First', artist: 'Artist' }), false);
  assert.equal(pipCore.hasTrackChanged(
    { title: 'Plex Music', artist: '' },
    { title: 'First', artist: 'Artist' },
  ), false);
});

test('formats playback time and signatures deterministically', () => {
  assert.equal(pipCore.formatTime(76.9), '1:16');
  assert.equal(pipCore.formatTime(0), '0:00');
  assert.equal(pipCore.hashText('same line'), pipCore.hashText('same line'));
  assert.notEqual(pipCore.hashText('same line'), pipCore.hashText('changed line'));

  const snapshot = {
    mode: 'timed',
    emptyState: 'waiting',
    activeIndex: 0,
    lines: [{ active: true, empty: false, seekable: true, startTime: 12, text: 'Line' }],
  };
  const changedActiveLine = {
    ...snapshot,
    activeIndex: -1,
    lines: [{ ...snapshot.lines[0], active: false }],
  };
  assert.notEqual(
    pipCore.getLyricsSnapshotSignature(snapshot),
    pipCore.getLyricsSnapshotSignature(changedActiveLine),
  );
});
