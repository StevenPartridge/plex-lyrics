((root) => {
  const STORAGE_KEY = 'plexLyricsPipDjText';
  const VOICE_STORAGE_KEY = 'plexLyricsPipDjVoice';
  const TIME_STORAGE_KEY = 'plexLyricsPipDjTimeBoundary';
  const RANDOM_VOICE = 'random';
  const RANDOM_BUILT_IN = 'kokoro:random';
  const SYSTEM_AUTO = 'system:auto';
  const READY_MS = 250;
  const START_SECONDS = 0.1;
  const PRELOAD_SECONDS = 30;
  const INTRO_SONG_INTERVAL = 3;
  const MAX_TEXT = 500;
  const PREVIEW_VOLUME = 0.6;
  const MUTED_PREVIEW_NOTICE = 'Plex is muted or at zero volume. Unmute or raise its volume to hear previews.';
  const VOICE_SAMPLE = "Here's the next song. Settle in, turn it up, and enjoy the music.";
  const normalize = (value) => String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

  // These stock Apple voices are deliberately stylized, including the Eloquence characters.
  const characterNames = new Set(['albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos',
    'eddy', 'flo', 'fred', 'good news', 'grandma', 'grandpa', 'jester', 'junior', 'kathy', 'organ',
    'ralph', 'reed', 'rocko', 'sandy', 'shelley', 'superstar', 'trinoids', 'whisper', 'wobble', 'zarvox']);
  const voiceKey = (item) => item.voiceURI || JSON.stringify([item.name, item.lang]);
  const voiceLanguage = (item) => String(item.lang || '').replace(/_/g, '-').toLowerCase();
  const characterVoice = (item) => characterNames.has(normalize(item.name).split(' (')[0]);
  const voiceQuality = (item) => {
    const label = `${item.name} ${item.voiceURI || ''}`;
    return /\bpremium\b/i.test(label) ? 2 : /\benhanced\b/i.test(label) ? 1 : 0;
  };
  const voiceFamily = (item) => /com\.apple\./i.test(item.voiceURI || '')
    ? JSON.stringify([normalize(item.name).replace(/\s*\((enhanced|premium)\)$/, ''), voiceLanguage(item)])
    : voiceKey(item);

  function keyFor(kind, song) {
    if (!['song', 'artist'].includes(kind)) return null;
    const artist = normalize(song?.artist);
    const title = normalize(song?.title);
    if (!artist || (kind === 'song' && (!title || title === 'plex music'))) return null;
    return JSON.stringify(kind === 'song' ? ['song', artist, title] : ['artist', artist]);
  }

  function readEntries(storage) {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return new Map();
    const saved = JSON.parse(raw);
    if (saved?.version !== 1 || !Array.isArray(saved.entries)) throw new Error('Invalid DJ library');
    const entries = new Map();
    for (const entry of saved.entries) {
      const key = keyFor(entry?.kind, entry);
      if (!key || typeof entry.text !== 'string' || !entry.text.trim() || entry.text.length > MAX_TEXT) {
        throw new Error('Invalid DJ entry');
      }
      entries.set(key, entry);
    }
    return entries;
  }

  function create(hostWindow, pipWindow, source, onChange = () => {}) {
    const synth = pipWindow.speechSynthesis;
    const content = root.PlexLyricsPipDjContent;
    const deck = content.createDeck(() => hostWindow.Math.random());
    const previewDeck = content.createDeck(() => hostWindow.Math.random());
    const songDeck = content.createSongDeck(() => hostWindow.Math.random());
    const previewSongDeck = content.createSongDeck(() => hostWindow.Math.random());
    const now = () => hostWindow.performance.now();
    let entries = new Map();
    let error = '';
    let speechNotice = '';
    let voice = null;
    let localVoices = [];
    let preferredVoice = '';
    let previousSongVoice = '';
    let previousPreviewVoice = '';
    let observedSong = null;
    let previousSong = null;
    let lastTimeBoundary = 0;
    let enabled = false;
    let frequency = 'every';
    let timeChecks = true;
    let songSequence = 0;
    let lastIntroSequence = null;
    let closed = false;
    let timer = null;
    let stopObserving = null;
    let previousKey = null;
    let candidate = null;
    let active = null;
    let previewRun = null;
    let preloadAbort = null;
    let preloadRunning = false;
    let preloadSong = null;
    let preloadNearEnd = false;
    let preloadRound = 0;
    let upcomingSong = null;
    let upcomingCheckedAt = -Infinity;
    let preloadUpcomingKey = null;
    let preparedVoice = null;
    let watchUntil = 0;
    const read = () => source.getDjPlaybackSnapshot();
    const songKey = (song) => keyFor('song', song);
    const usable = (song) => Boolean(song?.element && songKey(song) && Number.isFinite(song.currentTime)
      && song.currentTime >= 0 && !song.paused
      && !song.ended && !song.seeking && !song.muted && song.volume > 0);
    const same = (a, b) => Boolean(a && b && songKey(a) === songKey(b)
      && a.element === b.element && a.mediaSource === b.mediaSource);
    const emit = () => { if (!closed) onChange(); };
    const speech = root.PlexLyricsPipSpeech?.create(hostWindow, pipWindow, emit);
    const builtInVoices = speech?.voices || [];
    const availableVoices = () => [...builtInVoices, ...localVoices];
    const busySpeech = () => Boolean(synth?.speaking || synth?.pending || synth?.paused);
    const randomMode = () => [RANDOM_VOICE, RANDOM_BUILT_IN].includes(preferredVoice);
    const reservedChoice = () => [RANDOM_VOICE, RANDOM_BUILT_IN, SYSTEM_AUTO].includes(preferredVoice);
    const language = String(hostWindow.navigator?.language || 'en').replace(/_/g, '-').toLowerCase().split('-')[0];
    const matchesLanguage = (item) => voiceLanguage(item).split('-')[0] === language;

    function narrationVoices() {
      const ordinary = localVoices.filter((item) => !characterVoice(item));
      const available = ordinary.length ? ordinary : localVoices;
      const matching = available.filter(matchesLanguage);
      // The list is quality-sorted, so keep the best installed variant of each Apple speaker.
      const families = new Set();
      return (matching.length ? matching : available).filter((item) => {
        const family = voiceFamily(item);
        if (families.has(family)) return false;
        families.add(family);
        return true;
      });
    }

    function rememberSong(song) {
      if (!songKey(song) || songKey(song) === songKey(observedSong)) return;
      previousSong = observedSong;
      observedSong = { title: song.title, artist: song.artist };
      songSequence++;
      return true;
    }

    function contextFor(song) {
      const current = songKey(song) ? { title: song.title, artist: song.artist } : null;
      const previous = current ? (songKey(song) === songKey(observedSong) ? previousSong : observedSong) : null;
      return { current, previous };
    }

    function storedTimeBoundary() {
      try {
        const value = Number(hostWindow.localStorage.getItem(TIME_STORAGE_KEY));
        return Number.isFinite(value) ? value : 0;
      } catch (ignored) { return 0; }
    }

    function claimTimeBoundary(boundary) {
      lastTimeBoundary = Math.max(lastTimeBoundary, storedTimeBoundary(), boundary);
      try { hostWindow.localStorage.setItem(TIME_STORAGE_KEY, String(lastTimeBoundary)); }
      catch (ignored) { /* Keep the in-session limit when local storage is unavailable. */ }
    }

    function timePlan(forPreview, readyOnly = false) {
      if (!timeChecks) return null;
      const clock = content.timeCheck(new (hostWindow.Date || Date)());
      if (!clock || (!forPreview && Math.max(lastTimeBoundary, storedTimeBoundary()) >= clock.boundary)) return null;
      const selected = hostWindow.Math.random() < 0.5;
      return { boundary: clock.boundary,
        text: selected ? clock.lines[readyOnly ? 0 : Math.floor(hostWindow.Math.random() * clock.lines.length)] : '' };
    }

    function load() {
      try { entries = readEntries(hostWindow.localStorage); error = ''; }
      catch (ignored) { entries = new Map(); error = 'DJ library unavailable. Existing data has been kept.'; }
    }
    function loadVoices() {
      localVoices = [];
      try {
        localVoices = [...new Map(Array.from(synth?.getVoices() || [])
          .filter((item) => item.localService === true).map((item) => [voiceKey(item), item])).values()];
      }
      catch (ignored) { /* Voice enumeration can be blocked by browser policy. */ }
      localVoices.sort((a, b) => Number(matchesLanguage(b)) - Number(matchesLanguage(a))
        || Number(characterVoice(a)) - Number(characterVoice(b)) || voiceQuality(b) - voiceQuality(a)
        || Number(Boolean(b.default)) - Number(Boolean(a.default))
        || a.name.localeCompare(b.name) || a.lang.localeCompare(b.lang) || voiceKey(a).localeCompare(voiceKey(b)));
      const retainRandom = randomMode() && voice && Boolean(voice.builtIn) === (preferredVoice === RANDOM_BUILT_IN);
      const selected = retainRandom ? voiceKey(voice) : preferredVoice;
      const systemOnly = [SYSTEM_AUTO, RANDOM_VOICE].includes(preferredVoice);
      voice = availableVoices().find((item) => voiceKey(item) === selected)
        || (systemOnly ? null : builtInVoices[0]) || narrationVoices()[0] || null;
      emit();
    }
    function loadVoiceChoice() {
      try { preferredVoice = hostWindow.localStorage.getItem(VOICE_STORAGE_KEY) || ''; }
      catch (ignored) { preferredVoice = ''; }
      speechNotice = '';
    }
    function setVoice(value) {
      if (closed) return;
      if (typeof value !== 'string' || (value && ![RANDOM_VOICE, RANDOM_BUILT_IN, SYSTEM_AUTO].includes(value)
        && !availableVoices().some((item) => voiceKey(item) === value))) {
        throw new Error('Choose an available local voice.');
      }
      hostWindow.localStorage.setItem(VOICE_STORAGE_KEY, value);
      preferredVoice = value;
      preparedVoice = null;
      speechNotice = '';
      stopPreview();
      if (active?.preparing) finish(false);
      loadVoices(); // Active speech keeps its voice; this choice applies to the next intro.
      warmVoice();
    }
    load();
    loadVoiceChoice();
    loadVoices();
    rememberSong(read());
    synth?.addEventListener('voiceschanged', loadVoices);
    const storageChanged = (event) => {
      if (event.key === STORAGE_KEY || event.key === null) { load(); if (enabled) warmVoice(); emit(); }
      if (event.key === VOICE_STORAGE_KEY || event.key === null) {
        preparedVoice = null;
        loadVoiceChoice(); stopPreview();
        if (active?.preparing) finish(false);
        loadVoices(); if (enabled) warmVoice();
      }
    };
    hostWindow.addEventListener('storage', storageChanged);

    function randomVoice(previous) {
      const pool = preferredVoice === RANDOM_BUILT_IN ? builtInVoices : narrationVoices();
      const different = pool.filter((item) => voiceFamily(item) !== previous);
      const choices = different.length ? different : pool;
      return choices[Math.floor(hostWindow.Math.random() * choices.length)] || null;
    }

    function warmVoice() {
      preloadAbort?.abort();
      preloadSong = null;
      preloadNearEnd = false;
      preloadRound++;
      upcomingCheckedAt = -Infinity;
      // System voices need no warmup; reserve them only at an eligible boundary.
      if (preferredVoice === RANDOM_VOICE) return;
      reserveAutomaticVoice();
      if (!preparedVoice?.builtIn) return;
      const choice = preferredVoice;
      void speech.warm().catch(() => {
        if (!closed && choice === preferredVoice) { speechNotice = 'Built-in voice unavailable. Try again or choose a system voice.'; emit(); }
      });
      if (enabled) preloadFor(read(), false);
    }

    function upcomingFor(song) {
      if (!enabled || !songKey(song)) return null;
      if (now() - upcomingCheckedAt < 500) return upcomingSong;
      upcomingCheckedAt = now();
      let next = null;
      try { next = source.getDjUpcomingSnapshot?.(); } catch (ignored) { /* Plex state may be rerendering. */ }
      upcomingSong = songKey(next) ? { title: next.title, artist: next.artist } : null;
      return upcomingSong;
    }

    function savedFor(song) {
      return entries.get(songKey(song)) || entries.get(keyFor('artist', song));
    }

    function transitionTexts(song, previous) {
      const entry = savedFor(song);
      const story = !entry && songDeck.get(song);
      return entry || story ? [content.composeTransition({ current: song, previous }, (entry || story).text)]
        : deck.preloadTransitions({ current: song, previous }, 3);
    }

    function preloadFor(song, nearEnd, next = upcomingFor(song)) {
      if (!preparedVoice?.builtIn || !speech.preload || closed || !enabled) return;
      // The end-of-song check is a refill opportunity, never a deadline for ongoing work.
      if (nearEnd && same(preloadSong, song) && songKey(next) === preloadUpcomingKey
        && preloadRunning && !preloadAbort?.signal.aborted) {
        return;
      }
      preloadAbort?.abort();
      preloadAbort = new AbortController();
      const signal = preloadAbort.signal;
      const lead = voiceKey(preparedVoice);
      preloadSong = song;
      preloadUpcomingKey = songKey(next);
      preloadNearEnd = nearEnd;
      preloadRunning = true;
      const generic = content.preloadTexts(null);
      const offset = (preloadRound - 1) % generic.length;
      const songTexts = songDeck.preloadTexts(song);
      // Unknown successors can use outgoing-song stories or reusable generic links.
      // Prepare both immediately, while the current song is still playing.
      const upcoming = songTexts.length ? songTexts : deck.preloadTexts(song, 3);
      // Prepare useful predictions before optional generic speech, within the same cache budget.
      // Album batches reserve room for four raw successors, current, clock, two saved and two generics.
      // One exact queued link is sufficient there; uncatalogued batches can rotate three ready links.
      const priority = next ? transitionTexts(next, song).slice(0, songTexts.length ? 1 : 3) : [];
      const texts = [...priority, ...upcoming];
      const remaining = nearEnd ? (song.duration - song.currentTime) / (song.playbackRate || 1) : 0;
      const clock = timeChecks && content.timeCheck(new (hostWindow.Date || Date)(
        (hostWindow.Date || Date).now() + Math.max(0, remaining) * 1000));
      if (clock && Math.max(lastTimeBoundary, storedTimeBoundary()) < clock.boundary) {
        const predicted = songDeck.preloadSongs(song)[0];
        const clockText = next ? priority[0] : predicted ? transitionTexts(predicted, song)[0] : upcoming[0] || generic[offset];
        texts.push(`${clock.lines[0]} ${clockText}`);
      }
      texts.push(...[...entries.values()].slice(-2).map((entry) => entry.text));
      texts.push(...[...generic.slice(offset), ...generic.slice(0, offset)].slice(0, upcoming.length ? 2 : 3));
      // Keep four authored successors useful when the queue is absent, including short interludes.
      let prior = song;
      for (const predicted of songDeck.preloadSongs(song)) {
        texts.push(...transitionTexts(predicted, prior).slice(0, 1));
        prior = predicted;
      }
      // A small bounded batch leaves room for contextual clips and foreground previews.
      void speech.warm().then(() => {
        if (!signal.aborted && !closed && enabled) return speech.preload([...new Set(texts)].slice(0, 12), lead, signal);
      }).catch(() => {}).finally(() => {
        if (preloadAbort?.signal === signal) preloadRunning = false;
      });
    }

    function reserveAutomaticVoice() {
      if (!randomMode()) preparedVoice = voice;
      else {
        preparedVoice = availableVoices().find((item) => preparedVoice
          && voiceKey(item) === voiceKey(preparedVoice) && Boolean(item.builtIn) === (preferredVoice === RANDOM_BUILT_IN))
          || randomVoice(previousSongVoice);
      }
    }

    function setListeningPreferences(next = {}) {
      if (closed) return;
      const nextFrequency = ['every', 'few', 'authored'].includes(next.djFrequency) ? next.djFrequency : 'every';
      const nextTimeChecks = next.djTimeChecks !== false;
      if (frequency === nextFrequency && timeChecks === nextTimeChecks) return;
      frequency = nextFrequency;
      timeChecks = nextTimeChecks;
      // A queued clip must not speak an old clock choice or bypass a new listening rule.
      if (active && !active.heard) finish();
      candidate = null; // Preference changes never retry the song already in progress.
      if (enabled) warmVoice();
      emit();
    }

    function cancelRunSpeech(run) {
      try {
        if (run.utterance.voice.builtIn) run.stopAudio?.();
        else synth?.cancel();
      } catch (ignored) { /* The audio device or PiP may already be closing. */ }
    }

    function stopPreview(cancel = true) {
      const run = previewRun;
      if (!run) return;
      previewRun = null;
      clearRun(run);
      if (cancel) cancelRunSpeech(run);
      emit();
    }

    function stopDraftPreview() {
      if (previewRun?.kind === 'draft') stopPreview();
    }

    function previewVolume() {
      // An actual media element makes volume meaningful even with missing metadata or paused music.
      // Without one (or with a non-finite reading), use a moderate, deterministic level.
      const song = read();
      if (!song?.element) return PREVIEW_VOLUME;
      if (song.muted) return 0;
      return Number.isFinite(song.volume) ? Math.min(1, Math.max(0, song.volume)) : PREVIEW_VOLUME;
    }

    function previewPlaybackChanged(type) {
      if (!previewRun) return;
      if (['user', 'seeking', 'play', 'pause'].includes(type)) stopPreview();
      else if (type === 'volumechange' && previewVolume() === 0) {
        speechNotice = MUTED_PREVIEW_NOTICE;
        stopPreview();
      }
    }

    function canPreview() {
      return Boolean(!closed && !pipWindow.closed && (previewRun || (!active && voice
        && (voice.builtIn || pipWindow.SpeechSynthesisUtterance) && !busySpeech())));
    }

    function preview(kind = 'intro', text) {
      if (previewRun) { if (previewRun.kind === kind) stopPreview(); return; }
      if (kind === 'draft' && (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT)) {
        speechNotice = 'Enter draft text between 1 and 500 characters to hear it.';
        emit(); return;
      }
      if (!canPreview()) return;
      let plan;
      let utterance;
      try {
        const volume = previewVolume();
        if (volume === 0) {
          speechNotice = MUTED_PREVIEW_NOTICE;
          emit(); return;
        }
        if (randomMode()) voice = randomVoice(previousPreviewVoice || previousSongVoice);
        if (!voice) return;
        plan = kind === 'draft' ? { text } : kind === 'voice' ? { text: VOICE_SAMPLE }
          : scriptFor(source.getNowPlayingSnapshot(), true);
        if (!plan) return;
        utterance = prepareUtterance(plan.text, voice, volume);
      } catch (ignored) { return; }
      speechNotice = '';
      const run = { preview: true, kind, utterance, commit: plan.commit };
      previewRun = run;
      // DJ-off previews still observe native Plex transport/seek and mute changes.
      if (!enabled) run.stopObserving = source.observeDjPlayback(previewPlaybackChanged);
      run.watchdog = hostWindow.setTimeout(() => endSpeech(run), 45000);
      if (voice.builtIn) prepareSpeech(run);
      else speak(run);
      if (kind !== 'draft') previousPreviewVoice = voiceFamily(utterance.voice);
    }

    function clearRun(run) {
      run.abort?.abort();
      run.stopObserving?.();
      hostWindow.clearTimeout(run.deadline);
      hostWindow.clearTimeout(run.watchdog);
      run.utterance.onstart = run.utterance.onend = run.utterance.onerror = null;
    }

    function finish(resume = true, cancelSpeech = true) {
      const run = active;
      if (!run) return;
      active = null;
      clearRun(run);
      if (cancelSpeech) cancelRunSpeech(run);
      const current = read();
      if (resume && run.ownsPause && same(run.song, current) && current.paused && !current.ended && !current.seeking
        && Math.abs(current.currentTime - run.pauseTime) < 0.1) {
        try { Promise.resolve(current.element.play()).catch(() => {}); } catch (ignored) { /* User can resume. */ }
      }
      emit();
    }

    function skipIntro() {
      // Release only this automatic run. Preview Stop and future listening rules are independent.
      finish();
    }

    function interrupt() {
      // The user's transport or seek action owns what happens next.
      finish(false);
      stopPreview();
      candidate = null;
      preloadAbort?.abort();
      preloadSong = null;
    }

    function scriptFor(song, forPreview = false, readyOnly = false) {
      const entry = !forPreview && savedFor(song);
      const pool = forPreview ? previewDeck : deck;
      const songPool = forPreview ? previewSongDeck : songDeck;
      const hasCurated = !entry && songPool.has(song);
      const clock = timePlan(forPreview, readyOnly);
      const compose = (text) => clock?.text ? `${clock.text} ${text}` : text;
      const accept = (text) => !readyOnly || Boolean(speech.ready(compose(text), voiceKey(voice)));
      const context = contextFor(song);
      const bridge = (text) => forPreview ? text : content.composeTransition(context, text);
      // Rich links win when ready. Standalone stories remain a safe cache fallback after a skip.
      const curated = hasCurated && (songPool.get(song, (text) => accept(bridge(text))) || songPool.get(song, accept));
      const generic = !entry && !hasCurated && (forPreview ? pool.get(context, accept)
        : pool.get(context, (text, item) => item.category === 'link' && accept(text))
          || pool.get(context, (text, item) => item.category === 'incoming' && accept(text))
          || pool.get(context, accept));
      const body = entry?.text || curated?.text;
      const text = body ? accept(bridge(body)) ? bridge(body) : accept(body) ? body : null : generic?.text;
      if (!text) return null;
      return { text: compose(text), commit: curated?.commit || generic?.commit,
        timeBoundary: !forPreview ? clock?.boundary : null };
    }

    function prepareUtterance(text, lead, volume) {
      const utterance = lead.builtIn ? { text } : new pipWindow.SpeechSynthesisUtterance(text);
      utterance.voice = lead;
      utterance.lang = lead.lang;
      utterance.volume = Math.min(1, Math.max(0, volume));
      return utterance;
    }

    function isCurrentRun(run) {
      return run.preview ? previewRun === run : active === run;
    }

    function endSpeech(run, cancelSpeech = true, resume = true) {
      if (!isCurrentRun(run)) return;
      if (run.preview) stopPreview(cancelSpeech);
      else finish(resume, cancelSpeech);
    }

    function prepareSpeech(run) {
      run.preparing = true;
      run.abort = new AbortController();
      run.deadline = hostWindow.setTimeout(() => {
        if (!isCurrentRun(run)) return;
        speechNotice = 'Speech preparation took too long. Try again.';
        endSpeech(run, false, false);
      }, 30000);
      void speech.prepare(run.utterance.text, voiceKey(run.utterance.voice), run.abort.signal).then((clip) => {
        if (!isCurrentRun(run) || closed || pipWindow.closed) return;
        hostWindow.clearTimeout(run.deadline);
        if (!clip.canPlay()) {
          speechNotice = 'Audio playback is blocked. Use Test voice to enable it.';
          endSpeech(run, false, false); return;
        }
        run.clip = clip;
        run.preparing = false;
        speak(run);
      }).catch(() => {
        if (!isCurrentRun(run)) return;
        speechNotice = 'Built-in speech could not be prepared. Music kept playing. Try again or choose a system voice.';
        endSpeech(run, false, false);
      });
      emit();
    }

    function speak(run) {
      if (!isCurrentRun(run)) return;
      if (closed || pipWindow.closed) { endSpeech(run, true, false); return; }
      if (run.preview) {
        // Preparation can take seconds: sample Plex again immediately before playback.
        run.utterance.volume = previewVolume();
        if (run.utterance.volume === 0) {
          speechNotice = MUTED_PREVIEW_NOTICE;
          endSpeech(run, false, false); return;
        }
      }
      if (!run.preview) {
        const current = read();
        if (!enabled || !same(run.song, current) || !current.paused || current.seeking || current.ended
          || Math.abs(current.currentTime - run.pauseTime) >= 0.1) {
          endSpeech(run, true, false); return;
        }
      }
      // Leave speech queued by another caller alone.
      if (busySpeech()) { endSpeech(run, false); return; }
      const utterance = run.utterance;
      run.started = now();
      let ended = false;
      const expire = (message = 'Voice did not start. Try another voice or restart the browser.') => {
        if (!isCurrentRun(run) || run.utterance !== utterance || ended) return;
        speechNotice = message;
        endSpeech(run);
      };
      const readyMs = run.preview ? 5000 : READY_MS;
      run.deadline = hostWindow.setTimeout(expire, readyMs);
      utterance.onstart = () => {
        if (!isCurrentRun(run) || run.utterance !== utterance || ended || run.heard) return;
        if (closed || pipWindow.closed || (!run.preview && (!enabled || !same(run.song, read())))
          || now() - run.started >= readyMs) {
          expire(); return;
        }
        hostWindow.clearTimeout(run.deadline);
        run.heard = true;
        run.commit?.();
        if (!run.preview) {
          lastIntroSequence = run.sequence;
          previousSongVoice = voiceFamily(utterance.voice);
          preparedVoice = null;
          if (run.timeBoundary) claimTimeBoundary(run.timeBoundary);
        }
      };
      utterance.onerror = () => expire('The browser could not play this voice. Try another voice.');
      utterance.onend = () => {
        if (!isCurrentRun(run) || run.utterance !== utterance || ended) return;
        ended = true;
        hostWindow.clearTimeout(run.deadline);
        utterance.onstart = utterance.onend = utterance.onerror = null;
        endSpeech(run, !run.preview);
      };
      try {
        if (run.clip) {
          const stop = run.clip.play({ volume: utterance.volume,
            onstart: () => utterance.onstart?.(), onend: () => utterance.onend?.() });
          if (isCurrentRun(run)) run.stopAudio = stop;
          else stop();
        }
        else synth.speak(utterance);
        emit();
      }
      catch (ignored) { expire(); }
    }

    function begin(song) {
      // Gate before drawing scripts, selecting a speaker, or considering the local clock.
      if (frequency === 'few' && lastIntroSequence !== null
        && songSequence - lastIntroSequence < INTRO_SONG_INTERVAL) return;
      if (frequency === 'authored' && !entries.has(songKey(song))
        && !entries.has(keyFor('artist', song)) && !songDeck.has(song)) return;
      if (!usable(song) || song.currentTime > START_SECONDS || !voice
        || (!voice.builtIn && !pipWindow.SpeechSynthesisUtterance) || error || previewRun || busySpeech()) return;
      let plan;
      let utterance;
      try {
        if (randomMode()) { reserveAutomaticVoice(); voice = preparedVoice; }
        if (!voice) return;
        plan = scriptFor(song, false, Boolean(voice.builtIn));
        if (!plan) {
          if (voice.builtIn) { speechNotice = 'Intro was not ready at the start. Music kept playing.'; emit(); }
          return;
        }
        utterance = prepareUtterance(plan.text, voice, song.volume);
      } catch (ignored) { return; }
      const clip = voice.builtIn ? speech.ready(plan.text, voiceKey(voice)) : null;
      if (voice.builtIn && !clip?.canPlay()) {
        speechNotice = 'Audio playback is blocked. Use Test voice to enable it.'; emit(); return;
      }
      // Recheck immediately before taking ownership of a pause. Never await work here.
      const current = read();
      if (!same(song, current) || !usable(current) || current.currentTime > START_SECONDS) return;
      const run = { song: current, sequence: songSequence, utterance, clip, commit: plan.commit, timeBoundary: plan.timeBoundary,
        pauseTime: current.currentTime, ownsPause: true };
      speechNotice = '';
      active = run;
      // Bound missing completion events without holding music indefinitely.
      run.watchdog = hostWindow.setTimeout(() => { if (active === run) finish(); }, 45000);
      try {
        current.element.pause();
        if (active !== run) return;
        if (!read().paused) { finish(); return; }
        speak(run);
      } catch (ignored) { if (active === run) finish(); }
    }

    function tick() {
      hostWindow.clearTimeout(timer);
      timer = null;
      if (closed || pipWindow.closed) return;
      const song = read();
      const trackChanged = rememberSong(song);
      if (!enabled) return;
      const key = songKey(song);
      if (active && (!same(active.song, song) || !song.paused || song.seeking)) finish(false);
      if (active && (song.muted || song.volume === 0)) finish();
      if (key && key !== previousKey) {
        // Metadata can arrive just before the media resets to the new track's beginning.
        candidate = { key, expires: now() + 1500 };
        previousKey = key;
      }
      if (candidate) {
        if (candidate.key !== key || now() >= candidate.expires) candidate = null;
        else if (usable(song) && song.currentTime <= START_SECONDS) {
          candidate = null;
          begin(song);
        } else if (usable(song) && song.duration - song.currentTime > 1.5) candidate = null;
      }
      const remaining = (song.duration - song.currentTime) / (song.playbackRate || 1);
      const nearEnd = song.duration > 0 && remaining <= 1.5;
      const fast = active || candidate || now() < watchUntil || (usable(song) && (nearEnd || song.currentTime <= 1.5));
      // The UI keeps its independent 500 ms clock; only DJ transition checks speed up.
      const delay = fast ? 50 : usable(song) && remaining > 1.5
        ? Math.min(500, Math.max(50, (remaining - 1.5) * 1000)) : 500;
      hostWindow.clearTimeout(timer); // pause/play can synchronously deliver another media event.
      timer = hostWindow.setTimeout(tick, delay);
      if (trackChanged) warmVoice();
      const next = usable(song) && preparedVoice?.builtIn ? upcomingFor(song) : null;
      if (usable(song) && preparedVoice?.builtIn && (!same(preloadSong, song) || songKey(next) !== preloadUpcomingKey
        || (!preloadNearEnd && Number.isFinite(remaining) && remaining >= 0 && remaining <= PRELOAD_SECONDS))) {
        preloadFor(song, Number.isFinite(remaining) && remaining >= 0 && remaining <= PRELOAD_SECONDS, next);
      }
    }

    function mediaChanged(type) {
      previewPlaybackChanged(type);
      if (type === 'user' || type === 'seeking') interrupt();
      if (['ended', 'emptied', 'loadedmetadata', 'playing'].includes(type)) watchUntil = now() + 1500;
      tick();
    }

    function setEnabled(value) {
      const next = value === true;
      if (!next) { stopPreview(); preloadAbort?.abort(); }
      if (closed || enabled === next) return;
      enabled = next;
      finish();
      hostWindow.clearTimeout(timer);
      timer = null;
      stopObserving?.();
      stopObserving = null;
      candidate = null;
      const song = read();
      rememberSong(song);
      previousKey = songKey(song); // Opening or enabling PiP never interrupts the current song.
      if (enabled) {
        loadVoices();
        warmVoice();
        stopObserving = source.observeDjPlayback(mediaChanged);
        tick();
      }
      emit();
    }

    function save(kind, song, text) {
      if (closed) return;
      stopDraftPreview();
      const key = keyFor(kind, song);
      const clean = String(text || '').trim();
      if (!key || clean.length > MAX_TEXT) throw new Error('Choose a song and keep the intro under 500 characters.');
      // Re-read before writing, preserving changes made in another Plex tab and refusing corrupt data.
      const next = readEntries(hostWindow.localStorage);
      if (clean) next.set(key, { kind, title: song.title || '', artist: song.artist, text: clean });
      else next.delete(key);
      hostWindow.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, entries: [...next.values()] }));
      entries = next;
      error = '';
      if (enabled) warmVoice();
      emit();
    }

    const textFor = (kind, song) => entries.get(keyFor(kind, song))?.text || '';

    return Object.freeze({
      setEnabled, setListeningPreferences, setVoice, preview: () => preview(), testVoice: () => preview('voice'),
      previewDraft: (text) => preview('draft', text), stopDraftPreview, skipIntro, textFor, update: tick, interrupt, save,
      status() {
        const song = source.getNowPlayingSnapshot();
        return {
          count: entries.size, error,
          builtInCount: content.entries.length + content.songCatalogues.reduce((count, catalogue) =>
            count + catalogue.songs.reduce((total, item) => total + item.texts.length, 0), 0),
          voice: voice?.name || '',
          voiceId: voice ? voiceKey(voice) : '',
          voiceLang: voice?.lang || '', speechNotice,
          speakingVoice: !(previewRun || active)?.preparing ? (previewRun || active)?.utterance.voice?.name || '' : '',
          preparing: Boolean((previewRun || active)?.preparing),
          voiceLoading: speech?.status() === 'loading',
          hasBuiltInVoices: builtInVoices.length > 0,
          introActive: Boolean(active),
          testingVoice: previewRun?.kind === 'voice',
          hearingDraft: previewRun?.kind === 'draft',
          canPreview: canPreview(), previewing: Boolean(previewRun),
          voices: availableVoices().map((item) => ({ id: voiceKey(item), name: item.name, lang: item.lang,
            builtIn: Boolean(item.builtIn), featured: Boolean(item.featured),
            quality: ['', 'Enhanced', 'Premium'][voiceQuality(item)], character: characterVoice(item),
            matchesLanguage: matchesLanguage(item) })),
          voiceChoice: reservedChoice() || availableVoices().some((item) => voiceKey(item) === preferredVoice)
            ? preferredVoice : '',
          voiceFallback: Boolean(preferredVoice && !reservedChoice()
            && !availableVoices().some((item) => voiceKey(item) === preferredVoice)),
          canEdit: Boolean(songKey(song)) && !error,
          songText: textFor('song', song),
          artistText: textFor('artist', song),
        };
      },
      close() {
        if (closed) return;
        closed = true;
        preloadAbort?.abort();
        enabled = false;
        stopObserving?.();
        hostWindow.clearTimeout(timer);
        synth?.removeEventListener('voiceschanged', loadVoices);
        hostWindow.removeEventListener('storage', storageChanged);
        stopPreview();
        finish();
        speech?.close();
        entries.clear();
      },
    });
  }

  const api = Object.freeze({ create, keyFor, STORAGE_KEY, VOICE_STORAGE_KEY, TIME_STORAGE_KEY, RANDOM_VOICE, READY_MS, START_SECONDS });
  root.PlexLyricsPipDj = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
