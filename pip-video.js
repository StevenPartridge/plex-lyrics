((root) => {
  const MIN_PLAYER_SIZE = 200;
  // The first cue includes loading both the isolated API and the embed.
  const CUE_TIMEOUT_MS = 20000;
  const FIRST_CHECK_MS = 4000;
  const START_TIMEOUT_MS = 10000;
  const BUFFER_TIMEOUT_MS = 15000;

  function isVisible(frame, pip) {
    // A cue may be hidden. Before scripted playback, check the real
    // iframe against the PiP viewport, including clipping on both axes.
    if (frame.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) return false;
    const rect = frame.getBoundingClientRect();
    if (rect.width < MIN_PLAYER_SIZE || rect.height < MIN_PLAYER_SIZE) return false;
    const width = Math.max(0, Math.min(rect.right, pip.innerWidth) - Math.max(rect.left, 0));
    const height = Math.max(0, Math.min(rect.bottom, pip.innerHeight) - Math.max(rect.top, 0));
    return width * height > rect.width * rect.height / 2;
  }

  function createPanel(doc, back) {
    const shell = doc.querySelector('.plc-pip-shell');
    const lyrics = doc.querySelector('.plc-lyrics-viewport');
    const panel = doc.createElement('section');
    panel.className = 'plc-video-panel';
    panel.setAttribute('aria-label', 'YouTube music video');
    const stage = doc.createElement('div');
    stage.className = 'plc-video-stage';
    const footer = doc.createElement('div');
    footer.className = 'plc-video-footer';
    const status = doc.createElement('span');
    status.setAttribute('role', 'status');
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = 'Return to Plex';
    button.addEventListener('click', back);
    footer.append(status, button);
    panel.append(stage, footer);
    shell.appendChild(panel);
    function show(visible) {
      const wasVisible = panel.style.visibility === 'visible';
      panel.inert = !visible;
      panel.style.visibility = visible ? 'visible' : 'hidden';
      // A hidden cue leaves the lyrics visible.
      if (!visible && !wasVisible) return;
      lyrics.inert = visible;
      lyrics.style.visibility = visible ? 'hidden' : '';
    }
    show(false);
    return {
      stage, show,
      get visible() { return !panel.inert; },
      message(text) { status.textContent = text || 'YouTube'; },
      fits() { return stage.clientWidth >= MIN_PLAYER_SIZE && stage.clientHeight >= MIN_PLAYER_SIZE; },
      remove() { show(false); panel.remove(); },
    };
  }

  function createQueuedPlayer(host, pip, callbacks) {
    function notify(event, video, reason) {
      callbacks[event]?.(video, reason);
    }

    let panel, player, video, timer;
    let phase = 'idle';
    let connected = false;
    let cued = false;
    let muted, volume, mediaState, lastTime;
    let currentTime = 0, duration = 0;
    let lastCueId;
    const observer = pip.ResizeObserver && new pip.ResizeObserver(checkSize);

    function discardFrame() {
      observer?.disconnect();
      player?.destroy();
      panel?.remove();
      player = panel = null;
      connected = false;
      muted = volume = undefined;
      lastCueId = undefined;
    }

    function clear() {
      if (phase === 'destroyed') return;
      host.clearTimeout(timer);
      // An ended or cued frame is silent and can retain its native user
      // activation. Remove a playing or unresolved frame before releasing Plex.
      if (phase === 'ended' || phase === 'ready') player?.command('park');
      else if (phase !== 'idle') discardFrame();
      panel?.show(false);
      video = null;
      cued = false;
      mediaState = lastTime = undefined;
      currentTime = duration = 0;
      phase = 'idle';
    }

    function exit(name, reason) {
      if (!video) return;
      const stopped = video;
      discardFrame();
      clear();
      notify(name, stopped, reason);
    }

    function schedule(ms, callback) {
      host.clearTimeout(timer);
      const current = video;
      timer = host.setTimeout(() => { if (video === current) callback(); }, ms);
    }

    function deadline(ms, reason = 'playback_timeout') {
      schedule(ms, () => exit('error', reason));
    }

    function startAttempt() {
      phase = 'starting';
      panel.message('');
      schedule(FIRST_CHECK_MS, () => checkStart(FIRST_CHECK_MS));
    }

    function checkStart(elapsed) {
      // A slow player can remain CUED or UNSTARTED for several seconds
      // after Play. Give it one more check, without sending Play again.
      if (elapsed < START_TIMEOUT_MS && [undefined, -1, 5].includes(mediaState)) {
        schedule(START_TIMEOUT_MS - elapsed, () => checkStart(START_TIMEOUT_MS));
        return;
      }
      // Buffering shares one deadline even if its first event arrived late.
      if (mediaState === 3) {
        panel.message('Buffering…');
        deadline(BUFFER_TIMEOUT_MS - elapsed, 'buffering_timeout');
      } else if (mediaState === 1 && muted === false && volume > 0) {
        // A first frame just before the deadline still needs a second clock sample.
        deadline(1000, 'startup_timeout');
      } else exit('error', 'startup_timeout');
    }

    function checkSize() {
      if (!video) return false;
      if (pip.document.hidden) exit('error', 'hidden');
      else if (!panel?.fits()) exit('error', 'size');
      else if (panel.visible && !isVisible(player.frame, pip)) exit('error', 'hidden');
      else return true;
      return false;
    }

    function emitReady() {
      if (phase !== 'cueing' || !connected || !cued) return;
      host.clearTimeout(timer);
      phase = 'ready';
      notify('ready', video);
    }

    function receive(event, info) {
      if (event === 'ready') {
        connected = true;
        emitReady();
        return;
      }
      if (event === 'error') {
        // Preserve the distinction between embedding restrictions and transient errors.
        exit('error', [100, 101, 150].includes(info) ? 'unplayable' : undefined);
        return;
      }
      if (event === 'blocked' && phase === 'starting') {
        phase = 'blocked';
        mediaState = lastTime = undefined;
        host.clearTimeout(timer);
        panel.message('Press Play in the YouTube video.');
        if (!checkSize()) return;
        notify('blocked', video);
        return;
      }
      // An anonymous PLAYING event cannot confirm a handoff, but a hidden
      // iframe must never play, even before the upload ID is available.
      if (event !== 'sample' || !info) return;
      const state = info.playerState;
      if (![-1, 0, 1, 2, 3, 5].includes(state)) return;
      if (state === 1 && !panel?.visible) {
        if (video) exit('error', 'hidden');
        else discardFrame();
        return;
      }
      if (!video || (panel.visible && !checkSize())) return;
      const id = root.PlexLyricsPipVideoLibrary.youtubeId(info.url);
      if (id !== video.id) {
        // A delayed end from a previous cue has no authority over this turn.
        // Actual playback of another upload must release the held recording.
        if (id && state === 1) exit('error');
        return;
      }
      if (typeof info.muted === 'boolean') muted = info.muted;
      if (Number.isFinite(info.volume)) volume = info.volume;
      if (Number.isFinite(info.currentTime)) currentTime = info.currentTime;
      if (Number.isFinite(info.duration)) duration = info.duration;
      // A click inside the cross-origin player is observable only when
      // this upload begins buffering or playing again.
      if (phase === 'blocked' && (state === 3 || state === 1)) startAttempt();
      if (phase === 'playing') {
        // A deliberate pause can last indefinitely. After resume only
        // clock progress can renew the deadline, even across buffering.
        if (state === 2) host.clearTimeout(timer);
        else if (mediaState === 2) deadline(12000);
      } else if (state !== mediaState) lastTime = undefined;
      mediaState = state;
      if (state === 5) {
        if (phase === 'playing') { exit('error'); return; }
        cued = true;
        emitReady();
        return;
      }
      if ((state === 1 || state === 3) &&
          (phase === 'cueing' || phase === 'ready')) { exit('error'); return; }
      if (state === 0 && phase === 'playing') {
        host.clearTimeout(timer);
        phase = 'ended';
        panel.show(false);
        notify('ended', video);
        return;
      }
      if (phase === 'starting' && mediaState === 1 && muted) {
        panel.message('Unmute the YouTube video for sound.');
      }
      if (mediaState !== 1 || !Number.isFinite(info.currentTime)) return;
      const previous = lastTime;
      lastTime = info.currentTime;
      if (previous === undefined || lastTime <= previous) return;
      if (phase === 'starting' && muted === false && volume > 0) {
        phase = 'playing';
        deadline(12000);
        panel.message('');
        notify('playing', video);
      } else if (phase === 'playing') deadline(12000);
    }

    function cue(next) {
      if (phase === 'destroyed' || (video === next && phase !== 'ended')) return;
      clear();
      if (!next) return;
      video = next;
      phase = 'cueing';
      if (typeof next?.id !== 'string' || !/^[\w-]{11}$/.test(next.id)) { exit('error'); return; }
      try {
        // Delayed deliveries cannot distinguish two consecutive occurrences of
        // the same upload. Give the new occurrence a distinct message source.
        if (lastCueId === next.id) discardFrame();
        lastCueId = next.id;
        panel ??= createPanel(pip.document, () => exit('returnToPlex'));
        observer?.observe(panel.stage);
        panel.message('');
        if (!checkSize()) return;
        deadline(CUE_TIMEOUT_MS, 'cue_timeout');
        if (player) player.command('cueVideoById', [{ videoId: next.id, startSeconds: 0 }]);
        else player = root.PlexLyricsYouTubeFrame.connect(pip, panel.stage, next.id, receive);
      } catch { exit('error'); }
    }

    function play(level, progress = 0) {
      if (phase !== 'ready') return;
      panel.show(true);
      if (!checkSize()) return;
      startAttempt();
      if (Number.isFinite(level)) player.command('setVolume', [level]);
      // Start at the approximate song fraction only on an explicit Play now.
      // A single start avoids mistaking a later seek for audible clock progress.
      const startSeconds = progress > 0 && progress < 1 ? Math.floor(duration * progress) : 0;
      if (startSeconds > 0) player.command('loadVideoById', [{ videoId: video.id, startSeconds }]);
      else player.command('playVideo');
    }

    function destroy() {
      clear();
      discardFrame();
      phase = 'destroyed';
      pip.removeEventListener('resize', checkSize);
      pip.removeEventListener('pagehide', destroy);
      pip.document.removeEventListener('visibilitychange', checkSize);
    }
    pip.addEventListener('resize', checkSize);
    pip.addEventListener('pagehide', destroy);
    pip.document.addEventListener('visibilitychange', checkSize);
    function playback() {
      if (!['starting', 'playing', 'blocked'].includes(phase)) return null;
      return { currentTime, duration, progress: duration > 0 ? Math.min(1, currentTime / duration) : 0,
        playing: mediaState === 1 || mediaState === 3, muted: !!muted, volume: volume ?? 100 };
    }

    function control(action, value) {
      const state = playback();
      if (!state) return false;
      if (action === 'playPause') {
        if (!state.playing && !checkSize()) return true;
        if (phase === 'blocked') startAttempt();
        player.command(state.playing ? 'pauseVideo' : 'playVideo');
      } else if (action === 'mute') player.command(muted ? 'unMute' : 'mute');
      else if (action === 'volume') {
        const level = Math.max(0, Math.min(100, Number(value)));
        if (Number.isFinite(level)) {
          if (level > 0 && muted) player.command('unMute');
          player.command('setVolume', [level]);
        }
      } else if (action === 'seek' || action === 'seekKey') {
        const seconds = action === 'seek' ? duration * value
          : { Home: 0, End: duration, ArrowLeft: currentTime - 5, ArrowRight: currentTime + 5 }[value];
        if (duration > 0 && Number.isFinite(seconds)) {
          player.command('seekTo', [Math.max(0, Math.min(duration, seconds)), true]);
        }
      } else return false;
      return true;
    }

    return { cue, play, playback, control, clear, destroy };
  }

  root.PlexLyricsPipVideo = Object.freeze({ createQueuedPlayer });
})(typeof globalThis !== 'undefined' ? globalThis : window);
