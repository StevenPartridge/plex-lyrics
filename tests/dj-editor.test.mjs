import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import studio from '../tools/dj-editor/model.js';
import auditionModule from '../tools/dj-editor/audition.js';
import content from '../pip-dj-content.js';
import FakeClock from './helpers/fake-clock.js';
import { createEditorServer, readCatalogue, rewriteCatalogue, validateCatalogue } from '../scripts/dj-editor.mjs';

const source = fs.readFileSync(new URL('../pip-dj-content.js', import.meta.url), 'utf8');

// Explicitly disposable album; it is never written into the shipping catalogue.
const fixtureAlbum = () => ({ id: 'disposable-album', title: 'Authoring fixture', artists: ['Fixture Artist', 'Fixture Alias'],
  spokenArtist: 'Fixture Speaker', notes: 'Research stays here: https://example.test/source · $& "quotes"\nNot speech.', songs: [
    { title: 'Body', aliases: ['Body Alias'], spokenTitle: 'Bod ee', texts: [
      'Here is {title} by {artist}, while the body of this sentence stays literal and ordinary throughout.',
      'Another little introduction for {title}, with enough room for the band to settle comfortably into the music.',
    ] },
    { title: 'Pause', aliases: [], interlude: true, texts: [
      'A short pause before the next track carries us onward.', 'One small moment of breathing space between the longer songs.',
    ] },
  ] });

test('album CRUD and reordering round-trip losslessly without rewriting links, endings or runtime logic', () => {
  const draft = readCatalogue(source);
  assert.equal(rewriteCatalogue(source, draft), source, 'no-op saves are byte-identical');
  const original = structuredClone(draft.songCatalogues);
  draft.songCatalogues.push(fixtureAlbum());
  let updated = rewriteCatalogue(source, draft);
  assert.deepEqual(readCatalogue(updated), draft);
  assert.equal(rewriteCatalogue(updated, readCatalogue(updated)), updated);
  draft.songCatalogues.at(-1).songs.reverse();
  draft.songCatalogues.at(-1).title += ' edited';
  updated = rewriteCatalogue(updated, draft);
  assert.deepEqual(readCatalogue(updated), draft);
  const strip = (text) => text.replace(/^  const songCatalogues = \[[\s\S]*?^  (?:\}\]|\])\.map\(\(catalogue\) =>/m, 'ALBUMS');
  assert.equal(strip(updated), strip(source), 'only the album block changes');
  draft.songCatalogues.pop();
  updated = rewriteCatalogue(updated, draft);
  assert.deepEqual(readCatalogue(updated).songCatalogues, original);
  assert.equal(readCatalogue(updated).songCatalogues.flatMap((item) => item.songs.flatMap((song) => song.texts)).length, 84);
  const empty = rewriteCatalogue(updated, { ...draft, songCatalogues: [] });
  assert.deepEqual(readCatalogue(empty).songCatalogues, []);
  assert.equal(rewriteCatalogue(empty, readCatalogue(empty)), empty);
  assert.deepEqual(readCatalogue(rewriteCatalogue(empty, draft)), draft, 'albums can be added again after deleting all');
});

test('album validation rejects identity and alias collisions and validates actual rendered bits', () => {
  const invalid = (mutate, message) => {
    const draft = readCatalogue(source); draft.songCatalogues.push(fixtureAlbum()); mutate(draft.songCatalogues, draft.songCatalogues.at(-1));
    assert.throws(() => validateCatalogue(draft), message);
  };
  invalid((albums, album) => { album.id = albums[0].id; }, /unique/);
  invalid((albums, album) => { delete album.id; }, /unique/);
  invalid((albums, album) => { album.title = albums[0].title; album.artists[0] = albums[0].artists[0]; }, /identity/);
  invalid((albums, album) => { album.artists.push(albums[0].artists[0]); album.songs[0].aliases.push('ＫＩＴＴＹ'); }, /collision/);
  invalid((albums, album) => { album.songs[1].aliases.push('Bod’y'); }, /collision/);
  invalid((albums, album) => { album.songs[0].texts.pop(); }, /two or three/);
  invalid((albums, album) => { album.songs[0].texts.push(...album.songs[0].texts); }, /two or three/);
  invalid((albums, album) => { album.songs[0].texts[1] = album.songs[0].texts[0]; }, /distinct/);
  invalid((albums, album) => { album.songs[0].texts[0] = 'Too short.'; }, /15–35/);
  invalid((albums, album) => { album.songs[1].interlude = false; }, /15–35/);
  invalid((albums, album) => { album.songs[1].texts[0] = 'word '.repeat(23).trim(); }, /8–22/);
  invalid((albums, album) => { album.spokenArtist = 'word '.repeat(25).trim(); }, /15–35/);
  invalid((albums, album) => { album.songs[0].texts[0] = 'x'.repeat(500); }, /500/);
  invalid((albums, album) => { album.songs[0].texts[0] += ' {unknown}'; }, /only/);
  invalid((albums, album) => { album.songs[0].texts[0] += ' [laughs]'; }, /sources/);
  invalid((albums, album) => { album.songs[0].texts[0] += ' https://example.test'; }, /sources/);
  invalid((albums, album) => { album.extra = 'not silently dropped'; }, /Unknown/);
  invalid((albums, album) => { album.songs = []; }, /ordered tracks/);
  const draft = readCatalogue(source); draft.songCatalogues.push(fixtureAlbum());
  assert.deepEqual(validateCatalogue(draft), draft);
  assert.equal(validateCatalogue({ ...draft, songCatalogues: [] }).songCatalogues.length, 0, 'explicit album deletion is supported');
});

