((root) => {
  const FONT_SIZE_MIN = 14;
  const FONT_SIZE_MAX = 32;
  const FONT_SIZE_STEP = 2;
  const LYRIC_SEEK_LEAD_SECONDS = 0.5;
  const DEFAULT_PREFERENCES = Object.freeze({
    fontSize: 20,
    lyricsMode: 'open',
    controlsMode: 'auto',
    djEnabled: false,
    djFrequency: 'every',
    djTimeChecks: true,
  });
  const LYRICS_MODES = new Set(['open', 'hidden']);
  const CONTROLS_MODES = new Set(['auto', 'minimal', 'hidden']);

  function clamp(number, min, max) {
    return Math.min(max, Math.max(min, number));
  }

  function cleanText(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) {
      return '0:00';
    }
    const wholeSeconds = Math.floor(seconds);
    const minutes = Math.floor(wholeSeconds / 60);
    const remainingSeconds = wholeSeconds % 60;
    return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
  }

  function hashText(text) {
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) {
      hash = ((hash << 5) - hash + text.charCodeAt(index)) | 0;
    }
    return hash >>> 0;
  }

  function getLyricsSnapshotSignature(snapshot) {
    return [
      snapshot.mode,
      snapshot.emptyState || '',
      snapshot.activeIndex,
      snapshot.lines.length,
      snapshot.lines.map((line) => `${line.active ? 1 : 0}:${line.empty ? 1 : 0}:${line.seekable ? 1 : 0}:${Number.isFinite(line.startTime) ? Math.round(line.startTime * 1000) : ''}:${hashText(line.text)}`).join(','),
    ].join('|');
  }

  function normalizePreferences(value) {
    const source = value && typeof value === 'object' ? value : {};
    const parsedFontSize = Number(source.fontSize);
    const fontSize = Number.isFinite(parsedFontSize)
      ? clamp(Math.round(parsedFontSize), FONT_SIZE_MIN, FONT_SIZE_MAX)
      : DEFAULT_PREFERENCES.fontSize;

    let lyricsMode = LYRICS_MODES.has(source.lyricsMode)
      ? source.lyricsMode
      : DEFAULT_PREFERENCES.lyricsMode;

    // Migrate the brief development builds that stored independent booleans.
    if (!source.lyricsMode && source.lyricsCollapsed === true) {
      lyricsMode = 'hidden';
    }

    const controlsMode = CONTROLS_MODES.has(source.controlsMode) ? source.controlsMode : 'auto';
    // A hidden controller must always leave lyrics visible.
    if (controlsMode === 'hidden') lyricsMode = 'open';
    return { fontSize, lyricsMode, controlsMode, djEnabled: source.djEnabled === true,
      djFrequency: ['every', 'few', 'authored'].includes(source.djFrequency) ? source.djFrequency : 'every',
      djTimeChecks: source.djTimeChecks !== false };
  }

  function adjustFontSize(fontSize, direction) {
    const normalized = normalizePreferences({ fontSize }).fontSize;
    return clamp(
      normalized + (direction < 0 ? -FONT_SIZE_STEP : FONT_SIZE_STEP),
      FONT_SIZE_MIN,
      FONT_SIZE_MAX,
    );
  }

  function shouldHideLyrics(lyricsMode) {
    return lyricsMode === 'hidden';
  }

  function getLyricSeekTime(startTime, leadSeconds = LYRIC_SEEK_LEAD_SECONDS) {
    const parsedStartTime = Number(startTime);
    const parsedLeadSeconds = Number(leadSeconds);
    if (!Number.isFinite(parsedStartTime) || parsedStartTime < 0) {
      return null;
    }
    const lead = Number.isFinite(parsedLeadSeconds) && parsedLeadSeconds > 0
      ? parsedLeadSeconds
      : 0;
    return Math.max(0, parsedStartTime - lead);
  }

  function getPlaybackKey(snapshot) {
    return `${cleanText(snapshot && snapshot.title).toLocaleLowerCase()}|${cleanText(snapshot && snapshot.artist).toLocaleLowerCase()}`;
  }

  function hasTrackChanged(previousSnapshot, currentSnapshot) {
    if (!previousSnapshot || !currentSnapshot) {
      return false;
    }
    const previousKey = getPlaybackKey(previousSnapshot);
    const currentKey = getPlaybackKey(currentSnapshot);
    return Boolean(previousKey && previousKey !== '|'
      && previousKey !== 'plex music|'
      && currentKey && currentKey !== '|'
      && currentKey !== 'plex music|'
      && previousKey !== currentKey);
  }

  const api = Object.freeze({
    DEFAULT_PREFERENCES,
    FONT_SIZE_MAX,
    FONT_SIZE_MIN,
    FONT_SIZE_STEP,
    LYRIC_SEEK_LEAD_SECONDS,
    adjustFontSize,
    clamp,
    cleanText,
    formatTime,
    getLyricsSnapshotSignature,
    getLyricSeekTime,
    hasTrackChanged,
    hashText,
    normalizePreferences,
    shouldHideLyrics,
  });

  root.PlexLyricsPipCore = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
