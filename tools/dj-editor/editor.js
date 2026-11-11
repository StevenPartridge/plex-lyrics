/* Local authoring interface; not loaded or packaged by the extension. */
(() => {
  const $ = (id) => document.getElementById(id);
  const content = globalThis.PlexLyricsPipDjContent;
  const labels = { all: 'All scripts', incoming: 'Incoming song', back: 'Previous song', link: 'Song handover',
    continuity: 'General link', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Late night' };
  const helps = { incoming: 'Introduces the song that has just started. Needs current track metadata.',
    back: 'Looks back at the song just played. Needs a previous track observed during this PiP session.',
    link: 'Connects the previous song to the current one. Needs both tracks; matching artists use the alternate script.',
    continuity: 'A little company between songs. Available even without track metadata.',
    morning: 'Time-check ending · 05:00–11:59', afternoon: 'Time-check ending · 12:00–15:59',
    evening: 'Time-check ending · 16:00–21:59', night: 'Time-check ending · 22:00–04:59' };
  const parts = ['morning', 'afternoon', 'evening', 'night'];
  const draftKey = 'plex-lyrics-dj-studio-draft-v1';
  let data, base, revision, token, selected, filter = 'all', deletion, voices = [], speaking = false, utterance, speechTimer;
  let saving = false, storageWarning = false, spoken = '', pendingImport, activeTextarea = $('text');
  let previousScenario = 'different', differentArtist = $('previous-artist').value;
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const dirty = () => JSON.stringify(data) !== JSON.stringify(base);
  const isTime = (item) => Boolean(item?.part);
  const rows = () => [...data.entries.map((entry, index) => ({ key: `entry:${index}`, entry })),
    ...parts.flatMap((part) => data.timeEndings[part].map((text, index) => ({ key: `time:${part}:${index}`, part, index, text })))];
  const current = () => rows().find((row) => row.key === selected);
  const titleFor = (row) => isTime(row) ? `${labels[row.part]} ending ${row.index + 1}` : row.entry.id;
  const rowText = (row) => isTime(row) ? row.text : row.entry.text;
  const rowCategory = (row) => isTime(row) ? row.part : row.entry.category;
  function notice(text, undo = false) {
    $('notice-text').textContent = text; $('notice').hidden = !text; $('undo').hidden = !undo;
  }
  function stateChanged() {
    const changed = dirty();
    $('save').disabled = !changed || saving;
    $('discard').hidden = !changed; $('discard').disabled = saving;
    $('workspace').inert = saving;
    $('save').textContent = saving ? 'Saving…' : 'Save to catalogue';
    $('save-state').textContent = changed ? 'Unsaved draft' : 'Catalogue saved';
    $('total').textContent = rows().length;
    try {
      if (changed) localStorage.setItem(draftKey, JSON.stringify({ revision, data }));
      else localStorage.removeItem(draftKey);
    } catch {
      if (!storageWarning) { storageWarning = true; notice('Browser draft storage is unavailable. Save or export before closing.'); }
    }
  }
  function clearUndo() { deletion = null; $('undo').hidden = true; }
  function renderFilters() {
    $('filters').replaceChildren();
    for (const name of Object.keys(labels)) {
      const button = document.createElement('button'); button.className = 'filter';
      if (name === 'morning') button.classList.add('filter-divider');
      button.setAttribute('aria-pressed', String(filter === name));
      const label = document.createElement('span'); label.textContent = labels[name];
      const count = document.createElement('span'); count.textContent = rows().filter((row) => name === 'all' || rowCategory(row) === name).length;
      button.append(label, count); button.onclick = () => { filter = name; renderLibrary(); }; $('filters').append(button);
    }
  }
  function renderLibrary() {
    renderFilters(); $('list-title').textContent = labels[filter];
    const query = $('search').value.trim().toLowerCase();
    const matches = rows().filter((row) => (filter === 'all' || rowCategory(row) === filter)
      && `${titleFor(row)} ${rowText(row)} ${row.entry?.sameArtistText || ''}`.toLowerCase().includes(query));
    $('result-count').textContent = `${matches.length} ${matches.length === 1 ? 'line' : 'lines'}${filter === 'all' ? ' · links & time checks' : ''}`;
    $('script-list').replaceChildren();
    for (const row of matches) {
      const button = document.createElement('button'); button.className = 'script-row';
      button.setAttribute('aria-current', String(row.key === selected));
      button.setAttribute('aria-label', `${titleFor(row)}: ${rowText(row)}`);
      const meta = document.createElement('span'); meta.className = 'row-meta';
      const id = document.createElement('span'); id.textContent = titleFor(row);
      const category = document.createElement('span'); category.textContent = isTime(row) ? 'TIME CHECK' : labels[row.entry.category];
      meta.append(id, category);
      const text = document.createElement('span'); text.className = 'row-copy';
      for (const chunk of rowText(row).split(/(\{[^{}]+\})/g)) {
        const span = document.createElement('span'); span.textContent = chunk;
        if (/^\{/.test(chunk)) span.className = 'placeholder'; text.append(span);
      }
      button.append(meta, text); button.onclick = () => select(row.key); $('script-list').append(button);
    }
    if (!matches.length) {
      const empty = document.createElement('p'); empty.className = 'empty'; empty.textContent = 'No lines here yet. Add one or adjust your search.'; $('script-list').append(empty);
    }
  }
  function select(key) {
    stopSpeech(); selected = key; activeTextarea = $('text'); renderLibrary(); renderEditor();
  }
  function renderEditor() {
    activeTextarea = $('text');
    const row = current(); $('empty-editor').hidden = Boolean(row); $('editor-content').hidden = !row;
    if (!row) return;
    const time = isTime(row); $('entry-heading').textContent = titleFor(row);
    $('link-fields').hidden = time; $('same-artist-fields').hidden = time || row.entry.category !== 'link';
    $('song-context').hidden = time; $('time-context').hidden = !time;
    $('category-help').textContent = helps[rowCategory(row)];
    $('text').value = rowText(row); $('same-text').value = row.entry?.sameArtistText || '';
    if (!time) { $('entry-id').value = row.entry.id; $('category').value = row.entry.category; }
    if (time) {
      const date = new Date(); date.setHours({ morning: 7, afternoon: 14, evening: 18, night: 23 }[row.part], 30, 0, 0);
      $('preview-time').value = localDate(date);
    }
    $('tokens').replaceChildren();
    const fields = time || row.entry.category === 'continuity' ? [] : row.entry.category === 'incoming' ? ['title', 'artist']
      : row.entry.category === 'back' ? ['previousTitle', 'previousArtist'] : ['title', 'artist', 'previousTitle', 'previousArtist'];
    fields.forEach((field) => {
      const button = document.createElement('button'); button.textContent = `{${field}}`;
      button.onclick = () => {
        const textarea = activeTextarea.hidden ? $('text') : activeTextarea;
        if (textarea === $('same-text') && field === 'previousArtist') { notice('Use {artist} once in the same-artist version.'); return; }
        textarea.setRangeText(`{${field}}`, textarea.selectionStart, textarea.selectionEnd, 'end');
        textarea.focus(); textarea.dispatchEvent(new Event('input'));
      }; $('tokens').append(button);
    });
    updatePreview();
  }
  function localDate(date) { return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19); }
  function context() {
    const scenario = $('scenario').value;
    const current = { title: $('current-title').value.trim(), artist: $('current-artist').value.trim() };
    if (scenario === 'same') {
      if (previousScenario !== 'same') differentArtist = $('previous-artist').value;
      $('previous-artist').value = current.artist;
    } else if (previousScenario === 'same') $('previous-artist').value = differentArtist;
    previousScenario = scenario;
    const previous = { title: $('previous-title').value.trim(), artist: scenario === 'same' ? current.artist : $('previous-artist').value.trim() };
    $('previous-track').disabled = ['current', 'none'].includes(scenario);
    $('current-track').disabled = ['previous', 'none'].includes(scenario);
    $('previous-artist').disabled = scenario === 'same';
    return { current: ['previous', 'none'].includes(scenario) ? null : current,
      previous: ['current', 'none'].includes(scenario) ? null : previous };
  }
  function textProblem(text, allowed, required = []) {
    if (!text.trim()) return 'Write a line before saving.';
    if (text.length > 500 || text.trim().split(/\s+/).length > 30) return 'Keep each script to 30 words and 500 characters.';
    const tokens = [...text.matchAll(/\{([^{}]*)\}/g)].map((match) => match[1]);
    if (/[{}]/.test(text.replace(/\{[^{}]*\}/g, '')) || tokens.some((name) => !allowed.includes(name))) return 'Use only the placeholders available for this category.';
    if (required.some((name) => !tokens.includes(name))) return 'The same-artist version needs {previousTitle}, {title}, and {artist}.';
    return '';
  }
  function updatePreview() {
    const row = current(); if (!row) return;
    const text = rowText(row); const time = isTime(row);
    $('word-count').textContent = `${text.trim() ? text.trim().split(/\s+/).length : 0}/30 words · ${text.length}/500`;
    const same = row.entry?.sameArtistText || '';
    $('same-word-count').textContent = `${same.trim() ? same.trim().split(/\s+/).length : 0}/30 words`;
    const allowed = time || row.entry.category === 'continuity' ? [] : row.entry.category === 'incoming' ? ['title', 'artist']
      : row.entry.category === 'back' ? ['previousTitle', 'previousArtist'] : ['title', 'artist', 'previousTitle', 'previousArtist'];
    let error = textProblem(text, allowed);
    if (!time && row.entry.category === 'link') error ||= textProblem(same, ['title', 'previousTitle', 'artist'], ['title', 'previousTitle', 'artist'])
      || (same.split('{artist}').length !== 2 ? 'Mention {artist} exactly once in the same-artist version.' : '');
    if (!time && (!/^[a-z][a-z0-9-]{0,79}$/.test(row.entry.id) || data.entries.filter((entry) => entry.id === row.entry.id).length !== 1)) error ||= 'Choose a unique ID using lowercase letters, numbers, and hyphens.';
    $('validation').textContent = error;
    spoken = ''; let hint = '';
    if (time) {
      const date = new Date($('preview-time').value); const clock = content.timeCheck(date);
      const boundary = clock && new Date(clock.boundary); const hour = boundary?.getHours();
      const part = hour >= 5 && hour < 12 ? 'morning' : hour >= 16 && hour < 22 ? 'evening' : hour >= 22 || hour < 5 ? 'night' : 'afternoon';
      if (clock && part === row.part) {
        const original = content.timeEndings[part][0];
        spoken = `${clock.lines[0].slice(0, -original.length)}${text}`;
        hint = 'This time check may prefix a song link. The song transition still controls when speech starts.';
      } else hint = !clock ? 'Outside the three-minute time-check window. Try a time near :00 or :30.' : `This time uses the ${labels[part].toLowerCase()} endings. Choose a time in this ending’s daypart.`;
    } else {
      const result = content.createDeck(() => 0, [row.entry]).next(context());
      spoken = result?.text || '';
      hint = spoken ? 'Filled using the same context and placeholder rules as the DJ.' : 'This script needs track metadata that is missing in this scenario.';
    }
    $('spoken-text').textContent = spoken || 'This line would not play in this context.';
    $('eligibility').textContent = spoken ? 'Eligible in this context' : 'Not eligible';
    $('eligibility').classList.toggle('unavailable', !spoken);
    $('preview-help').textContent = hint;
    $('listen').disabled = Boolean(error) || !spoken || !voices.length;
  }
  function editText(field) {
    stopSpeech(); clearUndo(); const row = current(); if (!row) return;
    if (isTime(row)) data.timeEndings[row.part][row.index] = $('text').value;
    else row.entry[field] = field === 'text' ? $('text').value : $('same-text').value;
    stateChanged(); renderLibrary(); updatePreview();
  }
  function freshId(category) {
    let index = 1; while (data.entries.some((entry) => entry.id === `${category}-${String(index).padStart(2, '0')}`)) index++;
    return `${category}-${String(index).padStart(2, '0')}`;
  }
  function add(duplicate = false) {
    clearUndo();
    const row = current(); const category = duplicate && row ? rowCategory(row) : filter === 'all' ? 'incoming' : filter;
    const defaults = { incoming: 'Next up, {title}, by {artist}.', back: 'That was {previousTitle}, by {previousArtist}.',
      link: 'That was {previousTitle}, by {previousArtist}. Here’s {title}, from {artist}.', continuity: 'Stay a little longer. There’s more music on the way.' };
    if (parts.includes(category)) {
      data.timeEndings[category].push(duplicate ? row.text : 'A little more music to keep you company.');
      selected = `time:${category}:${data.timeEndings[category].length - 1}`;
    } else {
      const entry = duplicate ? clone(row.entry) : { category, text: defaults[category] };
      entry.id = freshId(category);
      if (category === 'link' && !entry.sameArtistText) entry.sameArtistText = 'That was {previousTitle}. More from {artist}, with {title}.';
      data.entries.push(entry); selected = `entry:${data.entries.length - 1}`;
    }
    $('search').value = ''; if (duplicate) filter = category;
    stateChanged(); select(selected); $('text').focus();
  }
  function remove() {
    const row = current(); if (!row) return;
    if (isTime(row) && data.timeEndings[row.part].length === 1) { notice('Keep at least one ending in each daypart.'); return; }
    if (!isTime(row) && row.entry.category === 'continuity' && data.entries.filter((entry) => entry.category === 'continuity').length === 1) { notice('Keep one general link so the DJ can speak without track metadata.'); return; }
    deletion = { data: clone(data), selected };
    if (isTime(row)) data.timeEndings[row.part].splice(row.index, 1);
    else data.entries.splice(data.entries.indexOf(row.entry), 1);
    const next = rows().find((item) => rowCategory(item) === rowCategory(row)) || rows()[0];
    stateChanged(); select(next?.key); notice(`Deleted ${titleFor(row)} from the draft.`, true);
  }
  function stopSpeech() {
    if (utterance) { utterance.onend = utterance.onerror = utterance.onstart = null; speechSynthesis.cancel(); }
    clearTimeout(speechTimer); utterance = null; speaking = false; $('listen').textContent = '▶ Listen'; $('speech-status').textContent = '';
  }
  function loadVoices() {
    const old = voices[Number($('voice').value)]?.voiceURI;
    voices = [...new Map((globalThis.speechSynthesis?.getVoices() || []).filter((voice) => voice.localService === true)
      .map((voice) => [voice.voiceURI || `${voice.name}|${voice.lang}`, voice])).values()];
    voices.sort((a, b) => a.name.localeCompare(b.name) || a.lang.localeCompare(b.lang));
    $('voice').replaceChildren();
    voices.forEach((voice, index) => { const option = document.createElement('option'); option.value = String(index); option.textContent = `${voice.name} · ${voice.lang}`; $('voice').append(option); });
    if (!voices.length) { const option = document.createElement('option'); option.textContent = 'No local voices available'; $('voice').append(option); }
    else {
      const saved = voices.findIndex((voice) => voice.voiceURI === old);
      const system = voices.findIndex((voice) => voice.default);
      $('voice').value = String(saved >= 0 ? saved : system >= 0 ? system : 0);
    }
    if (data) updatePreview();
    if (!voices.length) $('speech-status').textContent = 'This browser exposes no local voices. Try your usual browser with an installed system voice.';
  }
  async function save() {
    saving = true; stopSpeech(); stateChanged();
    try {
      const response = await fetch('/api/catalogue', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-DJ-Editor': token },
        body: JSON.stringify({ ...data, revision }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error);
      revision = result.revision; data = { entries: result.entries, timeEndings: result.timeEndings }; base = clone(data);
      deletion = null; renderLibrary(); renderEditor(); notice('Saved to pip-dj-content.js. Reload the extension and Plex to use this catalogue.');
    } catch (error) { notice(`${error.message} Your draft is still here; Export JSON keeps a copy.`); }
    finally { saving = false; stateChanged(); }
  }
  $('text').oninput = () => editText('text'); $('same-text').oninput = () => editText('sameArtistText');
  for (const name of ['text', 'same-text']) $(name).onfocus = () => { activeTextarea = $(name); };
  $('entry-id').oninput = () => {
    const row = current(); if (!row || isTime(row)) return;
    clearUndo(); row.entry.id = $('entry-id').value; $('entry-heading').textContent = row.entry.id;
    stateChanged(); renderLibrary(); updatePreview();
  };
  $('category').onchange = () => {
    stopSpeech(); clearUndo();
    const row = current(); row.entry.category = $('category').value;
    if (row.entry.category === 'link') row.entry.sameArtistText ||= 'That was {previousTitle}. More from {artist}, with {title}.';
    else delete row.entry.sameArtistText;
    stateChanged(); renderLibrary(); renderEditor();
  };
  $('search').oninput = renderLibrary;
  $('add').onclick = () => add(); $('duplicate').onclick = () => add(true); $('delete').onclick = remove;
  $('undo').onclick = () => { if (!deletion) return; data = deletion.data; selected = deletion.selected; deletion = null; stateChanged(); select(selected); notice('Deletion undone.'); };
  for (const name of ['scenario', 'previous-title', 'previous-artist', 'current-title', 'current-artist', 'preview-time']) {
    $(name).addEventListener('input', () => { stopSpeech(); updatePreview(); });
  }
  $('voice').onchange = stopSpeech;
  $('listen').onclick = () => {
    if (speaking) { stopSpeech(); return; }
    const synth = globalThis.speechSynthesis;
    if (!spoken || !voices.length || !globalThis.SpeechSynthesisUtterance) return;
    if (synth.speaking || synth.pending || synth.paused) { $('speech-status').textContent = 'The speech engine is busy. Try again when it finishes.'; return; }
    utterance = new SpeechSynthesisUtterance(spoken); utterance.voice = voices[Number($('voice').value) || 0]; utterance.lang = utterance.voice.lang;
    utterance.onstart = () => { $('speech-status').textContent = `Requested voice: ${utterance.voice.name}.`; };
    utterance.onend = stopSpeech; utterance.onerror = () => { stopSpeech(); $('speech-status').textContent = 'Speech could not start in this browser. Your text is still available to preview.'; };
    speaking = true; $('listen').textContent = '■ Stop';
    speechTimer = setTimeout(() => { stopSpeech(); $('speech-status').textContent = 'Preview timed out. Try another local voice.'; }, 45000);
    try { synth.speak(utterance); } catch { stopSpeech(); $('speech-status').textContent = 'Speech is unavailable in this browser.'; }
  };
  $('save').onclick = save;
  $('discard').onclick = () => {
    if (!window.confirm('Discard this unsaved draft and reload the catalogue from disk?')) return;
    stopSpeech(); clearUndo();
    try { localStorage.removeItem(draftKey); } catch { /* The draft still reloads from disk. */ }
    notice('Draft discarded.'); start(false);
  };
  $('export').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'dj-catalogue.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('import').onclick = () => $('import-file').click();
  $('import-file').onchange = async () => {
    const file = $('import-file').files[0]; if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error('Choose a JSON file smaller than 1 MB.');
      const parsed = JSON.parse(await file.text());
      if (!Array.isArray(parsed.entries) || !parsed.entries.every((entry) => entry && typeof entry.id === 'string' && ['incoming', 'back', 'link', 'continuity'].includes(entry.category) && typeof entry.text === 'string'
        && (entry.sameArtistText === undefined || typeof entry.sameArtistText === 'string'))
        || !parts.every((part) => Array.isArray(parsed.timeEndings?.[part]) && parsed.timeEndings[part].every((text) => typeof text === 'string'))) throw new Error('Choose an exported DJ catalogue with links and all four time-check groups.');
      pendingImport = { entries: parsed.entries, timeEndings: parsed.timeEndings };
      $('import-summary').textContent = `${parsed.entries.length} links and ${parts.reduce((count, part) => count + parsed.timeEndings[part].length, 0)} time-check endings will replace your current draft.`;
      $('import-dialog').showModal();
    } catch (error) { notice(`Import failed: ${error.message}`); }
    $('import-file').value = '';
  };
  $('cancel-import').onclick = () => { pendingImport = null; $('import-dialog').close(); };
  $('confirm-import').onclick = () => {
    data = pendingImport; pendingImport = null; filter = 'all'; $('search').value = ''; deletion = null;
    stateChanged(); select(rows()[0]?.key); $('import-dialog').close(); notice('Imported into the draft. Review and save when ready.');
  };
  window.addEventListener('beforeunload', (event) => { if (data && dirty()) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('pagehide', stopSpeech);
  globalThis.speechSynthesis?.addEventListener('voiceschanged', loadVoices);
  async function start(restoreDraft = true) {
    try {
      const response = await fetch('/api/catalogue'); if (!response.ok) throw new Error('Could not load the local catalogue.');
      const result = await response.json(); revision = result.revision; token = result.token;
      data = { entries: result.entries, timeEndings: result.timeEndings }; base = clone(data);
      try {
        const draft = restoreDraft && JSON.parse(localStorage.getItem(draftKey) || 'null');
        if (draft?.data) {
          data = draft.data;
          if (draft.revision === revision) notice('Restored your unsaved draft from this browser.');
          else { revision = draft.revision; notice('Restored an older draft. The catalogue changed on disk, so saving is blocked. Export this draft, then discard it to load the current catalogue.'); }
        }
      } catch { /* Draft storage can be unavailable; disk is the source of truth. */ }
      selected = rows()[0]?.key; stateChanged(); renderLibrary(); renderEditor(); loadVoices();
      $('workspace').setAttribute('aria-busy', 'false');
    } catch (error) { notice(`${error.message} Start this tool with npm run dj:edit.`); $('save-state').textContent = 'Connection unavailable'; }
  }
  start();
})();