test('old link-only imports and drafts retain albums, and explicit exports preserve notes and order', () => {
  const baseline = readCatalogue(source);
  const legacy = { entries: baseline.entries.slice(1), timeEndings: baseline.timeEndings };
  const merged = studio.mergeDraft(legacy, baseline);
  assert.deepEqual(merged.songCatalogues, baseline.songCatalogues);
  assert.deepEqual(readCatalogue(rewriteCatalogue(source, legacy)).songCatalogues, baseline.songCatalogues);
  const full = { version: 2, ...baseline, songCatalogues: [fixtureAlbum()] };
  assert.deepEqual(studio.mergeDraft(JSON.parse(JSON.stringify(full)), baseline).songCatalogues, full.songCatalogues);
});

test('spoken forms affect only explicit placeholders and exact synthesis text, while canonical aliases remain keys', () => {
  const draft = readCatalogue(source); draft.songCatalogues.push(fixtureAlbum());
  const sandbox = {}; vm.runInNewContext(rewriteCatalogue(source, draft), sandbox);
  const production = sandbox.PlexLyricsPipDjContent;
  const album = draft.songCatalogues.at(-1), song = album.songs[0];
  const expected = content.renderSongText(album, song, song.texts[0]);
  assert.match(expected, /Bod ee by Fixture Speaker, while the body/);
  const deck = production.createSongDeck(() => 0);
  const metadata = { title: 'Body Alias', artist: 'Fixture Alias' }, original = { ...metadata };
  const candidates = [];
  assert.equal(deck.get(metadata, (text) => { candidates.push(text); return text === expected; }).text, expected);
  assert.ok(candidates.includes(expected));
  assert.equal(deck.get({ title: 'Bod ee', artist: 'Fixture Speaker' }), null);
  assert.equal(deck.get({ title: 'Body (Live)', artist: 'Fixture Artist' }), null);
  assert.ok(deck.preloadTexts(metadata).includes(expected));
  const generic = production.createDeck(() => 0, [{ id: 'fixture', category: 'incoming', text: '{title} by {artist}, body remains body.' }]);
  assert.equal(generic.next({ current: metadata }).text, 'Bod ee by Fixture Speaker, body remains body.');
  assert.ok(production.preloadTexts(metadata).some((text) => text.includes('Bod ee') && text.includes('Fixture Speaker')));
  assert.equal(content.createDeck(() => 0, [{ id: 'draft', category: 'incoming', text: '{title}, by {artist}.' }], draft.songCatalogues)
    .next({ current: metadata }).text, 'Bod ee, by Fixture Speaker.');
  assert.deepEqual(metadata, original);
  assert.doesNotMatch(expected, /example.test|Research/);
});

function auditionHarness() {
  const clock = new FakeClock(), spoken = [], states = [];
  const synth = { speaking: false, pending: false, paused: false, cancels: 0,
    speak(value) { spoken.push(value); }, cancel() { this.cancels++; } };
  const player = auditionModule.create(synth, { Utterance: class { constructor(text) { this.text = text; } },
    setTimer: clock.setTimeout.bind(clock), clearTimer: clock.clearTimeout.bind(clock), onChange: (state) => states.push(state) });
  return { player, synth, spoken, states, clock, voice: { name: 'Local', lang: 'en-US', localService: true } };
}

