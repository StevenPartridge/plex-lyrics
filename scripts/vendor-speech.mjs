import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendor = path.join(root, 'speech/vendor');
const check = process.argv.includes('--check');
const result = await build({
  absWorkingDir: root, entryPoints: ['speech/vendor/runtime-entry.mjs'],
  outfile: 'speech/vendor/runtime.mjs', bundle: true, format: 'esm', platform: 'browser',
  target: 'es2022', minify: false, legalComments: 'eof', drop: ['console'],
  external: ['./ort-wasm-simd-threaded.mjs'],
  write: !check,
  plugins: [{ name: 'packaged-onnx-loader', setup(plugin) {
    plugin.onLoad({ filter: /ort\.wasm(?:\.bundle)?\.min\.mjs$/ }, ({ path: file }) => {
      const source = fs.readFileSync(file, 'utf8');
      const loader = 'import(/*webpackIgnore:true*/e)';
      if (source.split(loader).length !== 2) throw new Error('Pinned ONNX loader changed; review before vendoring');
      // Accept exactly the packaged glue module instead of the dependency's generic URL loader.
      return { contents: source.replace(loader, 'import("./ort-wasm-simd-threaded.mjs")'),
        resolveDir: path.dirname(file), loader: 'js' };
    });
  } }],
});
if (check && !Buffer.from(result.outputFiles[0].contents).equals(fs.readFileSync(path.join(vendor, 'runtime.mjs')))) {
  throw new Error('Vendored speech JavaScript differs from the pinned inputs');
}
for (const name of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  const input = path.join(root, 'node_modules/onnxruntime-web/dist', name);
  const output = path.join(vendor, name);
  if (check) {
    if (!fs.readFileSync(input).equals(fs.readFileSync(output))) throw new Error(`Mismatched ONNX runtime: ${name}`);
  } else fs.copyFileSync(input, output);
}
const files = fs.readdirSync(vendor).filter((name) => /^(runtime\.mjs|ort-.*)$/.test(name));
const hashes = Object.fromEntries(files.sort().map((name) => [name,
  crypto.createHash('sha256').update(fs.readFileSync(path.join(vendor, name))).digest('hex')]));
if (!check) fs.writeFileSync(path.join(vendor, 'checksums.json'), `${JSON.stringify(hashes, null, 2)}\n`);
console.log(`${check ? 'Verified' : 'Prepared'} the pinned, packaged-only speech runtime.`);
