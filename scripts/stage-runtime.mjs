import fs from 'node:fs';
import path from 'node:path';
import { libraryFiles, projectManifest } from './runtime.mjs';

const [browser, output] = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '..');
const source = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const manifest = projectManifest(source, browser);
const files = new Set([
  ...libraryFiles,
  ...(manifest.background?.scripts || []),
  ...manifest.content_scripts.flatMap(entry => entry.js),
]);
if (browser === 'chrome') {
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
} else {
  files.add('manifest.json');
}

for (const file of files) {
  const input = path.join(root, file);
  if (!fs.lstatSync(input).isFile()) throw new Error('Expected a regular runtime file at ' + input);
  fs.copyFileSync(input, path.join(output, file));
}
