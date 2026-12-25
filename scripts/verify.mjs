import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runtimeScripts, libraryFiles, libraryScripts, firefoxScripts } from './runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sharedFiles = [
  'LICENSE',
  'README.md',
  'icons/icon-128.png',
  'icons/icon-16.png',
  'icons/icon-48.png',
  ...runtimeScripts,
  ...libraryFiles,
  'manifest.json',
].sort();

function run(command, args, options = {}) {
  console.log(`> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...options.env },
    stdio: options.capture ? 'pipe' : 'inherit',
  });
  if (options.capture && result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.status !== 0) {
    if (options.capture) {
      process.stderr.write(result.stderr || '');
    }
    throw new Error(`${command} failed with status ${result.status}`);
  }
  return result.stdout || '';
}

function walkFiles(directory, prefix = '') {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(prefix, entry.name);
    return entry.isDirectory()
      ? walkFiles(path.join(directory, entry.name), relative)
      : [relative];
  });
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function assertManifest(browser, manifest, sourceVersion) {
  assert.equal(manifest.version, sourceVersion);
  assert.equal(manifest.content_scripts.length, browser === 'chrome' ? 2 : 4);
  assert.deepEqual(manifest.options_ui, { page: 'library.html', open_in_tab: true });
  assert.deepEqual(manifest.content_scripts.at(-1), {
    matches: ['https://app.plex.tv/*'], js: ['video-library.js', 'library-bridge.js'], run_at: 'document_start', world: 'ISOLATED',
  });
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.equal(manifest.content_security_policy, undefined);
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://app.plex.tv/*']);
  assert.deepEqual(manifest.content_scripts[0].js, runtimeScripts);
  assert.equal(manifest.content_scripts[0].world, 'MAIN');
  assert.equal(manifest.permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);

  if (browser === 'chrome') {
    assert.deepEqual(manifest.background, { service_worker: 'library-background.js' });
    assert.equal(manifest.minimum_chrome_version, '116');
    assert.equal(manifest.browser_specific_settings, undefined);
  } else {
    assert.deepEqual(manifest.background, { scripts: ['video-library.js', 'library-store.js', 'library-background.js', 'firefox-background.js'] });
    assert.deepEqual(manifest.content_scripts.slice(1, -1), [
      { matches: ['https://app.plex.tv/*'], js: ['firefox-permission.js'], run_at: 'document_start', world: 'MAIN' },
      { matches: ['https://app.plex.tv/*'], js: ['firefox-bridge.js'], run_at: 'document_start', world: 'ISOLATED' },
    ]);
    assert.equal(manifest.minimum_chrome_version, undefined);
    assert.deepEqual(manifest.browser_specific_settings, {
      gecko: {
        id: '{bb57550a-75f8-4fed-8d36-568f2c74d4d9}',
        strict_min_version: '151.0',
        data_collection_permissions: { required: ['none'], optional: ['websiteContent'] },
      },
    });
  }
}

function assertPackage(browser, buildRoot, zipPath, sourceVersion) {
  const extra = browser === 'firefox' ? firefoxScripts : [];
  const intendedFiles = [...sharedFiles, ...extra].sort();
  const sourceDir = path.join(buildRoot, browser);
  assert.deepEqual(walkFiles(sourceDir).sort(), intendedFiles);
  for (const file of intendedFiles) {
    assert.equal(fs.statSync(path.join(sourceDir, file)).mode & 0o777, 0o644, `${file} staging permissions`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(sourceDir, 'manifest.json'), 'utf8'));
  assertManifest(browser, manifest, sourceVersion);

  const archiveFiles = run('unzip', ['-Z1', zipPath], { capture: true })
    .trim()
    .split('\n')
    .filter((entry) => entry && !entry.endsWith('/'))
    .sort();
  assert.deepEqual(archiveFiles, intendedFiles);
  for (const file of intendedFiles) {
    const input = file === 'README.md' ? 'docs/installed.md' : file;
    const base = browser === 'chrome' && file === 'manifest.json' ? sourceDir : root;
    const archived = execFileSync('unzip', ['-p', zipPath, file]);
    assert.ok(archived.equals(fs.readFileSync(path.join(base, input))), `${browser} ZIP changed ${file}`);
  }
  run('unzip', ['-t', zipPath]);

  const scripts = [...runtimeScripts, ...libraryScripts, ...extra];
  const packagedRuntime = scripts
    .map((file) => fs.readFileSync(path.join(sourceDir, file), 'utf8'))
    .join('\n');
  assert.doesNotMatch(packagedRuntime, /\bdebugger\b/);
  assert.doesNotMatch(packagedRuntime, /console\.(?:debug|info|log|warn|error)\s*\(/);
  assert.doesNotMatch(packagedRuntime, /__plexLyricsPipTestHooks/);
  assert.doesNotMatch(packagedRuntime, /\bsendBeacon\s*\(|\b(?:WebSocket|XMLHttpRequest)\b/);
  assert.doesNotMatch(packagedRuntime, /\bfetch\s*\(|theaudiodb|wikidata|\/oembed/i);
}

run('npm', ['run', 'lint']);
run('npm', ['test']);
run('npm', ['run', 'harness']);
run('npm', ['run', 'test:browser']);

function buildWithMask(mask, env = {}) {
  const output = run('bash', ['-c', 'umask "$1" && exec bash scripts/package-extension.sh all', 'verify', mask], {
    capture: true,
    env,
  });
  const zips = output.split('\n').filter((line) => line.endsWith('.zip'));
  assert.equal(zips.length, 2, 'packaging should produce exactly two browser archives');
  return zips;
}

const zipPaths = buildWithMask('022');
const buildRoot = path.dirname(zipPaths[0]);
const sourceVersion = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).version;

for (const browser of ['chrome', 'firefox']) {
  const zipPath = zipPaths.find((file) => file.endsWith(`-${browser}.zip`));
  assert.ok(zipPath, `missing ${browser} archive`);
  assertPackage(browser, buildRoot, zipPath, sourceVersion);
}

const webExtConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'plex-lyrics-web-ext-'));
try {
  for (const flags of [[], ['--self-hosted']]) {
    const output = run('web-ext', ['lint', '--source-dir', path.join(buildRoot, 'firefox'), ...flags, '--warnings-as-errors', '--output=json'], {
      capture: true,
      env: { NO_UPDATE_NOTIFIER: '1', XDG_CONFIG_HOME: webExtConfig },
    });
    assert.deepEqual(JSON.parse(output).summary, { errors: 0, warnings: 0, notices: 0 });
  }
} finally {
  fs.rmSync(webExtConfig, { force: true, recursive: true });
}

const reproducibleRootParent = fs.mkdtempSync(path.join(os.tmpdir(), 'plex-lyrics-build-'));
const reproducibleRoot = path.join(reproducibleRootParent, 'repeat');
try {
  const repeatedZips = buildWithMask('077', { PLEX_LYRICS_BUILD_ROOT: reproducibleRoot });
  for (const browser of ['chrome', 'firefox']) {
    const original = zipPaths.find((file) => file.endsWith(`-${browser}.zip`));
    const repeated = repeatedZips.find((file) => file.endsWith(`-${browser}.zip`));
    assert.equal(sha256(repeated), sha256(original), `${browser} archive differs under umask 022 and 077`);
  }
} finally {
  fs.rmSync(reproducibleRootParent, { force: true, recursive: true });
}

const checksums = zipPaths.map(file => `${sha256(file)}  ${path.basename(file)}\n`).join('');
fs.writeFileSync(path.join(buildRoot, 'SHA256SUMS'), checksums, { flag: 'wx' });
process.stdout.write(checksums);
console.log(`Verified ${sourceVersion} packages in ${buildRoot}`);
