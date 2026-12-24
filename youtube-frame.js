((root) => {
  'use strict';

  // This entire function runs in an opaque data: document. Keep it self-contained.
  // The official API never runs in Plex, the PiP document or an extension page.
  function bootstrap() {
    const iframe = document.querySelector('iframe');
    const { port1: port, port2 } = new MessageChannel();
    let player, interval;

    function send(event, info) {
      port.postMessage({ event, info });
    }

    function fail(code) {
      clearInterval(interval);
      send('error', code);
    }

    // State events alone do not report clock progress, volume or mute changes.
    // Read the documented getters together so each sample identifies its upload.
    function sample() {
      try {
        const playerState = player.getPlayerState();
        send('sample', {
          url: player.getVideoUrl(), playerState,
          currentTime: player.getCurrentTime(), duration: player.getDuration(),
          muted: player.isMuted(), volume: player.getVolume(),
        });
      } catch { fail(); }
    }

    function monitor() {
      clearInterval(interval);
      interval = setInterval(sample, 250);
    }

    function loadApi() {
      window.onYouTubeIframeAPIReady = () => {
        try {
          player = new window.YT.Player(iframe, {
            events: {
              onReady() {
                send('ready');
                monitor();
                sample();
              },
              onStateChange: sample,
              onAutoplayBlocked() { send('blocked'); },
              onError(event) { fail(event.data); },
            },
          });
        } catch { fail(); }
      };
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.onerror = () => fail();
      document.head.appendChild(script);
    }

    port.onmessage = ({ data }) => {
      try {
        if (data.event === 'mount') {
          // srcdoc takes precedence. Only the parent initiates the navigation.
          iframe.src = data.url;
          send('mounted');
        } else if (data.event === 'attach') loadApi();
        else if (player) {
          const [value] = data.args;
          switch (data.func) {
            // Only the parent knows whether ENDED belongs to the active cue.
            case 'park': clearInterval(interval); break;
            case 'cueVideoById': monitor(); player.cueVideoById(value); break;
            case 'loadVideoById': player.loadVideoById(value); break;
            case 'setVolume': player.setVolume(value); break;
            case 'playVideo': player.playVideo(); break;
            case 'pauseVideo': player.pauseVideo(); break;
            case 'seekTo': player.seekTo(value, true); break;
            case 'mute': player.mute(); break;
            case 'unMute': player.unMute(); break;
          }
        }
      } catch { fail(); }
    };
    window.addEventListener('pagehide', () => {
      clearInterval(interval);
      port.close();
      player?.destroy();
    }, { once: true });
    window.parent.postMessage('plex-lyrics-player', 'https://app.plex.tv', [port2]);
  }

  // Only packaged source goes into the document. No track, link, ID or page
  // data is interpolated into executable code or markup.
  const documentSource = `<!doctype html><meta charset="utf-8">
    <meta name="referrer" content="strict-origin-when-cross-origin">
    <style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0;overflow:hidden}</style>
    <iframe srcdoc="" title="YouTube music video" allow="autoplay https://www.youtube-nocookie.com; encrypted-media https://www.youtube-nocookie.com; fullscreen https://www.youtube-nocookie.com"
      referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
    <script>(${bootstrap})();</script>`;

  function connect(pip, stage, videoId, receive) {
    const url = new URL('/embed/' + videoId, 'https://www.youtube-nocookie.com');
    url.search = new URLSearchParams({
      enablejsapi: '1', playsinline: '1', autoplay: '0', controls: '1',
      origin: 'null', widget_referrer: 'https://app.plex.tv',
    });
    const frame = stage.ownerDocument.createElement('iframe');
    frame.title = 'Queued YouTube music video';
    frame.allow = 'autoplay; encrypted-media; fullscreen';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    // data: itself has a unique opaque origin. Without allow-same-origin the
    // nested YouTube document would also lose its own origin and API access.
    frame.sandbox = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox';
    frame.src = 'data:text/html;charset=utf-8,' + encodeURIComponent(documentSource);

    let port, attached = false;
    function handshake(event) {
      if (event.source !== frame.contentWindow || event.origin !== 'null' ||
          event.data !== 'plex-lyrics-player' || event.ports?.length !== 1) return;
      pip.removeEventListener('message', handshake);
      port = event.ports[0];
      port.onmessage = ({ data }) => {
        if (!attached) {
          if (data?.event !== 'mounted') return;
          try {
            // Navigate from Plex, not about:blank PiP or the opaque wrapper.
            // The browser supplies the real Plex referrer without a header override.
            frame.contentWindow[0].location.replace(url.href);
            attached = true;
            port.postMessage({ event: 'attach' });
          } catch { receive('error'); }
        } else if (['ready', 'sample', 'error', 'blocked'].includes(data?.event)) {
          receive(data.event, data.info);
        }
      };
      port.postMessage({ event: 'mount', url: url.href });
    }

    function destroy() {
      pip.removeEventListener('message', handshake);
      if (port) {
        port.onmessage = null;
        port.close();
      }
      frame.remove();
    }

    pip.addEventListener('message', handshake);
    try { stage.appendChild(frame); }
    catch (error) { destroy(); throw error; }
    return {
      frame, destroy,
      command(func, args = []) { port.postMessage({ func, args }); },
    };
  }

  root.PlexLyricsYouTubeFrame = Object.freeze({ connect });
})(globalThis);
