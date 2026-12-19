((root) => {
  const historyLabels = {
    track_missing: 'Track missing',
    video_missing: 'Video missing',
    match_rejected: 'Match rejected',
    invalid_video_url: 'Invalid video link',
    timeout: 'Video timed out',
    setup_timeout: 'Sound setup timed out',
    cue_timeout: 'Video load timed out',
    startup_timeout: 'Video start timed out',
    buffering_timeout: 'Buffering timed out',
    playback_timeout: 'Playback stalled',
    recording_mismatch: 'Recording mismatch',
  };

  function historyLabel(row) {
    if (row.playback?.status === 'failed') return historyLabels[row.playback.reason] || 'Playback failed';
    if (row.playback?.status === 'blocked') return 'Autoplay blocked';
    if (row.result === 'found') return row.source === 'Wikidata' ? 'Found via Wikidata' : 'Found';
    return historyLabels[row.reason] || 'Missing';
  }

  function create(pipWindow, handlers, { createToolButton, describe }) {
    const pipDocument = pipWindow.document;
    const history = pipDocument.createElement('details');
    history.className = 'plc-video-history';
    const summary = pipDocument.createElement('summary');
    summary.textContent = 'Video matches';
    const counts = pipDocument.createElement('p');
    const recent = pipDocument.createElement('ul');
    recent.setAttribute('aria-label', 'Recent catalog checks');
    const filter = pipDocument.createElement('label');
    filter.className = 'plc-layout-option';
    const missing = pipDocument.createElement('input');
    missing.type = 'checkbox';
    missing.dataset.action = 'missingOnly';
    filter.append(missing, ' Export missing videos only');
    const download = createToolButton(pipDocument, 'exportChecks', 'Export history (JSON)', 'Export video catalog checks as JSON');
    download.className = 'plc-layout-option';
    download.disabled = true;
    const warning = describe(download, 'plc-export-warning',
      'Exports include artists, titles, dates and match details, even for upcoming songs. Review before sharing.');
    download.addEventListener('click', async (event) => {
      if (!event.isTrusted) return;
      try {
        const checks = await handlers.exportChecks(Boolean(missing.checked));
        if (!checks || pipWindow.closed) return;
        if (!checks.length) {
          counts.textContent = 'No matching checks to export.';
          return;
        }
        const data = { version: 1, catalog: 'TheAudioDB', fallbackCatalog: 'Wikidata', exportedAt: new Date().toISOString(),
          curationPrompt: root.PlexLyricsPipVideoHistory.curationPrompt, checks };
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        // Zen closes Document PiP on a top-level download, even from its opener.
        // Keep the download in a temporary, same-origin about:blank frame.
        const frame = pipDocument.createElement('iframe');
        frame.hidden = true;
        root.setTimeout(() => {
          frame.remove();
          URL.revokeObjectURL(url);
        }, 10000);
        pipDocument.body.append(frame);
        const link = frame.contentDocument.createElement('a');
        link.href = url;
        link.download = 'plex-video-checks-' + data.exportedAt.slice(0, 10) + '.json';
        link.click();
      } catch { counts.textContent = 'Could not export video history.'; }
    });
    const copyPrompt = createToolButton(pipDocument, 'copyCurationPrompt', 'Copy curation prompt',
      'Copy the prompt to use with your JSON export in another chat');
    copyPrompt.className = 'plc-layout-option';
    const copyStatus = pipDocument.createElement('p');
    copyStatus.setAttribute('role', 'status');
    copyStatus.hidden = true;
    const manualCopy = pipDocument.createElement('textarea');
    manualCopy.readOnly = true;
    manualCopy.hidden = true;
    manualCopy.setAttribute('aria-label', 'Curation prompt');
    copyPrompt.addEventListener('click', async (event) => {
      if (!event.isTrusted) return;
      const prompt = root.PlexLyricsPipVideoHistory.curationPrompt;
      try {
        await pipWindow.navigator.clipboard.writeText(prompt);
        manualCopy.hidden = true;
        copyStatus.textContent = 'Prompt copied. Review your export before sharing.';
      } catch {
        manualCopy.value = prompt;
        manualCopy.hidden = false;
        manualCopy.focus();
        manualCopy.select();
        copyStatus.textContent = 'Copy the selected prompt. Review your export before sharing.';
      }
      copyStatus.hidden = false;
    });
    const retention = pipDocument.createElement('p');
    retention.textContent = 'Keeps the latest 500 checks. Checks aged 30 days expire when you open PiP or use history. Clearing affects all Plex accounts in this profile. Downloads and provider records stay unchanged.';
    const clear = createToolButton(pipDocument, 'clearHistory', 'Clear history', 'Clear local video match history');
    clear.disabled = true;
    const confirm = createToolButton(pipDocument, 'confirmClear', 'Delete all local checks', 'Delete all local checks');
    const cancel = createToolButton(pipDocument, 'cancelClear', 'Cancel', 'Cancel clearing history');
    for (const button of [clear, confirm, cancel]) button.className = 'plc-layout-option';
    function confirmDeletion(open) {
      clear.hidden = open;
      confirm.hidden = cancel.hidden = !open;
    }
    confirmDeletion(false);
    clear.addEventListener('click', event => {
      if (!event.isTrusted) return;
      confirmDeletion(true);
      cancel.focus();
    });
    cancel.addEventListener('click', () => { confirmDeletion(false); clear.focus(); });
    confirm.addEventListener('click', async event => {
      if (!event.isTrusted || confirm.hidden) return;
      confirmDeletion(false);
      clear.disabled = true;
      try { await handlers.clearHistory(); }
      catch { counts.textContent = 'Could not clear video history.'; clear.disabled = false; }
      if (history.open) summary.focus();
    });
    history.addEventListener('toggle', () => {
      confirmDeletion(false);
      if (history.open) handlers.reviewHistory();
    });
    const advanced = pipDocument.createElement('details');
    const title = pipDocument.createElement('summary');
    title.textContent = 'Advanced curation';
    advanced.append(title, copyPrompt, copyStatus, manualCopy);
    history.append(summary, counts, recent, retention, clear, cancel, confirm, warning, filter, download, advanced);
    return {
      element: history,
      close() {
        history.open = advanced.open = false;
        confirmDeletion(false);
        copyStatus.hidden = manualCopy.hidden = true;
      },
    };
  }

  function render(history, stats) {
    if (!history || history.hidden) return;
    const total = stats?.total || 0;
    history.querySelector('summary').textContent = total
      ? 'Video matches · ' + Math.round(stats.found / total * 100) + '% found' : 'Video matches';
    history.querySelector('p').textContent = !stats ? 'Local history unavailable.'
      : total ? stats.found + ' found · ' + (total - stats.found) + ' missing' : 'No catalog checks yet.';
    history.querySelector('[data-action="exportChecks"]').disabled = !total;
    history.querySelector('[data-action="clearHistory"]').disabled = !total;
    const rows = (stats?.recent || []).map(row => {
      const item = history.ownerDocument.createElement('li');
      item.textContent = row.artist + ' — ' + row.title + ' · ' + historyLabel(row);
      const when = history.ownerDocument.createElement('time');
      when.dateTime = row.checkedAt;
      when.textContent = new Date(row.checkedAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
      item.appendChild(when);
      return item;
    });
    history.querySelector('ul').replaceChildren(...rows);
  }

  root.PlexLyricsPipHistoryView = Object.freeze({ create, render });
})(typeof globalThis !== 'undefined' ? globalThis : window);
