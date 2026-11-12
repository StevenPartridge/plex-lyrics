import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import studio from '../tools/dj-editor/model.js';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceFile = path.join(root, 'pip-dj-content.js');
const dayparts = ['morning', 'afternoon', 'evening', 'night'];
const entriesPattern = /^  const entries = \[[\s\S]*?^  \]\.map\(Object\.freeze\);/m;
const albumsPattern = /^  const songCatalogues = (?:\[\]|\[[\s\S]*?^  (?:\}\]|\]))\.map\(\(catalogue\) =>/m;
const endingsPattern = /^  const timeEndings = Object\.freeze\(\{[\s\S]*?^  \}\);/m;
const revision = (source) => crypto.createHash('sha256').update(source).digest('hex');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

export function readCatalogue(source) {
  const sandbox = {};
  vm.runInNewContext(source, sandbox, { timeout: 1000 });
  const { entries, timeEndings, songCatalogues } = sandbox.PlexLyricsPipDjContent;
  return JSON.parse(JSON.stringify({ entries, timeEndings, songCatalogues }));
}

export const validateCatalogue = studio.validateCatalogue;

export function rewriteCatalogue(source, input) {
  if (!entriesPattern.test(source) || !endingsPattern.test(source) || !albumsPattern.test(source)) fail('Catalogue structure changed. Reload the editor after updating its source format.', 409);
  const before = readCatalogue(source);
  const data = validateCatalogue(studio.mergeDraft(input, before));
  const entryLines = data.entries.map((entry) => `    ${JSON.stringify(entry)},`).join('\n');
  const endingLines = dayparts.map((part) => `    ${part}: Object.freeze(${JSON.stringify(data.timeEndings[part])}),`).join('\n');
  // Callback replacements preserve literal $ sequences in authored text.
  let updated = source;
  if (JSON.stringify(data.entries) !== JSON.stringify(before.entries)) updated = updated.replace(entriesPattern, () => `  const entries = [\n${entryLines}\n  ].map(Object.freeze);`);
  if (JSON.stringify(data.timeEndings) !== JSON.stringify(before.timeEndings)) updated = updated.replace(endingsPattern, () => `  const timeEndings = Object.freeze({\n${endingLines}\n  });`);
  if (JSON.stringify(data.songCatalogues) !== JSON.stringify(before.songCatalogues)) {
    const albums = JSON.stringify(data.songCatalogues, null, 2).replace(/^/gm, '  ').trim();
    updated = updated.replace(albumsPattern, () => `  const songCatalogues = ${albums}.map((catalogue) =>`);
  }
  return updated;
}

export function createEditorServer({ file = sourceFile } = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  const assets = new Map([
    ['/', ['tools/dj-editor/index.html', 'text/html; charset=utf-8']],
    ['/editor.css', ['tools/dj-editor/editor.css', 'text/css; charset=utf-8']],
    ['/model.js', ['tools/dj-editor/model.js', 'text/javascript; charset=utf-8']],
    ['/audition.js', ['tools/dj-editor/audition.js', 'text/javascript; charset=utf-8']],
    ['/editor.js', ['tools/dj-editor/editor.js', 'text/javascript; charset=utf-8']],
    ['/content.js', ['pip-dj-content.js', 'text/javascript; charset=utf-8']],
  ]);
  return http.createServer(async (request, response) => {
    const send = (status, value) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(value));
    };
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    try {
      const origin = `http://127.0.0.1:${serverPort(response)}`;
      if (request.headers.host !== origin.slice(7)) fail('Use the loopback URL printed by the editor.', 403);
      const url = new URL(request.url, origin);
      if (url.pathname === '/api/catalogue' && request.method === 'GET') {
        const source = fs.readFileSync(file, 'utf8');
        send(200, { ...readCatalogue(source), revision: revision(source), token });
      } else if (url.pathname === '/api/catalogue' && request.method === 'PUT') {
        if (request.headers.origin !== origin || request.headers['x-dj-editor'] !== token) fail('Reload this local editor before saving.', 403);
        if (request.headers['content-type'] !== 'application/json') fail('Expected JSON.', 415);
        const chunks = [];
        let bytes = 0;
        for await (const chunk of request) {
          bytes += chunk.length;
          if (bytes > 1024 * 1024) fail('Catalogue is too large.', 413);
          chunks.push(chunk);
        }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail('Invalid JSON.'); }
        if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Expected a catalogue object.');
        // No await between the final revision check and atomic replacement.
        const source = fs.readFileSync(file, 'utf8');
        if (input.revision !== revision(source)) fail('The catalogue changed on disk. Export your draft, then reload before saving.', 409);
        const updated = rewriteCatalogue(source, input);
        const temporary = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`;
        try {
          fs.writeFileSync(temporary, updated, { flag: 'wx', mode: fs.statSync(file).mode });
          fs.renameSync(temporary, file);
        } finally { fs.rmSync(temporary, { force: true }); }
        send(200, { ...readCatalogue(updated), revision: revision(updated), token });
      } else if (request.method === 'GET' && assets.has(url.pathname)) {
        const [relative, type] = assets.get(url.pathname);
        response.writeHead(200, { 'Content-Type': type });
        response.end(fs.readFileSync(path.join(root, relative)));
      } else send(404, { error: 'Not found.' });
    } catch (error) {
      send(error.status || 500, { error: error.status ? error.message : 'Could not read or save the catalogue. Check the terminal and file permissions.' });
      if (!error.status) process.stderr.write(`${error.stack}\n`);
    }
  });
}

function serverPort(response) { return response.socket.localPort; }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const port = args.length === 0 ? 4174 : args.length === 2 && args[0] === '--port' ? Number(args[1]) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Usage: npm run dj:edit -- [--port 4174]');
  const server = createEditorServer();
  server.on('error', (error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => process.stdout.write(`DJ script studio: http://127.0.0.1:${port}/\nSaves update pip-dj-content.js. ZIP install: rebuild and load the updated package, then reload Plex. Source-loaded install: reload the extension and Plex.\n`));
}
