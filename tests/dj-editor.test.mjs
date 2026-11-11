import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createEditorServer, readCatalogue, rewriteCatalogue, validateCatalogue } from '../scripts/dj-editor.mjs';

const source = fs.readFileSync(new URL('../pip-dj-content.js', import.meta.url), 'utf8');

test('authoring adds, edits, and deletes text while preserving all runtime logic', () => {
  const draft = readCatalogue(source);
  draft.entries[0].text = 'An authored line with $& and a "quote". {title}, by {artist}.';
  draft.entries.splice(1, 1);
  draft.entries.push({ id: 'editor-sample', category: 'continuity', text: 'Stay a little longer.' });
  draft.timeEndings.morning.push('One more song with your coffee.');
  draft.timeEndings.night.splice(0, 1);
  const updated = rewriteCatalogue(source, draft);
  assert.deepEqual(readCatalogue(updated), draft);
  const stripData = (text) => text.replace(/^  const entries = \[[\s\S]*?^  \]\.map\(Object\.freeze\);/m, 'ENTRIES')
    .replace(/^  const timeEndings = Object\.freeze\(\{[\s\S]*?^  \}\);/m, 'ENDINGS');
  assert.equal(stripData(updated), stripData(source));
});

test('invalid templates, duplicate IDs, and empty fallback pools cannot be saved', () => {
  const invalid = (mutate, message) => { const draft = readCatalogue(source); mutate(draft); assert.throws(() => validateCatalogue(draft), message); };
  invalid((draft) => { draft.entries[0].text = '{unknown}'; }, /placeholders/);
  invalid((draft) => { draft.entries[0].text = '{title'; }, /placeholders/);
  invalid((draft) => { draft.entries[0].id = draft.entries[1].id; }, /unique ID/);
  invalid((draft) => { draft.timeEndings.morning = []; }, /morning endings/);
  invalid((draft) => { draft.entries = draft.entries.filter((entry) => entry.category !== 'continuity'); }, /general link/);
  invalid((draft) => { draft.entries.find((entry) => entry.category === 'link').sameArtistText = '{previousTitle} to {title}, by {artist} and {artist}.'; }, /mention.*once/);
  invalid((draft) => { draft.entries[0].text = 'word '.repeat(31); }, /1–30 words/);
  assert.throws(() => rewriteCatalogue('changed format', readCatalogue(source)), /structure changed/);
});

test('HTTP saves round-trip safely and reject conflicting or cross-origin writes', async (t) => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'plex-dj-editor-'));
  const file = path.join(temporary, 'content.js'); fs.writeFileSync(file, source);
  const server = createEditorServer({ file });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); fs.rmSync(temporary, { recursive: true, force: true }); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const loaded = await fetch(`${origin}/api/catalogue`).then((response) => response.json());
  const put = (data, headers = {}) => fetch(`${origin}/api/catalogue`, { method: 'PUT', headers: {
    'Content-Type': 'application/json', Origin: origin, 'X-DJ-Editor': loaded.token, ...headers,
  }, body: JSON.stringify(data) });
  const draft = { ...loaded, entries: loaded.entries.map((entry) => ({ ...entry })) };
  draft.entries[0].text = 'Here is {title}, by {artist}. 音乐 · 🌙 Stay a little longer.';
  assert.equal((await put(draft, { Origin: 'https://app.plex.tv' })).status, 403);
  assert.equal((await put(draft, { 'X-DJ-Editor': '' })).status, 403);
  const wrongHost = await new Promise((resolve, reject) => {
    http.get(`${origin}/api/catalogue`, { headers: { Host: 'unexpected.example' } }, (response) => {
      response.resume(); resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(wrongHost, 403);
  assert.equal(fs.readFileSync(file, 'utf8'), source);
  const saved = await put(draft); assert.equal(saved.status, 200);
  assert.equal((await saved.json()).entries[0].text, draft.entries[0].text);
  assert.deepEqual(readCatalogue(fs.readFileSync(file, 'utf8')).entries, draft.entries);
  const externalChange = `${fs.readFileSync(file, 'utf8')}\n// Concurrent source edit\n`;
  fs.writeFileSync(file, externalChange);
  assert.equal((await put(draft)).status, 409);
  assert.equal(fs.readFileSync(file, 'utf8'), externalChange);
  const page = await fetch(origin); assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await fetch(`${origin}/.git/config`)).status, 404);
});
