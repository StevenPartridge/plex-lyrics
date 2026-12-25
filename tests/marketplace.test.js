const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const manifest = require('../manifest.json');

const archive = path.join(__dirname, '../wiki/marketplace-release-prep.html');
const current = path.join(__dirname, '../docs/marketplace.md');

function section(title) {
  const sections = readFileSync(current, 'utf8').split(/^## /m);
  const result = sections.find(part => part.startsWith(title + '\n'));
  assert.ok(result, 'missing section ' + title);
  return result;
}

test('the old release packet directs readers to the current copy before any historical claims', () => {
  const html = readFileSync(archive, 'utf8');
  const notice = /<body>\s*<aside\b[^>]*>([\s\S]*?)<\/aside>/i.exec(html)?.[1];
  assert.ok(notice, 'show an archive warning before the old release packet');
  assert.match(notice, /historical|archived/i);
  assert.match(notice, /do not (?:use|reuse|submit)/i);
  assert.doesNotMatch(notice, /video searches|saved match history/i);
  const link = /href="([^"]+marketplace\.md)"/.exec(notice)?.[1];
  assert.ok(link, 'link to the maintained source in this checkout');
  assert.equal(path.resolve(path.dirname(archive), link), current);
  assert.doesNotMatch(html, /Use this as the base privacy-policy|Use this in the Chrome "review notes"/);
});

test('each store description explains optional embedded playback and the local library on its own', () => {
  for (const store of ['Chrome Web Store', 'Firefox Add-ons']) {
    const copy = section(store);
    assert.ok(copy.includes(manifest.name), store);
    for (const disclosure of [
      /optional/i, /local/i, /library/i, /off by default/i, /automatic/i,
      /remember.*choice/i, /browser profile/i,
      /YouTube.*only for the current song/i, /next song.*locally/i, /video ID/i,
      /Play saved videos/, /Add music video/, /Only this album/, /Save for later/,
      /Play now/, /Return to Plex/, /Open video library/, /Privacy & terms/,
    ]) {
      assert.match(copy, disclosure, store);
    }
    if (store === 'Firefox Add-ons') assert.match(copy, /toolbar button.*website content/i);
    else assert.doesNotMatch(copy, /Firefox|website content permission/i);
    assert.doesNotMatch(copy, /each PiP session|TheAudioDB|Wikidata|Skip songs without videos|Save match history|no network calls|no data transmission|does not (?:send|transmit) data/i);
  }
});

test('store summaries fit their fields and explain timed lyrics without relying on the long copy', () => {
  const summary = section('Firefox Add-ons').split('### Summary\n')[1].split('### Description')[0].trim();
  for (const [text, limit] of [[summary, 250], [manifest.description, 132]]) {
    assert.ok(text.length <= limit);
    assert.match(text, /Plex Web/);
    assert.match(text, /floating window/);
    assert.match(text, /timed line/);
    assert.match(text, /YouTube/);
  }
  const gallery = section('Promotional artwork');
  assert.equal(gallery.match(/^\| \d\d-\w+\.png \|/gm).length, 5);
  assert.match(gallery, /05-videos\.png .*YouTube/);
});

test('the policy separates local links and previous checks from data sent to embedded players', () => {
  assert.match(section('Privacy policy'), /\(\.\.\/PRIVACY\.md\)/);
  const policy = readFileSync(path.join(__dirname, '../PRIVACY.md'), 'utf8');
  for (const disclosure of [
    /video ID/i, /Plex Web origin/i, /IP address/, /YouTube API Services/,
    /https:\/\/www\.youtube\.com\/t\/terms/, /https:\/\/policies\.google\.com\/privacy/,
    /three .*ahead/, /500/, /30 days/, /IndexedDB/, /Plex accounts/,
    /Previous video checks/, /Export/, /Delete/, /JSON/, /downloads/i,
    /extension.*storage/i, /Remove track/, /browser profile/i,
    /off by default/i, /Play saved videos/, /choice.*IndexedDB/i,
    /closing PiP.*keeps/i, /turn off .*Play saved videos/i,
    /next song.*locally/i, /only for the current song/i, /before playback/i, /video start time/i,
    /www\.youtube\.com\/iframe_api/, /www\.youtube-nocookie\.com/,
    /website content permission/, /about:addons/, /github\.com\/StevenPartridge\/plex-lyrics\/issues/,
  ]) assert.match(policy, disclosure);
  assert.doesNotMatch(policy, /each PiP session starts|TheAudioDB|Wikidata|Save match history|stores only the last|does not (?:collect|send|transmit) (?:any )?data/i);
  assert.match(section('Support'), /https:\/\/github\.com\/StevenPartridge\/plex-lyrics\/issues/);
});

