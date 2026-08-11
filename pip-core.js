((root) => {
  const FONT_SIZE_MIN = 14;
  const FONT_SIZE_MAX = 32;
  const FONT_SIZE_STEP = 2;
  const LYRIC_SEEK_LEAD_SECONDS = 0.5;
  const DEFAULT_PREFERENCES = Object.freeze({
    fontSize: 20,
    lyricsMode: 'open',
  });
  const LYRICS_MODES = new Set(['open', 'hidden']);

  function clamp(number, min, max) {
    return Math.min(max, Math.max(min, number));
  }

  function cleanText(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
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

    return { fontSize, lyricsMode };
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
    cleanText,
    getLyricSeekTime,
    hasTrackChanged,
    normalizePreferences,
    shouldHideLyrics,
  });

  root.PlexLyricsPipCore = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
