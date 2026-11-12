/* Local-only Studio auditions. No Plex, storage, network, or catalogue writes. */
((root) => {
  function create(synth, { Utterance = root.SpeechSynthesisUtterance, setTimer = setTimeout,
    clearTimer = clearTimeout, onChange = () => {} } = {}) {
    let run = null;
    const emit = (message = '') => onChange({ active: Boolean(run), item: run?.items[run.index],
      index: run?.index, total: run?.items.length, message });
    function stop(message = '') {
      const old = run; run = null;
      if (old) {
        clearTimer(old.timer); clearTimer(old.next);
        if (old.utterance) {
          old.utterance.onstart = old.utterance.onend = old.utterance.onerror = null;
          synth.cancel();
        }
      }
      emit(message);
    }
    function speak(owner) {
      if (run !== owner) return;
      const utterance = new Utterance(owner.items[owner.index].text);
      owner.utterance = utterance; utterance.voice = owner.voice; utterance.lang = owner.voice.lang;
      const deadline = (ms, message) => {
        clearTimer(owner.timer);
        owner.timer = setTimer(() => { if (run === owner && owner.utterance === utterance) stop(message); }, ms);
      };
      utterance.onstart = () => {
        if (run !== owner || owner.utterance !== utterance) return;
        deadline(45000, 'Audition timed out.'); emit(`Speaking with ${owner.voice.name}.`);
      };
      utterance.onerror = () => { if (run === owner && owner.utterance === utterance) stop('Speech failed. Try another local voice.'); };
      utterance.onend = () => {
        if (run !== owner || owner.utterance !== utterance) return;
        clearTimer(owner.timer); owner.utterance = null;
        utterance.onstart = utterance.onend = utterance.onerror = null;
        if (++owner.index === owner.items.length) stop('Audition complete.');
        else owner.next = setTimer(() => speak(owner), 0);
      };
      deadline(5000, 'Speech did not start. Try another local voice.'); emit('Waiting for local speech…');
      try { synth.speak(utterance); } catch { if (run === owner) stop('Speech is unavailable in this browser.'); }
    }
    return { stop, start(items, voice) {
      stop();
      if (!items.length || !voice || voice.localService !== true || !synth || !Utterance) { emit('Choose an installed local voice.'); return false; }
      if (synth.speaking || synth.pending || synth.paused) { emit('The speech engine is busy. Try again when it finishes.'); return false; }
      run = { items: items.map((item) => ({ ...item })), voice, index: 0 };
      speak(run); return true;
    } };
  }
  const api = { create };
  root.DjStudioAudition = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
