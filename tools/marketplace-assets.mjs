import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { openHarness } from '../tests/helpers/browser-harness.js';

const root = path.resolve(import.meta.dirname, '..');
const scenes = [
  ['lyrics', 'Keep lyrics', 'in sight.', 'Follow your music in a floating window while you work.', 320, 615, 1.14],
  ['compact', 'Just the', 'controls.', 'Hide lyrics to make room. Bring them back with one tap.', 332, 600, 1.65],
  ['timed', 'Go back', 'a line.', 'Choose a timed lyric to jump right to that part of the song.', 380, 615, 1.12],
  ['rating', 'Rate by the', 'half star.', 'Rate the track in your Plex library without changing tabs.', 340, 600, 1.61],
  ['layout', 'Make it', 'fit.', 'Keep a slim player or give the whole window to lyrics.', 380, 382, 1.36],
  ['videos', 'Switch to', 'video.', 'Opt in for this session. Return to Plex whenever you like.', 362, 600, 1.13],
];

// Original text and the local harness's abstract artwork. Supply every line
// so even a different font or a taller viewport cannot reveal fixture songs.
const words = [
  'We left the porch light on', 'The sky turned tangerine', 'You found a second sun',
  'In the river by the trees', 'We traced a line of gold', 'Across the water there',
  'Our shadows on the shore', 'Two kites up in the air', 'The evening settled in',
  'We took the long way home', 'The sky turned tangerine', 'We left the porch light on',
];

function poster(mark, heading, highlight, description, scale, video) {
  return `
    <style>
      body { background: #141622; overflow: hidden; margin: 0; min-height: 0; }
      body > :not(#poster, #pip-frame, #plex-fixture, script) { display: none !important; }
      #poster { position: fixed; inset: 0; color: #fff7ec; font-family: system-ui, sans-serif;
        background: radial-gradient(ellipse at 90% 73%, #d37b54 0%, #703649 28%, transparent 58%),
          linear-gradient(125deg, #101520, #252033 65%, #55324d); }
      #poster svg.landscape { position: absolute; inset: 0; }
      #poster header { position: absolute; left: 88px; top: 72px; display: flex; gap: 16px;
        align-items: center; font-size: 26px; font-weight: 650; letter-spacing: -.6px; }
      #poster header svg { width: 50px; height: 50px; }
      #poster article { position: absolute; left: 88px; top: 242px; width: 540px; }
      #poster h1 { margin: 0; font-size: 82px; letter-spacing: -4px; line-height: 1.05; font-weight: 720; }
      #poster em { color: #ffcf77; font: italic 98px/1.05 Georgia, serif; letter-spacing: -4px; }
      #poster p { font-size: 27px; line-height: 1.38; max-width: 467px; color: #e3dfe3; margin-top: 33px; }
      #poster footer { position: absolute; bottom: 65px; left: 90px; letter-spacing: 2px;
        color: #e6c9be; font-size: 15px; font-weight: 550; text-transform: uppercase; }
      #pip-frame { position: fixed; left: 73%; top: 50%; margin: 0; border-radius: 15px;
        transform: translate(-50%, -50%) scale(${scale}); box-shadow: 0 22px 50px #10091899, 0 0 0 1px #ffffff30; }
    </style>
    <section id="poster">
      <svg class="landscape" viewBox="0 0 1280 800" fill="none" aria-hidden="true">
        <circle cx="951" cy="442" r="303" fill="#ffca70" opacity=".83"/>
        <g stroke="#ffdbad" stroke-opacity=".22">
          ${[322, 335, 351, 370, 392].map(r => `<circle cx="951" cy="442" r="${r}"/>`).join('')}
        </g>
        <path fill="#562f49" d="M0 790Q360 625 670 645T1280 413V800H0Z"/>
        <path fill="#322239" d="M0 681Q280 648 590 686T1280 503V800H0Z"/>
        <path fill="#171924" d="M0 660Q335 663 650 732T1280 600V800H0Z"/>
        <path stroke="#f5ad75" opacity=".45" d="M0 660Q335 663 650 732T1280 600"/>
      </svg>
      <header>${mark}Plex Lyrics PiP</header>
      <article><h1>${heading}<br><em>${highlight}</em></h1><p>${description}</p></article>
      <footer>${video ? 'Optional music videos · Offline demo' : 'Independent extension for Plex Web'}</footer>
    </section>`;
}

async function showFeature(pip, feature) {
  const menu = pip.getByRole('button', { name: 'Display settings' });
  if (feature === 'rating' || feature === 'compact') {
    await pip.locator('.plc-lyrics-toggle').click();
    await pip.locator('body[data-lyrics-hidden="true"]').waitFor();
    if (feature === 'rating') await pip.locator('.plc-rating-trigger').click();
  } else if (feature === 'layout') {
    await menu.click();
    await pip.getByRole('button', { name: 'Minimal', exact: true }).click();
    await pip.locator('body[data-controls-mode="minimal"]').waitFor();
  } else if (feature === 'videos') {
    await menu.click();
    await pip.getByText('Music videos', { exact: true }).click();
    await pip.locator('[data-action="queuedVideos"]').check();
    await menu.click();
    await pip.getByRole('region', { name: 'Offline video' }).waitFor();
  }
}

export async function* renderGallery(browser) {
  const mark = await fs.readFile(path.join(root, 'images/lyrics-window.svg'), 'utf8');
  for (const [i, scene] of scenes.entries()) {
    const [feature, heading, highlight, description, width, height, scale] = scene;
    const params = {
      title: 'Second Sun', artist: 'Mira Vale', album: 'Tide', active: 3, currentTime: 79,
      nextTitle: 'North Pier', nextArtist: 'Mira Vale', width, height, duration: 246,
      ...Object.fromEntries(words.map((word, j) => ['line' + (j + 1), word])),
    };
    if (feature === 'videos') params.queue = '';
    const { page, pip, context, requests, errors } = await openHarness(browser, {
      params, reducedMotion: 'reduce', origin: 'http://127.0.0.1:4173',
    });
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await pip.locator('.plc-line.is-active').waitFor();
      await showFeature(pip, feature);
      const html = poster(mark, heading, highlight, description, scale, feature === 'videos');
      await page.evaluate(value => document.body.insertAdjacentHTML('afterbegin', value), html);
      await page.mouse.move(0, 0);
      if (feature === 'rating') {
        await page.keyboard.press('ArrowRight');
        await pip.locator('.plc-rating-panel[data-preview-rating="3.5"]').waitFor();
      }
      if (feature === 'timed') await pip.locator('.plc-line.is-active').press('ArrowUp');
      const frame = await page.locator('#pip-frame').boundingBox();
      assert.ok(frame.y >= 0 && frame.y + frame.height <= 800 && frame.x + frame.width <= 1280, feature);
      const png = await page.screenshot({ animations: 'disabled' });
      const text = await page.locator('#poster').innerText() + await pip.locator('body').innerText();
      assert.deepEqual(requests, []);
      assert.deepEqual(errors, []);
      yield { file: '0' + (i + 1) + '-' + feature + '.png', png, text };
    } finally {
      await context.close();
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const directory = path.join(root, 'build/marketplace-assets');
  await fs.mkdir(directory, { recursive: true });
  const browser = await chromium.launch();
  try {
    for await (const { file, png } of renderGallery(browser)) {
      await fs.writeFile(path.join(directory, file), png);
      process.stdout.write(file + '\n');
    }
  } finally {
    await browser.close();
  }
}
