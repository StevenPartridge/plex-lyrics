import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtimeFiles = [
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
const testFiles = fs.readdirSync(path.join(root, 'tests'))
  .filter((file) => /\.(?:js|mjs)$/.test(file))
  .map((file) => path.join('tests', file));
const scriptFiles = fs.readdirSync(path.join(root, 'scripts'))
  .filter((file) => file.endsWith('.mjs'))
  .map((file) => path.join('scripts', file));

const editorFiles = ['tools/dj-editor/editor.js', 'tools/dj-editor/model.js', 'tools/dj-editor/audition.js'];
const speechFiles = ['speech/bridge.js', 'speech/engine.mjs', 'speech/session.mjs',
  'speech/resources.mjs', 'speech/worker.mjs'];
for (const file of [...runtimeFiles, ...speechFiles, ...testFiles, ...scriptFiles, ...editorFiles]) {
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
const manifestScripts = manifest.content_scripts?.[0]?.js || [];
if (JSON.stringify(manifestScripts) !== JSON.stringify(runtimeFiles)) {
  throw new Error(`Manifest runtime order differs from the checked runtime list: ${manifestScripts.join(', ')}`);
}

const runtimeSource = runtimeFiles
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

console.log(`Checked ${runtimeFiles.length} runtime, ${testFiles.length} test, and ${scriptFiles.length} tooling files.`);
