/* global harnessParams, trackTitle, trackArtist, trackAlbum, nextTrackTitle, nextTrackArtist, nextTrackAlbum, audio */
// The local preview cannot read Plex's private queue. Substitute only the
// loaded queue, network and embed, leaving the session and controls intact.
(() => {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname) || !harnessParams.has('queue')) return;

  document.getElementById('queue-demo').textContent =
    'Offline demo. Enable music videos in Display settings. Finish a video to advance. The third song has no match.';
  const songs = [
    { title: trackTitle, artist: trackArtist, album: trackAlbum },
    { title: nextTrackTitle, artist: nextTrackArtist, album: nextTrackAlbum },
    { title: 'Interlude', artist: 'Fixture', album: 'Preview' },
    { title: 'Sunrise', artist: 'Fixture', album: 'Preview' },
  ].map((song, index) => ({ ...song, id: String(index) }));
  let index = 0;
  window.nextFixtureTrack = () => {
    index = (index + 1) % songs.length;
    return songs[index];
  };
  window.PlexLyricsPipQueue = {
    read: () => ({
      queueId: 'preview', current: songs[index], upcoming: songs.slice(index + 1, index + 4),
      atEnd: index === songs.length - 1,
    }),
  };
  Object.defineProperties(audio, {
    readyState: { value: 4 },
    currentSrc: { get: () => 'blob:preview-' + index },
  });

  const catalog = window.PlexLyricsPipVideoCatalog;
  const offline = {
    async fetch(url) {
      const song = songs.find(item => item.title === url.searchParams.get('t'));
      if (!song || song === songs[2]) return Response.json({ track: null, artists: null });
      return Response.json({ track: [{
        strTrack: song.title, strArtist: song.artist, strMusicVid: 'https://youtu.be/MockUpload' + song.id,
      }] });
    },
  };
  window.PlexLyricsPipVideoCatalog = { ...catalog, create: (_, record) => catalog.create(offline, record) };

  function createQueuedPlayer(host, pip, events) {
    const doc = pip.document;
    const lyrics = doc.querySelector('.plc-lyrics-viewport');
    const panel = doc.createElement('section');
    panel.className = 'plc-video-panel';
    panel.setAttribute('aria-label', 'Offline video');
    panel.innerHTML = `
      <div class="plc-video-stage" style="display:grid;place-content:center;text-align:center;
          background:radial-gradient(circle at 75% 30%, #f79e58 0 11%, transparent 11.5%),
          linear-gradient(155deg,transparent 57%,#081626 57.5%), linear-gradient(#321d64,#ce5f56)">
        <strong style="padding:8px;background:#080b10aa;border-radius:6px"></strong>
      </div>
      <div class="plc-video-footer">Offline demo<button>Finish video</button><button>Return to Plex</button></div>`;
    const [end, back] = panel.querySelectorAll('button');
    let video, state;
    end.onclick = () => events.ended(video);
    back.onclick = () => events.returnToPlex(video);
    function clear() {
      video = state = null;
      panel.remove();
      lyrics.inert = false;
    }
    return {
      cue(match) { video = match; queueMicrotask(() => events.ready(match)); },
      prepare() {},
      play(volume) {
        panel.querySelector('strong').textContent = video.title;
        doc.querySelector('main').append(panel);
        lyrics.inert = true;
        state = { playing: true, volume, muted: false, progress: 0.25, duration: 180, currentTime: 45 };
        events.playing(video);
      },
      playback: () => state,
      control(action, value) {
        if (!state) return false;
        if (action === 'playPause') state.playing = !state.playing;
        else if (action === 'volume') state.volume = value;
        else if (action === 'mute') state.muted = !state.muted;
        else if (action === 'seek') {
          state.progress = value;
          state.currentTime = state.duration * value;
        } else if (action === 'seekKey') {
          const time = { Home: 0, End: state.duration, ArrowLeft: state.currentTime - 5, ArrowRight: state.currentTime + 5 };
          state.currentTime = Math.min(state.duration, Math.max(0, time[value]));
          state.progress = state.currentTime / state.duration;
        } else return false;
        return true;
      },
      clear, destroy: clear,
    };
  }
  window.PlexLyricsPipVideo = { createQueuedPlayer };
})();
