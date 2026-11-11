import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SPEECH_FILES } from './speech-files.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtimeScripts = [
  'lyrics-status.js',
  'pip-core.js',
  'plex-adapter.js',
  'pip-dj-content.js',
  'pip-speech.js',
  'pip-dj.js',
  'pip-view.js',
  'pip-controller.js',
  'pip-page.js',
];
const intendedFiles = [
  'LICENSE',
  'README.md',
  'icons/icon-128.png',
  'icons/icon-16.png',
  'icons/icon-48.png',
  ...runtimeScripts,
  ...SPEECH_FILES,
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
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://app.plex.tv/*']);
  assert.deepEqual(manifest.content_scripts[0].js, runtimeScripts);
  assert.equal(manifest.content_scripts[0].world, 'MAIN');
  assert.equal(manifest.permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.content_scripts[1], { matches: ['https://app.plex.tv/*'],
    js: ['speech/bridge.js'], world: 'ISOLATED', run_at: 'document_start' });
  assert.deepEqual(manifest.web_accessible_resources,
    [{ resources: ['speech/engine.html'], matches: ['https://app.plex.tv/*'] }]);
  assert.equal(manifest.content_security_policy.extension_pages,
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'");

  if (browser === 'chrome') {
    assert.equal(manifest.minimum_chrome_version, '116');
    assert.equal(manifest.browser_specific_settings, undefined);
  } else {
    assert.equal(manifest.minimum_chrome_version, undefined);
    assert.deepEqual(manifest.browser_specific_settings, {
      gecko: {
        id: '{bb57550a-75f8-4fed-8d36-568f2c74d4d9}',
        strict_min_version: '151.0',
        data_collection_permissions: { required: ['none'] },
      },
    });
  }
}

function assertPackage(browser, buildRoot, zipPath, sourceVersion) {
  const sourceDir = path.join(buildRoot, browser);
  assert.ok(fs.statSync(zipPath).size < 200 * 1024 * 1024, 'speech package must fit the Firefox upload limit');
  assert.deepEqual(walkFiles(sourceDir).sort(), intendedFiles);
  const manifest = JSON.parse(fs.readFileSync(path.join(sourceDir, 'manifest.json'), 'utf8'));
  assertManifest(browser, manifest, sourceVersion);
  for (const directory of ['assets', 'vendor']) {
    const base = path.join(sourceDir, 'speech', directory);
    const checksums = JSON.parse(fs.readFileSync(path.join(base, 'checksums.json'), 'utf8'));
    for (const [file, expected] of Object.entries(checksums)) {
      assert.equal(sha256(path.join(base, file)), expected, `Packaged speech asset differs: ${file}`);
    }
  }

  const archiveFiles = run('unzip', ['-Z1', zipPath], { capture: true })
    .trim()
    .split('\n')
    .filter((entry) => entry && !entry.endsWith('/'))
    .sort();
  assert.deepEqual(archiveFiles, intendedFiles);
  run('unzip', ['-t', zipPath]);

  const packagedRuntime = runtimeScripts
    .map((file) => fs.readFileSync(path.join(sourceDir, file), 'utf8'))
    .join('\n');
  assert.doesNotMatch(packagedRuntime, /\bdebugger\b/);
  assert.doesNotMatch(packagedRuntime, /console\.(?:debug|info|log|warn|error)\s*\(/);
  assert.doesNotMatch(packagedRuntime, /__plexLyricsPipTestHooks/);
  assert.doesNotMatch(packagedRuntime, /\b(?:fetch|sendBeacon)\s*\(|\b(?:WebSocket|XMLHttpRequest)\b/);
}

run('npm', ['run', 'lint']);
run('node', ['scripts/vendor-speech.mjs', '--check']);
run('npm', ['test']);
run('npm', ['run', 'harness']);

const buildOutput = run('bash', ['scripts/package-extension.sh', 'all'], { capture: true });
const zipPaths = buildOutput.split('\n').filter((line) => line.endsWith('.zip'));
assert.equal(zipPaths.length, 2, 'packaging should produce exactly two browser archives');
const buildRoot = path.dirname(zipPaths[0]);
const sourceVersion = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).version;

for (const browser of ['chrome', 'firefox']) {
  const zipPath = zipPaths.find((file) => file.endsWith(`-${browser}.zip`));
  assert.ok(zipPath, `missing ${browser} archive`);
  assertPackage(browser, buildRoot, zipPath, sourceVersion);
}

const webExtConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'plex-lyrics-web-ext-'));
try {
  run('web-ext', ['lint', '--source-dir', path.join(buildRoot, 'firefox'), '--self-hosted', '--warnings-as-errors'], {
    env: { NO_UPDATE_NOTIFIER: '1', XDG_CONFIG_HOME: webExtConfig },
  });
} finally {
  fs.rmSync(webExtConfig, { force: true, recursive: true });
}

const reproducibleRootParent = fs.mkdtempSync(path.join(os.tmpdir(), 'plex-lyrics-build-'));
const reproducibleRoot = path.join(reproducibleRootParent, 'repeat');
try {
  const repeatedOutput = run('bash', ['scripts/package-extension.sh', 'all'], {
    capture: true,
    env: { PLEX_LYRICS_BUILD_ROOT: reproducibleRoot },
  });
  const repeatedZips = repeatedOutput.split('\n').filter((line) => line.endsWith('.zip'));
  for (const browser of ['chrome', 'firefox']) {
    const original = zipPaths.find((file) => file.endsWith(`-${browser}.zip`));
    const repeated = repeatedZips.find((file) => file.endsWith(`-${browser}.zip`));
    assert.equal(sha256(repeated), sha256(original), `${browser} archive should be byte-reproducible`);
  }
} finally {
  fs.rmSync(reproducibleRootParent, { force: true, recursive: true });
}

console.log(`Verified ${sourceVersion} packages in ${buildRoot}`);
