import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, firefox } from 'playwright-core';
import { openHarness } from '../tests/helpers/browser-harness.js';

const root = path.resolve(import.meta.dirname, '..');
const scenes = [
  ['lyrics', 'Keep lyrics', 'in sight.', 'Follow the highlighted line while you work in another window.', 392, 617],
  ['compact', 'Just the', 'controls.', 'Hide the lyrics. Keep playback, volume and Up next within reach.', 352, 600],
  ['timed', 'Jump to', 'a line.', 'Click a timed lyric or select it with the arrow keys and press Enter.', 398, 564],
  ['rating', 'Rate by the', 'half star.', 'Save a rating in Plex. Pick the same score again to clear it.', 356, 600],
  ['videos', 'Choose the', 'video.', 'Paste a YouTube link. Play it now or save it for next time.', 390, 605],
];

// Supply every line so even a different font or a taller viewport cannot
// reveal the harness's default song. The abstract artwork is local too.
const words = [
  'We left the porch light on', 'The sky turned tangerine', 'You found a second sun',
  'In the river by the trees', 'We traced a line of gold', 'Across the water there',
  'Our shadows on the shore', 'Two kites up in the air', 'The evening settled in',
  'We took the long way home', 'The sky turned tangerine', 'We left the porch light on',
];

function landscape(centered) {
  const sun = centered ? 285 : 955;
  return `
    <svg class="landscape" viewBox="0 0 1280 800" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="sky" cx="${sun / 12.8}%" cy="72%" r="80%">
          <stop stop-color="#e78a53"/><stop offset=".34" stop-color="#74384d"/>
          <stop offset=".72" stop-color="#272137"/><stop offset="1" stop-color="#111522"/>
        </radialGradient>
        <linearGradient id="light" x2="0" y2="1">
          <stop stop-color="#ffdc87"/><stop offset="1" stop-color="#f2965c"/>
        </linearGradient>
      </defs>
      <rect width="1280" height="800" fill="url(#sky)"/>
      <g transform="translate(${sun} 440)">
        <circle r="${centered ? 172 : 300}" fill="url(#light)"/>
        <g stroke="#ffdbad" stroke-opacity=".24">
          ${[18, 32, 49, 69, 93].map(gap => `<circle r="${gap + (centered ? 172 : 300)}"/>`).join('')}
        </g>
      </g>
      <path fill="#8e4555" d="M0 590Q200 500 394 558T815 578T1280 421V800H0Z"/>
      <path fill="#562f49" d="M0 524Q314 632 680 587T1280 510V800H0Z"/>
      <path fill="#322239" d="M0 672Q280 602 590 674T1280 535V800H0Z"/>
      <path fill="#171924" d="M0 650Q335 663 650 732T1280 610V800H0Z"/>
      <path stroke="#f5ad75" opacity=".45" d="M0 650Q335 663 650 732T1280 610"/>
    </svg>`;
}

function poster(mark, heading, highlight, description, scale, centered) {
  // AMO provides separate localizable caption fields. Keep its captures
  // free of promotional text. Both galleries frame the unmodified PiP UI.
  return `
    <style>
      body { overflow: hidden; margin: 0; min-height: 0; }
      body > :not(#poster, #pip-frame, #plex-fixture, script) { display: none !important; }
      #poster { position: fixed; inset: 0; color: #fff7ec; font-family: system-ui, sans-serif; }
      svg.landscape { position: absolute; inset: 0; width: 100%; height: 100%; }
      #poster header { position: absolute; left: 84px; top: 76px; display: flex; gap: 14px;
        align-items: center; font-size: 26px; font-weight: 650; letter-spacing: -.6px; }
      #poster header svg { width: 50px; height: 50px; }
      #poster article { position: absolute; left: 84px; top: 235px; width: 535px; }
      #poster h1 { margin: 0; font-size: 82px; letter-spacing: -3px; line-height: 1.05; font-weight: 720; }
      #poster em { color: #ffcf77; font: italic 98px/1.05 Georgia, serif; letter-spacing: -4px; }
      #poster p { font-size: 27px; line-height: 1.38; max-width: 480px; color: #fff7ec; margin-top: 30px; }
      #pip-frame { position: fixed; left: ${centered ? 50 : 73}%; top: 50%; margin: 0; border-radius: 15px;
        transform: translate(-50%, -50%) scale(${scale}); box-shadow: 0 22px 50px #10091899, 0 0 0 1px #ffffff30; }
    </style>
    <section id="poster">
      ${landscape(centered)}
      ${centered ? '' : `<header>${mark}Plex Lyrics PiP</header>
      <article><h1>${heading}<br><em>${highlight}</em></h1><p>${description}</p></article>`}
    </section>`;
}

