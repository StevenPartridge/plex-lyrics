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
  const link = /href="([^"]+marketplace\.md)"/.exec(notice)?.[1];
  assert.ok(link, 'link to the maintained source in this checkout');
  assert.equal(path.resolve(path.dirname(archive), link), current);
  assert.doesNotMatch(html, /Use this as the base privacy-policy|Use this in the Chrome "review notes"/);
});

test('each store description discloses optional video sharing and local history on its own', () => {
  for (const store of ['Chrome Web Store', 'Firefox Add-ons']) {
    const copy = section(store);
    assert.ok(copy.includes(manifest.name), store);
    for (const disclosure of [/optional/i, /artist/i, /title/i, /TheAudioDB/, /Wikidata/, /YouTube/, /history/i]) {
      assert.match(copy, disclosure, store);
    }
    assert.doesNotMatch(copy, /no network calls|no data transmission|does not (?:send|transmit) data/i);
  }
});

test('the privacy policy covers each provider, retention, account sharing and deletion', () => {
  const policy = section('Privacy policy');
  for (const disclosure of [
    /TheAudioDB/, /Wikidata/, /MusicBrainz artist ID/, /YouTube API Services/,
    /https:\/\/www\.youtube\.com\/t\/terms/, /https:\/\/policies\.google\.com\/privacy/,
    /three .*ahead/, /500/, /30 days/, /IndexedDB/, /Plex accounts/,
    /Clear history/, /missing/i, /JSON/, /downloads/i,
  ]) assert.match(policy, disclosure);
  assert.doesNotMatch(policy, /stores only the last|does not (?:collect|send|transmit) (?:any )?data/i);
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
  const checks = section('Release checks');
  assert.match(checks, /theaudiodb\.com\/docs_terms_of_use\.php/);
  assert.match(checks, /paid subscription/);
  assert.match(checks, /youtube\/terms\/required-minimum-functionality/);
  assert.match(checks, /youtube\/terms\/developer-policies/);
  assert.match(checks, /Made for Kids/);
});

test('troubleshooting leads to a privacy-conscious report with the browser, player and Plex versions', () => {
  const guide = readFileSync(path.join(__dirname, '../docs/troubleshooting.md'), 'utf8');
  for (const symptom of [
    'https://app.plex.tv', 'self-hosted', 'Access your data', 'Document Picture-in-Picture',
    'No lyrics for this song', 'Auto controls', 'remote', 'Plex Web update',
    'Music videos', 'website content', 'Local history unavailable',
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
      'Document Picture-in-Picture', 'website content', 'TheAudioDB', 'Video matches']) {
      assert.ok(help.includes(text), text);
    }
  }
  assert.doesNotMatch(installed, /\]\((?!https:\/\/)/, 'no checkout-only links inside a ZIP');
});
