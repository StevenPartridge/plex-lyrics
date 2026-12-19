((root) => {
  const PLAYER_ORIGIN = 'https://www.youtube-nocookie.com';
  const MIN_PLAYER_SIZE = 200;
  const CUE_TIMEOUT_MS = 10000;

  // The embedded player runs only in its own origin. Keep the small message
  // adapter here so the extension never loads YouTube scripts into Plex.
  function connectPlayer(host, stage, onEvent, queuedVideoId) {
    const doc = stage.ownerDocument;
    const frame = doc.createElement('iframe');
    frame.title = 'Queued YouTube music video';
    frame.allow = 'autoplay; encrypted-media; fullscreen';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    stage.appendChild(frame);
    const target = frame.contentWindow;
    function send(message) {
      target.postMessage(JSON.stringify({ id: 1, channel: 'widget', ...message }), PLAYER_ORIGIN);
    }
    function command(func, args = []) {
      send({ event: 'command', func, args });
    }
    let ready = false;
    function receive(event) {
      if (event.origin !== PLAYER_ORIGIN || event.source !== target || typeof event.data !== 'string') return;
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      const delivery = ['initialDelivery', 'infoDelivery'].includes(data?.event);
      if (!delivery && !['onReady', 'onStateChange', 'onError', 'onAutoplayBlocked'].includes(data?.event)) return;
      if (data.event === 'onReady') {
        if (ready) return;
        ready = true;
        host.clearInterval(handshake);
        for (const name of ['onStateChange', 'onError', 'onAutoplayBlocked']) {
          command('addEventListener', [name]);
        }
      }
      onEvent(data.event, data.info);
    }
    const handshake = host.setInterval(() => send({ event: 'listening' }), 250);
    // YouTube replies to the Plex document that sent the handshake.
    host.addEventListener('message', receive);
    // A Document PiP window has an about:blank URL. Starting the navigation
    // from the Plex document lets the browser supply its real origin referrer.
    const url = new URL('/embed/' + queuedVideoId, PLAYER_ORIGIN);
    url.search = new URLSearchParams({
      enablejsapi: '1', playsinline: '1', origin: host.location.origin, autoplay: '0', controls: '1',
    });
    try {
      target.location.replace(url.href);
    } catch (error) {
      destroy();
      throw error;
    }
    function isVisible(pip) {
      // A cue may be hidden. Before scripted playback, check the real
      // iframe against the PiP viewport, including clipping on both axes.
      if (frame.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) return false;
      const rect = frame.getBoundingClientRect();
      if (rect.width < MIN_PLAYER_SIZE || rect.height < MIN_PLAYER_SIZE) return false;
      const width = Math.max(0, Math.min(rect.right, pip.innerWidth) - Math.max(rect.left, 0));
      const height = Math.max(0, Math.min(rect.bottom, pip.innerHeight) - Math.max(rect.top, 0));
      return width * height > rect.width * rect.height / 2;
    }
    function destroy() {
      host.clearInterval(handshake);
      host.removeEventListener('message', receive);
      frame.remove();
    }
    return { command, destroy, isVisible };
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
      // A hidden cue must not reveal the lyrics underneath the active video.
      if (!visible && !wasVisible) return;
      lyrics.inert = visible;
      lyrics.style.visibility = visible ? 'hidden' : '';
    }
    show(false);
    return {
      stage, show,
      get visible() { return !panel.inert; },
      message(text) { status.textContent = text || 'YouTube'; },
      backLabel(text) { button.textContent = text; },
      fits() { return stage.clientWidth >= MIN_PLAYER_SIZE && stage.clientHeight >= MIN_PLAYER_SIZE; },
      remove() { show(false); panel.remove(); },
    };
  }

  function createFramePlayer(host, pip, notify) {
    let panel, player, video, timer;
    let phase = 'idle';
    let connected = false;
    let cued = false;
    let muted, volume, mediaState, lastTime;
    let currentTime = 0, duration = 0;
    let setupState = '';
    let restoreSound = false;
    let lastCueId;
    const observer = pip.ResizeObserver && new pip.ResizeObserver(checkSize);

    function discardFrame() {
      observer?.disconnect();
      player?.destroy();
      panel?.remove();
      player = panel = null;
      connected = false;
      muted = volume = undefined;
      restoreSound = false;
      lastCueId = undefined;
    }

    function clear() {
      if (phase === 'destroyed') return;
      host.clearTimeout(timer);
      // An ended or cued frame is silent and can retain its native user
      // activation. Remove a playing or unresolved frame before releasing Plex.
      if (phase !== 'ended' && phase !== 'ready' && phase !== 'idle') discardFrame();
      panel?.show(false);
      setupState = '';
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
      schedule(4000, checkStart);
    }

    function checkStart() {
      // Zen can spend 11+ seconds buffering a valid upload. Check once so
      // repeated state messages cannot keep the recording paused forever.
      if (mediaState === 3) {
        panel.message('Buffering…');
        deadline(11000, 'buffering_timeout');
      } else if (mediaState === 1 && muted === false && volume > 0) {
        // A first frame just before the deadline still needs a second clock sample.
        deadline(1000, 'startup_timeout');
      } else exit('error', 'startup_timeout');
    }

    function checkSize() {
      if (!video) return false;
      if (pip.document.hidden) exit('error', 'hidden');
      else if (!panel?.fits()) exit('error', 'size');
      else if (panel.visible && !player?.isVisible(pip)) exit('error', 'hidden');
      else return true;
      return false;
    }

    function emitReady() {
      if (phase !== 'cueing' || !connected || !cued) return;
      host.clearTimeout(timer);
      phase = 'ready';
      notify('ready', video);
    }

    function showSetup() {
      if (setupState !== 'muting' || muted !== true) return;
      host.clearTimeout(timer);
      setupState = 'visible';
      panel.backLabel('Done');
      panel.message('Right-click the video, press Escape, then choose Done.');
      panel.show(true);
      checkSize();
    }

    function setup() {
      if (phase !== 'ready') return false;
      if (setupState) return true;
      setupState = 'muting';
      restoreSound = true;
      deadline(2000, 'setup_timeout');
      player.command('mute');
      showSetup();
      return phase === 'ready';
    }

    function back() {
      if (setupState === 'visible') {
        setupState = '';
        panel.show(false);
        // Keep the embed muted throughout A, including after Done.
      } else exit('returnToPlex');
    }

    function receive(event, info) {
      if (event === 'onReady') {
        connected = true;
        emitReady();
        return;
      }
      if (event === 'onError') {
        // Only private, removed and embedding-disabled videos are definite misses.
        exit('error', [100, 101, 150].includes(info) ? 'unplayable' : undefined);
        return;
      }
      if (event === 'onAutoplayBlocked' && phase === 'starting') {
        phase = 'blocked';
        mediaState = lastTime = undefined;
        host.clearTimeout(timer);
        panel.message('Press Play in the video or return to Plex.');
        if (!checkSize()) return;
        notify('blocked', video);
        return;
      }
      // An anonymous PLAYING event cannot confirm a handoff, but a hidden
      // iframe must never play, even before the upload ID is available.
      const state = event === 'onStateChange' ? info : info?.playerState;
      if (state === 1 && !panel?.visible) {
        if (video) exit('error', 'hidden');
        else discardFrame();
        return;
      }
      if (!video || !['initialDelivery', 'infoDelivery'].includes(event) || !info) return;
      const { video_id: id, title, isLive } = info.videoData || {};
      if (id && id !== video.id) {
        // A delayed end from a previous cue has no authority over this turn.
        // Actual playback of another upload must release the held recording.
        if (state === 1) exit('error');
        return;
      }
      // The linked upload can contradict the catalog record. Check only
      // metadata already delivered for this cue, without a separate lookup.
      if (id === video.id && (isLive === true ||
          (title && host.PlexLyricsPipVideoCatalog.conflictsWithRecording(video, title)))) {
        exit('error', 'recording_mismatch');
        return;
      }
      if (typeof info.muted === 'boolean') muted = info.muted;
      if (Number.isFinite(info.volume)) volume = info.volume;
      if (Number.isFinite(info.currentTime)) currentTime = info.currentTime;
      if (Number.isFinite(info.duration)) duration = info.duration;
      if (setupState === 'visible' && muted === false) { exit('error'); return; }
      showSetup();
      if (!video) return; // Showing the setup footer can leave too little room.
      if (state !== undefined) {
        if (id !== video.id) return;
        if ((state === 3 || state === 1) && state !== mediaState && !checkSize()) return;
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
        if ((state === 1 || state === 3 || (state === -1 && setupState === 'visible')) &&
            (phase === 'cueing' || phase === 'ready')) { exit('error'); return; }
        if (state === 0 && phase === 'playing') {
          host.clearTimeout(timer);
          phase = 'ended';
          panel.show(false);
          notify('ended', video);
          return;
        }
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
        panel ??= createPanel(pip.document, back);
        observer?.observe(panel.stage);
        panel.message('');
        if (!checkSize()) return;
        deadline(CUE_TIMEOUT_MS, 'cue_timeout');
        if (player) player.command('cueVideoById', [{ videoId: next.id, startSeconds: 0 }]);
        else player = connectPlayer(host, panel.stage, receive, next.id);
      } catch { exit('error'); }
    }

    function promote() {
      // Speculative loading time must not consume the normal cue budget.
      if (phase === 'cueing') deadline(CUE_TIMEOUT_MS, 'cue_timeout');
      else if (phase === 'ready') notify('ready', video);
    }

    function play(level) {
      if (phase !== 'ready') return;
      setupState = '';
      panel.backLabel('Return to Plex');
      panel.show(true);
      if (!checkSize()) return;
      startAttempt();
      if (Number.isFinite(level)) player.command('setVolume', [level]);
      if (restoreSound) {
        restoreSound = false;
        player.command('unMute');
      }
      player.command('playVideo');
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

    return { cue, promote, setup, play, playback, control, clear, destroy };
  }

  function createQueuedPlayer(host, pip, callbacks) {
    let active = makePlayer();
    let standby;
    let keepActivation = false;

    function makePlayer() {
      const frame = createFramePlayer(host, pip, (event, video, reason) => {
        if (frame === active) {
          if (event === 'blocked') keepActivation = true;
          callbacks[event]?.(video, reason);
        } else if (standby?.frame === frame && event !== 'ready') {
          // Preparation is speculative. A failed cue can retry normally at
          // selection, without reporting a failure or advancing the queue.
          discardStandby();
        }
      });
      return frame;
    }

    function discardStandby() {
      standby?.frame.destroy();
      standby = null;
    }

    function prepare(video) {
      if (standby?.video === video) return;
      discardStandby();
      // A browser may grant playback permission only to the specific iframe
      // the listener interacted with. Keep reusing it in that case.
      if (!video || keepActivation || !active.playback()) return;
      standby = { video, frame: makePlayer() };
      standby.frame.cue(video);
    }

    function cue(video) {
      if (!standby || standby.video !== video) {
        discardStandby();
        active.cue(video);
        return;
      }
      const { frame } = standby;
      standby = null;
      active.destroy();
      active = frame;
      active.promote();
    }

    return {
      prepare, cue,
      setup() {
        const started = active.setup();
        if (started) keepActivation = true;
        return started;
      },
      play: level => active.play(level),
      playback: () => active.playback(),
      control: (action, value) => active.control(action, value),
      clear: () => active.clear(),
      destroy() { discardStandby(); active.destroy(); },
    };
  }

  root.PlexLyricsPipVideo = Object.freeze({ createQueuedPlayer });
})(typeof globalThis !== 'undefined' ? globalThis : window);