test('permissions, reviewer instructions and open provider checks accompany the listings', () => {
  const permissions = section('Permissions');
  for (const script of manifest.content_scripts) {
    for (const match of script.matches) assert.ok(permissions.includes(match), match);
  }
  assert.match(permissions, /optional.*websiteContent/);
  assert.match(permissions, /about:addons/);
  const review = section('Reviewer instructions');
  assert.match(review, /Lyrics PiP/);
  assert.match(review, /videos off/);
  assert.match(review, /Return to Plex/);
  assert.match(review, /no YouTube requests/i);
  const checks = section('Release checks');
  assert.doesNotMatch(checks, /theaudiodb|paid subscription/i);
  assert.match(checks, /Phase 7/);
  assert.match(checks, /youtube\/terms\/required-minimum-functionality/);
  assert.match(checks, /youtube\/terms\/developer-policies/);
  assert.match(checks, /youtube\/iframe_api_reference/);
  assert.match(checks, /opaque origin/i);
  assert.match(checks, /live stream/i);
  assert.match(checks, /Made for Kids/);
});

test('troubleshooting leads to a privacy-conscious report with the browser, player and Plex versions', () => {
  const guide = readFileSync(path.join(__dirname, '../docs/troubleshooting.md'), 'utf8');
  for (const symptom of [
    'https://app.plex.tv', 'self-hosted', 'Access your data', 'Document Picture-in-Picture',
    'No lyrics for this song', 'Controls → Auto', 'remote', 'Plex Web update',
    'Play saved videos', 'Privacy & terms',
    'Music videos', 'website content', 'Open video library', 'Only this album', 'Previous video checks',
  ]) assert.ok(guide.includes(symptom), symptom);

  const formLink = /https:\/\/github\.com\/StevenPartridge\/plex-lyrics\/issues\/new\?template=([\w-]+\.yml)/.exec(guide);
  assert.ok(formLink, 'link to the report template');
  const form = readFileSync(path.join(__dirname, '../.github/ISSUE_TEMPLATE', formLink[1]), 'utf8');
  for (const field of ['Browser', 'Extension version', 'Plex Web version', 'Playback type', 'Symptoms']) {
    assert.ok(form.includes('label: ' + field), field);
  }
  for (const copy of [guide, form]) {
    assert.match(copy, /public/i);
    for (const detail of ['tokens', 'network captures', 'listening history']) assert.ok(copy.includes(detail), detail);
  }
});

test('install help distinguishes marketplace and development builds and keeps package guidance self-contained', () => {
  const readme = readFileSync(path.join(__dirname, '../README.md'), 'utf8');
  assert.match(readme, /https:\/\/addons\.mozilla\.org\/en-US\/firefox\/addon\/plex-lyrics-pip\//);
  assert.match(readme, /images\/controller-preview\.svg/);
  assert.doesNotMatch(readme, /plex-lyrics-auto-clicker|chromewebstore\.google\.com/);
  assert.ok(readme.indexOf('## Get started') < readme.indexOf('## Development'));
  const installed = readFileSync(path.join(__dirname, '../docs/installed.md'), 'utf8');
  for (const help of [readme, installed]) {
    for (const text of ['Load unpacked', 'Load Temporary Add-on', 'https://app.plex.tv',
      'Document Picture-in-Picture', 'website content', 'Open video library', 'Export loaded tracks',
      'YouTube', 'Play saved videos', 'Privacy & terms', 'Add music video', 'Only this album',
      'Save for later', 'Play now', 'Return to Plex', 'Change video', 'Remove video', 'Previous video checks']) {
      assert.ok(help.includes(text), text);
    }
    assert.match(help, /next song.*locally/i);
    assert.match(help, /YouTube.*only for the current song/i);
    assert.match(help, /off by default/i);
    assert.match(help, /remember.*choice/i);
    assert.doesNotMatch(help, /off each session|for this PiP session/i);
    assert.doesNotMatch(help, /TheAudioDB|Wikidata|Skip songs without videos|Save match history|Video matches/);
  }
  assert.doesNotMatch(installed, /\]\((?!https:\/\/)/, 'no checkout-only links inside a ZIP');
});

test('the spreadsheet and JSON examples in the library guide import as the same two blank tracks', () => {
  const library = require('../video-library.js');
  const guide = readFileSync(path.join(__dirname, '../docs/video-library.md'), 'utf8');
  for (const format of ['csv', 'json']) {
    const sample = guide.split('```' + format + '\n')[1]?.split('```')[0];
    assert.ok(sample, format);
    const edits = library.changes(library.preview(sample, []));
    assert.deepEqual(edits.map(edit => edit.after), [
      { artist: 'The Example Band', title: 'First Light', album: 'Live Session', duration: 211, youtubeId: null },
      { artist: 'The Example Band', title: 'Long Way Home', youtubeId: null },
    ]);
  }
});