test('sequential auditions show each track/variant, snapshot text, and ignore duplicate or stopped callbacks', () => {
  const h = auditionHarness();
  const items = [{ text: 'First exact text.', label: 'Album / Track 1 / Variant 1' }, { text: 'Second exact text.', label: 'Album / Track 2 / Variant 1' }];
  h.player.start(items, h.voice); items[1].text = 'Mutated draft';
  assert.equal(h.spoken[0].text, 'First exact text.');
  assert.equal(h.states.at(-1).item.label, items[0].label);
  const stale = { start: h.spoken[0].onstart, end: h.spoken[0].onend, error: h.spoken[0].onerror };
  stale.start(); stale.end(); stale.end(); h.clock.tick(0);
  assert.equal(h.spoken.length, 2); assert.equal(h.spoken[1].text, 'Second exact text.');
  assert.equal(h.states.at(-1).index, 1);
  stale.start(); stale.error(); assert.equal(h.states.at(-1).active, true);
  const stopped = h.spoken[1].onend; h.player.stop(); stopped(); h.clock.tick(60000);
  assert.equal(h.spoken.length, 2); assert.equal(h.states.at(-1).active, false); assert.equal(h.clock.timers.size, 0);
  h.player.start(items, h.voice); const previous = h.spoken.at(-1).onend; h.player.start(items, h.voice); previous(); h.clock.tick(0);
  assert.equal(h.spoken.length, 4, 'old run cannot advance replacement');
  h.spoken.at(-1).onend(); h.clock.tick(0); h.spoken.at(-1).onend();
  assert.equal(h.states.at(-1).message, 'Audition complete.'); assert.equal(h.clock.timers.size, 0);
});

test('audition stop cancels pending between-track work, start deadlines, speech errors and remote voices', () => {
  for (const action of ['between', 'startup', 'watchdog', 'error', 'throw']) {
    const h = auditionHarness();
    if (action === 'throw') h.synth.speak = () => { throw new Error('unavailable'); };
    h.player.start([{ text: 'One' }, { text: 'Two' }], h.voice);
    if (action === 'between') { h.spoken[0].onend(); h.player.stop(); }
    if (action === 'startup') h.clock.tick(5000);
    if (action === 'watchdog') { h.spoken[0].onstart(); h.clock.tick(45000); }
    if (action === 'error') h.spoken[0].onerror();
    h.clock.tick(60000); assert.equal(h.states.at(-1).active, false, action); assert.equal(h.clock.timers.size, 0);
  }
  const h = auditionHarness(); assert.equal(h.player.start([{ text: 'Text' }], { ...h.voice, localService: false }), false);
  h.synth.pending = true; assert.equal(h.player.start([{ text: 'Text' }], h.voice), false);
  assert.equal(h.spoken.length, 0); assert.equal(h.synth.cancels, 0, 'do not cancel unrelated speech');
});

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
  const latest = await fetch(`${origin}/api/catalogue`).then((response) => response.json());
  latest.songCatalogues.push(fixtureAlbum());
  const races = await Promise.all([put(latest), put(latest)]);
  assert.deepEqual(races.map((response) => response.status).sort(), [200, 409]);
  const current = await fetch(`${origin}/api/catalogue`).then((response) => response.json());
  const beforeInvalid = fs.readFileSync(file, 'utf8');
  current.songCatalogues.at(-1).songs[0].texts = ['invalid'];
  assert.equal((await put(current)).status, 400);
  assert.equal(fs.readFileSync(file, 'utf8'), beforeInvalid);
  assert.deepEqual(fs.readdirSync(temporary), ['content.js'], 'atomic saves leave no temporary files');
  const page = await fetch(origin); assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await fetch(`${origin}/.git/config`)).status, 404);
});

