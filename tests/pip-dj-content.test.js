const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const content = require('../pip-dj-content.js');

const context = { current: { title: 'Current Song', artist: 'Current Artist' },
  previous: { title: 'Previous Song', artist: 'Previous Artist' } };

const presidents = content.songCatalogues.find((item) => item.id === 'pusa-1995');
const song = (title) => ({ title, artist: presidents.artists[0] });
const modestMouse = content.songCatalogues.find((item) => item.id === 'modest-mouse-good-news-2004');
const interludes = new Set(['Horn Intro', 'Dig Your Grave', 'Interlude (Milo)']);
const mouseSong = (title) => ({ title, artist: 'Modest Mouse' });

test('story bridges name outgoing and incoming music without repeating names in the story', () => {
  const context = { previous: mouseSong('Float On'), current: { title: 'Enter Sandman', artist: 'Metallica' } };
  assert.equal(content.composeTransition(context, 'A bedtime story with a heavy riff.'),
    'That was Modest Mouse. Next up, Metallica, with Enter Sandman. A bedtime story with a heavy riff.');
  assert.equal(content.composeTransition(context, 'Enter Sandman has a heavy riff.'),
    'That was Modest Mouse. Next, Metallica. Enter Sandman has a heavy riff.');
  assert.equal(content.composeTransition(context, 'Metallica play Enter Sandman.'),
    'That was Modest Mouse. Metallica play Enter Sandman.');
  assert.equal(content.composeTransition(context, 'Metallica take over.'),
    'That was Modest Mouse. Next up, Enter Sandman. Metallica take over.');
  context.previous = { title: 'One', artist: 'Metallica' };
  assert.equal(content.composeTransition(context, 'Enter Sandman has a heavy riff.'),
    'That was One. More from Metallica. Enter Sandman has a heavy riff.');
  assert.equal(content.composeTransition({ current: context.current }, 'Enter Sandman has a heavy riff.'),
    'Next, Metallica. Enter Sandman has a heavy riff.');
  assert.equal(content.composeTransition({}, 'Unchanged.'), 'Unchanged.');
  const presidents = { previous: song('Lump'), current: song('Kitty') };
  const bit = 'Kitty, by the Presidents, captures that special relationship.';
  assert.equal(content.composeTransition(presidents, bit), `That was Lump. ${bit}`);
});

test('transition warming and selection prefer full links without committing template history', () => {
  const deck = content.createDeck(() => 0);
  const untouched = content.createDeck(() => 0);
  assert.deepEqual(deck.preloadTransitions(context), untouched.preloadTransitions(context));
  const plan = deck.get(context, (text, entry) => entry.category === 'link');
  assert.match(plan.text, /Previous Song.*Previous Artist.*Current Song.*Current Artist/);
  assert.equal(plan.id, 'link-01');
  plan.commit();
  assert.notEqual(deck.preloadTransitions(context)[0], plan.text);
  assert.ok(deck.preloadTransitions({ current: context.current }).every((text) => !text.includes('Previous')));
  const same = { previous: { title: 'Previous', artist: 'Artist' }, current: { title: 'Current', artist: 'Artist' } };
  for (const text of deck.preloadTransitions(same, 12)) assert.equal(text.match(/Artist/g).length, 1);
});

