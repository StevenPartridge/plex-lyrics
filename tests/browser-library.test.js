const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { chromium } = require('playwright-core');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => browser?.close());

async function manager(t, hash = '') {
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  context.setDefaultTimeout(5000);
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === 'https://extension.test'
      && /^\/(?:library\.(?:html|css|js)|video-library\.js|library-store\.js|icons\/icon-\d+\.png)$/.test(url.pathname)) {
      return route.fulfill({ path: path.join(__dirname, '..', url.pathname) });
    }
    errors.push(url.href);
    return route.abort();
  });
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  const page = await context.newPage();
  // Keep fixture data out of the developer's clipboard.
  await page.addInitScript(() => {
    let copy;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => { copy = text; }, readText: async () => copy,
    } });
  });
  await page.goto('https://extension.test/library.html' + hash);
  return page;
}

const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const list = page => page.evaluate(() => window.PlexLyricsPipLibraryStore.list());
const id = 'AbCdE_123-4';

test('manual links validate, survive a reload, render as text and can be found, edited and removed', async t => {
  const page = await manager(t);
  await button(page, 'Add track').click();
  const title = '<img src="https://other.test/tracker">';
  await page.getByLabel('Artist', { exact: true }).fill('Fixture');
  await page.getByLabel('Title', { exact: true }).fill(title);
  const link = page.getByLabel(/YouTube link or ID/);
  await link.fill('https://example.com/watch?v=' + id);
  await button(page, 'Save track').click();
  await page.getByRole('alert').filter({ hasText: /valid YouTube/i }).waitFor();
  assert.deepEqual(await list(page), []);
  await link.fill('https://youtu.be/' + id + '?si=private');
  await button(page, 'Save track').click();
  await page.getByText(title, { exact: true }).waitFor();
  await page.reload();
  await page.getByText(id).waitFor();
  assert.deepEqual(await list(page), [{ artist: 'Fixture', title, youtubeId: id }]);
  const search = page.getByRole('searchbox');
  await search.fill('absent');
  await page.getByText(/no matches/i).waitFor();
  await search.fill('fixture');
  await button(page, /Edit/).click();
  await page.getByLabel('Title', { exact: true }).fill('New title');
  await button(page, 'Save track').click();
  await page.getByText('New title', { exact: true }).waitFor();
  assert.deepEqual(await list(page), [{ artist: 'Fixture', title: 'New title', youtubeId: id }]);
  await button(page, /Edit/).click();
  await button(page, 'Remove track').click();
  await button(page, 'Confirm removal').click();
  await page.getByText(/no tracks yet/i).waitFor();
  assert.deepEqual(await list(page), []);
});

const alternate = 'YtVideo1234';
const track = { artist: 'Fixture', title: 'Sunrise', youtubeId: id };

test('pasted imports preview duplicates, errors and conflicts, default to keeping saved links and support undo', async t => {
  const page = await manager(t, '#import');
  const input = page.getByRole('textbox', { name: 'Track list' });
  await input.fill(JSON.stringify([track]));
  await button(page, 'Preview').click();
  await button(page, 'Apply 1 change').click();
  await page.locator('main').getByText(id, { exact: true }).waitFor();
  await button(page, 'Import').click();
  await input.fill(JSON.stringify([
    { ...track, youtubeId: alternate }, { ...track, title: 'New' }, { ...track, title: 'New' },
    { ...track, title: 'Another', youtubeId: 'invalid' },
  ]));
  await button(page, 'Preview').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText(/1 duplicate/i).first().waitFor();
  await dialog.getByText(/1 invalid/i).first().waitFor();
  const replace = dialog.getByRole('checkbox', { name: /Replace/ });
  assert.equal(await replace.isChecked(), false);
  assert.deepEqual(await list(page), [track]);
  await replace.check();
  await button(page, 'Apply 2 changes').click();
  await page.locator('main').getByText(alternate, { exact: true }).waitFor();
  assert.equal((await list(page)).length, 2);
  await button(page, 'Undo import').click();
  await page.locator('main').getByText(alternate, { exact: true }).waitFor({ state: 'detached' });
  assert.deepEqual(await list(page), [track]);
});

