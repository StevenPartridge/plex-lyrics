import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { runtimeScripts } from './runtime.mjs';

const root = path.resolve(import.meta.dirname, '..');
const harness = 'tests/pip-harness.html';
const files = new Map([harness, 'tests/helpers/queue-fixture.js', ...runtimeScripts]
  .map(file => ['/' + file, file]));

export function harnessAsset(url, directory = root) {
  // Never resolve or decode an arbitrary URL as a path inside the checkout.
  const file = files.get(url.split('?', 1)[0]);
  if (!file) return null;
  const input = path.join(directory, file);
  try {
    if (fs.realpathSync(input) !== input || !fs.statSync(input).isFile()) return null;
    return { type: file === harness ? 'text/html' : 'text/javascript', body: fs.readFileSync(input) };
  } catch {
    return null;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const { values } = parseArgs({ options: { port: { type: 'string', default: '4173' } } });
  if (!/^\d+$/.test(values.port)) throw new Error('Use --port followed by a port number');
  const server = http.createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const asset = harnessAsset(request.url);
    if (!asset) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': asset.type + '; charset=utf-8' });
    response.end(request.method === 'HEAD' ? undefined : asset.body);
  });
  server.listen(Number(values.port), '127.0.0.1', () => {
    console.log(`PiP harness: http://127.0.0.1:${server.address().port}/${harness}?reset`);
  });
}