async function showFeature(pip, feature) {
  if (feature === 'rating' || feature === 'compact') {
    await pip.locator('.plc-lyrics-toggle').click();
    await pip.locator('body[data-lyrics-hidden="true"]').waitFor();
    if (feature === 'rating') await pip.locator('.plc-rating-trigger').click();
  } else if (feature === 'videos') {
    const menu = pip.getByRole('button', { name: 'Display settings' });
    await menu.click();
    await pip.getByRole('checkbox', { name: 'Play saved videos' }).check();
    await menu.click();
    await pip.getByText('Add music video', { exact: true }).click();
    await pip.getByLabel('YouTube link or video ID').waitFor();
  }
}

async function* promoTiles(browser, mark) {
  const page = await browser.newPage({ offline: true });
  try {
    for (const [width, height] of [[440, 280], [1400, 560]]) {
      await page.setViewportSize({ width, height });
      await page.setContent(`
        <style>
          body { margin: 0; color: #fff7ec; }
          .landscape { position: fixed; width: 100%; height: 100%; }
          h1 { position: fixed; left: 8%; top: 47%; transform: translateY(-50%); margin: 0;
            font: 730 min(8.2vw, 20vh)/1 system-ui, sans-serif; letter-spacing: -.045em; white-space: nowrap; }
          em { display: block; font: italic 1.26em/1.08 Georgia, serif; color: #ffcf77; }
          aside { position: fixed; left: 74.6%; top: 50%; transform: translate(-50%, -50%); width: 23%; }
        </style>
        ${landscape(false)}<h1>Plex Lyrics <em>PiP</em></h1><aside>${mark}</aside>`);
      yield { file: 'promo-' + width + 'x' + height + '.png', png: await page.screenshot(),
        text: await page.locator('body').innerText() };
    }
  } finally {
    await page.close();
  }
}

export async function* renderGallery(browser, store) {
  const centered = store === 'firefox';
  const mark = await fs.readFile(path.join(root, 'images/lyrics-window.svg'), 'utf8');
  for (const [i, scene] of scenes.entries()) {
    const [feature, heading, highlight, description, width, height] = scene;
    const params = {
      title: 'Second Sun', artist: 'Mira Vale', album: 'Tide', active: 3, currentTime: 79,
      // Show the real empty editor, never a simulated video or a saved ID.
      ...(feature === 'videos' ? {} : { queue: '', nextTitle: 'North Pier', nextArtist: 'Mira Vale' }),
      width, height, duration: 246,
      ...Object.fromEntries(words.map((word, j) => ['line' + (j + 1), word])),
    };
    const { page, pip, context, requests, errors } = await openHarness(browser, {
      params, reducedMotion: 'reduce', origin: 'http://127.0.0.1:4173',
    });
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await pip.locator('.plc-line.is-active').waitFor();
      if (feature !== 'videos') await pip.locator('.plc-next-title').filter({ hasText: 'North Pier' }).waitFor();
      await showFeature(pip, feature);
      const frame = page.locator('#pip-frame');
      const size = await frame.boundingBox();
      const scale = Math.min(704 / size.height, (centered ? 756 : 562) / size.width);
      const html = poster(mark, heading, highlight, description, scale, centered);
      await page.evaluate(value => document.body.insertAdjacentHTML('afterbegin', value), html);
      await page.mouse.move(0, 0);
      if (feature === 'rating') {
        await page.keyboard.press('ArrowRight');
        await pip.locator('.plc-rating-panel[data-preview-rating="3.5"]').waitFor();
      }
      if (feature === 'timed') {
        await pip.locator('.plc-line.is-active').press('ArrowUp');
        await pip.locator('.plc-line:focus-visible:not(.is-active)').waitFor();
      }
      const box = await frame.boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= 800 && box.x + box.width <= 1280, feature);
      const png = await page.screenshot({ animations: 'disabled', caret: 'hide' });
      const text = await page.locator('#poster').innerText() + await pip.locator('body').innerText();
      assert.deepEqual(requests, []);
      assert.deepEqual(errors, []);
      yield { file: '0' + (i + 1) + '-' + feature + '.png', png, text };
    } finally {
      await context.close();
    }
  }
  if (!centered) yield* promoTiles(browser, mark);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const store = process.argv[2] || 'chrome';
  assert.ok(['chrome', 'firefox'].includes(store), 'Use npm run assets -- chrome or firefox');
  const directory = path.join(root, 'build/marketplace-assets', store);
  await fs.mkdir(directory, { recursive: true });
  const browser = await (store === 'firefox' ? firefox : chromium).launch();
  try {
    for await (const { file, png } of renderGallery(browser, store)) {
      await fs.writeFile(path.join(directory, file), png);
      process.stdout.write(store + '/' + file + '\n');
    }
  } finally {
    await browser.close();
  }
}