test('legacy checks opened as a file require review before any write', async t => {
  const page = await manager(t);
  await button(page, 'Import').click();
  const data = { version: 1, checks: [{ artist: track.artist, title: track.title, result: 'found',
    videoUrl: 'https://youtu.be/' + id }] };
  await page.locator('input[type=file]').setInputFiles({
    name: 'checks.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.waitForFunction(() => document.querySelector('#source').value.includes('checks'));
  await button(page, 'Preview').click();
  await page.getByText(/may be incorrect/i).waitFor();
  assert.deepEqual(await list(page), []);
  assert.equal(await button(page, 'Apply 0 changes').isDisabled(), true);
  await page.getByRole('checkbox', { name: /Accept/ }).check();
  await button(page, 'Apply 1 change').click();
  await page.locator('main').getByText(id, { exact: true }).waitFor();
  assert.deepEqual(await list(page), [track]);
});

test('exports provide a portable backup, a blank template and copyable instructions without sending track data', async t => {
  const page = await manager(t, '#import');
  await page.getByRole('textbox', { name: 'Track list' }).fill('artist,title,youtubeId\nFixture,Sunrise,' + id);
  await button(page, 'Preview').click();
  await button(page, 'Apply 1 change').click();
  await button(page, 'Export').click();
  const output = page.getByLabel('Export JSON');
  const backup = JSON.parse(await output.inputValue());
  assert.deepEqual(backup.tracks, [{ ...track, rowId: '1' }]);
  const download = page.waitForEvent('download');
  await button(page, 'Download JSON').click();
  const file = await download;
  assert.match(file.suggestedFilename(), /library.*\.json$/);
  assert.deepEqual(JSON.parse(await require('node:fs/promises').readFile(await file.path(), 'utf8')), backup);
  await page.getByLabel('Export type').selectOption('template');
  assert.deepEqual(JSON.parse(await output.inputValue()).tracks, [{ ...track, youtubeId: null, rowId: '1' }]);
  await button(page, 'Copy JSON').click();
  await page.getByText('JSON copied.').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await output.inputValue());
  await button(page, 'Copy AI prompt').click();
  await page.getByText('Prompt copied.').waitFor();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(prompt, /youtubeId/);
  assert.match(prompt, /null/);
  assert.doesNotMatch(prompt, /Fixture|script|https:/i);
});

test('clipboard denial leaves backup intact and makes the AI prompt available for manual copy', async t => {
  const page = await manager(t, '#import');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.getByRole('textbox', { name: 'Track list' }).fill(JSON.stringify([track]));
  await button(page, 'Preview').click();
  await button(page, 'Apply 1 change').click();
  await button(page, 'Export').click();
  const output = page.getByLabel('Export JSON');
  const backup = await output.inputValue();
  await button(page, 'Copy AI prompt').click();
  await page.getByText(/copy unavailable/i).waitFor();
  assert.equal(await output.inputValue(), backup);
  assert.match(await page.getByLabel('Prompt for manual copy').inputValue(), /youtubeId/);
});

test('a stale undo preserves a newer edit and the rest of the imported batch at phone width', async t => {
  const page = await manager(t, '#import');
  await page.setViewportSize({ width: 360, height: 720 });
  const second = { ...track, title: 'Sunset', youtubeId: null };
  await page.getByRole('textbox', { name: 'Track list' }).fill(JSON.stringify([track, second]));
  await button(page, 'Preview').click();
  await button(page, 'Apply 2 changes').click();
  await button(page, 'Undo import').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const edited = { ...track, youtubeId: alternate };
  await page.evaluate(change => window.PlexLyricsPipLibraryStore.apply([change]), { before: track, after: edited });
  await button(page, 'Undo import').click();
  await page.getByRole('status').filter({ hasText: /has changed/i }).waitFor();
  assert.deepEqual(await list(page), [edited, second]);
});

test('an album exception requires an explicit choice and undo restores the general link', async t => {
  const page = await manager(t, '#import');
  const input = page.getByRole('textbox', { name: 'Track list' });
  await input.fill(JSON.stringify([track]));
  await button(page, 'Preview').click();
  await button(page, 'Apply 1 change').click();
  await button(page, 'Import').click();
  const specific = { ...track, album: 'Acoustic', youtubeId: null };
  await input.fill(JSON.stringify([specific]));
  await button(page, 'Preview').click();
  assert.equal(await button(page, 'Apply 0 changes').isDisabled(), true);
  await page.getByRole('checkbox', { name: 'Hide ' + id + ' on this album' }).check();
  await button(page, 'Apply 1 change').click();
  await page.locator('main').getByText('Acoustic', { exact: true }).waitFor();
  await button(page, 'Undo import').click();
  await page.locator('main').getByText('Acoustic', { exact: true }).waitFor({ state: 'detached' });
  assert.deepEqual(await list(page), [track]);
});
