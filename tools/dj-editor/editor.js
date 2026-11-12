/* Local authoring interface; not loaded or packaged by the extension. */
(() => {
  const $ = (id) => document.getElementById(id);
  const content = globalThis.PlexLyricsPipDjContent;
  const model = globalThis.DjStudioModel;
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
  let data, base, revision, token, selected, filter = 'all', deletion, voices = [], speaking = false;
  let saving = false, storageWarning = false, spoken = '', pendingImport, activeTextarea = $('text');
  let albumIndex = 0, trackIndex = 0, albumMode = false;
  const audition = globalThis.DjStudioAudition.create(globalThis.speechSynthesis, { onChange(state) {
    speaking = state.active;
    $('listen').textContent = state.active && !albumMode ? '■ Stop' : '▶ Listen';
    $('stop-album').disabled = !state.active;
    $('speech-status').textContent = state.message;
    $('album-speech-status').textContent = state.item ? `${state.item.label} · ${state.index + 1}/${state.total} · ${state.message}` : state.message;
    $('audition-text').textContent = state.item?.text || '';
  } });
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
    $('workspace').inert = saving; $('album-workspace').inert = saving;
    $('save').textContent = saving ? 'Saving…' : 'Save to catalogue';
    $('save-state').textContent = changed ? 'Unsaved draft' : 'Catalogue saved';
    $('total').textContent = rows().length + data.songCatalogues.flatMap((album) => album.songs.flatMap((song) => song.texts)).length;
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
      const result = content.createDeck(() => 0, [row.entry], data.songCatalogues).next(context());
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
  function stopSpeech() { audition.stop(); }
  function loadVoices() {
    const old = voices[Number($('voice').value)]?.voiceURI;
    const albumOld = voices[Number($('album-voice').value)]?.voiceURI;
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
    $('album-voice').replaceChildren(...[...$('voice').options].map((option) => option.cloneNode(true)));
    const albumChoice = voices.findIndex((voice) => voice.voiceURI === albumOld);
    $('album-voice').value = albumChoice >= 0 ? String(albumChoice) : $('voice').value;
    if (data) { updatePreview(); validateAlbumDraft(); }
    if (!voices.length) $('speech-status').textContent = 'This browser exposes no local voices. Try your usual browser with an installed system voice.';
    else if ($('speech-status').textContent.startsWith('This browser exposes no local voices.')) $('speech-status').textContent = '';
  }
  async function save() {
    try { model.validateCatalogue(data); } catch (error) { notice(error.message); return; }
    saving = true; stopSpeech(); stateChanged();
    try {
      const response = await fetch('/api/catalogue', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-DJ-Editor': token },
        body: JSON.stringify({ ...data, revision }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error);
      revision = result.revision; data = model.mergeDraft(result, result); base = clone(data);
      deletion = null; renderLibrary(); renderEditor(); renderAlbums(); notice('Saved to pip-dj-content.js. ZIP install: rebuild and load the updated package, then reload Plex. Source-loaded install: reload the extension and Plex.');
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
  $('undo').onclick = () => { if (!deletion) return; data = deletion.data; selected = deletion.selected; deletion = null; stopSpeech(); stateChanged(); select(selected); renderAlbums(); notice('Deletion undone.'); };
  for (const name of ['scenario', 'previous-title', 'previous-artist', 'current-title', 'current-artist', 'preview-time']) {
    $(name).addEventListener('input', () => { stopSpeech(); updatePreview(); });
  }
  $('voice').onchange = stopSpeech;
  $('listen').onclick = () => {
    if (speaking) { stopSpeech(); return; }
    if (spoken) audition.start([{ text: spoken, label: titleFor(current()) }], voices[Number($('voice').value) || 0]);
  };
  $('save').onclick = save;
  $('discard').onclick = () => {
    if (!window.confirm('Discard this unsaved draft and reload the catalogue from disk?')) return;
    stopSpeech(); clearUndo();
    try { localStorage.removeItem(draftKey); } catch { /* The draft still reloads from disk. */ }
    notice('Draft discarded.'); start(false);
  };
  $('export').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 2, ...data }, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'dj-catalogue.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('import').onclick = () => $('import-file').click();
  $('import-file').onchange = async () => {
    const file = $('import-file').files[0]; if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error('Choose a JSON file smaller than 1 MB.');
      const parsed = JSON.parse(await file.text());
      if (parsed.version !== undefined && parsed.version !== 2) throw new Error('Unsupported Studio export version.');
      if (!Array.isArray(parsed.entries) || !parsed.entries.every((entry) => entry && typeof entry.id === 'string' && ['incoming', 'back', 'link', 'continuity'].includes(entry.category) && typeof entry.text === 'string'
        && (entry.sameArtistText === undefined || typeof entry.sameArtistText === 'string'))
        || !parts.every((part) => Array.isArray(parsed.timeEndings?.[part]) && parsed.timeEndings[part].every((text) => typeof text === 'string'))) throw new Error('Choose an exported DJ catalogue with links and all four time-check groups.');
      const candidate = model.mergeDraft(parsed, data);
      model.validateCatalogue(candidate); pendingImport = candidate;
      $('import-summary').textContent = `${parsed.entries.length} links and ${parts.reduce((count, part) => count + parsed.timeEndings[part].length, 0)} time-check endings, plus ${pendingImport.songCatalogues.length} albums, will replace your current draft. Legacy imports retain existing albums.`;
      $('import-dialog').showModal();
    } catch (error) { notice(`Import failed: ${error.message}`); }
    $('import-file').value = '';
  };
  $('cancel-import').onclick = () => { pendingImport = null; $('import-dialog').close(); };
  $('confirm-import').onclick = () => {
    if (!pendingImport) return;
    stopSpeech(); deletion = { data: clone(data), selected }; data = pendingImport; pendingImport = null; filter = 'all'; $('search').value = '';
    stateChanged(); select(rows()[0]?.key); renderAlbums(); $('import-dialog').close(); notice('Imported into the draft. Review and save when ready.', true);
  };
  window.addEventListener('beforeunload', (event) => { if (data && dirty()) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('pagehide', stopSpeech);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopSpeech(); });
  globalThis.speechSynthesis?.addEventListener('voiceschanged', loadVoices);
  async function start(restoreDraft = true) {
    try {
      const response = await fetch('/api/catalogue'); if (!response.ok) throw new Error('Could not load the local catalogue.');
      const result = await response.json(); revision = result.revision; token = result.token;
      data = model.mergeDraft(result, result); base = clone(data);
      try {
        const draft = restoreDraft && JSON.parse(localStorage.getItem(draftKey) || 'null');
        if (draft?.data) {
          data = model.mergeDraft(draft.data, base);
          if (draft.revision === revision) notice('Restored your unsaved draft from this browser.');
          else { revision = draft.revision; notice('Restored an older draft. The catalogue changed on disk, so saving is blocked. Export this draft, then discard it to load the current catalogue.'); }
        }
      } catch { /* Draft storage can be unavailable; disk is the source of truth. */ }
      stopSpeech(); selected = rows()[0]?.key; stateChanged(); renderLibrary(); renderEditor(); renderAlbums(); loadVoices();
      $('workspace').setAttribute('aria-busy', 'false');
    } catch (error) { notice(`${error.message} Start this tool with npm run dj:edit.`); $('save-state').textContent = 'Connection unavailable'; }
  }
  const album = () => data.songCatalogues[albumIndex];
  const track = () => album()?.songs[trackIndex];
  const lines = (id) => $(id).value.split('\n').map((value) => value.trim()).filter(Boolean);
  function validateAlbumDraft() {
    let error = '';
    try { model.validateCatalogue(data); } catch (problem) { error = problem.message; }
    $('album-validation').textContent = error;
    $('audition-album').disabled = Boolean(error) || !album() || !voices.length;
    return !error;
  }
  function albumChanged(render = true) {
    stopSpeech(); clearUndo(); stateChanged(); if (render) renderAlbums(); else validateAlbumDraft();
  }
  function undoableAlbumChange(change, message) {
    stopSpeech(); deletion = { data: clone(data), selected }; change();
    stateChanged(); renderAlbums(); notice(message, true);
  }
  function renderAlbums() {
    albumIndex = Math.max(0, Math.min(albumIndex, data.songCatalogues.length - 1));
    $('album-list').replaceChildren();
    data.songCatalogues.forEach((item, index) => {
      const button = document.createElement('button'); button.className = 'filter';
      button.textContent = item.title || item.id || 'Untitled album'; button.setAttribute('aria-pressed', String(index === albumIndex));
      button.onclick = () => { stopSpeech(); albumIndex = index; trackIndex = 0; renderAlbums(); }; $('album-list').append(button);
    });
    const item = album(); $('album-fields').hidden = !item; $('no-album').hidden = Boolean(item);
    $('add-track').disabled = $('delete-album').disabled = !item; $('album-tracks').replaceChildren();
    $('album-heading').textContent = item?.title || 'Albums'; if (!item) { validateAlbumDraft(); return; }
    for (const [id, value] of Object.entries({ 'album-id': item.id, 'album-title': item.title,
      'album-artist': item.artists[0], 'artist-aliases': item.artists.slice(1).join('\n'),
      'spoken-artist': item.spokenArtist || '', 'album-notes': item.notes || '' })) $(id).value = value;
    trackIndex = Math.max(0, Math.min(trackIndex, item.songs.length - 1));
    item.songs.forEach((song, index) => {
      const button = document.createElement('button'); button.className = 'script-row';
      button.setAttribute('aria-current', String(index === trackIndex));
      button.textContent = `${String(index + 1).padStart(2, '0')} · ${song.title || 'Untitled track'} · ${song.texts.length} bits${song.interlude ? ' · interlude' : ''}`;
      button.onclick = () => { stopSpeech(); trackIndex = index; renderAlbums(); }; $('album-tracks').append(button);
    });
    const song = track(); $('track-fields').hidden = !song; if (!song) { validateAlbumDraft(); return; }
    $('track-heading').textContent = `Track ${trackIndex + 1} · ${song.title}`;
    $('track-title').value = song.title; $('track-aliases').value = song.aliases.join('\n');
    $('spoken-title').value = song.spokenTitle || ''; $('interlude').checked = Boolean(song.interlude);
    $('track-up').disabled = trackIndex === 0; $('track-down').disabled = trackIndex === item.songs.length - 1;
    $('album-bits').replaceChildren(); $('add-bit').disabled = song.texts.length >= 3;
    song.texts.forEach((text, index) => {
      const label = document.createElement('label'); label.textContent = `Spoken bit ${index + 1}`;
      const textarea = document.createElement('textarea'); textarea.value = text; textarea.rows = 3;
      textarea.setAttribute('aria-label', `Spoken bit ${index + 1}`);
      const preview = document.createElement('blockquote'); preview.className = 'bit-preview';
      const refresh = () => { preview.textContent = content.renderSongText(item, song, song.texts[index]); };
      textarea.oninput = () => { song.texts[index] = textarea.value; albumChanged(false); refresh(); };
      label.append(textarea); $('album-bits').append(label, preview); refresh();
      const hear = document.createElement('button'); hear.textContent = `Hear bit ${index + 1}`;
      hear.onclick = () => { if (validateAlbumDraft()) audition.start([{ text: content.renderSongText(item, song, song.texts[index]),
        label: `${item.title} · ${trackIndex + 1}. ${song.title} · variant ${index + 1}` }], voices[Number($('album-voice').value) || 0]); };
      $('album-bits').append(hear);
      if (song.texts.length > 2) {
        const remove = document.createElement('button'); remove.textContent = `Delete bit ${index + 1}`;
        remove.onclick = () => undoableAlbumChange(() => song.texts.splice(index, 1), 'Deleted bit from draft.'); $('album-bits').append(remove);
      }
    });
    validateAlbumDraft();
  }
  function refreshBitPreviews() {
    const previews = [...$('album-bits').children].filter((element) => element.className === 'bit-preview');
    previews.forEach((element, index) => { element.textContent = content.renderSongText(album(), track(), track().texts[index]); });
  }
  function mode(albums) {
    stopSpeech(); albumMode = albums; $('workspace').hidden = albums; $('album-workspace').hidden = !albums;
    $('links-mode').setAttribute('aria-pressed', String(!albums)); $('albums-mode').setAttribute('aria-pressed', String(albums));
    if (albums) renderAlbums();
  }
  $('links-mode').onclick = () => mode(false); $('albums-mode').onclick = () => mode(true);
  for (const [id, field] of [['album-id', 'id'], ['album-title', 'title'], ['spoken-artist', 'spokenArtist'], ['album-notes', 'notes']]) {
    $(id).oninput = () => {
      const item = album(); if (!item) return;
      if (['spokenArtist', 'notes'].includes(field) && !$(id).value) delete item[field]; else item[field] = $(id).value;
      albumChanged(false);
      refreshBitPreviews();
    };
    $(id).onchange = renderAlbums;
  }
  for (const id of ['album-artist', 'artist-aliases']) $(id).oninput = () => {
    album().artists = [$('album-artist').value, ...lines('artist-aliases')]; albumChanged(false); refreshBitPreviews();
  };
  for (const [id, field] of [['track-title', 'title'], ['spoken-title', 'spokenTitle']]) {
    $(id).oninput = () => { if (!track()) return; if (field === 'spokenTitle' && !$(id).value) delete track()[field]; else track()[field] = $(id).value; albumChanged(false); refreshBitPreviews(); };
    $(id).onchange = renderAlbums;
  }
  $('track-aliases').oninput = () => { track().aliases = lines('track-aliases'); albumChanged(false); };
  $('interlude').onchange = () => { track().interlude = $('interlude').checked; albumChanged(); };
  $('add-album').onclick = () => {
    let index = 1; while (data.songCatalogues.some((item) => item.id === `new-album-${index}`)) index++;
    data.songCatalogues.push({ id: `new-album-${index}`, title: '', artists: [''], songs: [{ title: '', aliases: [], texts: ['', ''] }] });
    albumIndex = data.songCatalogues.length - 1; trackIndex = 0; albumChanged(); $('album-title').focus();
  };
  $('delete-album').onclick = () => undoableAlbumChange(() => data.songCatalogues.splice(albumIndex, 1), 'Deleted album from draft.');
  $('add-track').onclick = () => { album().songs.push({ title: '', aliases: [], texts: ['', ''] }); trackIndex = album().songs.length - 1; albumChanged(); $('track-title').focus(); };
  $('delete-track').onclick = () => undoableAlbumChange(() => album().songs.splice(trackIndex, 1), 'Deleted track from draft.');
  for (const [id, offset] of [['track-up', -1], ['track-down', 1]]) $(id).onclick = () => {
    const songs = album().songs, next = trackIndex + offset;
    if (next < 0 || next >= songs.length) return;
    undoableAlbumChange(() => { [songs[trackIndex], songs[next]] = [songs[next], songs[trackIndex]]; trackIndex = next; }, 'Track order changed.');
  };
  $('add-bit').onclick = () => { if (track().texts.length < 3) { track().texts.push(''); albumChanged(); } };
  $('album-voice').onchange = stopSpeech; $('stop-album').onclick = stopSpeech;
  $('audition-mode').onchange = stopSpeech;
  $('audition-album').onclick = () => {
    if (!validateAlbumDraft()) return;
    const item = album();
    const items = item.songs.flatMap((song, index) => song.texts.slice(0, $('audition-mode').value === 'first' ? 1 : 3).map((text, variant) => ({
      text: content.renderSongText(item, song, text), label: `${item.title} · ${index + 1}. ${song.title} · variant ${variant + 1}` })));
    audition.start(items, voices[Number($('album-voice').value) || 0]);
  };
  start();
})();