async function studioHarness(initialDraft, saveSucceeds = false) {
  class Element {
    constructor(tag = 'div') { this.tag = tag; this.children = []; this.value = ''; this.textContent = ''; this.attributes = {}; this.classList = { add() {}, toggle() {} }; }
    get options() { return this.children; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(type, fn) { this[`on${type}`] = fn; }
    focus() {}
    click() { return this.onclick?.(); }
    showModal() { this.open = true; }
    close() { this.open = false; }
    cloneNode() { return Object.assign(new Element(this.tag), { value: this.value, textContent: this.textContent }); }
  }
  const html = fs.readFileSync(new URL('../tools/dj-editor/index.html', import.meta.url), 'utf8');
  const nodes = new Map([...html.matchAll(/<(\w+)[^>]*\bid="([^"]+)"[^>]*>/g)].map((match) => {
    const node = new Element(match[1]); node.value = match[0].match(/\bvalue="([^"]*)"/)?.[1] || ''; return [match[2], node];
  }));
  const $ = (id) => nodes.get(id);
  $('scenario').value = 'different'; $('audition-mode').value = 'all';
  const key = 'plex-lyrics-dj-studio-draft-v1', storage = new Map();
  if (initialDraft) storage.set(key, JSON.stringify(initialDraft));
  const spoken = [], writes = [], blobs = [], clock = new FakeClock();
  const voiceEvents = {};
  const synth = { speaking: false, pending: false, paused: false,
    voices: [{ name: 'Local', voiceURI: 'local', lang: 'en-US', localService: true }], getVoices() { return this.voices; },
    speak: (utterance) => spoken.push(utterance), cancel() {}, addEventListener(type, fn) { voiceEvents[type] = fn; } };
  const documentEvents = {};
  const sandbox = { document: { getElementById: $, createElement: (tag) => new Element(tag), addEventListener: (type, fn) => { documentEvents[type] = fn; } },
    PlexLyricsPipDjContent: content, DjStudioModel: studio, speechSynthesis: synth,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    localStorage: { getItem: (id) => storage.get(id), setItem: (id, value) => storage.set(id, value), removeItem: (id) => storage.delete(id) },
    setTimeout: clock.setTimeout.bind(clock), clearTimeout: clock.clearTimeout.bind(clock),
    Blob, URL: { createObjectURL: (blob) => { blobs.push(blob); return 'blob:fixture'; }, revokeObjectURL() {} },
    confirm: () => true, addEventListener() {}, fetch: async (url, options) => {
      if (options) {
        writes.push(JSON.parse(options.body));
        return saveSucceeds ? { ok: true, json: async () => ({ ...writes.at(-1), revision: 'saved' }) }
          : { ok: false, json: async () => ({ error: 'The catalogue changed on disk.' }) };
      }
      return { ok: true, json: async () => ({ ...readCatalogue(source), revision: 'current', token: 'fixture-token' }) };
    } };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const file of ['audition.js', 'editor.js']) vm.runInContext(fs.readFileSync(new URL(`../tools/dj-editor/${file}`, import.meta.url), 'utf8'), sandbox);
  await new Promise(setImmediate);
  assert.equal($('save-state').textContent, initialDraft ? 'Unsaved draft' : 'Catalogue saved');
  const input = (id, value) => { $(id).value = value; $(id).oninput(); };
  return { $, input, storage, spoken, writes, blobs, clock, synth, voiceEvents, document: sandbox.document, documentEvents,
    draft: () => storage.has(key) ? JSON.parse(storage.get(key)).data : readCatalogue(source) };
}

