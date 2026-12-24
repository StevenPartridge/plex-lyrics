((root) => {
  'use strict';

  function download(doc, json, name) {
    // A top-level download can close Document PiP in Zen.
    const frame = doc.createElement('iframe');
    frame.hidden = true;
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    root.setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 10000);
    doc.body.append(frame);
    const link = frame.contentDocument.createElement('a');
    link.href = url;
    link.download = name + '-' + new Date().toISOString().slice(0, 10) + '.json';
    link.click();
  }

  function create(doc, handlers, createToolButton) {
    const make = tag => doc.createElement(tag);
    function button(action, text, click, className = '') {
      const element = createToolButton(doc, action, text, text);
      element.className = className;
      element.addEventListener('click', event => {
        if (event.isTrusted) click();
      });
      return element;
    }
    const option = (action, text, click) => button(action, text, click, 'plc-layout-option');
    function status() {
      const text = make('span');
      text.setAttribute('role', 'status');
      text.className = 'plc-disclosure';
      return text;
    }

    const editor = make('details');
    editor.className = 'plc-link-editor';
    editor.hidden = true;
    const summary = make('summary');
    const label = make('span');
    const notice = status();
    summary.append(label, notice);
    const form = make('form');
    form.addEventListener('submit', event => event.preventDefault());
    const input = make('input');
    input.dataset.action = 'videoLink';
    input.placeholder = 'YouTube link or video ID';
    input.setAttribute('aria-label', input.placeholder);
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.maxLength = 2048;
    const album = make('label');
    const specific = make('input');
    specific.type = 'checkbox';
    specific.dataset.action = 'albumOnly';
    album.append(specific, ' Only this album');
    const message = status();
    const actions = make('div');
    const confirmation = make('div');
    let selection;
    let busy = false;

    function confirm(removing) {
      confirmation.hidden = !removing;
      actions.hidden = removing;
      if (removing) cancel.focus();
    }
    async function save(playNow, remove = false) {
      if (!selection || busy) return;
      const youtubeId = root.PlexLyricsPipVideoLibrary.youtubeId(input.value);
      if (!remove && !youtubeId) {
        message.textContent = 'Enter a YouTube video URL or 11-character ID.';
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      const current = selection;
      busy = true;
      try {
        await handlers.editVideo({
          identity: current.identity, albumOnly: specific.checked, youtubeId, remove, playNow,
        });
      } catch {
        if (current === selection) {
          confirm(false);
          message.textContent = 'Could not update the library. Reload the saved link and try again.';
          retry.hidden = false;
        }
      } finally { busy = false; }
    }

    const later = button('saveVideo', 'Save for later', () => save(false));
    const now = button('playVideoNow', 'Play now', () => save(true));
    const remove = button('askRemoveVideo', 'Remove', () => confirm(true));
    const cancel = button('cancelRemoval', 'Cancel', () => { confirm(false); remove.focus(); });
    const retry = button('retryLibrary', 'Reload link', () => handlers.retryLibrary());
    actions.append(later, now, remove);
    confirmation.append('Remove saved link?', cancel, button('removeVideo', 'Remove video', () => save(false, true)));
    form.append(input, album, actions, confirmation, message, retry);
    editor.append(summary, form);
    function updateScope() {
      confirm(false);
      remove.hidden = !selection?.row || specific.checked !== Boolean(selection.row.album);
    }
    specific.addEventListener('change', updateScope);
    input.addEventListener('input', () => {
      input.removeAttribute('aria-invalid');
      message.textContent = '';
      confirm(false);
    });
    editor.addEventListener('toggle', () => {
      confirm(false);
      if (editor.open && !input.hidden) input.focus({ preventScroll: true });
    });
    editor.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      editor.open = false;
      summary.focus();
    });

    function setTrack(data) {
      selection = data;
      editor.open = false;
      editor.hidden = !data;
      input.value = data?.row?.youtubeId || '';
      if (!data) return;
      const { track, row, occurrence, unavailable, notice: feedback } = data;
      Object.assign(form.dataset, { artist: track.artist, title: track.title, album: track.album || '' });
      label.textContent = unavailable ? 'Video library unavailable' : row?.youtubeId ? 'Change video' : 'Add music video';
      notice.textContent = feedback || '';
      input.removeAttribute('aria-invalid');
      input.hidden = Boolean(unavailable);
      album.hidden = !track.album || Boolean(unavailable);
      specific.checked = Boolean(row?.album);
      specific.disabled = specific.checked;
      updateScope();
      now.disabled = !occurrence;
      later.disabled = Boolean(unavailable);
      retry.hidden = !unavailable;
      message.textContent = unavailable ? 'Reload the link or reopen Plex Web.' :
        occurrence ? '' : 'Play now needs the current Plex queue. You can still save a link.';
    }

    const libraryStatus = status();
    const open = option('openLibrary', 'Open video library', async () => {
      try { await handlers.openLibrary(); libraryStatus.textContent = ''; }
      catch { libraryStatus.textContent = 'Open the library from the extension’s options.'; }
    });
    const exportTracks = option('queueTemplate', 'Export loaded tracks', () => {
      const json = handlers.queueTemplate();
      if (!json) { libraryStatus.textContent = 'Play a track first.'; return; }
      try {
        download(doc, json, 'plex-video-template');
        libraryStatus.textContent = 'Review the track list before sharing.';
      } catch { libraryStatus.textContent = 'Could not export the loaded tracks.'; }
    });
    exportTracks.title = 'JSON template for this song and up to three upcoming tracks';
    exportTracks.setAttribute('aria-description', exportTracks.title);

    const legacy = make('details');
    legacy.hidden = true;
    legacy.className = 'plc-previous-checks';
    const title = make('summary');
    title.textContent = 'Previous video checks';
    const info = status();
    const exportChecks = option('exportChecks', 'Export previous checks', async () => {
      try {
        const checks = await handlers.exportChecks();
        if (checks) download(doc, JSON.stringify({ version: 1, checks }, null, 2), 'plex-video-checks');
      } catch { info.textContent = 'Could not export the previous checks.'; }
    });
    function ask(value) {
      clear.hidden = value;
      keep.hidden = destroy.hidden = !value;
      if (value) keep.focus();
    }
    const clear = option('clearHistory', 'Delete previous checks', () => ask(true));
    const keep = option('cancelClear', 'Cancel', () => { ask(false); clear.focus(); });
    const destroy = option('confirmClear', 'Delete all previous checks', async () => {
      try { await handlers.clearHistory(); legacy.hidden = true; }
      catch { info.textContent = 'Could not delete the previous checks.'; }
      ask(false);
    });
    legacy.append(title, info, exportChecks, clear, keep, destroy);
    legacy.addEventListener('toggle', () => { if (!legacy.open) ask(false); });
    ask(false);
    return {
      editor, legacy, setTrack, openLibrary: open, exportTracks, libraryStatus,
      close() { legacy.open = false; ask(false); libraryStatus.textContent = ''; },
      setLegacyCount(count) {
        legacy.hidden = count === 0;
        info.textContent = count === null ? 'Previous checks are unavailable. Close other Plex tabs and reopen PiP.' :
          count + ' stored on Plex Web for up to 30 days. Review before sharing or importing into your library.';
      },
    };
  }
  root.PlexLyricsPipVideoEditor = Object.freeze({ create });
})(globalThis);