test('album data has unique identities, unambiguous aliases and two or three bounded bits per song', () => {
  const ids = new Set();
  const matches = new Map();
  const normalize = (value) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  for (const catalogue of content.songCatalogues) {
    assert.match(catalogue.id, /^[a-z][a-z0-9-]+$/);
    assert.equal(ids.has(catalogue.id), false); ids.add(catalogue.id);
    assert.ok(catalogue.artists.length && catalogue.songs.length);
    assert.ok(Object.isFrozen(catalogue) && Object.isFrozen(catalogue.songs));
    for (const [index, entry] of catalogue.songs.entries()) {
      assert.ok(entry.texts.length >= 2 && entry.texts.length <= 3);
      assert.equal(new Set(entry.texts).size, entry.texts.length);
      for (const text of entry.texts) {
        assert.ok(text.trim() && text === text.trim() && text.length < 500);
        const short = catalogue.id === 'modest-mouse-good-news-2004' && interludes.has(entry.title);
        const words = text.split(/\s+/).length;
        assert.ok(words >= (short ? 8 : 15) && words <= (short ? 22 : 35));
      }
      for (const artist of catalogue.artists) for (const title of [entry.title, ...entry.aliases]) {
        assert.ok(normalize(artist) && normalize(title));
        const key = JSON.stringify([normalize(artist), normalize(title).replace(/['’]/g, '')]);
        const id = `${catalogue.id}-${index}`;
        assert.ok(!matches.has(key) || matches.get(key) === id, `Ambiguous curated match: ${artist}, ${title}`);
        matches.set(key, id);
      }
    }
  }
});

test('the bundled album matches all 39 researched scripts in original track order', () => {
  const document = fs.readFileSync(path.join(__dirname, '../docs/dj-catalogues/pusa-1995.md'), 'utf8');
  const sections = [...document.matchAll(/^## (\d{2})\. ([^\n]+)\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm)];
  assert.equal(sections.length, 13);
  assert.equal(presidents.songs.length, 13);
  assert.equal(new Set(presidents.songs.flatMap((item) => item.texts)).size, 39);
  sections.forEach((section, index) => {
    const entry = presidents.songs[index];
    assert.equal(entry.title, section[2]);
    assert.deepEqual(entry.texts, [...section[3].matchAll(/```text\n([^`]+)\n```/g)].map((match) => match[1]));
    assert.equal(entry.texts.length, 3);
    assert.ok(Object.isFrozen(entry.texts));
    for (const text of entry.texts) {
      assert.ok(text.length < 500);
      assert.ok(text.split(/\s+/).length >= 15 && text.split(/\s+/).length <= 35);
    }
  });
});

test('Good News covers the standard sixteen tracks with all 45 researched links and shorter interludes', () => {
  const expected = ['Horn Intro', 'The World at Large', 'Float On', 'Ocean Breathes Salty',
    'Dig Your Grave', 'Bury Me with It', 'Dance Hall', 'Bukowski', "This Devil's Workday", 'The View',
    'Satin in a Coffin', 'Interlude (Milo)', 'Blame It on the Tetons', 'Black Cadillacs', 'One Chance',
    'The Good Times Are Killing Me'];
  assert.deepEqual(modestMouse.songs.map((item) => item.title), expected);
  assert.equal(new Set(modestMouse.songs.flatMap((item) => item.texts)).size, 45);
  const document = fs.readFileSync(path.join(__dirname, '../docs/dj-catalogues/modest-mouse-good-news-2004.md'), 'utf8');
  const sections = [...document.matchAll(/^## (\d{2})\. ([^\n]+)\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm)];
  assert.equal(sections.length, 16);
  sections.forEach((section, index) => {
    const entry = modestMouse.songs[index];
    assert.equal(Number(section[1]), index + 1);
    assert.equal(entry.title, section[2]);
    assert.equal(entry.texts.length, interludes.has(entry.title) ? 2 : 3);
    assert.deepEqual(entry.texts, [...section[3].matchAll(/```text\n([^`]+)\n```/g)].map((match) => match[1]));
    for (const text of entry.texts) assert.doesNotMatch(text, /https?:|```|\[S\d+\]|\{[^}]+\}/);
  });
});

test('Good News matching keeps bonuses and explicit alternate editions outside the standard catalogue', () => {
  const deck = content.createSongDeck(() => 0);
  for (const entry of modestMouse.songs) assert.ok(deck.get(mouseSong(entry.title)));
  assert.equal(deck.get({ title: '  Ｆｌｏａｔ  Ｏｎ  ', artist: '  MODEST MOUSE ' }), deck.get(mouseSong('Float On')));
  assert.equal(deck.get(mouseSong('This Devil’s Workday')), deck.get(mouseSong("This Devil's Workday")));
  for (const title of ["I've Got It All (Most)", 'Float On (Dan the Automator Remix)', 'Bukowski (Live)',
    'Dance Hall (Demo)', 'Interlude', 'The View (Remix)']) assert.equal(deck.get(mouseSong(title)), null);
  assert.equal(deck.get({ title: 'The View', artist: 'Another Artist' }), null);
  assert.equal(deck.get({ title: 'Float On', artist: presidents.artists[0] }), null);
});

test('Good News rotations and four-song predictions cover every interlude and wrap without consuming bits', () => {
  const deck = content.createSongDeck(() => 0);
  for (let round = 0; round < 7; round++) {
    for (const [index, entry] of modestMouse.songs.entries()) {
      const current = mouseSong(entry.title);
      Object.defineProperty(current, 'upNext', { get() { throw new Error('No Plex queue reads'); } });
      const plan = deck.get(current);
      assert.equal(plan.text, entry.texts[round % entry.texts.length]);
      const predicted = [1, 2, 3, 4].map((offset) => deck.get(mouseSong(modestMouse.songs[(index + offset) % 16].title)).text);
      assert.deepEqual(deck.preloadTexts(current), [...predicted, plan.text]);
      assert.equal(deck.get(current), plan);
      plan.commit();
    }
  }
});

test('curated song matching accepts explicit aliases without treating other artists or editions as matches', () => {
  const deck = content.createSongDeck(() => 0);
  for (const artist of presidents.artists) {
    for (const entry of presidents.songs) {
      const expected = deck.get(song(entry.title));
      for (const title of [entry.title, ...entry.aliases]) assert.equal(deck.get({ title, artist }), expected);
    }
  }
  assert.equal(deck.get({ title: '  Ｐｅａｃｈｅｓ  ', artist: `  ${presidents.artists[0].toUpperCase()}  ` }).text,
    presidents.songs[5].texts[0]);
  assert.equal(deck.get(song('Feather Pluckin’')), deck.get(song('Feather Pluckn')));
  for (const title of ['Candy Cigarette', 'Peaches (Live)', 'Kitty (Demo)', 'Wake Up', '']) assert.equal(deck.get(song(title)), null);
  assert.equal(deck.get({ title: 'Peaches', artist: 'Another Artist' }), null);
  assert.equal(deck.get({ title: 'Peaches', artist: '' }), null);
  assert.equal(deck.get(null), null);
});

test('each song rotates independently through all three bits and avoids a repeat across refills', () => {
  const deck = content.createSongDeck(() => 0);
  const seen = new Map(presidents.songs.map((item) => [item.title, []]));
  for (let round = 0; round < 7; round++) {
    for (const entry of presidents.songs) {
      const plan = deck.get(song(entry.title));
      const history = seen.get(entry.title);
      assert.notEqual(plan.text, history.at(-1));
      history.push(plan.text);
      plan.commit(); plan.commit();
    }
  }
  for (const history of seen.values()) {
    assert.equal(new Set(history.slice(0, 3)).size, 3);
    assert.equal(new Set(history.slice(3, 6)).size, 3);
  }
});

test('preparing an authored sequence reserves clips without consuming rotation or reading a queue', () => {
  const deck = content.createSongDeck(() => 0);
  const current = song('Kitty');
  Object.defineProperty(current, 'upNext', { get() { throw new Error('No queue access'); } });
  const plan = deck.get(current);
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(deck.preloadTexts(current), [...presidents.songs.slice(1, 5).map((song) => song.texts[0]), plan.text]);
    assert.equal(deck.get(current), plan);
  }
  plan.commit();
  const next = deck.get(current);
  assert.notEqual(next.text, plan.text);
  plan.commit();
  assert.equal(deck.get(current), next, 'a stale start cannot consume the next bit');
  assert.equal(deck.preloadTexts(song('Naked and Famous'))[0], next.text, 'the authored album wraps to track one');
  assert.deepEqual(deck.preloadTexts(song('Unknown')), []);
  assert.deepEqual(deck.preloadTexts(null), []);
  assert.equal(content.createSongDeck(() => 0).get(current).text, plan.text, 'a fresh PiP owns a fresh rotation');
});

test('ready selection can bypass a cold reservation without consuming it or repeating a heard bit', () => {
  const deck = content.createSongDeck(() => 0);
  const current = song('Peaches');
  const reservation = deck.get(current);
  assert.equal(deck.has(current), true);
  assert.equal(deck.has(song('Unknown')), false);
  assert.equal(deck.get(current, () => false), null);
  assert.equal(deck.get(current), reservation);
  const ready = deck.get(current, (text) => text === presidents.songs[5].texts[1]);
  assert.equal(ready.text, presidents.songs[5].texts[1]);
  ready.commit();
  assert.equal(deck.get(current, (text) => text === ready.text), null, 'used clips wait for the cycle to finish');
  const stillUnheard = deck.get(current);
  assert.equal(stillUnheard.text, reservation.text);
  reservation.commit();
  assert.equal(deck.get(current), stillUnheard, 'the replaced reservation cannot consume a later plan');
  stillUnheard.commit();
  const last = deck.get(current); last.commit();
  assert.equal(deck.get(current, () => false), null);
  assert.equal(deck.get(current, (text) => text === last.text), null, 'a lone cached last bit cannot repeat across refill');
  assert.notEqual(deck.get(current).text, last.text, 'a cold refill preserves the last-played guard');
});

test('preloading uses only known metadata and never consumes the shuffled intro pool', () => {
  const deck = content.createDeck(() => 0);
  const untouched = content.createDeck(() => 0);
  const texts = content.preloadTexts(context.current);
  assert.equal(texts.length, 18);
  assert.ok(texts.every((text) => !/\{[^}]+\}/.test(text)));
  assert.ok(texts.some((text) => text.includes('Current Song')));
  assert.equal(content.preloadTexts(null).length, 6);
  assert.deepEqual(deck.next(context), untouched.next(context));
});

test('ready filtering sees rendered text and never consumes unavailable entries', () => {
  const deck = content.createDeck(() => 0);
  assert.equal(deck.next(context, () => false), null);
  const back = deck.next(context, (text) => text.includes('That was Previous Song, by Previous Artist. Stay with me.'));
  assert.equal(back.id, 'back-01');
  assert.equal(deck.next(context).id, 'incoming-01', 'unready entries retain their shuffle eligibility');
  const literal = content.preloadTexts({ title: '$& {previousArtist}', artist: '$` Singer' });
  assert.ok(literal.includes('That was $& {previousArtist}, by $` Singer. Stay with me.'));
});

test('generic reservations count only committed speech and retain unheard templates through cold subsets', () => {
  const deck = content.createDeck(() => 0);
  const acceptBack = (text) => text === content.preloadTexts(context.previous)[6];
  const reserved = deck.get(context, acceptBack);
  assert.equal(deck.get(context, acceptBack).id, reserved.id);
  assert.deepEqual(deck.preloadTexts(context.previous), content.preloadTexts(context.previous).slice(6, 8));
  assert.equal(deck.get(context, () => false), null);
  reserved.commit(); reserved.commit();
  // A lone ready repeat is allowed; it must not reset the other eleven templates' history.
  const repeat = deck.get(context, acceptBack); repeat.commit();
  const changed = { title: 'Different title', artist: 'Different artist' };
  assert.deepEqual(deck.preloadTexts(changed), content.preloadTexts(changed).slice(7, 9));
  const plan = deck.get({ previous: changed }, (text) => content.preloadTexts(changed).slice(6, 9).includes(text));
  assert.equal(plan.id, 'back-02', 'prefer an unheard ready template across context changes');
  plan.commit();
  reserved.commit();
  assert.equal(deck.get({ previous: changed }).id, 'back-03', 'stale and duplicate commits cannot advance history');
});

test('generic ready selection avoids the last template when any other eligible ready template exists', () => {
  const back = content.entries.filter((entry) => entry.category === 'back');
  const deck = content.createDeck(() => 0, back);
  // Make template one the least heard, then hear it last. Avoid it even if alternatives have higher counts.
  for (let round = 0; round < 2; round++) {
    for (const entry of back.slice(1)) deck.next(context, (text) => text === content.preloadTexts(context.previous)[6 + back.indexOf(entry)]);
  }
  const last = deck.get(context, (text) => text === content.preloadTexts(context.previous)[6]); last.commit();
  assert.notEqual(deck.get(context).id, last.id);
});

test('the authored catalogue contains short, uniquely identified links that render cleanly', () => {
  assert.ok(content.entries.length > 0);
  assert.equal(new Set(content.entries.map((entry) => entry.id)).size, content.entries.length);
  for (const entry of content.entries) {
    assert.ok(['incoming', 'back', 'link', 'continuity'].includes(entry.category));
    assert.equal(entry.lines, undefined);
    assert.ok(entry.text.split(/\s+/).length <= 30, entry.id);
    assert.doesNotMatch(content.createDeck(() => 0, [entry]).next(context).text, /[{}]|undefined/);
  }
});

test('song references appear only when the required metadata is known', () => {
  const incoming = { id: 'test-incoming', category: 'incoming', text: '{title} by {artist}' };
  const back = { id: 'test-back', category: 'back', text: '{previousTitle} by {previousArtist}' };
  const link = { id: 'test-link', category: 'link', text: '{previousTitle} by {previousArtist}, then {title} by {artist}' };
  assert.equal(content.createDeck(() => 0, [back]).next({ current: context.current }), null);
  assert.equal(content.createDeck(() => 0, [link]).next({ current: context.current }), null);
  assert.equal(content.createDeck(() => 0, [incoming]).next({}), null);
  assert.match(content.createDeck(() => 0, [incoming]).next(context).text, /Current Song.*Current Artist/);
  assert.match(content.createDeck(() => 0, [back]).next(context).text, /Previous Song.*Previous Artist/);
  const both = content.createDeck(() => 0, [link]).next(context).text;
  for (const value of Object.values(context).flatMap(Object.values)) assert.ok(both.includes(value));
  const noMetadata = content.createDeck(() => 0).next({});
  assert.equal(noMetadata.category, 'continuity');
  assert.doesNotMatch(noMetadata.text, /[{}]|undefined/);
});

test('same-artist handovers identify the artist once and keep both song titles', () => {
  const same = { current: { title: 'New Track', artist: 'The Band' },
    previous: { title: 'Old Track', artist: 'THE BAND' } };
  for (const entry of content.entries.filter((entry) => entry.category === 'link')) {
    const text = content.createDeck(() => 0, [entry]).next(same).text;
    assert.equal(text.toLowerCase().split('the band').length - 1, 1, entry.id);
    assert.ok(text.includes('Old Track') && text.includes('New Track'), entry.id);
  }
});

test('eligible links play through before repeating, including when prior-track context becomes available', () => {
  let seed = 271828;
  const deck = content.createDeck(() => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296));
  const seen = new Set();
  let previous = '';
  const initiallyEligible = content.entries.filter((entry) => ['incoming', 'continuity'].includes(entry.category)).length;
  for (let index = 0; index < initiallyEligible; index++) {
    const entry = deck.next({ current: context.current });
    assert.ok(['incoming', 'continuity'].includes(entry.category));
    assert.equal(seen.has(entry.id), false); seen.add(entry.id); previous = entry.id;
  }
  for (let index = initiallyEligible; index < content.entries.length; index++) {
    const entry = deck.next(context);
    assert.equal(seen.has(entry.id), false); seen.add(entry.id); previous = entry.id;
  }
  assert.equal(seen.size, content.entries.length);
  const next = deck.next(context);
  assert.notEqual(next.id, previous);
});

test('time checks use a three-minute local window and describe proximity truthfully', () => {
  const at = (minute, second = 0, millisecond = 0) => new Date(2026, 10, 10, 16, minute, second, millisecond);
  assert.equal(content.timeCheck(at(26, 59, 999)), null);
  assert.equal(content.timeCheck(at(33, 0, 1)), null);
  assert.equal(content.timeCheck(at(10)), null);
  const before = content.timeCheck(at(27));
  const exact = content.timeCheck(at(30));
  const after = content.timeCheck(at(33));
  assert.equal(before.boundary, at(30).getTime());
  assert.equal(after.boundary, exact.boundary);
  assert.match(before.lines[0], /^We're coming up to half past four/);
  assert.match(exact.lines[0], /^It's half past four/);
  assert.match(after.lines[0], /^Just after half past four/);
  assert.equal(content.timeCheck(new Date('invalid')), null);
});

test('time copy handles noon, midnight, and time-of-day personality', () => {
  const lines = (hour, minute = 0) => content.timeCheck(new Date(2026, 10, 10, hour, minute)).lines.join(' ');
  assert.match(lines(0), /twelve o'clock/);
  assert.match(lines(12), /twelve o'clock/);
  assert.ok(lines(7, 30).includes(`half past seven. ${content.timeEndings.morning[0]}`));
  assert.ok(lines(16, 30).includes(`half past four. ${content.timeEndings.evening[0]}`));
  for (const [part, hours] of Object.entries({ morning: [5, 7, 11], afternoon: [12, 15], evening: [16, 21], night: [0, 4, 22, 23] })) {
    for (const hour of hours) {
      const actual = content.timeCheck(new Date(2026, 10, 10, hour, 0)).lines;
      assert.equal(actual.length, content.timeEndings[part].length);
      content.timeEndings[part].forEach((ending, index) => assert.ok(actual[index].endsWith(` ${ending}`)));
    }
  }
  const midnight = content.timeCheck(new Date(2026, 10, 10, 23, 59));
  assert.equal(midnight.boundary, new Date(2026, 10, 11, 0, 0).getTime());
  assert.match(midnight.lines[0], /coming up to twelve o'clock/);
});

test('half-hour identities work with quarter-hour timezones and repeated daylight-saving hours', () => {
  const run = (zone, code) => {
    const result = spawnSync(process.execPath, ['-e', `const c=require('./pip-dj-content.js'); ${code}`], {
      cwd: path.resolve(__dirname, '..'), env: { ...process.env, TZ: zone }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const quarter = run('Asia/Kathmandu', `const d=new Date(2026,10,10,16,30); console.log(JSON.stringify(c.timeCheck(d)));`);
  assert.match(quarter.lines[0], /half past four/);
  const repeated = run('America/Los_Angeles', `const a=c.timeCheck(new Date('2026-11-01T01:30:00-07:00')); const b=c.timeCheck(new Date('2026-11-01T01:30:00-08:00')); console.log(JSON.stringify([a.boundary,b.boundary]));`);
  assert.equal(repeated[1] - repeated[0], 3600000);
});
