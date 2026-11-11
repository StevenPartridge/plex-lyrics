import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function versionParts(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){0,3}$/.test(version)) {
    throw new Error('Use a numeric extension version, for example: npm run release -- 2.16');
  }
  const parts = version.split('.').map(Number);
  if (parts.some((part) => part > 65535)) throw new Error('Version components must be at most 65535.');
  return Array.from({ length: 4 }, (_, index) => parts[index] || 0);
}

function verifyRelease(cwd) {
  const result = spawnSync(process.execPath, ['scripts/verify.mjs'], { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Release verification failed. Do not publish archives from this run.');
}

export function release(targetVersion, { root = projectRoot, verify = verifyRelease } = {}) {
  const target = versionParts(targetVersion);
  const manifestPath = path.join(root, 'manifest.json');
  const original = fs.readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(original);
  const current = versionParts(manifest.version);
  const difference = target.findIndex((part, index) => part !== current[index]);
  if (difference < 0 || target[difference] < current[difference]) {
    throw new Error(`Release version ${targetVersion} must be higher than the current ${manifest.version}.`);
  }
  const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const latestEntry = changelog.match(/^## (\d+(?:\.\d+){0,3})(?:\s|$)/m)?.[1];
  if (latestEntry !== targetVersion) {
    throw new Error(`Add the ${targetVersion} release notes at the top of CHANGELOG.md first.`);
  }

  const previousVersion = manifest.version;
  // Change only the version, preserving the manifest's formatting and other fields.
  const updated = original.replace(/("version"\s*:\s*)"[^"]*"/, `$1"${targetVersion}"`);
  fs.writeFileSync(manifestPath, updated);
  try {
    verify(root);
  } catch (error) {
    // Leave concurrent user edits intact. Otherwise a retry can use the same target version.
    if (fs.readFileSync(manifestPath, 'utf8') === updated) fs.writeFileSync(manifestPath, original);
    throw error;
  }
  return { previousVersion, version: targetVersion };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: npm run release -- <new-version>');
    const result = release(process.argv[2]);
    console.log(`Release ${result.version} verified, advanced from ${result.previousVersion}. Use the ZIPs reported above.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
