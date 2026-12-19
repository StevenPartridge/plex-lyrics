const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

test('marketplace records identify the exact browser package and source of each submission', () => {
  const ledger = fs.readFileSync(path.join(__dirname, '../docs/submissions.md'), 'utf8');
  const rows = ledger.split('\n').filter(line => line.startsWith('|'));
  assert.equal(rows[0], '| Submitted (UTC) | Browser | Version | Source commit | ZIP SHA-256 | Status |');
  for (const row of rows.slice(2)) {
    const [, date, browser, version, commit, sha256, status] = row.split('|').map(cell => cell.trim());
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(browser, /^(Chrome|Firefox)$/);
    assert.match(version, /^\d+(?:\.\d+){0,3}$/);
    assert.match(commit, /^[a-f0-9]{40}$/);
    assert.match(sha256, /^[a-f0-9]{64}$/);
    assert.match(status, /^(Submitted|Published|Rejected|Withdrawn)$/);
  }
});

async function fixture(t, version = '2.15', nextVersion = '2.16') {
  const { release } = await import('../scripts/release.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plex-lyrics-release-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const manifestPath = path.join(root, 'manifest.json');
  const original = `${JSON.stringify({ manifest_version: 3, version, description: 'Keep user edits' }, null, 2)}\n`;
  fs.writeFileSync(manifestPath, original);
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), `# Changelog\n\n## ${nextVersion} · 2026-09-19\n\n- Changes.\n`);
  return { release, root, manifestPath, original };
}

test('release bumps once before verification and rejects reuse after success', async (t) => {
  const f = await fixture(t);
  let verified = 0;
  const options = { root: f.root, verify(root) {
    assert.equal(root, f.root);
    assert.equal(JSON.parse(fs.readFileSync(f.manifestPath)).version, '2.16');
    verified += 1;
  } };
  assert.deepEqual(f.release('2.16', options), { previousVersion: '2.15', version: '2.16' });
  assert.equal(fs.readFileSync(f.manifestPath, 'utf8'), f.original.replace('2.15', '2.16'));
  assert.throws(() => f.release('2.16', options), /must be higher/);
  assert.equal(verified, 1);
});

test('release rejects missing, invalid, equal, and older versions before changing files', async (t) => {
  const f = await fixture(t);
  for (const version of [undefined, '2.16-beta', '02.16', '2.65536', '2.1.1.1.1', '2.15', '2.15.0', '2.9']) {
    assert.throws(() => f.release(version, { root: f.root, verify() { assert.fail('must not verify'); } }));
    assert.equal(fs.readFileSync(f.manifestPath, 'utf8'), f.original);
  }
});

test('release compares numeric components and requires matching release notes', async (t) => {
  const f = await fixture(t, '2.9', '2.10');
  assert.throws(() => f.release('2.11', { root: f.root }), /release notes/);
  assert.equal(fs.readFileSync(f.manifestPath, 'utf8'), f.original);
  f.release('2.10', { root: f.root, verify() {} });
  assert.equal(JSON.parse(fs.readFileSync(f.manifestPath)).version, '2.10');
});

test('failed verification restores the version so the same release can be retried', async (t) => {
  const f = await fixture(t);
  assert.throws(() => f.release('2.16', { root: f.root, verify() { throw new Error('failed check'); } }), /failed check/);
  assert.equal(fs.readFileSync(f.manifestPath, 'utf8'), f.original);
  f.release('2.16', { root: f.root, verify() {} });
  assert.equal(JSON.parse(fs.readFileSync(f.manifestPath)).version, '2.16');
});

test('failure recovery preserves edits made during verification', async (t) => {
  const f = await fixture(t);
  assert.throws(() => f.release('2.16', { root: f.root, verify() {
    fs.writeFileSync(f.manifestPath, '{"version":"2.16","description":"Concurrent edit"}\n');
    throw new Error('failed check');
  } }), /failed check/);
  assert.equal(JSON.parse(fs.readFileSync(f.manifestPath)).description, 'Concurrent edit');
});
