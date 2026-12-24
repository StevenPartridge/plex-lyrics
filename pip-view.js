((root) => {
  // Below this height the full transport would overlap the rating and lyrics dock.
  const MIN_FULL_COMPACT_HEIGHT = 212;
  function create(pipWindow, source, handlers = {}, initialPreferences) {
    const core = root.PlexLyricsPipCore;
    const clamp = core.clamp;
    const formatTime = core.formatTime;
    let preferences = core.normalizePreferences(initialPreferences);
    let lastPresentationHidden = null;
    let lastRenderedPlaybackSnapshot = null;
    let pendingRating = null;
    let lastSignature = '';
    let scrollAnimationFrame = null;
    let lyricMeasureKey = '';
    let typicalLyricWidth = 0;
    let measureContext = null;
    let lastLayout = '';
    let videoEditor;
    // Remember only primitives which affect a section's DOM. Keep reading
    // Plex on every refresh so replaced controls and late metadata still win.
    const rendered = new Map();

  function changed(section, ...values) {
    const previous = rendered.get(section);
    if (previous && values.every((value, i) => previous[i] === value)) return false;
    rendered.set(section, values);
    return true;
  }

  function getPipDocument() {
    try {
      return pipWindow && !pipWindow.closed ? pipWindow.document : null;
    } catch (error) {
      return null;
    }
  }

  function isPipOpen() {
    try {
      return Boolean(pipWindow && !pipWindow.closed);
    } catch (error) {
      return false;
    }
  }

  function getStylePixels(style, property) {
    const value = Number.parseFloat(style[property]);
    return Number.isFinite(value) ? value : 0;
  }

  function measureCompactControllerHeight() {
    const pipDocument = getPipDocument();
    if (!pipDocument) {
      return 240;
    }
    const controller = pipDocument.querySelector('.plc-controller');
    if (pipDocument.body.dataset.layout === 'tiny') return 32;
    if (pipDocument.body.dataset.layout === 'slim') {
      return pipWindow.innerWidth >= 240 ? MIN_FULL_COMPACT_HEIGHT : 88;
    }
    const identity = pipDocument.querySelector('.plc-identity');
    const transport = pipDocument.querySelector('.plc-transport');
    const playbackStack = pipDocument.querySelector('.plc-playback-stack');
    const volume = pipDocument.querySelector('.plc-volume');
    const volumeValue = pipDocument.querySelector('.plc-volume-value');
    const volumeButton = pipDocument.querySelector('.plc-volume-button');
    const timeline = pipDocument.querySelector('.plc-timeline');
    const bottomDock = pipDocument.querySelector('.plc-bottom-dock');
    if (!controller || !identity || !transport || !playbackStack || !volume
      || !volumeValue || !volumeButton || !timeline || !bottomDock) {
      return 240;
    }

    const playbackStyle = pipWindow.getComputedStyle(playbackStack);
    const volumeStyle = pipWindow.getComputedStyle(volume);
    const controllerStyle = pipWindow.getComputedStyle(controller);
    const playbackHeight = identity.getBoundingClientRect().height
      + transport.getBoundingClientRect().height
      + getStylePixels(playbackStyle, 'rowGap')
      + getStylePixels(playbackStyle, 'paddingTop')
      + getStylePixels(playbackStyle, 'paddingBottom');
    const volumeHeight = volumeValue.getBoundingClientRect().height
      + 58
      + volumeButton.getBoundingClientRect().height
      + (getStylePixels(volumeStyle, 'rowGap') * 2)
      + getStylePixels(volumeStyle, 'paddingTop')
      + getStylePixels(volumeStyle, 'paddingBottom');
    const controllerGap = getStylePixels(controllerStyle, 'rowGap');
    return Math.max(MIN_FULL_COMPACT_HEIGHT, Math.ceil(
      Math.max(
        playbackHeight + bottomDock.getBoundingClientRect().height + controllerGap,
        volumeHeight,
      )
      + timeline.getBoundingClientRect().height
      + controllerGap
      + getStylePixels(controllerStyle, 'paddingTop')
      + getStylePixels(controllerStyle, 'paddingBottom'),
    ));
  }

  function createToolButton(pipDocument, action, text, label) {
    const button = pipDocument.createElement('button');
    button.className = 'plc-tool';
    button.type = 'button';
    button.dataset.action = action;
    button.textContent = text;
    button.setAttribute('aria-label', label);
    button.title = label;
    return button;
  }

  function setupPipDocument() {
    const pipDocument = getPipDocument();
    if (!pipDocument) {
      return;
    }
    pipDocument.title = 'Plex Lyrics Controller';
    pipDocument.documentElement.lang = root.document.documentElement.lang || 'en';

    const style = pipDocument.createElement('style');
    style.textContent = `
      :root {
        color-scheme: dark;
        --gold: #efb443;
        --gold-bright: #ffd27b;
        --ink: #0b0d11;
        --panel: #171b22;
        --muted: #9aa5b5;
        --lyrics-font-size: 20px;
        --controller-inset: 8px;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      * { box-sizing: border-box; }
      html, body {
        width: 100%; height: 100%; margin: 0; overflow: hidden;
        background: var(--ink); color: #f5f3ed;
      }
      button { font: inherit; touch-action: manipulation; }
      button, input { -webkit-tap-highlight-color: transparent; }
      button:focus-visible { outline: 2px solid var(--gold-bright); outline-offset: 2px; }
      [hidden] { display: none !important; }

      .plc-pip-shell {
        display: grid; grid-template-rows: auto minmax(0, 1fr);
        width: 100%; height: 100%; overflow: hidden;
        background:
          linear-gradient(180deg, #12161d 0%, var(--ink) 100%);
        border: 0;
      }
      .plc-controller {
        position: relative; z-index: 2; isolation: isolate; display: grid;
        grid-template-columns: minmax(0,1fr) 48px; grid-template-rows: auto auto auto;
        column-gap: 4px; row-gap: 10px;
        padding: 8px var(--controller-inset) 0; overflow: hidden; overflow: clip;
        background: linear-gradient(180deg, rgba(20,27,39,.98), rgba(13,18,27,.98));
        box-shadow: 0 12px 30px rgba(0,0,0,.28);
      }
      .plc-controller > :not(.plc-artwork, .plc-corner-leaf) { position: relative; z-index: 1; }
      .plc-artwork {
        position: absolute; inset: 0; z-index: 0; overflow: hidden; border-radius: inherit;
        background: #111722; pointer-events: none;
      }
      .plc-artwork-image {
        width: 78%; height: 100%; object-fit: cover; object-position: left center;
        opacity: .26; filter: saturate(.65) contrast(1.08); transform: scale(1.04);
      }
      .plc-artwork::after {
        position: absolute; inset: 0; content: "";
        background:
          linear-gradient(90deg, rgba(17,23,34,.02) 0%, rgba(17,23,34,.42) 38%, rgba(17,23,34,.98) 82%),
          linear-gradient(180deg, rgba(17,23,34,.36) 0%, rgba(17,23,34,.16) 42%, rgba(13,18,27,.94) 100%);
      }
      .plc-corner-leaf {
        position: absolute; top: 0; left: 0; z-index: 8; display: block;
        width: 44px; height: 44px; padding: 0; overflow: visible;
        border: 0; background: transparent; color: #fff; cursor: pointer;
      }
      .plc-corner-leaf__surface {
        position: absolute; top: 0; left: 0; display: grid; width: 22px; height: 22px;
        grid-template-columns: auto 0; align-items: center; justify-content: center; gap: 0;
        padding: 0 3px 0 6px; overflow: hidden; border-radius: 0 0 10px 0;
        background: rgba(25,32,43,.92); box-shadow: 2px 2px 10px rgba(0,0,0,.24);
        white-space: nowrap; transition: width 150ms cubic-bezier(.2,.8,.2,1), height 150ms cubic-bezier(.2,.8,.2,1), background-color 150ms ease;
      }
      .plc-corner-leaf__icon {
        grid-column: 1; grid-row: 1; display: grid; min-width: 0; place-items: center;
        font-size: 13px; font-weight: 650; line-height: 1; transition: font-size 150ms ease;
      }
      .plc-corner-leaf__label {
        grid-column: 2; grid-row: 1; min-width: 0; max-width: 0; overflow: hidden;
        font-size: 9px; font-weight: 900; line-height: 1; opacity: 0; transform: translateX(3px);
        transition: max-width 150ms ease, opacity 100ms ease, transform 150ms ease;
      }
      .plc-corner-leaf:hover .plc-corner-leaf__surface,
      .plc-corner-leaf:focus-visible .plc-corner-leaf__surface {
        width: 64px; height: 30px; grid-template-columns: auto minmax(0,1fr); justify-content: stretch; gap: 4px;
        background: rgba(48,31,30,.97);
      }
      .plc-corner-leaf:hover .plc-corner-leaf__label,
      .plc-corner-leaf:focus-visible .plc-corner-leaf__label {
        max-width: 100%; opacity: 1; transform: none;
      }
      .plc-corner-leaf:hover .plc-corner-leaf__icon,
      .plc-corner-leaf:focus-visible .plc-corner-leaf__icon { font-size: 15px; }
      .plc-corner-leaf:focus-visible { outline: none; }
      .plc-corner-leaf:focus-visible .plc-corner-leaf__surface {
        outline: 2px solid var(--gold-bright); outline-offset: -1px;
      }

      .plc-primary {
        grid-column: 1; grid-row: 1; display: grid; min-width: 0; min-height: 116px; align-items: stretch;
      }
      .plc-playback-stack {
        display: grid; min-width: 0; gap: 9px; align-content: center; padding: 3px 0 0;
      }
      .plc-bottom-dock {
        grid-column: 1; grid-row: 2; display: grid;
        grid-template-columns: 100px 38px;
        gap: 4px; align-items: stretch; justify-content: start; overflow: hidden;
        transition: grid-template-columns 190ms cubic-bezier(.2,.8,.2,1);
      }
      .plc-bottom-dock[data-rating-open="true"] {
        grid-template-columns: 100px 148px;
      }
      .plc-tool {
        display: grid; min-width: 0; height: 44px; place-items: center;
        padding: 0 6px; border: 1px solid rgba(255,255,255,.12); border-radius: 10px;
        background: rgba(255,255,255,.045); color: #cbd2dd; cursor: pointer;
        font-size: 11px; font-weight: 650; letter-spacing: .01em;
      }
      .plc-tool:hover { background: rgba(255,255,255,.09); color: #fff; }
      .plc-tool[aria-pressed="true"] {
        border-color: rgba(255,200,79,.7); background: rgba(229,160,13,.2); color: var(--gold-bright);
      }
      .plc-tool:disabled { opacity: .36; cursor: default; }

      .plc-lyrics-control {
        display: grid; width: 100px; max-width: 100%; grid-template-columns: 28px minmax(0,1fr) 28px; min-width: 0; height: 44px;
        overflow: hidden; border: 1px solid rgba(255,255,255,.12); border-radius: 10px;
        background: rgba(255,255,255,.045);
      }
      .plc-lyrics-control[data-lyrics-hidden="true"] { grid-template-columns: minmax(0,1fr); }
      .plc-lyrics-control .plc-tool {
        height: 42px; padding: 0 3px; border: 0; border-radius: 0; background: transparent;
      }
      .plc-lyrics-control .plc-tool + .plc-tool { border-left: 1px solid rgba(255,255,255,.1); }
      .plc-lyrics-control .plc-tool:hover { background: rgba(255,255,255,.09); }
      .plc-lyrics-control .plc-lyrics-toggle { padding-inline: 4px; }
      .plc-lyrics-control[data-lyrics-hidden="true"] .plc-lyrics-toggle { border-left: 0; }

      .plc-rating-panel {
        position: relative; width: 100%; max-width: 148px; min-width: 0; height: 44px; overflow: hidden;
        border: 1px solid rgba(255,255,255,.12); border-radius: 10px;
        background: rgba(255,255,255,.045);
        transition: border-color 160ms ease, background-color 160ms ease;
      }
      .plc-rating-panel[data-open="true"] {
        border-color: rgba(255,200,79,.48); background: rgba(229,160,13,.075);
      }
      .plc-rating-panel:has(.plc-rating-hit:focus-visible) {
        box-shadow: inset 0 0 0 2px var(--gold-bright);
      }
      .plc-rating-trigger {
        position: absolute; inset: 0; z-index: 2; display: grid; width: 100%; height: 100%; place-items: center;
        padding: 0; border: 0; background: transparent; color: #b7c0cd; cursor: pointer;
        line-height: 1; opacity: 1; transform: scale(1);
        transition: opacity 100ms ease, transform 170ms cubic-bezier(.2,.8,.2,1), background-color 120ms ease;
      }
      .plc-rating-trigger:hover { background: rgba(255,255,255,.06); color: #fff; }
      .plc-rating-trigger:disabled { cursor: default; opacity: .35; }
      .plc-rating-compact-star {
        grid-area: 1 / 1; color: currentColor; font-size: 20px; line-height: 1;
        transition: opacity 140ms ease, transform 170ms cubic-bezier(.2,.8,.2,1);
      }
      .plc-rating-compact-value {
        grid-area: 1 / 1; color: var(--gold-bright); font-size: 13px; font-weight: 700;
        font-variant-numeric: tabular-nums; letter-spacing: -.04em; opacity: 0;
      }
      .plc-rating-trigger[data-rated="true"] .plc-rating-compact-star {
        color: #8b7040; font-size: 31px; opacity: .24; transform: rotate(-8deg) scale(1.08);
      }
      .plc-rating-trigger[data-rated="true"] .plc-rating-compact-value { opacity: 1; }
      .plc-rating-panel[data-open="true"] .plc-rating-trigger {
        pointer-events: none; opacity: 0; transform: scale(.68);
      }
      .plc-rating-picker {
        position: absolute; inset: 0; z-index: 1; display: grid; min-width: 0; place-items: center;
        opacity: 0; pointer-events: none; transform: translateX(-8px) scaleX(.72); transform-origin: left center;
        transition: opacity 120ms ease 30ms, transform 190ms cubic-bezier(.2,.8,.2,1);
      }
      .plc-rating-panel[data-open="true"] .plc-rating-picker {
        opacity: 1; pointer-events: auto; transform: none;
      }
      .plc-rating-visuals {
        display: grid; width: 100%; height: 100%; grid-template-columns: repeat(5,minmax(0,1fr));
        align-items: center; padding: 0 5px; pointer-events: none;
      }
      .plc-rating-star-visual {
        position: relative; display: block; width: 1em; height: 1em; min-width: 0; justify-self: center;
        color: #626d7d; font-size: clamp(19px,7vw,24px); line-height: 1;
      }
      .plc-rating-star-outline, .plc-rating-star-fill {
        position: absolute; top: 0; left: 0; display: block; width: 100%; height: 100%;
      }
      .plc-rating-star-fill {
        width: var(--rating-fill, 0%); overflow: hidden;
        color: var(--gold-bright); white-space: nowrap;
      }
      .plc-rating-hits {
        position: absolute; inset: 0; display: grid; grid-template-columns: repeat(10,minmax(0,1fr));
      }
      .plc-rating-hit {
        min-width: 0; height: 100%; padding: 0; border: 0; background: transparent; cursor: pointer;
      }
      .plc-rating-hit:hover, .plc-rating-hit:focus-visible { background: rgba(255,255,255,.055); }
      .plc-rating-hit:focus-visible {
        outline: 2px solid var(--gold-bright); outline-offset: -2px; border-radius: 3px;
      }

      .plc-identity { min-width: 0; padding: 5px 8px 0 12px; text-align: left; }
      .plc-kicker {
        margin-bottom: 5px; color: var(--gold-bright); font-size: 9px; font-weight: 650;
        letter-spacing: .18em; line-height: 1; text-transform: uppercase;
      }
      .plc-track-title, .plc-track-meta {
        min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .plc-track-title { font-size: 20px; font-weight: 720; line-height: 1.2; letter-spacing: -.025em; }
      .plc-track-meta { margin-top: 4px; color: #b3bcc9; font-size: 11.5px; font-weight: 450; line-height: 1.4; }

      .plc-transport { display: grid; grid-template-columns: repeat(3, 48px); gap: 13px; justify-content: center; align-items: center; }
      .plc-transport-button {
        display: grid; width: 48px; height: 48px; place-items: center; justify-self: center; padding: 0;
        border: 1px solid rgba(255,255,255,.08); border-radius: 50%;
        background: rgba(255,255,255,.035); color: #f9f5ec; cursor: pointer;
      }
      .plc-transport-button[data-action="playPause"] {
        width: 52px; height: 52px; margin: -2px;
        border-color: var(--gold-bright); background: var(--gold-bright); color: #292012;
        box-shadow: 0 4px 18px rgba(0,0,0,.2);
      }
      .plc-transport-button:hover { transform: translateY(-1px); background: rgba(255,255,255,.11); }
      .plc-transport-button[data-action="playPause"]:hover { background: #ffdfa1; }
      .plc-transport-button:disabled { opacity: .35; cursor: default; transform: none; }
      .plc-icon { position: relative; display: block; width: 18px; height: 18px; }
      .plc-transport-button[data-action="previous"] .plc-icon::before,
      .plc-transport-button[data-action="next"] .plc-icon::before,
      .plc-transport-button[data-action="playPause"][data-state="paused"] .plc-icon::before {
        position: absolute; top: 2px; width: 0; height: 0; content: "";
      }
      .plc-transport-button[data-action="previous"] .plc-icon::before {
        left: 5px; border-top: 7px solid transparent; border-right: 10px solid currentColor; border-bottom: 7px solid transparent;
      }
      .plc-transport-button[data-action="next"] .plc-icon::before {
        left: 3px; border-top: 7px solid transparent; border-bottom: 7px solid transparent; border-left: 10px solid currentColor;
      }
      .plc-transport-button[data-action="previous"] .plc-icon::after,
      .plc-transport-button[data-action="next"] .plc-icon::after,
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::before,
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::after {
        position: absolute; content: ""; background: currentColor;
      }
      .plc-transport-button[data-action="previous"] .plc-icon::after { top: 2px; left: 1px; width: 3px; height: 14px; }
      .plc-transport-button[data-action="next"] .plc-icon::after { top: 2px; right: 1px; width: 3px; height: 14px; }
      .plc-transport-button[data-action="playPause"][data-state="paused"] .plc-icon::before {
        left: 6px; border-top: 8px solid transparent; border-bottom: 8px solid transparent; border-left: 12px solid currentColor;
      }
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::before,
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::after {
        top: 2px; width: 4px; height: 15px; border-radius: 1px;
      }
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::before { left: 4px; }
      .plc-transport-button[data-action="playPause"][data-state="playing"] .plc-icon::after { right: 4px; }

      .plc-timeline {
        grid-column: 1 / -1; grid-row: 3; display: grid;
        grid-template-columns: 1fr 1fr; grid-template-rows: 24px; align-items: end;
        margin: 0 calc(-1 * var(--controller-inset));
      }
      .plc-time {
        grid-row: 1; align-self: end; z-index: 1;
        padding: 0 var(--controller-inset) 7px; pointer-events: none;
        color: #a4aebb; font-size: 10px; font-variant-numeric: tabular-nums; font-weight: 550;
      }
      .plc-time-elapsed { grid-column: 1; }
      .plc-time-duration { grid-column: 2; text-align: right; }
      .plc-progress {
        position: relative; grid-column: 1 / -1; grid-row: 1; width: 100%; height: 24px;
        padding: 0; border: 0; background: transparent; cursor: pointer;
      }
      .plc-progress::before {
        position: absolute; right: 0; bottom: 0; left: 0; height: 2px;
        background: rgba(149,160,178,.25); content: "";
        transition: height 140ms cubic-bezier(.2,.8,.2,1), background-color 140ms ease;
      }
      .plc-progress-fill {
        position: absolute; bottom: 0; left: 0; width: 0; height: 2px;
        background: linear-gradient(90deg, #d58d00, var(--gold-bright));
        transition: width 280ms linear, height 140ms cubic-bezier(.2,.8,.2,1);
      }
      .plc-progress-fill::after {
        position: absolute; top: 50%; right: -5px; width: 10px; height: 10px;
        border-radius: 50%; background: var(--gold-bright); box-shadow: 0 0 0 3px rgba(229,160,13,.15);
        content: ""; opacity: 0; transform: translateY(-50%) scale(.72);
        transition: opacity 100ms ease, transform 140ms cubic-bezier(.2,.8,.2,1);
      }
      .plc-progress:not(:disabled):hover::before,
      .plc-progress:focus-visible::before,
      .plc-progress:not(:disabled):hover .plc-progress-fill,
      .plc-progress:focus-visible .plc-progress-fill { height: 6px; }
      .plc-progress:not(:disabled):hover .plc-progress-fill::after,
      .plc-progress:focus-visible .plc-progress-fill::after {
        opacity: 1; transform: translateY(-50%) scale(1);
      }
      .plc-progress:focus-visible { outline-offset: -2px; }
      .plc-progress:disabled { cursor: default; }

      .plc-volume {
        grid-column: 2; grid-row: 1 / 3;
        display: grid; grid-template-rows: 11px minmax(58px,1fr) 32px; gap: 6px; place-items: center;
        min-width: 0; padding: 3px 0; border-left: 1px solid rgba(255,255,255,.07);
      }
      .plc-volume-button {
        position: relative; display: grid; width: 32px; height: 32px; place-items: center; padding: 0;
        border: 1px solid rgba(255,255,255,.12); border-radius: 50%;
        background: rgba(255,255,255,.045); color: #d8dee8; cursor: pointer;
      }
      .plc-volume-icon { display: block; width: 22px; height: 22px; overflow: visible; }
      .plc-volume-waves { transition: opacity 120ms ease; }
      .plc-volume-button::after { display: none; content: ""; }
      .plc-volume-button[data-muted="true"]::after {
        position: absolute; top: 7px; left: 16px; display: block; width: 2px; height: 18px;
        border-radius: 2px; background: #ef6b6b; transform: rotate(42deg);
      }
      .plc-volume-button[data-muted="true"] .plc-volume-waves { opacity: 0; }
      .plc-volume-track {
        position: relative; display: grid; width: 40px; height: 100%; min-height: 58px; place-items: center;
      }
      .plc-volume-range {
        position: absolute; width: 58px; height: 40px; margin: 0; transform: rotate(-90deg);
        appearance: none; -webkit-appearance: none; background: transparent; cursor: pointer;
      }
      .plc-volume-range::-webkit-slider-runnable-track {
        height: 4px; border-radius: 99px;
        background: linear-gradient(90deg, var(--gold-bright) 0 var(--volume-percent, 0%), rgba(149,160,178,.25) var(--volume-percent, 0%) 100%);
      }
      .plc-volume-range::-webkit-slider-thumb {
        width: 16px; height: 16px; margin-top: -6px; appearance: none; -webkit-appearance: none;
        border: 2px solid #151b24; border-radius: 50%; background: var(--gold-bright);
        box-shadow: 0 0 0 3px rgba(229,160,13,.15);
      }
      .plc-volume-range::-moz-range-track {
        height: 4px; border-radius: 99px; background: rgba(149,160,178,.25);
      }
      .plc-volume-range::-moz-range-progress {
        height: 4px; border-radius: 99px; background: var(--gold-bright);
      }
      .plc-volume-range::-moz-range-thumb {
        width: 14px; height: 14px; border: 2px solid #151b24; border-radius: 50%; background: var(--gold-bright);
      }
      .plc-volume-range:disabled, .plc-volume-button:disabled { cursor: default; opacity: .35; }
      .plc-volume-value {
        max-width: 46px; overflow: hidden; color: #b3bcc9; font-size: 10px; font-weight: 550;
        font-variant-numeric: tabular-nums; line-height: 1; text-align: center; white-space: nowrap;
      }

      .plc-controller > .plc-status {
        position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0;
        overflow: hidden; border: 0; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap;
      }
      .plc-lyrics-viewport {
        min-height: 0; width: 100%; overflow-x: hidden; overflow-y: auto;
        padding: 26px 18px 42px; scrollbar-width: thin; scrollbar-color: #46505e transparent;
        overscroll-behavior: contain;
        scroll-padding-block: 40%;
      }
      .plc-lines {
        display: flex; min-height: 100%; flex-direction: column; gap: .85em;
        justify-content: flex-start; font-size: var(--lyrics-font-size);
      }
      .plc-line {
        position: relative; margin: 0; padding-left: .72em; border-left: 3px solid transparent;
        overflow-wrap: anywhere; color: #9da7b5;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: var(--lyrics-font-size); font-weight: 500; line-height: 1.5; opacity: 1;
        transition: color 380ms ease, opacity 380ms ease, transform 380ms ease, border-color 380ms ease;
      }
      .plc-line.is-active {
        border-color: var(--gold); color: #fffaf0; font-weight: 650; opacity: 1;
        text-shadow: 0 1px 18px rgba(255,223,148,.08);
      }
      .plc-line.is-seekable {
        padding-right: .55em; border-radius: 9px; cursor: pointer; touch-action: manipulation;
      }
      .plc-line.is-seekable:hover {
        background: rgba(255,255,255,.055); color: #f4f6fa; opacity: 1;
      }
      .plc-line.is-seekable:focus-visible {
        outline: 2px solid var(--gold-bright); outline-offset: 3px;
      }
      .plc-line.is-empty { min-height: .8em; opacity: 0; }
      body[data-mode="plain"] .plc-line { color: #d9dfe8; opacity: .94; }
      .plc-empty-state { margin: auto 0; padding: 24px 10px; }
      .plc-empty-state::before {
        content: ""; display: block; width: 32px; height: 3px; margin-bottom: 20px;
        border-radius: 2px; background: var(--gold);
      }
      .plc-empty { margin: 0; color: #edeef0; font-size: var(--lyrics-font-size); font-weight: 650; line-height: 1.4; }
      .plc-empty-detail { margin: 12px 0 0; max-width: 32ch; color: #a7b0bd; font-size: 13px; line-height: 1.65; }

      body[data-lyrics-hidden="true"] .plc-pip-shell { grid-template-rows: minmax(0,1fr) 0; }
      body[data-lyrics-hidden="true"] .plc-controller {
        align-self: stretch; grid-template-rows: minmax(0,1fr) auto auto;
        width: 100%; height: 100%; margin: 0; border: 0; border-radius: 0; box-shadow: none;
      }
      body[data-lyrics-hidden="true"] .plc-primary { min-height: 0; height: 100%; }
      body[data-lyrics-hidden="true"] .plc-artwork-image {
        width: 100%; height: 100%; object-fit: cover; opacity: .44; transform: scale(1.02);
      }

      @media (min-height: 460px) {
        body[data-lyrics-hidden="true"] .plc-transport {
          grid-template-columns: repeat(3, clamp(48px, 10vh, 64px));
          gap: clamp(13px, 4vw, 20px);
        }
        body[data-lyrics-hidden="true"] .plc-transport-button {
          width: clamp(48px, 10vh, 64px); height: clamp(48px, 10vh, 64px);
        }
        body[data-lyrics-hidden="true"] .plc-transport-button[data-action="playPause"] {
          width: clamp(52px, 11vh, 70px); height: clamp(52px, 11vh, 70px);
        }
        body[data-lyrics-hidden="true"] .plc-track-title { font-size: clamp(20px, 3.5vh, 24px); }
      }

      @media (prefers-reduced-motion: reduce) {
        .plc-line, .plc-progress::before, .plc-progress-fill, .plc-progress-fill::after, .plc-transport-button,
        .plc-corner-leaf__surface, .plc-corner-leaf__icon, .plc-corner-leaf__label,
        .plc-bottom-dock, .plc-rating-panel, .plc-rating-trigger, .plc-rating-picker { transition: none; }
      }
      @media (max-height: 430px) {
        .plc-controller { gap: 5px; }
        .plc-primary { min-height: 110px; }
        .plc-playback-stack { gap: 6px; padding-top: 6px; }
        .plc-track-title { font-size: 18px; }
        .plc-transport-button { width: 44px; height: 44px; }
        .plc-transport-button[data-action="playPause"] { width: 48px; height: 48px; }
      }
      @media (max-width: 319px) {
        .plc-bottom-dock[data-rating-open="true"] { grid-template-columns: minmax(0,1fr); }
        .plc-bottom-dock[data-rating-open="true"] .plc-lyrics-control { display: none; }
        .plc-bottom-dock[data-rating-open="true"] .plc-rating-panel { grid-column: 1 / -1; grid-row: 1; }
      }
      @media (max-width: 255px) {
        .plc-bottom-dock { grid-template-columns: 100px 38px; gap: 3px; }
        .plc-tool { height: 42px; padding: 0 4px; }
        .plc-lyrics-control { height: 42px; }
        .plc-lyrics-control .plc-tool { height: 40px; }
        .plc-rating-panel { height: 42px; }
        :root { --controller-inset: 6px; }
        .plc-lyrics-viewport { padding-inline: 16px; }
      }
      /* A coarse pointer needs the dock's width for ten distinct half stars.
         Only the open picker borrows space from adjacent controls. */
      @media (any-pointer: coarse) {
        .plc-bottom-dock[data-rating-open="true"] {
          grid-template-columns: minmax(0, 282px);
        }
        .plc-bottom-dock[data-rating-open="true"] .plc-lyrics-control { display: none; }
        .plc-rating-panel[data-open="true"] { max-width: none; }
        .plc-rating-visuals { padding: 0; }
        .plc-rating-hit { touch-action: manipulation; }
      }
      @media (any-pointer: coarse) and (max-width: 309px) {
        .plc-bottom-dock[data-rating-open="true"] {
          grid-column: 1 / -1; margin-inline: calc(-1 * var(--controller-inset));
        }
        .plc-rating-panel[data-open="true"] { border-inline: none; }
        .plc-controller:has(.plc-bottom-dock[data-rating-open="true"]) .plc-volume { visibility: hidden; }
      }

      .plc-layout-button {
        position: fixed; top: 2px; right: 2px; z-index: 10;
        width: 24px; height: 24px; padding: 0; border: 0; border-radius: 5px;
        color: #cbd2dd; background: #171d27; cursor: pointer;
        font-size: 17px; line-height: 1;
      }
      .plc-layout-button:hover, .plc-layout-button[aria-expanded="true"] { color: var(--gold-bright); background: #303744; }
      .plc-layout-menu {
        --row-height: 36px;
        position: fixed; top: 30px; right: 6px; z-index: 11;
        width: min(282px, calc(100vw - 12px)); max-height: calc(100% - 36px);
        min-height: 0; min-width: 0; container-type: inline-size;
        overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin;
        padding: 10px; border: 1px solid #ffffff24; border-radius: 14px;
        color: #f4f6fa; background: #191e27; box-shadow: 0 12px 36px #000a, 0 2px 6px #0005;
        font-size: 13px; line-height: 1.4; overflow-wrap: anywhere;
      }
      .plc-layout-heading {
        margin: 0 6px 6px; font-size: 10.5px; font-weight: 700; letter-spacing: .1em;
        text-transform: uppercase; color: #aeb9c9;
      }
      .plc-layout-option, .plc-layout-menu summary {
        display: flex; align-items: center; gap: 9px; min-width: 0; width: 100%;
        min-height: var(--row-height); padding: 5px 7px; border-radius: 7px; border: 0;
        text-align: left; font-weight: 500; color: inherit; background: transparent;
        cursor: pointer; touch-action: manipulation;
      }
      .plc-layout-menu :is(button, summary, label):hover { background: #ffffff0d; }
      .plc-layout-menu :is(button, summary, a, input):focus-visible {
        outline: 2px solid var(--gold-bright); outline-offset: 1px;
      }
      .plc-layout-option:disabled { opacity: .45; cursor: default; }
      .plc-layout-modes, .plc-layout-font {
        display: flex; gap: 2px; padding: 3px; border-radius: 10px; background: #0c1017;
      }
      .plc-layout-modes button, .plc-layout-font button {
        justify-content: center; flex: 1 1 0; padding-inline: 2px; font-weight: 600; color: #c4cddd;
      }
      .plc-layout-modes button[aria-pressed="true"] { color: var(--ink); background: var(--gold-bright); }
      .plc-layout-lyrics { display: flex; align-items: center; margin-top: 5px; }
      .plc-layout-font { flex: none; background: #ffffff0b; padding: 0; border-radius: 7px; }
      .plc-layout-font button { width: 43px; font-size: 14px; }
      .plc-layout-font button + button { font-size: 16px; }
      body[data-lyrics-hidden="true"] .plc-layout-font { display: none; }
      .plc-video-options, .plc-previous-checks, .plc-menu-next {
        border-top: 1px solid #ffffff1a; margin: 9px 0 0; padding-top: 10px;
      }
      .plc-video-options .plc-layout-heading { margin-bottom: 1px; }
      .plc-video-choice {
        display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 1px 6px;
        padding-block: 6px 8px; font-size: 14px; font-weight: 600;
      }
      .plc-video-choice .plc-disclosure {
        grid-column: 1; margin: 0; font-size: 11.5px; font-weight: 400; text-wrap: balance;
      }
      .plc-video-choice input {
        appearance: none; grid-column: 2; grid-row: 1 / 3; margin: 0; cursor: pointer;
        height: 22px; width: 38px; background: #535f70; border: 0; padding: 3px;
        border-radius: 12px; transition: background-color .14s;
      }
      .plc-video-choice input::before {
        display: block; content: ""; width: 16px; height: 16px; border-radius: 50%;
        background: #fff; box-shadow: 0 1px 2px #0005; transition: transform .14s;
      }
      .plc-video-choice input:checked { background: var(--gold-bright); }
      .plc-video-choice input:checked::before { background: var(--ink); transform: translateX(16px); }
      .plc-layout-menu svg { flex: none; width: 16px; height: 16px; color: #b1bed0; }
      .plc-layout-menu :is(button, summary):hover svg { color: var(--gold-bright); }
      .plc-layout-menu summary { list-style: none; }
      .plc-layout-menu summary::-webkit-details-marker { display: none; }
      .plc-layout-menu summary::after {
        content: ""; margin: -3px 4px 0 auto; width: 6px; height: 6px; flex: none;
        border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg);
      }
      .plc-layout-menu details[open] > summary::after { transform: rotate(225deg); margin-top: 3px; }
      .plc-layout-menu a { color: var(--gold-bright); }
      .plc-video-privacy { color: #c5cfdc; }
      .plc-video-privacy p, .plc-video-privacy > a { display: block; margin: 6px 7px 9px; font-size: 12px; }
      .plc-previous-checks { padding-top: 4px; margin-top: 4px; }
      .plc-previous-checks :is([data-action="clearHistory"], [data-action="confirmClear"]) { color: #ffac9f; }
      .plc-disclosure, .plc-menu-next, .plc-queue-video-status {
        display: block; margin: 4px 7px; font-size: 12px; line-height: 1.4; color: #b5c0d0;
      }
      .plc-queue-video-status { color: var(--gold-bright); }
      .plc-menu-next { margin: 6px 0 0; padding: 9px 7px 2px; }
      @media (any-pointer: coarse) { .plc-layout-menu { --row-height: 42px; } }
      @media (max-height: 300px) {
        .plc-layout-menu { padding-block: 5px; }
        .plc-layout-heading { margin-bottom: 3px; }
        .plc-layout-lyrics { margin-top: 2px; }
        .plc-video-options { margin-top: 4px; padding-top: 5px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .plc-video-choice input, .plc-video-choice input::before { transition: none; }
      }
      @media (forced-colors: active) {
        .plc-video-choice input { appearance: auto; }
        .plc-video-choice input::before { display: none; }
        .plc-layout-modes [aria-pressed="true"] { border: 2px solid Highlight; }
      }
      @media (max-width: 239px) {
        .plc-layout-menu { padding: 5px; border-radius: 9px; right: 4px; width: calc(100vw - 8px); }
      }
      @container (width < 201px) {
        .plc-layout-lyrics { flex-wrap: wrap; }
        .plc-layout-font { width: 100%; }
        .plc-video-choice .plc-disclosure { grid-column: 1 / -1; }
        .plc-video-choice input { grid-row: 1; }
      }
      @container (width < 175px) {
        .plc-layout-modes { flex-direction: column; }
        .plc-layout-option, .plc-layout-menu summary { font-size: 12px; padding-inline: 4px; gap: 4px; }
        .plc-layout-menu svg { display: none; }
      }
      @container (width < 126px) {
        .plc-video-choice { display: flex; flex-direction: column; align-items: flex-start; }
        .plc-layout-font button { width: auto; }
        .plc-layout-heading { font-size: 10px; letter-spacing: .04em; margin-inline: 2px; }
      }
      body[data-layout="full"] .plc-volume-value { transform: translateX(-8px); }

      /* The controller gives up detail before it takes space from the lyrics. */
      body[data-layout="slim"] .plc-controller {
        grid-template-columns: minmax(0,1fr); grid-template-rows: auto;
        padding: 6px 30px 6px 8px; gap: 0; min-height: 0;
      }
      body[data-layout="slim"] .plc-primary,
      body[data-layout="tiny"] .plc-primary { min-height: 0; height: auto; }
      body[data-layout="slim"] .plc-playback-stack {
        grid-template-columns: minmax(0,1fr) auto; align-items: center; padding: 0; gap: 8px;
      }
      body[data-layout="slim"] .plc-identity { padding: 0; }
      body[data-layout="slim"] .plc-track-title { font-size: 13px; }
      body[data-layout="slim"] .plc-track-meta { margin-top: 2px; font-size: 10px; }
      body[data-layout="slim"] .plc-transport { grid-template-columns: repeat(3, 30px); gap: 4px; }
      body[data-layout="slim"] .plc-transport-button,
      body[data-layout="slim"] .plc-transport-button[data-action="playPause"] {
        width: 30px; height: 30px; margin: 0;
      }
      body[data-layout="slim"] .plc-icon { transform: scale(.8); }
      body:not([data-layout="full"]) .plc-corner-leaf,
      body:not([data-layout="full"]) .plc-bottom-dock,
      body:not([data-layout="full"]) .plc-volume,
      body:not([data-layout="full"]) .plc-timeline,
      body:not([data-layout="full"]) .plc-kicker { display: none; }
      body:not([data-layout="full"]) .plc-lyrics-viewport { padding: 12px 8px 24px; }
      body:not([data-layout="full"]) .plc-lines { gap: .65em; }
      body:not([data-layout="full"]) .plc-line { padding-left: .5em; border-left-width: 2px; line-height: 1.4; }

      body[data-layout="tiny"] .plc-controller {
        grid-template-columns: minmax(0,1fr); grid-template-rows: auto;
        padding: 0 28px 0 0; gap: 0; min-height: 0; box-shadow: none;
        border-bottom: 1px solid #ffffff12;
      }
      body[data-layout="tiny"] .plc-playback-stack { display: block; padding: 0; }
      body[data-layout="tiny"] .plc-identity,
      body[data-layout="tiny"] [data-action="previous"],
      body[data-layout="tiny"] .plc-artwork { display: none; }
      body[data-layout="tiny"] .plc-transport { grid-template-columns: repeat(2, minmax(0,72px)); gap: 1px; }
      body[data-layout="tiny"] .plc-transport-button,
      body[data-layout="tiny"] .plc-transport-button[data-action="playPause"] {
        width: 100%; height: clamp(24px, 24vh, 30px); margin: 0; border: 0; border-radius: 0;
        box-shadow: none;
      }
      body[data-layout="tiny"] .plc-transport-button:hover { transform: none; }
      body[data-layout="tiny"] .plc-icon { transform: scale(.7); }
      body[data-layout="tiny"] .plc-layout-button { height: clamp(24px, 24vh, 28px); top: 0; }
      body[data-layout="tiny"] .plc-lyrics-viewport { padding: 6px 3px 14px; scrollbar-width: none; }
      body[data-layout="tiny"] .plc-lines { gap: .55em; }
      body[data-layout="tiny"] .plc-line { border-left-width: 1px; padding-left: .4em; }
      body[data-layout="tiny"] .plc-empty-state { padding: 4px 2px; }
      body[data-layout="tiny"] .plc-empty-state::before { width: 16px; height: 2px; margin-bottom: 6px; }
      body[data-layout="tiny"] .plc-empty-detail { display: none; }
      body[data-controls-mode="hidden"] .plc-controller { display: none; }
      body[data-controls-mode="hidden"] .plc-pip-shell { grid-template-rows: minmax(0,1fr); }
      body[data-controls-mode="hidden"] .plc-layout-button { top: auto; bottom: 2px; opacity: .55; }
      body[data-controls-mode="hidden"] .plc-layout-button:hover,
      body[data-controls-mode="hidden"] .plc-layout-button:focus-visible { opacity: 1; }
      body[data-controls-mode="hidden"] .plc-layout-menu { top: auto; bottom: 30px; }
      @media (max-width: 319px) {
        body[data-layout="slim"] .plc-playback-stack { grid-template-columns: minmax(0,1fr); gap: 5px; }
        body[data-layout="slim"] .plc-track-meta { display: none; }
        body[data-layout="slim"] .plc-transport { justify-content: start; }
      }
      .plc-identity-pair { min-width: 0; }
      .plc-identity-pair:has(.plc-up-next:not([hidden])) {
        display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 32%); align-items: center; gap: 4px;
      }
      .plc-up-next { min-width: 0; padding: 4px 0 0; text-align: right; }
      .plc-next-label { color: #abb6c6; font-size: 9px; letter-spacing: .10em; text-transform: uppercase; }
      .plc-up-next[data-video="true"] .plc-next-label::after {
        content: '▶'; display: inline-block; margin-left: 4px; padding: 0 2px; border: 1px solid currentColor;
        border-radius: 2px; vertical-align: 1px; color: var(--gold); font-size: 7px; line-height: 8px;
      }
      .plc-next-title, .plc-next-artist { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .plc-next-title { margin-top: 3px; font-size: 12px; color: #d9dee5; }
      .plc-next-artist { margin-top: 2px; font-size: 10px; color: #abb6c6; }
      body[data-layout="slim"] .plc-up-next { padding: 0; }
      body[data-layout="slim"] .plc-next-artist, body[data-layout="tiny"] .plc-playback-stack .plc-identity-pair { display: none; }
      body[data-layout="slim"] .plc-next-title { font-size: 10px; margin-top: 1px; }
      .plc-lyrics-body, .plc-video-panel { grid-column: 1; grid-row: 2; }
      body[data-controls-mode="hidden"] :is(.plc-lyrics-body, .plc-video-panel) { grid-row: 1; }
      .plc-video-panel { z-index: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; background: #080b10; }
      .plc-video-stage { flex: 1; min-width: 0; min-height: 0; background: #000; }
      .plc-video-stage iframe { display: block; width: 100%; height: 100%; border: 0; }
      .plc-video-footer { display: flex; align-items: center; justify-content: space-between; padding: 3px 6px; gap: 6px; color: #cbd2dd; font-size: 11px; }
      body[data-controls-mode="hidden"] .plc-video-footer { padding-right: 34px; }
      /* Reserve a settings row while an embed is visible.
         An overlay must never cover YouTube's controls, content or attribution. */
      .plc-pip-shell:has(.plc-video-panel:not([inert])):has(.plc-layout-menu:not([hidden])) {
        grid-template-rows: clamp(60px, 100vh - 260px, 220px) minmax(0,1fr);
      }
      .plc-pip-shell:has(.plc-video-panel:not([inert])):has(.plc-layout-menu:not([hidden])) .plc-controller {
        display: none;
      }
      .plc-pip-shell:has(.plc-video-panel:not([inert])):has(.plc-layout-menu:not([hidden])) :is(.plc-video-panel, .plc-lyrics-body) {
        grid-row: 2;
      }
      .plc-pip-shell:has(.plc-video-panel:not([inert])) .plc-layout-menu {
        grid-area: 1 / 1; position: static; max-height: none; width: auto; margin: 2px 30px 2px 4px;
      }
      .plc-video-footer button { flex: none; padding: 4px 7px; color: inherit; background: #222935; border: 0; border-radius: 4px; cursor: pointer; }
      .plc-lyrics-body { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
      .plc-lyrics-viewport { flex: 1; }
      body[data-lyrics-hidden="true"] .plc-lyrics-body,
      .plc-pip-shell:has(.plc-video-panel:not([inert])) .plc-link-editor { display: none; }
      .plc-link-editor {
        flex: none; max-height: 100%; overflow: auto; scrollbar-width: thin; font-size: 12px;
        background: #171d27; padding-inline: clamp(5px, 3vw, 14px); overflow-wrap: anywhere;
      }
      .plc-link-editor summary { padding-block: 8px; color: var(--gold-bright); cursor: pointer; }
      .plc-link-editor summary span + span { display: inline; font-size: 11px; }
      .plc-link-editor form { padding-bottom: 8px; }
      .plc-link-editor input:not([type="checkbox"]) {
        background: #0d111a; color: #fff; padding: 8px; width: 100%; font-size: 13px;
        border: 1px solid #46505e; border-radius: 5px; outline-color: var(--gold);
      }
      .plc-link-editor label { display: flex; align-items: center; min-height: 30px; cursor: pointer; }
      .plc-link-editor form div { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; margin-top: 4px; }
      .plc-link-editor button {
        font-weight: 600; border: 0; border-radius: 5px; background: #303a49;
        color: #f4f6fa; padding: 6px 9px; min-height: 32px; max-width: 100%; cursor: pointer;
      }
      .plc-link-editor button:hover { background: #405065; }
      .plc-link-editor [data-action="saveVideo"] { color: var(--ink); background: var(--gold-bright); }
      .plc-link-editor button:disabled { opacity: .55; cursor: default; }
      body[data-controls-mode="hidden"] .plc-link-editor summary { padding-right: 26px; }
      .plc-disclosure:empty { display: none; }
    `;

    const shell = pipDocument.createElement('main');
    shell.className = 'plc-pip-shell';

    const controller = pipDocument.createElement('header');
    controller.className = 'plc-controller';
    controller.setAttribute('aria-label', 'Plex media controller');

    const artwork = pipDocument.createElement('div');
    artwork.className = 'plc-artwork';
    artwork.setAttribute('aria-hidden', 'true');
    const artworkImage = pipDocument.createElement('img');
    artworkImage.className = 'plc-artwork-image';
    artworkImage.alt = '';
    artworkImage.hidden = true;
    artworkImage.addEventListener('error', () => {
      artworkImage.dataset.failedSrc = artworkImage.dataset.src || '';
      artworkImage.hidden = true;
    });
    artwork.appendChild(artworkImage);

    const closeButton = pipDocument.createElement('button');
    closeButton.className = 'plc-corner-leaf';
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Close Lyrics PiP');
    closeButton.title = 'Close Lyrics PiP';
    closeButton.addEventListener('click', () => handlers.close?.());
    const closeSurface = pipDocument.createElement('span');
    closeSurface.className = 'plc-corner-leaf__surface';
    closeSurface.setAttribute('aria-hidden', 'true');
    const closeIcon = pipDocument.createElement('span');
    closeIcon.className = 'plc-corner-leaf__icon';
    closeIcon.textContent = '×';
    const closeLabel = pipDocument.createElement('span');
    closeLabel.className = 'plc-corner-leaf__label';
    closeLabel.textContent = 'Close';
    closeSurface.append(closeIcon, closeLabel);
    closeButton.appendChild(closeSurface);

    const lyricsButton = createToolButton(pipDocument, 'toggleLyrics', 'Hide', 'Hide lyrics and pin the controller open');
    const fontDownButton = createToolButton(pipDocument, 'fontDown', 'A−', 'Decrease lyric text size');
    const fontUpButton = createToolButton(pipDocument, 'fontUp', 'A+', 'Increase lyric text size');
    lyricsButton.classList.add('plc-lyrics-toggle');
    lyricsButton.addEventListener('click', toggleLyricsVisibility);
    fontDownButton.addEventListener('click', () => changeFontSize(-1));
    fontUpButton.addEventListener('click', () => changeFontSize(1));
    const lyricsControl = pipDocument.createElement('div');
    lyricsControl.className = 'plc-lyrics-control';
    lyricsControl.setAttribute('aria-label', 'Lyrics display controls');
    lyricsControl.append(fontDownButton, lyricsButton, fontUpButton);

    const ratingPanel = pipDocument.createElement('div');
    ratingPanel.className = 'plc-rating-panel';
    ratingPanel.dataset.open = 'false';
    const ratingTrigger = pipDocument.createElement('button');
    ratingTrigger.className = 'plc-rating-trigger';
    ratingTrigger.type = 'button';
    ratingTrigger.setAttribute('aria-expanded', 'false');
    ratingTrigger.setAttribute('aria-label', 'Rate this track');
    ratingTrigger.title = 'Rate this track';
    const ratingCompactStar = pipDocument.createElement('span');
    ratingCompactStar.className = 'plc-rating-compact-star';
    ratingCompactStar.setAttribute('aria-hidden', 'true');
    ratingCompactStar.textContent = '☆';
    const ratingCompactValue = pipDocument.createElement('span');
    ratingCompactValue.className = 'plc-rating-compact-value';
    ratingCompactValue.setAttribute('aria-hidden', 'true');
    ratingTrigger.append(ratingCompactStar, ratingCompactValue);

    const ratingPicker = pipDocument.createElement('div');
    ratingPicker.className = 'plc-rating-picker';
    ratingPicker.setAttribute('aria-label', 'Star rating');
    ratingPicker.setAttribute('aria-hidden', 'true');
    const ratingVisuals = pipDocument.createElement('div');
    ratingVisuals.className = 'plc-rating-visuals';
    ratingVisuals.setAttribute('aria-hidden', 'true');
    for (let star = 1; star <= 5; star += 1) {
      const visual = pipDocument.createElement('span');
      visual.className = 'plc-rating-star-visual';
      const outline = pipDocument.createElement('span');
      outline.className = 'plc-rating-star-outline';
      outline.textContent = '☆';
      const fill = pipDocument.createElement('span');
      fill.className = 'plc-rating-star-fill';
      fill.textContent = '★';
      visual.append(outline, fill);
      ratingVisuals.appendChild(visual);
    }
    const ratingHits = pipDocument.createElement('div');
    ratingHits.className = 'plc-rating-hits';
    for (let halfStep = 1; halfStep <= 10; halfStep += 1) {
      const rating = halfStep / 2;
      const hitButton = pipDocument.createElement('button');
      hitButton.className = 'plc-rating-hit';
      hitButton.type = 'button';
      hitButton.tabIndex = -1;
      hitButton.dataset.rating = String(rating);
      hitButton.setAttribute('aria-label', `Rate ${rating} ${rating === 1 ? 'star' : 'stars'}`);
      hitButton.addEventListener('pointerenter', () => previewPipRating(pipDocument, rating));
      hitButton.addEventListener('focus', () => {
        setTabStop(ratingHits.children, hitButton);
        previewPipRating(pipDocument, rating);
      });
      hitButton.addEventListener('keydown', event => {
        moveFocus(event, Array.from(ratingHits.children));
      });
      hitButton.addEventListener('click', async () => {
        if (ratingPanel.dataset.pending === 'true') {
          return;
        }
        ratingPanel.dataset.pending = 'true';
        const request = new AbortController();
        pendingRating = request;
        const saved = await source.setRating(rating, {
          track: lastRenderedPlaybackSnapshot, signal: request.signal,
        });
        delete ratingPanel.dataset.pending;
        pendingRating = null;
        if (request.signal.aborted || !isPipOpen()) return;
        if (!saved) {
          setRatingPickerOpen(pipDocument, false, { focusTrigger: true });
          source.showToast('Rating unavailable', 'Plex did not expose its player rating control for this track.');
          return;
        }
        setRatingPickerOpen(pipDocument, false, { focusTrigger: true });
        handlers.scheduleUpdate?.(180);
      });
      ratingHits.appendChild(hitButton);
    }
    ratingPicker.addEventListener('pointerleave', () => {
      clearPipRatingPreview(pipDocument);
      updatePipRatingVisualsFromPlex(pipDocument);
    });
    ratingPicker.append(ratingVisuals, ratingHits);
    ratingTrigger.addEventListener('click', () => {
      const willOpen = ratingPanel.dataset.open !== 'true';
      setRatingPickerOpen(pipDocument, willOpen, { focusPicker: willOpen });
    });
    ratingPanel.append(ratingTrigger, ratingPicker);
    pipDocument.addEventListener('pointerdown', (event) => {
      if (ratingPanel.dataset.open === 'true' && !ratingPanel.contains(event.target)) {
        setRatingPickerOpen(pipDocument, false);
      }
    });
    pipDocument.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && ratingPanel.dataset.open === 'true') {
        event.preventDefault();
        setRatingPickerOpen(pipDocument, false, { focusTrigger: true });
      }
    });

    const identity = pipDocument.createElement('div');
    identity.className = 'plc-identity';
    const kicker = pipDocument.createElement('div');
    kicker.className = 'plc-kicker';
    kicker.textContent = 'Now playing';
    const title = pipDocument.createElement('div');
    title.className = 'plc-track-title';
    title.textContent = 'Plex Music';
    const meta = pipDocument.createElement('div');
    meta.className = 'plc-track-meta';
    identity.append(kicker, title, meta);

    const transport = pipDocument.createElement('div');
    transport.className = 'plc-transport';
    transport.setAttribute('aria-label', 'Playback controls');
    [
      ['previous', 'Previous track'],
      ['playPause', 'Play or pause'],
      ['next', 'Next track'],
    ].forEach(([action, label]) => {
      const button = pipDocument.createElement('button');
      button.className = 'plc-transport-button';
      button.type = 'button';
      button.dataset.action = action;
      button.setAttribute('aria-label', label);
      button.title = label;
      button.addEventListener('click', () => {
        if (!handlers.videoControl?.(action)) source.clickPlayerControl(action);
      });
      const icon = pipDocument.createElement('span');
      icon.className = 'plc-icon';
      icon.setAttribute('aria-hidden', 'true');
      button.appendChild(icon);
      transport.appendChild(button);
    });

    const timeline = pipDocument.createElement('div');
    timeline.className = 'plc-timeline';
    const elapsed = pipDocument.createElement('div');
    elapsed.className = 'plc-time plc-time-elapsed';
    elapsed.textContent = '0:00';
    const progress = pipDocument.createElement('button');
    progress.className = 'plc-progress';
    progress.type = 'button';
    progress.setAttribute('role', 'slider');
    progress.setAttribute('aria-label', 'Seek track');
    progress.setAttribute('aria-valuemin', '0');
    progress.setAttribute('aria-valuemax', '100');
    progress.addEventListener('click', (event) => {
      // Enter and Space synthesize a button click without a pointer position.
      if (event.detail === 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const fraction = (event.clientX - rect.left) / rect.width;
      if (!handlers.videoControl?.('seek', fraction)) source.seekPlaybackToFraction(fraction);
    });
    progress.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        return;
      }
      event.preventDefault();
      if (!handlers.videoControl?.('seekKey', event.key)) source.seekPlaybackByKey(event.key);
    });
    const progressFill = pipDocument.createElement('span');
    progressFill.className = 'plc-progress-fill';
    progress.appendChild(progressFill);
    const duration = pipDocument.createElement('div');
    duration.className = 'plc-time plc-time-duration';
    duration.textContent = '0:00';
    timeline.append(elapsed, progress, duration);

    const volume = pipDocument.createElement('div');
    volume.className = 'plc-volume';
    volume.setAttribute('aria-label', 'Volume controls');
    const volumeButton = pipDocument.createElement('button');
    volumeButton.className = 'plc-volume-button';
    volumeButton.type = 'button';
    volumeButton.setAttribute('aria-label', 'Mute');
    volumeButton.title = 'Mute';
    volumeButton.addEventListener('click', () => {
      if (!handlers.videoControl?.('mute')) source.toggleMute();
    });
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const volumeIcon = pipDocument.createElementNS(svgNamespace, 'svg');
    volumeIcon.classList.add('plc-volume-icon');
    volumeIcon.setAttribute('viewBox', '0 0 24 24');
    volumeIcon.setAttribute('aria-hidden', 'true');
    const speakerPath = pipDocument.createElementNS(svgNamespace, 'path');
    speakerPath.setAttribute('d', 'M3.5 9.25v5.5h4L12.5 19V5l-5 4.25h-4Z');
    speakerPath.setAttribute('fill', 'currentColor');
    const volumeWaves = pipDocument.createElementNS(svgNamespace, 'g');
    volumeWaves.classList.add('plc-volume-waves');
    volumeWaves.setAttribute('fill', 'none');
    volumeWaves.setAttribute('stroke', 'currentColor');
    volumeWaves.setAttribute('stroke-linecap', 'round');
    volumeWaves.setAttribute('stroke-width', '1.75');
    const innerWave = pipDocument.createElementNS(svgNamespace, 'path');
    innerWave.setAttribute('d', 'M15.25 8.8c1.25 1.45 1.25 4.95 0 6.4');
    const outerWave = pipDocument.createElementNS(svgNamespace, 'path');
    outerWave.setAttribute('d', 'M18 6.4c2.7 3.05 2.7 8.15 0 11.2');
    volumeWaves.append(innerWave, outerWave);
    volumeIcon.append(speakerPath, volumeWaves);
    volumeButton.appendChild(volumeIcon);
    const volumeRange = pipDocument.createElement('input');
    volumeRange.className = 'plc-volume-range';
    volumeRange.type = 'range';
    volumeRange.min = '0';
    volumeRange.max = '100';
    volumeRange.step = '1';
    volumeRange.value = '0';
    volumeRange.setAttribute('aria-label', 'Playback volume');
    volumeRange.addEventListener('input', () => {
      rendered.delete('volume');
      if (!handlers.videoControl?.('volume', volumeRange.value)) source.setVolume(volumeRange.value);
    });
    const volumeTrack = pipDocument.createElement('div');
    volumeTrack.className = 'plc-volume-track';
    volumeTrack.appendChild(volumeRange);
    const volumeValue = pipDocument.createElement('div');
    volumeValue.className = 'plc-volume-value';
    volumeValue.textContent = '0%';
    volume.append(volumeValue, volumeTrack, volumeButton);

    const playbackStack = pipDocument.createElement('div');
    playbackStack.className = 'plc-playback-stack';
    const identityPair = pipDocument.createElement('div');
    identityPair.className = 'plc-identity-pair';
    const nextTrack = pipDocument.createElement('div');
    nextTrack.className = 'plc-up-next';
    nextTrack.hidden = true;
    const nextLabel = pipDocument.createElement('div');
    nextLabel.className = 'plc-next-label';
    nextLabel.textContent = 'Up next';
    const nextTitle = pipDocument.createElement('div');
    nextTitle.className = 'plc-next-title';
    const nextArtist = pipDocument.createElement('div');
    nextArtist.className = 'plc-next-artist';
    nextTrack.append(nextLabel, nextTitle, nextArtist);
    identityPair.append(identity, nextTrack);
    playbackStack.append(identityPair, transport);
    const primary = pipDocument.createElement('div');
    primary.className = 'plc-primary';
    primary.appendChild(playbackStack);

    const bottomDock = pipDocument.createElement('div');
    bottomDock.className = 'plc-bottom-dock';
    bottomDock.dataset.ratingOpen = 'false';
    bottomDock.append(lyricsControl, ratingPanel);

    const status = pipDocument.createElement('div');
    status.className = 'plc-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.textContent = 'Waiting for Plex lyrics';

    const viewport = pipDocument.createElement('section');
    viewport.className = 'plc-lyrics-viewport';
    viewport.setAttribute('aria-label', 'Lyrics from Plex');
    const lines = pipDocument.createElement('div');
    lines.className = 'plc-lines';
    lines.addEventListener('focusin', event => {
      if (event.target.matches('.is-seekable:focus-visible')) cancelLyricsScrollAnimation();
    });
    lines.addEventListener('focusout', event => {
      if (lines.contains(event.relatedTarget)) return;
      const current = lines.querySelector('.is-seekable.is-active');
      if (current) setTabStop(lines.querySelectorAll('.is-seekable'), current);
      scheduleActiveLineScroll();
    });
    viewport.appendChild(lines);

    controller.append(artwork, closeButton, primary, bottomDock, volume, timeline, status);
    videoEditor = root.PlexLyricsPipVideoEditor.create(pipDocument, handlers, createToolButton);
    const lyricsBody = pipDocument.createElement('div');
    lyricsBody.className = 'plc-lyrics-body';
    lyricsBody.append(videoEditor.editor, viewport);
    shell.append(controller, lyricsBody);
    const layoutButton = pipDocument.createElement('button');
    layoutButton.className = 'plc-layout-button';
    layoutButton.type = 'button';
    layoutButton.textContent = '⋯';
    layoutButton.title = 'Display settings (Alt+,)';
    layoutButton.setAttribute('aria-keyshortcuts', 'Alt+,');
    layoutButton.setAttribute('aria-label', 'Display settings');
    layoutButton.setAttribute('aria-expanded', 'false');
    layoutButton.setAttribute('aria-controls', 'plc-layout-menu');
    const layoutMenu = pipDocument.createElement('div');
    layoutMenu.className = 'plc-layout-menu';
    layoutMenu.id = 'plc-layout-menu';
    layoutMenu.setAttribute('role', 'region');
    layoutMenu.setAttribute('aria-label', 'Display settings');
    layoutMenu.hidden = true;
    function heading(label) {
      const title = pipDocument.createElement('h2');
      title.className = 'plc-layout-heading';
      title.textContent = label;
      return title;
    }
    function menuIcon(path) {
      const svg = pipDocument.createElementNS(svgNamespace, 'svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('viewBox', '0 0 24 24');
      const outline = pipDocument.createElementNS(svgNamespace, 'path');
      outline.setAttribute('d', path);
      outline.setAttribute('fill', 'none');
      outline.setAttribute('stroke', 'currentColor');
      outline.setAttribute('stroke-width', '1.8');
      outline.setAttribute('stroke-linecap', 'round');
      outline.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(outline);
      return svg;
    }
    const modes = pipDocument.createElement('div');
    modes.className = 'plc-layout-modes';
    modes.setAttribute('role', 'group');
    modes.setAttribute('aria-label', 'Controls');
    layoutMenu.append(heading('Controls'), modes);
    const videoOptions = pipDocument.createElement('section');
    videoOptions.className = 'plc-video-options';
    const closeLayoutMenu = () => {
      layoutMenu.hidden = true;
      privacy.open = false;
      videoEditor.close();
      layoutButton.setAttribute('aria-expanded', 'false');
    };
    layoutButton.addEventListener('click', () => {
      if (!layoutMenu.hidden) closeLayoutMenu();
      else {
        layoutMenu.hidden = false;
        layoutMenu.scrollTop = 0;
      }
      layoutButton.setAttribute('aria-expanded', String(!layoutMenu.hidden));
      setRatingPickerOpen(pipDocument, false);
    });
    for (const [mode, text, label] of [
      ['auto', 'Auto', 'Auto controls'], ['minimal', 'Minimal', 'Minimal'], ['hidden', 'Hidden', 'Hide controls'],
    ]) {
      const option = createToolButton(pipDocument, mode, text, label);
      option.className = 'plc-layout-option';
      option.dataset.controlsMode = mode;
      option.addEventListener('click', () => {
        handlers.changeControlsMode?.(mode);
        closeLayoutMenu();
        layoutButton.focus();
      });
      modes.appendChild(option);
    }
    const menuFonts = pipDocument.createElement('div');
    menuFonts.className = 'plc-layout-font';
    for (const [direction, label] of [[-1, 'A−'], [1, 'A+']]) {
      const button = createToolButton(pipDocument, direction < 0 ? 'fontDown' : 'fontUp', label,
        direction < 0 ? 'Decrease lyric text size' : 'Increase lyric text size');
      button.className = 'plc-layout-option';
      button.addEventListener('click', () => changeFontSize(direction));
      menuFonts.appendChild(button);
    }
    const menuLyrics = createToolButton(pipDocument, 'toggleLyrics', 'Hide lyrics', 'Hide lyrics');
    menuLyrics.className = 'plc-layout-option plc-menu-lyrics';
    menuLyrics.addEventListener('click', () => {
      toggleLyricsVisibility();
      closeLayoutMenu();
      layoutButton.focus();
    });
    const lyricsRow = pipDocument.createElement('div');
    lyricsRow.className = 'plc-layout-lyrics';
    lyricsRow.append(menuLyrics, menuFonts);
    function describe(input, id, text) {
      const note = pipDocument.createElement('span');
      note.className = 'plc-disclosure';
      note.id = id;
      note.textContent = text;
      input.setAttribute('aria-describedby', id);
      return note;
    }
    const queueLabel = pipDocument.createElement('label');
    queueLabel.className = 'plc-layout-option plc-video-choice';
    const queueCheckbox = pipDocument.createElement('input');
    queueCheckbox.type = 'checkbox';
    queueCheckbox.dataset.action = 'queuedVideos';
    queueCheckbox.setAttribute('aria-label', 'Play saved videos');
    const disclosure = describe(queueCheckbox, 'plc-queue-video-disclosure',
      'Autoplay YouTube every session.');
    queueLabel.append('Play saved videos', queueCheckbox, disclosure);
    const privacy = pipDocument.createElement('details');
    privacy.className = 'plc-video-privacy';
    const policy = pipDocument.createElement('summary');
    policy.append(menuIcon('M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6Z M9 12l2 2 4-4'), 'Privacy & terms');
    const explanation = pipDocument.createElement('p');
    explanation.textContent = 'PiP checks the next song locally. Only the current song loads YouTube. Songs without a link stay in Plex.';
    const sharing = pipDocument.createElement('p');
    sharing.textContent = 'YouTube receives the video ID, Plex Web origin, IP address and browser information. It may use cookies and record playback.';
    const choices = pipDocument.createElement('p');
    choices.textContent = 'This setting and your links apply to all Plex accounts in this browser profile. Turn videos off here to stop autoplay. Manage links in the video library.';
    function policyLink(label, url) {
      const link = pipDocument.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = label;
      return link;
    }

    const terms = pipDocument.createElement('p');
    terms.append('Enabling videos means you agree to this policy and the ',
      policyLink('YouTube Terms of Service', 'https://www.youtube.com/t/terms'), '.');
    privacy.append(policy, explanation, sharing, choices, terms, policyLink('Google Privacy Policy', 'https://policies.google.com/privacy'));
    const queueStatus = pipDocument.createElement('p');
    queueStatus.className = 'plc-queue-video-status';
    queueStatus.setAttribute('role', 'status');
    queueStatus.hidden = true;
    // A synthetic click can produce a trusted change. Cancel its default toggle.
    queueLabel.addEventListener('click', event => {
      if (!event.isTrusted) event.preventDefault();
    });
    queueCheckbox.addEventListener('change', (event) => {
      if (event.isTrusted) handlers.setQueuedVideos(queueCheckbox.checked);
    });
    const menuNext = pipDocument.createElement('p');
    menuNext.className = 'plc-menu-next';
    menuNext.hidden = true;
    const { openLibrary, exportTracks, libraryStatus } = videoEditor;
    openLibrary.replaceChildren(menuIcon('M4 4v16M9 4v16M14 5l5-1 3 15-5 1z'), openLibrary.textContent);
    exportTracks.replaceChildren(menuIcon('M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5'), exportTracks.textContent);
    videoOptions.append(heading('Music videos'), queueLabel, queueStatus, openLibrary, exportTracks, libraryStatus, privacy);
    layoutMenu.append(lyricsRow, videoOptions, videoEditor.legacy, menuNext);
    pipDocument.addEventListener('pointerdown', (event) => {
      if (!layoutMenu.contains(event.target) && !layoutButton.contains(event.target)) closeLayoutMenu();
    });
    pipDocument.addEventListener('keydown', (event) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'Comma') {
        event.preventDefault();
        layoutButton.focus();
        layoutButton.click();
      } else if (event.key === 'Escape' && !layoutMenu.hidden) {
        event.preventDefault();
        closeLayoutMenu();
        layoutButton.focus();
      }
    });
    shell.append(layoutButton, layoutMenu);
    pipDocument.head.replaceChildren(style);
    pipDocument.body.replaceChildren(shell);
    applyPresentationState(pipDocument, { force: true });
  }

  function changeFontSize(direction) {
    handlers.changeFontSize?.(direction);
  }

  function toggleLyricsVisibility() {
    handlers.toggleLyrics?.();
  }

  function applyPresentationState(pipDocument, options = {}) {
    if (!pipDocument || !pipDocument.body) {
      return;
    }
    const lyricsHidden = core.shouldHideLyrics(preferences.lyricsMode);
    pipDocument.body.dataset.lyricsHidden = lyricsHidden ? 'true' : 'false';
    pipDocument.body.dataset.controlsMode = preferences.controlsMode;
    for (const option of pipDocument.querySelectorAll('.plc-layout-option[data-controls-mode]')) {
      option.setAttribute('aria-pressed', String(option.dataset.controlsMode === preferences.controlsMode));
    }
    const menuLyrics = pipDocument.querySelector('.plc-menu-lyrics');
    if (menuLyrics) {
      menuLyrics.textContent = lyricsHidden ? 'Show lyrics' : 'Hide lyrics';
      menuLyrics.setAttribute('aria-label', menuLyrics.textContent);
    }
    syncResponsiveLayout(pipDocument);

    const viewport = pipDocument.querySelector('.plc-lyrics-viewport');
    if (viewport) {
      viewport.hidden = lyricsHidden;
      viewport.setAttribute('aria-hidden', lyricsHidden ? 'true' : 'false');
    }

    const lyricsButton = pipDocument.querySelector('.plc-tool[data-action="toggleLyrics"]');
    const lyricsControl = pipDocument.querySelector('.plc-lyrics-control');
    if (lyricsButton) {
      lyricsButton.textContent = lyricsHidden ? 'Show Lyrics' : 'Hide';
      lyricsButton.setAttribute('aria-pressed', preferences.lyricsMode === 'hidden' ? 'true' : 'false');
      lyricsButton.setAttribute('aria-label', lyricsHidden ? 'Show lyrics in PiP' : 'Hide lyrics and pin the controller open');
      lyricsButton.title = lyricsButton.getAttribute('aria-label');
    }
    if (lyricsControl) {
      lyricsControl.dataset.lyricsHidden = lyricsHidden ? 'true' : 'false';
    }

    for (const fontDownButton of pipDocument.querySelectorAll('[data-action="fontDown"]')) {
      fontDownButton.hidden = lyricsHidden;
      fontDownButton.disabled = preferences.fontSize <= core.FONT_SIZE_MIN;
    }
    for (const fontUpButton of pipDocument.querySelectorAll('[data-action="fontUp"]')) {
      fontUpButton.hidden = lyricsHidden;
      fontUpButton.disabled = preferences.fontSize >= core.FONT_SIZE_MAX;
    }

    if (!lyricsHidden && (options.force || lastPresentationHidden === true)) {
      scheduleActiveLineScroll();
    }
    pipWindow.requestAnimationFrame(() => syncVolumeRangeLength(pipDocument));
    lastPresentationHidden = lyricsHidden;
  }

  function syncVolumeRangeLength(pipDocument = getPipDocument()) {
    if (!pipDocument) {
      return;
    }
    const track = pipDocument.querySelector('.plc-volume-track');
    const range = pipDocument.querySelector('.plc-volume-range');
    if (!track || !range) {
      return;
    }
    range.style.width = `${Math.max(58, Math.round(track.getBoundingClientRect().height))}px`;
  }

  function syncResponsiveLayout(pipDocument) {
    const width = Number(pipWindow.innerWidth) || 320;
    const height = Number(pipWindow.innerHeight) || 600;
    const lyricsVisible = preferences.lyricsMode !== 'hidden';
    const needsSlim = lyricsVisible
      ? width < 320 || height < 560
      : width < 240 || height < MIN_FULL_COMPACT_HEIGHT;
    const layout = preferences.controlsMode === 'minimal' || width < 220 || (lyricsVisible && height < 180)
      ? 'tiny' : (needsSlim ? 'slim' : 'full');
    pipDocument.body.dataset.layout = layout;
    if (lastLayout && lastLayout !== layout) {
      cancelLyricsScrollAnimation();
      setRatingPickerOpen(pipDocument, false);
    }
    lastLayout = layout;
    fitLyrics(pipDocument);
  }

  function measureLyrics(pipDocument, snapshot) {
    const key = snapshot.lines.map((line) => core.hashText(line.text)).join(',');
    if (key === lyricMeasureKey) return;
    lyricMeasureKey = key;
    const texts = snapshot.lines.filter((line) => !line.empty && line.text.trim()).map((line) => line.text);
    if (!texts.length) {
      typicalLyricWidth = 0;
      return;
    }
    if (!measureContext) measureContext = pipDocument.createElement('canvas').getContext?.('2d');
    if (!measureContext) return;
    measureContext.font = '650 20px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const widths = texts.map((text) => measureContext.measureText(text).width).sort((a, b) => a - b);
    // Keep a stable size across active lines; one unusually long line must not shrink the whole song.
    typicalLyricWidth = clamp(widths[Math.floor((widths.length - 1) * .95)], 240, 600);
  }

  function fitLyrics(pipDocument) {
    const viewport = pipDocument.querySelector('.plc-lyrics-viewport');
    const width = Number(pipWindow.innerWidth) || 320;
    const layout = pipDocument.body.dataset.layout;
    const inset = layout === 'full' ? 36 : (layout === 'slim' ? 16 : 6);
    const available = Math.max(1, (viewport?.clientWidth || width) - inset - 24);
    const scale = typicalLyricWidth ? Math.min(1, available / typicalLyricWidth) : Math.min(1, width / 320);
    // Let long lines wrap. The narrowest layouts still respond to A+.
    const fontSize = Math.max(12, Math.max(.6, scale) * preferences.fontSize);
    pipDocument.documentElement.style.setProperty('--lyrics-font-size', `${fontSize.toFixed(2)}px`);
  }

  function formatRatingValue(rating) {
    return Number(rating).toFixed(Number(rating) % 1 ? 1 : 0);
  }

  function renderPipRatingStars(pipDocument, ratingValue) {
    if (!pipDocument) {
      return;
    }
    const rating = clamp(Number(ratingValue) || 0, 0, 5);
    Array.from(pipDocument.querySelectorAll('.plc-rating-star-visual')).forEach((visual, index) => {
      const fill = clamp((rating - index) * 100, 0, 100);
      visual.style.setProperty('--rating-fill', `${fill}%`);
    });
  }

  function previewPipRating(pipDocument, ratingValue) {
    const panel = pipDocument?.querySelector('.plc-rating-panel');
    if (!panel || panel.dataset.open !== 'true') {
      return;
    }
    panel.dataset.previewRating = String(ratingValue);
    renderPipRatingStars(pipDocument, ratingValue);
  }

  function clearPipRatingPreview(pipDocument) {
    const panel = pipDocument?.querySelector('.plc-rating-panel');
    if (panel) {
      delete panel.dataset.previewRating;
    }
  }

  function setRatingPickerOpen(pipDocument, open, options = {}) {
    if (!pipDocument) {
      return;
    }
    const dock = pipDocument.querySelector('.plc-bottom-dock');
    const panel = pipDocument.querySelector('.plc-rating-panel');
    const trigger = pipDocument.querySelector('.plc-rating-trigger');
    const picker = pipDocument.querySelector('.plc-rating-picker');
    const hits = Array.from(pipDocument.querySelectorAll('.plc-rating-hit'));
    if (!dock || !panel || !trigger || !picker) {
      return;
    }
    const willOpen = Boolean(open && !trigger.disabled);
    if (!willOpen) {
      clearPipRatingPreview(pipDocument);
    }
    dock.dataset.ratingOpen = willOpen ? 'true' : 'false';
    panel.dataset.open = willOpen ? 'true' : 'false';
    trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    trigger.tabIndex = willOpen ? -1 : 0;
    picker.setAttribute('aria-hidden', willOpen ? 'false' : 'true');
    if (willOpen) {
      updatePipRating(pipDocument);
      const selected = hits.find(hit => hit.getAttribute('aria-pressed') === 'true') || hits[0];
      setTabStop(hits, selected);
      if (options.focusPicker) selected?.focus();
    } else {
      setTabStop(hits, null);
      updatePipRatingVisualsFromPlex(pipDocument);
      if (options.focusTrigger) {
        trigger.focus();
      }
    }
  }

  function updatePipRatingVisualsFromPlex(pipDocument) {
    renderPipRatingStars(pipDocument, source.getRatingSnapshot().value);
  }

  function updatePipRating(pipDocument) {
    const snapshot = source.getRatingSnapshot();
    if (!changed('rating', snapshot.available, snapshot.value)) return;
    const panel = pipDocument.querySelector('.plc-rating-panel');
    const trigger = pipDocument.querySelector('.plc-rating-trigger');
    const compactStar = pipDocument.querySelector('.plc-rating-compact-star');
    const compactValue = pipDocument.querySelector('.plc-rating-compact-value');
    const hits = Array.from(pipDocument.querySelectorAll('.plc-rating-hit'));
    if (trigger) {
      trigger.disabled = !snapshot.available;
      trigger.dataset.rated = snapshot.value > 0 ? 'true' : 'false';
      const ratingLabel = snapshot.value > 0
        ? `${formatRatingValue(snapshot.value)} of 5 stars`
        : 'unrated';
      trigger.setAttribute('aria-label', snapshot.available
        ? `Rate this track, currently ${ratingLabel}`
        : 'Rating unavailable for this track');
      trigger.title = trigger.getAttribute('aria-label');
    }
    if (compactStar) {
      compactStar.textContent = snapshot.value > 0 ? '★' : '☆';
    }
    if (compactValue) {
      compactValue.textContent = snapshot.value > 0 ? formatRatingValue(snapshot.value) : '';
    }
    hits.forEach((hit) => {
      const rating = Number(hit.dataset.rating);
      const selected = snapshot.value === rating;
      hit.setAttribute('aria-pressed', selected ? 'true' : 'false');
      hit.setAttribute('aria-label', selected
        ? `Clear ${formatRatingValue(rating)}-star rating`
        : `Rate ${formatRatingValue(rating)} ${rating === 1 ? 'star' : 'stars'}`);
      hit.title = hit.getAttribute('aria-label');
    });
    const previewRating = Number(panel?.dataset.previewRating);
    const displayedRating = panel?.dataset.open === 'true' && Number.isFinite(previewRating)
      ? previewRating
      : snapshot.value;
    renderPipRatingStars(pipDocument, displayedRating);
    if (!snapshot.available) {
      setRatingPickerOpen(pipDocument, false);
    }
  }

  function updateIdentity(pipDocument, snapshot) {
    if (!changed('identity', snapshot.title, snapshot.artist, snapshot.album, snapshot.artworkUrl)) return;
    const artwork = pipDocument.querySelector('.plc-artwork-image');
    const title = pipDocument.querySelector('.plc-track-title');
    const meta = pipDocument.querySelector('.plc-track-meta');
    if (artwork) {
      if (snapshot.artworkUrl && artwork.dataset.failedSrc !== snapshot.artworkUrl) {
        if (artwork.dataset.src !== snapshot.artworkUrl) {
          artwork.dataset.src = snapshot.artworkUrl;
          delete artwork.dataset.failedSrc;
          artwork.src = snapshot.artworkUrl;
        }
        artwork.hidden = false;
      } else {
        artwork.hidden = true;
        if (!snapshot.artworkUrl) {
          delete artwork.dataset.src;
          delete artwork.dataset.failedSrc;
          artwork.removeAttribute('src');
        }
      }
    }
    if (title) {
      title.textContent = snapshot.title;
      title.title = snapshot.title;
    }
    if (meta) {
      const metadataParts = [snapshot.artist, snapshot.album]
        .filter((value, index, values) => value && values.indexOf(value) === index);
      meta.textContent = metadataParts.join(' • ');
      meta.title = metadataParts.join(' — ');
      meta.hidden = metadataParts.length === 0;
    }
  }

  function updateNowPlaying(pipDocument, snapshot) {
    updateIdentity(pipDocument, snapshot);
    const elapsedText = formatTime(snapshot.currentTime);
    const percent = (snapshot.progress * 100).toFixed(2);
    if (!changed('clock', elapsedText, snapshot.duration, percent)) return;
    const progress = pipDocument.querySelector('.plc-progress');
    const progressFill = pipDocument.querySelector('.plc-progress-fill');
    const elapsed = pipDocument.querySelector('.plc-time-elapsed');
    const duration = pipDocument.querySelector('.plc-time-duration');
    const progressPercent = snapshot.progress * 100;
    const roundedProgressPercent = Math.round(progressPercent);
    if (progress) {
      progress.setAttribute('aria-valuenow', String(roundedProgressPercent));
      progress.setAttribute('aria-valuetext', snapshot.duration > 0
        ? `${formatTime(snapshot.currentTime)} of ${formatTime(snapshot.duration)}`
        : `${formatTime(snapshot.currentTime)} elapsed`);
      progress.disabled = snapshot.duration <= 0;
    }
    if (progressFill) {
      progressFill.style.width = `${percent}%`;
    }
    if (elapsed && elapsed.textContent !== elapsedText) {
      elapsed.textContent = elapsedText;
    }
    if (duration && duration.textContent !== formatTime(snapshot.duration)) {
      duration.textContent = formatTime(snapshot.duration);
    }
  }

  function updatePipVolume(pipDocument, video) {
    const snapshot = video ? { available: true, muted: video.muted, value: video.volume } : source.getVolumeSnapshot();
    if (!changed('volume', snapshot.available, snapshot.muted, snapshot.value)) return;
    const button = pipDocument.querySelector('.plc-volume-button');
    const range = pipDocument.querySelector('.plc-volume-range');
    const value = pipDocument.querySelector('.plc-volume-value');
    if (button) {
      button.disabled = !snapshot.available;
      button.dataset.muted = snapshot.muted ? 'true' : 'false';
      button.setAttribute('aria-label', snapshot.muted ? 'Unmute' : 'Mute');
      button.title = snapshot.muted ? 'Unmute' : 'Mute';
    }
    if (range) {
      range.disabled = !snapshot.available;
      range.value = String(snapshot.value);
      range.style.setProperty('--volume-percent', `${snapshot.value}%`);
      range.setAttribute('aria-valuetext', snapshot.muted ? 'Muted' : `${snapshot.value} percent`);
    }
    if (value) {
      value.textContent = snapshot.muted ? 'Muted' : `${snapshot.value}%`;
    }
  }

  function updatePipControls(pipDocument, video) {
    const playing = video ? video.playing : source.isPlaybackPlaying();
    const canToggle = !!video || source.hasPlayerControl(playing ? 'pause' : 'play');
    const previous = source.hasPlayerControl('previous');
    const next = source.hasPlayerControl('next');
    if (!changed('transport', playing, canToggle, previous, next)) return;
    const playPauseButton = pipDocument.querySelector('.plc-transport-button[data-action="playPause"]');
    if (playPauseButton) {
      playPauseButton.dataset.state = playing ? 'playing' : 'paused';
      playPauseButton.setAttribute('aria-label', playing ? 'Pause' : 'Play');
      playPauseButton.title = playing ? 'Pause' : 'Play';
      playPauseButton.disabled = !canToggle;
    }
    const previousButton = pipDocument.querySelector('.plc-transport-button[data-action="previous"]');
    if (previousButton) {
      previousButton.disabled = !previous;
    }
    const nextButton = pipDocument.querySelector('.plc-transport-button[data-action="next"]');
    if (nextButton) {
      nextButton.disabled = !next;
    }
  }

  function easeInOutCubic(progress) {
    return progress < 0.5
      ? 4 * progress * progress * progress
      : 1 - Math.pow(-2 * progress + 2, 3) / 2;
  }

  function animateViewportScroll(viewport, targetTop) {
    if (!isPipOpen() || viewport.hidden) {
      return;
    }
    const prefersReducedMotion = Boolean(pipWindow.matchMedia && pipWindow.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (prefersReducedMotion) {
      viewport.scrollTop = targetTop;
      return;
    }
    const startTop = viewport.scrollTop;
    const delta = targetTop - startTop;
    if (Math.abs(delta) < 1) {
      return;
    }
    cancelLyricsScrollAnimation();
    const duration = 620;
    const startTime = pipWindow.performance ? pipWindow.performance.now() : Date.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      viewport.scrollTop = startTop + (delta * easeInOutCubic(progress));
      if (progress < 1 && isPipOpen()) {
        scrollAnimationFrame = pipWindow.requestAnimationFrame(tick);
      } else {
        scrollAnimationFrame = null;
      }
    };
    scrollAnimationFrame = pipWindow.requestAnimationFrame(tick);
  }

  function cancelLyricsScrollAnimation() {
    if (scrollAnimationFrame && pipWindow) {
      pipWindow.cancelAnimationFrame(scrollAnimationFrame);
    }
    scrollAnimationFrame = null;
  }

  function resetLyricsViewportToTop(viewport) {
    cancelLyricsScrollAnimation();
    viewport.scrollTop = 0;
  }

  function scheduleActiveLineScroll() {
    cancelLyricsScrollAnimation();
    scrollAnimationFrame = pipWindow.requestAnimationFrame(() => {
      scrollAnimationFrame = null;
      scrollActiveLine();
    });
  }

  function scrollActiveLine() {
    const pipDocument = getPipDocument();
    if (!pipDocument) {
      return;
    }
    const viewport = pipDocument.querySelector('.plc-lyrics-viewport');
    const activeLine = pipDocument.querySelector('.plc-line.is-active');
    if (!viewport || !activeLine || viewport.hidden) {
      return;
    }
    // Keep arrow-key exploration in view while playback advances.
    if (pipDocument.activeElement?.matches?.('.is-seekable:focus-visible')) return;
    const viewportRect = viewport.getBoundingClientRect();
    const activeLineRect = activeLine.getBoundingClientRect();
    const activeLineTop = viewport.scrollTop + (activeLineRect.top - viewportRect.top);
    const maxScrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    const inset = Math.max(6, viewport.clientHeight * 0.5 - activeLineRect.height * 0.55);
    const targetTop = clamp(activeLineTop - inset, 0, maxScrollTop);
    animateViewportScroll(viewport, targetTop);
  }

  function setTabStop(items, selected) {
    for (const item of items) {
      const index = item === selected ? 0 : -1;
      if (item.tabIndex !== index) item.tabIndex = index;
    }
  }

  function moveFocus(event, items) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const index = items.indexOf(event.currentTarget);
    if (index < 0) return;
    let next;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      case 'ArrowUp': case 'ArrowLeft': next = Math.max(0, index - 1); break;
      case 'ArrowDown': case 'ArrowRight': next = Math.min(items.length - 1, index + 1); break;
      default: return;
    }
    event.preventDefault();
    setTabStop(items, items[next]);
    items[next].focus();
  }

  function createLineElement(pipDocument, line, index, revision) {
    const element = pipDocument.createElement(line.empty ? 'div' : 'p');
    element.dataset.index = String(index);
    element.dataset.empty = line.empty ? 'true' : 'false';
    element.dataset.textHash = String(core.hashText(line.text));
    if (!line.empty) {
      element.textContent = line.text;
      element.addEventListener('click', () => {
        if (element.dataset.seekable === 'true') {
          source.seekToLyricLine(index, element.dataset.textHash, revision);
        }
      });
      element.addEventListener('keydown', (event) => {
        if (element.dataset.seekable !== 'true') return;
        if (event.key !== 'Enter' && event.key !== ' ') {
          moveFocus(event, Array.from(element.parentElement.querySelectorAll('.is-seekable')));
          return;
        }
        event.preventDefault();
        source.seekToLyricLine(index, element.dataset.textHash, revision);
      });
    }
    updateLineElement(element, line);
    return element;
  }

  function updateLineElement(element, line) {
    element.className = `plc-line${line.active ? ' is-active' : ''}${line.empty ? ' is-empty' : ''}${line.seekable ? ' is-seekable' : ''}`;
    element.dataset.seekable = line.seekable ? 'true' : 'false';
    if (line.active) {
      element.setAttribute('aria-current', 'true');
    } else {
      element.removeAttribute('aria-current');
    }
    if (line.empty) {
      element.setAttribute('aria-hidden', 'true');
    } else {
      element.removeAttribute('aria-hidden');
    }
    if (line.seekable) {
      element.setAttribute('role', 'button');
      element.setAttribute('aria-label', `Jump to: ${line.text}`);
      element.title = 'Jump to this lyric';
    } else {
      element.removeAttribute('role');
      element.removeAttribute('tabindex');
      element.removeAttribute('aria-label');
      element.removeAttribute('title');
    }
  }

  function canPatchLines(linesRoot, snapshot) {
    if (linesRoot.dataset.kind !== 'lyrics' || linesRoot.children.length !== snapshot.lines.length) {
      return false;
    }
    return snapshot.lines.every((line, index) => {
      const element = linesRoot.children[index];
      return element
        && element.dataset.empty === (line.empty ? 'true' : 'false')
        && element.dataset.textHash === String(core.hashText(line.text));
    });
  }

  function syncLyricsLines(pipDocument, linesRoot, snapshot) {
    if (!snapshot.hasLyrics) {
      if (linesRoot.dataset.kind === 'empty' && linesRoot.dataset.emptyState === snapshot.emptyState) {
        return;
      }
      const state = pipDocument.createElement('div');
      state.className = 'plc-empty-state';
      const empty = pipDocument.createElement('p');
      empty.className = 'plc-empty';
      empty.textContent = snapshot.emptyText;
      linesRoot.dataset.kind = 'empty';
      linesRoot.dataset.emptyState = snapshot.emptyState;
      const detail = pipDocument.createElement('p');
      detail.className = 'plc-empty-detail';
      detail.textContent = snapshot.emptyDetail || 'Lyrics will appear here when Plex makes them available.';
      state.replaceChildren(empty, detail);
      linesRoot.replaceChildren(state);
      return;
    }
    if (linesRoot.dataset.revision === String(snapshot.revision) && canPatchLines(linesRoot, snapshot)) {
      snapshot.lines.forEach((line, index) => updateLineElement(linesRoot.children[index], line));
    } else {
      linesRoot.dataset.kind = 'lyrics';
      linesRoot.dataset.revision = String(snapshot.revision);
      delete linesRoot.dataset.emptyState;
      linesRoot.replaceChildren(...snapshot.lines.map((line, index) => createLineElement(pipDocument, line, index, snapshot.revision)));
    }
    const seekable = Array.from(linesRoot.children).filter(line => line.dataset.seekable === 'true');
    const focused = seekable.find(line => line === pipDocument.activeElement);
    const current = seekable.find(line => line.getAttribute('aria-current') === 'true');
    setTabStop(seekable, focused || current || seekable[0]);
  }

  function renderPip(snapshot = null, options = {}) {
    const pipDocument = getPipDocument();
    if (!pipDocument) {
      return;
    }
    const viewport = pipDocument.querySelector('.plc-lyrics-viewport');
    const linesRoot = pipDocument.querySelector('.plc-lines');
    const status = pipDocument.querySelector('.plc-status');
    if (!viewport || !linesRoot || !status) {
      return;
    }

    const nowPlaying = source.getNowPlayingSnapshot();
    const trackChanged = core.hasTrackChanged(lastRenderedPlaybackSnapshot, nowPlaying);
    if (core.getPlaybackKey(nowPlaying)) {
      lastRenderedPlaybackSnapshot = { artist: nowPlaying.artist, title: nowPlaying.title };
    }
    if (trackChanged) {
      pendingRating?.abort();
      resetLyricsViewportToTop(viewport);
      setRatingPickerOpen(pipDocument, false);
    }
    if (lastPresentationHidden === null) applyPresentationState(pipDocument);
    const video = handlers.videoPlayback?.();
    updatePipControls(pipDocument, video);
    updateNowPlaying(pipDocument, video ? { ...nowPlaying, ...video } : nowPlaying);
    updatePipVolume(pipDocument, video);
    updatePipRating(pipDocument);
    if (!snapshot) {
      snapshot = source.createLyricsSnapshot();
    }

    const signature = core.getLyricsSnapshotSignature(snapshot);
    if (!options.force && signature === lastSignature) {
      return;
    }
    const previousScrollTop = viewport.scrollTop;
    lastSignature = signature;
    pipDocument.body.dataset.mode = snapshot.mode;
    const statusText = snapshot.statusText || (snapshot.mode === 'timed'
      ? 'Timed lyrics from Plex'
      : (snapshot.mode === 'plain' ? 'Plain lyrics from Plex' : 'Waiting for Plex lyrics'));
    if (status.textContent !== statusText) status.textContent = statusText;
    syncLyricsLines(pipDocument, linesRoot, snapshot);
    measureLyrics(pipDocument, snapshot);
    fitLyrics(pipDocument);
    if (trackChanged) {
      resetLyricsViewportToTop(viewport);
    } else if (snapshot.activeIndex >= 0 && !viewport.hidden) {
      scheduleActiveLineScroll();
    } else {
      viewport.scrollTop = previousScrollTop;
    }
  }



    return Object.freeze({
      applyPreferences(nextPreferences, options = {}) {
        preferences = core.normalizePreferences(nextPreferences);
        applyPresentationState(getPipDocument(), options);
      },
      closeRatingPicker() {
        setRatingPickerOpen(getPipDocument(), false);
      },
      measureCompactControllerHeight,
      mount: setupPipDocument,
      setQueuedVideoState(enabled, message) {
        const doc = getPipDocument();
        if (!doc) return;
        doc.querySelector('[data-action="queuedVideos"]').checked = enabled;
        const status = doc.querySelector('.plc-queue-video-status');
        if (status.textContent !== message) status.textContent = message;
        status.hidden = !message;
      },
      setNextTrack(entry, matched = false) {
        const doc = getPipDocument();
        const next = doc?.querySelector('.plc-up-next');
        if (!next) return;
        const label = entry ? 'Up next · ' + entry.title + ' — ' + entry.artist + (matched ? ' · Music video' : '') : '';
        if (next.title === label) return;
        next.title = label;
        next.hidden = !entry;
        next.dataset.video = String(matched);
        next.querySelector('.plc-next-label').setAttribute('aria-label', matched ? 'Up next, music video' : 'Up next');
        next.querySelector('.plc-next-title').textContent = entry?.title || '';
        next.querySelector('.plc-next-artist').textContent = entry?.artist || '';
        const menuNext = doc.querySelector('.plc-menu-next');
        menuNext.hidden = !entry;
        menuNext.textContent = label;
      },
      setVideoTrack(data) { videoEditor.setTrack(data); },
      setLegacyCount(count) { videoEditor.setLegacyCount(count); },
      render: renderPip,
      resize() {
        const pipDocument = getPipDocument();
        if (!pipDocument) return;
        cancelLyricsScrollAnimation();
        syncResponsiveLayout(pipDocument);
        syncVolumeRangeLength(pipDocument);
        scrollActiveLine();
      },
      syncVolumeRangeLength,
      teardown() {
        pendingRating?.abort();
        cancelLyricsScrollAnimation();
        rendered.clear();
        lastPresentationHidden = null;
        lastRenderedPlaybackSnapshot = null;
        lastSignature = '';
      },
    });
  }

  const api = Object.freeze({ create });
  root.PlexLyricsPipView = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