test('Studio UI auditions without drafts, supports album/track CRUD, ordering, export/import and undo', async () => {
  const h = await studioHarness(), { $, input } = h;
  $('albums-mode').click(); $('audition-album').click();
  assert.equal(h.spoken[0].text, content.songCatalogues[0].songs[0].texts[0]);
  assert.match($('album-speech-status').textContent, /Kitty · variant 1 · 1\/39/);
  h.spoken[0].onend(); h.clock.tick(0);
  assert.match($('album-speech-status').textContent, /variant 2 · 2\/39/);
  $('stop-album').click(); assert.equal(h.storage.size, 0); assert.equal(h.writes.length, 0);
  $('audition-mode').value = 'first'; $('audition-album').click(); h.spoken.at(-1).onend(); h.clock.tick(0);
  assert.match($('album-speech-status').textContent, /Feather Pluckn · variant 1 · 2\/13/); $('stop-album').click();
  $('audition-album').click(); const hiddenEnd = h.spoken.at(-1).onend;
  h.document.hidden = true; h.documentEvents.visibilitychange(); hiddenEnd(); h.clock.tick(0);
  assert.equal($('stop-album').disabled, true); assert.equal(h.storage.size, 0);
  $('add-album').click(); assert.equal(h.draft().songCatalogues.length, 3);
  const fixture = fixtureAlbum();
  input('album-title', fixture.title); input('album-artist', fixture.artists[0]);
  input('artist-aliases', fixture.artists.slice(1).join('\n')); input('album-notes', fixture.notes);
  input('spoken-artist', fixture.spokenArtist); input('track-title', fixture.songs[0].title); input('spoken-title', fixture.songs[0].spokenTitle);
  const editBits = (texts) => $('album-bits').children.filter((element) => element.tag === 'label').forEach((label, index) => {
    const textarea = label.children[0]; textarea.value = texts[index]; textarea.oninput();
  });
  editBits(fixture.songs[0].texts);
  assert.equal($('album-validation').textContent, '');
  assert.match($('album-bits').children[1].textContent, /Bod ee by Fixture Speaker, while the body/);
  $('add-track').click(); input('track-title', 'Pause'); $('interlude').checked = true; $('interlude').onchange(); editBits(fixture.songs[1].texts);
  $('track-up').click(); assert.equal(h.draft().songCatalogues.at(-1).songs[0].title, 'Pause');
  $('undo').click(); assert.equal(h.draft().songCatalogues.at(-1).songs[0].title, 'Body');
  $('delete-track').click(); assert.equal(h.draft().songCatalogues.at(-1).songs.length, 1);
  $('undo').click(); assert.equal(h.draft().songCatalogues.at(-1).songs.length, 2);
  $('export').click(); const exported = JSON.parse(await h.blobs.at(-1).text());
  assert.equal(exported.version, 2); assert.equal(exported.songCatalogues.at(-1).notes, fixture.notes);
  const legacy = structuredClone({ entries: exported.entries, timeEndings: exported.timeEndings });
  legacy.entries[0].text = 'Legacy imported {title}, from {artist}.';
  $('import-file').files = [{ size: 1000, text: async () => JSON.stringify(legacy) }]; await $('import-file').onchange(); $('confirm-import').click();
  assert.equal(h.draft().songCatalogues.length, 3); assert.equal(h.draft().entries[0].text, legacy.entries[0].text);
  $('undo').click(); assert.equal(h.draft().entries[0].text, exported.entries[0].text);
  const before = h.draft(); await $('save').click();
  assert.equal(h.writes.length, 1); assert.deepEqual(h.draft(), before); assert.match($('notice-text').textContent, /changed on disk/);
  $('delete-album').click(); assert.equal(h.draft().songCatalogues.length, 2);
  $('undo').click(); assert.deepEqual(h.draft(), before);
});

test('Studio reconciles voices that arrive after an initially empty list in both workspaces', async () => {
  const h = await studioHarness(), local = h.synth.voices;
  h.synth.voices = []; h.voiceEvents.voiceschanged();
  assert.match(h.$('speech-status').textContent, /no local voices/);
  h.synth.voices = local; h.voiceEvents.voiceschanged();
  assert.equal(h.$('album-voice').value, '0'); assert.equal(h.$('voice').value, '0');
  assert.equal(h.$('speech-status').textContent, '');
  h.$('albums-mode').click(); h.$('audition-album').click();
  assert.equal(h.spoken.at(-1).voice.voiceURI, 'local'); h.$('stop-album').click();
  assert.equal(h.storage.size, 0);
});

test('successful Studio saves explain how ZIP and source-loaded installs pick up checkout edits', async () => {
  const h = await studioHarness(undefined, true);
  h.input('text', 'Saved {title}, from {artist}.'); await h.$('save').click();
  assert.equal(h.$('save-state').textContent, 'Catalogue saved'); assert.equal(h.storage.size, 0);
  assert.match(h.$('notice-text').textContent, /ZIP install: rebuild and load the updated package, then reload Plex/);
  assert.match(h.$('notice-text').textContent, /Source-loaded install: reload the extension and Plex/);
});

test('Studio restores legacy stale drafts without losing albums or weakening revision conflict protection', async () => {
  const baseline = readCatalogue(source);
  const h = await studioHarness({ revision: 'stale', data: { entries: baseline.entries.slice(1), timeEndings: baseline.timeEndings } });
  assert.equal(h.draft().songCatalogues.length, 2); assert.match(h.$('notice-text').textContent, /older draft/);
  await h.$('save').click(); assert.equal(h.writes[0].revision, 'stale');
  assert.equal(h.draft().entries.length, baseline.entries.length - 1);
});
