const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const manifest = require('../manifest.json');

function run(file, context) {
  vm.runInNewContext(fs.readFileSync(require.resolve('../' + file), 'utf8'), context);
}

test('Firefox declares no required transmission and grants video sharing only on a toolbar action', async () => {
  assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions,
    { required: ['none'], optional: ['websiteContent'] });
  let click, check, remove, receive;
  const requests = [];
  const grants = [];
  const plex = { url: 'https://app.plex.tv/desktop', id: 7 };
  const browser = {
    action: { onClicked: { addListener(fn) { click = fn; } } },
    permissions: {
      getAll: async () => ({ data_collection: grants }),
      async request(types) { requests.push(JSON.parse(JSON.stringify(types))); return false; },
      onRemoved: { addListener(fn) { remove = fn; } },
    },
    runtime: { onMessage: { addListener(fn) { check = fn; } } },
    tabs: {
      async query({ url }) { assert.equal(url, 'https://app.plex.tv/*'); return [plex]; },
      async sendMessage(id, message) { assert.equal(id, plex.id); receive(message); },
    },
  };
  run(manifest.background.scripts.find(file => file === 'firefox-background.js'), { browser });
  const host = new EventTarget();
  const scripts = manifest.content_scripts.filter(group => group.run_at === 'document_start');
  run(scripts.find(g => g.world === 'MAIN').js[0], { window: host, setTimeout, clearTimeout });
  assert.equal(await host.PlexLyricsPipVideoPermission(), false, 'a missing bridge fails closed');
  run(scripts.find(g => g.world === 'ISOLATED').js[0], {
    browser: { runtime: {
      sendMessage: message => check(message, { url: plex.url }),
      onMessage: { addListener(fn) { receive = fn; } },
    } },
    window: host, Event,
    exportFunction(fn, target, { defineAs }) { target[defineAs] = fn; },
  });
  assert.equal(await host.PlexLyricsPipVideoPermission(), false);
  click({ url: 'https://example.org/' });
  assert.deepEqual(requests, []);
  click(plex);
  assert.deepEqual(requests, [{ data_collection: ['websiteContent'] }]);
  assert.equal(await host.PlexLyricsPipVideoPermission(), false, 'a rejected request is not consent');
  grants.push('websiteContent');
  assert.equal(await host.PlexLyricsPipVideoPermission(), true);
  let revoked = 0;
  host.addEventListener('plex-lyrics-video-permission-removed', () => revoked++);
  await remove({ data_collection: [] });
  assert.equal(revoked, 0);
  grants.pop();
  await remove({ data_collection: ['websiteContent'] });
  assert.equal(revoked, 1);
  assert.equal(await host.PlexLyricsPipVideoPermission(), false);
});
