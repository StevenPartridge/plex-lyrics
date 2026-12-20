import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runtimeScripts, libraryScripts, firefoxScripts, validateSource } from './runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testFiles = fs.readdirSync(path.join(root, 'tests'))
  .filter((file) => /\.(?:js|mjs)$/.test(file))
  .map((file) => path.join('tests', file));
const scriptFiles = fs.readdirSync(path.join(root, 'scripts'))
  .filter((file) => file.endsWith('.mjs'))
  .map((file) => path.join('scripts', file));

for (const file of [...runtimeScripts, ...libraryScripts, ...firefoxScripts, ...testFiles, ...scriptFiles]) {
  const result = spawnSync(process.execPath, ['--check', file], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout);
    process.exit(result.status || 1);
  }
}

const bashCheck = spawnSync('bash', ['-n', 'scripts/package-extension.sh'], {
  cwd: root,
  encoding: 'utf8',
});
if (bashCheck.status !== 0) {
  process.stderr.write(bashCheck.stderr || bashCheck.stdout);
  process.exit(bashCheck.status || 1);
}

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
validateSource(manifest);

const runtimeSource = [...runtimeScripts, ...libraryScripts, ...firefoxScripts]
  .map((file) => fs.readFileSync(path.join(root, file), 'utf8'))
  .join('\n');
const forbiddenDebugPatterns = [
  [/\bdebugger\b/, 'debugger statement'],
  [/console\.(?:debug|info|log|warn|error)\s*\(/, 'console instrumentation'],
  [/__plexLyricsPipTestHooks/, 'test hook'],
];
for (const [pattern, label] of forbiddenDebugPatterns) {
  if (pattern.test(runtimeSource)) {
    throw new Error(`Runtime source contains a forbidden ${label}`);
  }
}

console.log(`Checked ${runtimeScripts.length + libraryScripts.length + firefoxScripts.length} runtime, ${testFiles.length} test, and ${scriptFiles.length} tooling files.`);
